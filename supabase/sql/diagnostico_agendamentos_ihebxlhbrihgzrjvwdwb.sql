-- ============================================================================
-- NexClin — SQL SOMENTE LEITURA DE DIAGNÓSTICO DO MÓDULO DE AGENDAMENTOS
-- Projeto Supabase alvo: ihebxlhbrihgzrjvwdwb
-- NÃO EXECUTA INSERT, UPDATE, DELETE, ALTER OU DROP.
-- NÃO REFERENCIA E NÃO ALTERA knmzzndugadmklzzgtaa.
-- ============================================================================

-- 1. Confirmar colunas de migrations recentes (20261214000000 e 20261224000000)
SELECT
  table_name,
  column_name,
  data_type,
  column_default,
  is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'clinics' AND column_name = 'auto_select_professional')
    OR (table_name = 'professional_availability_rules' AND column_name = 'slot_interval_minutes')
    OR (table_name = 'appointments' AND column_name IN ('reservation_token', 'reservation_expires_at', 'google_sync_status', 'booking_origin'))
  )
ORDER BY table_name, column_name;

-- 2. Verificar assinaturas das RPCs (detectar divergência 7 vs 8 argumentos em medsync_get_google_availability_context)
SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS identity_args,
  p.prosecdef AS security_definer
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'medsync_check_professional_availability',
    'medsync_get_google_availability_context',
    'medsync_reserve_appointment_slot',
    'medsync_confirm_google_appointment_sync',
    'medsync_release_appointment_reservation',
    'medsync_get_public_clinic_identity',
    'medsync_resolve_public_website_by_hostname',
    'medsync_guard_clinic_auto_select_setting'
  )
ORDER BY p.proname, identity_args;

-- 3. Confirmar existência das tabelas usadas pela Edge Function (user_branch_access vs user_branches) e Google Calendar
SELECT
  t.table_name,
  EXISTS (
    SELECT 1
    FROM information_schema.tables it
    WHERE it.table_schema = 'public'
      AND it.table_name = t.table_name
  ) AS exists_in_public
FROM (
  VALUES
    ('user_branch_access'),
    ('user_branches'),
    ('professional_availability_rules'),
    ('professional_time_blocks'),
    ('professional_branches'),
    ('service_professionals'),
    ('google_calendar_integrations'),
    ('google_calendar_oauth_secrets'),
    ('google_calendar_oauth_states'),
    ('professional_google_calendars'),
    ('google_calendar_sync_logs')
) AS t(table_name)
ORDER BY t.table_name;

-- 4. Configuração auto_select_professional e status Google por clínica
SELECT
  o.id AS organization_id,
  o.name AS organization_name,
  o.slug AS tenant_slug,
  COALESCE(NULLIF(trim(o.timezone), ''), '(vazio)') AS timezone,
  c.trade_name AS clinic_name,
  COALESCE(c.auto_select_professional, false) AS auto_select_professional,
  gci.connection_status AS google_connection_status,
  gci.oauth_status AS google_oauth_status,
  gci.google_account_email,
  gci.last_error AS google_last_error
FROM public.organizations o
LEFT JOIN public.clinics c ON c.organization_id = o.id
LEFT JOIN public.google_calendar_integrations gci ON gci.organization_id = o.id
ORDER BY o.name;

-- 5. Diagnóstico de cada profissional ativo: regras de expediente, filiais, serviços e agenda Google
SELECT
  o.name AS organization_name,
  p.id AS professional_id,
  p.full_name AS professional_name,
  p.council_number,
  p.is_active,
  (
    SELECT count(*)
    FROM public.professional_availability_rules par
    WHERE par.organization_id = p.organization_id
      AND par.professional_id = p.id
      AND par.is_active = true
  ) AS active_schedule_rules_count,
  (
    SELECT count(*)
    FROM public.professional_branches pb
    WHERE pb.organization_id = p.organization_id
      AND pb.professional_id = p.id
  ) AS linked_branches_count,
  (
    SELECT count(*)
    FROM public.service_professionals sp
    WHERE sp.professional_id = p.id
  ) AS linked_services_count,
  pgc.calendar_name AS google_calendar_name,
  pgc.sync_status AS google_sync_status,
  pgc.is_protected_mapping AS google_is_protected
FROM public.professionals p
JOIN public.organizations o ON o.id = p.organization_id
LEFT JOIN public.professional_google_calendars pgc
  ON pgc.organization_id = p.organization_id
  AND pgc.professional_id = p.id
WHERE p.is_active = true
ORDER BY o.name, p.full_name;

-- 6. Detalhe das regras semanais já cadastradas (para validar antes de qualquer alteração)
SELECT
  o.name AS organization_name,
  p.full_name AS professional_name,
  b.name AS branch_name,
  par.day_of_week,
  to_char(par.start_time, 'HH24:MI') AS start_time,
  to_char(par.end_time, 'HH24:MI') AS end_time,
  to_char(par.break_start_time, 'HH24:MI') AS break_start_time,
  to_char(par.break_end_time, 'HH24:MI') AS break_end_time,
  par.slot_interval_minutes,
  par.is_active
FROM public.professional_availability_rules par
JOIN public.organizations o ON o.id = par.organization_id
JOIN public.professionals p ON p.id = par.professional_id
LEFT JOIN public.branches b ON b.id = par.branch_id
ORDER BY o.name, p.full_name, par.day_of_week, par.start_time;

-- 7. Verificar se há reservas pendentes presas ou expiradas
SELECT
  o.name AS organization_name,
  count(*) AS total_pending_reservations,
  count(*) FILTER (
    WHERE a.reservation_expires_at IS NOT NULL AND a.reservation_expires_at < now()
  ) AS expired_pending_reservations
FROM public.appointments a
JOIN public.organizations o ON o.id = a.organization_id
WHERE a.google_sync_status = 'pending_reservation'
  AND a.status <> 'cancelled'
GROUP BY o.name;
