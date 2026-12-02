-- ============================================================================
-- MIGRAÇÃO INCREMENTAL: INTEGRAÇÃO KIWIFY + N8N + SUPABASE PARA ASSINATURAS,
-- INTENTS DE CHECKOUT, WEBHOOK TRANSACIONAL E CONCILIAÇÃO NO SUPER ADMIN
-- NexClin SaaS (preserva integralmente migrações e dados anteriores)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. EXPANSÃO DE ORGANIZATIONS E SAAS_SUBSCRIPTIONS
--    Suporte a cancelamento no fim do ciclo pago (access_until / cancel_at_period_end),
--    janela de tolerância (grace_until) e correlação Kiwify.
-- ----------------------------------------------------------------------------

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS cancel_at_period_end BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS access_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS grace_until TIMESTAMPTZ;

UPDATE public.organizations
SET access_until = COALESCE(access_until, subscription_renews_at)
WHERE license_status = 'ATIVA'
  AND subscription_renews_at IS NOT NULL
  AND access_until IS NULL;

ALTER TABLE public.saas_subscriptions
  ADD COLUMN IF NOT EXISTS kiwify_product_id VARCHAR(120),
  ADD COLUMN IF NOT EXISTS kiwify_offer_id VARCHAR(120),
  ADD COLUMN IF NOT EXISTS last_kiwify_order_id VARCHAR(150),
  ADD COLUMN IF NOT EXISTS cancel_at_period_end BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS access_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS grace_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_event_type VARCHAR(80),
  ADD COLUMN IF NOT EXISTS last_event_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_saas_subscriptions_ext_sub_id
  ON public.saas_subscriptions (external_subscription_id)
  WHERE external_subscription_id IS NOT NULL AND external_subscription_id <> '';

CREATE INDEX IF NOT EXISTS idx_saas_subscriptions_last_order_id
  ON public.saas_subscriptions (last_kiwify_order_id)
  WHERE last_kiwify_order_id IS NOT NULL AND last_kiwify_order_id <> '';

