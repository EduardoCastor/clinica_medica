-- ============================================================================
-- MIGRAÇÃO: EVOLUÇÃO DE PROCEDIMENTOS E SERVIÇOS, REGRAS DE AGENDA/CONFLITO,
-- SNAPSHOT HISTÓRICO E UNIFICAÇÃO DE PERMISSÕES (ANAMNESE / ANTROPOMETRIA)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. EVOLUÇÃO DA TABELA PUBLIC.SERVICES & VÍNCULO MULTI-PROFISSIONAL (N:N)
-- ----------------------------------------------------------------------------

ALTER TABLE public.services
  ALTER COLUMN price TYPE NUMERIC(12,2);

ALTER TABLE public.services
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS default_professional_id UUID REFERENCES public.professionals(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_services_duration_positive' AND conrelid = 'public.services'::regclass
  ) THEN
    ALTER TABLE public.services
      ADD CONSTRAINT chk_services_duration_positive
      CHECK (duration_minutes > 0 AND duration_minutes <= 720);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_services_price_nonnegative' AND conrelid = 'public.services'::regclass
  ) THEN
    ALTER TABLE public.services
      ADD CONSTRAINT chk_services_price_nonnegative
      CHECK (price >= 0);
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS trg_services_updated_at ON public.services;
CREATE TRIGGER trg_services_updated_at
  BEFORE UPDATE ON public.services
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_set_updated_at();

CREATE INDEX IF NOT EXISTS idx_services_org_active_name
  ON public.services (organization_id, is_active, name);

-- Tabela associativa N:N entre Procedimentos e Profissionais habilitados
CREATE TABLE IF NOT EXISTS public.service_professionals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  service_id UUID NOT NULL REFERENCES public.services(id) ON DELETE CASCADE,
  professional_id UUID NOT NULL REFERENCES public.professionals(id) ON DELETE CASCADE,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (service_id, professional_id)
);

CREATE INDEX IF NOT EXISTS idx_service_professionals_org_service
  ON public.service_professionals (organization_id, service_id);

CREATE INDEX IF NOT EXISTS idx_service_professionals_org_prof
  ON public.service_professionals (organization_id, professional_id);

-- Backfill seguro: procedimentos já existentes sem vínculo explícito passam a aceitar
-- os profissionais ativos da mesma organização sem duplicar procedimentos.
INSERT INTO public.service_professionals (organization_id, service_id, professional_id, is_primary)
SELECT
  s.organization_id,
  s.id,
  p.id,
  (s.default_professional_id = p.id)
FROM public.services s
JOIN public.professionals p
  ON p.organization_id = s.organization_id
 AND p.is_active = true
WHERE NOT EXISTS (
  SELECT 1 FROM public.service_professionals sp WHERE sp.service_id = s.id
)
ON CONFLICT (service_id, professional_id) DO NOTHING;

-- Bloqueio de exclusão física para procedimentos já referenciados em agendamentos,
-- chamadas de atendimento ou lançamentos financeiros (forçando Inativação).
CREATE OR REPLACE FUNCTION public.medsync_prevent_used_service_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.appointments a WHERE a.service_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.attendance_calls ac WHERE ac.service_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.financial_transactions ft WHERE ft.service_id = OLD.id) THEN
    RAISE EXCEPTION 'PROCEDURE_IN_USE: Não é permitido excluir fisicamente um procedimento já utilizado em agendamentos, atendimentos ou registros financeiros. Utilize a opção Inativar.';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_services_prevent_used_delete ON public.services;
CREATE TRIGGER trg_services_prevent_used_delete
  BEFORE DELETE ON public.services
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_prevent_used_service_delete();

-- ----------------------------------------------------------------------------
-- 2. RBAC DO MENU 'services' (PROCEDIMENTOS E SERVIÇOS) + RLS
-- ----------------------------------------------------------------------------

