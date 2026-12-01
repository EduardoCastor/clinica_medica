-- =============================================================================
-- NexClin SaaS - Persistência de Identidade Visual, Storage de Logos e Sync Público
-- =============================================================================
-- Objetivos:
-- 1) Criar bucket dedicado `clinic-branding` no Supabase Storage com validação
--    estrita de MIME (PNG, JPEG, WEBP) e limite de 5 MB (5242880 bytes).
-- 2) Aplicar políticas RLS estritas em `storage.objects` para `clinic-branding`:
--    leitura pública restrita a este bucket e escrita/atualização/exclusão
--    exclusiva de usuários autenticados pertencentes à organização do prefixo
--    UUID e com permissão administrativa/edição de configurações ou site.
-- 3) Corrigir políticas RLS ausentes em `public.websites` e ampliar controle de
--    escrita multi-tenant em `public.branches` e `public.clinics`.
-- 4) Prover RPC segura `medsync_get_public_clinic_identity` para sites públicos
--    e portal de agendamento sem expor credenciais privadas (megaapi_*).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Bucket dedicado de identidades visuais (`clinic-branding`)
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'clinic-branding',
  'clinic-branding',
  true,
  5242880,
  ARRAY['image/png', 'image/jpeg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- -----------------------------------------------------------------------------
-- 2. Políticas RLS de Storage para `clinic-branding`
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "NexClin public clinic-branding select" ON storage.objects;
CREATE POLICY "NexClin public clinic-branding select"
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'clinic-branding');

DROP POLICY IF EXISTS "NexClin tenant clinic-branding insert" ON storage.objects;
CREATE POLICY "NexClin tenant clinic-branding insert"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'clinic-branding'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.medsync_can_access_org(((storage.foldername(name))[1])::uuid)
    AND (
      public.medsync_is_saas_platform_admin()
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_has_menu_permission('settings', 'admin')
      OR public.medsync_has_menu_permission('website_builder', 'edit')
      OR public.medsync_has_menu_permission('website_builder', 'admin')
    )
  );

DROP POLICY IF EXISTS "NexClin tenant clinic-branding update" ON storage.objects;
CREATE POLICY "NexClin tenant clinic-branding update"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'clinic-branding'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.medsync_can_access_org(((storage.foldername(name))[1])::uuid)
    AND (
      public.medsync_is_saas_platform_admin()
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_has_menu_permission('settings', 'admin')
      OR public.medsync_has_menu_permission('website_builder', 'edit')
      OR public.medsync_has_menu_permission('website_builder', 'admin')
    )
  )
  WITH CHECK (
    bucket_id = 'clinic-branding'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.medsync_can_access_org(((storage.foldername(name))[1])::uuid)
    AND (
      public.medsync_is_saas_platform_admin()
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_has_menu_permission('settings', 'admin')
      OR public.medsync_has_menu_permission('website_builder', 'edit')
      OR public.medsync_has_menu_permission('website_builder', 'admin')
    )
  );

DROP POLICY IF EXISTS "NexClin tenant clinic-branding delete" ON storage.objects;
CREATE POLICY "NexClin tenant clinic-branding delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'clinic-branding'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.medsync_can_access_org(((storage.foldername(name))[1])::uuid)
    AND (
      public.medsync_is_saas_platform_admin()
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_has_menu_permission('settings', 'admin')
      OR public.medsync_has_menu_permission('website_builder', 'edit')
      OR public.medsync_has_menu_permission('website_builder', 'admin')
    )
  );

-- -----------------------------------------------------------------------------
-- 3. Políticas RLS para `public.websites` (estavam ausentes após ENABLE RLS)
-- -----------------------------------------------------------------------------
ALTER TABLE public.websites ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Websites tenant or published read" ON public.websites;
CREATE POLICY "Websites tenant or published read"
  ON public.websites
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    OR (
      is_published = true
      AND EXISTS (
        SELECT 1
        FROM public.organizations o
        WHERE o.id = organization_id
          AND o.status IN ('active', 'trial')
      )
    )
  );

DROP POLICY IF EXISTS "Websites tenant write access" ON public.websites;
CREATE POLICY "Websites tenant write access"
  ON public.websites
  FOR ALL
  TO authenticated
  USING (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_is_saas_platform_admin()
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('website_builder', 'create')
      OR public.medsync_has_menu_permission('website_builder', 'edit')
      OR public.medsync_has_menu_permission('website_builder', 'admin')
      OR public.medsync_has_menu_permission('settings', 'admin')
    )
  )
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_is_saas_platform_admin()
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('website_builder', 'create')
      OR public.medsync_has_menu_permission('website_builder', 'edit')
      OR public.medsync_has_menu_permission('website_builder', 'admin')
      OR public.medsync_has_menu_permission('settings', 'admin')
    )
  );

-- -----------------------------------------------------------------------------
-- 4. Refinamento RLS em `public.branches` e `public.clinics`
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Branches write access" ON public.branches;
CREATE POLICY "Branches write access"
  ON public.branches
  FOR ALL
  TO authenticated
  USING (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_is_saas_platform_admin()
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('settings', 'create')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_has_menu_permission('settings', 'admin')
    )
  )
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_is_saas_platform_admin()
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('settings', 'create')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_has_menu_permission('settings', 'admin')
    )
  );

DROP POLICY IF EXISTS "Tenant isolation for clinics" ON public.clinics;
DROP POLICY IF EXISTS "Clinics tenant read" ON public.clinics;
DROP POLICY IF EXISTS "Clinics tenant write" ON public.clinics;

CREATE POLICY "Clinics tenant read"
  ON public.clinics
  FOR SELECT
  TO authenticated
  USING (public.medsync_can_access_org(organization_id));

CREATE POLICY "Clinics tenant write"
  ON public.clinics
  FOR ALL
  TO authenticated
  USING (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_is_saas_platform_admin()
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_has_menu_permission('settings', 'admin')
      OR public.medsync_has_menu_permission('communication', 'edit')
      OR public.medsync_has_menu_permission('website_builder', 'edit')
    )
  )
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_is_saas_platform_admin()
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
      OR public.medsync_has_menu_permission('settings', 'admin')
      OR public.medsync_has_menu_permission('communication', 'edit')
      OR public.medsync_has_menu_permission('website_builder', 'edit')
    )
  );

-- -----------------------------------------------------------------------------
-- 5. RPC pública segura para identidade institucional (Site & Portal)
--    Retorna exclusivamente campos públicos, sem credenciais privadas (megaapi_*).
-- -----------------------------------------------------------------------------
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