-- Política de acesso de escrita atualizada:
--   - ATIVA (status = 'active'): acesso pleno
--   - TESTE_ATIVO dentro do prazo trial_ends_at: acesso pleno
--   - PAGAMENTO_PENDENTE: apenas se ainda houver período vigente (trial/ciclo anterior)
--   - INADIMPLENTE dentro da janela de tolerância (grace_until > now()): acesso temporário
--   - CANCELADA com cancel_at_period_end = true: preserva acesso até access_until/subscription_renews_at
--   - Demais casos (TESTE_EXPIRADO, INADIMPLENTE expirada, SUSPENSA, CANCELADA vencida): modo leitura
CREATE OR REPLACE FUNCTION public.medsync_org_has_active_write_access(target_org_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_privileged_backend BOOLEAN;
BEGIN
  IF target_org_id IS NULL THEN
    RETURN false;
  END IF;

  v_is_privileged_backend := (
    COALESCE(auth.role(), '') = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin')
  );

  IF NOT v_is_privileged_backend THEN
    IF auth.uid() IS NULL THEN
      RETURN false;
    END IF;
    IF NOT public.medsync_can_access_org(target_org_id) THEN
      RETURN false;
    END IF;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.organizations o
    WHERE o.id = target_org_id
      AND (
        (
          COALESCE(
            o.license_status,
            CASE
              WHEN o.status = 'active' THEN 'ATIVA'
              WHEN o.status = 'trial' THEN 'TESTE_ATIVO'
              ELSE 'SUSPENSA'
            END
          ) = 'ATIVA'
          AND COALESCE(o.status, 'active') = 'active'
        )
        OR (
          COALESCE(
            o.license_status,
            CASE WHEN o.status = 'trial' THEN 'TESTE_ATIVO' ELSE '' END
          ) = 'TESTE_ATIVO'
          AND o.trial_ends_at IS NOT NULL
          AND o.trial_ends_at > now()
        )
        OR (
          o.license_status = 'PAGAMENTO_PENDENTE'
          AND (
            (COALESCE(o.access_until, o.subscription_renews_at) IS NOT NULL AND COALESCE(o.access_until, o.subscription_renews_at) > now())
            OR (o.trial_ends_at IS NOT NULL AND o.trial_ends_at > now())
          )
        )
        OR (
          o.license_status = 'INADIMPLENTE'
          AND o.grace_until IS NOT NULL
          AND o.grace_until > now()
        )
        OR (
          o.license_status = 'CANCELADA'
          AND o.cancel_at_period_end = true
          AND COALESCE(o.access_until, o.subscription_renews_at) IS NOT NULL
          AND COALESCE(o.access_until, o.subscription_renews_at) > now()
        )
      )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_org_has_active_write_access(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_org_has_active_write_access(UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. TABELA DE MAPEAMENTO OFICIAL DE PRODUTOS E OFERTAS KIWIFY POR PLANO/CICLO
--    Sem IDs fictícios: cada oferta real da Kiwify é preenchida pelo Super Admin.
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.saas_kiwify_plan_mappings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id UUID NOT NULL REFERENCES public.plans(id) ON DELETE CASCADE,
  billing_cycle VARCHAR(20) NOT NULL CHECK (billing_cycle IN ('monthly', 'quarterly', 'yearly')),
  kiwify_product_id VARCHAR(120),
  kiwify_offer_id VARCHAR(120),
  kiwify_checkout_url TEXT,
  expected_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  is_active BOOLEAN NOT NULL DEFAULT false,
  notes TEXT,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (plan_id, billing_cycle)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_saas_kiwify_mapping_offer_id
  ON public.saas_kiwify_plan_mappings (kiwify_offer_id)
  WHERE kiwify_offer_id IS NOT NULL AND trim(kiwify_offer_id) <> '';

CREATE INDEX IF NOT EXISTS idx_saas_kiwify_mapping_product_offer
  ON public.saas_kiwify_plan_mappings (kiwify_product_id, kiwify_offer_id)
  WHERE is_active = true;

ALTER TABLE public.saas_kiwify_plan_mappings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Kiwify mappings super admin all" ON public.saas_kiwify_plan_mappings;
DROP POLICY IF EXISTS "Kiwify mappings authenticated read active" ON public.saas_kiwify_plan_mappings;

CREATE POLICY "Kiwify mappings authenticated read active" ON public.saas_kiwify_plan_mappings
  FOR SELECT
  TO authenticated
  USING (is_active = true OR public.medsync_is_saas_platform_admin());

CREATE POLICY "Kiwify mappings super admin all" ON public.saas_kiwify_plan_mappings
  FOR ALL
  TO authenticated
  USING (public.medsync_is_saas_platform_admin())
  WITH CHECK (public.medsync_is_saas_platform_admin());

-- Trigger para criar slots iniciais (para novos planos pagos) e manter expected_amount
-- sincronizado sempre que um plano pago for criado ou tiver preço/desconto atualizado.
-- Implementação via loop PL/pgSQL válido (evita erro PostgreSQL 42P10).
CREATE OR REPLACE FUNCTION public.medsync_sync_kiwify_mapping_expected_amounts()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mapping RECORD;
  v_cycle TEXT;
  v_final_amount NUMERIC(10,2);
BEGIN
  IF COALESCE(NEW.price_monthly, 0) <= 0 OR NEW.code = 'trial' THEN
    RETURN NEW;
  END IF;

  -- Ao inserir novo plano pago (ou ativar cobrança em plano antes gratuito),
  -- garante os 3 slots inativos (monthly/quarterly/yearly) sem sobrescrever IDs reais.
  IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND COALESCE(OLD.price_monthly, 0) <= 0 AND NEW.price_monthly > 0) THEN
    FOREACH v_cycle IN ARRAY ARRAY['monthly', 'quarterly', 'yearly'] LOOP
      SELECT pcalc.final_amount
      INTO v_final_amount
      FROM public.medsync_compute_plan_pricing(
        NEW.price_monthly,
        NEW.quarterly_discount_percent,
        NEW.yearly_discount_percent,
        v_cycle
      ) AS pcalc;

      INSERT INTO public.saas_kiwify_plan_mappings (
        plan_id, billing_cycle, kiwify_product_id, kiwify_offer_id,
        kiwify_checkout_url, expected_amount, is_active, notes
      )
      VALUES (
        NEW.id,
        v_cycle,
        NULL,
        NULL,
        NULL,
        COALESCE(v_final_amount, 0.00),
        false,
        'Preencher Product ID, Offer ID e URL real do checkout Kiwify para liberar cobrança neste ciclo.'
      )
      ON CONFLICT (plan_id, billing_cycle) DO NOTHING;
    END LOOP;
  END IF;

  FOR v_mapping IN
    SELECT id, billing_cycle
    FROM public.saas_kiwify_plan_mappings
    WHERE plan_id = NEW.id
  LOOP
    SELECT pcalc.final_amount
    INTO v_final_amount
    FROM public.medsync_compute_plan_pricing(
      NEW.price_monthly,
      NEW.quarterly_discount_percent,
      NEW.yearly_discount_percent,
      v_mapping.billing_cycle::text
    ) AS pcalc;

    UPDATE public.saas_kiwify_plan_mappings
    SET
      expected_amount = COALESCE(v_final_amount, 0.00),
      updated_at = now()
    WHERE id = v_mapping.id
      AND expected_amount IS DISTINCT FROM COALESCE(v_final_amount, 0.00);
  END LOOP;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_sync_kiwify_mapping_expected_amounts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.medsync_sync_kiwify_mapping_expected_amounts() TO service_role;

DROP TRIGGER IF EXISTS trg_plans_sync_kiwify_expected_amounts ON public.plans;
CREATE TRIGGER trg_plans_sync_kiwify_expected_amounts
  AFTER INSERT OR UPDATE OF price_monthly, quarterly_discount_percent, yearly_discount_percent, code ON public.plans
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_sync_kiwify_mapping_expected_amounts();

-- ----------------------------------------------------------------------------
-- 3. ALINHAMENTO DA TABELA COMERCIAL OFICIAL EM PUBLIC.PLANS + SEED KIWIFY
--    Preserva IDs existentes e garante exatamente os valores/limites oficiais:
--    - Grátis (trial): R$ 0,00 | 10 dias corridos
--    - Básico (basic): R$ 399,00 mensal | R$ 1.077,30 trimestral (-10%) | R$ 3.830,40 anual (-20%)
--      Limites: 1 unidade, 3 usuários, 600 pacientes
--    - Avançado (advanced): R$ 799,00 mensal | R$ 2.157,30 trimestral (-10%) | R$ 7.670,40 anual (-20%)
--      Limites: 10 unidades, 25 usuários, 10.000 pacientes
-- ----------------------------------------------------------------------------

UPDATE public.plans
SET
  name = 'Grátis',
  description = 'Experimente todos os recursos essenciais do NexClin por 10 dias corridos sem cartão de crédito.',
  price_monthly = 0.00,
  price_quarterly = 0.00,
  price_yearly = 0.00,
  quarterly_discount_percent = 0.00,
  yearly_discount_percent = 0.00,
  display_order = 1,
  trial_days = 10,
  is_popular = false,
  is_active = true,
  updated_at = now()
WHERE code = 'trial';

UPDATE public.plans
SET
  name = 'Básico',
  description = 'Ideal para consultórios e clínicas com operação focada em agenda, prontuário eletrônico CFM e financeiro.',
  price_monthly = 399.00,
  quarterly_discount_percent = 10.00,
  yearly_discount_percent = 20.00,
  price_quarterly = 1077.30,
  price_yearly = 3830.40,
  display_order = 2,
  trial_days = 0,
  max_branches = 1,
  max_users = 3,
  max_patients = 600,
  has_patient_sharing = false,
  has_whatsapp_automation = false,
  has_custom_website = true,
  has_financial_module = true,
  has_advanced_reports = false,
  is_popular = false,
  is_active = true,
  updated_at = now()
WHERE code = 'basic';

UPDATE public.plans
SET
  name = 'Avançado',
  description = 'Para clínicas estruturadas com múltiplas filiais, compartilhamento seguro de pacientes (Modelos A e B), WhatsApp API e BI gerencial.',
  price_monthly = 799.00,
  quarterly_discount_percent = 10.00,
  yearly_discount_percent = 20.00,
  price_quarterly = 2157.30,
  price_yearly = 7670.40,
  display_order = 3,
  trial_days = 0,
  max_branches = 10,
  max_users = 25,
  max_patients = 10000,
  has_patient_sharing = true,
  has_whatsapp_automation = true,
  has_custom_website = true,
  has_financial_module = true,
  has_advanced_reports = true,
  is_popular = true,
  is_active = true,
  updated_at = now()
WHERE code = 'advanced';

-- Seed estrutural das 6 combinações oficiais (Básico e Avançado x Mensal/Trimestral/Anual)
-- mantendo IDs reais de Kiwify intactos quando já configurados pelo Super Admin.
INSERT INTO public.saas_kiwify_plan_mappings (
  plan_id, billing_cycle, kiwify_product_id, kiwify_offer_id,
  kiwify_checkout_url, expected_amount, is_active, notes
)
SELECT
  p.id,
  c.cycle,
  NULL,
  NULL,
  NULL,
  pcalc.final_amount,
  false,
  'Preencher Product ID, Offer ID e URL real do checkout Kiwify para liberar cobrança neste ciclo.'
FROM public.plans p
CROSS JOIN (VALUES ('monthly'), ('quarterly'), ('yearly')) AS c(cycle)
CROSS JOIN LATERAL public.medsync_compute_plan_pricing(
  p.price_monthly,
  p.quarterly_discount_percent,
  p.yearly_discount_percent,
  c.cycle
) AS pcalc
WHERE p.code IN ('basic', 'advanced')
  AND p.price_monthly > 0
ON CONFLICT (plan_id, billing_cycle) DO UPDATE
SET
  expected_amount = EXCLUDED.expected_amount,
  updated_at = now();

-- ----------------------------------------------------------------------------
-- 4. TABELA DE INTENTS DE CHECKOUT (CORRELAÇÃO ANTES DO REDIRECIONAMENTO KIWIFY)
--    Compatível com Edge Function saas-billing (requested_by_* / expected_gross_*)
--    e com consultas SQL legadas (user_profile_id / customer_email).
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.saas_checkout_intents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  intent_token VARCHAR(100) NOT NULL UNIQUE,
  reference_code VARCHAR(80) NOT NULL UNIQUE,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id UUID,
  user_profile_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  requested_by_profile_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  customer_email VARCHAR(150),
  requested_by_email VARCHAR(150),
  plan_id UUID NOT NULL REFERENCES public.plans(id) ON DELETE RESTRICT,
  billing_cycle VARCHAR(20) NOT NULL CHECK (billing_cycle IN ('monthly', 'quarterly', 'yearly')),
  expected_gross_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  expected_discount_percent DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  expected_amount DECIMAL(10,2) NOT NULL,
  currency VARCHAR(10) NOT NULL DEFAULT 'BRL',
  kiwify_product_id VARCHAR(120),
  kiwify_offer_id VARCHAR(120),
  checkout_url TEXT,
  invoice_id UUID REFERENCES public.saas_invoices(id) ON DELETE SET NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'pending', -- pending, awaiting_payment, completed, expired, failed, cancelled
  expires_at TIMESTAMPTZ NOT NULL,
  completed_at TIMESTAMPTZ,
  last_webhook_event_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.medsync_sync_checkout_intent_aliases()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.customer_email := NULLIF(lower(trim(COALESCE(NEW.customer_email, NEW.requested_by_email, ''))), '');
  NEW.requested_by_email := NULLIF(lower(trim(COALESCE(NEW.requested_by_email, NEW.customer_email, ''))), '');
  NEW.user_profile_id := COALESCE(NEW.user_profile_id, NEW.requested_by_profile_id);
  NEW.requested_by_profile_id := COALESCE(NEW.requested_by_profile_id, NEW.user_profile_id);
  IF COALESCE(NEW.expected_gross_amount, 0) <= 0 AND NEW.expected_amount IS NOT NULL THEN
    NEW.expected_gross_amount := NEW.expected_amount;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_sync_checkout_intent_aliases() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.medsync_sync_checkout_intent_aliases() TO service_role;

DROP TRIGGER IF EXISTS trg_saas_checkout_intents_sync_aliases ON public.saas_checkout_intents;
CREATE TRIGGER trg_saas_checkout_intents_sync_aliases
  BEFORE INSERT OR UPDATE ON public.saas_checkout_intents
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_sync_checkout_intent_aliases();

CREATE INDEX IF NOT EXISTS idx_saas_checkout_intents_org
  ON public.saas_checkout_intents (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_saas_checkout_intents_email_status
  ON public.saas_checkout_intents (lower(COALESCE(customer_email, requested_by_email, '')), status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_saas_checkout_intents_offer_status
  ON public.saas_checkout_intents (kiwify_offer_id, status)
  WHERE kiwify_offer_id IS NOT NULL;

ALTER TABLE public.saas_checkout_intents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Checkout intents select" ON public.saas_checkout_intents;
CREATE POLICY "Checkout intents select" ON public.saas_checkout_intents
  FOR SELECT
  TO authenticated
  USING (
    public.medsync_is_saas_platform_admin()
    OR (
      public.medsync_can_access_org(organization_id)
      AND public.medsync_current_role() IN ('clinic_admin', 'financial', 'super_admin')
    )
  );

-- Nenhuma policy de escrita direta pelo navegador (somente via Edge Function / service_role)

-- ----------------------------------------------------------------------------
-- 5. EXPANSÃO DE SAAS_INVOICES E SAAS_PAYMENT_WEBHOOK_EVENTS
--    Log estruturado de eventos Kiwify + fila de eventos não conciliados
-- ----------------------------------------------------------------------------

ALTER TABLE public.saas_invoices
  ADD COLUMN IF NOT EXISTS checkout_intent_id UUID REFERENCES public.saas_checkout_intents(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS kiwify_subscription_id VARCHAR(150),
  ADD COLUMN IF NOT EXISTS kiwify_product_id VARCHAR(120),
  ADD COLUMN IF NOT EXISTS kiwify_offer_id VARCHAR(120);

CREATE INDEX IF NOT EXISTS idx_saas_invoices_external_order
  ON public.saas_invoices (external_order_id)
  WHERE external_order_id IS NOT NULL AND external_order_id <> '';

ALTER TABLE public.saas_payment_webhook_events
  ADD COLUMN IF NOT EXISTS checkout_intent_id UUID REFERENCES public.saas_checkout_intents(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS kiwify_order_id VARCHAR(150),
  ADD COLUMN IF NOT EXISTS kiwify_subscription_id VARCHAR(150),
  ADD COLUMN IF NOT EXISTS kiwify_product_id VARCHAR(120),
  ADD COLUMN IF NOT EXISTS kiwify_offer_id VARCHAR(120),
  ADD COLUMN IF NOT EXISTS customer_email VARCHAR(150),
  ADD COLUMN IF NOT EXISTS payment_method VARCHAR(40),
  ADD COLUMN IF NOT EXISTS expected_amount DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS paid_amount DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS currency VARCHAR(10) DEFAULT 'BRL',
  ADD COLUMN IF NOT EXISTS intent_token VARCHAR(100),
  ADD COLUMN IF NOT EXISTS reconciliation_status VARCHAR(30) NOT NULL DEFAULT 'not_needed',
  ADD COLUMN IF NOT EXISTS reconciled_by_profile_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reconciled_by_email VARCHAR(150),
  ADD COLUMN IF NOT EXISTS reconciled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reconciliation_notes TEXT,
  ADD COLUMN IF NOT EXISTS normalized_event JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

UPDATE public.saas_payment_webhook_events
SET created_at = received_at
WHERE received_at IS NOT NULL
  AND created_at > received_at + interval '1 second';

CREATE INDEX IF NOT EXISTS idx_saas_webhook_events_created_at
  ON public.saas_payment_webhook_events (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_saas_webhook_events_reconciliation
  ON public.saas_payment_webhook_events (reconciliation_status, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_saas_webhook_events_order_sub
  ON public.saas_payment_webhook_events (kiwify_order_id, kiwify_subscription_id);

-- ----------------------------------------------------------------------------
-- 6. PROCESSAMENTO TRANSACIONAL COMPLETO DE EVENTOS KIWIFY (VIA NEXCLIN-KIWIFY-INGEST)
--    Idempotente, com row locks, %ROWTYPE tipado (evita erro 55000 de RECORD),
--    validação de valor/produto/oferta e conciliação segura.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.medsync_process_kiwify_webhook_event(
  p_provider TEXT,
  p_provider_event_id TEXT,
  p_event_type TEXT,
  p_signature_valid BOOLEAN,
  p_intent_token TEXT,
  p_reference_code TEXT,
  p_external_order_id TEXT,
  p_external_subscription_id TEXT,
  p_kiwify_product_id TEXT,
  p_kiwify_offer_id TEXT,
  p_customer_email TEXT,
  p_payment_method TEXT,
  p_paid_amount NUMERIC,
  p_currency TEXT,
  p_access_until TIMESTAMPTZ,
  p_normalized_event JSONB,
  p_raw_payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_provider TEXT := COALESCE(NULLIF(lower(trim(p_provider)), ''), 'kiwify');
  v_event_id TEXT := trim(COALESCE(p_provider_event_id, ''));
  v_event_type TEXT := lower(trim(COALESCE(p_event_type, '')));
  v_intent_token TEXT := NULLIF(trim(COALESCE(p_intent_token, '')), '');
  v_ref_code TEXT := NULLIF(trim(COALESCE(p_reference_code, '')), '');
  v_order_id TEXT := NULLIF(trim(COALESCE(p_external_order_id, '')), '');
  v_sub_id TEXT := NULLIF(trim(COALESCE(p_external_subscription_id, '')), '');
  v_product_id TEXT := NULLIF(trim(COALESCE(p_kiwify_product_id, '')), '');
  v_offer_id TEXT := NULLIF(trim(COALESCE(p_kiwify_offer_id, '')), '');
  v_customer_email TEXT := NULLIF(lower(trim(COALESCE(p_customer_email, ''))), '');
  v_payment_method TEXT := NULLIF(lower(trim(COALESCE(p_payment_method, ''))), '');
  v_currency TEXT := COALESCE(NULLIF(upper(trim(COALESCE(p_currency, ''))), ''), 'BRL');
  v_now TIMESTAMPTZ := now();

  v_existing_event RECORD;
  v_event_row_id UUID;
  v_intent public.saas_checkout_intents%ROWTYPE;
  v_invoice public.saas_invoices%ROWTYPE;
  v_sub public.saas_subscriptions%ROWTYPE;
  v_org public.organizations%ROWTYPE;
  v_plan public.plans%ROWTYPE;
  v_mapping public.saas_kiwify_plan_mappings%ROWTYPE;

  v_resolved_org_id UUID := NULL;
  v_resolved_plan_id UUID := NULL;
  v_resolved_cycle TEXT := NULL;
  v_expected_final NUMERIC := NULL;
  v_months INT := 1;
  v_period_start TIMESTAMPTZ := v_now;
  v_period_end TIMESTAMPTZ;
  v_paid_until TIMESTAMPTZ;
  v_grace_until TIMESTAMPTZ;
  v_candidate_count INT := 0;
  v_renewal_ref TEXT;
BEGIN
  IF v_event_id = '' OR v_event_type = '' THEN
    RAISE EXCEPTION 'WEBHOOK_INVALID_EVENT: provider_event_id e event_type são obrigatórios.';
  END IF;

  -- Trava transacional idempotente por provedor + event_id
  PERFORM pg_advisory_xact_lock(hashtext('kiwify_evt:' || v_provider || ':' || v_event_id));

  SELECT id, processing_status, reconciliation_status, organization_id, invoice_id
  INTO v_existing_event
  FROM public.saas_payment_webhook_events
  WHERE provider = v_provider
    AND provider_event_id = v_event_id
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', true,
      'idempotent', true,
      'event_id', v_existing_event.id,
      'status', v_existing_event.processing_status,
      'reconciliation_status', v_existing_event.reconciliation_status,
      'organization_id', v_existing_event.organization_id,
      'invoice_id', v_existing_event.invoice_id
    );
  END IF;

  -- Registrar evento inicialmente para garantir rastreabilidade integral
  INSERT INTO public.saas_payment_webhook_events (
    provider, provider_event_id, event_type, signature_valid,
    processing_status, reconciliation_status,
    kiwify_order_id, kiwify_subscription_id, kiwify_product_id, kiwify_offer_id,
    customer_email, payment_method, paid_amount, currency, intent_token,
    normalized_event, payload
  )
  VALUES (
    v_provider, v_event_id, v_event_type, COALESCE(p_signature_valid, false),
    'received', 'not_needed',
    v_order_id, v_sub_id, v_product_id, v_offer_id,
    v_customer_email, v_payment_method, p_paid_amount, v_currency, v_intent_token,
    COALESCE(p_normalized_event, '{}'::jsonb), COALESCE(p_raw_payload, '{}'::jsonb)
  )
  RETURNING id INTO v_event_row_id;

  -- ------------------------------------------------------------------------
  -- CORRELAÇÃO DETERMINÍSTICA (SEM ADIVINHAÇÃO INSEGURA)
  -- ------------------------------------------------------------------------
  -- 1. Por intent_token ou reference_code explícito
  IF v_intent_token IS NOT NULL OR v_ref_code IS NOT NULL THEN
    SELECT * INTO v_intent
    FROM public.saas_checkout_intents
    WHERE (v_intent_token IS NOT NULL AND intent_token = v_intent_token)
       OR (v_ref_code IS NOT NULL AND reference_code = v_ref_code)
    ORDER BY created_at DESC
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_intent.id IS NOT NULL THEN
    v_resolved_org_id := v_intent.organization_id;
    v_resolved_plan_id := v_intent.plan_id;
    v_resolved_cycle := v_intent.billing_cycle;
    v_expected_final := v_intent.expected_amount;

    IF v_intent.invoice_id IS NOT NULL THEN
      SELECT * INTO v_invoice
      FROM public.saas_invoices
      WHERE id = v_intent.invoice_id
      FOR UPDATE;
    END IF;
  END IF;

  -- 2. Por saas_invoices (reference_code ou external_order_id)
  IF v_invoice.id IS NULL AND v_ref_code IS NOT NULL THEN
    SELECT * INTO v_invoice
    FROM public.saas_invoices
    WHERE reference_code = v_ref_code
    FOR UPDATE;
  END IF;

  IF v_invoice.id IS NULL AND v_order_id IS NOT NULL THEN
    SELECT * INTO v_invoice
    FROM public.saas_invoices
    WHERE external_order_id = v_order_id
    ORDER BY created_at DESC
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_invoice.id IS NOT NULL THEN
    v_resolved_org_id := COALESCE(v_resolved_org_id, v_invoice.organization_id);
    v_resolved_plan_id := COALESCE(v_resolved_plan_id, v_invoice.plan_id);
    v_resolved_cycle := COALESCE(v_resolved_cycle, v_invoice.billing_cycle);
    v_expected_final := COALESCE(v_expected_final, v_invoice.final_amount);

    IF v_intent.id IS NULL AND v_invoice.checkout_intent_id IS NOT NULL THEN
      SELECT * INTO v_intent
      FROM public.saas_checkout_intents
      WHERE id = v_invoice.checkout_intent_id
      FOR UPDATE;
    END IF;
  END IF;

  -- 3. Por saas_subscriptions (recorrência: subscription_renewed, subscription_late, subscription_canceled, etc.)
  IF v_resolved_org_id IS NULL AND v_sub_id IS NOT NULL THEN
    SELECT * INTO v_sub
    FROM public.saas_subscriptions
    WHERE external_subscription_id = v_sub_id
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_resolved_org_id IS NULL AND v_sub.id IS NULL AND v_order_id IS NOT NULL THEN
    SELECT * INTO v_sub
    FROM public.saas_subscriptions
    WHERE last_kiwify_order_id = v_order_id
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_sub.id IS NOT NULL AND v_resolved_org_id IS NULL THEN
    v_resolved_org_id := v_sub.organization_id;
    v_resolved_plan_id := v_sub.plan_id;
    v_resolved_cycle := NULLIF(v_sub.billing_cycle, 'trial');
  END IF;

  -- 4. Fallback seguro (somente se houver 1 única intenção recente não expirada com mesmo e-mail + oferta/produto)
  IF v_resolved_org_id IS NULL AND v_customer_email IS NOT NULL AND (v_offer_id IS NOT NULL OR v_product_id IS NOT NULL) THEN
    SELECT COUNT(*) INTO v_candidate_count
    FROM public.saas_checkout_intents ci
    WHERE lower(COALESCE(ci.customer_email, ci.requested_by_email, '')) = v_customer_email
      AND ci.status IN ('pending', 'awaiting_payment')
      AND ci.expires_at > (v_now - interval '72 hours')
      AND (
        (v_offer_id IS NOT NULL AND ci.kiwify_offer_id = v_offer_id)
        OR (v_offer_id IS NULL AND v_product_id IS NOT NULL AND ci.kiwify_product_id = v_product_id)
      );

    IF v_candidate_count = 1 THEN
      SELECT * INTO v_intent
      FROM public.saas_checkout_intents ci
      WHERE lower(COALESCE(ci.customer_email, ci.requested_by_email, '')) = v_customer_email
        AND ci.status IN ('pending', 'awaiting_payment')
        AND ci.expires_at > (v_now - interval '72 hours')
        AND (
          (v_offer_id IS NOT NULL AND ci.kiwify_offer_id = v_offer_id)
          OR (v_offer_id IS NULL AND v_product_id IS NOT NULL AND ci.kiwify_product_id = v_product_id)
        )
      ORDER BY ci.created_at DESC
      LIMIT 1
      FOR UPDATE;

      IF v_intent.id IS NOT NULL THEN
        v_resolved_org_id := v_intent.organization_id;
        v_resolved_plan_id := v_intent.plan_id;
        v_resolved_cycle := v_intent.billing_cycle;
        v_expected_final := v_intent.expected_amount;

        IF v_intent.invoice_id IS NOT NULL THEN
          SELECT * INTO v_invoice
          FROM public.saas_invoices
          WHERE id = v_intent.invoice_id
          FOR UPDATE;
        END IF;
      END IF;
    END IF;
  END IF;

  -- Se ainda não houve correlação segura -> NÃO ativar licença e enviar para fila de não conciliados
  IF v_resolved_org_id IS NULL THEN
    UPDATE public.saas_payment_webhook_events
    SET
      processing_status = 'unreconciled',
      reconciliation_status = 'unreconciled',
      error_message = 'UNRECONCILED: Organização ou intent de checkout não identificado de forma inequívoca.',
      processed_at = v_now
    WHERE id = v_event_row_id;

    INSERT INTO public.saas_audit_logs (
      actor_role, action, entity, entity_id, reason, new_state
    )
    VALUES (
      'webhook:' || v_provider,
      'kiwify_webhook_unreconciled',
      'saas_payment_webhook_events',
      v_event_row_id::text,
      'Evento Kiwify recebido sem correlação inequívoca; aguardando conciliação manual no Super Admin.',
      jsonb_build_object(
        'provider_event_id', v_event_id,
        'event_type', v_event_type,
        'order_id', v_order_id,
        'subscription_id', v_sub_id,
        'offer_id', v_offer_id,
        'product_id', v_product_id,
        'customer_email', v_customer_email,
        'paid_amount', p_paid_amount
      )
    );

    RETURN jsonb_build_object(
      'success', true,
      'unreconciled', true,
      'reason', 'correlation_not_found',
      'event_id', v_event_row_id
    );
  END IF;

  -- Travar organização e assinatura alvo
  SELECT * INTO v_org
  FROM public.organizations
  WHERE id = v_resolved_org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    UPDATE public.saas_payment_webhook_events
    SET
      processing_status = 'rejected',
      reconciliation_status = 'rejected',
      error_message = 'ORG_NOT_FOUND',
      processed_at = v_now
    WHERE id = v_event_row_id;

    RETURN jsonb_build_object('success', false, 'code', 'ORG_NOT_FOUND', 'error', 'Organização vinculada não encontrada.');
  END IF;

  IF v_sub.id IS NULL THEN
    SELECT * INTO v_sub
    FROM public.saas_subscriptions
    WHERE organization_id = v_org.id
    FOR UPDATE;
  END IF;

  -- Se o evento trouxer offer_id mapeado no banco, validar consistência de plano/ciclo
  IF v_offer_id IS NOT NULL THEN
    SELECT * INTO v_mapping
    FROM public.saas_kiwify_plan_mappings
    WHERE kiwify_offer_id = v_offer_id
      AND is_active = true
    LIMIT 1;
  END IF;

  IF v_mapping.id IS NOT NULL THEN
    IF v_resolved_plan_id IS NOT NULL AND v_mapping.plan_id <> v_resolved_plan_id THEN
      UPDATE public.saas_payment_webhook_events
      SET
        processing_status = 'unreconciled',
        reconciliation_status = 'unreconciled',
        organization_id = v_org.id,
        checkout_intent_id = v_intent.id,
        invoice_id = v_invoice.id,
        error_message = 'PLAN_OFFER_MISMATCH: Offer ID recebido pertence a plano diferente do intent.',
        processed_at = v_now
      WHERE id = v_event_row_id;

      RETURN jsonb_build_object(
        'success', false,
        'unreconciled', true,
        'code', 'PLAN_OFFER_MISMATCH',
        'error', 'Oferta Kiwify divergente do plano registrado na intenção de checkout.'
      );
    END IF;
    v_resolved_plan_id := COALESCE(v_resolved_plan_id, v_mapping.plan_id);
    v_resolved_cycle := COALESCE(v_resolved_cycle, v_mapping.billing_cycle);
  ELSIF v_resolved_plan_id IS NOT NULL AND v_resolved_cycle IN ('monthly', 'quarterly', 'yearly') THEN
    SELECT * INTO v_mapping
    FROM public.saas_kiwify_plan_mappings
    WHERE plan_id = v_resolved_plan_id
      AND billing_cycle = v_resolved_cycle
    LIMIT 1;

    -- Se já existe offer_id configurado para este plano/ciclo e veio outro offer_id diferente, envia para revisão
    IF v_mapping.id IS NOT NULL
       AND NULLIF(trim(COALESCE(v_mapping.kiwify_offer_id, '')), '') IS NOT NULL
       AND v_offer_id IS NOT NULL
       AND v_mapping.kiwify_offer_id <> v_offer_id THEN
      UPDATE public.saas_payment_webhook_events
      SET
        processing_status = 'unreconciled',
        reconciliation_status = 'unreconciled',
        organization_id = v_org.id,
        checkout_intent_id = v_intent.id,
        invoice_id = v_invoice.id,
        error_message = format('OFFER_ID_MISMATCH: esperado %s, recebido %s', v_mapping.kiwify_offer_id, v_offer_id),
        processed_at = v_now
      WHERE id = v_event_row_id;

      RETURN jsonb_build_object(
        'success', false,
        'unreconciled', true,
        'code', 'OFFER_ID_MISMATCH',
        'error', 'Offer ID da Kiwify não corresponde ao mapeamento oficial do plano.'
      );
    END IF;
  END IF;

  IF v_resolved_plan_id IS NULL THEN
    v_resolved_plan_id := v_org.plan_id;
  END IF;
  IF v_resolved_cycle IS NULL OR v_resolved_cycle NOT IN ('monthly', 'quarterly', 'yearly') THEN
    v_resolved_cycle := CASE WHEN v_org.billing_cycle IN ('monthly', 'quarterly', 'yearly') THEN v_org.billing_cycle ELSE 'monthly' END;
  END IF;

  SELECT * INTO v_plan
  FROM public.plans
  WHERE id = v_resolved_plan_id;

  IF NOT FOUND OR v_plan.code = 'trial' OR v_plan.price_monthly <= 0 THEN
    UPDATE public.saas_payment_webhook_events
    SET
      processing_status = 'unreconciled',
      reconciliation_status = 'unreconciled',
      organization_id = v_org.id,
      error_message = 'INVALID_COMMERCIAL_PLAN: Plano pago válido não identificado para este evento.',
      processed_at = v_now
    WHERE id = v_event_row_id;

    RETURN jsonb_build_object(
      'success', true,
      'unreconciled', true,
      'reason', 'invalid_commercial_plan',
      'event_id', v_event_row_id
    );
  END IF;

  -- Calcular valor oficial esperado diretamente no banco (fonte única de verdade)
  SELECT pcalc.final_amount INTO v_expected_final
  FROM public.medsync_compute_plan_pricing(
    v_plan.price_monthly,
    v_plan.quarterly_discount_percent,
    v_plan.yearly_discount_percent,
    v_resolved_cycle
  ) pcalc;

  v_months := CASE v_resolved_cycle WHEN 'yearly' THEN 12 WHEN 'quarterly' THEN 3 ELSE 1 END;

  UPDATE public.saas_payment_webhook_events
  SET
    organization_id = v_org.id,
    checkout_intent_id = v_intent.id,
    invoice_id = v_invoice.id,
    expected_amount = v_expected_final,
    reconciliation_status = 'matched'
  WHERE id = v_event_row_id;

  -- ------------------------------------------------------------------------
  -- TRATAMENTO POR TIPO DE EVENTO KIWIFY
  -- ------------------------------------------------------------------------

  -- A. PAGAMENTO PENDENTE (PIX GERADO / BOLETO GERADO) — NUNCA ATIVA LICENÇA
  IF v_event_type IN ('pix_created', 'billet_created', 'waiting_payment', 'boleto_created') THEN
    IF v_intent.id IS NOT NULL THEN
      UPDATE public.saas_checkout_intents
      SET
        status = 'awaiting_payment',
        last_webhook_event_id = v_event_row_id,
        updated_at = v_now
      WHERE id = v_intent.id AND status IN ('pending', 'awaiting_payment');
    END IF;

    IF v_invoice.id IS NOT NULL THEN
      UPDATE public.saas_invoices
      SET
        payment_method = COALESCE(v_payment_method, CASE WHEN v_event_type LIKE 'pix%' THEN 'pix' ELSE 'boleto' END, payment_method),
        payment_provider = v_provider,
        checkout_intent_id = COALESCE(checkout_intent_id, v_intent.id),
        external_order_id = COALESCE(v_order_id, external_order_id),
        kiwify_subscription_id = COALESCE(v_sub_id, kiwify_subscription_id),
        kiwify_product_id = COALESCE(v_product_id, kiwify_product_id),
        kiwify_offer_id = COALESCE(v_offer_id, kiwify_offer_id),
        updated_at = v_now
      WHERE id = v_invoice.id AND status IN ('pending', 'overdue');
    END IF;

    -- Só altera para PAGAMENTO_PENDENTE se organização já estava expirada/inadimplente (mantendo bloqueio de escrita)
    IF COALESCE(v_org.license_status, '') IN ('TESTE_EXPIRADO', 'INADIMPLENTE') THEN
      UPDATE public.organizations
      SET
        license_status = 'PAGAMENTO_PENDENTE',
        status_reason = format('Cobrança %s aguardando compensação via Kiwify (%s).', COALESCE(v_payment_method, v_event_type), COALESCE(v_order_id, v_event_id)),
        updated_at = v_now
      WHERE id = v_org.id;

      UPDATE public.saas_subscriptions
      SET
        license_status = 'PAGAMENTO_PENDENTE',
        last_event_type = v_event_type,
        last_event_at = v_now,
        updated_at = v_now
      WHERE organization_id = v_org.id;
    END IF;

    INSERT INTO public.saas_audit_logs (
      actor_role, target_organization_id, action, entity, entity_id, reason, new_state
    )
    VALUES (
      'webhook:' || v_provider,
      v_org.id,
      'kiwify_payment_pending',
      'saas_payment_webhook_events',
      v_event_row_id::text,
      format('Evento %s registrado sem ativação de licença até compensação.', v_event_type),
      jsonb_build_object('order_id', v_order_id, 'payment_method', v_payment_method, 'expected_amount', v_expected_final)
    );

    UPDATE public.saas_payment_webhook_events
    SET processing_status = 'processed', processed_at = v_now
    WHERE id = v_event_row_id;

    RETURN jsonb_build_object(
      'success', true,
      'processed', true,
      'license_activated', false,
      'pending_payment', true,
      'event_id', v_event_row_id,
      'organization_id', v_org.id
    );
  END IF;

  -- B. PAGAMENTO RECUSADO / REJEITADO — NUNCA ATIVA LICENÇA
  IF v_event_type IN ('order_rejected', 'order_refused', 'refused', 'payment_failed') THEN
    IF v_intent.id IS NOT NULL THEN
      UPDATE public.saas_checkout_intents
      SET
        status = 'failed',
        last_webhook_event_id = v_event_row_id,
        updated_at = v_now
      WHERE id = v_intent.id AND status IN ('pending', 'awaiting_payment');
    END IF;

    IF v_invoice.id IS NOT NULL AND v_invoice.status = 'pending' THEN
      UPDATE public.saas_invoices
      SET
        status = 'cancelled',
        payment_provider = v_provider,
        external_order_id = COALESCE(v_order_id, external_order_id),
        updated_at = v_now
      WHERE id = v_invoice.id;
    END IF;

    UPDATE public.saas_subscriptions
    SET
      last_event_type = v_event_type,
      last_event_at = v_now,
      updated_at = v_now
    WHERE organization_id = v_org.id;

    INSERT INTO public.saas_audit_logs (
      actor_role, target_organization_id, action, entity, entity_id, reason, new_state
    )
    VALUES (
      'webhook:' || v_provider,
      v_org.id,
      'kiwify_order_rejected',
      'saas_payment_webhook_events',
      v_event_row_id::text,
      format('Pagamento recusado pela Kiwify (%s). Licença não ativada.', COALESCE(v_order_id, v_event_id)),
      jsonb_build_object('order_id', v_order_id, 'event_type', v_event_type)
    );

    UPDATE public.saas_payment_webhook_events
    SET processing_status = 'processed', processed_at = v_now
    WHERE id = v_event_row_id;

    RETURN jsonb_build_object(
      'success', true,
      'processed', true,
      'license_activated', false,
      'rejected', true,
      'event_id', v_event_row_id,
      'organization_id', v_org.id
    );
  END IF;

  -- C. APROVAÇÃO DE COMPRA OU RENOVAÇÃO DE ASSINATURA
  IF v_event_type IN ('order_approved', 'subscription_renewed', 'paid', 'approved') THEN
    IF v_order_id IS NULL THEN
      UPDATE public.saas_payment_webhook_events
      SET processing_status = 'rejected', reconciliation_status = 'rejected', error_message = 'MISSING_ORDER_ID', processed_at = v_now
      WHERE id = v_event_row_id;
      RETURN jsonb_build_object('success', false, 'code', 'MISSING_ORDER_ID', 'error', 'Identificador do pedido (order_id) obrigatório.');
    END IF;

    IF v_currency <> 'BRL' THEN
      UPDATE public.saas_payment_webhook_events
      SET processing_status = 'rejected', reconciliation_status = 'rejected', error_message = format('CURRENCY_MISMATCH:%s', v_currency), processed_at = v_now
      WHERE id = v_event_row_id;
      RETURN jsonb_build_object('success', false, 'code', 'CURRENCY_MISMATCH', 'error', 'Moeda recebida diferente de BRL.');
    END IF;

    IF p_paid_amount IS NULL
       OR p_paid_amount <= 0
       OR abs(p_paid_amount - v_expected_final) > 0.01 THEN
      UPDATE public.saas_payment_webhook_events
      SET
        processing_status = 'rejected',
        reconciliation_status = 'unreconciled',
        error_message = format('AMOUNT_MISMATCH: pago=%s, esperado=%s', COALESCE(p_paid_amount::text, 'null'), v_expected_final::text),
        processed_at = v_now
      WHERE id = v_event_row_id;

      INSERT INTO public.saas_audit_logs (
        actor_role, target_organization_id, action, entity, entity_id, reason, new_state
      )
      VALUES (
        'webhook:' || v_provider,
        v_org.id,
        'kiwify_amount_mismatch',
        'saas_payment_webhook_events',
        v_event_row_id::text,
        'Liberação automática bloqueada por divergência entre valor pago na Kiwify e valor oficial no Supabase.',
        jsonb_build_object('paid_amount', p_paid_amount, 'expected_amount', v_expected_final, 'plan_code', v_plan.code, 'cycle', v_resolved_cycle)
      );

      RETURN jsonb_build_object(
        'success', false,
        'code', 'AMOUNT_MISMATCH',
        'error', 'Valor pago na Kiwify diverge do valor oficial do plano/ciclo.'
      );
    END IF;

    -- Calcular janela de validade da licença:
    -- Em renovação antecipada, estende a partir de GREATEST(now(), vigência atual)
    IF v_event_type = 'subscription_renewed' THEN
      v_period_start := GREATEST(v_now, COALESCE(v_sub.current_period_end, v_org.access_until, v_org.subscription_renews_at, v_now));
    ELSE
      v_period_start := v_now;
    END IF;
    v_period_end := CASE
      WHEN p_access_until IS NOT NULL AND p_access_until > v_period_start THEN p_access_until
      ELSE v_period_start + make_interval(months => v_months)
    END;

    -- Liquidar fatura vinculada ou registrar fatura de renovação paga
    IF v_invoice.id IS NOT NULL AND v_invoice.status IN ('pending', 'overdue') THEN
      UPDATE public.saas_invoices
      SET
        status = 'paid',
        subscription_id = COALESCE(subscription_id, v_sub.id),
        checkout_intent_id = COALESCE(checkout_intent_id, v_intent.id),
        payment_method = COALESCE(v_payment_method, payment_method),
        payment_provider = v_provider,
        external_order_id = v_order_id,
        kiwify_subscription_id = COALESCE(v_sub_id, kiwify_subscription_id),
        kiwify_product_id = COALESCE(v_product_id, kiwify_product_id),
        kiwify_offer_id = COALESCE(v_offer_id, kiwify_offer_id),
        paid_at = v_now,
        updated_at = v_now
      WHERE id = v_invoice.id;
    ELSE
      -- Evitar duplicidade de fatura já paga para o mesmo external_order_id
      SELECT * INTO v_invoice
      FROM public.saas_invoices
      WHERE organization_id = v_org.id
        AND external_order_id = v_order_id
      LIMIT 1
      FOR UPDATE;

      IF NOT FOUND THEN
        v_renewal_ref := CASE WHEN v_event_type = 'subscription_renewed' THEN 'REN-' ELSE 'KIW-' END
          || upper(substr(v_org.id::text, 1, 8)) || '-' || substr(md5(v_order_id || v_event_id), 1, 8);

        INSERT INTO public.saas_invoices (
          organization_id, subscription_id, checkout_intent_id, plan_id, billing_cycle,
          reference_code, gross_amount, discount_percent, final_amount, currency, status,
          payment_method, payment_provider, external_order_id, kiwify_subscription_id,
          kiwify_product_id, kiwify_offer_id, due_date, paid_at, metadata
        )
        SELECT
          v_org.id, v_sub.id, v_intent.id, v_plan.id, v_resolved_cycle,
          v_renewal_ref, pcalc.gross_amount, pcalc.discount_percent, v_expected_final, 'BRL', 'paid',
          v_payment_method, v_provider, v_order_id, v_sub_id,
          v_product_id, v_offer_id, v_now, v_now,
          jsonb_build_object('source', 'kiwify_webhook', 'event_type', v_event_type, 'provider_event_id', v_event_id)
        FROM public.medsync_compute_plan_pricing(
          v_plan.price_monthly,
          v_plan.quarterly_discount_percent,
          v_plan.yearly_discount_percent,
          v_resolved_cycle
        ) pcalc
        RETURNING * INTO v_invoice;
      END IF;
    END IF;

    IF v_intent.id IS NOT NULL THEN
      UPDATE public.saas_checkout_intents
      SET
        status = 'completed',
        invoice_id = COALESCE(invoice_id, v_invoice.id),
        completed_at = COALESCE(completed_at, v_now),
        last_webhook_event_id = v_event_row_id,
        updated_at = v_now
      WHERE id = v_intent.id;
    END IF;

    UPDATE public.organizations
    SET
      plan_id = v_plan.id,
      billing_cycle = v_resolved_cycle,
      license_status = 'ATIVA',
      status = 'active',
      cancel_at_period_end = false,
      access_until = v_period_end,
      grace_until = NULL,
      subscription_renews_at = v_period_end,
      status_reason = format('Assinatura confirmada via Kiwify (%s · Pedido %s).', v_event_type, v_order_id),
      updated_at = v_now
    WHERE id = v_org.id;

    INSERT INTO public.saas_subscriptions (
      organization_id, plan_id, billing_cycle, license_status,
      current_period_start, current_period_end, next_due_date, access_until, grace_until,
      unit_monthly_price, discount_percent, final_cycle_amount,
      payment_provider, external_subscription_id, kiwify_product_id, kiwify_offer_id,
      last_kiwify_order_id, cancel_at_period_end, cancelled_at, cancellation_reason,
      last_event_type, last_event_at, updated_at
    )
    SELECT
      v_org.id, v_plan.id, v_resolved_cycle, 'ATIVA',
      v_period_start, v_period_end, v_period_end, v_period_end, NULL,
      v_plan.price_monthly, pcalc.discount_percent, v_expected_final,
      v_provider, COALESCE(v_sub_id, v_sub.external_subscription_id),
      COALESCE(v_product_id, v_sub.kiwify_product_id),
      COALESCE(v_offer_id, v_sub.kiwify_offer_id),
      v_order_id, false, NULL, NULL,
      v_event_type, v_now, v_now
    FROM public.medsync_compute_plan_pricing(
      v_plan.price_monthly,
      v_plan.quarterly_discount_percent,
      v_plan.yearly_discount_percent,
      v_resolved_cycle
    ) pcalc
    ON CONFLICT (organization_id) DO UPDATE SET
      plan_id = EXCLUDED.plan_id,
      billing_cycle = EXCLUDED.billing_cycle,
      license_status = 'ATIVA',
      current_period_start = EXCLUDED.current_period_start,
      current_period_end = EXCLUDED.current_period_end,
      next_due_date = EXCLUDED.next_due_date,
      access_until = EXCLUDED.access_until,
      grace_until = NULL,
      unit_monthly_price = EXCLUDED.unit_monthly_price,
      discount_percent = EXCLUDED.discount_percent,
      final_cycle_amount = EXCLUDED.final_cycle_amount,
      payment_provider = EXCLUDED.payment_provider,
      external_subscription_id = COALESCE(EXCLUDED.external_subscription_id, public.saas_subscriptions.external_subscription_id),
      kiwify_product_id = COALESCE(EXCLUDED.kiwify_product_id, public.saas_subscriptions.kiwify_product_id),
      kiwify_offer_id = COALESCE(EXCLUDED.kiwify_offer_id, public.saas_subscriptions.kiwify_offer_id),
      last_kiwify_order_id = EXCLUDED.last_kiwify_order_id,
      cancel_at_period_end = false,
      cancelled_at = NULL,
      cancellation_reason = NULL,
      last_event_type = EXCLUDED.last_event_type,
      last_event_at = EXCLUDED.last_event_at,
      updated_at = v_now;

    UPDATE public.saas_payment_webhook_events
    SET
      processing_status = 'processed',
      invoice_id = v_invoice.id,
      processed_at = v_now
    WHERE id = v_event_row_id;

    INSERT INTO public.saas_audit_logs (
      actor_role, target_organization_id, action, entity, entity_id, reason, new_state
    )
    VALUES (
      'webhook:' || v_provider,
      v_org.id,
      CASE WHEN v_event_type = 'subscription_renewed' THEN 'kiwify_subscription_renewed' ELSE 'kiwify_order_approved' END,
      'saas_subscriptions',
      v_org.id::text,
      format('Evento Kiwify %s confirmado (%s).', v_event_type, v_order_id),
      jsonb_build_object(
        'license_status', 'ATIVA',
        'plan_code', v_plan.code,
        'billing_cycle', v_resolved_cycle,
        'paid_amount', p_paid_amount,
        'period_start', v_period_start,
        'access_until', v_period_end,
        'order_id', v_order_id,
        'subscription_id', v_sub_id
      )
    );

    RETURN jsonb_build_object(
      'success', true,
      'processed', true,
      'license_activated', true,
      'event_id', v_event_row_id,
      'invoice_id', v_invoice.id,
      'organization_id', v_org.id,
      'access_until', v_period_end
    );
  END IF;

  -- D. ATRASO / INADIMPLÊNCIA (SUBSCRIPTION_LATE) — JANELA DE TOLERÂNCIA DE 3 DIAS
  IF v_event_type IN ('subscription_late', 'subscription_overdue', 'payment_late', 'overdue') THEN
    v_grace_until := COALESCE(
      v_sub.grace_until,
      v_org.grace_until,
      GREATEST(COALESCE(v_sub.access_until, v_sub.current_period_end, v_org.access_until, v_org.subscription_renews_at, v_now), v_now) + interval '3 days'
    );

    IF v_invoice.id IS NOT NULL AND v_invoice.status IN ('pending', 'overdue') THEN
      UPDATE public.saas_invoices
      SET status = 'overdue', updated_at = v_now
      WHERE id = v_invoice.id;
    END IF;

    UPDATE public.organizations
    SET
      license_status = 'INADIMPLENTE',
      status = 'overdue',
      grace_until = v_grace_until,
      status_reason = format(
        'Assinatura em atraso sinalizada pela Kiwify (%s). Tolerância operacional até %s; após esse prazo entra em modo leitura preservando dados clínicos.',
        COALESCE(v_sub_id, v_order_id, v_event_id),
        to_char(v_grace_until AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY')
      ),
      updated_at = v_now
    WHERE id = v_org.id;

    UPDATE public.saas_subscriptions
    SET
      license_status = 'INADIMPLENTE',
      grace_until = v_grace_until,
      last_event_type = v_event_type,
      last_event_at = v_now,
      updated_at = v_now
    WHERE organization_id = v_org.id;

    INSERT INTO public.saas_audit_logs (
      actor_role, target_organization_id, action, entity, entity_id, reason, new_state
    )
    VALUES (
      'webhook:' || v_provider,
      v_org.id,
      'kiwify_subscription_late',
      'saas_subscriptions',
      v_org.id::text,
      'Inadimplência registrada via webhook Kiwify com janela de tolerância de 3 dias.',
      jsonb_build_object(
        'license_status', 'INADIMPLENTE',
        'grace_until', v_grace_until,
        'order_id', v_order_id,
        'subscription_id', v_sub_id
      )
    );

    UPDATE public.saas_payment_webhook_events
    SET processing_status = 'processed', processed_at = v_now
    WHERE id = v_event_row_id;

    RETURN jsonb_build_object(
      'success', true,
      'processed', true,
      'organization_id', v_org.id,
      'license_status', 'INADIMPLENTE',
      'grace_until', v_grace_until
    );
  END IF;

  -- E. CANCELAMENTO DE ASSINATURA (PRESERVA ACESSO ATÉ O FIM DO CICLO JÁ PAGO)
  IF v_event_type IN ('subscription_canceled', 'subscription_cancelled') THEN
    v_paid_until := COALESCE(p_access_until, v_sub.access_until, v_sub.current_period_end, v_org.access_until, v_org.subscription_renews_at);

    IF v_invoice.id IS NOT NULL AND v_invoice.status = 'pending' THEN
      UPDATE public.saas_invoices
      SET status = 'cancelled', updated_at = v_now
      WHERE id = v_invoice.id;
    END IF;

    IF v_paid_until IS NOT NULL AND v_paid_until > v_now THEN
      UPDATE public.organizations
      SET
        license_status = 'CANCELADA',
        status = 'active',
        cancel_at_period_end = true,
        access_until = v_paid_until,
        grace_until = NULL,
        subscription_renews_at = v_paid_until,
        status_reason = format('Assinatura cancelada na Kiwify; acesso pago preservado até %s.', to_char(v_paid_until AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY')),
        updated_at = v_now
      WHERE id = v_org.id;

      UPDATE public.saas_subscriptions
      SET
        license_status = 'CANCELADA',
        cancel_at_period_end = true,
        access_until = v_paid_until,
        grace_until = NULL,
        cancelled_at = COALESCE(cancelled_at, v_now),
        cancellation_reason = 'Cancelamento solicitado via Kiwify (acesso mantido até fim do ciclo pago).',
        last_event_type = v_event_type,
        last_event_at = v_now,
        updated_at = v_now
      WHERE organization_id = v_org.id;
    ELSE
      UPDATE public.organizations
      SET
        license_status = 'CANCELADA',
        status = 'suspended',
        cancel_at_period_end = false,
        access_until = v_now,
        grace_until = NULL,
        subscription_renews_at = v_now,
        status_reason = 'Assinatura cancelada via Kiwify sem ciclo vigente remanescente.',
        updated_at = v_now
      WHERE id = v_org.id;

      UPDATE public.saas_subscriptions
      SET
        license_status = 'CANCELADA',
        cancel_at_period_end = false,
        access_until = v_now,
        grace_until = NULL,
        cancelled_at = COALESCE(cancelled_at, v_now),
        cancellation_reason = 'Cancelamento efetivado via Kiwify.',
        last_event_type = v_event_type,
        last_event_at = v_now,
        updated_at = v_now
      WHERE organization_id = v_org.id;
    END IF;

    INSERT INTO public.saas_audit_logs (
      actor_role, target_organization_id, action, entity, entity_id, reason, new_state
    )
    VALUES (
      'webhook:' || v_provider,
      v_org.id,
      'kiwify_subscription_canceled',
      'saas_subscriptions',
      v_org.id::text,
      'Cancelamento processado via webhook Kiwify.',
      jsonb_build_object(
        'license_status', 'CANCELADA',
        'access_until', COALESCE(v_paid_until, v_now),
        'preserved_until_period_end', (v_paid_until IS NOT NULL AND v_paid_until > v_now)
      )
    );

    UPDATE public.saas_payment_webhook_events
    SET processing_status = 'processed', processed_at = v_now
    WHERE id = v_event_row_id;

    RETURN jsonb_build_object(
      'success', true,
      'processed', true,
      'organization_id', v_org.id,
      'license_status', 'CANCELADA',
      'access_until', COALESCE(v_paid_until, v_now)
    );
  END IF;

  -- F. REEMBOLSO OU CHARGEBACK — SUSPENSÃO PROTETIVA IMEDIATA (PRESERVA DADOS CLÍNICOS)
  IF v_event_type IN ('order_refunded', 'refunded', 'chargeback', 'chargedback') THEN
    IF v_invoice.id IS NOT NULL THEN
      UPDATE public.saas_invoices
      SET status = 'refunded', updated_at = v_now
      WHERE id = v_invoice.id;
    END IF;

    UPDATE public.organizations
    SET
      license_status = 'SUSPENSA',
      status = 'suspended',
      cancel_at_period_end = false,
      access_until = v_now,
      grace_until = NULL,
      status_reason = format('Licença suspensa por %s na Kiwify (%s). Dados clínicos preservados em modo leitura.', v_event_type, COALESCE(v_order_id, v_event_id)),
      updated_at = v_now
    WHERE id = v_org.id;

    UPDATE public.saas_subscriptions
    SET
      license_status = 'SUSPENSA',
      cancel_at_period_end = false,
      access_until = v_now,
      grace_until = NULL,
      cancelled_at = COALESCE(cancelled_at, v_now),
      cancellation_reason = format('Suspensão automática por evento %s.', v_event_type),
      last_event_type = v_event_type,
      last_event_at = v_now,
      updated_at = v_now
    WHERE organization_id = v_org.id;

    INSERT INTO public.saas_audit_logs (
      actor_role, target_organization_id, action, entity, entity_id, reason, new_state
    )
    VALUES (
      'webhook:' || v_provider,
      v_org.id,
      CASE WHEN v_event_type LIKE '%chargeback%' THEN 'kiwify_chargeback' ELSE 'kiwify_order_refunded' END,
      'saas_subscriptions',
      v_org.id::text,
      format('Suspensão imediata por %s sem exclusão de dados clínicos.', v_event_type),
      jsonb_build_object('license_status', 'SUSPENSA', 'order_id', v_order_id)
    );

    UPDATE public.saas_payment_webhook_events
    SET processing_status = 'processed', processed_at = v_now
    WHERE id = v_event_row_id;

    RETURN jsonb_build_object(
      'success', true,
      'processed', true,
      'organization_id', v_org.id,
      'license_status', 'SUSPENSA'
    );
  END IF;

  -- Evento desconhecido / não mapeado -> registra para auditoria sem ativar licença
  UPDATE public.saas_payment_webhook_events
  SET
    processing_status = 'ignored',
    reconciliation_status = 'ignored',
    error_message = 'UNHANDLED_EVENT_TYPE:' || v_event_type,
    processed_at = v_now
  WHERE id = v_event_row_id;

  RETURN jsonb_build_object(
    'success', true,
    'ignored', true,
    'reason', 'unhandled_event_type',
    'event_id', v_event_row_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_process_kiwify_webhook_event(
  TEXT, TEXT, TEXT, BOOLEAN, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, TEXT, TIMESTAMPTZ, JSONB, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.medsync_process_kiwify_webhook_event(
  TEXT, TEXT, TEXT, BOOLEAN, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, TEXT, TIMESTAMPTZ, JSONB, JSONB
) TO service_role;

-- ----------------------------------------------------------------------------
-- 7. RPC DE CONCILIAÇÃO MANUAL AUDITADA PELO SUPER ADMIN
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.medsync_reconcile_webhook_event(
  p_webhook_event_id UUID,
  p_organization_id UUID,
  p_plan_id UUID,
  p_billing_cycle TEXT,
  p_apply_license_activation BOOLEAN,
  p_actor_user_id UUID,
  p_actor_profile_id UUID,
  p_actor_email TEXT,
  p_notes TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_evt public.saas_payment_webhook_events%ROWTYPE;
  v_org public.organizations%ROWTYPE;
  v_plan public.plans%ROWTYPE;
  v_existing_inv public.saas_invoices%ROWTYPE;
  v_cycle TEXT := lower(trim(COALESCE(p_billing_cycle, 'monthly')));
  v_notes TEXT := trim(COALESCE(p_notes, ''));
  v_months INT := 1;
  v_period_end TIMESTAMPTZ;
  v_expected_final NUMERIC := 0.00;
  v_gross NUMERIC := 0.00;
  v_disc NUMERIC := 0.00;
  v_invoice_id UUID;
BEGIN
  IF p_webhook_event_id IS NULL OR p_organization_id IS NULL OR p_plan_id IS NULL THEN
    RAISE EXCEPTION 'RECONCILE_INVALID_PARAMS: Evento, organização e plano são obrigatórios.';
  END IF;
  IF length(v_notes) < 5 THEN
    RAISE EXCEPTION 'RECONCILE_NOTES_REQUIRED: Informe justificativa de conciliação (mínimo 5 caracteres).';
  END IF;
  IF v_cycle NOT IN ('monthly', 'quarterly', 'yearly') THEN
    RAISE EXCEPTION 'RECONCILE_INVALID_CYCLE: Ciclo inválido.';
  END IF;

  SELECT * INTO v_evt
  FROM public.saas_payment_webhook_events
  WHERE id = p_webhook_event_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'WEBHOOK_EVENT_NOT_FOUND: Evento não encontrado.';
  END IF;

  IF v_evt.reconciliation_status = 'reconciled_manually' THEN
    RETURN jsonb_build_object('success', true, 'idempotent', true, 'event_id', v_evt.id);
  END IF;

  SELECT * INTO v_org
  FROM public.organizations
  WHERE id = p_organization_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORG_NOT_FOUND: Organização não encontrada.';
  END IF;

  SELECT * INTO v_plan
  FROM public.plans
  WHERE id = p_plan_id;

  IF NOT FOUND OR v_plan.code = 'trial' OR v_plan.price_monthly <= 0 THEN
    RAISE EXCEPTION 'PLAN_INVALID: Selecione um plano comercial pago válido.';
  END IF;

  SELECT pcalc.gross_amount, pcalc.discount_percent, pcalc.final_amount
  INTO v_gross, v_disc, v_expected_final
  FROM public.medsync_compute_plan_pricing(
    v_plan.price_monthly,
    v_plan.quarterly_discount_percent,
    v_plan.yearly_discount_percent,
    v_cycle
  ) pcalc;

  v_months := CASE v_cycle WHEN 'yearly' THEN 12 WHEN 'quarterly' THEN 3 ELSE 1 END;
  v_period_end := v_now + make_interval(months => v_months);

  IF COALESCE(p_apply_license_activation, true) THEN
    IF v_evt.invoice_id IS NOT NULL THEN
      SELECT * INTO v_existing_inv
      FROM public.saas_invoices
      WHERE id = v_evt.invoice_id
      FOR UPDATE;
    END IF;

    IF v_existing_inv.id IS NOT NULL AND v_existing_inv.status IN ('pending', 'overdue') THEN
      UPDATE public.saas_invoices
      SET
        plan_id = v_plan.id,
        billing_cycle = v_cycle,
        gross_amount = v_gross,
        discount_percent = v_disc,
        final_amount = COALESCE(NULLIF(v_evt.paid_amount, 0), v_expected_final),
        status = 'paid',
        payment_method = COALESCE(v_evt.payment_method, payment_method, 'kiwify'),
        payment_provider = 'kiwify',
        external_order_id = COALESCE(v_evt.kiwify_order_id, external_order_id),
        kiwify_subscription_id = COALESCE(v_evt.kiwify_subscription_id, kiwify_subscription_id),
        kiwify_product_id = COALESCE(v_evt.kiwify_product_id, kiwify_product_id),
        kiwify_offer_id = COALESCE(v_evt.kiwify_offer_id, kiwify_offer_id),
        paid_at = v_now,
        manual_confirmation_reason = v_notes,
        confirmed_by_profile_id = p_actor_profile_id,
        confirmed_by_email = p_actor_email,
        updated_at = v_now
      WHERE id = v_existing_inv.id
      RETURNING id INTO v_invoice_id;
    ELSE
      INSERT INTO public.saas_invoices (
        organization_id, checkout_intent_id, plan_id, billing_cycle, reference_code,
        gross_amount, discount_percent, final_amount, currency, status,
        payment_method, payment_provider, external_order_id, kiwify_subscription_id,
        kiwify_product_id, kiwify_offer_id, due_date, paid_at,
        manual_confirmation_reason, confirmed_by_profile_id, confirmed_by_email, metadata
      )
      VALUES (
        v_org.id, v_evt.checkout_intent_id, v_plan.id, v_cycle,
        'REC-' || upper(substr(v_org.id::text, 1, 8)) || '-' || substr(md5(v_evt.id::text), 1, 8),
        v_gross, v_disc, COALESCE(NULLIF(v_evt.paid_amount, 0), v_expected_final), COALESCE(v_evt.currency, 'BRL'), 'paid',
        COALESCE(v_evt.payment_method, 'kiwify'), 'kiwify', v_evt.kiwify_order_id, v_evt.kiwify_subscription_id,
        v_evt.kiwify_product_id, v_evt.kiwify_offer_id, v_now, v_now,
        v_notes, p_actor_profile_id, p_actor_email,
        jsonb_build_object('reconciled_webhook_event_id', v_evt.id)
      )
      ON CONFLICT (reference_code) DO UPDATE
        SET status = 'paid', paid_at = v_now, updated_at = v_now
      RETURNING id INTO v_invoice_id;
    END IF;

    IF v_evt.checkout_intent_id IS NOT NULL THEN
      UPDATE public.saas_checkout_intents
      SET
        status = 'completed',
        invoice_id = COALESCE(invoice_id, v_invoice_id),
        completed_at = COALESCE(completed_at, v_now),
        last_webhook_event_id = v_evt.id,
        updated_at = v_now
      WHERE id = v_evt.checkout_intent_id;
    END IF;

    UPDATE public.organizations
    SET
      plan_id = v_plan.id,
      billing_cycle = v_cycle,
      license_status = 'ATIVA',
      status = 'active',
      cancel_at_period_end = false,
      access_until = v_period_end,
      grace_until = NULL,
      subscription_renews_at = v_period_end,
      status_reason = format('Conciliação manual de evento Kiwify (%s): %s', COALESCE(v_evt.kiwify_order_id, v_evt.provider_event_id), v_notes),
      updated_at = v_now
    WHERE id = v_org.id;

    INSERT INTO public.saas_subscriptions (
      organization_id, plan_id, billing_cycle, license_status,
      current_period_start, current_period_end, next_due_date, access_until, grace_until,
      unit_monthly_price, discount_percent, final_cycle_amount,
      payment_provider, external_subscription_id, kiwify_product_id, kiwify_offer_id,
      last_kiwify_order_id, cancel_at_period_end, cancelled_at, cancellation_reason,
      last_event_type, last_event_at, updated_by, updated_at
    )
    VALUES (
      v_org.id, v_plan.id, v_cycle, 'ATIVA',
      v_now, v_period_end, v_period_end, v_period_end, NULL,
      v_plan.price_monthly, v_disc, v_expected_final,
      'kiwify', v_evt.kiwify_subscription_id, v_evt.kiwify_product_id, v_evt.kiwify_offer_id,
      v_evt.kiwify_order_id, false, NULL, NULL,
      v_evt.event_type, v_now, p_actor_profile_id, v_now
    )
    ON CONFLICT (organization_id) DO UPDATE SET
      plan_id = EXCLUDED.plan_id,
      billing_cycle = EXCLUDED.billing_cycle,
      license_status = 'ATIVA',
      current_period_start = EXCLUDED.current_period_start,
      current_period_end = EXCLUDED.current_period_end,
      next_due_date = EXCLUDED.next_due_date,
      access_until = EXCLUDED.access_until,
      grace_until = NULL,
      unit_monthly_price = EXCLUDED.unit_monthly_price,
      discount_percent = EXCLUDED.discount_percent,
      final_cycle_amount = EXCLUDED.final_cycle_amount,
      payment_provider = 'kiwify',
      external_subscription_id = COALESCE(EXCLUDED.external_subscription_id, public.saas_subscriptions.external_subscription_id),
      kiwify_product_id = COALESCE(EXCLUDED.kiwify_product_id, public.saas_subscriptions.kiwify_product_id),
      kiwify_offer_id = COALESCE(EXCLUDED.kiwify_offer_id, public.saas_subscriptions.kiwify_offer_id),
      last_kiwify_order_id = COALESCE(EXCLUDED.last_kiwify_order_id, public.saas_subscriptions.last_kiwify_order_id),
      cancel_at_period_end = false,
      cancelled_at = NULL,
      cancellation_reason = NULL,
      last_event_type = EXCLUDED.last_event_type,
      last_event_at = EXCLUDED.last_event_at,
      updated_by = EXCLUDED.updated_by,
      updated_at = v_now;
  END IF;

  UPDATE public.saas_payment_webhook_events
  SET
    organization_id = v_org.id,
    invoice_id = COALESCE(v_invoice_id, invoice_id),
    expected_amount = v_expected_final,
    processing_status = 'processed',
    reconciliation_status = 'reconciled_manually',
    reconciled_by_profile_id = p_actor_profile_id,
    reconciled_by_email = p_actor_email,
    reconciled_at = v_now,
    reconciliation_notes = v_notes,
    processed_at = v_now
  WHERE id = v_evt.id;

  INSERT INTO public.saas_audit_logs (
    actor_user_id, actor_profile_id, actor_email, actor_role,
    target_organization_id, action, entity, entity_id, reason, new_state
  )
  VALUES (
    p_actor_user_id,
    p_actor_profile_id,
    p_actor_email,
    'super_admin',
    v_org.id,
    'reconcile_kiwify_webhook_event',
    'saas_payment_webhook_events',
    v_evt.id::text,
    v_notes,
    jsonb_build_object(
      'webhook_event_id', v_evt.id,
      'provider_event_id', v_evt.provider_event_id,
      'plan_code', v_plan.code,
      'billing_cycle', v_cycle,
      'license_activated', COALESCE(p_apply_license_activation, true),
      'invoice_id', v_invoice_id
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'event_id', v_evt.id,
    'organization_id', v_org.id,
    'invoice_id', v_invoice_id,
    'license_activated', COALESCE(p_apply_license_activation, true)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_reconcile_webhook_event(
  UUID, UUID, UUID, TEXT, BOOLEAN, UUID, UUID, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.medsync_reconcile_webhook_event(
  UUID, UUID, UUID, TEXT, BOOLEAN, UUID, UUID, TEXT, TEXT
) TO service_role;