INSERT INTO public.role_permissions (
  organization_id, role_code, menu_key, can_view, can_consult, can_create, can_edit, can_delete, can_admin
)
VALUES
  (NULL, 'super_admin',     'services', true,  true,  true,  true,  true,  true),
  (NULL, 'clinic_admin',    'services', true,  true,  true,  true,  true,  true),
  (NULL, 'branch_admin',    'services', true,  true,  true,  true,  false, false),
  (NULL, 'doctor',          'services', true,  true,  false, false, false, false),
  (NULL, 'physiotherapist', 'services', true,  true,  false, false, false, false),
  (NULL, 'receptionist',    'services', true,  true,  false, false, false, false),
  (NULL, 'financial',       'services', true,  true,  false, false, false, false),
  (NULL, 'patient',         'services', false, false, false, false, false, false)
ON CONFLICT (
  COALESCE(organization_id, '00000000-0000-0000-0000-000000000000'::uuid),
  role_code,
  menu_key
) DO NOTHING;

-- Atualizar função medsync_has_menu_permission incluindo 'services' para super_admin
CREATE OR REPLACE FUNCTION public.medsync_has_menu_permission(p_menu_key TEXT, p_action TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile RECORD;
  v_override RECORD;
  v_role_perm RECORD;
  v_granted BOOLEAN := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;

  SELECT id, organization_id, role_code, is_active
  INTO v_profile
  FROM public.user_profiles
  WHERE user_id = auth.uid()
  LIMIT 1;

  IF NOT FOUND OR v_profile.is_active IS NOT TRUE THEN
    RETURN false;
  END IF;

  IF v_profile.role_code = 'super_admin' THEN
    IF p_menu_key IN (
      'dashboard', 'users', 'settings', 'services', 'appointments', 'call_panel',
      'patients', 'communication', 'website_builder', 'financial'
    ) THEN
      RETURN true;
    END IF;
    IF p_menu_key = 'medical_records' AND p_action IN ('view', 'consult', 'admin') THEN
      RETURN true;
    END IF;
  END IF;

  SELECT *
  INTO v_override
  FROM public.user_menu_permissions ump
  WHERE ump.user_profile_id = v_profile.id
    AND ump.menu_key = p_menu_key
    AND ump.is_custom_override = true
  LIMIT 1;

  IF FOUND THEN
    v_granted := CASE p_action
      WHEN 'view' THEN v_override.can_view
      WHEN 'consult' THEN v_override.can_consult
      WHEN 'create' THEN v_override.can_create
      WHEN 'edit' THEN v_override.can_edit
      WHEN 'delete' THEN v_override.can_delete
      WHEN 'admin' THEN v_override.can_admin
      ELSE false
    END;
    RETURN COALESCE(v_granted, false);
  END IF;

  SELECT *
  INTO v_role_perm
  FROM public.role_permissions rp
  WHERE rp.role_code = v_profile.role_code
    AND rp.menu_key = p_menu_key
    AND (rp.organization_id = v_profile.organization_id OR rp.organization_id IS NULL)
  ORDER BY (rp.organization_id IS NOT NULL) DESC
  LIMIT 1;

  IF FOUND THEN
    v_granted := CASE p_action
      WHEN 'view' THEN v_role_perm.can_view
      WHEN 'consult' THEN v_role_perm.can_consult
      WHEN 'create' THEN v_role_perm.can_create
      WHEN 'edit' THEN v_role_perm.can_edit
      WHEN 'delete' THEN v_role_perm.can_delete
      WHEN 'admin' THEN v_role_perm.can_admin
      ELSE false
    END;
    RETURN COALESCE(v_granted, false);
  END IF;

  RETURN false;
END;
$$;

-- RLS atualizada para public.services
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Services select org" ON public.services;
DROP POLICY IF EXISTS "Services manage settings" ON public.services;
DROP POLICY IF EXISTS "Services manage" ON public.services;

CREATE POLICY "Services select org" ON public.services
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
  );

CREATE POLICY "Services manage" ON public.services
  FOR ALL
  USING (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_has_menu_permission('services', 'create')
      OR public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('services', 'delete')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  )
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_has_menu_permission('services', 'create')
      OR public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  );

-- RLS para public.service_professionals
ALTER TABLE public.service_professionals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Service professionals select org" ON public.service_professionals;
DROP POLICY IF EXISTS "Service professionals manage" ON public.service_professionals;

CREATE POLICY "Service professionals select org" ON public.service_professionals
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
  );

