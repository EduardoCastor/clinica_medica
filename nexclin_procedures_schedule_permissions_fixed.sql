-- ============================================================================
-- NEXCLIN — MIGRAÇÃO CONSOLIDADA E CORRIGIDA
-- Módulos:
--   1) Procedimentos e Serviços (public.services + public.service_professionals)
--   2) RBAC do menu 'services' + atualização multi-tenant de medsync_has_menu_permission
--   3) Expediente e intervalos (public.professional_availability_rules)
--   4) Bloqueios, ausências e férias (public.professional_time_blocks)
--   5) Snapshots históricos em public.appointments + controle transacional de conflitos,
--      autorização/auditoria de encaixes e sincronização com Painel de Chamada
--   6) Unificação de permissões Pacientes <-> Anamnese & Antropometria (PEP/Ficha)
-- ============================================================================
-- Características garantidas:
--   * Transacional e idempotente (execução segura em banco novo ou parcial)
--   * Preserva integralmente dados existentes, histórico clínico e financeiro
--   * Sem criação de tabelas/colunas duplicadas
--   * Compatível com multi-tenancy (user_active_organizations) e License Write Guard
-- ============================================================================

BEGIN;

-- ============================================================================
-- SEÇÃO 1: EVOLUÇÃO DE PUBLIC.SERVICES E VÍNCULO N:N (SERVICE_PROFESSIONALS)
-- ============================================================================

ALTER TABLE public.services
  ALTER COLUMN price TYPE NUMERIC(12,2);

ALTER TABLE public.services
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS default_professional_id UUID REFERENCES public.professionals(id) ON DELETE SET NULL;

-- Higienização não-destrutiva de eventuais registros legados fora de faixa
-- antes de aplicar NOT NULL e CHECK constraints.
UPDATE public.services
SET duration_minutes = 30
WHERE duration_minutes IS NULL OR duration_minutes <= 0;

UPDATE public.services
SET duration_minutes = 720
WHERE duration_minutes > 720;

UPDATE public.services
SET price = 0.00
WHERE price IS NULL OR price < 0;

ALTER TABLE public.services
  ALTER COLUMN duration_minutes SET DEFAULT 30,
  ALTER COLUMN duration_minutes SET NOT NULL,
  ALTER COLUMN price SET DEFAULT 0.00,
  ALTER COLUMN price SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_services_duration_positive'
      AND conrelid = 'public.services'::regclass
  ) THEN
    ALTER TABLE public.services
      ADD CONSTRAINT chk_services_duration_positive
      CHECK (duration_minutes > 0 AND duration_minutes <= 720);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_services_price_nonnegative'
      AND conrelid = 'public.services'::regclass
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

-- Garante que default_professional_id pertença à mesma organização do serviço
CREATE OR REPLACE FUNCTION public.medsync_validate_service_default_professional()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prof_org_id UUID;
BEGIN
  IF NEW.default_professional_id IS NOT NULL THEN
    SELECT p.organization_id
    INTO v_prof_org_id
    FROM public.professionals p
    WHERE p.id = NEW.default_professional_id
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'INCOMPATIBLE_PROFESSIONAL: O profissional padrão informado não foi encontrado.';
    END IF;

    IF v_prof_org_id <> NEW.organization_id THEN
      RAISE EXCEPTION 'TENANT_FORBIDDEN: O profissional padrão deve pertencer à mesma organização do procedimento.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_services_validate_default_professional ON public.services;
CREATE TRIGGER trg_services_validate_default_professional
  BEFORE INSERT OR UPDATE OF organization_id, default_professional_id ON public.services
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_validate_service_default_professional();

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

-- Reforça default e NOT NULL caso a tabela já exista de tentativa parcial anterior
UPDATE public.service_professionals
SET is_primary = false
WHERE is_primary IS NULL;

ALTER TABLE public.service_professionals
  ALTER COLUMN is_primary SET DEFAULT false,
  ALTER COLUMN is_primary SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_service_professionals_org_service
  ON public.service_professionals (organization_id, service_id);

CREATE INDEX IF NOT EXISTS idx_service_professionals_org_prof
  ON public.service_professionals (organization_id, professional_id);

-- Garante integridade multi-tenant e normalização de is_primary em service_professionals
CREATE OR REPLACE FUNCTION public.medsync_validate_service_professional_link()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_srv_org_id UUID;
  v_srv_default_prof_id UUID;
  v_prof_org_id UUID;
BEGIN
  NEW.is_primary := COALESCE(NEW.is_primary, false);

  SELECT s.organization_id, s.default_professional_id
  INTO v_srv_org_id, v_srv_default_prof_id
  FROM public.services s
  WHERE s.id = NEW.service_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVALID_PROCEDURE: Procedimento não encontrado para vínculo profissional.';
  END IF;

  SELECT p.organization_id
  INTO v_prof_org_id
  FROM public.professionals p
  WHERE p.id = NEW.professional_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INCOMPATIBLE_PROFESSIONAL: Profissional não encontrado para vínculo com o procedimento.';
  END IF;

  IF v_srv_org_id <> v_prof_org_id THEN
    RAISE EXCEPTION 'TENANT_FORBIDDEN: Procedimento e profissional devem pertencer à mesma organização.';
  END IF;

  IF NEW.organization_id IS NULL THEN
    NEW.organization_id := v_srv_org_id;
  ELSIF NEW.organization_id <> v_srv_org_id THEN
    RAISE EXCEPTION 'TENANT_FORBIDDEN: organization_id do vínculo diverge da organização do procedimento.';
  END IF;

  IF TG_OP = 'INSERT' AND v_srv_default_prof_id IS NOT NULL AND v_srv_default_prof_id = NEW.professional_id THEN
    NEW.is_primary := true;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_service_professionals_org_guard ON public.service_professionals;
CREATE TRIGGER trg_service_professionals_org_guard
  BEFORE INSERT OR UPDATE ON public.service_professionals
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_validate_service_professional_link();

