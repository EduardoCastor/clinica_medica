-- =============================================================================
-- MedSync SaaS - Reestruturação Multi-Tenant, Login Central e Isolamento Visual
-- =============================================================================
-- Objetivos:
-- 1) Permitir que um mesmo usuário autenticado (auth.users) possua vínculos ativos
--    em 1 ou mais clínicas (organizations) com papéis e permissões independentes.
-- 2) Rastrear explicitamente a clínica ativa da sessão (user_active_organizations)
--    para que funções RLS/RBAC e Edge Functions operem de forma determinística
--    sem vazamento entre organizações.
-- 3) Prover RPCs seguras para listar clínicas autorizadas do usuário, selecionar a
--    clínica ativa e retornar o contexto completo (incluindo dados reais da tabela
--    public.clinics), bloqueando tentativas de acesso cruzado (ORG_ACCESS_DENIED).
-- 4) Preservar 100% os dados existentes da Clínica Dr. Newton Mureb e demais clientes.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Evolução da tabela public.user_profiles para suportar múltiplos vínculos
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_con RECORD;
BEGIN
  FOR v_con IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'user_profiles'
      AND con.contype = 'u'
      AND array_length(con.conkey, 1) = 1
      AND EXISTS (
        SELECT 1
        FROM pg_attribute att
        WHERE att.attrelid = rel.oid
          AND att.attnum = con.conkey[1]
          AND att.attname = 'user_id'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.user_profiles DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;
END
$$;

-- Remove eventual índice único isolado em (user_id) criado fora de constraint
DROP INDEX IF EXISTS public.user_profiles_user_id_key;
DROP INDEX IF EXISTS public.uq_user_profiles_user_id;

-- Garante unicidade de (user_id, organization_id) para vínculos em clínicas
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_profiles_user_org
  ON public.user_profiles (user_id, organization_id)
  WHERE user_id IS NOT NULL AND organization_id IS NOT NULL;

-- Garante unicidade do perfil de Super Admin de plataforma (organization_id IS NULL)
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_profiles_platform_super_admin_uid
  ON public.user_profiles (user_id)
  WHERE user_id IS NOT NULL AND organization_id IS NULL;

-- ---------------------------------------------------------------------------
-- 2. Seleção explícita de organização ativa por usuário autenticado
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_active_organizations (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_active_organizations_org
  ON public.user_active_organizations (organization_id);

ALTER TABLE public.user_active_organizations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_active_orgs_select_own ON public.user_active_organizations;
CREATE POLICY user_active_orgs_select_own
  ON public.user_active_organizations
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

REVOKE ALL ON TABLE public.user_active_organizations FROM anon;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.user_active_organizations FROM authenticated;
GRANT SELECT ON TABLE public.user_active_organizations TO authenticated;
GRANT ALL ON TABLE public.user_active_organizations TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Helpers determinísticos para resolução de perfil e organização ativa
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.medsync_resolve_active_clinic_profile_id()
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_profile_id UUID;
  v_clinic_count INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NULL;
  END IF;

  -- 1) Organização explicitamente selecionada para a sessão atual
  SELECT up.id
    INTO v_profile_id
    FROM public.user_active_organizations uao
    JOIN public.user_profiles up
      ON up.user_id = uao.user_id
     AND up.organization_id = uao.organization_id
   WHERE uao.user_id = v_uid
     AND up.is_active = true
     AND up.organization_id IS NOT NULL
   LIMIT 1;

  IF v_profile_id IS NOT NULL THEN
    RETURN v_profile_id;
  END IF;

  -- 2) Se o usuário possui exatamente 1 vínculo ativo em clínica, resolve automaticamente
  SELECT COUNT(*)
    INTO v_clinic_count
    FROM public.user_profiles up
   WHERE up.user_id = v_uid
     AND up.is_active = true
     AND up.organization_id IS NOT NULL;

  IF v_clinic_count = 1 THEN
    SELECT up.id
      INTO v_profile_id
      FROM public.user_profiles up
     WHERE up.user_id = v_uid
       AND up.is_active = true
       AND up.organization_id IS NOT NULL
     LIMIT 1;
    RETURN v_profile_id;
  END IF;

  -- 3) Caso seja Super Admin de plataforma (sem organização ativa selecionada)
  SELECT up.id
    INTO v_profile_id
    FROM public.user_profiles up
   WHERE up.user_id = v_uid
     AND up.organization_id IS NULL
     AND up.role_code = 'super_admin'
     AND up.is_active = true
   LIMIT 1;

  RETURN v_profile_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.medsync_current_user_profile_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.medsync_resolve_active_clinic_profile_id();
