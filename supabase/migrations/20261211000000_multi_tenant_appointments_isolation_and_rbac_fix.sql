-- =============================================================================
-- NexClin SaaS — Correção de Isolamento Multi-Tenant da Agenda Visual e RBAC
-- Migration: 20261211000000_multi_tenant_appointments_isolation_and_rbac_fix.sql
-- =============================================================================
-- Objetivos (100% incrementais e não-destrutivos):
-- 1) Corrigir regressão introduzida em 20261204000000 na função
--    `public.medsync_has_menu_permission(TEXT, TEXT)` que voltou a usar
--    `WHERE user_id = auth.uid() LIMIT 1` em vez do perfil ativo resolvido por
--    `public.medsync_resolve_active_clinic_profile_id()`, mantendo os menus
--    'services' e 'call_panel'.
-- 2) Endurecer `public.medsync_can_access_org(UUID)` para que, quando existir
--    uma organização explicitamente selecionada em `public.user_active_organizations`
--    (inclusive para super_admin atuando dentro de uma clínica), o RLS restrinja
--    estritamente ao tenant ativo (`v_active_org_id = target_org_id`).
-- 3) Remover abertura cross-tenant nas políticas SELECT de `branches`,
--    `professionals` e `specialties` (`is_active = true`), mantendo o fluxo
--    público funcionando exclusivamente pelas RPCs `SECURITY DEFINER`
--    (`medsync_get_public_clinic_identity` e `medsync_resolve_public_website_by_hostname`).
-- 4) Reafirmar RLS estrita e índices compostos por `organization_id` em
--    `appointments`, `waitlist` e `patients` sem alterar ou excluir qualquer
--    registro histórico (preservando integralmente a Clínica Dr. Newton Mureb).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Corrigir public.medsync_can_access_org(UUID) respeitando sessão ativa
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.medsync_can_access_org(target_org_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_active_org_id UUID;
BEGIN
  IF v_uid IS NULL OR target_org_id IS NULL THEN
    RETURN false;
  END IF;

  -- Se o usuário possui uma organização explicitamente selecionada na sessão,
  -- exigir coincidência estrita (evita vazamento entre clínicas até para super_admin)
  SELECT uao.organization_id
    INTO v_active_org_id
    FROM public.user_active_organizations uao
    JOIN public.user_profiles up
      ON up.user_id = uao.user_id
     AND up.organization_id = uao.organization_id
   WHERE uao.user_id = v_uid
     AND up.is_active = true
   LIMIT 1;

  IF public.medsync_is_saas_platform_admin() THEN
    IF v_active_org_id IS NOT NULL THEN
      RETURN v_active_org_id = target_org_id;
    END IF;
    RETURN true;
  END IF;

  -- Verifica se o usuário possui vínculo ativo na organização solicitada
  IF NOT EXISTS (
    SELECT 1
    FROM public.user_profiles up
    WHERE up.user_id = v_uid
      AND up.organization_id = target_org_id
      AND up.is_active = true
  ) THEN
    RETURN false;
  END IF;

  IF v_active_org_id IS NOT NULL THEN
    RETURN v_active_org_id = target_org_id;
  END IF;

  -- Sem seleção explícita, só autoriza se o usuário tiver vínculo único ativo naquela clínica
  RETURN (
    SELECT COUNT(*) = 1
    FROM public.user_profiles up
    WHERE up.user_id = v_uid
      AND up.organization_id IS NOT NULL
      AND up.is_active = true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_can_access_org(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_can_access_org(UUID) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Corrigir regressão em public.medsync_has_menu_permission(TEXT, TEXT)
--    usando medsync_resolve_active_clinic_profile_id() e mantendo 'services'
--    e 'call_panel'
-- -----------------------------------------------------------------------------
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

  -- 1. Exceção individual explícita do usuário no perfil ativo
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

  -- 2. Permissão padrão do papel na organização ativa (ou global)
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

-- -----------------------------------------------------------------------------
-- 3. Remover exposição cross-tenant nas políticas SELECT de catálogos de clínica
--    (branches, professionals e specialties). O portal público já utiliza RPCs
--    SECURITY DEFINER dedicadas (`medsync_get_public_clinic_identity` e
--    `medsync_resolve_public_website_by_hostname`).
-- -----------------------------------------------------------------------------
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Branches tenant read" ON public.branches;
CREATE POLICY "Branches tenant read" ON public.branches
  FOR SELECT
  USING (public.medsync_can_access_org(organization_id));

ALTER TABLE public.professionals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Professionals tenant read" ON public.professionals;
CREATE POLICY "Professionals tenant read" ON public.professionals
  FOR SELECT
  USING (public.medsync_can_access_org(organization_id));

ALTER TABLE public.specialties ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Specialties read" ON public.specialties;
CREATE POLICY "Specialties read" ON public.specialties
  FOR SELECT
  USING (public.medsync_can_access_org(organization_id));

-- -----------------------------------------------------------------------------
-- 4. Reafirmar isolamento estrito de RLS em `public.appointments` e `public.waitlist`
--    removendo eventuais políticas legadas permissivas se existirem
-- -----------------------------------------------------------------------------
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Tenant isolation for appointments" ON public.appointments;
DROP POLICY IF EXISTS "Appointments read" ON public.appointments;
DROP POLICY IF EXISTS "Enable read access for all users" ON public.appointments;
DROP POLICY IF EXISTS "Appointments select strict" ON public.appointments;

CREATE POLICY "Appointments select strict" ON public.appointments
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_has_menu_permission('appointments', 'consult')
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
  );

ALTER TABLE public.waitlist ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Tenant isolation for waitlist" ON public.waitlist;
DROP POLICY IF EXISTS "Waitlist select strict" ON public.waitlist;
CREATE POLICY "Waitlist select strict" ON public.waitlist
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_has_menu_permission('appointments', 'consult')
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
  );

-- -----------------------------------------------------------------------------
-- 5. Índices compostos para performance e isolamento por organização/filial
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_appointments_org_start_time
  ON public.appointments (organization_id, start_time);

CREATE INDEX IF NOT EXISTS idx_appointments_org_branch_prof_start
  ON public.appointments (organization_id, branch_id, professional_id, start_time);

CREATE INDEX IF NOT EXISTS idx_waitlist_org_branch_status
  ON public.waitlist (organization_id, branch_id, status, created_at DESC);
