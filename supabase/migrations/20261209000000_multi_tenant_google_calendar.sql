-- ============================================================================
-- NEXCLIN — INTEGRAÇÃO MULTI-TENANT COM GOOGLE AGENDA POR CLÍNICA E PROFISSIONAL
-- Migration: 20261209000000_multi_tenant_google_calendar.sql
--
-- Objetivos:
-- 1. Configurar timezone padrão por organização (ex: America/Sao_Paulo).
-- 2. Criar tabela segura de metadados OAuth por clínica (google_calendar_integrations)
--    e cofre isolado de tokens criptografados (google_calendar_oauth_secrets) acessível
--    exclusivamente via service_role.
-- 3. Criar tabela de agendas individuais por profissional (professional_google_calendars),
--    com proteção integral ao vínculo existente da Clínica Dr. Newton Mureb ("AGENDA CLÍNICA").
-- 4. Criar tabela de auditoria de sincronização (google_calendar_sync_logs).
-- 5. Evoluir public.appointments de forma incremental com vínculo Google Event ID,
--    status de sincronização e reserva atômica pré-evento.
-- 6. Disponibilizar RPCs transacionais (contexto de disponibilidade, reserva atômica,
--    confirmação pós-evento, compensação em caso de falha e vínculo protegido Newton Mureb).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. TIMEZONE POR ORGANIZAÇÃO (Padrão: America/Sao_Paulo)
-- ----------------------------------------------------------------------------
ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS timezone VARCHAR(64) NOT NULL DEFAULT 'America/Sao_Paulo';

UPDATE public.organizations
SET timezone = 'America/Sao_Paulo'
WHERE timezone IS NULL OR trim(timezone) = '';

-- ----------------------------------------------------------------------------
-- 2. INTEGRAÇÃO GOOGLE AGENDA POR CLÍNICA (METADADOS SEGUROS — SEM SEGREDOS)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.google_calendar_integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL UNIQUE REFERENCES public.organizations(id) ON DELETE CASCADE,
  google_account_email VARCHAR(255),
  google_subject_id VARCHAR(255),
  connection_status VARCHAR(32) NOT NULL DEFAULT 'disconnected'
    CHECK (connection_status IN ('disconnected', 'pending_oauth', 'connected', 'error', 'revoked')),
  oauth_status VARCHAR(32) NOT NULL DEFAULT 'pending'
    CHECK (oauth_status IN ('pending', 'authorized', 'expired', 'revoked', 'error')),
  scopes TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  connected_at TIMESTAMPTZ,
  connected_by_user_id UUID,
  connected_by_profile_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  connected_by_email VARCHAR(255),
  last_sync_at TIMESTAMPTZ,
  last_tested_at TIMESTAMPTZ,
  last_error TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_gcal_integrations_status
  ON public.google_calendar_integrations (organization_id, connection_status, oauth_status);

DROP TRIGGER IF EXISTS trg_gcal_integrations_updated_at ON public.google_calendar_integrations;
CREATE TRIGGER trg_gcal_integrations_updated_at
  BEFORE UPDATE ON public.google_calendar_integrations
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_set_updated_at();

ALTER TABLE public.google_calendar_integrations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Google integrations select org" ON public.google_calendar_integrations;
DROP POLICY IF EXISTS "Google integrations manage org" ON public.google_calendar_integrations;

CREATE POLICY "Google integrations select org" ON public.google_calendar_integrations
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
  );

CREATE POLICY "Google integrations manage org" ON public.google_calendar_integrations
  FOR ALL
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (
      public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_has_menu_permission('settings', 'admin')
    )
  )
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (
      public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_has_menu_permission('settings', 'admin')
    )
  );

