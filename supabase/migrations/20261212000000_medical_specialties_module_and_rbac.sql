-- =============================================================================
-- NexClin SaaS — Módulo de Especialidades Médicas, Catálogo Padrão Brasileiro,
-- Abrangência por Filiais, Vínculo N:N com Profissionais e Integração Opcional
-- com Procedimentos/Serviços
-- Migration: 20261212000000_medical_specialties_module_and_rbac.sql
-- =============================================================================
-- Garantias 100% incrementais e não-destrutivas:
-- - NÃO executa DROP TABLE, DROP COLUMN, TRUNCATE ou DELETE em massa.
-- - Preserva integralmente os dados históricos de organizações, filiais,
--   profissionais, procedimentos, agendamentos e Clínica Dr. Newton Mureb.
-- - Torna `organization_id` nullable em `public.specialties` exclusivamente
--   para suportar o catálogo padrão global (`is_global_catalog = true`),
--   mantendo isolamento estrito por `organization_id` e `branch_scope` para
--   especialidades personalizadas de cada clínica.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Evolução incremental de public.specialties
-- -----------------------------------------------------------------------------
ALTER TABLE public.specialties
  ALTER COLUMN organization_id DROP NOT NULL;

ALTER TABLE public.specialties
  ADD COLUMN IF NOT EXISTS code VARCHAR(40),
  ADD COLUMN IF NOT EXISTS category VARCHAR(80),
  ADD COLUMN IF NOT EXISTS classification VARCHAR(40) NOT NULL DEFAULT 'specialty',
  ADD COLUMN IF NOT EXISTS is_global_catalog BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS branch_scope VARCHAR(20) NOT NULL DEFAULT 'all_branches',
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_specialties_classification'
      AND conrelid = 'public.specialties'::regclass
  ) THEN
    ALTER TABLE public.specialties
      ADD CONSTRAINT chk_specialties_classification
      CHECK (classification IN ('specialty', 'practice_area', 'custom'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_specialties_branch_scope'
      AND conrelid = 'public.specialties'::regclass
  ) THEN
    ALTER TABLE public.specialties
      ADD CONSTRAINT chk_specialties_branch_scope
      CHECK (branch_scope IN ('all_branches', 'specific_branches'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_specialties_global_owner_consistency'
      AND conrelid = 'public.specialties'::regclass
  ) THEN
    ALTER TABLE public.specialties
      ADD CONSTRAINT chk_specialties_global_owner_consistency
      CHECK (
        (is_global_catalog = true AND organization_id IS NULL AND branch_scope = 'all_branches')
        OR (is_global_catalog = false AND organization_id IS NOT NULL)
      );
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS trg_specialties_updated_at ON public.specialties;
CREATE TRIGGER trg_specialties_updated_at
  BEFORE UPDATE ON public.specialties
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_set_updated_at();

CREATE INDEX IF NOT EXISTS idx_specialties_global_active_name
  ON public.specialties (is_global_catalog, is_active, name)
  WHERE is_global_catalog = true;

CREATE INDEX IF NOT EXISTS idx_specialties_org_active_name
  ON public.specialties (organization_id, is_active, name)
  WHERE organization_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_specialties_global_catalog_name
  ON public.specialties (LOWER(TRIM(name)))
  WHERE is_global_catalog = true AND organization_id IS NULL;

-- Impedir duplicidade de nome personalizado na mesma clínica (case-insensitive)
-- sem alterar registros históricos pré-existentes.
CREATE OR REPLACE FUNCTION public.medsync_validate_specialty_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.name := TRIM(COALESCE(NEW.name, ''));
  IF LENGTH(NEW.name) < 2 THEN
    RAISE EXCEPTION 'SPECIALTY_NAME_INVALID: O nome da especialidade deve ter ao menos 2 caracteres.';
  END IF;

  IF NEW.is_global_catalog = true THEN
    NEW.organization_id := NULL;
    NEW.branch_scope := 'all_branches';
  ELSE
    IF NEW.organization_id IS NULL THEN
      RAISE EXCEPTION 'SPECIALTY_ORG_REQUIRED: Especialidades personalizadas devem estar vinculadas a uma organização.';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.specialties s
      WHERE s.organization_id = NEW.organization_id
        AND s.id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid)
        AND LOWER(TRIM(s.name)) = LOWER(NEW.name)
    ) THEN
      RAISE EXCEPTION 'SPECIALTY_DUPLICATE_NAME: Já existe uma especialidade com este nome nesta organização.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_specialties_validate_write ON public.specialties;