CREATE POLICY "Service professionals manage" ON public.service_professionals
  FOR ALL
  USING (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_has_menu_permission('services', 'create')
      OR public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('services', 'delete')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  )
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_has_menu_permission('services', 'create')
      OR public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  );

-- ----------------------------------------------------------------------------
-- 3. REGRAS DE EXPEDIENTE, INTERVALOS, BLOQUEIOS, AUSÊNCIAS E FÉRIAS
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.professional_availability_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE CASCADE,
  professional_id UUID NOT NULL REFERENCES public.professionals(id) ON DELETE CASCADE,
  day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  break_start_time TIME,
  break_end_time TIME,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_prof_avail_window CHECK (end_time > start_time),
  CONSTRAINT chk_prof_avail_break CHECK (
    (break_start_time IS NULL AND break_end_time IS NULL)
    OR (
      break_start_time IS NOT NULL
      AND break_end_time IS NOT NULL
      AND break_end_time > break_start_time
      AND break_start_time >= start_time
      AND break_end_time <= end_time
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_prof_avail_org_prof_day
  ON public.professional_availability_rules (organization_id, professional_id, day_of_week, is_active);

DROP TRIGGER IF EXISTS trg_prof_avail_updated_at ON public.professional_availability_rules;
CREATE TRIGGER trg_prof_avail_updated_at
  BEFORE UPDATE ON public.professional_availability_rules
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_set_updated_at();

ALTER TABLE public.professional_availability_rules ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Prof availability select org" ON public.professional_availability_rules;
DROP POLICY IF EXISTS "Prof availability manage" ON public.professional_availability_rules;

CREATE POLICY "Prof availability select org" ON public.professional_availability_rules
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
  );

CREATE POLICY "Prof availability manage" ON public.professional_availability_rules
  FOR ALL
  USING (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('appointments', 'admin')
      OR public.medsync_has_menu_permission('users', 'edit')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin', 'branch_admin')
    )
  )
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('appointments', 'admin')
      OR public.medsync_has_menu_permission('users', 'edit')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin', 'branch_admin')
    )
  );

CREATE TABLE IF NOT EXISTS public.professional_time_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE CASCADE,
  professional_id UUID NOT NULL REFERENCES public.professionals(id) ON DELETE CASCADE,
  block_type VARCHAR(30) NOT NULL DEFAULT 'block'
    CHECK (block_type IN ('block', 'absence', 'vacation', 'maintenance')),
  title VARCHAR(160) NOT NULL,
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_prof_time_block_window CHECK (end_time > start_time)
);

CREATE INDEX IF NOT EXISTS idx_prof_time_blocks_org_prof_window
  ON public.professional_time_blocks (organization_id, professional_id, is_active, start_time, end_time);

DROP TRIGGER IF EXISTS trg_prof_time_blocks_updated_at ON public.professional_time_blocks;
CREATE TRIGGER trg_prof_time_blocks_updated_at
  BEFORE UPDATE ON public.professional_time_blocks
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_set_updated_at();

ALTER TABLE public.professional_time_blocks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Prof time blocks select org" ON public.professional_time_blocks;
DROP POLICY IF EXISTS "Prof time blocks manage" ON public.professional_time_blocks;

CREATE POLICY "Prof time blocks select org" ON public.professional_time_blocks
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
  );

CREATE POLICY "Prof time blocks manage" ON public.professional_time_blocks
  FOR ALL
  USING (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('appointments', 'edit')
      OR public.medsync_has_menu_permission('appointments', 'admin')
      OR public.medsync_has_menu_permission('users', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin', 'branch_admin')
    )
  )
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('appointments', 'edit')
      OR public.medsync_has_menu_permission('appointments', 'admin')
      OR public.medsync_has_menu_permission('users', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin', 'branch_admin')
    )
  );

-- ----------------------------------------------------------------------------
-- 4. SNAPSHOT HISTÓRICO EM APPOINTMENTS + VALIDAÇÃO TRANSACIONAL DE CONFLITOS
-- ----------------------------------------------------------------------------

ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS is_overbook BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS service_name_snapshot VARCHAR(160),
  ADD COLUMN IF NOT EXISTS service_duration_minutes_snapshot INT,
  ADD COLUMN IF NOT EXISTS service_price_snapshot NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS professional_name_snapshot VARCHAR(160);

