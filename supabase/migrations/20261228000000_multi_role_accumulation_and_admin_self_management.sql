-- =============================================================================
-- NexClin Migration: Multi-Role Accumulation & Clinic Admin Self-Management
-- Project: ihebxlhbrihgzrjvwdwb
-- Date: 2026-12-28
-- Description:
--   1. Creates public.user_profile_roles (N:N roles per user_profile within an org)
--      with strict multi-tenant validation, super_admin exclusion, RLS, and
--      idempotent backfill from public.user_profiles.
--   2. Removes automatic medical_records access from global clinic_admin default
--      role_permissions (preserving org-specific and individual overrides).
--   3. Adds public.medsync_user_has_role(TEXT) helper.
--   4. Updates public.medsync_has_menu_permission(TEXT, TEXT) to union permissions
--      across primary role_code + accumulated user_profile_roles (while keeping
--      explicit user_menu_permissions overrides taking precedence).
--   5. Updates RLS policy "User menu permissions write" so clinic_admin can
--      manage their own permissions within their organization while keeping
--      multi-tenant isolation and super_admin protection.
--   6. Updates public.medsync_save_user_rbac to accept p_additional_roles TEXT[],
--      allow clinic_admin self-management, enforce last active clinic_admin
--      protection, block self-deactivation, block privilege escalation, and
--      audit previous/new accumulated roles and self-edits.
--   7. Updates public.medsync_save_role_permissions to recognize accumulated
--      clinic_admin role.
--   8. Updates public.medsync_get_my_session_context to return additional_roles
--      and grant all-branch access when clinic_admin is accumulated.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Junction table: public.user_profile_roles
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_profile_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_profile_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  role_code TEXT NOT NULL REFERENCES public.roles(code) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID,
  CONSTRAINT user_profile_roles_no_super_admin CHECK (role_code <> 'super_admin'),
  CONSTRAINT user_profile_roles_unique UNIQUE (user_profile_id, role_code)
);

CREATE INDEX IF NOT EXISTS idx_user_profile_roles_org_profile
  ON public.user_profile_roles (organization_id, user_profile_id);

CREATE INDEX IF NOT EXISTS idx_user_profile_roles_profile
  ON public.user_profile_roles (user_profile_id);

CREATE INDEX IF NOT EXISTS idx_user_profile_roles_org_role
  ON public.user_profile_roles (organization_id, role_code);

CREATE OR REPLACE FUNCTION public.medsync_validate_user_profile_role()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile RECORD;
BEGIN
  IF NEW.role_code = 'super_admin' THEN
    RAISE EXCEPTION 'O papel super_admin não pode ser acumulado em user_profile_roles.';
  END IF;

  SELECT id, organization_id, role_code
    INTO v_profile
    FROM public.user_profiles
   WHERE id = NEW.user_profile_id
   LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Perfil de usuário não encontrado para vínculo de papel.';
  END IF;

  IF v_profile.organization_id IS NULL THEN
    RAISE EXCEPTION 'Perfis globais da plataforma SaaS não podem acumular papéis de clínica.';
  END IF;

  IF v_profile.organization_id IS DISTINCT FROM NEW.organization_id THEN
    RAISE EXCEPTION 'Isolamento multi-tenant: organization_id do papel difere da organização do usuário.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_user_profile_roles_validate_org ON public.user_profile_roles;
CREATE TRIGGER trg_user_profile_roles_validate_org
  BEFORE INSERT OR UPDATE ON public.user_profile_roles
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_validate_user_profile_role();

ALTER TABLE public.user_profile_roles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "User profile roles read" ON public.user_profile_roles;
DROP POLICY IF EXISTS "User profile roles write" ON public.user_profile_roles;

CREATE POLICY "User profile roles read" ON public.user_profile_roles
  FOR SELECT
  TO authenticated
  USING (
    public.medsync_is_saas_platform_admin()
    OR public.medsync_can_access_org(organization_id)
  );

-- Direct table mutations are restricted to platform admins; tenant users
-- must update accumulated roles via public.medsync_save_user_rbac so last-admin
-- protection, privilege checks, and audit logging are always enforced.
CREATE POLICY "User profile roles write" ON public.user_profile_roles
  FOR ALL
  TO authenticated
  USING (public.medsync_is_saas_platform_admin())
  WITH CHECK (
    public.medsync_is_saas_platform_admin()
    AND role_code <> 'super_admin'
  );

-- Idempotent backfill of existing primary roles into user_profile_roles
INSERT INTO public.user_profile_roles (organization_id, user_profile_id, role_code)
SELECT up.organization_id, up.id, up.role_code
  FROM public.user_profiles up
 WHERE up.organization_id IS NOT NULL
   AND up.role_code IS NOT NULL
   AND up.role_code <> 'super_admin'
   AND EXISTS (SELECT 1 FROM public.roles r WHERE r.code = up.role_code)
ON CONFLICT (user_profile_id, role_code) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. Default clinic_admin must NOT grant automatic medical_records access
--    (preserves any org-specific role_permissions or user_menu_permissions)
-- -----------------------------------------------------------------------------
UPDATE public.role_permissions
   SET can_view = false,
       can_consult = false,
       can_create = false,
       can_edit = false,
       can_delete = false,
       can_admin = false,
       updated_at = now()
 WHERE organization_id IS NULL
   AND role_code = 'clinic_admin'
   AND menu_key = 'medical_records';