-- Backfill seguro (CORREÇÃO DO ERRO 23502):
-- COALESCE garante boolean válido quando default_professional_id é NULL.
INSERT INTO public.service_professionals (organization_id, service_id, professional_id, is_primary)
SELECT
  s.organization_id,
  s.id,
  p.id,
  COALESCE(s.default_professional_id = p.id, false)
FROM public.services s
JOIN public.professionals p
  ON p.organization_id = s.organization_id
 AND p.is_active = true
WHERE NOT EXISTS (
  SELECT 1
  FROM public.service_professionals sp
  WHERE sp.service_id = s.id
)
ON CONFLICT (service_id, professional_id) DO NOTHING;

-- Caso default_professional_id já esteja preenchido em algum serviço,
-- assegura o vínculo primário correspondente sem duplicar ou apagar outros vínculos.
INSERT INTO public.service_professionals (organization_id, service_id, professional_id, is_primary)
SELECT
  s.organization_id,
  s.id,
  p.id,
  true
FROM public.services s
JOIN public.professionals p
  ON p.id = s.default_professional_id
 AND p.organization_id = s.organization_id
WHERE s.default_professional_id IS NOT NULL
ON CONFLICT (service_id, professional_id) DO UPDATE
  SET is_primary = true
WHERE public.service_professionals.is_primary IS DISTINCT FROM true;

-- Bloqueio de exclusão física para procedimentos já referenciados em agendamentos,
-- chamadas de atendimento ou lançamentos financeiros (forçando Inativação).
CREATE OR REPLACE FUNCTION public.medsync_prevent_used_service_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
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

-- ============================================================================
-- SEÇÃO 2: RBAC DO MENU 'services', FUNÇÃO DE PERMISSÃO MULTI-TENANT E RLS
-- ============================================================================

INSERT INTO public.role_permissions (
  organization_id, role_code, menu_key, can_view, can_consult, can_create, can_edit, can_delete, can_admin
)
VALUES
  (NULL, 'super_admin',     'services', true,  true,  true,  true,  true,  true),
  (NULL, 'clinic_admin',    'services', true,  true,  true,  true,  true,  true),
  (NULL, 'branch_admin',    'services', true,  true,  true,  true,  true,  false),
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

-- Atualiza medsync_has_menu_permission preservando o resolvedor multi-tenant
-- public.medsync_resolve_active_clinic_profile_id() (migration 20261130000000)
-- e incluindo 'services' e 'call_panel' para super_admin.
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
  WHERE id = public.medsync_resolve_active_clinic_profile_id()
    AND is_active = true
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

REVOKE ALL ON FUNCTION public.medsync_has_menu_permission(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_has_menu_permission(TEXT, TEXT) TO authenticated, service_role;

-- RLS granular para public.services
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Services select org" ON public.services;
DROP POLICY IF EXISTS "Services manage settings" ON public.services;
DROP POLICY IF EXISTS "Services manage" ON public.services;
DROP POLICY IF EXISTS "Services insert" ON public.services;
DROP POLICY IF EXISTS "Services update" ON public.services;
DROP POLICY IF EXISTS "Services delete" ON public.services;
DROP POLICY IF EXISTS "License write guard insert" ON public.services;
DROP POLICY IF EXISTS "License write guard update" ON public.services;
DROP POLICY IF EXISTS "License write guard delete" ON public.services;

CREATE POLICY "Services select org" ON public.services
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
  );

CREATE POLICY "Services insert" ON public.services
  FOR INSERT
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (
      public.medsync_has_menu_permission('services', 'create')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  );

CREATE POLICY "Services update" ON public.services
  FOR UPDATE
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (
      public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  )
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (
      public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  );

CREATE POLICY "Services delete" ON public.services
  FOR DELETE
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (
      public.medsync_has_menu_permission('services', 'delete')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_has_menu_permission('settings', 'admin')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  );

CREATE POLICY "License write guard insert" ON public.services
  AS RESTRICTIVE
  FOR INSERT
  WITH CHECK (public.medsync_org_has_active_write_access(organization_id));

CREATE POLICY "License write guard update" ON public.services
  AS RESTRICTIVE
  FOR UPDATE
  USING (public.medsync_org_has_active_write_access(organization_id))
  WITH CHECK (public.medsync_org_has_active_write_access(organization_id));

CREATE POLICY "License write guard delete" ON public.services
  AS RESTRICTIVE
  FOR DELETE
  USING (public.medsync_org_has_active_write_access(organization_id));

-- RLS granular para public.service_professionals
ALTER TABLE public.service_professionals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service professionals select org" ON public.service_professionals;
DROP POLICY IF EXISTS "Service professionals manage" ON public.service_professionals;
DROP POLICY IF EXISTS "Service professionals insert" ON public.service_professionals;
DROP POLICY IF EXISTS "Service professionals update" ON public.service_professionals;
DROP POLICY IF EXISTS "Service professionals delete" ON public.service_professionals;
DROP POLICY IF EXISTS "License write guard insert" ON public.service_professionals;
DROP POLICY IF EXISTS "License write guard update" ON public.service_professionals;
DROP POLICY IF EXISTS "License write guard delete" ON public.service_professionals;

CREATE POLICY "Service professionals select org" ON public.service_professionals
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
  );

CREATE POLICY "Service professionals insert" ON public.service_professionals
  FOR INSERT
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (
      public.medsync_has_menu_permission('services', 'create')
      OR public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  );

CREATE POLICY "Service professionals update" ON public.service_professionals
  FOR UPDATE
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (
      public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  )
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (
      public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  );

-- Permite DELETE em vínculos para quem cria/edita/administra procedimentos,
-- pois a edição do catálogo sincroniza vínculos em service_professionals.
CREATE POLICY "Service professionals delete" ON public.service_professionals
  FOR DELETE
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (
      public.medsync_has_menu_permission('services', 'create')
      OR public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('services', 'delete')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  );

CREATE POLICY "License write guard insert" ON public.service_professionals
  AS RESTRICTIVE
  FOR INSERT
  WITH CHECK (public.medsync_org_has_active_write_access(organization_id));