-- Backfill seguro de snapshots em agendamentos existentes sem sobrescrever nada já gravado
UPDATE public.appointments a
SET
  service_name_snapshot = COALESCE(a.service_name_snapshot, s.name),
  service_duration_minutes_snapshot = COALESCE(
    a.service_duration_minutes_snapshot,
    s.duration_minutes,
    GREATEST(1, ROUND(EXTRACT(EPOCH FROM (a.end_time - a.start_time)) / 60.0)::int)
  ),
  service_price_snapshot = COALESCE(a.service_price_snapshot, s.price),
  professional_name_snapshot = COALESCE(a.professional_name_snapshot, pr.full_name)
FROM public.professionals pr
LEFT JOIN public.services s ON s.id = a.service_id
WHERE pr.id = a.professional_id
  AND (
    a.service_name_snapshot IS NULL
    OR a.service_duration_minutes_snapshot IS NULL
    OR a.professional_name_snapshot IS NULL
  );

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
    v_local_start := p_start_time AT TIME ZONE 'America/Sao_Paulo';
    v_local_end := p_end_time AT TIME ZONE 'America/Sao_Paulo';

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

  -- Verificação de sobreposição com outros atendimentos ativos (cancelados não bloqueiam)
  IF COALESCE(p_is_overbook, false) IS NOT TRUE THEN
    SELECT a.id, a.start_time, a.end_time
    INTO v_conflict
    FROM public.appointments a
    WHERE a.organization_id = p_organization_id
      AND a.professional_id = p_professional_id
      AND a.status <> 'cancelled'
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

GRANT EXECUTE ON FUNCTION public.medsync_check_professional_availability(UUID, UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, UUID, BOOLEAN) TO authenticated;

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

  -- Snapshot histórico imutável do procedimento e profissional no momento do vínculo
  IF TG_OP = 'INSERT' OR (NEW.service_id IS DISTINCT FROM OLD.service_id) THEN
    IF NEW.service_id IS NOT NULL THEN
      SELECT id, name, duration_minutes, price, is_active
      INTO v_srv
      FROM public.services
      WHERE id = NEW.service_id;

      IF FOUND THEN
        IF v_srv.is_active IS NOT TRUE THEN
          RAISE EXCEPTION 'INACTIVE_PROCEDURE: O procedimento "%" está inativo e não pode ser utilizado em novos agendamentos.', v_srv.name;
        END IF;
        NEW.service_name_snapshot := COALESCE(NULLIF(trim(NEW.service_name_snapshot), ''), v_srv.name);
        NEW.service_duration_minutes_snapshot := COALESCE(NEW.service_duration_minutes_snapshot, v_srv.duration_minutes);
        NEW.service_price_snapshot := COALESCE(NEW.service_price_snapshot, v_srv.price);
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'INSERT' OR (NEW.professional_id IS DISTINCT FROM OLD.professional_id) THEN
    SELECT full_name INTO v_prof_name FROM public.professionals WHERE id = NEW.professional_id;
    IF v_prof_name IS NOT NULL THEN
      NEW.professional_name_snapshot := COALESCE(NULLIF(trim(NEW.professional_name_snapshot), ''), v_prof_name);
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
    -- Serialização por profissional na organização para impedir corrida (double booking)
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

DROP TRIGGER IF EXISTS trg_appointments_snapshot_and_guard ON public.appointments;
CREATE TRIGGER trg_appointments_snapshot_and_guard
  BEFORE INSERT OR UPDATE ON public.appointments
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_appointments_snapshot_and_guard();

-- Garantir que chamadas no painel preservem snapshot do procedimento do agendamento sem alterar layout/fluxo
CREATE OR REPLACE FUNCTION public.medsync_sync_call_panel_procedure_snapshot()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_apt_proc_snapshot TEXT;
BEGIN
  IF NEW.appointment_id IS NOT NULL THEN
    SELECT a.service_name_snapshot
    INTO v_apt_proc_snapshot
    FROM public.appointments a
    WHERE a.id = NEW.appointment_id;

    IF NULLIF(trim(COALESCE(v_apt_proc_snapshot, '')), '') IS NOT NULL THEN
      NEW.procedure_name_snapshot := v_apt_proc_snapshot;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_attendance_calls_procedure_snapshot ON public.attendance_calls;