$$;

CREATE OR REPLACE FUNCTION public.medsync_current_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT up.role_code::text
  FROM public.user_profiles up
  WHERE up.id = public.medsync_resolve_active_clinic_profile_id()
    AND up.is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.medsync_current_org_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT up.organization_id
  FROM public.user_profiles up
  WHERE up.id = public.medsync_resolve_active_clinic_profile_id()
    AND up.is_active = true
  LIMIT 1;
$$;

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

  IF public.medsync_is_saas_platform_admin() THEN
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

  -- Se já existe organização ativa selecionada, exige coincidência estrita para evitar mistura de tenants
  SELECT uao.organization_id
    INTO v_active_org_id
    FROM public.user_active_organizations uao
   WHERE uao.user_id = v_uid
   LIMIT 1;

  IF v_active_org_id IS NOT NULL THEN
    RETURN v_active_org_id = target_org_id;
  END IF;

  -- Sem seleção explícita, só autoriza se o usuário tiver vínculo único naquela clínica
  RETURN (
    SELECT COUNT(*) = 1
    FROM public.user_profiles up
    WHERE up.user_id = v_uid
      AND up.organization_id IS NOT NULL
      AND up.is_active = true
  );
END;
$$;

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
    IF p_menu_key IN ('dashboard', 'users', 'settings', 'appointments', 'patients', 'communication', 'website_builder', 'financial') THEN
      RETURN true;
    END IF;
    IF p_menu_key = 'medical_records' AND p_action IN ('view', 'consult', 'admin') THEN
      RETURN true;
    END IF;
  END IF;

  -- 1. Verificar exceção individual explícita do usuário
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

  -- 2. Verificar permissão padrão do papel (override da organização -> padrão global)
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

-- Atualiza proteção anti-escalação de privilégio considerando a organização do registro alvo
CREATE OR REPLACE FUNCTION public.protect_user_profile_privilege_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_role TEXT;
  v_actor_org UUID;
  v_actor_profile_id UUID;
  v_jwt_role TEXT;
  v_target_org UUID := COALESCE(NEW.organization_id, OLD.organization_id);
BEGIN
  v_jwt_role := COALESCE(auth.role(), '');

  IF v_jwt_role = 'service_role' OR current_user IN ('postgres', 'supabase_admin') THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória para alterar perfis de usuário.';
  END IF;

  IF public.medsync_is_saas_platform_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.organization_id IS NULL THEN
    RAISE EXCEPTION 'Elevação de privilégio bloqueada: apenas o Super Administrador autorizado pode gerenciar perfis da plataforma.';
  END IF;

  SELECT id, organization_id, role_code::text
    INTO v_actor_profile_id, v_actor_org, v_actor_role
    FROM public.user_profiles
   WHERE user_id = auth.uid()
     AND is_active = true
     AND organization_id = v_target_org
   LIMIT 1;

  IF v_actor_profile_id IS NULL THEN
    RAISE EXCEPTION 'Isolamento multi-tenant: perfil autenticado sem vínculo ativo na organização alvo.';
  END IF;

  IF NEW.organization_id <> v_actor_org THEN
    RAISE EXCEPTION 'Isolamento multi-tenant: operação restrita à organização autorizada.';
  END IF;

  IF NEW.role_code = 'super_admin' AND v_actor_role <> 'super_admin' THEN
    RAISE EXCEPTION 'Elevação de privilégio bloqueada: apenas super_admin pode atribuir papel super_admin.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.organization_id <> v_actor_org THEN
      RAISE EXCEPTION 'Isolamento multi-tenant: alteração não permitida fora da própria organização.';
    END IF;

    IF OLD.user_id = auth.uid() AND v_actor_role <> 'super_admin' THEN
      IF NEW.role_code IS DISTINCT FROM OLD.role_code
         OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
         OR NEW.is_active IS DISTINCT FROM OLD.is_active
         OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
        RAISE EXCEPTION 'Segurança RBAC: usuário não pode alterar seu próprio papel, organização ou status.';
      END IF;
    END IF;

    IF v_actor_role <> 'super_admin' AND OLD.role_code = 'super_admin' THEN
      RAISE EXCEPTION 'Acesso negado: apenas super_admin pode modificar o Super Administrador.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Atualiza RPCs de RBAC mantendo assinatura canônica (8 params) e resolvendo o ator na organização alvo