CREATE POLICY "License write guard update" ON public.service_professionals
  AS RESTRICTIVE
  FOR UPDATE
  USING (public.medsync_org_has_active_write_access(organization_id))
  WITH CHECK (public.medsync_org_has_active_write_access(organization_id));

CREATE POLICY "License write guard delete" ON public.service_professionals
  AS RESTRICTIVE
  FOR DELETE
  USING (public.medsync_org_has_active_write_access(organization_id));

-- ============================================================================
-- SEÇÃO 3: EXPEDIENTE, INTERVALOS, BLOQUEIOS, AUSÊNCIAS E FÉRIAS
-- ============================================================================

-- Função compartilhada para validar consistência de organization_id / branch_id / professional_id
CREATE OR REPLACE FUNCTION public.medsync_validate_prof_schedule_tenant()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prof_org_id UUID;
  v_branch_org_id UUID;
BEGIN
  SELECT p.organization_id
  INTO v_prof_org_id
  FROM public.professionals p
  WHERE p.id = NEW.professional_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INCOMPATIBLE_PROFESSIONAL: Profissional não encontrado para regra de agenda.';
  END IF;

  IF v_prof_org_id <> NEW.organization_id THEN
    RAISE EXCEPTION 'TENANT_FORBIDDEN: O profissional informado pertence a outra organização.';
  END IF;

  IF NEW.branch_id IS NOT NULL THEN
    SELECT b.organization_id
    INTO v_branch_org_id
    FROM public.branches b
    WHERE b.id = NEW.branch_id
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'INVALID_BRANCH: Filial informada não encontrada.';
    END IF;

    IF v_branch_org_id <> NEW.organization_id THEN
      RAISE EXCEPTION 'TENANT_FORBIDDEN: A filial informada pertence a outra organização.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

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

DROP TRIGGER IF EXISTS trg_prof_avail_org_guard ON public.professional_availability_rules;
CREATE TRIGGER trg_prof_avail_org_guard
  BEFORE INSERT OR UPDATE ON public.professional_availability_rules
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_validate_prof_schedule_tenant();

ALTER TABLE public.professional_availability_rules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Prof availability select org" ON public.professional_availability_rules;
DROP POLICY IF EXISTS "Prof availability manage" ON public.professional_availability_rules;
DROP POLICY IF EXISTS "Prof availability insert" ON public.professional_availability_rules;
DROP POLICY IF EXISTS "Prof availability update" ON public.professional_availability_rules;
DROP POLICY IF EXISTS "Prof availability delete" ON public.professional_availability_rules;
DROP POLICY IF EXISTS "License write guard insert" ON public.professional_availability_rules;
DROP POLICY IF EXISTS "License write guard update" ON public.professional_availability_rules;
DROP POLICY IF EXISTS "License write guard delete" ON public.professional_availability_rules;

CREATE POLICY "Prof availability select org" ON public.professional_availability_rules
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
    AND (branch_id IS NULL OR public.medsync_user_has_branch_access(organization_id, branch_id))
  );

CREATE POLICY "Prof availability insert" ON public.professional_availability_rules
  FOR INSERT
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (branch_id IS NULL OR public.medsync_user_has_branch_access(organization_id, branch_id))
    AND (
      public.medsync_has_menu_permission('services', 'create')
      OR public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_has_menu_permission('appointments', 'admin')
      OR public.medsync_has_menu_permission('users', 'edit')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin', 'branch_admin')
    )
  );

CREATE POLICY "Prof availability update" ON public.professional_availability_rules
  FOR UPDATE
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (branch_id IS NULL OR public.medsync_user_has_branch_access(organization_id, branch_id))
    AND (
      public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_has_menu_permission('appointments', 'admin')
      OR public.medsync_has_menu_permission('users', 'edit')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin', 'branch_admin')
    )
  )
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (branch_id IS NULL OR public.medsync_user_has_branch_access(organization_id, branch_id))
    AND (
      public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_has_menu_permission('appointments', 'admin')
      OR public.medsync_has_menu_permission('users', 'edit')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin', 'branch_admin')
    )
  );

CREATE POLICY "Prof availability delete" ON public.professional_availability_rules
  FOR DELETE
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (branch_id IS NULL OR public.medsync_user_has_branch_access(organization_id, branch_id))
    AND (
      public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('services', 'delete')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_has_menu_permission('appointments', 'admin')
      OR public.medsync_has_menu_permission('users', 'edit')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin', 'branch_admin')
    )
  );

CREATE POLICY "License write guard insert" ON public.professional_availability_rules
  AS RESTRICTIVE
  FOR INSERT
  WITH CHECK (public.medsync_org_has_active_write_access(organization_id));

CREATE POLICY "License write guard update" ON public.professional_availability_rules
  AS RESTRICTIVE
  FOR UPDATE
  USING (public.medsync_org_has_active_write_access(organization_id))
  WITH CHECK (public.medsync_org_has_active_write_access(organization_id));

CREATE POLICY "License write guard delete" ON public.professional_availability_rules
  AS RESTRICTIVE
  FOR DELETE
  USING (public.medsync_org_has_active_write_access(organization_id));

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

DROP TRIGGER IF EXISTS trg_prof_time_blocks_org_guard ON public.professional_time_blocks;
CREATE TRIGGER trg_prof_time_blocks_org_guard
  BEFORE INSERT OR UPDATE ON public.professional_time_blocks
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_validate_prof_schedule_tenant();

ALTER TABLE public.professional_time_blocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Prof time blocks select org" ON public.professional_time_blocks;
DROP POLICY IF EXISTS "Prof time blocks manage" ON public.professional_time_blocks;
DROP POLICY IF EXISTS "Prof time blocks insert" ON public.professional_time_blocks;
DROP POLICY IF EXISTS "Prof time blocks update" ON public.professional_time_blocks;
DROP POLICY IF EXISTS "Prof time blocks delete" ON public.professional_time_blocks;
DROP POLICY IF EXISTS "License write guard insert" ON public.professional_time_blocks;
DROP POLICY IF EXISTS "License write guard update" ON public.professional_time_blocks;
DROP POLICY IF EXISTS "License write guard delete" ON public.professional_time_blocks;