-- -----------------------------------------------------------------------------
-- 3. Role lookup helper considering accumulated roles
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.medsync_user_has_role(p_role_code TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile RECORD;
BEGIN
  IF auth.uid() IS NULL OR p_role_code IS NULL OR trim(p_role_code) = '' THEN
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

  IF v_profile.role_code = p_role_code THEN
    RETURN true;
  END IF;

  IF p_role_code = 'super_admin' THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
      FROM public.user_profile_roles upr
     WHERE upr.user_profile_id = v_profile.id
       AND upr.organization_id = v_profile.organization_id
       AND upr.role_code = p_role_code
  );
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_user_has_role(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_user_has_role(TEXT) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Permission check helper unioning all accumulated roles
--    (explicit user_menu_permissions override still takes precedence)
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
      'dashboard', 'users', 'settings', 'services', 'specialties', 'appointments', 'call_panel',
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

  WITH user_roles AS (
    SELECT v_profile.role_code AS role_code
    UNION
    SELECT upr.role_code
      FROM public.user_profile_roles upr
     WHERE upr.user_profile_id = v_profile.id
       AND upr.organization_id = v_profile.organization_id
       AND upr.role_code <> 'super_admin'
  ),
  resolved_role_perms AS (
    SELECT DISTINCT ON (rp.role_code)
      rp.can_view,
      rp.can_consult,
      rp.can_create,
      rp.can_edit,
      rp.can_delete,
      rp.can_admin
      FROM public.role_permissions rp
      JOIN user_roles ur ON ur.role_code = rp.role_code
     WHERE rp.menu_key = p_menu_key
       AND (rp.organization_id = v_profile.organization_id OR rp.organization_id IS NULL)
     ORDER BY rp.role_code, (rp.organization_id IS NOT NULL) DESC
  )
  SELECT COALESCE(bool_or(
    CASE p_action
      WHEN 'view' THEN rrp.can_view
      WHEN 'consult' THEN rrp.can_consult
      WHEN 'create' THEN rrp.can_create
      WHEN 'edit' THEN rrp.can_edit
      WHEN 'delete' THEN rrp.can_delete
      WHEN 'admin' THEN rrp.can_admin
      ELSE false
    END
  ), false)
    INTO v_granted
    FROM resolved_role_perms rrp;

  RETURN COALESCE(v_granted, false);
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_has_menu_permission(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_has_menu_permission(TEXT, TEXT) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. RLS: allow clinic_admin to manage own user_menu_permissions within org
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "User menu permissions write" ON public.user_menu_permissions;

CREATE POLICY "User menu permissions write" ON public.user_menu_permissions
  FOR ALL
  TO authenticated
  USING (
    public.medsync_is_saas_platform_admin()
    OR (
      public.medsync_can_access_org(organization_id)
      AND (
        public.medsync_user_has_role('clinic_admin')
        OR public.medsync_has_menu_permission('users', 'admin')
      )
      AND EXISTS (
        SELECT 1
          FROM public.user_profiles target
         WHERE target.id = user_menu_permissions.user_profile_id
           AND target.organization_id = user_menu_permissions.organization_id
           AND target.role_code <> 'super_admin'
      )
    )
  )
  WITH CHECK (
    public.medsync_is_saas_platform_admin()
    OR (
      public.medsync_can_access_org(organization_id)
      AND (
        public.medsync_user_has_role('clinic_admin')
        OR public.medsync_has_menu_permission('users', 'admin')
      )
      AND EXISTS (
        SELECT 1
          FROM public.user_profiles target
         WHERE target.id = user_menu_permissions.user_profile_id
           AND target.organization_id = user_menu_permissions.organization_id
           AND target.role_code <> 'super_admin'
      )
    )
  );

-- -----------------------------------------------------------------------------
-- 6. RPC: medsync_save_user_rbac (single 9-arg signature with DEFAULT NULL)
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.medsync_save_user_rbac(
  UUID, TEXT, TEXT, TEXT, UUID, BOOLEAN, UUID[], JSONB
);
DROP FUNCTION IF EXISTS public.medsync_save_user_rbac(
  UUID, TEXT, TEXT, TEXT, UUID, BOOLEAN, UUID[], JSONB, TEXT[]
);

CREATE OR REPLACE FUNCTION public.medsync_save_user_rbac(
  p_target_profile_id UUID,
  p_full_name TEXT,
  p_phone TEXT,
  p_role_code TEXT,
  p_default_branch_id UUID,
  p_is_active BOOLEAN,
  p_authorized_branch_ids UUID[],
  p_menu_permissions JSONB,
  p_additional_roles TEXT[] DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_target RECORD;
  v_is_platform_admin BOOLEAN := public.medsync_is_saas_platform_admin();
  v_actor_is_super_admin BOOLEAN := false;
  v_actor_is_clinic_admin BOOLEAN := false;
  v_actor_is_branch_admin_only BOOLEAN := false;
  v_target_has_clinic_admin_before BOOLEAN := false;
  v_target_has_clinic_admin_after BOOLEAN := false;
  v_other_active_clinic_admins INTEGER := 0;
  v_prev_additional_roles TEXT[] := ARRAY[]::TEXT[];
  v_clean_additional_roles TEXT[] := ARRAY[]::TEXT[];
  v_next_all_roles TEXT[] := ARRAY[]::TEXT[];
  v_role_item TEXT;
  v_next_is_active BOOLEAN;
  v_item JSONB;
  v_menu_key TEXT;
  v_can_view BOOLEAN;
  v_can_consult BOOLEAN;
  v_can_create BOOLEAN;
  v_can_edit BOOLEAN;
  v_can_delete BOOLEAN;
  v_can_admin BOOLEAN;
  v_is_override BOOLEAN;
  v_branch_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.';
  END IF;

  SELECT *
    INTO v_target
    FROM public.user_profiles
   WHERE id = p_target_profile_id
   LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuário alvo não encontrado.';
  END IF;

  IF p_role_code IS NULL OR NOT EXISTS (SELECT 1 FROM public.roles r WHERE r.code = p_role_code) THEN
    RAISE EXCEPTION 'Papel principal inválido: %', COALESCE(p_role_code, '<vazio>');
  END IF;

  IF v_target.organization_id IS NULL AND NOT v_is_platform_admin THEN
    RAISE EXCEPTION 'Apenas o Super Administrador da plataforma pode alterar perfis SaaS.';
  END IF;

  IF v_target.organization_id IS NOT NULL THEN
    SELECT *
      INTO v_actor
      FROM public.user_profiles
     WHERE user_id = auth.uid()
       AND is_active = true
       AND organization_id = v_target.organization_id
     LIMIT 1;
  END IF;

  v_actor_is_super_admin := v_is_platform_admin OR COALESCE(v_actor.role_code, '') = 'super_admin';

  IF v_actor.id IS NOT NULL AND v_target.organization_id IS NOT NULL THEN
    v_actor_is_clinic_admin := (
      v_actor.role_code = 'clinic_admin'
      OR EXISTS (
        SELECT 1
          FROM public.user_profile_roles upr
         WHERE upr.user_profile_id = v_actor.id
           AND upr.organization_id = v_target.organization_id
           AND upr.role_code = 'clinic_admin'
      )
    );
    v_actor_is_branch_admin_only := (
      NOT v_actor_is_super_admin
      AND NOT v_actor_is_clinic_admin
      AND (
        v_actor.role_code = 'branch_admin'
        OR EXISTS (
          SELECT 1
            FROM public.user_profile_roles upr
           WHERE upr.user_profile_id = v_actor.id
             AND upr.organization_id = v_target.organization_id
             AND upr.role_code = 'branch_admin'
        )
      )
    );
  END IF;

  IF NOT v_is_platform_admin THEN
    IF v_actor.id IS NULL THEN
      RAISE EXCEPTION 'Isolamento multi-tenant: não é permitido alterar usuários de outra organização.';
    END IF;

    IF NOT (
      v_actor_is_super_admin
      OR v_actor_is_clinic_admin
      OR public.medsync_has_menu_permission('users', 'edit')
      OR public.medsync_has_menu_permission('users', 'admin')
    ) THEN
      RAISE EXCEPTION 'Permissão insuficiente para alterar usuários e permissões.';
    END IF;
  END IF;

  -- Load previous accumulated roles (excluding primary role_code)
  IF v_target.organization_id IS NOT NULL THEN
    SELECT COALESCE(array_agg(DISTINCT upr.role_code ORDER BY upr.role_code), ARRAY[]::TEXT[])
      INTO v_prev_additional_roles
      FROM public.user_profile_roles upr
     WHERE upr.user_profile_id = v_target.id
       AND upr.organization_id = v_target.organization_id
       AND upr.role_code <> v_target.role_code
       AND upr.role_code <> 'super_admin';
  END IF;

  -- Normalize and validate additional roles
  IF p_additional_roles IS NOT NULL THEN
    FOREACH v_role_item IN ARRAY p_additional_roles LOOP
      v_role_item := trim(COALESCE(v_role_item, ''));
      IF v_role_item = '' THEN
        CONTINUE;
      END IF;
      IF v_role_item = 'super_admin' THEN
        RAISE EXCEPTION 'Elevação de privilégio bloqueada: o papel super_admin não pode ser acumulado.';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.roles r WHERE r.code = v_role_item) THEN
        RAISE EXCEPTION 'Papel adicional inválido: %', v_role_item;
      END IF;
      IF v_role_item <> p_role_code AND NOT (v_role_item = ANY(v_clean_additional_roles)) THEN
        v_clean_additional_roles := array_append(v_clean_additional_roles, v_role_item);
      END IF;
    END LOOP;
  ELSE
    -- Preserve existing additional roles for callers using legacy 8-arg payloads
    SELECT COALESCE(array_agg(r ORDER BY r), ARRAY[]::TEXT[])
      INTO v_clean_additional_roles
      FROM (
        SELECT DISTINCT upr.role_code AS r
          FROM public.user_profile_roles upr
         WHERE upr.user_profile_id = v_target.id
           AND upr.organization_id = v_target.organization_id
           AND upr.role_code <> p_role_code
           AND upr.role_code <> 'super_admin'
      ) s;
  END IF;

  v_next_all_roles := ARRAY(
    SELECT DISTINCT r
      FROM unnest(ARRAY[p_role_code] || v_clean_additional_roles) AS r
     WHERE r IS NOT NULL AND trim(r) <> ''
     ORDER BY r
  );

  v_next_is_active := COALESCE(p_is_active, v_target.is_active);

  -- Privilege escalation guards
  IF NOT v_actor_is_super_admin THEN
    IF v_target.role_code = 'super_admin' OR p_role_code = 'super_admin' THEN
      RAISE EXCEPTION 'Elevação de privilégio bloqueada: papel super_admin é exclusivo da administração geral.';
    END IF;

    -- Self-deactivation remains blocked so the active session cannot lock itself out
    IF v_target.id = v_actor.id AND v_next_is_active = false AND v_target.is_active = true THEN
      RAISE EXCEPTION 'Você não pode desativar o próprio usuário em sessão ativa.';
    END IF;

    IF v_actor_is_branch_admin_only OR NOT v_actor_is_clinic_admin THEN
      IF (
        v_target.role_code = 'clinic_admin'
        OR ('clinic_admin' = ANY(v_prev_additional_roles))
      ) THEN
        RAISE EXCEPTION 'Permissão insuficiente: apenas um Administrador da Clínica pode alterar outro Administrador.';
      END IF;

      IF (
        ('clinic_admin' = ANY(v_next_all_roles) AND NOT ('clinic_admin' = ANY(ARRAY[v_target.role_code] || v_prev_additional_roles)))
        OR ('branch_admin' = ANY(v_next_all_roles) AND NOT ('branch_admin' = ANY(ARRAY[v_target.role_code] || v_prev_additional_roles)))
      ) THEN
        RAISE EXCEPTION 'Administrador de filial não pode promover usuários para administrador.';
      END IF;
    END IF;
  END IF;

  IF v_target.role_code = 'super_admin' AND p_role_code <> 'super_admin' THEN
    RAISE EXCEPTION 'Não é permitido remover o papel super_admin do administrador principal.';
  END IF;

  -- Last active clinic_admin protection inside the organization
  IF v_target.organization_id IS NOT NULL THEN
    v_target_has_clinic_admin_before := (
      v_target.is_active = true
      AND (
        v_target.role_code = 'clinic_admin'
        OR 'clinic_admin' = ANY(v_prev_additional_roles)
      )
    );
    v_target_has_clinic_admin_after := (
      v_next_is_active = true
      AND 'clinic_admin' = ANY(v_next_all_roles)
    );

    SELECT COUNT(DISTINCT up.id)::int
      INTO v_other_active_clinic_admins
      FROM public.user_profiles up
     WHERE up.organization_id = v_target.organization_id
       AND up.is_active = true
       AND up.id <> v_target.id
       AND (
         up.role_code = 'clinic_admin'
         OR EXISTS (
           SELECT 1
             FROM public.user_profile_roles upr
            WHERE upr.user_profile_id = up.id
              AND upr.organization_id = v_target.organization_id
              AND upr.role_code = 'clinic_admin'
         )
       );

    IF v_target_has_clinic_admin_before AND NOT v_target_has_clinic_admin_after AND v_other_active_clinic_admins = 0 THEN
      RAISE EXCEPTION 'Proteção administrativa: não é permitido remover ou desativar o último Administrador da Clínica ativo.';
    END IF;

    -- Prevent the last active clinic_admin from locking out users management via explicit override
    IF v_target_has_clinic_admin_before
       AND v_target_has_clinic_admin_after
       AND v_other_active_clinic_admins = 0
       AND p_menu_permissions IS NOT NULL
       AND jsonb_typeof(p_menu_permissions) = 'array' THEN
      FOR v_item IN SELECT * FROM jsonb_array_elements(p_menu_permissions) LOOP
        IF (v_item->>'menuKey') = 'users' AND COALESCE((v_item->>'isCustomOverride')::boolean, false) THEN
          IF NOT COALESCE((v_item->>'canView')::boolean, false)
             OR NOT COALESCE((v_item->>'canAdmin')::boolean, false) THEN
            RAISE EXCEPTION 'Proteção administrativa: o último Administrador da Clínica ativo deve manter acesso de visualização e administração em Equipe & Permissões.';
          END IF;
        END IF;
      END LOOP;
    END IF;
  END IF;

  -- Update primary profile record
  UPDATE public.user_profiles
     SET full_name = COALESCE(NULLIF(trim(p_full_name), ''), full_name),
         phone = NULLIF(trim(COALESCE(p_phone, '')), ''),
         role_code = p_role_code,
         default_branch_id = p_default_branch_id,
         is_active = v_next_is_active,
         updated_at = now()
   WHERE id = v_target.id;

  -- Synchronize accumulated roles in public.user_profile_roles (tenant profiles only)
  IF v_target.organization_id IS NOT NULL THEN
    DELETE FROM public.user_profile_roles
     WHERE user_profile_id = v_target.id
       AND organization_id = v_target.organization_id
       AND NOT (role_code = ANY(v_next_all_roles));

    FOREACH v_role_item IN ARRAY v_next_all_roles LOOP
      IF v_role_item = 'super_admin' THEN
        CONTINUE;
      END IF;
      INSERT INTO public.user_profile_roles (
        organization_id, user_profile_id, role_code, created_by
      )
      VALUES (
        v_target.organization_id,
        v_target.id,
        v_role_item,
        COALESCE(v_actor.id, v_target.id)
      )
      ON CONFLICT (user_profile_id, role_code) DO NOTHING;
    END LOOP;
  END IF;

  -- Synchronize authorized branches
  DELETE FROM public.user_branch_access WHERE user_profile_id = v_target.id;

  IF p_authorized_branch_ids IS NOT NULL THEN
    FOREACH v_branch_id IN ARRAY p_authorized_branch_ids LOOP
      INSERT INTO public.user_branch_access (organization_id, user_profile_id, branch_id, is_default)
      SELECT v_target.organization_id, v_target.id, b.id, (b.id = p_default_branch_id)
        FROM public.branches b
       WHERE b.id = v_branch_id AND b.organization_id = v_target.organization_id
      ON CONFLICT (user_profile_id, branch_id) DO UPDATE SET is_default = EXCLUDED.is_default;
    END LOOP;
  END IF;

  IF p_default_branch_id IS NOT NULL THEN
    INSERT INTO public.user_branch_access (organization_id, user_profile_id, branch_id, is_default)
    SELECT v_target.organization_id, v_target.id, b.id, true
      FROM public.branches b
     WHERE b.id = p_default_branch_id AND b.organization_id = v_target.organization_id
    ON CONFLICT (user_profile_id, branch_id) DO UPDATE SET is_default = true;
  END IF;

  -- Synchronize individual menu permission overrides
  IF p_menu_permissions IS NOT NULL AND jsonb_typeof(p_menu_permissions) = 'array' THEN
    DELETE FROM public.user_menu_permissions WHERE user_profile_id = v_target.id;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_menu_permissions) LOOP
      v_menu_key := v_item->>'menuKey';
      IF v_menu_key IS NULL OR trim(v_menu_key) = '' THEN
        CONTINUE;
      END IF;

      v_is_override := COALESCE((v_item->>'isCustomOverride')::boolean, false);
      IF NOT v_is_override THEN
        CONTINUE;
      END IF;

      v_can_view := COALESCE((v_item->>'canView')::boolean, false);
      v_can_consult := COALESCE((v_item->>'canConsult')::boolean, false);
      v_can_create := COALESCE((v_item->>'canCreate')::boolean, false);
      v_can_edit := COALESCE((v_item->>'canEdit')::boolean, false);
      v_can_delete := COALESCE((v_item->>'canDelete')::boolean, false);
      v_can_admin := COALESCE((v_item->>'canAdmin')::boolean, false);

      -- Non-clinic_admin delegates (e.g. branch_admin) remain capped by their own permissions.
      -- clinic_admin and super_admin can manage permissions within their own organization
      -- (including self-management and clinical permissions unlocked by accumulated roles).
      IF NOT v_actor_is_super_admin AND NOT v_actor_is_clinic_admin THEN
        v_can_view := v_can_view AND public.medsync_has_menu_permission(v_menu_key, 'view');
        v_can_consult := v_can_consult AND public.medsync_has_menu_permission(v_menu_key, 'consult');
        v_can_create := v_can_create AND public.medsync_has_menu_permission(v_menu_key, 'create');
        v_can_edit := v_can_edit AND public.medsync_has_menu_permission(v_menu_key, 'edit');
        v_can_delete := v_can_delete AND public.medsync_has_menu_permission(v_menu_key, 'delete');
        v_can_admin := v_can_admin AND public.medsync_has_menu_permission(v_menu_key, 'admin');
      END IF;

      INSERT INTO public.user_menu_permissions (
        organization_id, user_profile_id, menu_key,
        can_view, can_consult, can_create, can_edit, can_delete, can_admin,
        is_custom_override, updated_by
      )
      VALUES (
        v_target.organization_id, v_target.id, v_menu_key,
        v_can_view, v_can_consult, v_can_create, v_can_edit, v_can_delete, v_can_admin,
        true, COALESCE(v_actor.id, v_target.id)
      )
      ON CONFLICT (user_profile_id, menu_key) DO UPDATE SET
        can_view = EXCLUDED.can_view,
        can_consult = EXCLUDED.can_consult,
        can_create = EXCLUDED.can_create,
        can_edit = EXCLUDED.can_edit,
        can_delete = EXCLUDED.can_delete,
        can_admin = EXCLUDED.can_admin,
        is_custom_override = true,
        updated_by = COALESCE(v_actor.id, v_target.id),
        updated_at = now();
    END LOOP;
  END IF;

  INSERT INTO public.audit_logs (
    organization_id, user_id, user_role, action, entity, entity_id, details
  )
  VALUES (
    v_target.organization_id,
    COALESCE(v_actor.user_id, auth.uid()),
    COALESCE(v_actor.role_code, 'super_admin'),
    'change_permission',
    'user_profiles',
    v_target.id,
    jsonb_build_object(
      'actor_profile_id', v_actor.id,
      'actor_name', COALESCE(v_actor.full_name, 'Super Administrador SaaS'),
      'target_profile_id', v_target.id,
      'target_email', v_target.email,
      'is_self_edit', (v_actor.id IS NOT NULL AND v_actor.id = v_target.id),
      'previous_role', v_target.role_code,
      'new_role', p_role_code,
      'previous_additional_roles', to_jsonb(v_prev_additional_roles),
      'new_additional_roles', to_jsonb(v_clean_additional_roles),
      'previous_active', v_target.is_active,
      'new_active', v_next_is_active,
      'authorized_branch_ids', p_authorized_branch_ids,
      'updated_at', now()
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'profile_id', v_target.id,
    'role_code', p_role_code,
    'additional_roles', to_jsonb(v_clean_additional_roles)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_save_user_rbac(
  UUID, TEXT, TEXT, TEXT, UUID, BOOLEAN, UUID[], JSONB, TEXT[]
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_save_user_rbac(
  UUID, TEXT, TEXT, TEXT, UUID, BOOLEAN, UUID[], JSONB, TEXT[]
) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 7. RPC: medsync_save_role_permissions (recognize accumulated clinic_admin)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.medsync_save_role_permissions(
  p_organization_id UUID,
  p_role_code TEXT,
  p_permissions JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor RECORD;
  v_is_platform_admin BOOLEAN := public.medsync_is_saas_platform_admin();
  v_actor_is_super_admin BOOLEAN := false;
  v_actor_is_clinic_admin BOOLEAN := false;
  v_item JSONB;
  v_menu_key TEXT;
  v_can_view BOOLEAN;
  v_can_consult BOOLEAN;
  v_can_create BOOLEAN;
  v_can_edit BOOLEAN;
  v_can_delete BOOLEAN;
  v_can_admin BOOLEAN;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.';
  END IF;

  IF p_organization_id IS NULL THEN
    RAISE EXCEPTION 'Organização obrigatória para configurar permissões de papel.';
  END IF;

  SELECT *
    INTO v_actor
    FROM public.user_profiles
   WHERE user_id = auth.uid()
     AND is_active = true
     AND organization_id = p_organization_id
   LIMIT 1;

  v_actor_is_super_admin := v_is_platform_admin OR COALESCE(v_actor.role_code, '') = 'super_admin';

  IF v_actor.id IS NOT NULL THEN
    v_actor_is_clinic_admin := (
      v_actor.role_code = 'clinic_admin'
      OR EXISTS (
        SELECT 1
          FROM public.user_profile_roles upr
         WHERE upr.user_profile_id = v_actor.id
           AND upr.organization_id = p_organization_id
           AND upr.role_code = 'clinic_admin'
      )
    );
  END IF;

  IF NOT v_is_platform_admin THEN
    IF v_actor.id IS NULL THEN
      RAISE EXCEPTION 'Isolamento multi-tenant: não é permitido alterar papéis de outra organização.';
    END IF;

    IF NOT (
      v_actor_is_super_admin
      OR v_actor_is_clinic_admin
      OR public.medsync_has_menu_permission('users', 'admin')
    ) THEN
      RAISE EXCEPTION 'Permissão insuficiente para configurar papéis da organização.';
    END IF;

    IF NOT v_actor_is_super_admin AND p_role_code = 'super_admin' THEN
      RAISE EXCEPTION 'O modelo de permissões do papel super_admin não pode ser alterado por administradores de clínica.';
    END IF;
  END IF;

  IF p_permissions IS NOT NULL AND jsonb_typeof(p_permissions) = 'array' THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_permissions) LOOP
      v_menu_key := v_item->>'menuKey';
      IF v_menu_key IS NULL OR trim(v_menu_key) = '' THEN
        CONTINUE;
      END IF;

      v_can_view := COALESCE((v_item->>'canView')::boolean, false);
      v_can_consult := COALESCE((v_item->>'canConsult')::boolean, false);
      v_can_create := COALESCE((v_item->>'canCreate')::boolean, false);
      v_can_edit := COALESCE((v_item->>'canEdit')::boolean, false);
      v_can_delete := COALESCE((v_item->>'canDelete')::boolean, false);
      v_can_admin := COALESCE((v_item->>'canAdmin')::boolean, false);

      IF NOT v_actor_is_super_admin AND NOT v_actor_is_clinic_admin THEN
        v_can_view := v_can_view AND public.medsync_has_menu_permission(v_menu_key, 'view');
        v_can_consult := v_can_consult AND public.medsync_has_menu_permission(v_menu_key, 'consult');
        v_can_create := v_can_create AND public.medsync_has_menu_permission(v_menu_key, 'create');
        v_can_edit := v_can_edit AND public.medsync_has_menu_permission(v_menu_key, 'edit');
        v_can_delete := v_can_delete AND public.medsync_has_menu_permission(v_menu_key, 'delete');
        v_can_admin := v_can_admin AND public.medsync_has_menu_permission(v_menu_key, 'admin');
      END IF;

      INSERT INTO public.role_permissions (
        organization_id, role_code, menu_key,
        can_view, can_consult, can_create, can_edit, can_delete, can_admin
      )
      VALUES (
        p_organization_id, p_role_code, v_menu_key,
        v_can_view, v_can_consult, v_can_create, v_can_edit, v_can_delete, v_can_admin
      )
      ON CONFLICT (
        COALESCE(organization_id, '00000000-0000-0000-0000-000000000000'::uuid),
        role_code,
        menu_key
      ) DO UPDATE SET
        can_view = EXCLUDED.can_view,
        can_consult = EXCLUDED.can_consult,
        can_create = EXCLUDED.can_create,
        can_edit = EXCLUDED.can_edit,
        can_delete = EXCLUDED.can_delete,
        can_admin = EXCLUDED.can_admin,
        updated_at = now();
    END LOOP;
  END IF;

  INSERT INTO public.audit_logs (
    organization_id, user_id, user_role, action, entity, details
  )
  VALUES (
    p_organization_id,
    COALESCE(v_actor.user_id, auth.uid()),
    COALESCE(v_actor.role_code, 'super_admin'),
    'change_role_template',
    'role_permissions',
    jsonb_build_object(
      'actor_profile_id', v_actor.id,
      'actor_name', COALESCE(v_actor.full_name, 'Super Administrador SaaS'),
      'role_code', p_role_code,
      'updated_at', now()
    )
  );

  RETURN jsonb_build_object('success', true, 'role_code', p_role_code);
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_save_role_permissions(UUID, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_save_role_permissions(UUID, TEXT, JSONB) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 8. RPC: medsync_get_my_session_context (include additional_roles)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.medsync_get_my_session_context(
  p_organization_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_platform_admin BOOLEAN := false;
  v_available_orgs JSONB := '[]'::jsonb;
  v_clinic_count INTEGER := 0;
  v_selected_org_id UUID := NULL;
  v_profile public.user_profiles%ROWTYPE;
  v_org public.organizations%ROWTYPE;
  v_clinic public.clinics%ROWTYPE;
  v_has_clinic BOOLEAN := false;
  v_branches JSONB := '[]'::jsonb;
  v_authorized_branch_ids JSONB := '[]'::jsonb;
  v_role_perms JSONB := '[]'::jsonb;
  v_user_perms JSONB := '[]'::jsonb;
  v_additional_roles JSONB := '[]'::jsonb;
  v_has_clinic_admin BOOLEAN := false;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'authenticated', false,
      'profile_found', false,
      'is_platform_super_admin', false,
      'requires_organization_selection', false,
      'no_clinic_linked', false,
      'organization_access_denied', false,
      'available_organizations', '[]'::jsonb
    );
  END IF;

  v_is_platform_admin := public.medsync_is_saas_platform_admin();
  v_available_orgs := public.medsync_list_my_organizations();
  v_clinic_count := COALESCE(jsonb_array_length(v_available_orgs), 0);

  IF p_organization_id IS NOT NULL THEN
    SELECT *
      INTO v_profile
      FROM public.user_profiles up
     WHERE up.user_id = v_uid
       AND up.organization_id = p_organization_id
       AND up.is_active = true
     LIMIT 1;

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'authenticated', true,
        'profile_found', false,
        'is_platform_super_admin', v_is_platform_admin,
        'organization_access_denied', true,
        'error', 'ORG_ACCESS_DENIED: Seu usuário não possui vínculo ativo nesta clínica.',
        'requires_organization_selection', (v_clinic_count > 1),
        'no_clinic_linked', (v_clinic_count = 0 AND NOT v_is_platform_admin),
        'available_organizations', v_available_orgs
      );
    END IF;

    INSERT INTO public.user_active_organizations (user_id, organization_id, updated_at)
    VALUES (v_uid, p_organization_id, now())
    ON CONFLICT (user_id) DO UPDATE
      SET organization_id = EXCLUDED.organization_id,
          updated_at = now();
  ELSE
    SELECT uao.organization_id
      INTO v_selected_org_id
      FROM public.user_active_organizations uao
      JOIN public.user_profiles up
        ON up.user_id = uao.user_id
       AND up.organization_id = uao.organization_id
     WHERE uao.user_id = v_uid
       AND up.is_active = true
     LIMIT 1;

    IF v_selected_org_id IS NOT NULL THEN
      SELECT *
        INTO v_profile
        FROM public.user_profiles up
       WHERE up.user_id = v_uid
         AND up.organization_id = v_selected_org_id
         AND up.is_active = true
       LIMIT 1;
    ELSIF v_clinic_count = 1 THEN
      SELECT *
        INTO v_profile
        FROM public.user_profiles up
       WHERE up.user_id = v_uid
         AND up.organization_id IS NOT NULL
         AND up.is_active = true
       LIMIT 1;

      IF FOUND THEN
        INSERT INTO public.user_active_organizations (user_id, organization_id, updated_at)
        VALUES (v_uid, v_profile.organization_id, now())
        ON CONFLICT (user_id) DO UPDATE
          SET organization_id = EXCLUDED.organization_id,
              updated_at = now();
      END IF;
    ELSIF v_clinic_count > 1 THEN
      IF v_is_platform_admin THEN
        SELECT *
          INTO v_profile
          FROM public.user_profiles up
         WHERE up.user_id = v_uid
           AND up.organization_id IS NULL
           AND up.role_code = 'super_admin'
           AND up.is_active = true
         LIMIT 1;
      ELSE
        RETURN jsonb_build_object(
          'authenticated', true,
          'profile_found', false,
          'is_platform_super_admin', false,
          'requires_organization_selection', true,
          'no_clinic_linked', false,
          'organization_access_denied', false,
          'available_organizations', v_available_orgs
        );
      END IF;
    ELSE
      IF v_is_platform_admin THEN
        SELECT *
          INTO v_profile
          FROM public.user_profiles up
         WHERE up.user_id = v_uid
           AND up.organization_id IS NULL
           AND up.role_code = 'super_admin'
           AND up.is_active = true
         LIMIT 1;
      ELSE
        RETURN jsonb_build_object(
          'authenticated', true,
          'profile_found', false,
          'is_platform_super_admin', false,
          'requires_organization_selection', false,
          'no_clinic_linked', true,
          'organization_access_denied', false,
          'available_organizations', '[]'::jsonb
        );
      END IF;
    END IF;
  END IF;

  IF v_profile.id IS NULL THEN
    RETURN jsonb_build_object(
      'authenticated', true,
      'profile_found', false,
      'is_platform_super_admin', v_is_platform_admin,
      'requires_organization_selection', (v_clinic_count > 1),
      'no_clinic_linked', (v_clinic_count = 0 AND NOT v_is_platform_admin),
      'organization_access_denied', false,
      'available_organizations', v_available_orgs
    );
  END IF;

  IF v_profile.organization_id IS NULL AND v_is_platform_admin THEN
    RETURN jsonb_build_object(
      'authenticated', true,
      'profile_found', true,
      'is_platform_super_admin', true,
      'requires_organization_selection', (v_clinic_count > 1),
      'no_clinic_linked', false,
      'organization_access_denied', false,
      'available_organizations', v_available_orgs,
      'profile', to_jsonb(v_profile),
      'additional_roles', '[]'::jsonb,
      'organization', NULL,
      'clinic', NULL,
      'branches', '[]'::jsonb,
      'authorized_branch_ids', '[]'::jsonb,
      'role_permissions', '[]'::jsonb,
      'user_permissions', '[]'::jsonb
    );
  END IF;

  PERFORM public.medsync_sync_expired_trials();

  SELECT *
    INTO v_org
    FROM public.organizations
   WHERE id = v_profile.organization_id
   LIMIT 1;

  SELECT *
    INTO v_clinic
    FROM public.clinics
   WHERE organization_id = v_profile.organization_id
   ORDER BY created_at ASC
   LIMIT 1;
  v_has_clinic := FOUND;

  SELECT COALESCE(jsonb_agg(upr.role_code ORDER BY upr.role_code), '[]'::jsonb)
    INTO v_additional_roles
    FROM public.user_profile_roles upr
   WHERE upr.user_profile_id = v_profile.id
     AND upr.organization_id = v_profile.organization_id
     AND upr.role_code <> v_profile.role_code
     AND upr.role_code <> 'super_admin';

  v_has_clinic_admin := (
    v_profile.role_code IN ('super_admin', 'clinic_admin')
    OR EXISTS (
      SELECT 1
        FROM public.user_profile_roles upr
       WHERE upr.user_profile_id = v_profile.id
         AND upr.organization_id = v_profile.organization_id
         AND upr.role_code = 'clinic_admin'
    )
  );

  SELECT COALESCE(jsonb_agg(to_jsonb(b) ORDER BY b.is_headquarters DESC, b.name ASC), '[]'::jsonb)
    INTO v_branches
    FROM public.branches b
   WHERE b.organization_id = v_profile.organization_id
     AND b.is_active = true;

  IF v_has_clinic_admin THEN
    SELECT COALESCE(jsonb_agg(b.id ORDER BY b.is_headquarters DESC, b.name ASC), '[]'::jsonb)
      INTO v_authorized_branch_ids
      FROM public.branches b
     WHERE b.organization_id = v_profile.organization_id
       AND b.is_active = true;
  ELSE
    SELECT COALESCE(jsonb_agg(uba.branch_id), '[]'::jsonb)
      INTO v_authorized_branch_ids
      FROM public.user_branch_access uba
     WHERE uba.user_profile_id = v_profile.id;
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(rp.*)), '[]'::jsonb)
    INTO v_role_perms
    FROM public.role_permissions rp
   WHERE rp.organization_id IS NULL
      OR rp.organization_id = v_profile.organization_id;

  SELECT COALESCE(jsonb_agg(to_jsonb(ump.*)), '[]'::jsonb)
    INTO v_user_perms
    FROM public.user_menu_permissions ump
   WHERE ump.user_profile_id = v_profile.id;

  RETURN jsonb_build_object(
    'authenticated', true,
    'profile_found', true,
    'is_platform_super_admin', v_is_platform_admin,
    'requires_organization_selection', false,
    'no_clinic_linked', false,
    'organization_access_denied', false,
    'available_organizations', v_available_orgs,
    'profile', to_jsonb(v_profile),
    'additional_roles', v_additional_roles,
    'organization', to_jsonb(v_org),
    'clinic', CASE WHEN v_has_clinic THEN to_jsonb(v_clinic) ELSE NULL END,
    'branches', v_branches,
    'authorized_branch_ids', v_authorized_branch_ids,
    'role_permissions', v_role_perms,
    'user_permissions', v_user_perms
  );
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_get_my_session_context(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_get_my_session_context(UUID) TO authenticated, service_role;
