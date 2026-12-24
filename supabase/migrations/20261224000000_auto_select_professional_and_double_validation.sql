-- ============================================================================
-- NEXCLIN — SELEÇÃO AUTOMÁTICA DE PROFISSIONAIS & VALIDAÇÃO DUPLA
-- Migration: 20261224000000_auto_select_professional_and_double_validation.sql
--
-- Projeto alvo: ihebxlhbrihgzrjvwdwb
-- Incremental e idempotente. Preserva RLS, AGENDA CLÍNICA (Dr. Newton Mureb),
-- conexões Google Calendar existentes e todos os agendamentos históricos.
--
-- O que esta migration faz:
-- 1. Adiciona public.clinics.auto_select_professional BOOLEAN NOT NULL DEFAULT false
--    (comportamento padrão: DESABILITADO para todas as clínicas).
-- 2. Protege alteração de auto_select_professional via trigger RBAC estrito
--    (somente super_admin, clinic_admin, settings:edit/admin ou service_role).
-- 3. Atualiza medsync_get_public_clinic_identity para expor auto_select_professional.
-- 4. Atualiza medsync_check_professional_availability para exigir expediente aberto
--    (código NO_SCHEDULE_CONFIGURED: "Profissional sem agenda aberta para o período desejado").
-- 5. Atualiza medsync_get_google_availability_context (com p_specialty_id opcional)
--    para respeitar auto_select_professional e retornar lista de candidatos elegíveis
--    (sem fallback para default_professional_id nem seleção implícita quando desabilitado).
-- 6. Atualiza medsync_reserve_appointment_slot para respeitar auto_select_professional
--    (nunca auto-seleciona quando desabilitado) mantendo pg_advisory_xact_lock por profissional.
-- ============================================================================

BEGIN;

-- 1. Coluna organizacional/clínica: padrão DESABILITADO (false)
ALTER TABLE public.clinics
  ADD COLUMN IF NOT EXISTS auto_select_professional BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.clinics.auto_select_professional IS
  'Controla se o agendamento pode selecionar automaticamente um profissional elegível e disponível (expediente + Google Calendar + NexClin). Padrão: false (seleção manual).';

-- 2. Guarda RBAC estrita para alteração de auto_select_professional
CREATE OR REPLACE FUNCTION public.medsync_guard_clinic_auto_select_setting()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.auto_select_professional IS DISTINCT FROM OLD.auto_select_professional THEN
    IF current_user IN ('service_role', 'postgres', 'supabase_admin')
       OR COALESCE(auth.role(), '') = 'service_role'
       OR public.medsync_is_saas_platform_admin()
       OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
       OR public.medsync_has_menu_permission('settings', 'edit')
       OR public.medsync_has_menu_permission('settings', 'admin') THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'FORBIDDEN_SETTING_CHANGE: Apenas administradores da clínica ou usuários com permissão de Configurações podem alterar a seleção automática de profissional.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_clinics_guard_auto_select_setting ON public.clinics;
CREATE TRIGGER trg_clinics_guard_auto_select_setting
  BEFORE UPDATE ON public.clinics
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_guard_clinic_auto_select_setting();