CREATE POLICY "Prof time blocks select org" ON public.professional_time_blocks
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
    AND (branch_id IS NULL OR public.medsync_user_has_branch_access(organization_id, branch_id))
  );

CREATE POLICY "Prof time blocks insert" ON public.professional_time_blocks
  FOR INSERT
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (branch_id IS NULL OR public.medsync_user_has_branch_access(organization_id, branch_id))
    AND (
      public.medsync_has_menu_permission('services', 'create')
      OR public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_has_menu_permission('appointments', 'edit')
      OR public.medsync_has_menu_permission('appointments', 'admin')
      OR public.medsync_has_menu_permission('users', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin', 'branch_admin')
    )
  );

CREATE POLICY "Prof time blocks update" ON public.professional_time_blocks
  FOR UPDATE
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (branch_id IS NULL OR public.medsync_user_has_branch_access(organization_id, branch_id))
    AND (
      public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_has_menu_permission('appointments', 'edit')
      OR public.medsync_has_menu_permission('appointments', 'admin')
      OR public.medsync_has_menu_permission('users', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin', 'branch_admin')
    )
  )
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (branch_id IS NULL OR public.medsync_user_has_branch_access(organization_id, branch_id))
    AND (
      public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_has_menu_permission('appointments', 'edit')
      OR public.medsync_has_menu_permission('appointments', 'admin')
      OR public.medsync_has_menu_permission('users', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin', 'branch_admin')
    )
  );

CREATE POLICY "Prof time blocks delete" ON public.professional_time_blocks
  FOR DELETE
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND (branch_id IS NULL OR public.medsync_user_has_branch_access(organization_id, branch_id))
    AND (
      public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('services', 'delete')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_has_menu_permission('appointments', 'edit')
      OR public.medsync_has_menu_permission('appointments', 'admin')
      OR public.medsync_has_menu_permission('users', 'edit')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin', 'branch_admin')
    )
  );

CREATE POLICY "License write guard insert" ON public.professional_time_blocks
  AS RESTRICTIVE
  FOR INSERT
  WITH CHECK (public.medsync_org_has_active_write_access(organization_id));

CREATE POLICY "License write guard update" ON public.professional_time_blocks
  AS RESTRICTIVE
  FOR UPDATE
  USING (public.medsync_org_has_active_write_access(organization_id))
  WITH CHECK (public.medsync_org_has_active_write_access(organization_id));

CREATE POLICY "License write guard delete" ON public.professional_time_blocks
  AS RESTRICTIVE
  FOR DELETE
  USING (public.medsync_org_has_active_write_access(organization_id));

-- ============================================================================
-- SEÇÃO 4: SNAPSHOTS EM APPOINTMENTS, CONTROLE DE CONFLITOS, AUDITORIA E PAINEL
-- ============================================================================

ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS is_overbook BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS service_name_snapshot VARCHAR(160),
  ADD COLUMN IF NOT EXISTS service_duration_minutes_snapshot INT,
  ADD COLUMN IF NOT EXISTS service_price_snapshot NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS professional_name_snapshot VARCHAR(160);

CREATE INDEX IF NOT EXISTS idx_appointments_org_prof_active_window
  ON public.appointments (organization_id, professional_id, start_time, end_time)
  WHERE status <> 'cancelled';

-- Backfill seguro de snapshots em agendamentos existentes (CORREÇÃO DO UPDATE..FROM):
-- Usa subquery explícita para LEFT JOIN com services e professionals sem referenciar
-- o alias da tabela-alvo no JOIN e sem sobrescrever snapshots já gravados.
UPDATE public.appointments a
SET
  service_name_snapshot = COALESCE(NULLIF(trim(a.service_name_snapshot), ''), src.srv_name),
  service_duration_minutes_snapshot = COALESCE(
    a.service_duration_minutes_snapshot,
    src.srv_duration_minutes,
    GREATEST(1, ROUND(EXTRACT(EPOCH FROM (a.end_time - a.start_time)) / 60.0)::int)
  ),
  service_price_snapshot = COALESCE(a.service_price_snapshot, src.srv_price),
  professional_name_snapshot = COALESCE(NULLIF(trim(a.professional_name_snapshot), ''), src.prof_name)
FROM (
  SELECT
    ap.id AS apt_id,
    s.name AS srv_name,
    s.duration_minutes AS srv_duration_minutes,
    s.price AS srv_price,
    pr.full_name AS prof_name
  FROM public.appointments ap
  LEFT JOIN public.services s ON s.id = ap.service_id
  LEFT JOIN public.professionals pr ON pr.id = ap.professional_id
  WHERE NULLIF(trim(COALESCE(ap.service_name_snapshot, '')), '') IS NULL
     OR ap.service_duration_minutes_snapshot IS NULL
     OR (ap.service_price_snapshot IS NULL AND ap.service_id IS NOT NULL)
     OR NULLIF(trim(COALESCE(ap.professional_name_snapshot, '')), '') IS NULL
) src
WHERE a.id = src.apt_id;