CREATE TRIGGER trg_attendance_calls_procedure_snapshot
  BEFORE INSERT ON public.attendance_calls
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_sync_call_panel_procedure_snapshot();

-- ----------------------------------------------------------------------------
-- 5. ETAPA 3: UNIFICAÇÃO DE PERMISSÕES (PACIENTES <-> ANAMNESE & ANTROPOMETRIA)
--    Usuários com permissão em 'patients' (além de 'medical_records') passam a
--    consultar, criar e editar Anamnese, Antropometria e Bioimpedância tanto na
--    Ficha do Paciente quanto no PEP, preservando imutabilidade de registros
--    assinados, evoluções SOAP e isolamento multi-tenant/filial.
-- ----------------------------------------------------------------------------

DROP POLICY IF EXISTS "Patient anamnesis select" ON public.patient_anamnesis_records;
DROP POLICY IF EXISTS "Patient anamnesis insert" ON public.patient_anamnesis_records;
DROP POLICY IF EXISTS "Patient anamnesis update draft only" ON public.patient_anamnesis_records;

CREATE POLICY "Patient anamnesis select" ON public.patient_anamnesis_records
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_current_role() <> 'patient'
    AND (
      public.medsync_has_menu_permission('medical_records', 'consult')
      OR public.medsync_has_menu_permission('patients', 'consult')
      OR public.medsync_has_menu_permission('patients', 'view')
    )
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
  );

CREATE POLICY "Patient anamnesis insert" ON public.patient_anamnesis_records
  FOR INSERT
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_current_role() <> 'patient'
    AND (
      public.medsync_has_menu_permission('medical_records', 'create')
      OR public.medsync_has_menu_permission('patients', 'create')
      OR public.medsync_has_menu_permission('patients', 'edit')
    )
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
  );

CREATE POLICY "Patient anamnesis update draft only" ON public.patient_anamnesis_records
  FOR UPDATE
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_current_role() <> 'patient'
    AND (
      public.medsync_has_menu_permission('medical_records', 'edit')
      OR public.medsync_has_menu_permission('patients', 'edit')
    )
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
    AND is_signed = false
    AND status = 'draft'
  )
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_current_role() <> 'patient'
    AND (
      public.medsync_has_menu_permission('medical_records', 'edit')
      OR public.medsync_has_menu_permission('patients', 'edit')
    )
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
  );

DROP POLICY IF EXISTS "Patient anthropometry select" ON public.patient_anthropometric_measurements;
DROP POLICY IF EXISTS "Patient anthropometry insert" ON public.patient_anthropometric_measurements;
DROP POLICY IF EXISTS "Patient anthropometry update" ON public.patient_anthropometric_measurements;

CREATE POLICY "Patient anthropometry select" ON public.patient_anthropometric_measurements
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_current_role() <> 'patient'
    AND (
      public.medsync_has_menu_permission('medical_records', 'consult')
      OR public.medsync_has_menu_permission('patients', 'consult')
      OR public.medsync_has_menu_permission('patients', 'view')
    )
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
  );

CREATE POLICY "Patient anthropometry insert" ON public.patient_anthropometric_measurements
  FOR INSERT
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_current_role() <> 'patient'
    AND (
      public.medsync_has_menu_permission('medical_records', 'create')
      OR public.medsync_has_menu_permission('patients', 'create')
      OR public.medsync_has_menu_permission('patients', 'edit')
    )
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
  );

CREATE POLICY "Patient anthropometry update" ON public.patient_anthropometric_measurements
  FOR UPDATE
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_current_role() <> 'patient'
    AND (
      public.medsync_has_menu_permission('medical_records', 'edit')
      OR public.medsync_has_menu_permission('patients', 'edit')
    )
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
    AND source_type <> 'soap_evolution'
  )
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_current_role() <> 'patient'
    AND (
      public.medsync_has_menu_permission('medical_records', 'edit')
      OR public.medsync_has_menu_permission('patients', 'edit')
    )
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
    AND source_type <> 'soap_evolution'
  );