-- ----------------------------------------------------------------------------
-- 3. COFRE ISOLADO DE REFRESH TOKENS CRIPTOGRAFADOS (EXCLUSIVO SERVICE_ROLE)
--    Nenhuma política para anon ou authenticated: jamais acessível via navegador.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.google_calendar_oauth_secrets (
  organization_id UUID PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  encrypted_refresh_token TEXT NOT NULL,
  encryption_iv TEXT NOT NULL,
  encryption_key_version SMALLINT NOT NULL DEFAULT 1,
  encrypted_access_token TEXT,
  access_token_iv TEXT,
  token_expires_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_gcal_oauth_secrets_updated_at ON public.google_calendar_oauth_secrets;
CREATE TRIGGER trg_gcal_oauth_secrets_updated_at
  BEFORE UPDATE ON public.google_calendar_oauth_secrets
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_set_updated_at();

ALTER TABLE public.google_calendar_oauth_secrets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.google_calendar_oauth_secrets FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.google_calendar_oauth_secrets TO service_role;

-- ----------------------------------------------------------------------------
-- 4. AGENDAS INDIVIDUAIS POR PROFISSIONAL (MULTI-TENANT)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.professional_google_calendars (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  professional_id UUID NOT NULL REFERENCES public.professionals(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  google_account_email VARCHAR(255) NOT NULL,
  calendar_id VARCHAR(255) NOT NULL,
  calendar_name VARCHAR(255) NOT NULL,
  calendar_timezone VARCHAR(64) NOT NULL DEFAULT 'America/Sao_Paulo',
  is_primary_calendar BOOLEAN NOT NULL DEFAULT false,
  is_protected_mapping BOOLEAN NOT NULL DEFAULT false,
  sync_status VARCHAR(32) NOT NULL DEFAULT 'synced'
    CHECK (sync_status IN ('synced', 'pending', 'missing_external', 'error', 'inactive_professional')),
  last_sync_at TIMESTAMPTZ,
  last_tested_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_prof_google_cal_org_prof UNIQUE (organization_id, professional_id),
  CONSTRAINT uq_prof_google_cal_org_cal UNIQUE (organization_id, calendar_id)
);

CREATE INDEX IF NOT EXISTS idx_prof_google_cal_lookup
  ON public.professional_google_calendars (organization_id, professional_id, sync_status);

DROP TRIGGER IF EXISTS trg_prof_google_cal_updated_at ON public.professional_google_calendars;
CREATE TRIGGER trg_prof_google_cal_updated_at
  BEFORE UPDATE ON public.professional_google_calendars
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_set_updated_at();

CREATE OR REPLACE FUNCTION public.medsync_guard_prof_google_calendar()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prof_org UUID;
  v_branch_org UUID;
BEGIN
  SELECT organization_id INTO v_prof_org
  FROM public.professionals
  WHERE id = NEW.professional_id;

  IF v_prof_org IS NULL THEN
    RAISE EXCEPTION 'PROFESSIONAL_NOT_FOUND: Profissional informado não existe.';
  END IF;

  IF v_prof_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'TENANT_ISOLATION_VIOLATION: O profissional selecionado não pertence a esta organização.';
  END IF;

  IF NEW.branch_id IS NOT NULL THEN
    SELECT organization_id INTO v_branch_org
    FROM public.branches
    WHERE id = NEW.branch_id;

    IF v_branch_org IS NULL OR v_branch_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'TENANT_ISOLATION_VIOLATION: A filial informada não pertence a esta organização.';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.is_protected_mapping = true THEN
    IF NEW.is_protected_mapping IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'PROTECTED_CALENDAR_MAPPING: O vínculo protegido da agenda existente (ex: AGENDA CLÍNICA) não pode ser removido.';
    END IF;
    IF upper(trim(OLD.calendar_name)) IN ('AGENDA CLÍNICA', 'AGENDA CLINICA')
       AND upper(trim(NEW.calendar_name)) NOT IN ('AGENDA CLÍNICA', 'AGENDA CLINICA') THEN
      RAISE EXCEPTION 'PROTECTED_CALENDAR_NAME: O nome da agenda protegida AGENDA CLÍNICA não pode ser renomeado automaticamente.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prof_google_cal_guard ON public.professional_google_calendars;
CREATE TRIGGER trg_prof_google_cal_guard
  BEFORE INSERT OR UPDATE ON public.professional_google_calendars
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_guard_prof_google_calendar();

ALTER TABLE public.professional_google_calendars ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Prof google calendars select org" ON public.professional_google_calendars;
DROP POLICY IF EXISTS "Prof google calendars manage org" ON public.professional_google_calendars;

CREATE POLICY "Prof google calendars select org" ON public.professional_google_calendars
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
  );

CREATE POLICY "Prof google calendars manage org" ON public.professional_google_calendars
  FOR ALL
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (
      public.medsync_current_role() IN ('super_admin', 'clinic_admin', 'branch_admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_has_menu_permission('settings', 'admin')
      OR public.medsync_has_menu_permission('users', 'edit')
    )
  )
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (
      public.medsync_current_role() IN ('super_admin', 'clinic_admin', 'branch_admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_has_menu_permission('settings', 'admin')
      OR public.medsync_has_menu_permission('users', 'edit')
    )
  );

-- ----------------------------------------------------------------------------
-- 5. LOGS DE SINCRONIZAÇÃO GOOGLE AGENDA
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.google_calendar_sync_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  professional_id UUID REFERENCES public.professionals(id) ON DELETE SET NULL,
  appointment_id UUID REFERENCES public.appointments(id) ON DELETE SET NULL,
  action VARCHAR(80) NOT NULL,
  status VARCHAR(32) NOT NULL CHECK (status IN ('success', 'warning', 'error', 'skipped')),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  actor_user_id UUID,
  actor_email VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_gcal_sync_logs_org_created
  ON public.google_calendar_sync_logs (organization_id, created_at DESC);

ALTER TABLE public.google_calendar_sync_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Google sync logs select org" ON public.google_calendar_sync_logs;
DROP POLICY IF EXISTS "Google sync logs insert org" ON public.google_calendar_sync_logs;

CREATE POLICY "Google sync logs select org" ON public.google_calendar_sync_logs
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (
      public.medsync_current_role() IN ('super_admin', 'clinic_admin', 'branch_admin')
      OR public.medsync_has_menu_permission('settings', 'view')
      OR public.medsync_has_menu_permission('appointments', 'view')
    )
  );

CREATE POLICY "Google sync logs insert org" ON public.google_calendar_sync_logs
  FOR INSERT
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
  );

-- ----------------------------------------------------------------------------
-- 6. EVOLUÇÃO INCREMENTAL DA TABELA APPOINTMENTS
-- ----------------------------------------------------------------------------
ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS google_calendar_id TEXT,
  ADD COLUMN IF NOT EXISTS google_event_id TEXT,
  ADD COLUMN IF NOT EXISTS google_sync_status VARCHAR(32) NOT NULL DEFAULT 'not_linked'
    CHECK (google_sync_status IN ('not_linked', 'pending_reservation', 'synced', 'sync_failed', 'cancelled_external')),
  ADD COLUMN IF NOT EXISTS google_sync_error TEXT,
  ADD COLUMN IF NOT EXISTS google_synced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS booking_origin VARCHAR(32) DEFAULT 'erp',
  ADD COLUMN IF NOT EXISTS reservation_token TEXT,
  ADD COLUMN IF NOT EXISTS reservation_expires_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS uq_appointments_org_google_event_active
  ON public.appointments (organization_id, google_calendar_id, google_event_id)
  WHERE google_event_id IS NOT NULL AND status <> 'cancelled';

CREATE INDEX IF NOT EXISTS idx_appointments_google_sync_lookup
  ON public.appointments (organization_id, professional_id, google_sync_status, start_time);