-- Função de avaliação de disponibilidade e conflitos (RPC + trigger)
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
  v_internal_guard BOOLEAN := (current_setting('app.medsync_internal_appt_guard', true) = '1');
  v_jwt_role TEXT := COALESCE(auth.role(), '');
  v_is_privileged_backend BOOLEAN := (
    v_jwt_role = 'service_role'
    OR (auth.uid() IS NULL AND v_jwt_role = '')
  );
  v_existing_apt RECORD;
  v_prof RECORD;
  v_srv RECORD;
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
  -- Guarda multi-tenant para chamadas diretas via RPC
  IF NOT v_internal_guard AND NOT v_is_privileged_backend THEN
    IF auth.uid() IS NULL THEN
      RETURN jsonb_build_object(
        'available', false,
        'code', 'AUTH_REQUIRED',
        'reason', 'Sessão autenticada obrigatória para consultar disponibilidade.'
      );
    END IF;

    IF p_organization_id IS NULL OR NOT public.medsync_can_access_org(p_organization_id) THEN
      RETURN jsonb_build_object(
        'available', false,
        'code', 'TENANT_FORBIDDEN',
        'reason', 'Acesso negado à agenda de outra organização.'
      );
    END IF;

    IF NOT (
      public.medsync_has_menu_permission('appointments', 'consult')
      OR public.medsync_has_menu_permission('appointments', 'create')
      OR public.medsync_has_menu_permission('appointments', 'edit')
      OR public.medsync_has_menu_permission('services', 'consult')
    ) THEN
      RETURN jsonb_build_object(
        'available', false,
        'code', 'RBAC_DENIED',
        'reason', 'Usuário sem permissão para consultar disponibilidade de agenda.'
      );
    END IF;
  END IF;

  IF p_start_time IS NULL OR p_end_time IS NULL OR p_end_time <= p_start_time THEN
    RETURN jsonb_build_object(
      'available', false,
      'code', 'INVALID_INTERVAL',
      'reason', 'O horário final deve ser posterior ao horário inicial do atendimento.'
    );
  END IF;

  IF p_exclude_appointment_id IS NOT NULL THEN
    SELECT a.id, a.organization_id, a.professional_id, a.service_id
    INTO v_existing_apt
    FROM public.appointments a
    WHERE a.id = p_exclude_appointment_id
    LIMIT 1;
  END IF;

  -- Validação do profissional na organização
  SELECT pr.id, pr.organization_id, pr.full_name, pr.is_active
  INTO v_prof
  FROM public.professionals pr
  WHERE pr.id = p_professional_id
  LIMIT 1;

  IF NOT FOUND OR v_prof.organization_id <> p_organization_id THEN
    RETURN jsonb_build_object(
      'available', false,
      'code', 'INCOMPATIBLE_PROFESSIONAL',
      'reason', 'Profissional inválido ou não pertence à organização selecionada.'
    );
  END IF;

  IF v_prof.is_active IS NOT TRUE
     AND (v_existing_apt.id IS NULL OR v_existing_apt.professional_id IS DISTINCT FROM p_professional_id) THEN
    RETURN jsonb_build_object(
      'available', false,
      'code', 'INCOMPATIBLE_PROFESSIONAL',
      'reason', format('O profissional "%s" está inativo e não pode receber novos agendamentos.', v_prof.full_name)
    );
  END IF;

  -- Validação de procedimento e compatibilidade profissional
  IF p_service_id IS NOT NULL THEN
    SELECT s.id, s.organization_id, s.name, s.is_active
    INTO v_srv
    FROM public.services s
    WHERE s.id = p_service_id
    LIMIT 1;

    IF NOT FOUND OR v_srv.organization_id <> p_organization_id THEN
      RETURN jsonb_build_object(
        'available', false,
        'code', 'INACTIVE_PROCEDURE',
        'reason', 'O procedimento selecionado não pertence à organização ativa.'
      );
    END IF;

    -- Permite editar horário de agendamento existente mantendo procedimento já vinculado,
    -- mas bloqueia procedimento inativo em novos agendamentos ou trocas de procedimento.
    IF v_srv.is_active IS NOT TRUE
       AND (v_existing_apt.id IS NULL OR v_existing_apt.service_id IS DISTINCT FROM p_service_id) THEN
      RETURN jsonb_build_object(
        'available', false,
        'code', 'INACTIVE_PROCEDURE',
        'reason', format('O procedimento "%s" está inativo e não pode ser utilizado em novos agendamentos.', v_srv.name)
      );
    END IF;

    SELECT EXISTS (
      SELECT 1
      FROM public.service_professionals sp
      WHERE sp.organization_id = p_organization_id
        AND sp.service_id = p_service_id
    ) INTO v_has_service_links;

    IF v_has_service_links AND NOT EXISTS (
      SELECT 1
      FROM public.service_professionals sp
      WHERE sp.organization_id = p_organization_id
        AND sp.service_id = p_service_id
        AND sp.professional_id = p_professional_id
    ) THEN
      RETURN jsonb_build_object(
        'available', false,
        'code', 'INCOMPATIBLE_PROFESSIONAL',
        'reason', 'O profissional selecionado não está habilitado para executar este procedimento.'
      );
    END IF;
  END IF;

  -- Bloqueios, ausências e férias do profissional (branch_id NULL bloqueia toda a organização)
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

  -- Verificação de expediente e intervalos (se houver regras ativas cadastradas para o profissional)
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

    IF v_local_end = (v_local_start::date + 1)::timestamp THEN
      v_end_time := '24:00:00'::time;
    ELSIF v_local_start::date <> v_local_end::date THEN
      RETURN jsonb_build_object(
        'available', false,
        'code', 'OUTSIDE_WORKING_HOURS',
        'reason', 'O atendimento não pode ultrapassar o encerramento do dia de expediente.'
      );
    ELSE
      v_end_time := v_local_end::time;
    END IF;

    v_dow := EXTRACT(DOW FROM v_local_start)::smallint;
    v_start_time := v_local_start::time;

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

  -- Verificação de sobreposição com outros atendimentos ativos (cancelados nunca bloqueiam)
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