CREATE OR REPLACE FUNCTION public.medsync_save_user_rbac(
  p_target_profile_id UUID,
  p_full_name TEXT,
  p_phone TEXT,
  p_role_code TEXT,
  p_default_branch_id UUID,
  p_is_active BOOLEAN,
  p_authorized_branch_ids UUID[],
  p_menu_permissions JSONB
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

  IF NOT v_is_platform_admin THEN
    IF v_actor.id IS NULL THEN
      RAISE EXCEPTION 'Isolamento multi-tenant: não é permitido alterar usuários de outra organização.';
    END IF;

    IF NOT (
      v_actor.role_code IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('users', 'edit')
      OR public.medsync_has_menu_permission('users', 'admin')
    ) THEN
      RAISE EXCEPTION 'Permissão insuficiente para alterar usuários e permissões.';
    END IF;

    IF v_actor.role_code <> 'super_admin' THEN
      IF v_target.role_code = 'super_admin' OR p_role_code = 'super_admin' THEN
        RAISE EXCEPTION 'Elevação de privilégio bloqueada: papel super_admin é exclusivo da administração geral.';
      END IF;
      IF v_target.id = v_actor.id AND (p_role_code IS DISTINCT FROM v_target.role_code OR p_is_active IS DISTINCT FROM v_target.is_active) THEN
        RAISE EXCEPTION 'Não é permitido alterar o próprio papel ou status por esta operação.';
      END IF;
      IF v_actor.role_code = 'branch_admin' AND p_role_code IN ('clinic_admin', 'branch_admin') AND p_role_code IS DISTINCT FROM v_target.role_code THEN
        RAISE EXCEPTION 'Administrador de filial não pode promover usuários para administrador.';
      END IF;
    END IF;
  END IF;

  IF v_target.role_code = 'super_admin' AND p_role_code <> 'super_admin' THEN
    RAISE EXCEPTION 'Não é permitido remover o papel super_admin do administrador principal.';
  END IF;

  UPDATE public.user_profiles
     SET full_name = COALESCE(NULLIF(trim(p_full_name), ''), full_name),
         phone = NULLIF(trim(COALESCE(p_phone, '')), ''),
         role_code = p_role_code,
         default_branch_id = p_default_branch_id,
         is_active = COALESCE(p_is_active, is_active),
         updated_at = now()
   WHERE id = v_target.id;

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

      IF NOT v_is_platform_admin AND COALESCE(v_actor.role_code, '') <> 'super_admin' THEN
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
      'previous_role', v_target.role_code,
      'new_role', p_role_code,
      'previous_active', v_target.is_active,
      'new_active', p_is_active,
      'authorized_branch_ids', p_authorized_branch_ids,
      'updated_at', now()
    )
  );

  RETURN jsonb_build_object('success', true, 'profile_id', v_target.id);
END;
$$;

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

  IF NOT v_is_platform_admin THEN
    IF v_actor.id IS NULL THEN
      RAISE EXCEPTION 'Isolamento multi-tenant: não é permitido alterar papéis de outra organização.';
    END IF;

    IF NOT (
      v_actor.role_code IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('users', 'admin')
    ) THEN
      RAISE EXCEPTION 'Permissão insuficiente para configurar papéis da organização.';
    END IF;

    IF v_actor.role_code <> 'super_admin' AND p_role_code = 'super_admin' THEN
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

      IF NOT v_is_platform_admin AND COALESCE(v_actor.role_code, '') <> 'super_admin' THEN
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

  RETURN jsonb_build_object('success', true, 'organization_id', p_organization_id, 'role_code', p_role_code);
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. RPCs Centrais de Multi-Tenancy (Listar, Selecionar e Sessão Completa)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.medsync_list_my_organizations()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_orgs JSONB := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'organization_id', o.id,
        'organization_name', o.name,
        'slug', o.slug,
        'status', o.status,
        'license_status', o.license_status,
        'billing_cycle', o.billing_cycle,
        'trial_ends_at', o.trial_ends_at,
        'subscription_renews_at', o.subscription_renews_at,
        'clinic_id', c.id,
        'clinic_name', COALESCE(NULLIF(trim(c.trade_name), ''), NULLIF(trim(c.legal_name), ''), o.name),
        'clinic_legal_name', c.legal_name,
        'clinic_logo_url', c.logo_url,
        'profile_id', up.id,
        'profile_name', up.full_name,
        'role_code', up.role_code
      )
      ORDER BY COALESCE(NULLIF(trim(c.trade_name), ''), o.name) ASC
    ),
    '[]'::jsonb
  )
  INTO v_orgs
  FROM public.user_profiles up
  JOIN public.organizations o
    ON o.id = up.organization_id
  LEFT JOIN LATERAL (
    SELECT cl.id, cl.trade_name, cl.legal_name, cl.logo_url
    FROM public.clinics cl
    WHERE cl.organization_id = o.id
    ORDER BY cl.created_at ASC
    LIMIT 1
  ) c ON true
  WHERE up.user_id = v_uid
    AND up.is_active = true
    AND up.organization_id IS NOT NULL;

  RETURN v_orgs;
