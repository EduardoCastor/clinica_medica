-- ============================================================================
-- NEXCLIN — VALIDAÇÃO PÓS-CORREÇÃO E 10+ TESTES TRANSACIONAIS OBRIGATÓRIOS
-- Executa validações estruturais + suíte em ROLLBACK (não altera dados reais).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- PARTE A — VERIFICAÇÕES ESTRUTURAIS SOMENTE LEITURA
-- ----------------------------------------------------------------------------

-- A1. Verificar 3 planos comerciais oficiais e valores exatos
SELECT
  code,
  name,
  price_monthly,
  quarterly_discount_percent,
  price_quarterly,
  yearly_discount_percent,
  price_yearly,
  trial_days,
  max_branches,
  max_users,
  max_patients,
  is_active
FROM public.plans
WHERE code IN ('trial', 'basic', 'advanced')
ORDER BY display_order;

-- A2. Verificar os 6 mapeamentos Kiwify e consistência de expected_amount
SELECT
  p.code AS plan_code,
  m.billing_cycle,
  m.expected_amount,
  pcalc.final_amount AS computed_official_amount,
  (m.expected_amount = pcalc.final_amount) AS amount_matches,
  m.kiwify_product_id,
  m.kiwify_offer_id,
  m.is_active
FROM public.saas_kiwify_plan_mappings m
JOIN public.plans p ON p.id = m.plan_id
CROSS JOIN LATERAL public.medsync_compute_plan_pricing(
  p.price_monthly,
  p.quarterly_discount_percent,
  p.yearly_discount_percent,
  m.billing_cycle
) pcalc
ORDER BY p.display_order,
  CASE m.billing_cycle WHEN 'monthly' THEN 1 WHEN 'quarterly' THEN 2 ELSE 3 END;

-- A3. Verificar ausência da referência ilegal 42P10 na trigger function
SELECT
  proname,
  (pg_get_functiondef(oid) NOT LIKE '%FROM public.medsync_compute_plan_pricing(%m.billing_cycle%') AS free_of_42p10
FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname = 'medsync_sync_kiwify_mapping_expected_amounts';

-- A4. Verificar colunas críticas adicionadas para Edge Functions e frontend
SELECT
  table_name,
  column_name,
  is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'organizations' AND column_name IN ('cancel_at_period_end', 'access_until', 'grace_until'))
    OR (table_name = 'saas_checkout_intents' AND column_name IN ('user_profile_id', 'requested_by_profile_id', 'customer_email', 'requested_by_email', 'expected_gross_amount', 'expected_discount_percent'))
    OR (table_name = 'saas_payment_webhook_events' AND column_name IN ('created_at', 'reconciliation_status', 'intent_token', 'normalized_event'))
  )
ORDER BY table_name, column_name;

-- ----------------------------------------------------------------------------
-- PARTE B — SUÍTE DE TESTES TRANSACIONAIS (10 OBRIGATÓRIOS + CICLO WEBHOOK)
--           Executada integralmente dentro de BEGIN ... ROLLBACK
-- ----------------------------------------------------------------------------

BEGIN;

DO $$
DECLARE
  v_basic_id UUID;
  v_adv_id UUID;
  v_trial_id UUID;
  v_temp_basic_id UUID;
  v_temp_adv_id UUID;
  v_cnt INT;
  v_amt NUMERIC(10,2);
  v_org_id UUID;
  v_profile_id UUID;
  v_intent_token TEXT := 'NXI-TEST-SQL-001';
  v_ref_code TEXT := 'NEX-TEST-SQL-001';
  v_res JSONB;
  v_evt_id UUID;
  v_grace1 TIMESTAMPTZ;
  v_grace2 TIMESTAMPTZ;
  v_access_ok BOOLEAN;
  v_rec RECORD;
