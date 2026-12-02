-- ============================================================================
-- NEXCLIN — SCRIPT DE DIAGNÓSTICO SOMENTE LEITURA (KIWIFY + SUBSCRIPTIONS)
-- Projeto Supabase: knmzzndugadmklzzgtaa
-- Seguro para execução no Supabase SQL Editor (ZERO mutações / ZERO DDL / ZERO DML)
-- ============================================================================

-- 1. Histórico de migrations registradas pelo Supabase CLI (se a tabela existir)
SELECT version, name
FROM supabase_migrations.schema_migrations
WHERE version >= '20261109000000'
ORDER BY version;

-- 2. Tabelas SaaS / Kiwify existentes e status de RLS
SELECT
  n.nspname AS schema_name,
  c.relname AS table_name,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
  AND c.relname IN (
    'plans',
    'organizations',
    'saas_subscriptions',
    'saas_invoices',
    'saas_kiwify_plan_mappings',
    'saas_checkout_intents',
    'saas_payment_webhook_events',
    'saas_audit_logs',
    'user_profiles'
  )
ORDER BY c.relname;

-- 3. Colunas das tabelas impactadas (confirma colunas ausentes ou divergentes)
SELECT
  table_name,
  ordinal_position,
  column_name,
  data_type,
  is_nullable,
  column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN (
    'plans',
    'organizations',
    'saas_subscriptions',
    'saas_invoices',
    'saas_kiwify_plan_mappings',
    'saas_checkout_intents',
    'saas_payment_webhook_events'
  )
ORDER BY table_name, ordinal_position;

-- 4. Funções críticas da integração e código-fonte atual no PostgreSQL
SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS arguments,
  p.prosecdef AS is_security_definer,
  p.proconfig AS config_settings,
  pg_get_functiondef(p.oid) AS definition
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'medsync_compute_plan_pricing',
    'medsync_sync_kiwify_mapping_expected_amounts',
    'medsync_sync_checkout_intent_aliases',
    'medsync_org_has_active_write_access',
    'medsync_process_kiwify_webhook_event',
    'medsync_reconcile_webhook_event'
  )
ORDER BY p.proname;

-- 5. Triggers existentes nas tabelas SaaS / Kiwify
SELECT
  event_object_table AS table_name,
  trigger_name,
  action_timing,
  event_manipulation,
  action_statement
FROM information_schema.triggers
WHERE trigger_schema = 'public'
  AND event_object_table IN (
    'plans',
    'saas_kiwify_plan_mappings',
    'saas_checkout_intents',
    'saas_invoices',
    'saas_payment_webhook_events',
    'saas_audit_logs'
  )
ORDER BY event_object_table, trigger_name;

-- 6. Policies RLS das tabelas SaaS / Kiwify
SELECT
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'plans',
    'saas_kiwify_plan_mappings',
    'saas_checkout_intents',
    'saas_invoices',
    'saas_payment_webhook_events',
    'saas_subscriptions',
    'saas_audit_logs'
  )
ORDER BY tablename, policyname;

-- 7. Índices das tabelas SaaS / Kiwify
SELECT
  tablename,
  indexname,
  indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN (
    'plans',
    'saas_subscriptions',
    'saas_invoices',
    'saas_kiwify_plan_mappings',
    'saas_checkout_intents',
    'saas_payment_webhook_events'
  )
ORDER BY tablename, indexname;

-- 8. Estado atual da tabela comercial oficial em public.plans
SELECT
  id,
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
  has_patient_sharing,
  has_whatsapp_automation,
  has_custom_website,
  has_financial_module,
  has_advanced_reports,
  display_order,
  is_active
FROM public.plans
ORDER BY display_order, code;

-- 9. Os 6 mapeamentos Kiwify (verifica expected_amount e preserva IDs reais cadastrados)
SELECT
  m.id,
  p.code AS plan_code,
  p.name AS plan_name,
  m.billing_cycle,
  m.expected_amount,
  m.kiwify_product_id,
  m.kiwify_offer_id,
  m.kiwify_checkout_url,
  m.is_active,
  m.updated_at
FROM public.saas_kiwify_plan_mappings m
JOIN public.plans p ON p.id = m.plan_id
ORDER BY p.display_order,
  CASE m.billing_cycle WHEN 'monthly' THEN 1 WHEN 'quarterly' THEN 2 ELSE 3 END;

-- 10. Contagens operacionais atuais (verifica integridade sem exposição de PII clínica)
SELECT 'organizations' AS entity, COUNT(*)::bigint AS total FROM public.organizations
UNION ALL
SELECT 'saas_subscriptions', COUNT(*)::bigint FROM public.saas_subscriptions
UNION ALL
SELECT 'saas_invoices', COUNT(*)::bigint FROM public.saas_invoices
UNION ALL
SELECT 'saas_kiwify_plan_mappings', COUNT(*)::bigint FROM public.saas_kiwify_plan_mappings
UNION ALL
SELECT 'saas_checkout_intents', COUNT(*)::bigint FROM public.saas_checkout_intents
UNION ALL
SELECT 'saas_payment_webhook_events', COUNT(*)::bigint FROM public.saas_payment_webhook_events
UNION ALL
SELECT 'saas_audit_logs', COUNT(*)::bigint FROM public.saas_audit_logs;