-- ----------------------------------------------------------------------------
-- 7. ATUALIZAR CHECK DE DISPONIBILIDADE PARA RESPEITAR TIMEZONE DA ORGANIZAÇÃO
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.medsync_check_professional_availability(
  p_organization_id UUID,
  p_branch_id UUID,
  p_professional_id UUID,
  p_service_id UUID,
  p_start_time TIMESTAMPTZ,
  p_end_time TIMESTAMPTZ,
  p_exclude_appointment_id UUID DEFAULT NULL,
  p_is_overbook BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_timezone TEXT := 'America/Sao_Paulo';
  v_local_start TIMESTAMP;
  v_local_end TIMESTAMP;
  v_dow SMALLINT;
  v_start_time TIME;
  v_end_time TIME;
  v_has_rules BOOLEAN := false;
  v_rule_matches BOOLEAN := false;
  v_block RECORD;
  v_conflict RECORD;
  v_has_service_links BOOLEAN := false;
BEGIN
  IF p_start_time IS NULL OR p_end_time IS NULL OR p_end_time <= p_start_time THEN
    RETURN jsonb_build_object(
      'available', false,
      'code', 'INVALID_INTERVAL',
      'reason', 'O horário final deve ser posterior ao horário inicial do atendimento.'
    );
  END IF;

  SELECT COALESCE(NULLIF(trim(o.timezone), ''), 'America/Sao_Paulo')
  INTO v_timezone
  FROM public.organizations o
  WHERE o.id = p_organization_id;

  IF v_timezone IS NULL OR trim(v_timezone) = '' THEN
    v_timezone := 'America/Sao_Paulo';
  END IF;

  IF p_service_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.service_professionals sp WHERE sp.service_id = p_service_id
    ) INTO v_has_service_links;

    IF v_has_service_links AND NOT EXISTS (
      SELECT 1
      FROM public.service_professionals sp
      WHERE sp.service_id = p_service_id
        AND sp.professional_id = p_professional_id
    ) THEN
      RETURN jsonb_build_object(
        'available', false,
        'code', 'INCOMPATIBLE_PROFESSIONAL',
        'reason', 'O profissional selecionado não está habilitado para executar este procedimento.'
      );
    END IF;
  END IF;

  -- Bloqueios, ausências e férias do profissional
  SELECT id, title, block_type
  INTO v_block
  FROM public.professional_time_blocks ptb
  WHERE ptb.organization_id = p_organization_id
    AND ptb.professional_id = p_professional_id
    AND ptb.is_active = true
    AND (ptb.branch_id IS NULL OR p_branch_id IS NULL OR ptb.branch_id = p_branch_id)
    AND ptb.start_time < p_end_time
    AND ptb.end_time > p_start_time
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'available', false,
      'code', 'PROFESSIONAL_BLOCKED',
      'reason', format('Agenda indisponível neste intervalo (%s).', COALESCE(v_block.title, 'Bloqueio registrado'))
    );
  END IF;

  -- Verificação de expediente e intervalos (se houver regras cadastradas para o profissional)
  SELECT EXISTS (
    SELECT 1
    FROM public.professional_availability_rules par
    WHERE par.organization_id = p_organization_id
      AND par.professional_id = p_professional_id
      AND par.is_active = true
      AND (par.branch_id IS NULL OR p_branch_id IS NULL OR par.branch_id = p_branch_id)
  ) INTO v_has_rules;

  IF v_has_rules THEN
    v_local_start := p_start_time AT TIME ZONE v_timezone;
    v_local_end := p_end_time AT TIME ZONE v_timezone;

    IF v_local_start::date <> v_local_end::date THEN
      RETURN jsonb_build_object(
        'available', false,
        'code', 'OUTSIDE_WORKING_HOURS',
        'reason', 'O atendimento não pode ultrapassar o encerramento do dia de expediente.'
      );
    END IF;

    v_dow := EXTRACT(DOW FROM v_local_start)::smallint;
    v_start_time := v_local_start::time;
    v_end_time := v_local_end::time;

    SELECT EXISTS (
      SELECT 1
      FROM public.professional_availability_rules par
      WHERE par.organization_id = p_organization_id
        AND par.professional_id = p_professional_id
        AND par.is_active = true
        AND (par.branch_id IS NULL OR p_branch_id IS NULL OR par.branch_id = p_branch_id)
        AND par.day_of_week = v_dow
        AND v_start_time >= par.start_time
        AND v_end_time <= par.end_time
        AND NOT (
          par.break_start_time IS NOT NULL
          AND par.break_end_time IS NOT NULL
          AND v_start_time < par.break_end_time
          AND v_end_time > par.break_start_time
        )
    ) INTO v_rule_matches;

    IF NOT v_rule_matches THEN
      RETURN jsonb_build_object(
        'available', false,
        'code', 'OUTSIDE_WORKING_HOURS',
        'reason', 'Horário fora do expediente ou em conflito com intervalo configurado do profissional.'
      );
    END IF;
  END IF;

  -- Verificação de sobreposição com outros atendimentos ativos (em TODAS as filiais da organização)
  IF COALESCE(p_is_overbook, false) IS NOT TRUE THEN
    SELECT a.id, a.start_time, a.end_time
    INTO v_conflict
    FROM public.appointments a
    WHERE a.organization_id = p_organization_id
      AND a.professional_id = p_professional_id
      AND a.status <> 'cancelled'
      AND (
        a.google_sync_status <> 'pending_reservation'
        OR a.reservation_expires_at IS NULL
        OR a.reservation_expires_at > now()
      )
      AND (p_exclude_appointment_id IS NULL OR a.id <> p_exclude_appointment_id)
      AND a.start_time < p_end_time
      AND a.end_time > p_start_time
    LIMIT 1;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'available', false,
        'code', 'APPOINTMENT_CONFLICT',
        'reason', 'Conflito de horário: o profissional já possui outro agendamento reservado neste intervalo.'
      );
    END IF;
  END IF;

  RETURN jsonb_build_object('available', true, 'timezone', v_timezone);