CREATE TRIGGER trg_specialties_validate_write
  BEFORE INSERT OR UPDATE ON public.specialties
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_validate_specialty_write();

-- -----------------------------------------------------------------------------
-- 2. Abrangência por Filiais (public.specialty_branches)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.specialty_branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  specialty_id UUID NOT NULL REFERENCES public.specialties(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (specialty_id, branch_id)
);

CREATE INDEX IF NOT EXISTS idx_specialty_branches_org_spec
  ON public.specialty_branches (organization_id, specialty_id);

CREATE INDEX IF NOT EXISTS idx_specialty_branches_org_branch
  ON public.specialty_branches (organization_id, branch_id);

CREATE OR REPLACE FUNCTION public.medsync_validate_specialty_branch()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_spec_org UUID;
  v_is_global BOOLEAN;
  v_branch_org UUID;
BEGIN
  SELECT organization_id, is_global_catalog
    INTO v_spec_org, v_is_global
    FROM public.specialties
   WHERE id = NEW.specialty_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SPECIALTY_NOT_FOUND: Especialidade não encontrada.';
  END IF;

  IF v_is_global = true OR v_spec_org IS NULL THEN
    RAISE EXCEPTION 'GLOBAL_CATALOG_BRANCH_FORBIDDEN: Especialidades do catálogo global são compartilhadas e não aceitam restrição por filial.';
  END IF;

  SELECT organization_id
    INTO v_branch_org
    FROM public.branches
   WHERE id = NEW.branch_id;

  IF NOT FOUND OR v_branch_org <> v_spec_org OR v_branch_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'CROSS_TENANT_FORBIDDEN: Filial e especialidade devem pertencer à mesma organização.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_specialty_branches_validate ON public.specialty_branches;
CREATE TRIGGER trg_specialty_branches_validate
  BEFORE INSERT OR UPDATE ON public.specialty_branches
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_validate_specialty_branch();

-- -----------------------------------------------------------------------------
-- 3. Relacionamento N:N Profissionais <-> Especialidades Médicas
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.professional_specialties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  professional_id UUID NOT NULL REFERENCES public.professionals(id) ON DELETE CASCADE,
  specialty_id UUID NOT NULL REFERENCES public.specialties(id) ON DELETE RESTRICT,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  branch_scope VARCHAR(20) NOT NULL DEFAULT 'inherit',
  branch_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  associated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  UNIQUE (professional_id, specialty_id)
);

CREATE INDEX IF NOT EXISTS idx_professional_specialties_org_prof
  ON public.professional_specialties (organization_id, professional_id);

CREATE INDEX IF NOT EXISTS idx_professional_specialties_org_spec
  ON public.professional_specialties (organization_id, specialty_id);

DROP TRIGGER IF EXISTS trg_professional_specialties_updated_at ON public.professional_specialties;
CREATE TRIGGER trg_professional_specialties_updated_at
  BEFORE UPDATE ON public.professional_specialties
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_set_updated_at();

CREATE OR REPLACE FUNCTION public.medsync_validate_professional_specialty()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_prof_org UUID;
  v_spec RECORD;
  v_has_branch_overlap BOOLEAN;