-- 3. Atualiza identidade pública para expor auto_select_professional (booleano não sensível)
CREATE OR REPLACE FUNCTION public.medsync_get_public_clinic_identity(
  p_domain TEXT DEFAULT NULL,
  p_slug TEXT DEFAULT NULL,
  p_organization_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_norm_domain TEXT := lower(trim(COALESCE(p_domain, '')));
  v_bare_domain TEXT := regexp_replace(lower(trim(COALESCE(p_domain, ''))), '^www\.', '');
  v_norm_slug TEXT := lower(trim(COALESCE(p_slug, '')));
  v_org_id UUID := p_organization_id;
  v_org public.organizations%ROWTYPE;
  v_clinic public.clinics%ROWTYPE;
  v_website public.websites%ROWTYPE;
  v_has_clinic BOOLEAN := false;
  v_has_website BOOLEAN := false;
  v_branches JSONB := '[]'::jsonb;
  v_professionals JSONB := '[]'::jsonb;
  v_services JSONB := '[]'::jsonb;
BEGIN
  IF v_org_id IS NULL AND v_norm_domain <> '' THEN
    SELECT cd.organization_id
      INTO v_org_id
      FROM public.clinic_domains cd
      JOIN public.organizations o ON o.id = cd.organization_id
     WHERE lower(cd.domain) IN (v_norm_domain, v_bare_domain, 'www.' || v_bare_domain)
       AND o.status IN ('active', 'trial')
     LIMIT 1;
  END IF;

  IF v_org_id IS NULL AND v_norm_domain <> '' THEN
    SELECT w.organization_id
      INTO v_org_id
      FROM public.websites w
      JOIN public.organizations o ON o.id = w.organization_id
     WHERE lower(COALESCE(w.custom_domain, '')) IN (v_norm_domain, v_bare_domain, 'www.' || v_bare_domain)
       AND o.status IN ('active', 'trial')
     LIMIT 1;
  END IF;

  IF v_org_id IS NULL AND v_norm_slug <> '' THEN
    SELECT o.id
      INTO v_org_id
      FROM public.organizations o
     WHERE lower(o.slug) = v_norm_slug
       AND o.status IN ('active', 'trial')
     LIMIT 1;
  END IF;

  IF v_org_id IS NULL AND v_norm_slug <> '' THEN
    SELECT w.organization_id
      INTO v_org_id
      FROM public.websites w
      JOIN public.organizations o ON o.id = w.organization_id
     WHERE lower(w.slug) = v_norm_slug
       AND o.status IN ('active', 'trial')
     LIMIT 1;
  END IF;

  IF v_org_id IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT *
    INTO v_org
    FROM public.organizations o
   WHERE o.id = v_org_id
     AND o.status IN ('active', 'trial')
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT *
    INTO v_clinic
    FROM public.clinics c
   WHERE c.organization_id = v_org.id
   ORDER BY c.created_at ASC
   LIMIT 1;
  v_has_clinic := FOUND;

  SELECT *
    INTO v_website
    FROM public.websites w
   WHERE w.organization_id = v_org.id
     AND w.is_published = true
   ORDER BY w.updated_at DESC NULLS LAST, w.created_at ASC
   LIMIT 1;
  v_has_website := FOUND;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', b.id,
        'organization_id', b.organization_id,
        'clinic_id', b.clinic_id,
        'name', b.name,
        'code', b.code,
        'is_headquarters', b.is_headquarters,
        'document_number', b.document_number,
        'phone', b.phone,
        'whatsapp', b.whatsapp,
        'email', b.email,
        'postal_code', b.postal_code,
        'street', b.street,
        'number', b.number,
        'complement', b.complement,
        'neighborhood', b.neighborhood,
        'city', b.city,
        'state', b.state,
        'opening_hours', b.opening_hours,
        'patient_sharing_mode', b.patient_sharing_mode,
        'is_active', b.is_active
      )
      ORDER BY b.is_headquarters DESC, b.name ASC
    ),
    '[]'::jsonb
  )
  INTO v_branches
  FROM public.branches b
  WHERE b.organization_id = v_org.id
    AND b.is_active = true;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'organization_id', p.organization_id,
        'full_name', p.full_name,
        'council_number', p.council_number,
        'specialty_id', p.specialty_id,
        'bio', p.bio,
        'color', p.color,
        'avatar_url', p.avatar_url,
        'is_active', p.is_active
      )
      ORDER BY p.full_name ASC
    ),
    '[]'::jsonb
  )
  INTO v_professionals
  FROM public.professionals p
  WHERE p.organization_id = v_org.id
    AND p.is_active = true;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'organization_id', s.organization_id,
        'name', s.name,
        'duration_minutes', s.duration_minutes,
        'price', s.price,
        'description', s.description,
        'specialty_id', s.specialty_id,
        'is_active', s.is_active
      )
      ORDER BY s.name ASC
    ),
    '[]'::jsonb
  )
  INTO v_services
  FROM public.services s
  WHERE s.organization_id = v_org.id
    AND s.is_active = true;

  RETURN jsonb_build_object(
    'found', true,
    'organization', jsonb_build_object(
      'id', v_org.id,
      'name', v_org.name,
      'slug', v_org.slug,
      'status', v_org.status
    ),
    'clinic', CASE
      WHEN v_has_clinic THEN jsonb_build_object(
        'id', v_clinic.id,
        'organization_id', v_clinic.organization_id,
        'legal_name', v_clinic.legal_name,
        'trade_name', v_clinic.trade_name,
        'document_number', v_clinic.document_number,
        'municipal_registration', v_clinic.municipal_registration,
        'email', v_clinic.email,
        'phone', v_clinic.phone,
        'whatsapp', v_clinic.whatsapp,
        'logo_url', v_clinic.logo_url,
        'primary_color', v_clinic.primary_color,
        'institutional_bio', v_clinic.institutional_bio,
        'n8n_webhook_disponibilidade', v_clinic.n8n_webhook_disponibilidade,
        'n8n_webhook_agendamento', v_clinic.n8n_webhook_agendamento,
        'auto_select_professional', COALESCE(v_clinic.auto_select_professional, false),
        'created_at', v_clinic.created_at
      )
      ELSE NULL
    END,
    'website', CASE WHEN v_has_website THEN to_jsonb(v_website) ELSE NULL END,
    'branches', v_branches,
    'professionals', v_professionals,
    'services', v_services
  );
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_get_public_clinic_identity(TEXT, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.medsync_get_public_clinic_identity(TEXT, TEXT, UUID) TO anon, authenticated, service_role;

-- 4. Atualiza medsync_check_professional_availability:
--    Exige expediente configurado (sem fallback implícito 08:00-18:00).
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
  v_tz TEXT := 'America/Sao_Paulo';
  v_local_start TIMESTAMP;
  v_local_end TIMESTAMP;
  v_dow SMALLINT;
  v_start_time TIME;
  v_end_time TIME;
  v_has_rules BOOLEAN := false;
  v_rule_matches BOOLEAN := false;
  v_has_prof_branches BOOLEAN := false;
  v_prof RECORD;
  v_block RECORD;
  v_conflict RECORD;
  v_srv RECORD;
BEGIN
  IF p_start_time IS NULL OR p_end_time IS NULL OR p_end_time <= p_start_time THEN
    RETURN jsonb_build_object(
      'available', false,
      'code', 'INVALID_INTERVAL',
      'reason', 'O horário de término deve ser posterior ao horário de início.'
    );
  END IF;

  -- Verifica se o profissional pertence à organização e está ativo
  SELECT id, full_name, is_active
  INTO v_prof
  FROM public.professionals
  WHERE id = p_professional_id
    AND organization_id = p_organization_id
  LIMIT 1;

  IF v_prof.id IS NULL THEN
    RETURN jsonb_build_object(
      'available', false,
      'code', 'PROFESSIONAL_NOT_FOUND',
      'reason', 'Profissional não encontrado nesta clínica.'
    );
  END IF;

  IF v_prof.is_active IS NOT TRUE THEN
    RETURN jsonb_build_object(
      'available', false,
      'code', 'INACTIVE_PROFESSIONAL',
      'reason', format('O profissional "%s" está inativo e não pode receber novos agendamentos.', v_prof.full_name)
    );
  END IF;

  -- Verifica vínculo profissional x filial (quando o profissional possui filiais vinculadas)
  IF p_branch_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.professional_branches pb
      WHERE pb.organization_id = p_organization_id
        AND pb.professional_id = p_professional_id
    ) INTO v_has_prof_branches;

    IF v_has_prof_branches AND NOT EXISTS (
      SELECT 1
      FROM public.professional_branches pb
      WHERE pb.organization_id = p_organization_id
        AND pb.professional_id = p_professional_id
        AND pb.branch_id = p_branch_id
    ) THEN
      RETURN jsonb_build_object(
        'available', false,
        'code', 'INCOMPATIBLE_BRANCH_PROFESSIONAL',
        'reason', 'O profissional selecionado não atende na filial informada.'
      );
    END IF;
  END IF;

  -- Validação de procedimento ativo e compatibilidade com o profissional
  IF p_service_id IS NOT NULL THEN
    SELECT id, name, is_active
    INTO v_srv
    FROM public.services
    WHERE id = p_service_id
      AND organization_id = p_organization_id
    LIMIT 1;

    IF v_srv.id IS NOT NULL AND v_srv.is_active IS NOT TRUE THEN
      RETURN jsonb_build_object(
        'available', false,
        'code', 'INACTIVE_PROCEDURE',
        'reason', format('O procedimento "%s" está inativo e não pode ser utilizado em novos agendamentos.', v_srv.name)
      );
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.service_professionals sp
      JOIN public.services s ON s.id = sp.service_id
      WHERE sp.service_id = p_service_id
        AND s.organization_id = p_organization_id
    ) AND NOT EXISTS (
      SELECT 1
      FROM public.service_professionals sp
      JOIN public.services s ON s.id = sp.service_id
      WHERE sp.service_id = p_service_id
        AND sp.professional_id = p_professional_id
        AND s.organization_id = p_organization_id
    ) THEN
      RETURN jsonb_build_object(
        'available', false,
        'code', 'INCOMPATIBLE_PROFESSIONAL',
        'reason', 'O profissional selecionado não está habilitado para executar este procedimento.'
      );
    END IF;
  END IF;

  -- Timezone real da organização
  SELECT COALESCE(NULLIF(trim(o.timezone), ''), 'America/Sao_Paulo')
  INTO v_tz
  FROM public.organizations o
  WHERE o.id = p_organization_id
  LIMIT 1;
  v_tz := COALESCE(v_tz, 'America/Sao_Paulo');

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

  -- Regras de expediente e intervalos (OBRIGATÓRIO: sem fallback implícito)
  SELECT EXISTS (
    SELECT 1
    FROM public.professional_availability_rules par
    WHERE par.organization_id = p_organization_id
      AND par.professional_id = p_professional_id
      AND par.is_active = true
      AND (par.branch_id IS NULL OR p_branch_id IS NULL OR par.branch_id = p_branch_id)
  ) INTO v_has_rules;

  IF NOT v_has_rules THEN
    RETURN jsonb_build_object(
      'available', false,
      'code', 'NO_SCHEDULE_CONFIGURED',
      'reason', 'Profissional sem agenda aberta para o período desejado.'
    );
  END IF;

  v_local_start := p_start_time AT TIME ZONE v_tz;
  v_local_end := p_end_time AT TIME ZONE v_tz;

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
      'reason', 'Profissional sem agenda aberta para o período desejado.'
    );
  END IF;

  -- Sobreposição com atendimentos ativos (cancelados e reservas expiradas não bloqueiam)
  IF COALESCE(p_is_overbook, false) IS NOT TRUE THEN
    SELECT a.id, a.start_time, a.end_time
    INTO v_conflict
    FROM public.appointments a
    WHERE a.organization_id = p_organization_id
      AND a.professional_id = p_professional_id
      AND a.status <> 'cancelled'
      AND NOT (
        a.google_sync_status = 'pending_reservation'
        AND a.reservation_expires_at IS NOT NULL
        AND a.reservation_expires_at < now()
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

  RETURN jsonb_build_object('available', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.medsync_check_professional_availability(UUID, UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, UUID, BOOLEAN) TO authenticated, service_role;

-- 5. Atualiza medsync_get_google_availability_context:
--    - Adiciona p_specialty_id UUID DEFAULT NULL (remove assinatura anterior de 7 args para evitar ambiguidade PostgREST)
--    - Respeita public.clinics.auto_select_professional (DEFAULT false)
--    - Quando auto_select_professional = false e p_professional_id IS NULL: retorna PROFESSIONAL_REQUIRED (sem fallback para default_professional_id nem seleção única implícita)
--    - Quando auto_select_professional = true e p_professional_id IS NULL: retorna 'selectionMode': 'auto_candidates' com todos os profissionais elegíveis + regras + bloqueios + agendamentos + calendário Google + contagem de consultas ativas no dia
DROP FUNCTION IF EXISTS public.medsync_get_google_availability_context(UUID, TEXT, UUID, UUID, UUID, DATE, TEXT);

CREATE OR REPLACE FUNCTION public.medsync_get_google_availability_context(
  p_organization_id UUID DEFAULT NULL,
  p_tenant_slug TEXT DEFAULT NULL,
  p_branch_id UUID DEFAULT NULL,
  p_professional_id UUID DEFAULT NULL,
  p_service_id UUID DEFAULT NULL,
  p_date_ymd DATE DEFAULT NULL,
  p_timezone TEXT DEFAULT NULL,
  p_specialty_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org RECORD;
  v_clinic RECORD;
  v_auto_select_enabled BOOLEAN := false;
  v_branch RECORD;
  v_service RECORD;
  v_prof RECORD;
  v_integration RECORD;
  v_gcal RECORD;
  v_timezone TEXT := 'America/Sao_Paulo';
  v_target_date DATE;
  v_window_start TIMESTAMPTZ;
  v_window_end TIMESTAMPTZ;
  v_day_start TIMESTAMPTZ;
  v_day_end TIMESTAMPTZ;
  v_rules JSONB := '[]'::jsonb;
  v_blocks JSONB := '[]'::jsonb;
  v_appointments JSONB := '[]'::jsonb;
  v_candidates JSONB := '[]'::jsonb;
  v_has_prof_branches BOOLEAN := false;
BEGIN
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

  SELECT id, COALESCE(auto_select_professional, false) AS auto_select_professional
  INTO v_clinic
  FROM public.clinics
  WHERE organization_id = v_org.id
  ORDER BY created_at ASC
  LIMIT 1;
  v_auto_select_enabled := COALESCE(v_clinic.auto_select_professional, false);

  v_timezone := COALESCE(NULLIF(trim(p_timezone), ''), v_org.timezone, 'America/Sao_Paulo');
  v_target_date := COALESCE(p_date_ymd, (now() AT TIME ZONE v_timezone)::date);

  -- Expirar reservas pendentes vencidas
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

  SELECT id, google_account_email, connection_status, oauth_status, last_sync_at
  INTO v_integration
  FROM public.google_calendar_integrations
  WHERE organization_id = v_org.id
  LIMIT 1;

  v_window_start := ((v_target_date - INTERVAL '1 day')::timestamp) AT TIME ZONE v_timezone;
  v_window_end := ((v_target_date + INTERVAL '2 days')::timestamp) AT TIME ZONE v_timezone;
  v_day_start := (v_target_date::timestamp) AT TIME ZONE v_timezone;
  v_day_end := ((v_target_date + INTERVAL '1 day')::timestamp) AT TIME ZONE v_timezone;

  -- MODO 1: p_professional_id NÃO informado
  IF p_professional_id IS NULL THEN
    IF NOT v_auto_select_enabled THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'PROFESSIONAL_REQUIRED',
        'autoSelectEnabled', false,
        'error', 'Selecione manualmente o profissional responsável para consultar a disponibilidade.'
      );
    END IF;

    -- Seleção automática HABILITADA: retorna candidatos elegíveis para validação dupla na Edge Function
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'professional', jsonb_build_object(
            'id', p.id,
            'fullName', p.full_name,
            'councilNumber', p.council_number,
            'email', p.email,
            'isActive', p.is_active
          ),
          'professionalCalendar', (
            SELECT CASE WHEN pgc.id IS NOT NULL THEN jsonb_build_object(
              'id', pgc.id,
              'calendarId', pgc.calendar_id,
              'calendarName', pgc.calendar_name,
              'calendarTimezone', pgc.calendar_timezone,
              'googleAccountEmail', pgc.google_account_email,
              'isPrimaryCalendar', pgc.is_primary_calendar,
              'isProtectedMapping', pgc.is_protected_mapping,
              'syncStatus', pgc.sync_status
            ) ELSE NULL END
            FROM public.professional_google_calendars pgc
            WHERE pgc.organization_id = v_org.id
              AND pgc.professional_id = p.id
            LIMIT 1
          ),
          'activeAppointmentsCount', (
            SELECT count(*)::int
            FROM public.appointments ac
            WHERE ac.organization_id = v_org.id
              AND ac.professional_id = p.id
              AND ac.status <> 'cancelled'
              AND NOT (
                ac.google_sync_status = 'pending_reservation'
                AND ac.reservation_expires_at IS NOT NULL
                AND ac.reservation_expires_at < now()
              )
              AND ac.start_time < v_day_end
              AND ac.end_time > v_day_start
          ),
          'availabilityRules', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
              'id', par.id,
              'branchId', par.branch_id,
              'professionalId', par.professional_id,
              'dayOfWeek', par.day_of_week,
              'startTime', to_char(par.start_time, 'HH24:MI'),
              'endTime', to_char(par.end_time, 'HH24:MI'),
              'breakStartTime', CASE WHEN par.break_start_time IS NOT NULL THEN to_char(par.break_start_time, 'HH24:MI') ELSE NULL END,
              'breakEndTime', CASE WHEN par.break_end_time IS NOT NULL THEN to_char(par.break_end_time, 'HH24:MI') ELSE NULL END,
              'slotIntervalMinutes', par.slot_interval_minutes,
              'isActive', par.is_active
            ))
            FROM public.professional_availability_rules par
            WHERE par.organization_id = v_org.id
              AND par.professional_id = p.id
              AND par.is_active = true
              AND (par.branch_id IS NULL OR v_branch.id IS NULL OR par.branch_id = v_branch.id)
          ), '[]'::jsonb),
          'timeBlocks', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
              'id', ptb.id,
              'branchId', ptb.branch_id,
              'professionalId', ptb.professional_id,
              'blockType', ptb.block_type,
              'title', ptb.title,
              'startTime', ptb.start_time,
              'endTime', ptb.end_time,
              'isActive', ptb.is_active
            ))
            FROM public.professional_time_blocks ptb
            WHERE ptb.organization_id = v_org.id
              AND ptb.professional_id = p.id
              AND ptb.is_active = true
              AND ptb.start_time < v_window_end
              AND ptb.end_time > v_window_start
          ), '[]'::jsonb),
          'appointments', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
              'id', a.id,
              'branchId', a.branch_id,
              'professionalId', a.professional_id,
              'startTime', a.start_time,
              'endTime', a.end_time,
              'status', a.status,
              'googleEventId', a.google_event_id,
              'googleSyncStatus', a.google_sync_status
            ))
            FROM public.appointments a
            WHERE a.organization_id = v_org.id
              AND a.professional_id = p.id
              AND a.status <> 'cancelled'
              AND NOT (
                a.google_sync_status = 'pending_reservation'
                AND a.reservation_expires_at IS NOT NULL
                AND a.reservation_expires_at < now()
              )
              AND a.start_time < v_window_end
              AND a.end_time > v_window_start
          ), '[]'::jsonb)
        )
        ORDER BY p.full_name ASC, p.id ASC
      ),
      '[]'::jsonb
    )
    INTO v_candidates
    FROM public.professionals p
    WHERE p.organization_id = v_org.id
      AND p.is_active = true
      AND (
        v_branch.id IS NULL
        OR NOT EXISTS (
          SELECT 1 FROM public.professional_branches pb
          WHERE pb.organization_id = v_org.id AND pb.professional_id = p.id
        )
        OR EXISTS (
          SELECT 1 FROM public.professional_branches pb
          WHERE pb.organization_id = v_org.id AND pb.professional_id = p.id AND pb.branch_id = v_branch.id
        )
      )
      AND (
        v_service.id IS NULL
        OR NOT EXISTS (SELECT 1 FROM public.service_professionals sp WHERE sp.service_id = v_service.id)
        OR EXISTS (
          SELECT 1 FROM public.service_professionals sp
          WHERE sp.service_id = v_service.id AND sp.professional_id = p.id
        )
      )
      AND (
        p_specialty_id IS NULL
        OR p.specialty_id = p_specialty_id
        OR EXISTS (
          SELECT 1 FROM public.professional_specialties ps
          WHERE ps.organization_id = v_org.id
            AND ps.professional_id = p.id
            AND ps.specialty_id = p_specialty_id
        )
      );

    RETURN jsonb_build_object(
      'success', true,
      'selectionMode', 'auto_candidates',
      'autoSelectEnabled', true,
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
      'candidates', v_candidates
    );
  END IF;

  -- MODO 2: Profissional explicitamente selecionado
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

  IF v_branch.id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.professional_branches pb
      WHERE pb.organization_id = v_org.id AND pb.professional_id = v_prof.id
    ) INTO v_has_prof_branches;

    IF v_has_prof_branches AND NOT EXISTS (
      SELECT 1 FROM public.professional_branches pb
      WHERE pb.organization_id = v_org.id AND pb.professional_id = v_prof.id AND pb.branch_id = v_branch.id
    ) THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'INCOMPATIBLE_BRANCH_PROFESSIONAL',
        'error', 'O profissional selecionado não atende na filial informada.'
      );
    END IF;
  END IF;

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

  IF p_specialty_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.professionals p
    WHERE p.id = v_prof.id
      AND p.organization_id = v_org.id
      AND (
        p.specialty_id = p_specialty_id
        OR EXISTS (
          SELECT 1 FROM public.professional_specialties ps
          WHERE ps.organization_id = v_org.id
            AND ps.professional_id = p.id
            AND ps.specialty_id = p_specialty_id
        )
      )
  ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INCOMPATIBLE_SPECIALTY',
      'error', 'O profissional selecionado não possui vínculo com a especialidade informada.'
    );
  END IF;

  SELECT id, calendar_id, calendar_name, calendar_timezone, google_account_email,
         is_primary_calendar, is_protected_mapping, sync_status
  INTO v_gcal
  FROM public.professional_google_calendars
  WHERE organization_id = v_org.id
    AND professional_id = v_prof.id
  LIMIT 1;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', par.id,
    'branchId', par.branch_id,
    'professionalId', par.professional_id,
    'dayOfWeek', par.day_of_week,
    'startTime', to_char(par.start_time, 'HH24:MI'),
    'endTime', to_char(par.end_time, 'HH24:MI'),
    'breakStartTime', CASE WHEN par.break_start_time IS NOT NULL THEN to_char(par.break_start_time, 'HH24:MI') ELSE NULL END,
    'breakEndTime', CASE WHEN par.break_end_time IS NOT NULL THEN to_char(par.break_end_time, 'HH24:MI') ELSE NULL END,
    'slotIntervalMinutes', par.slot_interval_minutes,
    'isActive', par.is_active
  )), '[]'::jsonb)
  INTO v_rules
  FROM public.professional_availability_rules par
  WHERE par.organization_id = v_org.id
    AND par.professional_id = v_prof.id
    AND par.is_active = true
    AND (par.branch_id IS NULL OR v_branch.id IS NULL OR par.branch_id = v_branch.id);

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
    AND NOT (
      a.google_sync_status = 'pending_reservation'
      AND a.reservation_expires_at IS NOT NULL
      AND a.reservation_expires_at < now()
    )
    AND a.start_time < v_window_end
    AND a.end_time > v_window_start;

  RETURN jsonb_build_object(
    'success', true,
    'selectionMode', 'explicit',
    'autoSelectEnabled', v_auto_select_enabled,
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

REVOKE ALL ON FUNCTION public.medsync_get_google_availability_context(UUID, TEXT, UUID, UUID, UUID, DATE, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.medsync_get_google_availability_context(UUID, TEXT, UUID, UUID, UUID, DATE, TEXT, UUID) TO service_role;

-- 6. Atualiza medsync_reserve_appointment_slot:
--    Exige p_professional_id explícito (ou seleção previamente validada pela Edge Function)
--    quando auto_select_professional = false; preserva pg_advisory_xact_lock por profissional.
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
  v_auto_select_enabled BOOLEAN := false;
BEGIN
  IF p_organization_id IS NOT NULL THEN
    SELECT id INTO v_org_id FROM public.organizations WHERE id = p_organization_id LIMIT 1;
  ELSIF p_tenant_slug IS NOT NULL AND trim(p_tenant_slug) <> '' THEN
    SELECT id INTO v_org_id FROM public.organizations WHERE lower(slug) = lower(trim(p_tenant_slug)) LIMIT 1;
  END IF;

  IF v_org_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'ORGANIZATION_NOT_FOUND', 'error', 'Clínica não encontrada.');
  END IF;

  SELECT COALESCE(auto_select_professional, false)
  INTO v_auto_select_enabled
  FROM public.clinics
  WHERE organization_id = v_org_id
  ORDER BY created_at ASC
  LIMIT 1;
  v_auto_select_enabled := COALESCE(v_auto_select_enabled, false);

  IF p_branch_id IS NOT NULL THEN
    SELECT id INTO v_branch_id FROM public.branches WHERE id = p_branch_id AND organization_id = v_org_id AND is_active = true LIMIT 1;
  ELSE
    SELECT id INTO v_branch_id FROM public.branches WHERE organization_id = v_org_id AND is_active = true ORDER BY is_headquarters DESC, created_at ASC LIMIT 1;
  END IF;

  IF v_branch_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'BRANCH_NOT_FOUND', 'error', 'Filial ativa não encontrada nesta clínica.');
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

  IF p_professional_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'PROFESSIONAL_REQUIRED',
      'autoSelectEnabled', v_auto_select_enabled,
      'error', 'Informe explicitamente o profissional validado (professional_id) antes de reservar o horário.'
    );
  END IF;

  SELECT id, full_name, is_active INTO v_prof
  FROM public.professionals
  WHERE id = p_professional_id AND organization_id = v_org_id
  LIMIT 1;

  IF v_prof.id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'PROFESSIONAL_NOT_FOUND', 'error', 'Profissional não encontrado nesta clínica.');
  END IF;

  IF v_prof.is_active IS NOT TRUE THEN
    RETURN jsonb_build_object('success', false, 'code', 'INACTIVE_PROFESSIONAL', 'error', 'Este profissional está inativo para novos agendamentos.');
  END IF;

  -- Serialização por profissional na organização (evita double-booking concorrente)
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