BEGIN
  SELECT id INTO v_trial_id FROM public.plans WHERE code = 'trial';
  SELECT id INTO v_basic_id FROM public.plans WHERE code = 'basic';
  SELECT id INTO v_adv_id   FROM public.plans WHERE code = 'advanced';

  IF v_trial_id IS NULL OR v_basic_id IS NULL OR v_adv_id IS NULL THEN
    RAISE EXCEPTION 'FALHA PRE-CHECK: Planos oficiais trial/basic/advanced ausentes.';
  END IF;

  -- TESTE 1: Criar novo plano Básico pago e confirmar 3 mapeamentos iniciais
  INSERT INTO public.plans (
    code, name, description, price_monthly, price_quarterly, price_yearly,
    quarterly_discount_percent, yearly_discount_percent, display_order,
    trial_days, max_branches, max_users, max_patients, is_active
  ) VALUES (
    'basic_test_sql', 'Básico Teste SQL', 'Teste trigger INSERT',
    399.00, 1077.30, 3830.40, 10.00, 20.00, 91, 0, 1, 3, 600, false
  ) RETURNING id INTO v_temp_basic_id;

  SELECT COUNT(*) INTO v_cnt FROM public.saas_kiwify_plan_mappings WHERE plan_id = v_temp_basic_id;
  IF v_cnt <> 3 THEN
    RAISE EXCEPTION 'FALHA TESTE 1: Esperados 3 mapeamentos ao inserir plano Básico, obtidos %.', v_cnt;
  END IF;

  -- TESTE 2: Criar novo plano Avançado pago e confirmar 3 mapeamentos iniciais
  INSERT INTO public.plans (
    code, name, description, price_monthly, price_quarterly, price_yearly,
    quarterly_discount_percent, yearly_discount_percent, display_order,
    trial_days, max_branches, max_users, max_patients, is_active
  ) VALUES (
    'advanced_test_sql', 'Avançado Teste SQL', 'Teste trigger INSERT',
    799.00, 2157.30, 7670.40, 10.00, 20.00, 92, 0, 10, 25, 10000, false
  ) RETURNING id INTO v_temp_adv_id;

  SELECT COUNT(*) INTO v_cnt FROM public.saas_kiwify_plan_mappings WHERE plan_id = v_temp_adv_id;
  IF v_cnt <> 3 THEN
    RAISE EXCEPTION 'FALHA TESTE 2: Esperados 3 mapeamentos ao inserir plano Avançado, obtidos %.', v_cnt;
  END IF;

  -- TESTE 3: Atualizar plano Básico oficial (sem erro 42P10) e validar 3 valores recalculados
  UPDATE public.plans
  SET price_monthly = 450.00, updated_at = now()
  WHERE id = v_basic_id;

  SELECT expected_amount INTO v_amt
  FROM public.saas_kiwify_plan_mappings
  WHERE plan_id = v_basic_id AND billing_cycle = 'quarterly';
  IF v_amt <> 1215.00 THEN
    RAISE EXCEPTION 'FALHA TESTE 3: Esperado quarterly=1215.00 após UPDATE em Básico, obtido %.', v_amt;
  END IF;

  -- Restaurar valor oficial 399.00 e verificar retorno exato de expected_amount
  UPDATE public.plans
  SET price_monthly = 399.00, quarterly_discount_percent = 10.00, yearly_discount_percent = 20.00, updated_at = now()
  WHERE id = v_basic_id;

  -- TESTE 4: Atualizar plano Avançado oficial (sem erro 42P10) e validar recálculo
  UPDATE public.plans
  SET price_monthly = 899.00, updated_at = now()
  WHERE id = v_adv_id;

  SELECT expected_amount INTO v_amt
  FROM public.saas_kiwify_plan_mappings
  WHERE plan_id = v_adv_id AND billing_cycle = 'yearly';
  IF v_amt <> 8630.40 THEN
    RAISE EXCEPTION 'FALHA TESTE 4: Esperado yearly=8630.40 após UPDATE em Avançado, obtido %.', v_amt;
  END IF;

  UPDATE public.plans
  SET price_monthly = 799.00, quarterly_discount_percent = 10.00, yearly_discount_percent = 20.00, updated_at = now()
  WHERE id = v_adv_id;

  -- TESTE 5: Plano Gratuito (trial) -> 0 mapeamentos, sem cobrança nem erro
  UPDATE public.plans SET price_monthly = 0.00, updated_at = now() WHERE id = v_trial_id;
  SELECT COUNT(*) INTO v_cnt FROM public.saas_kiwify_plan_mappings WHERE plan_id = v_trial_id;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'FALHA TESTE 5: Plano trial não deve gerar mapeamentos Kiwify (obtidos %).', v_cnt;
  END IF;

  -- TESTE 6: Sem recursão infinita no trigger (stack depth seguro em updates consecutivos)
  UPDATE public.plans SET price_monthly = 400.00 WHERE id = v_temp_basic_id;
  UPDATE public.plans SET quarterly_discount_percent = 15.00 WHERE id = v_temp_basic_id;
  UPDATE public.plans SET yearly_discount_percent = 25.00 WHERE id = v_temp_basic_id;

  -- TESTE 7: Preservação de IDs reais da Kiwify ao alterar preço do plano
  UPDATE public.saas_kiwify_plan_mappings
  SET
    kiwify_product_id = 'prod_real_keep_123',
    kiwify_offer_id = 'off_real_keep_123',
    kiwify_checkout_url = 'https://pay.kiwify.com.br/realkeep123',
    is_active = true
  WHERE plan_id = v_basic_id AND billing_cycle = 'monthly';

  UPDATE public.plans SET price_monthly = 410.00 WHERE id = v_basic_id;

  IF NOT EXISTS (
    SELECT 1 FROM public.saas_kiwify_plan_mappings
    WHERE plan_id = v_basic_id AND billing_cycle = 'monthly'
      AND kiwify_product_id = 'prod_real_keep_123'
      AND kiwify_offer_id = 'off_real_keep_123'
      AND kiwify_checkout_url = 'https://pay.kiwify.com.br/realkeep123'
      AND is_active = true
      AND expected_amount = 410.00
  ) THEN
    RAISE EXCEPTION 'FALHA TESTE 7: Alterar preço sobrescreveu IDs reais/URL da Kiwify ou não atualizou expected_amount.';
  END IF;

  UPDATE public.plans SET price_monthly = 399.00 WHERE id = v_basic_id;

  -- TESTE 8: Isolamento entre planos (atualizar Básico não altera Avançado)
  UPDATE public.plans SET price_monthly = 420.00 WHERE id = v_basic_id;
  SELECT expected_amount INTO v_amt
  FROM public.saas_kiwify_plan_mappings
  WHERE plan_id = v_adv_id AND billing_cycle = 'monthly';
  IF v_amt <> 799.00 THEN
    RAISE EXCEPTION 'FALHA TESTE 8: Alterar Básico afetou expected_amount de Avançado (%).', v_amt;
  END IF;
  UPDATE public.plans SET price_monthly = 399.00 WHERE id = v_basic_id;

  -- TESTE 9: Consistência dos 6 valores oficiais exatos
  FOR v_rec IN
    SELECT p.code, m.billing_cycle, m.expected_amount
    FROM public.saas_kiwify_plan_mappings m
    JOIN public.plans p ON p.id = m.plan_id
    WHERE p.code IN ('basic', 'advanced')
  LOOP
    IF (v_rec.code = 'basic' AND v_rec.billing_cycle = 'monthly'   AND v_rec.expected_amount <> 399.00)
    OR (v_rec.code = 'basic' AND v_rec.billing_cycle = 'quarterly' AND v_rec.expected_amount <> 1077.30)
    OR (v_rec.code = 'basic' AND v_rec.billing_cycle = 'yearly'    AND v_rec.expected_amount <> 3830.40)
    OR (v_rec.code = 'advanced' AND v_rec.billing_cycle = 'monthly'   AND v_rec.expected_amount <> 799.00)
    OR (v_rec.code = 'advanced' AND v_rec.billing_cycle = 'quarterly' AND v_rec.expected_amount <> 2157.30)
    OR (v_rec.code = 'advanced' AND v_rec.billing_cycle = 'yearly'    AND v_rec.expected_amount <> 7670.40) THEN
      RAISE EXCEPTION 'FALHA TESTE 9: Valor divergente em % / % -> %.', v_rec.code, v_rec.billing_cycle, v_rec.expected_amount;
    END IF;
  END LOOP;

  -- TESTE 10: Periodicidades monthly, quarterly e yearly no mesmo plano
  SELECT COUNT(DISTINCT billing_cycle) INTO v_cnt
  FROM public.saas_kiwify_plan_mappings
  WHERE plan_id = v_basic_id AND billing_cycle IN ('monthly', 'quarterly', 'yearly');
  IF v_cnt <> 3 THEN
    RAISE EXCEPTION 'FALHA TESTE 10: Faltam periodicidades em Básico (%).', v_cnt;
  END IF;

  -- TESTES EXTRAS DE CICLO DE VIDA (INTENT VIA SAAS-BILLING + WEBHOOKS + GRACE + REEMB + CONCILIAÇÃO)
  INSERT INTO public.organizations (
    name, slug, plan_id, status, license_status, billing_cycle,
    trial_started_at, trial_ends_at
  ) VALUES (
    'Clínica Teste SQL Kiwify', 'clinica-teste-sql-kiwify', v_trial_id,
    'trial', 'TESTE_EXPIRADO', 'trial', now() - interval '12 days', now() - interval '2 days'
  ) RETURNING id INTO v_org_id;

  -- Inserir intent exatamente como Edge Function saas-billing (sem customer_email explícito)
  INSERT INTO public.saas_checkout_intents (
    organization_id, requested_by_email, plan_id, billing_cycle,
    intent_token, reference_code, expected_gross_amount, expected_discount_percent, expected_amount,
    currency, kiwify_product_id, kiwify_offer_id, status, expires_at
  ) VALUES (
    v_org_id, 'ADMIN@CLINICATESTE.COM.BR', v_basic_id, 'quarterly',
    v_intent_token, v_ref_code, 1197.00, 10.00, 1077.30,
    'BRL', 'prod_real_keep_123', 'off_basic_q_test', 'pending', now() + interval '1 day'
  );

  -- Confirmar trigger de sincronia de aliases em saas_checkout_intents
  IF NOT EXISTS (
    SELECT 1 FROM public.saas_checkout_intents
    WHERE intent_token = v_intent_token
      AND customer_email = 'admin@clinicateste.com.br'
      AND requested_by_email = 'admin@clinicateste.com.br'
  ) THEN
    RAISE EXCEPTION 'FALHA COMPAT: saas_checkout_intents não sincronizou customer_email <-> requested_by_email.';
  END IF;

  -- PIX pendente não ativa licença
  v_res := public.medsync_process_kiwify_webhook_event(
    'kiwify', 'evt_sql_pix_1', 'pix_created', true,
    v_intent_token, v_ref_code, 'ord_sql_1', NULL, 'prod_real_keep_123', 'off_basic_q_test',
    'admin@clinicateste.com.br', 'pix', 1077.30, 'BRL', NULL, '{}'::jsonb, '{}'::jsonb
  );
  IF (v_res->>'license_activated')::boolean IS NOT FALSE THEN
    RAISE EXCEPTION 'FALHA PIX: pix_created não pode ativar licença.';
  END IF;

  -- Pagamento aprovado libera licença ATIVA
  v_res := public.medsync_process_kiwify_webhook_event(
    'kiwify', 'evt_sql_appr_1', 'order_approved', true,
    v_intent_token, v_ref_code, 'ord_sql_1', 'sub_sql_1', 'prod_real_keep_123', 'off_basic_q_test',
    'admin@clinicateste.com.br', 'pix', 1077.30, 'BRL', NULL, '{}'::jsonb, '{}'::jsonb
  );
  IF (v_res->>'license_activated')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'FALHA APPROVED: order_approved deveria ativar licença (%).', v_res;
  END IF;
  SELECT public.medsync_org_has_active_write_access(v_org_id) INTO v_access_ok;
  IF v_access_ok IS NOT TRUE THEN
    RAISE EXCEPTION 'FALHA ACCESS_OK: Organização ATIVA deveria ter escrita liberada.';
  END IF;

  -- Renovação SEM intent_token (valida fim do bug 55000 "record not assigned yet")
  v_res := public.medsync_process_kiwify_webhook_event(
    'kiwify', 'evt_sql_ren_1', 'subscription_renewed', true,
    NULL, NULL, 'ord_sql_2', 'sub_sql_1', 'prod_real_keep_123', 'off_basic_q_test',
    'admin@clinicateste.com.br', 'credit_card', 1077.30, 'BRL', NULL, '{}'::jsonb, '{}'::jsonb
  );
  IF (v_res->>'license_activated')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'FALHA RENEW: subscription_renewed sem intent_token falhou (%).', v_res;
  END IF;

  -- Atraso (grace 3 dias sem extensão infinita no reenvio)
  v_res := public.medsync_process_kiwify_webhook_event(
    'kiwify', 'evt_sql_late_1', 'subscription_late', true,
    NULL, NULL, 'ord_sql_2', 'sub_sql_1', NULL, NULL,
    'admin@clinicateste.com.br', NULL, NULL, 'BRL', NULL, '{}'::jsonb, '{}'::jsonb
  );
  SELECT grace_until INTO v_grace1 FROM public.organizations WHERE id = v_org_id;

  v_res := public.medsync_process_kiwify_webhook_event(
    'kiwify', 'evt_sql_late_2', 'subscription_late', true,
    NULL, NULL, 'ord_sql_2', 'sub_sql_1', NULL, NULL,
    'admin@clinicateste.com.br', NULL, NULL, 'BRL', NULL, '{}'::jsonb, '{}'::jsonb
  );
  SELECT grace_until INTO v_grace2 FROM public.organizations WHERE id = v_org_id;
  IF v_grace1 IS NULL OR v_grace1 <> v_grace2 THEN
    RAISE EXCEPTION 'FALHA GRACE: grace_until não pode estender indefinidamente (% vs %).', v_grace1, v_grace2;
  END IF;

  -- Cancelamento mantém acesso até fim do ciclo
  v_res := public.medsync_process_kiwify_webhook_event(
    'kiwify', 'evt_sql_cancel_1', 'subscription_canceled', true,
    NULL, NULL, NULL, 'sub_sql_1', NULL, NULL,
    'admin@clinicateste.com.br', NULL, NULL, 'BRL', now() + interval '15 days', '{}'::jsonb, '{}'::jsonb
  );
  SELECT public.medsync_org_has_active_write_access(v_org_id) INTO v_access_ok;
  IF v_access_ok IS NOT TRUE THEN
    RAISE EXCEPTION 'FALHA CANCEL: Cancelamento com ciclo futuro deveria preservar escrita até access_until.';
  END IF;

  -- Reembolso bloqueia imediatamente
  v_res := public.medsync_process_kiwify_webhook_event(
    'kiwify', 'evt_sql_refund_1', 'order_refunded', true,
    NULL, NULL, 'ord_sql_2', 'sub_sql_1', NULL, NULL,
    'admin@clinicateste.com.br', NULL, NULL, 'BRL', NULL, '{}'::jsonb, '{}'::jsonb
  );
  SELECT public.medsync_org_has_active_write_access(v_org_id) INTO v_access_ok;
  IF v_access_ok IS NOT FALSE THEN
    RAISE EXCEPTION 'FALHA REFUND: Reembolso deve bloquear escrita imediatamente.';
  END IF;

  -- Evento sem correlação -> unreconciled -> conciliação manual
  v_res := public.medsync_process_kiwify_webhook_event(
    'kiwify', 'evt_sql_unrec_1', 'order_approved', true,
    NULL, NULL, 'ord_unrec_1', NULL, NULL, NULL,
    'naoexiste@clinica.com.br', 'credit_card', 799.00, 'BRL', NULL, '{}'::jsonb, '{}'::jsonb
  );
  IF (v_res->>'unreconciled')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'FALHA UNRECONCILED: Evento órfão deveria ir para fila unreconciled (%).', v_res;
  END IF;
  v_evt_id := (v_res->>'event_id')::uuid;

  v_res := public.medsync_reconcile_webhook_event(
    v_evt_id, v_org_id, v_adv_id, 'monthly', true,
    gen_random_uuid(), NULL, 'superadmin@beaverstraining.com.br',
    'Conciliação validada em teste SQL transacional'
  );
  IF (v_res->>'license_activated')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'FALHA RECONCILE: Conciliação manual deveria ativar licença.';
  END IF;

  -- Confirmar coluna created_at preenchida em saas_payment_webhook_events
  IF EXISTS (
    SELECT 1 FROM public.saas_payment_webhook_events
    WHERE id = v_evt_id AND created_at IS NULL
  ) THEN
    RAISE EXCEPTION 'FALHA CREATED_AT: created_at em saas_payment_webhook_events está NULL.';
  END IF;

  RAISE NOTICE 'TODOS OS TESTES SQL DA INTEGRAÇÃO KIWIFY PASSARAM COM SUCESSO.';
END $$;

ROLLBACK;