END;
$$;

CREATE OR REPLACE FUNCTION public.medsync_set_active_organization(p_organization_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_profile_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Sessão autenticada obrigatória.';
  END IF;

  IF p_organization_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_INPUT: Informe a organização de destino.';
  END IF;

  SELECT up.id
    INTO v_profile_id
    FROM public.user_profiles up
    JOIN public.organizations o ON o.id = up.organization_id
   WHERE up.user_id = v_uid
     AND up.organization_id = p_organization_id
     AND up.is_active = true
   LIMIT 1;

  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'ORG_ACCESS_DENIED: Seu usuário não possui vínculo ativo com esta clínica.';
  END IF;

  INSERT INTO public.user_active_organizations (user_id, organization_id, updated_at)
  VALUES (v_uid, p_organization_id, now())
  ON CONFLICT (user_id) DO UPDATE
    SET organization_id = EXCLUDED.organization_id,
        updated_at = now();

  RETURN jsonb_build_object(
    'success', true,
    'organization_id', p_organization_id,
    'profile_id', v_profile_id
  );
END;
$$;

-- Remove assinatura anterior de 0 argumentos para evitar ambiguidade com DEFAULT NULL
DROP FUNCTION IF EXISTS public.medsync_get_my_session_context();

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

  -- Caso 1: caller especificou explicitamente a organização de destino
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
    -- Caso 2: sem parâmetro explícito -> verifica seleção prévia em user_active_organizations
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
      -- 0 clínicas vinculadas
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

  -- Perfil de Super Admin da plataforma (sem organização de clínica vinculada)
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
      'organization', NULL,
      'clinic', NULL,
      'branches', '[]'::jsonb,
      'authorized_branch_ids', '[]'::jsonb,
      'role_permissions', '[]'::jsonb,
      'user_permissions', '[]'::jsonb
    );
  END IF;

  -- Sincroniza eventual expiração de trial de forma segura para a organização ativa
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

  SELECT COALESCE(jsonb_agg(to_jsonb(b) ORDER BY b.is_headquarters DESC, b.name ASC), '[]'::jsonb)
    INTO v_branches
    FROM public.branches b
   WHERE b.organization_id = v_profile.organization_id
     AND b.is_active = true;

  IF v_profile.role_code IN ('super_admin', 'clinic_admin') THEN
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

  -- Mantém o formato array esperado por buildRoleTemplatesFromRows() e mapUserPermissionsRows()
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
    'organization', to_jsonb(v_org),
    'clinic', CASE WHEN v_has_clinic THEN to_jsonb(v_clinic) ELSE NULL END,
    'branches', v_branches,
    'authorized_branch_ids', v_authorized_branch_ids,
    'role_permissions', v_role_perms,
    'user_permissions', v_user_perms
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Permissões explícitas (Princípio do menor privilégio)
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.medsync_resolve_active_clinic_profile_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_resolve_active_clinic_profile_id() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.medsync_current_user_profile_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_current_user_profile_id() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.medsync_current_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_current_role() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.medsync_current_org_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_current_org_id() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.medsync_can_access_org(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_can_access_org(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.medsync_has_menu_permission(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_has_menu_permission(TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.medsync_save_user_rbac(UUID, TEXT, TEXT, TEXT, UUID, BOOLEAN, UUID[], JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_save_user_rbac(UUID, TEXT, TEXT, TEXT, UUID, BOOLEAN, UUID[], JSONB) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.medsync_save_role_permissions(UUID, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_save_role_permissions(UUID, TEXT, JSONB) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.medsync_list_my_organizations() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_list_my_organizations() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.medsync_set_active_organization(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_set_active_organization(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.medsync_get_my_session_context(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_get_my_session_context(UUID) TO authenticated, service_role;