BEGIN
  SELECT organization_id
    INTO v_prof_org
    FROM public.professionals
   WHERE id = NEW.professional_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PROFESSIONAL_NOT_FOUND: Profissional não encontrado.';
  END IF;

  IF v_prof_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'CROSS_TENANT_FORBIDDEN: O profissional não pertence à organização informada.';
  END IF;

  SELECT id, organization_id, is_global_catalog, branch_scope, is_active
    INTO v_spec
    FROM public.specialties
   WHERE id = NEW.specialty_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SPECIALTY_NOT_FOUND: Especialidade não encontrada.';
  END IF;

  IF v_spec.is_global_catalog = false AND v_spec.organization_id IS DISTINCT FROM NEW.organization_id THEN
    RAISE EXCEPTION 'CROSS_TENANT_FORBIDDEN: Não é permitido vincular especialidade privada de outra organização.';
  END IF;

  -- Impedir novos vínculos com especialidades inativas (preservando vínculos históricos existentes)
  IF (TG_OP = 'INSERT' OR NEW.specialty_id IS DISTINCT FROM OLD.specialty_id)
     AND v_spec.is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'INACTIVE_SPECIALTY_FORBIDDEN: Especialidades inativas não podem receber novos vínculos.';
  END IF;

  -- Validar abrangência de filiais quando a especialidade é restrita a filiais específicas
  IF v_spec.is_global_catalog = false AND v_spec.branch_scope = 'specific_branches' THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.specialty_branches sb
      WHERE sb.specialty_id = NEW.specialty_id
        AND sb.organization_id = NEW.organization_id
        AND (
          EXISTS (
            SELECT 1
            FROM public.professional_branches pb
            WHERE pb.professional_id = NEW.professional_id
              AND pb.branch_id = sb.branch_id
          )
          OR sb.branch_id = ANY(COALESCE(NEW.branch_ids, '{}'::uuid[]))
        )
    )
    INTO v_has_branch_overlap;

    IF NOT v_has_branch_overlap THEN
      RAISE EXCEPTION 'BRANCH_SCOPE_MISMATCH: A especialidade selecionada está restrita a filiais nas quais o profissional não atua.';
    END IF;
  END IF;

  IF NEW.updated_by IS NULL AND auth.uid() IS NOT NULL THEN
    NEW.updated_by := public.medsync_resolve_active_clinic_profile_id();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_professional_specialties_validate ON public.professional_specialties;
CREATE TRIGGER trg_professional_specialties_validate
  BEFORE INSERT OR UPDATE ON public.professional_specialties
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_validate_professional_specialty();

-- Backfill seguro e idempotente dos profissionais já cadastrados que possuem specialty_id
INSERT INTO public.professional_specialties (
  organization_id,
  professional_id,
  specialty_id,
  is_primary,
  branch_scope
)
SELECT
  p.organization_id,
  p.id,
  p.specialty_id,
  true,
  'inherit'
FROM public.professionals p
JOIN public.specialties s ON s.id = p.specialty_id
WHERE p.specialty_id IS NOT NULL
  AND (s.is_global_catalog = true OR s.organization_id = p.organization_id)
  AND s.is_active = true
