-- ============================================================================
-- NexClin — HOTFIX: corrigir erro "record \"v_service\" is not assigned yet"
-- Projeto Supabase alvo: ihebxlhbrihgzrjvwdwb
-- Causa: em public.medsync_get_google_availability_context, v_service estava
--        declarado como RECORD e só era atribuído quando p_service_id IS NOT NULL.
--        Ao consultar disponibilidade sem procedimento selecionado, ler
--        v_service.id disparava erro em runtime no PostgreSQL.
-- Também protege v_org quando p_organization_id e p_tenant_slug chegam nulos.
-- Migration incremental e idempotente (sem DROP TABLE, DELETE ou TRUNCATE).
-- ============================================================================

BEGIN;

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
  v_org_id UUID := NULL;
  v_org_name TEXT := NULL;
  v_org_slug TEXT := NULL;
  v_org_status TEXT := NULL;
  v_org_timezone TEXT := 'America/Sao_Paulo';
  v_has_org BOOLEAN := false;
  v_clinic public.clinics%ROWTYPE;
  v_auto_select_enabled BOOLEAN := false;
  v_branch public.branches%ROWTYPE;
  v_service public.services%ROWTYPE;
  v_has_service BOOLEAN := false;
  v_prof RECORD;
  v_integration public.google_calendar_integrations%ROWTYPE;
  v_gcal public.professional_google_calendars%ROWTYPE;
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
    SELECT id, name, slug, status, COALESCE(NULLIF(trim(timezone), ''), 'America/Sao_Paulo')
    INTO v_org_id, v_org_name, v_org_slug, v_org_status, v_org_timezone
    FROM public.organizations
    WHERE id = p_organization_id
    LIMIT 1;
    v_has_org := FOUND;
  ELSIF p_tenant_slug IS NOT NULL AND trim(p_tenant_slug) <> '' THEN
    SELECT id, name, slug, status, COALESCE(NULLIF(trim(timezone), ''), 'America/Sao_Paulo')
    INTO v_org_id, v_org_name, v_org_slug, v_org_status, v_org_timezone
    FROM public.organizations
    WHERE lower(slug) = lower(trim(p_tenant_slug))
    LIMIT 1;
    v_has_org := FOUND;
  END IF;

  IF NOT v_has_org OR v_org_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'ORGANIZATION_NOT_FOUND',
      'error', 'Organização/clínica não encontrada para os parâmetros informados.'
    );
  END IF;

  SELECT *
  INTO v_clinic
  FROM public.clinics
  WHERE organization_id = v_org_id
  ORDER BY created_at ASC
  LIMIT 1;
  v_auto_select_enabled := COALESCE(v_clinic.auto_select_professional, false);

  v_timezone := COALESCE(NULLIF(trim(p_timezone), ''), v_org_timezone, 'America/Sao_Paulo');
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
  WHERE organization_id = v_org_id
    AND google_sync_status = 'pending_reservation'
    AND status <> 'cancelled'
    AND reservation_expires_at IS NOT NULL
    AND reservation_expires_at < now();

  IF p_branch_id IS NOT NULL THEN
    SELECT *
    INTO v_branch
    FROM public.branches
    WHERE id = p_branch_id
      AND organization_id = v_org_id
    LIMIT 1;
    IF v_branch.id IS NULL THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'BRANCH_NOT_FOUND',
        'error', 'Filial não encontrada nesta clínica.'
      );
    END IF;
  ELSE
    SELECT *
    INTO v_branch
    FROM public.branches
    WHERE organization_id = v_org_id
      AND is_active = true
    ORDER BY is_headquarters DESC, created_at ASC
    LIMIT 1;
  END IF;

  IF p_service_id IS NOT NULL THEN
    SELECT *
    INTO v_service
    FROM public.services
    WHERE id = p_service_id
      AND organization_id = v_org_id
    LIMIT 1;
    v_has_service := FOUND;
    IF NOT v_has_service OR v_service.id IS NULL THEN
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

  SELECT *
  INTO v_integration
  FROM public.google_calendar_integrations
  WHERE organization_id = v_org_id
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
            WHERE pgc.organization_id = v_org_id
              AND pgc.professional_id = p.id
            LIMIT 1
          ),
          'activeAppointmentsCount', (
            SELECT count(*)::int
            FROM public.appointments ac
            WHERE ac.organization_id = v_org_id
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
            WHERE par.organization_id = v_org_id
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
            WHERE ptb.organization_id = v_org_id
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
              'googleSyncStatus', a.google_sync_status,
              'reservationExpiresAt', a.reservation_expires_at
            ))
            FROM public.appointments a
            WHERE a.organization_id = v_org_id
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
    WHERE p.organization_id = v_org_id
      AND p.is_active = true
      AND (
        v_branch.id IS NULL
        OR NOT EXISTS (
          SELECT 1 FROM public.professional_branches pb
          WHERE pb.organization_id = v_org_id AND pb.professional_id = p.id
        )
        OR EXISTS (
          SELECT 1 FROM public.professional_branches pb
          WHERE pb.organization_id = v_org_id AND pb.professional_id = p.id AND pb.branch_id = v_branch.id
        )
      )
      AND (
        NOT v_has_service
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
          WHERE ps.organization_id = v_org_id
            AND ps.professional_id = p.id
            AND ps.specialty_id = p_specialty_id
        )
      );

    RETURN jsonb_build_object(
      'success', true,
      'selectionMode', 'auto_candidates',
      'autoSelectEnabled', true,
      'organization', jsonb_build_object(
        'id', v_org_id,
        'name', v_org_name,
        'slug', v_org_slug,
        'timezone', v_timezone
      ),
      'branch', CASE WHEN v_branch.id IS NOT NULL THEN jsonb_build_object(
        'id', v_branch.id,
        'name', v_branch.name,
        'city', v_branch.city,
        'state', v_branch.state
      ) ELSE NULL END,
      'service', CASE WHEN v_has_service THEN jsonb_build_object(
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
    AND organization_id = v_org_id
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
      WHERE pb.organization_id = v_org_id AND pb.professional_id = v_prof.id
    ) INTO v_has_prof_branches;

    IF v_has_prof_branches AND NOT EXISTS (
      SELECT 1 FROM public.professional_branches pb
      WHERE pb.organization_id = v_org_id AND pb.professional_id = v_prof.id AND pb.branch_id = v_branch.id
    ) THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'INCOMPATIBLE_BRANCH_PROFESSIONAL',
        'error', 'O profissional selecionado não atende na filial informada.'
      );
    END IF;
  END IF;

  IF v_has_service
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
      AND p.organization_id = v_org_id
      AND (
        p.specialty_id = p_specialty_id
        OR EXISTS (
          SELECT 1 FROM public.professional_specialties ps
          WHERE ps.organization_id = v_org_id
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

  SELECT *
  INTO v_gcal
  FROM public.professional_google_calendars
  WHERE organization_id = v_org_id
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
  WHERE par.organization_id = v_org_id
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
  WHERE ptb.organization_id = v_org_id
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
    'googleSyncStatus', a.google_sync_status,
    'reservationExpiresAt', a.reservation_expires_at
  )), '[]'::jsonb)
  INTO v_appointments
  FROM public.appointments a
  WHERE a.organization_id = v_org_id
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
      'id', v_org_id,
      'name', v_org_name,
      'slug', v_org_slug,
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
    'service', CASE WHEN v_has_service THEN jsonb_build_object(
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

COMMIT;