-- 7. Atualiza medsync_resolve_public_website_by_hostname para expor auto_select_professional
CREATE OR REPLACE FUNCTION public.medsync_resolve_public_website_by_hostname(
  p_hostname TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_host TEXT := regexp_replace(
    regexp_replace(
      regexp_replace(lower(trim(COALESCE(p_hostname, ''))), '^https?://', ''),
      '/.*$',
      ''
    ),
    ':[0-9]+$',
    ''
  );
  v_bare_host TEXT;
  v_subdomain_slug TEXT := '';
  v_is_nexclin_subdomain BOOLEAN := false;
  v_website public.websites%ROWTYPE;
  v_domain_row public.clinic_domains%ROWTYPE;
  v_has_domain_row BOOLEAN := false;
  v_org public.organizations%ROWTYPE;
  v_clinic public.clinics%ROWTYPE;
  v_has_clinic BOOLEAN := false;
  v_branches JSONB := '[]'::jsonb;
  v_professionals JSONB := '[]'::jsonb;
  v_services JSONB := '[]'::jsonb;
  v_org_id UUID := NULL;
  v_resolved_by TEXT := NULL;
BEGIN
  v_host := regexp_replace(v_host, '\.$', '');
  v_bare_host := regexp_replace(v_host, '^www\.', '');

  IF v_host = '' THEN
    RETURN jsonb_build_object('found', false, 'reason', 'DOMAIN_NOT_FOUND', 'hostname', v_host);
  END IF;

  IF v_host IN ('nexclin.com.br', 'www.nexclin.com.br', 'app.nexclin.com.br', 'admin.nexclin.com.br') THEN
    RETURN jsonb_build_object('found', false, 'reason', 'RESERVED_HOST', 'hostname', v_host);
  END IF;

  IF v_host ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.nexclin\.com\.br$' THEN
    v_is_nexclin_subdomain := true;
    v_subdomain_slug := split_part(v_host, '.nexclin.com.br', 1);

    IF public.medsync_is_reserved_subdomain(v_subdomain_slug) THEN
      RETURN jsonb_build_object('found', false, 'reason', 'RESERVED_HOST', 'hostname', v_host, 'subdomain', v_subdomain_slug);
    END IF;

    SELECT *
      INTO v_website
      FROM public.websites w
     WHERE lower(COALESCE(w.subdomain, '')) = v_subdomain_slug
        OR lower(COALESCE(w.slug, '')) = v_subdomain_slug
     ORDER BY (lower(COALESCE(w.subdomain, '')) = v_subdomain_slug) DESC, w.updated_at DESC NULLS LAST
     LIMIT 1;

    IF FOUND THEN
      v_org_id := v_website.organization_id;
      v_resolved_by := 'subdomain';
    ELSE
      SELECT o.id
        INTO v_org_id
        FROM public.organizations o
       WHERE lower(o.slug) = v_subdomain_slug
       LIMIT 1;
      IF v_org_id IS NOT NULL THEN
        v_resolved_by := 'organization_slug';
      END IF;
    END IF;

    SELECT *
      INTO v_domain_row
      FROM public.clinic_domains cd
     WHERE lower(cd.domain) = v_host
     LIMIT 1;
    v_has_domain_row := FOUND;

    IF v_has_domain_row AND v_domain_row.is_active = false THEN
      RETURN jsonb_build_object('found', false, 'reason', 'DOMAIN_DISABLED', 'hostname', v_host);
    END IF;
  ELSE
    SELECT *
      INTO v_domain_row
      FROM public.clinic_domains cd
     WHERE lower(cd.domain) IN (v_host, v_bare_host, 'www.' || v_bare_host)
     ORDER BY (lower(cd.domain) = v_host) DESC, cd.is_verified DESC, cd.is_active DESC
     LIMIT 1;
    v_has_domain_row := FOUND;

    IF NOT v_has_domain_row THEN
      RETURN jsonb_build_object('found', false, 'reason', 'DOMAIN_NOT_FOUND', 'hostname', v_host);
    END IF;

    IF v_domain_row.is_active = false OR v_domain_row.lifecycle_status = 'DISABLED' THEN
      RETURN jsonb_build_object('found', false, 'reason', 'DOMAIN_DISABLED', 'hostname', v_host);
    END IF;

    IF v_domain_row.is_verified IS NOT TRUE
       OR v_domain_row.lifecycle_status NOT IN ('ACTIVE', 'DOMAIN_VALIDATED', 'AWAITING_SSL') THEN
      RETURN jsonb_build_object(
        'found', false,
        'reason', 'DOMAIN_NOT_VERIFIED',
        'hostname', v_host,
        'lifecycle_status', v_domain_row.lifecycle_status
      );
    END IF;

    v_org_id := v_domain_row.organization_id;
    v_resolved_by := 'custom_domain';
  END IF;

  IF v_org_id IS NULL THEN
    RETURN jsonb_build_object('found', false, 'reason', 'DOMAIN_NOT_FOUND', 'hostname', v_host);
  END IF;

  SELECT *
    INTO v_org
    FROM public.organizations o
   WHERE o.id = v_org_id
     AND o.status IN ('active', 'trial')
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false, 'reason', 'ORGANIZATION_INACTIVE', 'hostname', v_host);
  END IF;

  IF v_website.id IS NULL THEN
    SELECT *
      INTO v_website
      FROM public.websites w
     WHERE w.organization_id = v_org.id
     ORDER BY w.updated_at DESC NULLS LAST, w.created_at ASC
     LIMIT 1;
  END IF;

  IF NOT (v_has_domain_row AND v_domain_row.domain_type IN ('app', 'clinic_app', 'booking', 'clinic_booking')) THEN
    IF v_website.id IS NULL OR v_website.is_published IS NOT TRUE THEN
      RETURN jsonb_build_object(
        'found', false,
        'reason', 'SITE_UNPUBLISHED',
        'hostname', v_host,
        'organization_id', v_org.id
      );
    END IF;
  END IF;

  SELECT *
    INTO v_clinic
    FROM public.clinics c
   WHERE c.organization_id = v_org.id
   ORDER BY c.created_at ASC
   LIMIT 1;
  v_has_clinic := FOUND;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', b.id,
        'organization_id', b.organization_id,
        'clinic_id', b.clinic_id,
        'name', b.name,
        'code', b.code,
        'is_headquarters', b.is_headquarters,
        'document_number', b.document_number,
        'phone', b.phone,
        'whatsapp', b.whatsapp,
        'email', b.email,
        'postal_code', b.postal_code,
        'street', b.street,
        'number', b.number,
        'complement', b.complement,
        'neighborhood', b.neighborhood,
        'city', b.city,
        'state', b.state,
        'opening_hours', b.opening_hours,
        'patient_sharing_mode', b.patient_sharing_mode,
        'is_active', b.is_active
      )
      ORDER BY b.is_headquarters DESC, b.name ASC
    ),
    '[]'::jsonb
  )
  INTO v_branches
  FROM public.branches b
  WHERE b.organization_id = v_org.id
    AND b.is_active = true;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'organization_id', p.organization_id,
        'full_name', p.full_name,
        'council_number', p.council_number,
        'specialty_id', p.specialty_id,
        'specialty_name', sp.name,
        'bio', p.bio,
        'color', p.color,
        'avatar_url', p.avatar_url,
        'is_active', p.is_active
      )
      ORDER BY p.full_name ASC
    ),
    '[]'::jsonb
  )
  INTO v_professionals
  FROM public.professionals p
  LEFT JOIN public.specialties sp ON sp.id = p.specialty_id
  WHERE p.organization_id = v_org.id
    AND p.is_active = true;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'organization_id', s.organization_id,
        'name', s.name,
        'duration_minutes', s.duration_minutes,
        'price', s.price,
        'description', s.description,
        'specialty_id', s.specialty_id,
        'is_active', s.is_active
      )
      ORDER BY s.name ASC
    ),
    '[]'::jsonb
  )
  INTO v_services
  FROM public.services s
  WHERE s.organization_id = v_org.id
    AND s.is_active = true;

  RETURN jsonb_build_object(
    'found', true,
    'resolved_by', v_resolved_by,
    'hostname', v_host,
    'is_subdomain', v_is_nexclin_subdomain,
    'domain', CASE
      WHEN v_has_domain_row THEN jsonb_build_object(
        'id', v_domain_row.id,
        'organization_id', v_domain_row.organization_id,
        'clinic_id', v_domain_row.clinic_id,
        'domain', v_domain_row.domain,
        'domain_type', v_domain_row.domain_type,
        'is_verified', v_domain_row.is_verified,
        'is_active', v_domain_row.is_active,
        'lifecycle_status', v_domain_row.lifecycle_status,
        'dns_status', v_domain_row.dns_status,
        'ssl_status', v_domain_row.ssl_status,
        'is_primary', v_domain_row.is_primary,
        'is_subdomain', v_domain_row.is_subdomain
      )
      ELSE NULL
    END,
    'organization', jsonb_build_object(
      'id', v_org.id,
      'name', v_org.name,
      'slug', v_org.slug,
      'status', v_org.status
    ),
    'clinic', CASE
      WHEN v_has_clinic THEN jsonb_build_object(
        'id', v_clinic.id,
        'organization_id', v_clinic.organization_id,
        'legal_name', v_clinic.legal_name,
        'trade_name', v_clinic.trade_name,
        'document_number', v_clinic.document_number,
        'municipal_registration', v_clinic.municipal_registration,
        'email', v_clinic.email,
        'phone', v_clinic.phone,
        'whatsapp', v_clinic.whatsapp,
        'logo_url', v_clinic.logo_url,
        'primary_color', v_clinic.primary_color,
        'institutional_bio', v_clinic.institutional_bio,
        'n8n_webhook_disponibilidade', v_clinic.n8n_webhook_disponibilidade,
        'n8n_webhook_agendamento', v_clinic.n8n_webhook_agendamento,
        'auto_select_professional', COALESCE(v_clinic.auto_select_professional, false),
        'created_at', v_clinic.created_at
      )
      ELSE NULL
    END,
    'website', jsonb_build_object(
      'id', v_website.id,
      'organization_id', v_website.organization_id,
      'clinic_id', v_website.clinic_id,
      'slug', v_website.slug,
      'subdomain', v_website.subdomain,
      'custom_domain', v_website.custom_domain,
      'primary_domain_mode', v_website.primary_domain_mode,
      'title', v_website.title,
      'tagline', v_website.tagline,
      'palette_name', v_website.palette_name,
      'hero_headline', v_website.hero_headline,
      'hero_subheadline', v_website.hero_subheadline,
      'about_text', v_website.about_text,
      'medical_approach', v_website.medical_approach,
      'online_booking_enabled', v_website.online_booking_enabled,
      'contact_phone', v_website.contact_phone,
      'contact_whatsapp', v_website.contact_whatsapp,
      'contact_email', v_website.contact_email,
      'is_published', v_website.is_published,
      'published_config', v_website.published_config,
      'seo_config', v_website.seo_config,
      'theme_config', v_website.theme_config,
      'published_at', v_website.published_at,
      'published_version', v_website.published_version,
      'updated_at', v_website.updated_at
    ),
    'branches', v_branches,
    'professionals', v_professionals,
    'services', v_services
  );
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_resolve_public_website_by_hostname(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.medsync_resolve_public_website_by_hostname(TEXT) TO anon, authenticated, service_role;

COMMIT;