ON CONFLICT (professional_id, specialty_id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 4. Integração Opcional N:N Procedimentos/Serviços <-> Especialidades
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_specialties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  service_id UUID NOT NULL REFERENCES public.services(id) ON DELETE CASCADE,
  specialty_id UUID NOT NULL REFERENCES public.specialties(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (service_id, specialty_id)
);

CREATE INDEX IF NOT EXISTS idx_service_specialties_org_service
  ON public.service_specialties (organization_id, service_id);

CREATE INDEX IF NOT EXISTS idx_service_specialties_org_spec
  ON public.service_specialties (organization_id, specialty_id);

CREATE OR REPLACE FUNCTION public.medsync_validate_service_specialty()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_srv_org UUID;
  v_spec_org UUID;
  v_is_global BOOLEAN;
BEGIN
  SELECT organization_id INTO v_srv_org FROM public.services WHERE id = NEW.service_id;
  IF NOT FOUND OR v_srv_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'CROSS_TENANT_FORBIDDEN: Procedimento pertence a outra organização.';
  END IF;

  SELECT organization_id, is_global_catalog
    INTO v_spec_org, v_is_global
    FROM public.specialties
   WHERE id = NEW.specialty_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SPECIALTY_NOT_FOUND: Especialidade não encontrada.';
  END IF;

  IF v_is_global = false AND v_spec_org IS DISTINCT FROM NEW.organization_id THEN
    RAISE EXCEPTION 'CROSS_TENANT_FORBIDDEN: Especialidade pertence a outra organização.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_service_specialties_validate ON public.service_specialties;
CREATE TRIGGER trg_service_specialties_validate
  BEFORE INSERT OR UPDATE ON public.service_specialties
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_validate_service_specialty();

-- Backfill seguro de services.specialty_id existente, quando houver
INSERT INTO public.service_specialties (organization_id, service_id, specialty_id)
SELECT s.organization_id, s.id, s.specialty_id
FROM public.services s
JOIN public.specialties sp ON sp.id = s.specialty_id
WHERE s.specialty_id IS NOT NULL
  AND (sp.is_global_catalog = true OR sp.organization_id = s.organization_id)
ON CONFLICT (service_id, specialty_id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 5. Proteção contra exclusão física de especialidades em uso ou do catálogo global
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.medsync_prevent_used_specialty_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.is_global_catalog = true OR OLD.organization_id IS NULL THEN
    RAISE EXCEPTION 'GLOBAL_CATALOG_READONLY: Especialidades do catálogo padrão global não podem ser excluídas por clínicas.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.professional_specialties ps WHERE ps.specialty_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.professionals p WHERE p.specialty_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.services srv WHERE srv.specialty_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.service_specialties ss WHERE ss.specialty_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.waitlist w WHERE w.specialty_id = OLD.id) THEN
    RAISE EXCEPTION 'SPECIALTY_IN_USE: Não é permitido excluir fisicamente uma especialidade já vinculada a profissionais, procedimentos ou lista de espera. Utilize a opção Inativar.';
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_specialties_prevent_used_delete ON public.specialties;
CREATE TRIGGER trg_specialties_prevent_used_delete
  BEFORE DELETE ON public.specialties
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_prevent_used_specialty_delete();

-- -----------------------------------------------------------------------------
-- 6. RBAC do Menu 'specialties' e atualização de medsync_has_menu_permission
-- -----------------------------------------------------------------------------
INSERT INTO public.role_permissions (
  organization_id, role_code, menu_key, can_view, can_consult, can_create, can_edit, can_delete, can_admin
)
VALUES
  (NULL, 'super_admin',     'specialties', true,  true,  true,  true,  true,  true),
  (NULL, 'clinic_admin',    'specialties', true,  true,  true,  true,  true,  true),
  (NULL, 'branch_admin',    'specialties', true,  true,  true,  true,  false, false),
  (NULL, 'doctor',          'specialties', true,  true,  false, false, false, false),
  (NULL, 'physiotherapist', 'specialties', true,  true,  false, false, false, false),
  (NULL, 'receptionist',    'specialties', true,  true,  false, false, false, false),
  (NULL, 'financial',       'specialties', true,  true,  false, false, false, false),
  (NULL, 'patient',         'specialties', false, false, false, false, false, false)
ON CONFLICT (
  COALESCE(organization_id, '00000000-0000-0000-0000-000000000000'::uuid),
  role_code,
  menu_key
) DO NOTHING;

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
-- 7. Políticas RLS para specialties, specialty_branches, professional_specialties,
--    e service_specialties
-- -----------------------------------------------------------------------------
ALTER TABLE public.specialties ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Specialties read" ON public.specialties;
DROP POLICY IF EXISTS "Specialties write" ON public.specialties;
DROP POLICY IF EXISTS "Specialties tenant and global read" ON public.specialties;
DROP POLICY IF EXISTS "Specialties tenant manage" ON public.specialties;

-- Leitura:
-- 1) Catálogo padrão global (is_global_catalog = true AND organization_id IS NULL): leitura para usuários internos ativos.
-- 2) Especialidades da organização: isolamento estrito por organization_id e abrangência de filiais.
CREATE POLICY "Specialties tenant and global read" ON public.specialties
  FOR SELECT
  USING (
    public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
    AND (
      (is_global_catalog = true AND organization_id IS NULL)
      OR (
        is_global_catalog = false
        AND organization_id IS NOT NULL
        AND public.medsync_can_access_org(organization_id)
        AND (
          branch_scope = 'all_branches'
          OR public.medsync_has_menu_permission('specialties', 'admin')
          OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
          OR EXISTS (
            SELECT 1
            FROM public.specialty_branches sb
            WHERE sb.specialty_id = public.specialties.id
              AND public.medsync_user_has_branch_access(public.specialties.organization_id, sb.branch_id)
          )
        )
      )
    )
  );

-- Escrita (INSERT / UPDATE / DELETE): exclusivamente especialidades da própria organização (nunca catálogo global!)
CREATE POLICY "Specialties tenant manage" ON public.specialties
  FOR ALL
  USING (
    is_global_catalog = false
    AND organization_id IS NOT NULL
    AND public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_has_menu_permission('specialties', 'create')
      OR public.medsync_has_menu_permission('specialties', 'edit')
      OR public.medsync_has_menu_permission('specialties', 'delete')
      OR public.medsync_has_menu_permission('specialties', 'admin')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  )
  WITH CHECK (
    is_global_catalog = false
    AND organization_id IS NOT NULL
    AND public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_has_menu_permission('specialties', 'create')
      OR public.medsync_has_menu_permission('specialties', 'edit')
      OR public.medsync_has_menu_permission('specialties', 'admin')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  );