REVOKE ALL ON FUNCTION public.medsync_check_professional_availability(UUID, UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_check_professional_availability(UUID, UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, UUID, BOOLEAN) TO authenticated, service_role;

-- Trigger BEFORE INSERT OR UPDATE em public.appointments:
-- (CORREÇÃO DO ERRO 55000: ramificação estrita TG_OP = 'INSERT' vs 'UPDATE' sem jamais avaliar OLD no INSERT)
CREATE OR REPLACE FUNCTION public.medsync_appointments_snapshot_and_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(auth.role(), '');
  v_is_privileged_backend BOOLEAN := (
    v_jwt_role = 'service_role'
    OR (auth.uid() IS NULL AND v_jwt_role = '')
  );
  v_srv RECORD;
  v_prof RECORD;
  v_branch_org_id UUID;
  v_patient_org_id UUID;
  v_check JSONB;
  v_schedule_changed BOOLEAN := false;
  v_service_changed BOOLEAN := false;
  v_prof_changed BOOLEAN := false;
  v_check_service_id UUID := NULL;
  v_lock_first UUID;
  v_lock_second UUID;
BEGIN
  IF NEW.end_time IS NULL OR NEW.start_time IS NULL OR NEW.end_time <= NEW.start_time THEN
    RAISE EXCEPTION 'INVALID_INTERVAL: O horário final do agendamento deve ser maior que o horário inicial.';
  END IF;

  NEW.is_overbook := COALESCE(NEW.is_overbook, false);

  -- Validação de isolamento multi-tenant para filial e paciente
  SELECT b.organization_id INTO v_branch_org_id
  FROM public.branches b
  WHERE b.id = NEW.branch_id
  LIMIT 1;

  IF NOT FOUND OR v_branch_org_id <> NEW.organization_id THEN
    RAISE EXCEPTION 'TENANT_FORBIDDEN: A filial informada não pertence à organização do agendamento.';
  END IF;

  SELECT p.organization_id INTO v_patient_org_id
  FROM public.patients p
  WHERE p.id = NEW.patient_id
  LIMIT 1;

  IF NOT FOUND OR v_patient_org_id <> NEW.organization_id THEN
    RAISE EXCEPTION 'TENANT_FORBIDDEN: O paciente informado não pertence à organização do agendamento.';
  END IF;

  -- Autorização obrigatória para marcação de encaixe (is_overbook = true)
  IF NEW.is_overbook = true AND NOT v_is_privileged_backend THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'RBAC_DENIED: Agendamentos públicos não podem realizar encaixes.';
    END IF;
    IF NOT public.medsync_can_access_org(NEW.organization_id)
       OR NOT (
         public.medsync_has_menu_permission('appointments', 'create')
         OR public.medsync_has_menu_permission('appointments', 'edit')
         OR public.medsync_has_menu_permission('appointments', 'admin')
       ) THEN
      RAISE EXCEPTION 'RBAC_DENIED: Usuário sem permissão para autorizar encaixe de agenda.';
    END IF;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- 1. Snapshot e validação do procedimento no INSERT
    IF NEW.service_id IS NOT NULL THEN
      SELECT id, organization_id, name, duration_minutes, price, is_active
      INTO v_srv
      FROM public.services
      WHERE id = NEW.service_id
      LIMIT 1;

      IF NOT FOUND OR v_srv.organization_id <> NEW.organization_id THEN
        RAISE EXCEPTION 'INVALID_PROCEDURE: O procedimento informado não pertence a esta organização.';
      END IF;

      IF v_srv.is_active IS NOT TRUE THEN
        RAISE EXCEPTION 'INACTIVE_PROCEDURE: O procedimento "%" está inativo e não pode ser utilizado em novos agendamentos.', v_srv.name;
      END IF;

      NEW.service_name_snapshot := v_srv.name;
      NEW.service_duration_minutes_snapshot := v_srv.duration_minutes;
      NEW.service_price_snapshot := v_srv.price;
    ELSE
      NEW.service_name_snapshot := NULLIF(trim(COALESCE(NEW.service_name_snapshot, '')), '');
      IF NEW.service_duration_minutes_snapshot IS NULL OR NEW.service_duration_minutes_snapshot <= 0 THEN
        NEW.service_duration_minutes_snapshot := GREATEST(1, ROUND(EXTRACT(EPOCH FROM (NEW.end_time - NEW.start_time)) / 60.0)::int);
      END IF;
    END IF;

    -- 2. Snapshot e validação do profissional no INSERT
    SELECT id, organization_id, full_name, is_active
    INTO v_prof
    FROM public.professionals
    WHERE id = NEW.professional_id
    LIMIT 1;

    IF NOT FOUND OR v_prof.organization_id <> NEW.organization_id THEN
      RAISE EXCEPTION 'INCOMPATIBLE_PROFESSIONAL: O profissional informado não pertence a esta organização.';
    END IF;

    IF v_prof.is_active IS NOT TRUE THEN
      RAISE EXCEPTION 'INCOMPATIBLE_PROFESSIONAL: O profissional "%" está inativo e não pode receber novos agendamentos.', v_prof.full_name;
    END IF;

    NEW.professional_name_snapshot := v_prof.full_name;

    v_schedule_changed := true;
    v_service_changed := (NEW.service_id IS NOT NULL);
    v_prof_changed := true;
    v_check_service_id := NEW.service_id;

  ELSIF TG_OP = 'UPDATE' THEN
    v_service_changed := (NEW.service_id IS DISTINCT FROM OLD.service_id);
    v_prof_changed := (NEW.professional_id IS DISTINCT FROM OLD.professional_id);

    -- 1. Preservação ou atualização de snapshot do procedimento no UPDATE
    IF v_service_changed THEN
      IF NEW.service_id IS NOT NULL THEN
        SELECT id, organization_id, name, duration_minutes, price, is_active
        INTO v_srv
        FROM public.services
        WHERE id = NEW.service_id
        LIMIT 1;

        IF NOT FOUND OR v_srv.organization_id <> NEW.organization_id THEN
          RAISE EXCEPTION 'INVALID_PROCEDURE: O procedimento informado não pertence a esta organização.';
        END IF;

        IF v_srv.is_active IS NOT TRUE THEN
          RAISE EXCEPTION 'INACTIVE_PROCEDURE: O procedimento "%" está inativo e não pode ser selecionado.', v_srv.name;
        END IF;

        NEW.service_name_snapshot := v_srv.name;
        NEW.service_duration_minutes_snapshot := v_srv.duration_minutes;
        NEW.service_price_snapshot := v_srv.price;
      ELSE
        NEW.service_name_snapshot := NULL;
        NEW.service_price_snapshot := NULL;
        NEW.service_duration_minutes_snapshot := GREATEST(1, ROUND(EXTRACT(EPOCH FROM (NEW.end_time - NEW.start_time)) / 60.0)::int);
      END IF;
    ELSE
      -- Mantém integralmente o snapshot histórico já gravado (nunca sobrescreve com edição futura do catálogo)
      IF NEW.service_id IS NOT NULL AND (
        NULLIF(trim(COALESCE(OLD.service_name_snapshot, '')), '') IS NULL
        OR OLD.service_duration_minutes_snapshot IS NULL
        OR OLD.service_price_snapshot IS NULL
      ) THEN
        SELECT id, name, duration_minutes, price
        INTO v_srv
        FROM public.services
        WHERE id = NEW.service_id
        LIMIT 1;

        IF FOUND THEN
          NEW.service_name_snapshot := COALESCE(NULLIF(trim(COALESCE(OLD.service_name_snapshot, '')), ''), v_srv.name);
          NEW.service_duration_minutes_snapshot := COALESCE(OLD.service_duration_minutes_snapshot, v_srv.duration_minutes);
          NEW.service_price_snapshot := COALESCE(OLD.service_price_snapshot, v_srv.price);
        END IF;
      ELSE
        NEW.service_name_snapshot := OLD.service_name_snapshot;
        NEW.service_duration_minutes_snapshot := OLD.service_duration_minutes_snapshot;
        NEW.service_price_snapshot := OLD.service_price_snapshot;
      END IF;

      IF NEW.service_duration_minutes_snapshot IS NULL OR NEW.service_duration_minutes_snapshot <= 0 THEN
        NEW.service_duration_minutes_snapshot := GREATEST(1, ROUND(EXTRACT(EPOCH FROM (NEW.end_time - NEW.start_time)) / 60.0)::int);
      END IF;
    END IF;

    -- 2. Preservação ou atualização de snapshot do profissional no UPDATE
    IF v_prof_changed THEN
      SELECT id, organization_id, full_name, is_active
      INTO v_prof
      FROM public.professionals
      WHERE id = NEW.professional_id
      LIMIT 1;

      IF NOT FOUND OR v_prof.organization_id <> NEW.organization_id THEN
        RAISE EXCEPTION 'INCOMPATIBLE_PROFESSIONAL: O profissional informado não pertence a esta organização.';
      END IF;

      IF v_prof.is_active IS NOT TRUE THEN
        RAISE EXCEPTION 'INCOMPATIBLE_PROFESSIONAL: O profissional "%" está inativo e não pode receber transferências de agendamento.', v_prof.full_name;
      END IF;

      NEW.professional_name_snapshot := v_prof.full_name;
    ELSE
      IF NULLIF(trim(COALESCE(OLD.professional_name_snapshot, '')), '') IS NULL THEN
        SELECT full_name INTO v_prof
        FROM public.professionals
        WHERE id = NEW.professional_id
        LIMIT 1;

        NEW.professional_name_snapshot := COALESCE(v_prof.full_name, OLD.professional_name_snapshot);
      ELSE
        NEW.professional_name_snapshot := OLD.professional_name_snapshot;
      END IF;
    END IF;

    v_schedule_changed := (
      (OLD.status = 'cancelled' AND NEW.status <> 'cancelled')
      OR (OLD.is_overbook = true AND NEW.is_overbook = false)
      OR NEW.start_time IS DISTINCT FROM OLD.start_time
      OR NEW.end_time IS DISTINCT FROM OLD.end_time
      OR v_prof_changed
      OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
      OR v_service_changed
    );

    v_check_service_id := CASE
      WHEN v_service_changed OR v_prof_changed OR (OLD.status = 'cancelled' AND NEW.status <> 'cancelled')
        THEN NEW.service_id
      ELSE NULL
    END;
  END IF;

  -- Cancelamentos nunca são bloqueados por regras de agenda
  IF NEW.status <> 'cancelled' AND v_schedule_changed THEN
    -- Serialização transacional 64-bit por organização + profissional (ordem determinística evita deadlock)
    IF TG_OP = 'UPDATE' AND v_prof_changed AND OLD.professional_id IS NOT NULL THEN
      IF OLD.professional_id < NEW.professional_id THEN
        v_lock_first := OLD.professional_id;
        v_lock_second := NEW.professional_id;
      ELSE
        v_lock_first := NEW.professional_id;
        v_lock_second := OLD.professional_id;
      END IF;
      PERFORM pg_advisory_xact_lock(hashtext(NEW.organization_id::text), hashtext(v_lock_first::text));
      PERFORM pg_advisory_xact_lock(hashtext(NEW.organization_id::text), hashtext(v_lock_second::text));
    ELSE
      PERFORM pg_advisory_xact_lock(hashtext(NEW.organization_id::text), hashtext(NEW.professional_id::text));
    END IF;

    PERFORM set_config('app.medsync_internal_appt_guard', '1', true);
    v_check := public.medsync_check_professional_availability(
      NEW.organization_id,
      NEW.branch_id,
      NEW.professional_id,
      v_check_service_id,
      NEW.start_time,
      NEW.end_time,
      CASE WHEN TG_OP = 'UPDATE' THEN NEW.id ELSE NULL END,
      NEW.is_overbook
    );
    PERFORM set_config('app.medsync_internal_appt_guard', '0', true);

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

-- Auditoria automática de encaixes autorizados (is_overbook = true)
CREATE OR REPLACE FUNCTION public.medsync_audit_appointment_overbook()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_should_audit BOOLEAN := false;
  v_overlap_ids JSONB := '[]'::jsonb;
  v_actor_role TEXT;
BEGIN
  IF NEW.status = 'cancelled' OR NEW.is_overbook IS NOT TRUE THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_should_audit := true;
  ELSIF TG_OP = 'UPDATE' THEN
    v_should_audit := (
      OLD.is_overbook IS NOT TRUE
      OR NEW.start_time IS DISTINCT FROM OLD.start_time
      OR NEW.end_time IS DISTINCT FROM OLD.end_time
      OR NEW.professional_id IS DISTINCT FROM OLD.professional_id
    );
  END IF;

  IF NOT v_should_audit THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(jsonb_agg(a.id), '[]'::jsonb)
  INTO v_overlap_ids
  FROM public.appointments a
  WHERE a.organization_id = NEW.organization_id
    AND a.professional_id = NEW.professional_id
    AND a.id <> NEW.id
    AND a.status <> 'cancelled'
    AND a.start_time < NEW.end_time
    AND a.end_time > NEW.start_time;

  v_actor_role := COALESCE(
    public.medsync_current_role(),
    CASE WHEN COALESCE(auth.role(), '') = 'service_role' THEN 'service_role' ELSE 'system' END
  );

  INSERT INTO public.audit_logs (
    organization_id,
    user_id,
    user_role,
    action,
    entity,
    entity_id,
    details
  )
  VALUES (
    NEW.organization_id,
    auth.uid(),
    v_actor_role,
    'appointment_overbook',
    'appointments',
    NEW.id,
    jsonb_build_object(
      'branch_id', NEW.branch_id,
      'patient_id', NEW.patient_id,
      'professional_id', NEW.professional_id,
      'service_id', NEW.service_id,
      'service_name_snapshot', NEW.service_name_snapshot,
      'start_time', NEW.start_time,
      'end_time', NEW.end_time,
      'overlapping_appointment_ids', v_overlap_ids
    )
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_appointments_audit_overbook ON public.appointments;
CREATE TRIGGER trg_appointments_audit_overbook
  AFTER INSERT OR UPDATE ON public.appointments
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_audit_appointment_overbook();

-- Garante que chamadas no Painel de Atendimento preservem o snapshot histórico do agendamento
-- tanto na criação quanto na transição aguardando -> chamado sem alterar chamadas já em andamento/concluídas.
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
    IF TG_OP = 'INSERT'
       OR NEW.appointment_id IS DISTINCT FROM OLD.appointment_id
       OR NEW.service_id IS DISTINCT FROM OLD.service_id
       OR NEW.status IN ('aguardando', 'chamado')
       OR NULLIF(trim(COALESCE(NEW.procedure_name_snapshot, '')), '') IS NULL THEN
      SELECT a.service_name_snapshot
      INTO v_apt_proc_snapshot
      FROM public.appointments a
      WHERE a.id = NEW.appointment_id
      LIMIT 1;

      IF NULLIF(trim(COALESCE(v_apt_proc_snapshot, '')), '') IS NOT NULL THEN
        NEW.procedure_name_snapshot := v_apt_proc_snapshot;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_attendance_calls_procedure_snapshot ON public.attendance_calls;
CREATE TRIGGER trg_attendance_calls_procedure_snapshot
  BEFORE INSERT OR UPDATE ON public.attendance_calls
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_sync_call_panel_procedure_snapshot();

-- ============================================================================
-- SEÇÃO 5: UNIFICAÇÃO DE PERMISSÕES (PACIENTES <-> ANAMNESE & ANTROPOMETRIA)
-- ============================================================================
-- Usuários com permissão em 'patients' (além de 'medical_records') passam a
-- consultar, criar e editar Anamnese, Antropometria e Bioimpedância tanto na
-- Ficha do Paciente quanto no PEP, preservando:
--   * Imutabilidade de anamnese assinada (is_signed = false AND status = 'draft')
--   * Imutabilidade de registros antropométricos vindos de SOAP assinado (source_type <> 'soap_evolution')
--   * Bloqueio total para perfil 'patient', usuários inativos e fora da org/filial
--   * Bloqueio de exclusão física em anamnese e antropometria

REVOKE DELETE ON public.patient_anamnesis_records FROM anon, authenticated;
REVOKE DELETE ON public.patient_anthropometric_measurements FROM anon, authenticated;

-- Reforça em nível de trigger a imutabilidade de medições geradas por evolução SOAP assinada
CREATE OR REPLACE FUNCTION public.medsync_enforce_soap_anthropometry_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.source_type = 'soap_evolution' THEN
    RAISE EXCEPTION 'Conformidade CFM nº 1.821/2007: Aferições vinculadas à evolução SOAP assinada são imutáveis e não podem ser alteradas ou excluídas.';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_patient_anthropometry_soap_immutability ON public.patient_anthropometric_measurements;
CREATE TRIGGER trg_patient_anthropometry_soap_immutability
  BEFORE UPDATE OR DELETE ON public.patient_anthropometric_measurements
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_enforce_soap_anthropometry_immutability();

ALTER TABLE public.patient_anamnesis_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Patient anamnesis select" ON public.patient_anamnesis_records;
DROP POLICY IF EXISTS "Patient anamnesis insert" ON public.patient_anamnesis_records;
DROP POLICY IF EXISTS "Patient anamnesis update draft only" ON public.patient_anamnesis_records;

CREATE POLICY "Patient anamnesis select" ON public.patient_anamnesis_records
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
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
    AND public.medsync_is_active_user()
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
    AND public.medsync_is_active_user()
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
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
    AND (
      public.medsync_has_menu_permission('medical_records', 'edit')
      OR public.medsync_has_menu_permission('patients', 'edit')
    )
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
  );

ALTER TABLE public.patient_anthropometric_measurements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Patient anthropometry select" ON public.patient_anthropometric_measurements;
DROP POLICY IF EXISTS "Patient anthropometry insert" ON public.patient_anthropometric_measurements;
DROP POLICY IF EXISTS "Patient anthropometry update" ON public.patient_anthropometric_measurements;

CREATE POLICY "Patient anthropometry select" ON public.patient_anthropometric_measurements
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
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
    AND public.medsync_is_active_user()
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
    AND public.medsync_is_active_user()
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
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
    AND (
      public.medsync_has_menu_permission('medical_records', 'edit')
      OR public.medsync_has_menu_permission('patients', 'edit')
    )
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
    AND source_type <> 'soap_evolution'
  );

COMMIT;
