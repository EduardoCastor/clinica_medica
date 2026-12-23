-- ============================================================================
-- NexClin — Integridade do Agendamento Multiprofissional (Incremental / Idempotente)
-- Projeto alvo: ihebxlhbrihgzrjvwdwb
-- Não altera ou apaga registros existentes nem modifica agendas protegidas.
-- Pré-requisito de segurança OAuth: confirmar aplicação de
-- 20261210000000_google_oauth_single_use_states.sql em produção.
-- ============================================================================

-- 1. Garantir coluna opcional de intervalo entre slots nas regras de expediente
ALTER TABLE public.professional_availability_rules
  ADD COLUMN IF NOT EXISTS slot_interval_minutes SMALLINT
  CHECK (slot_interval_minutes IS NULL OR (slot_interval_minutes BETWEEN 5 AND 240));

-- 2. Endurecer medsync_check_professional_availability:
--    - valida acesso multi-tenant para chamadas authenticated (service_role bypassa)
--    - valida profissional existente e ativo na organização
--    - valida vínculo profissional x filial (quando há registros em professional_branches)
--    - respeita timezone da organização
--    - ignora reservas pending_reservation expiradas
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
  v_block RECORD;
  v_conflict RECORD;
  v_has_service_links BOOLEAN := false;
  v_prof RECORD;
  v_has_prof_branches BOOLEAN := false;
BEGIN
  -- Segurança multi-tenant: bloqueia consulta cruzada entre organizações por usuários autenticados
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT public.medsync_can_access_org(p_organization_id) THEN
    RETURN jsonb_build_object(
      'available', false,
      'code', 'ACCESS_DENIED',
      'reason', 'Sem permissão para consultar a disponibilidade desta organização.'
    );
  END IF;

  IF p_start_time IS NULL OR p_end_time IS NULL OR p_end_time <= p_start_time THEN
    RETURN jsonb_build_object(
      'available', false,
      'code', 'INVALID_INTERVAL',
      'reason', 'O horário final deve ser posterior ao horário inicial do atendimento.'
    );
  END IF;

  IF p_professional_id IS NULL THEN
    RETURN jsonb_build_object(
      'available', false,
      'code', 'PROFESSIONAL_REQUIRED',
      'reason', 'Selecione explicitamente o profissional responsável pelo atendimento.'
    );
  END IF;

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
      'reason', format('O profissional "%s" está inativo e não pode receber agendamentos.', v_prof.full_name)
    );
  END IF;

  -- Validar vínculo profissional x filial (somente quando existem vínculos explícitos para o profissional)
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
        'reason', format('O profissional "%s" não está vinculado à filial selecionada.', v_prof.full_name)
      );
    END IF;
  END IF;

  -- Validar compatibilidade procedimento x profissional dentro da organização
  IF p_service_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.service_professionals sp
      JOIN public.services s ON s.id = sp.service_id
      WHERE sp.service_id = p_service_id
        AND s.organization_id = p_organization_id
    ) INTO v_has_service_links;

    IF v_has_service_links AND NOT EXISTS (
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

  -- Regras de expediente e intervalos (se houver regras cadastradas para o profissional)
  SELECT EXISTS (
    SELECT 1
    FROM public.professional_availability_rules par
    WHERE par.organization_id = p_organization_id
      AND par.professional_id = p_professional_id
      AND par.is_active = true
      AND (par.branch_id IS NULL OR p_branch_id IS NULL OR par.branch_id = p_branch_id)
  ) INTO v_has_rules;

  IF v_has_rules THEN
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
        'reason', 'Horário fora do expediente ou em conflito com intervalo configurado do profissional.'
      );
    END IF;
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

-- 3. Trigger de snapshot e guarda: atualiza snapshots corretamente em transferências
CREATE OR REPLACE FUNCTION public.medsync_appointments_snapshot_and_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_srv RECORD;
  v_prof_name TEXT;
  v_check JSONB;
  v_schedule_changed BOOLEAN := false;