-- RLS para public.specialty_branches
ALTER TABLE public.specialty_branches ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Specialty branches read" ON public.specialty_branches;
DROP POLICY IF EXISTS "Specialty branches write" ON public.specialty_branches;

CREATE POLICY "Specialty branches read" ON public.specialty_branches
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
    AND (
      public.medsync_user_has_branch_access(organization_id, branch_id)
      OR public.medsync_has_menu_permission('specialties', 'admin')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  );

CREATE POLICY "Specialty branches write" ON public.specialty_branches
  FOR ALL
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
    AND (
      public.medsync_has_menu_permission('specialties', 'create')
      OR public.medsync_has_menu_permission('specialties', 'edit')
      OR public.medsync_has_menu_permission('specialties', 'admin')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  )
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
    AND (
      public.medsync_has_menu_permission('specialties', 'create')
      OR public.medsync_has_menu_permission('specialties', 'edit')
      OR public.medsync_has_menu_permission('specialties', 'admin')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  );

-- RLS para public.professional_specialties
ALTER TABLE public.professional_specialties ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Professional specialties read" ON public.professional_specialties;
DROP POLICY IF EXISTS "Professional specialties write" ON public.professional_specialties;

CREATE POLICY "Professional specialties read" ON public.professional_specialties
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
  );

CREATE POLICY "Professional specialties write" ON public.professional_specialties
  FOR ALL
  USING (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_has_menu_permission('users', 'create')
      OR public.medsync_has_menu_permission('users', 'edit')
      OR public.medsync_has_menu_permission('users', 'admin')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  )
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_has_menu_permission('users', 'create')
      OR public.medsync_has_menu_permission('users', 'edit')
      OR public.medsync_has_menu_permission('users', 'admin')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  );

-- RLS para public.service_specialties
ALTER TABLE public.service_specialties ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Service specialties read" ON public.service_specialties;
DROP POLICY IF EXISTS "Service specialties write" ON public.service_specialties;

CREATE POLICY "Service specialties read" ON public.service_specialties
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
  );

CREATE POLICY "Service specialties write" ON public.service_specialties
  FOR ALL
  USING (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_has_menu_permission('services', 'create')
      OR public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  )
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_has_menu_permission('services', 'create')
      OR public.medsync_has_menu_permission('services', 'edit')
      OR public.medsync_has_menu_permission('services', 'admin')
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
    )
  );