END;
$$;

GRANT EXECUTE ON FUNCTION public.medsync_check_professional_availability(UUID, UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, UUID, BOOLEAN) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 8. RPC SERVER-SIDE: CONTEXTO DE DISPONIBILIDADE MULTI-TENANT (N8N / PORTAL / ERP)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.medsync_get_google_availability_context(
  p_organization_id UUID DEFAULT NULL,
  p_tenant_slug TEXT DEFAULT NULL,
  p_branch_id UUID DEFAULT NULL,
  p_professional_id UUID DEFAULT NULL,
  p_service_id UUID DEFAULT NULL,
  p_date_ymd DATE DEFAULT NULL,
  p_timezone TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org RECORD;
  v_branch RECORD;
  v_prof RECORD;
  v_service RECORD;
  v_gcal RECORD;
  v_integration RECORD;
  v_timezone TEXT;
  v_window_start TIMESTAMPTZ;
  v_window_end TIMESTAMPTZ;
  v_rules JSONB := '[]'::jsonb;
  v_blocks JSONB := '[]'::jsonb;
  v_appointments JSONB := '[]'::jsonb;
BEGIN
  SELECT NULL::uuid AS id, NULL::text AS name, NULL::text AS slug, NULL::text AS status, NULL::text AS timezone INTO v_org;
  SELECT NULL::uuid AS id, NULL::text AS name, NULL::boolean AS is_headquarters, NULL::boolean AS is_active, NULL::text AS city, NULL::text AS state INTO v_branch;
  SELECT NULL::uuid AS id, NULL::text AS full_name, NULL::text AS council_number, NULL::text AS email, NULL::boolean AS is_active INTO v_prof;
  SELECT NULL::uuid AS id, NULL::text AS name, NULL::int AS duration_minutes, NULL::numeric AS price, NULL::uuid AS default_professional_id, NULL::boolean AS is_active INTO v_service;
  SELECT NULL::uuid AS id, NULL::text AS google_account_email, NULL::text AS connection_status, NULL::text AS oauth_status, NULL::timestamptz AS last_sync_at INTO v_integration;
  SELECT NULL::uuid AS id, NULL::text AS calendar_id, NULL::text AS calendar_name, NULL::text AS calendar_timezone, NULL::text AS google_account_email, NULL::boolean AS is_primary_calendar, NULL::boolean AS is_protected_mapping, NULL::text AS sync_status INTO v_gcal;

  IF p_organization_id IS NOT NULL THEN
    SELECT id, name, slug, status, COALESCE(NULLIF(trim(timezone), ''), 'America/Sao_Paulo') AS timezone
    INTO v_org
    FROM public.organizations
    WHERE id = p_organization_id
    LIMIT 1;
  ELSIF p_tenant_slug IS NOT NULL AND trim(p_tenant_slug) <> '' THEN
    SELECT id, name, slug, status, COALESCE(NULLIF(trim(timezone), ''), 'America/Sao_Paulo') AS timezone
    INTO v_org
    FROM public.organizations
    WHERE lower(slug) = lower(trim(p_tenant_slug))
    LIMIT 1;
  END IF;

  IF v_org.id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'ORGANIZATION_NOT_FOUND',
      'error', 'Organização/clínica não encontrada para os parâmetros informados.'
    );
  END IF;

  v_timezone := COALESCE(NULLIF(trim(p_timezone), ''), v_org.timezone, 'America/Sao_Paulo');

  -- Expirar eventuais reservas pendentes vencidas para não prender horários fantasmas
  UPDATE public.appointments
  SET
    status = 'cancelled',
    cancellation_reason = 'Reserva prévia expirada antes da confirmação externa.',
    google_sync_status = 'sync_failed',
    google_sync_error = 'Reserva expirada antes da confirmação do evento no Google Agenda.',
    reservation_expires_at = NULL,
    updated_at = now()
  WHERE organization_id = v_org.id
    AND google_sync_status = 'pending_reservation'
    AND status <> 'cancelled'
    AND reservation_expires_at IS NOT NULL
    AND reservation_expires_at < now();

  -- Resolver filial (somente dentro da organização; fallback na matriz apenas se branch não informada)
  IF p_branch_id IS NOT NULL THEN
    SELECT id, name, is_headquarters, is_active, city, state
    INTO v_branch
    FROM public.branches
    WHERE id = p_branch_id
      AND organization_id = v_org.id
    LIMIT 1;
    IF v_branch.id IS NULL THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'BRANCH_NOT_FOUND',
        'error', 'Filial não encontrada nesta clínica.'
      );
    END IF;
  ELSE
    SELECT id, name, is_headquarters, is_active, city, state
    INTO v_branch
    FROM public.branches
    WHERE organization_id = v_org.id
      AND is_active = true
    ORDER BY is_headquarters DESC, created_at ASC
    LIMIT 1;
  END IF;

  -- Resolver procedimento (somente ativo quando informado; senão padrão ativo)
  IF p_service_id IS NOT NULL THEN
    SELECT id, name, duration_minutes, price, default_professional_id, is_active
    INTO v_service
    FROM public.services
    WHERE id = p_service_id
      AND organization_id = v_org.id
    LIMIT 1;
    IF v_service.id IS NULL THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'SERVICE_NOT_FOUND',
        'error', 'Procedimento não encontrado nesta clínica.'
      );
    END IF;
    IF v_service.is_active IS NOT TRUE THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'INACTIVE_PROCEDURE',
        'error', format('O procedimento "%s" está inativo nesta clínica.', v_service.name)
      );
    END IF;
  END IF;

  -- Resolver profissional
  IF p_professional_id IS NOT NULL THEN
    SELECT id, full_name, council_number, email, is_active
    INTO v_prof
    FROM public.professionals
    WHERE id = p_professional_id
      AND organization_id = v_org.id
    LIMIT 1;
    IF v_prof.id IS NULL THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'PROFESSIONAL_NOT_FOUND',
        'error', 'Profissional não encontrado nesta clínica.'
      );
    END IF;
    IF v_prof.is_active IS NOT TRUE THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'INACTIVE_PROFESSIONAL',
        'error', format('O profissional "%s" está inativo para agendamentos.', v_prof.full_name)
      );
    END IF;
  ELSIF v_service.default_professional_id IS NOT NULL THEN
    SELECT id, full_name, council_number, email, is_active
    INTO v_prof
    FROM public.professionals
    WHERE id = v_service.default_professional_id
      AND organization_id = v_org.id
      AND is_active = true
    LIMIT 1;
  END IF;

  IF v_prof.id IS NULL THEN
    SELECT p.id, p.full_name, p.council_number, p.email, p.is_active
    INTO v_prof
    FROM public.professionals p
    WHERE p.organization_id = v_org.id
      AND p.is_active = true
      AND (
        v_service.id IS NULL
        OR NOT EXISTS (SELECT 1 FROM public.service_professionals sp WHERE sp.service_id = v_service.id)
        OR EXISTS (
          SELECT 1 FROM public.service_professionals sp
          WHERE sp.service_id = v_service.id AND sp.professional_id = p.id
        )
      )
    ORDER BY p.created_at ASC
    LIMIT 1;
  END IF;

  IF v_prof.id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'PROFESSIONAL_NOT_FOUND',
      'error', 'Nenhum profissional ativo compatível encontrado nesta clínica.'
    );
  END IF;

  -- Validar compatibilidade procedimento x profissional
  IF v_service.id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.service_professionals sp WHERE sp.service_id = v_service.id)
     AND NOT EXISTS (
       SELECT 1 FROM public.service_professionals sp
       WHERE sp.service_id = v_service.id AND sp.professional_id = v_prof.id
     ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INCOMPATIBLE_PROFESSIONAL',
      'error', 'O profissional selecionado não está habilitado para executar este procedimento.'
    );
  END IF;

  SELECT id, google_account_email, connection_status, oauth_status, last_sync_at
  INTO v_integration
  FROM public.google_calendar_integrations
  WHERE organization_id = v_org.id
  LIMIT 1;

  SELECT id, calendar_id, calendar_name, calendar_timezone, google_account_email,
         is_primary_calendar, is_protected_mapping, sync_status
  INTO v_gcal
  FROM public.professional_google_calendars
  WHERE organization_id = v_org.id
    AND professional_id = v_prof.id
  LIMIT 1;

  v_window_start := ((COALESCE(p_date_ymd, (now() AT TIME ZONE v_timezone)::date) - INTERVAL '1 day')::timestamp) AT TIME ZONE v_timezone;
  v_window_end := ((COALESCE(p_date_ymd, (now() AT TIME ZONE v_timezone)::date) + INTERVAL '2 days')::timestamp) AT TIME ZONE v_timezone;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', par.id,
    'branchId', par.branch_id,
    'professionalId', par.professional_id,
    'dayOfWeek', par.day_of_week,
    'startTime', to_char(par.start_time, 'HH24:MI'),
    'endTime', to_char(par.end_time, 'HH24:MI'),
    'breakStartTime', CASE WHEN par.break_start_time IS NOT NULL THEN to_char(par.break_start_time, 'HH24:MI') ELSE NULL END,
    'breakEndTime', CASE WHEN par.break_end_time IS NOT NULL THEN to_char(par.break_end_time, 'HH24:MI') ELSE NULL END,
    'isActive', par.is_active
  )), '[]'::jsonb)
  INTO v_rules
  FROM public.professional_availability_rules par
  WHERE par.organization_id = v_org.id
    AND par.professional_id = v_prof.id
    AND par.is_active = true;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', ptb.id,
    'branchId', ptb.branch_id,
    'professionalId', ptb.professional_id,
    'blockType', ptb.block_type,
    'title', ptb.title,
    'startTime', ptb.start_time,
    'endTime', ptb.end_time,
    'isActive', ptb.is_active
  )), '[]'::jsonb)
  INTO v_blocks
  FROM public.professional_time_blocks ptb
  WHERE ptb.organization_id = v_org.id
    AND ptb.professional_id = v_prof.id
    AND ptb.is_active = true
    AND ptb.start_time < v_window_end
    AND ptb.end_time > v_window_start;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', a.id,
    'branchId', a.branch_id,
    'professionalId', a.professional_id,
    'startTime', a.start_time,
    'endTime', a.end_time,
    'status', a.status,
    'googleEventId', a.google_event_id,
    'googleSyncStatus', a.google_sync_status
  )), '[]'::jsonb)
  INTO v_appointments
  FROM public.appointments a
  WHERE a.organization_id = v_org.id
    AND a.professional_id = v_prof.id
    AND a.status <> 'cancelled'
    AND a.start_time < v_window_end
    AND a.end_time > v_window_start;

  RETURN jsonb_build_object(
    'success', true,
    'organization', jsonb_build_object(
      'id', v_org.id,
      'name', v_org.name,
      'slug', v_org.slug,
      'timezone', v_timezone
    ),
    'branch', CASE WHEN v_branch.id IS NOT NULL THEN jsonb_build_object(
      'id', v_branch.id,
      'name', v_branch.name,
      'city', v_branch.city,
      'state', v_branch.state
    ) ELSE NULL END,
    'professional', jsonb_build_object(
      'id', v_prof.id,
      'fullName', v_prof.full_name,
      'councilNumber', v_prof.council_number,
      'email', v_prof.email,
      'isActive', v_prof.is_active
    ),
    'service', CASE WHEN v_service.id IS NOT NULL THEN jsonb_build_object(
      'id', v_service.id,
      'name', v_service.name,
      'durationMinutes', v_service.duration_minutes,
      'price', v_service.price
    ) ELSE NULL END,
    'integration', CASE WHEN v_integration.id IS NOT NULL THEN jsonb_build_object(
      'googleAccountEmail', v_integration.google_account_email,
      'connectionStatus', v_integration.connection_status,
      'oauthStatus', v_integration.oauth_status
    ) ELSE NULL END,
    'professionalCalendar', CASE WHEN v_gcal.id IS NOT NULL THEN jsonb_build_object(
      'id', v_gcal.id,
      'calendarId', v_gcal.calendar_id,
      'calendarName', v_gcal.calendar_name,
      'calendarTimezone', v_gcal.calendar_timezone,
      'googleAccountEmail', v_gcal.google_account_email,
      'isPrimaryCalendar', v_gcal.is_primary_calendar,
      'isProtectedMapping', v_gcal.is_protected_mapping,
      'syncStatus', v_gcal.sync_status
    ) ELSE NULL END,
    'availabilityRules', v_rules,
    'timeBlocks', v_blocks,
    'appointments', v_appointments
  );
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_get_google_availability_context(UUID, TEXT, UUID, UUID, UUID, DATE, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.medsync_get_google_availability_context(UUID, TEXT, UUID, UUID, UUID, DATE, TEXT) TO service_role;

-- ----------------------------------------------------------------------------
-- 9. RPC SERVER-SIDE: RESERVA ATÔMICA ANTES DA CRIAÇÃO NO GOOGLE AGENDA
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.medsync_reserve_appointment_slot(
  p_organization_id UUID DEFAULT NULL,
  p_tenant_slug TEXT DEFAULT NULL,
  p_branch_id UUID DEFAULT NULL,
  p_professional_id UUID DEFAULT NULL,
  p_service_id UUID DEFAULT NULL,
  p_full_name TEXT DEFAULT NULL,
  p_document_cpf TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL,
  p_email TEXT DEFAULT NULL,
  p_start_time TIMESTAMPTZ DEFAULT NULL,
  p_end_time TIMESTAMPTZ DEFAULT NULL,
  p_appointment_type TEXT DEFAULT 'presencial',
  p_notes TEXT DEFAULT NULL,
  p_booking_origin TEXT DEFAULT 'n8n',
  p_google_calendar_id TEXT DEFAULT NULL,
  p_reservation_token TEXT DEFAULT NULL,
  p_is_overbook BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id UUID;
  v_branch_id UUID;
  v_prof RECORD;
  v_srv RECORD;
  v_service_id UUID := NULL;
  v_service_name TEXT := NULL;
  v_service_duration INT := NULL;
  v_service_price NUMERIC(12,2) := NULL;
  v_patient RECORD;
  v_patient_id UUID;
  v_clean_cpf TEXT;
  v_formatted_cpf TEXT;
  v_check JSONB;
  v_appt_id UUID;
  v_token TEXT;
BEGIN
  IF p_organization_id IS NOT NULL THEN
    SELECT id INTO v_org_id FROM public.organizations WHERE id = p_organization_id LIMIT 1;
  ELSIF p_tenant_slug IS NOT NULL AND trim(p_tenant_slug) <> '' THEN
    SELECT id INTO v_org_id FROM public.organizations WHERE lower(slug) = lower(trim(p_tenant_slug)) LIMIT 1;
  END IF;

  IF v_org_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'ORGANIZATION_NOT_FOUND', 'error', 'Clínica não encontrada.');
  END IF;

  IF p_branch_id IS NOT NULL THEN
    SELECT id INTO v_branch_id FROM public.branches WHERE id = p_branch_id AND organization_id = v_org_id AND is_active = true LIMIT 1;
  ELSE
    SELECT id INTO v_branch_id FROM public.branches WHERE organization_id = v_org_id AND is_active = true ORDER BY is_headquarters DESC, created_at ASC LIMIT 1;
  END IF;

  IF v_branch_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'BRANCH_NOT_FOUND', 'error', 'Filial ativa não encontrada nesta clínica.');
  END IF;

  IF p_professional_id IS NOT NULL THEN
    SELECT id, full_name, is_active INTO v_prof
    FROM public.professionals
    WHERE id = p_professional_id AND organization_id = v_org_id
    LIMIT 1;
  ELSE
    SELECT id, full_name, is_active INTO v_prof
    FROM public.professionals
    WHERE organization_id = v_org_id AND is_active = true
    ORDER BY created_at ASC
    LIMIT 1;
  END IF;

  IF v_prof.id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'PROFESSIONAL_NOT_FOUND', 'error', 'Profissional não encontrado nesta clínica.');
  END IF;

  IF v_prof.is_active IS NOT TRUE THEN
    RETURN jsonb_build_object('success', false, 'code', 'INACTIVE_PROFESSIONAL', 'error', 'Este profissional está inativo para novos agendamentos.');
  END IF;

  IF p_service_id IS NOT NULL THEN
    SELECT id, name, duration_minutes, price, is_active INTO v_srv
    FROM public.services
    WHERE id = p_service_id AND organization_id = v_org_id
    LIMIT 1;
    IF v_srv.id IS NULL THEN
      RETURN jsonb_build_object('success', false, 'code', 'SERVICE_NOT_FOUND', 'error', 'Procedimento não encontrado nesta clínica.');
    END IF;
    IF v_srv.is_active IS NOT TRUE THEN
      RETURN jsonb_build_object('success', false, 'code', 'INACTIVE_PROCEDURE', 'error', 'O procedimento selecionado está inativo.');
    END IF;
    v_service_id := v_srv.id;
    v_service_name := v_srv.name;
    v_service_duration := v_srv.duration_minutes;
    v_service_price := v_srv.price;
  END IF;

  -- Serialização por profissional na organização
  PERFORM pg_advisory_xact_lock(
    hashtext('medsync_appt:' || v_org_id::text || ':' || v_prof.id::text)
  );

  -- Expirar reservas pendentes antigas antes de validar conflito
  UPDATE public.appointments
  SET
    status = 'cancelled',
    cancellation_reason = 'Reserva prévia expirada antes da confirmação externa.',
    google_sync_status = 'sync_failed',
    reservation_expires_at = NULL,
    updated_at = now()
  WHERE organization_id = v_org_id
    AND professional_id = v_prof.id
    AND google_sync_status = 'pending_reservation'
    AND status <> 'cancelled'
    AND reservation_expires_at IS NOT NULL
    AND reservation_expires_at < now();

  v_clean_cpf := regexp_replace(COALESCE(p_document_cpf, ''), '\D', '', 'g');
  IF length(v_clean_cpf) <> 11 THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_CPF', 'error', 'CPF inválido para agendamento.');
  END IF;

  v_formatted_cpf := format(
    '%s.%s.%s-%s',
    substring(v_clean_cpf, 1, 3),
    substring(v_clean_cpf, 4, 3),
    substring(v_clean_cpf, 7, 3),
    substring(v_clean_cpf, 10, 2)
  );

  SELECT id, full_name, is_active INTO v_patient
  FROM public.patients
  WHERE organization_id = v_org_id
    AND regexp_replace(COALESCE(document_cpf, ''), '\D', '', 'g') = v_clean_cpf
  LIMIT 1;

  IF v_patient.id IS NOT NULL THEN
    IF v_patient.is_active IS NOT TRUE THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'PATIENT_INACTIVE',
        'error', 'Cadastro de paciente inativo nesta clínica. Entre em contato com a recepção para reativar seu cadastro.'
      );
    END IF;
    v_patient_id := v_patient.id;
  ELSE
    IF COALESCE(trim(p_full_name), '') = '' THEN
      RETURN jsonb_build_object('success', false, 'code', 'INVALID_PATIENT_NAME', 'error', 'Nome completo do paciente é obrigatório.');
    END IF;

    INSERT INTO public.patients (
      organization_id,
      origin_branch_id,
      full_name,
      document_cpf,
      phone,
      whatsapp,
      email,
      lgpd_consent,
      lgpd_consent_date,
      sharing_mode,
      is_active,
      administrative_notes
    ) VALUES (
      v_org_id,
      v_branch_id,
      trim(p_full_name),
      v_formatted_cpf,
      COALESCE(NULLIF(trim(p_phone), ''), ''),
      COALESCE(NULLIF(trim(p_phone), ''), ''),
      NULLIF(trim(COALESCE(p_email, '')), ''),
      true,
      now(),
      'model_b_shared',
      true,
      format('Cadastro originado via %s (multi-tenant).', COALESCE(NULLIF(trim(p_booking_origin), ''), 'n8n'))
    )
    RETURNING id INTO v_patient_id;
  END IF;

  v_check := public.medsync_check_professional_availability(
    v_org_id,
    v_branch_id,
    v_prof.id,
    v_service_id,
    p_start_time,
    p_end_time,
    NULL,
    COALESCE(p_is_overbook, false)
  );

  IF COALESCE((v_check->>'available')::boolean, false) IS NOT TRUE THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', COALESCE(v_check->>'code', 'APPOINTMENT_CONFLICT'),
      'error', COALESCE(v_check->>'reason', 'Horário indisponível para agendamento.')
    );
  END IF;

  v_token := COALESCE(NULLIF(trim(p_reservation_token), ''), encode(gen_random_bytes(16), 'hex'));

  INSERT INTO public.appointments (
    organization_id,
    branch_id,
    patient_id,
    professional_id,
    service_id,
    start_time,
    end_time,
    status,
    appointment_type,
    notes,
    is_overbook,
    service_name_snapshot,
    service_duration_minutes_snapshot,
    service_price_snapshot,
    professional_name_snapshot,
    google_calendar_id,
    google_sync_status,
    booking_origin,
    reservation_token,
    reservation_expires_at
  ) VALUES (
    v_org_id,
    v_branch_id,
    v_patient_id,
    v_prof.id,
    v_service_id,
    p_start_time,
    p_end_time,
    'scheduled',
    CASE WHEN lower(COALESCE(p_appointment_type, 'presencial')) = 'telemedicina' THEN 'telemedicina' ELSE 'presencial' END,
    p_notes,
    COALESCE(p_is_overbook, false),
    v_service_name,
    COALESCE(v_service_duration, GREATEST(5, ROUND(EXTRACT(EPOCH FROM (p_end_time - p_start_time)) / 60.0)::int)),
    v_service_price,
    v_prof.full_name,
    NULLIF(trim(COALESCE(p_google_calendar_id, '')), ''),
    'pending_reservation',
    COALESCE(NULLIF(trim(p_booking_origin), ''), 'n8n'),
    v_token,
    now() + INTERVAL '5 minutes'
  )
  RETURNING id INTO v_appt_id;

  RETURN jsonb_build_object(
    'success', true,
    'appointment_id', v_appt_id,
    'organization_id', v_org_id,
    'branch_id', v_branch_id,
    'patient_id', v_patient_id,
    'patient_name', COALESCE(v_patient.full_name, trim(p_full_name)),
    'professional_id', v_prof.id,
    'professional_name', v_prof.full_name,
    'service_id', v_service_id,
    'service_name', v_service_name,
    'reservation_token', v_token,
    'start_time', p_start_time,
    'end_time', p_end_time
  );
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_reserve_appointment_slot(UUID, TEXT, UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.medsync_reserve_appointment_slot(UUID, TEXT, UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO service_role;

-- ----------------------------------------------------------------------------
-- 10. RPCs SERVER-SIDE: CONFIRMAR SINCRONIZAÇÃO GOOGLE / COMPENSAR FALHA
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.medsync_confirm_google_appointment_sync(
  p_appointment_id UUID,
  p_reservation_token TEXT DEFAULT NULL,
  p_google_calendar_id TEXT DEFAULT NULL,
  p_google_event_id TEXT DEFAULT NULL,
  p_sync_status TEXT DEFAULT 'synced',
  p_error_message TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row RECORD;
BEGIN
  SELECT id, reservation_token INTO v_row
  FROM public.appointments
  WHERE id = p_appointment_id
  LIMIT 1;

  IF v_row.id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'APPOINTMENT_NOT_FOUND', 'error', 'Agendamento não encontrado.');
  END IF;

  IF p_reservation_token IS NOT NULL AND v_row.reservation_token IS NOT NULL
     AND v_row.reservation_token <> p_reservation_token THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_RESERVATION_TOKEN', 'error', 'Token de reserva divergente.');
  END IF;

  UPDATE public.appointments
  SET
    google_calendar_id = COALESCE(NULLIF(trim(COALESCE(p_google_calendar_id, '')), ''), google_calendar_id),
    google_event_id = COALESCE(NULLIF(trim(COALESCE(p_google_event_id, '')), ''), google_event_id),
    google_sync_status = CASE
      WHEN p_sync_status IN ('not_linked', 'pending_reservation', 'synced', 'sync_failed', 'cancelled_external')
      THEN p_sync_status
      ELSE 'synced'
    END,
    google_sync_error = p_error_message,
    google_synced_at = CASE WHEN p_sync_status = 'synced' THEN now() ELSE google_synced_at END,
    reservation_token = NULL,
    reservation_expires_at = NULL,
    updated_at = now()
  WHERE id = p_appointment_id;

  RETURN jsonb_build_object('success', true, 'appointment_id', p_appointment_id);
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_confirm_google_appointment_sync(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.medsync_confirm_google_appointment_sync(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.medsync_release_appointment_reservation(
  p_appointment_id UUID,
  p_reservation_token TEXT DEFAULT NULL,
  p_reason TEXT DEFAULT 'Falha ao criar evento no Google Agenda'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row RECORD;
BEGIN
  SELECT id, reservation_token, google_sync_status INTO v_row
  FROM public.appointments
  WHERE id = p_appointment_id
  LIMIT 1;

  IF v_row.id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'APPOINTMENT_NOT_FOUND');
  END IF;

  IF p_reservation_token IS NOT NULL AND v_row.reservation_token IS NOT NULL
     AND v_row.reservation_token <> p_reservation_token THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_RESERVATION_TOKEN');
  END IF;

  UPDATE public.appointments
  SET
    status = 'cancelled',
    cancellation_reason = COALESCE(NULLIF(trim(p_reason), ''), 'Falha ao sincronizar agendamento com Google Agenda.'),
    google_sync_status = 'sync_failed',
    google_sync_error = p_reason,
    reservation_token = NULL,
    reservation_expires_at = NULL,
    updated_at = now()
  WHERE id = p_appointment_id;

  RETURN jsonb_build_object('success', true, 'appointment_id', p_appointment_id, 'released', true);
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_release_appointment_reservation(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.medsync_release_appointment_reservation(UUID, TEXT, TEXT) TO service_role;

-- ----------------------------------------------------------------------------
-- 11. RPC PROTEGIDA: VINCULAR AGENDA EXISTENTE DO DR. NEWTON MUREB ("AGENDA CLÍNICA")
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.medsync_link_protected_newton_mureb_calendar(
  p_organization_id UUID,
  p_professional_id UUID,
  p_calendar_id TEXT,
  p_calendar_name TEXT DEFAULT 'AGENDA CLÍNICA',
  p_google_account_email TEXT DEFAULT 'admin@drnewtonmureb.com.br',
  p_branch_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  INSERT INTO public.professional_google_calendars (
    organization_id,
    professional_id,
    branch_id,
    google_account_email,
    calendar_id,
    calendar_name,
    calendar_timezone,
    is_primary_calendar,
    is_protected_mapping,
    sync_status,
    last_sync_at
  ) VALUES (
    p_organization_id,
    p_professional_id,
    p_branch_id,
    lower(trim(p_google_account_email)),
    trim(p_calendar_id),
    COALESCE(NULLIF(trim(p_calendar_name), ''), 'AGENDA CLÍNICA'),
    'America/Sao_Paulo',
    true,
    true,
    'synced',
    now()
  )
  ON CONFLICT (organization_id, professional_id)
  DO UPDATE SET
    google_account_email = EXCLUDED.google_account_email,
    calendar_id = EXCLUDED.calendar_id,
    calendar_name = CASE
      WHEN upper(trim(public.professional_google_calendars.calendar_name)) IN ('AGENDA CLÍNICA', 'AGENDA CLINICA')
      THEN public.professional_google_calendars.calendar_name
      ELSE EXCLUDED.calendar_name
    END,
    branch_id = COALESCE(EXCLUDED.branch_id, public.professional_google_calendars.branch_id),
    is_primary_calendar = true,
    is_protected_mapping = true,
    sync_status = 'synced',
    last_sync_at = now(),
    last_error = NULL
  RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'success', true,
    'id', v_id,
    'calendar_id', trim(p_calendar_id),
    'calendar_name', COALESCE(NULLIF(trim(p_calendar_name), ''), 'AGENDA CLÍNICA'),
    'is_protected_mapping', true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_link_protected_newton_mureb_calendar(UUID, UUID, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.medsync_link_protected_newton_mureb_calendar(UUID, UUID, TEXT, TEXT, TEXT, UUID) TO service_role;

COMMIT;