BEGIN
  IF NEW.end_time IS NULL OR NEW.start_time IS NULL OR NEW.end_time <= NEW.start_time THEN
    RAISE EXCEPTION 'INVALID_INTERVAL: O horário final do agendamento deve ser maior que o horário inicial.';
  END IF;

  -- Snapshot histórico do procedimento (atualizado somente na criação ou troca real de service_id)
  IF TG_OP = 'INSERT' OR (NEW.service_id IS DISTINCT FROM OLD.service_id) THEN
    IF NEW.service_id IS NOT NULL THEN
      SELECT id, name, duration_minutes, price, is_active
      INTO v_srv
      FROM public.services
      WHERE id = NEW.service_id
        AND organization_id = NEW.organization_id;

      IF FOUND THEN
        IF v_srv.is_active IS NOT TRUE THEN
          RAISE EXCEPTION 'INACTIVE_PROCEDURE: O procedimento "%" está inativo e não pode ser utilizado em novos agendamentos.', v_srv.name;
        END IF;
        IF TG_OP = 'INSERT' THEN
          NEW.service_name_snapshot := COALESCE(NULLIF(trim(NEW.service_name_snapshot), ''), v_srv.name);
          NEW.service_duration_minutes_snapshot := COALESCE(NEW.service_duration_minutes_snapshot, v_srv.duration_minutes);
          NEW.service_price_snapshot := COALESCE(NEW.service_price_snapshot, v_srv.price);
        ELSE
          NEW.service_name_snapshot := v_srv.name;
          NEW.service_duration_minutes_snapshot := v_srv.duration_minutes;
          NEW.service_price_snapshot := v_srv.price;
        END IF;
      END IF;
    END IF;
  END IF;

  -- Snapshot histórico do profissional (atualizado na criação ou transferência real de professional_id)
  IF TG_OP = 'INSERT' OR (NEW.professional_id IS DISTINCT FROM OLD.professional_id) THEN
    SELECT full_name
    INTO v_prof_name
    FROM public.professionals
    WHERE id = NEW.professional_id
      AND organization_id = NEW.organization_id;

    IF v_prof_name IS NOT NULL THEN
      IF TG_OP = 'INSERT' THEN
        NEW.professional_name_snapshot := COALESCE(NULLIF(trim(NEW.professional_name_snapshot), ''), v_prof_name);
      ELSE
        NEW.professional_name_snapshot := v_prof_name;
      END IF;
    END IF;
  END IF;

  IF NEW.service_duration_minutes_snapshot IS NULL THEN
    NEW.service_duration_minutes_snapshot := GREATEST(1, ROUND(EXTRACT(EPOCH FROM (NEW.end_time - NEW.start_time)) / 60.0)::int);
  END IF;

  v_schedule_changed := (
    TG_OP = 'INSERT'
    OR (OLD.status = 'cancelled' AND NEW.status <> 'cancelled')
    OR NEW.start_time IS DISTINCT FROM OLD.start_time
    OR NEW.end_time IS DISTINCT FROM OLD.end_time
    OR NEW.professional_id IS DISTINCT FROM OLD.professional_id
    OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
    OR NEW.service_id IS DISTINCT FROM OLD.service_id
  );

  IF NEW.status <> 'cancelled' AND v_schedule_changed THEN
    -- Serialização por profissional na organização para impedir double booking concorrente
    PERFORM pg_advisory_xact_lock(
      hashtext('medsync_appt:' || NEW.organization_id::text || ':' || NEW.professional_id::text)
    );

    v_check := public.medsync_check_professional_availability(
      NEW.organization_id,
      NEW.branch_id,
      NEW.professional_id,
      CASE
        WHEN TG_OP = 'INSERT' OR (NEW.service_id IS DISTINCT FROM OLD.service_id) OR (NEW.professional_id IS DISTINCT FROM OLD.professional_id)
          THEN NEW.service_id
        ELSE NULL
      END,
      NEW.start_time,
      NEW.end_time,
      CASE WHEN TG_OP = 'UPDATE' THEN NEW.id ELSE NULL END,
      NEW.is_overbook
    );

    IF COALESCE((v_check->>'available')::boolean, false) IS NOT TRUE THEN
      RAISE EXCEPTION '%: %', COALESCE(v_check->>'code', 'SCHEDULE_CONFLICT'), COALESCE(v_check->>'reason', 'Horário indisponível.');
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 4. Atualizar medsync_get_google_availability_context:
--    - não seleciona profissional arbitrário via LIMIT 1 quando há 2+ compatíveis
--    - valida vínculo profissional x filial
--    - filtra availabilityRules pela filial e retorna slotIntervalMinutes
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
  v_service RECORD;
  v_prof RECORD;
  v_integration RECORD;
  v_gcal RECORD;
  v_timezone TEXT := 'America/Sao_Paulo';
  v_window_start TIMESTAMPTZ;
  v_window_end TIMESTAMPTZ;
  v_rules JSONB := '[]'::jsonb;
  v_blocks JSONB := '[]'::jsonb;
  v_appointments JSONB := '[]'::jsonb;
  v_candidate_count INT := 0;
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

  v_timezone := COALESCE(NULLIF(trim(p_timezone), ''), v_org.timezone, 'America/Sao_Paulo');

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
  ELSE
    -- Só seleciona automaticamente quando existe exatamente UM profissional compatível
    SELECT count(*)
    INTO v_candidate_count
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
      );

    IF v_candidate_count = 1 THEN
      SELECT p.id, p.full_name, p.council_number, p.email, p.is_active
      INTO v_prof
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
      LIMIT 1;
    ELSIF v_candidate_count > 1 THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'PROFESSIONAL_REQUIRED',
        'error', 'Há múltiplos profissionais compatíveis. Selecione explicitamente o profissional desejado.'
      );
    END IF;
  END IF;

  IF v_prof.id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'PROFESSIONAL_NOT_FOUND',
      'error', 'Nenhum profissional ativo compatível encontrado nesta clínica e filial.'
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