-- -----------------------------------------------------------------------------
-- 8. Carga Inicial Idempotente — Catálogo Padrão de Especialidades Médicas no Brasil
-- -----------------------------------------------------------------------------
-- Observação: utiliza nomenclaturas de referência utilizadas no Brasil
-- (CFM / Comissão Mista de Especialidades como referência conceitual, sem
-- afirmar caráter exaustivo ou normativo oficial). Distingue explicitamente
-- Especialidades ('specialty') e Áreas de Atuação/Subespecialidades ('practice_area').
-- Nunca sobrescreve cadastros personalizados das clínicas.
-- -----------------------------------------------------------------------------
WITH catalog(code, name, category, classification, council_type, description) AS (
  VALUES
    -- Clínica e especialidades gerais
    ('BR-CLM', 'Clínica Médica', 'Clínica e Especialidades Gerais', 'specialty', 'CRM', 'Atendimento clínico integral de adultos, diagnóstico e acompanhamento de doenças sistêmicas.'),
    ('BR-MFC', 'Medicina de Família e Comunidade', 'Clínica e Especialidades Gerais', 'specialty', 'CRM', 'Atenção primária à saúde, cuidado longitudinal de indivíduos e famílias.'),
    ('BR-MPS', 'Medicina Preventiva e Social', 'Clínica e Especialidades Gerais', 'specialty', 'CRM', 'Prevenção de agravos, epidemiologia clínica, promoção da saúde e gestão em saúde.'),
    ('BR-GER', 'Geriatria', 'Clínica e Especialidades Gerais', 'specialty', 'CRM', 'Cuidado clínico especializado à saúde e qualidade de vida da pessoa idosa.'),
    ('BR-PED', 'Pediatria', 'Clínica e Especialidades Gerais', 'specialty', 'CRM', 'Acompanhamento do desenvolvimento, prevenção e tratamento de crianças e adolescentes.'),
    ('BR-MTR', 'Medicina do Trabalho', 'Clínica e Especialidades Gerais', 'specialty', 'CRM', 'Saúde ocupacional, prevenção de doenças relacionadas ao trabalho e medicina preventiva laboral.'),
    ('BR-MIT', 'Medicina Intensiva', 'Clínica e Especialidades Gerais', 'specialty', 'CRM', 'Suporte clínico avançado e monitorização de pacientes graves em terapia intensiva.'),
    ('BR-MEM', 'Medicina de Emergência', 'Clínica e Especialidades Gerais', 'specialty', 'CRM', 'Atendimento imediato a quadros clínicos e cirúrgicos agudos em urgência e emergência.'),
    ('BR-MFR', 'Medicina Física e Reabilitação', 'Clínica e Especialidades Gerais', 'specialty', 'CRM', 'Reabilitação funcional, controle da dor musculoesquelética e recuperação motora.'),
    ('BR-MLP', 'Medicina Legal e Perícia Médica', 'Clínica e Especialidades Gerais', 'specialty', 'CRM', 'Avaliações médico-periciais, laudos técnicos e medicina legal.'),
    ('BR-MES', 'Medicina Esportiva', 'Clínica e Especialidades Gerais', 'specialty', 'CRM', 'Avaliação clínica de praticantes de atividade física, performance e prevenção de lesões esportivas.'),
    ('BR-NUT', 'Nutrologia', 'Clínica e Especialidades Gerais', 'specialty', 'CRM', 'Diagnóstico, prevenção e tratamento de distúrbios nutricionais e metabólicos.'),

    -- Especialidades cirúrgicas
    ('BR-CGE', 'Cirurgia Geral', 'Especialidades Cirúrgicas', 'specialty', 'CRM', 'Procedimentos cirúrgicos gerais de parede abdominal, trauma e cirurgias de base.'),
    ('BR-CAD', 'Cirurgia do Aparelho Digestivo', 'Especialidades Cirúrgicas', 'specialty', 'CRM', 'Tratamento cirúrgico das doenças do esôfago, estômago, fígado, vias biliares e intestino.'),
    ('BR-CCV', 'Cirurgia Cardiovascular', 'Especialidades Cirúrgicas', 'specialty', 'CRM', 'Intervenções cirúrgicas sobre o coração e grandes vasos.'),
    ('BR-CPE', 'Cirurgia Pediátrica', 'Especialidades Cirúrgicas', 'specialty', 'CRM', 'Tratamento cirúrgico de malformações e doenças em recém-nascidos, crianças e adolescentes.'),
    ('BR-CPL', 'Cirurgia Plástica', 'Especialidades Cirúrgicas', 'specialty', 'CRM', 'Cirurgia reparadora, reconstrutiva e estética.'),
    ('BR-CTO', 'Cirurgia Torácica', 'Especialidades Cirúrgicas', 'specialty', 'CRM', 'Tratamento cirúrgico de doenças pulmonares, pleurais, mediastinais e da parede torácica.'),
    ('BR-CVA', 'Cirurgia Vascular', 'Especialidades Cirúrgicas', 'specialty', 'CRM', 'Tratamento clínico, cirúrgico e endovascular de doenças arteriais, venosas e linfáticas.'),
    ('BR-NCR', 'Neurocirurgia', 'Especialidades Cirúrgicas', 'specialty', 'CRM', 'Tratamento cirúrgico de patologias do sistema nervoso central, periférico e coluna vertebral.'),
    ('BR-ORT', 'Ortopedia e Traumatologia', 'Especialidades Cirúrgicas', 'specialty', 'CRM', 'Diagnóstico e tratamento clínico/cirúrgico do aparelho locomotor e traumas musculoesqueléticos.'),
    ('BR-URO', 'Urologia', 'Especialidades Cirúrgicas', 'specialty', 'CRM', 'Diagnóstico e tratamento clínico e cirúrgico do trato urinário e sistema reprodutor masculino.'),
    ('BR-GIN', 'Ginecologia e Obstetrícia', 'Especialidades Cirúrgicas', 'specialty', 'CRM', 'Saúde integral da mulher, acompanhamento pré-natal, parto e cirurgias ginecológicas.'),
    ('BR-COL', 'Coloproctologia', 'Especialidades Cirúrgicas', 'specialty', 'CRM', 'Diagnóstico e tratamento clínico e cirúrgico das doenças do intestino grosso, reto e ânus.'),
    ('BR-MAS', 'Mastologia', 'Especialidades Cirúrgicas', 'specialty', 'CRM', 'Prevenção, diagnóstico e tratamento das doenças benignas e malignas das mamas.'),
    ('BR-OTO', 'Otorrinolaringologia', 'Especialidades Cirúrgicas', 'specialty', 'CRM', 'Cuidado clínico e cirúrgico de ouvido, nariz, seios paranasais, faringe e laringe.'),
    ('BR-OFT', 'Oftalmologia', 'Especialidades Cirúrgicas', 'specialty', 'CRM', 'Diagnóstico, refração, tratamento clínico e cirúrgico das doenças oculares.'),
    ('BR-CCP', 'Cirurgia de Cabeça e Pescoço', 'Especialidades Cirúrgicas', 'specialty', 'CRM', 'Tratamento cirúrgico de tumores e afecções cervicais, tireoide, face e vias aéreas superiores.'),
    ('BR-CON', 'Cirurgia Oncológica', 'Especialidades Cirúrgicas', 'specialty', 'CRM', 'Ressecções oncológicas e abordagem cirúrgica multidisciplinar do câncer.'),
    ('BR-CMA', 'Cirurgia da Mão', 'Especialidades Cirúrgicas', 'specialty', 'CRM', 'Tratamento clínico e microcirúrgico das lesões e patologias da mão e punho.'),

    -- Especialidades clínicas
    ('BR-CAR', 'Cardiologia', 'Especialidades Clínicas', 'specialty', 'CRM', 'Prevenção, diagnóstico e tratamento das doenças cardiovasculares.'),
    ('BR-DER', 'Dermatologia', 'Especialidades Clínicas', 'specialty', 'CRM', 'Diagnóstico e tratamento clínico, cirúrgico e estético da pele, cabelos e unhas.'),
    ('BR-END', 'Endocrinologia e Metabologia', 'Especialidades Clínicas', 'specialty', 'CRM', 'Acompanhamento de distúrbios hormonais, tireoide, diabetes, obesidade e metabolismo.'),
    ('BR-GAS', 'Gastroenterologia', 'Especialidades Clínicas', 'specialty', 'CRM', 'Diagnóstico e tratamento clínico das doenças do aparelho digestivo.'),
    ('BR-HEM', 'Hematologia e Hemoterapia', 'Especialidades Clínicas', 'specialty', 'CRM', 'Doenças do sangue, medula óssea, distúrbios de coagulação e medicina transfusional.'),
    ('BR-INF', 'Infectologia', 'Especialidades Clínicas', 'specialty', 'CRM', 'Diagnóstico, prevenção e tratamento de doenças infecciosas e parasitárias.'),
    ('BR-NEF', 'Nefrologia', 'Especialidades Clínicas', 'specialty', 'CRM', 'Cuidado das doenças renais, hipertensão secundária e terapias de substituição renal.'),
    ('BR-NEU', 'Neurologia', 'Especialidades Clínicas', 'specialty', 'CRM', 'Diagnóstico e tratamento clínico de doenças do sistema nervoso central, periférico e neuromuscular.'),
    ('BR-ONC', 'Oncologia Clínica', 'Especialidades Clínicas', 'specialty', 'CRM', 'Tratamento sistêmico multidisciplinar de neoplasias malignas.'),
    ('BR-PNE', 'Pneumologia', 'Especialidades Clínicas', 'specialty', 'CRM', 'Diagnóstico e tratamento das doenças respiratórias e pulmonares.'),
    ('BR-REU', 'Reumatologia', 'Especialidades Clínicas', 'specialty', 'CRM', 'Diagnóstico e tratamento das doenças autoimunes, inflamatórias e osteoarticulares.'),
    ('BR-ALE', 'Alergia e Imunologia', 'Especialidades Clínicas', 'specialty', 'CRM', 'Avaliação e tratamento de doenças alérgicas e imunodeficiências.'),
    ('BR-ANG', 'Angiologia', 'Especialidades Clínicas', 'specialty', 'CRM', 'Tratamento clínico das doenças vasculares arteriais, venosas e linfáticas.'),
    ('BR-PSI', 'Psiquiatria', 'Especialidades Clínicas', 'specialty', 'CRM', 'Prevenção, diagnóstico e tratamento clínico dos transtornos mentais e emocionais.'),

    -- Diagnóstico e outras áreas
    ('BR-ANE', 'Anestesiologia', 'Diagnóstico e Outras Áreas', 'specialty', 'CRM', 'Medicina perioperatória, anestesia cirúrgica e analgesia.'),
    ('BR-PAT', 'Patologia', 'Diagnóstico e Outras Áreas', 'specialty', 'CRM', 'Anatomia patológica, citopatologia e diagnóstico histopatológico.'),
    ('BR-PCL', 'Patologia Clínica / Medicina Laboratorial', 'Diagnóstico e Outras Áreas', 'specialty', 'CRM', 'Gestão diagnóstica laboratorial, análises clínicas e interpretação de exames.'),
    ('BR-RAD', 'Radiologia e Diagnóstico por Imagem', 'Diagnóstico e Outras Áreas', 'specialty', 'CRM', 'Diagnóstico por métodos de imagem (ultrassonografia, tomografia, ressonância, radiografia).'),
    ('BR-RDT', 'Radioterapia', 'Diagnóstico e Outras Áreas', 'specialty', 'CRM', 'Tratamento oncológico e de afecções selecionadas por radiação ionizante.'),
    ('BR-MNU', 'Medicina Nuclear', 'Diagnóstico e Outras Áreas', 'specialty', 'CRM', 'Diagnóstico funcional por radioisótopos e terapias com radiofármacos.'),
    ('BR-GEN', 'Genética Médica', 'Diagnóstico e Outras Áreas', 'specialty', 'CRM', 'Aconselhamento genético, diagnóstico de doenças hereditárias e medicina genômica.'),
    ('BR-MTF', 'Medicina de Tráfego', 'Diagnóstico e Outras Áreas', 'specialty', 'CRM', 'Avaliação de aptidão física e mental para condução e prevenção de acidentes no trânsito.'),
    ('BR-ACU', 'Acupuntura', 'Diagnóstico e Outras Áreas', 'specialty', 'CRM', 'Modulação neurofuncional e tratamento complementar da dor e disfunções clínicas.'),
    ('BR-EDO', 'Endoscopia', 'Diagnóstico e Outras Áreas', 'specialty', 'CRM', 'Procedimentos endoscópicos diagnósticos e terapêuticos do aparelho digestivo e respiratório.'),

    -- Áreas de atuação e subespecialidades relevantes
    ('BR-AA-FIS', 'Fisiatria', 'Áreas de Atuação e Subespecialidades', 'practice_area', 'CRM', 'Nomenclatura usual associada à Medicina Física e Reabilitação funcional.'),
    ('BR-AA-HEP', 'Hepatologia', 'Áreas de Atuação e Subespecialidades', 'practice_area', 'CRM', 'Área de atuação dedicada às doenças do fígado e vias biliares.'),
    ('BR-AA-DOR', 'Dor', 'Áreas de Atuação e Subespecialidades', 'practice_area', 'CRM', 'Área de atuação focada no diagnóstico e manejo multidisciplinar da dor aguda e crônica.'),
    ('BR-AA-PAL', 'Medicina Paliativa', 'Áreas de Atuação e Subespecialidades', 'practice_area', 'CRM', 'Área de atuação voltada ao alívio do sofrimento e qualidade de vida em doenças graves.'),
    ('BR-AA-SON', 'Medicina do Sono', 'Áreas de Atuação e Subespecialidades', 'practice_area', 'CRM', 'Área de atuação dedicada à investigação e tratamento dos distúrbios do sono.')
)
INSERT INTO public.specialties (
  organization_id,
  code,
  name,
  category,
  classification,
  council_type,
  description,
  is_global_catalog,
  branch_scope,
  is_active
)
SELECT
  NULL,
  c.code,
  c.name,
  c.category,
  c.classification,
  c.council_type,
  c.description,
  true,
  'all_branches',
  true
FROM catalog c
WHERE NOT EXISTS (
  SELECT 1
  FROM public.specialties s
  WHERE s.is_global_catalog = true
    AND LOWER(TRIM(s.name)) = LOWER(TRIM(c.name))
);