-- 5. Atualizar medsync_reserve_appointment_slot:
--    - exige profissional explícito quando houver 2+ profissionais ativos compatíveis
--    - valida vínculo profissional x filial e mantém serialização via pg_advisory_xact_lock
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
  v_candidate_count INT := 0;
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

  IF p_professional_id IS NOT NULL THEN
    SELECT id, full_name, is_active INTO v_prof
    FROM public.professionals
    WHERE id = p_professional_id AND organization_id = v_org_id
    LIMIT 1;
  ELSE
    SELECT count(*)
    INTO v_candidate_count
    FROM public.professionals p
    WHERE p.organization_id = v_org_id
      AND p.is_active = true
      AND (
        NOT EXISTS (
          SELECT 1 FROM public.professional_branches pb
          WHERE pb.organization_id = v_org_id AND pb.professional_id = p.id
        )
        OR EXISTS (
          SELECT 1 FROM public.professional_branches pb
          WHERE pb.organization_id = v_org_id AND pb.professional_id = p.id AND pb.branch_id = v_branch_id
        )
      )
      AND (
        v_service_id IS NULL
        OR NOT EXISTS (SELECT 1 FROM public.service_professionals sp WHERE sp.service_id = v_service_id)
        OR EXISTS (
          SELECT 1 FROM public.service_professionals sp
          WHERE sp.service_id = v_service_id AND sp.professional_id = p.id
        )
      );

    IF v_candidate_count = 1 THEN
      SELECT p.id, p.full_name, p.is_active INTO v_prof
      FROM public.professionals p
      WHERE p.organization_id = v_org_id
        AND p.is_active = true
        AND (
          NOT EXISTS (
            SELECT 1 FROM public.professional_branches pb
            WHERE pb.organization_id = v_org_id AND pb.professional_id = p.id
          )
          OR EXISTS (
            SELECT 1 FROM public.professional_branches pb
            WHERE pb.organization_id = v_org_id AND pb.professional_id = p.id AND pb.branch_id = v_branch_id
          )
        )
        AND (
          v_service_id IS NULL
          OR NOT EXISTS (SELECT 1 FROM public.service_professionals sp WHERE sp.service_id = v_service_id)
          OR EXISTS (
            SELECT 1 FROM public.service_professionals sp
            WHERE sp.service_id = v_service_id AND sp.professional_id = p.id
          )
        )
      LIMIT 1;
    ELSIF v_candidate_count > 1 THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'PROFESSIONAL_REQUIRED',
        'error', 'Há múltiplos profissionais compatíveis nesta filial. Informe explicitamente professional_id.'
      );
    END IF;
  END IF;

  IF v_prof.id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'PROFESSIONAL_NOT_FOUND', 'error', 'Profissional não encontrado nesta clínica.');
  END IF;

  IF v_prof.is_active IS NOT TRUE THEN
    RETURN jsonb_build_object('success', false, 'code', 'INACTIVE_PROFESSIONAL', 'error', 'Este profissional está inativo para novos agendamentos.');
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
