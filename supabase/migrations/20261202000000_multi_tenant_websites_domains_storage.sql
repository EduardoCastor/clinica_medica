-- =============================================================================
-- NexClin SaaS - Evolução Multi-Tenant de Sites Institucionais, Subdomínios
-- Automáticos (*.nexclin.com.br), Domínios Personalizados e Storage Isolado
-- =============================================================================
-- Objetivos:
-- 1) Evoluir `public.websites` com suporte a template configurável por clínica,
--    rascunho vs. versão publicada (`draft_config` / `published_config`),
--    subdomínio único (`{slug}.nexclin.com.br`), SEO e histórico de publicações.
-- 2) Evoluir `public.clinic_domains` com suporte simultâneo a subdomínios
--    NexClin e múltiplos domínios personalizados, ciclo de vida completo
--    (NOT_CONFIGURED, PENDING_VALIDATION, AWAITING_DNS, DOMAIN_VALIDATED,
--    AWAITING_SSL, ACTIVE, CONFIG_ERROR, DISABLED) e verificação real.
-- 3) Garantir isolamento por organização em RLS + Storage (`clinic-websites`),
--    bloqueando subdomínios reservados do SaaS.
-- 4) Prover RPC pública segura `medsync_resolve_public_website_by_hostname`
--    que retorna exclusivamente `published_config` (nunca `draft_config`) para
--    sites publicados e domínios validados, e `found = false` para desconhecidos.
-- 5) Preservar integralmente a Clínica Dr. Newton Mureb e não contaminar outras
--    organizações com seus dados.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. Extensões e função utilitária `updated_at` (idempotente)
-- -----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION public.medsync_set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 1. Lista canônica e validação de subdomínios reservados no NexClin
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.medsync_is_reserved_subdomain(p_slug TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT lower(trim(COALESCE(p_slug, ''))) = ANY (ARRAY[
    'app', 'www', 'api', 'admin', 'mail', 'smtp', 'imap', 'pop', 'cdn',
    'static', 'assets', 'support', 'suporte', 'docs', 'blog', 'status',
    'auth', 'login', 'panel', 'painel', 'agenda', 'saas', 'superadmin',
    'staging', 'dev', 'test', 'root', 'ns1', 'ns2', 'ftp', 'webmail',
    'webhook', 'webhooks', 'portal', 'billing', 'checkout', 'pay',
    'nexclin', 'medsync', 'help', 'ajuda', 'contato', 'comercial'
  ]);
$$;

REVOKE ALL ON FUNCTION public.medsync_is_reserved_subdomain(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.medsync_is_reserved_subdomain(TEXT) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.medsync_normalize_subdomain_slug(p_raw TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT regexp_replace(
    regexp_replace(
      lower(
        translate(
          trim(COALESCE(p_raw, '')),
          'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
          'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'
        )
      ),
      '[^a-z0-9-]+',
      '-',
      'g'
    ),
    '(^-+|-+$)',
    '',
    'g'
  );
$$;

REVOKE ALL ON FUNCTION public.medsync_normalize_subdomain_slug(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.medsync_normalize_subdomain_slug(TEXT) TO anon, authenticated, service_role;

-- Garantir defensivamente colunas usadas pelas RPCs/triggers em `public.clinics`
ALTER TABLE public.clinics
  ADD COLUMN IF NOT EXISTS logo_url TEXT,
  ADD COLUMN IF NOT EXISTS primary_color VARCHAR(20) DEFAULT '#0284c7',
  ADD COLUMN IF NOT EXISTS institutional_bio TEXT,
  ADD COLUMN IF NOT EXISTS n8n_webhook_disponibilidade TEXT,
  ADD COLUMN IF NOT EXISTS n8n_webhook_agendamento TEXT;

-- -----------------------------------------------------------------------------
-- 2. Evolução incremental da tabela `public.websites`
-- -----------------------------------------------------------------------------
ALTER TABLE public.websites
  ADD COLUMN IF NOT EXISTS custom_domain VARCHAR(150),
  ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS subdomain VARCHAR(80),
  ADD COLUMN IF NOT EXISTS primary_domain_mode VARCHAR(30) NOT NULL DEFAULT 'subdomain',
  ADD COLUMN IF NOT EXISTS draft_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS published_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS seo_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS theme_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS published_by UUID,
  ADD COLUMN IF NOT EXISTS unpublished_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS draft_version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS published_version INTEGER NOT NULL DEFAULT 0;

-- Normaliza e faz backfill seguro de `subdomain` linha a linha (sem risco de colisão 23505)
DO $$
DECLARE
  v_row RECORD;
  v_base_slug TEXT;
  v_candidate TEXT;
  v_counter INTEGER;
BEGIN
  FOR v_row IN
    SELECT w.id, w.organization_id, w.slug, w.subdomain, w.custom_domain,
           w.primary_domain_mode, w.is_published, w.published_at,
           w.published_version, w.updated_at, w.created_at,
           o.slug AS org_slug
      FROM public.websites w
      JOIN public.organizations o ON o.id = w.organization_id
     ORDER BY w.created_at ASC NULLS LAST, w.id ASC
  LOOP
    v_candidate := NULL;

    IF NULLIF(trim(COALESCE(v_row.subdomain, '')), '') IS NOT NULL THEN
      v_base_slug := public.medsync_normalize_subdomain_slug(v_row.subdomain);
      IF length(v_base_slug) >= 3 AND NOT public.medsync_is_reserved_subdomain(v_base_slug) THEN
        v_candidate := left(v_base_slug, 63);
      END IF;
    END IF;

    IF v_candidate IS NULL THEN
      IF v_row.organization_id = 'a0000000-0000-0000-0000-000000000001'::uuid THEN
        v_base_slug := 'drnewtonmureb';
      ELSE
        v_base_slug := public.medsync_normalize_subdomain_slug(COALESCE(NULLIF(v_row.slug, ''), v_row.org_slug, 'clinica'));
        IF length(v_base_slug) < 3 OR public.medsync_is_reserved_subdomain(v_base_slug) THEN
          v_base_slug := 'clinica-' || left(replace(v_row.organization_id::text, '-', ''), 8);
        END IF;
      END IF;

      v_candidate := left(v_base_slug, 58);
      v_counter := 0;
      WHILE EXISTS (
        SELECT 1
          FROM public.websites w2
         WHERE w2.id <> v_row.id
           AND lower(COALESCE(w2.subdomain, '')) = lower(v_candidate)
      ) OR public.medsync_is_reserved_subdomain(v_candidate) LOOP
        v_counter := v_counter + 1;
        v_candidate := left(v_base_slug, 50) || '-' || v_counter::text;
      END LOOP;
    END IF;

    UPDATE public.websites
       SET subdomain = v_candidate,
           primary_domain_mode = CASE
             WHEN v_row.organization_id = 'a0000000-0000-0000-0000-000000000001'::uuid
               AND NULLIF(trim(COALESCE(v_row.custom_domain, '')), '') IS NOT NULL
               THEN 'custom_domain'
             WHEN primary_domain_mode IN ('subdomain', 'custom_domain') THEN primary_domain_mode
             ELSE 'subdomain'
           END,
           published_at = CASE
             WHEN is_published = true AND published_at IS NULL THEN COALESCE(v_row.updated_at, v_row.created_at, now())
             ELSE published_at
           END,
           published_version = CASE
             WHEN is_published = true AND COALESCE(published_version, 0) = 0 THEN 1
             ELSE published_version
           END
     WHERE id = v_row.id;
  END LOOP;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_websites_primary_domain_mode'
      AND conrelid = 'public.websites'::regclass
  ) THEN
    ALTER TABLE public.websites
      ADD CONSTRAINT chk_websites_primary_domain_mode
      CHECK (primary_domain_mode IN ('subdomain', 'custom_domain'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_websites_subdomain_format'
      AND conrelid = 'public.websites'::regclass
  ) THEN
    ALTER TABLE public.websites
      ADD CONSTRAINT chk_websites_subdomain_format
      CHECK (
        subdomain IS NULL
        OR (
          subdomain ~ '^[a-z0-9]([a-z0-9-]{1,61}[a-z0-9])?$'
          AND NOT public.medsync_is_reserved_subdomain(subdomain)
        )
      );
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.websites
    GROUP BY organization_id
    HAVING count(*) > 1
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS uq_websites_organization_id
      ON public.websites (organization_id);
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_websites_subdomain_lower
  ON public.websites (lower(subdomain))
  WHERE subdomain IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_websites_custom_domain_lower
  ON public.websites (lower(custom_domain))
  WHERE custom_domain IS NOT NULL;

DROP TRIGGER IF EXISTS trg_websites_updated_at ON public.websites;
CREATE TRIGGER trg_websites_updated_at
  BEFORE UPDATE ON public.websites
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. Evolução da tabela `public.clinic_domains`
--    (Auditoria completa de colunas existentes antes de DEFAULT/CONSTRAINTS)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clinic_domains (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  domain VARCHAR(255) NOT NULL,
  domain_type VARCHAR(40) NOT NULL DEFAULT 'website',
  is_verified BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT false,
  verification_token VARCHAR(128) NOT NULL DEFAULT ('nexclin-verify-' || left(replace(gen_random_uuid()::text, '-', ''), 24)),
  dns_status VARCHAR(30) NOT NULL DEFAULT 'pending',
  ssl_status VARCHAR(30) NOT NULL DEFAULT 'pending',
  expected_cname VARCHAR(255) NOT NULL DEFAULT 'cname.vercel-dns.com',
  lifecycle_status VARCHAR(40) NOT NULL DEFAULT 'PENDING_VALIDATION',
  is_primary BOOLEAN NOT NULL DEFAULT false,
  is_subdomain BOOLEAN NOT NULL DEFAULT false,
  txt_record_host VARCHAR(255),
  verification_token_hash VARCHAR(128),
  dns_records_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  verified_at TIMESTAMPTZ,
  last_dns_check_at TIMESTAMPTZ,
  ssl_checked_at TIMESTAMPTZ,
  last_error TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3.1 Garantir TODAS as colunas (legadas e novas) ANTES de qualquer ALTER COLUMN / UPDATE / CHECK / TRIGGER
ALTER TABLE public.clinic_domains
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS clinic_id UUID REFERENCES public.clinics(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS domain VARCHAR(255),
  ADD COLUMN IF NOT EXISTS domain_type VARCHAR(40) NOT NULL DEFAULT 'website',
  ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS verification_token VARCHAR(128),
  ADD COLUMN IF NOT EXISTS dns_status VARCHAR(30) NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS ssl_status VARCHAR(30) NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS expected_cname VARCHAR(255) NOT NULL DEFAULT 'cname.vercel-dns.com',
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_dns_check_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS lifecycle_status VARCHAR(40) NOT NULL DEFAULT 'PENDING_VALIDATION',
  ADD COLUMN IF NOT EXISTS is_primary BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_subdomain BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS txt_record_host VARCHAR(255),
  ADD COLUMN IF NOT EXISTS verification_token_hash VARCHAR(128),
  ADD COLUMN IF NOT EXISTS dns_records_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS ssl_checked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_error TEXT,
  ADD COLUMN IF NOT EXISTS created_by UUID;

-- 3.2 Garantir tamanho mínimo de VARCHAR em colunas legadas (ex: domain_type VARCHAR(20) -> VARCHAR(40))
DO $$
DECLARE
  v_len INTEGER;
BEGIN
  SELECT character_maximum_length
    INTO v_len
    FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name = 'clinic_domains'
     AND column_name = 'domain_type';
  IF v_len IS NOT NULL AND v_len < 40 THEN
    ALTER TABLE public.clinic_domains ALTER COLUMN domain_type TYPE VARCHAR(40);
  END IF;

  SELECT character_maximum_length
    INTO v_len
    FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name = 'clinic_domains'
     AND column_name = 'verification_token';
  IF v_len IS NOT NULL AND v_len < 128 THEN
    ALTER TABLE public.clinic_domains ALTER COLUMN verification_token TYPE VARCHAR(128);
  END IF;

  SELECT character_maximum_length
    INTO v_len
    FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name = 'clinic_domains'
     AND column_name = 'expected_cname';
  IF v_len IS NOT NULL AND v_len < 255 THEN
    ALTER TABLE public.clinic_domains ALTER COLUMN expected_cname TYPE VARCHAR(255);
  END IF;
END
$$;

-- 3.3 Configurar DEFAULTs SOMENTE após garantir a existência das colunas
ALTER TABLE public.clinic_domains
  ALTER COLUMN expected_cname SET DEFAULT 'cname.vercel-dns.com',
  ALTER COLUMN verification_token SET DEFAULT ('nexclin-verify-' || left(replace(gen_random_uuid()::text, '-', ''), 24));

-- 3.4 Remover constraints legadas incompatíveis (incluindo nomes auto-gerados)
ALTER TABLE public.clinic_domains
  DROP CONSTRAINT IF EXISTS uq_clinic_domain_type;

ALTER TABLE public.clinic_domains
  DROP CONSTRAINT IF EXISTS clinic_domains_domain_type_check;

ALTER TABLE public.clinic_domains
  DROP CONSTRAINT IF EXISTS clinic_domains_dns_status_check;

ALTER TABLE public.clinic_domains
  DROP CONSTRAINT IF EXISTS clinic_domains_ssl_status_check;

ALTER TABLE public.clinic_domains
  DROP CONSTRAINT IF EXISTS chk_clinic_domains_lifecycle_status;

DO $$
DECLARE
  v_con RECORD;
BEGIN
  -- Remove eventual constraint/índice único antigo em (clinic_id, domain_type) com qualquer nome
  FOR v_con IN
    SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
     WHERE nsp.nspname = 'public'
       AND rel.relname = 'clinic_domains'
       AND con.contype = 'u'
       AND array_length(con.conkey, 1) = 2
       AND (
         SELECT array_agg(att.attname::text ORDER BY u.ord)
           FROM unnest(con.conkey) WITH ORDINALITY AS u(attnum, ord)
           JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = u.attnum
       ) = ARRAY['clinic_id', 'domain_type']
  LOOP
    EXECUTE format('ALTER TABLE public.clinic_domains DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  -- Remove quaisquer CHECK constraints antigas sobre domain_type, dns_status, ssl_status ou lifecycle_status
  FOR v_con IN
    SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
     WHERE nsp.nspname = 'public'
       AND rel.relname = 'clinic_domains'
       AND con.contype = 'c'
       AND pg_get_constraintdef(con.oid) ~* '(domain_type|dns_status|ssl_status|lifecycle_status)'
  LOOP
    EXECUTE format('ALTER TABLE public.clinic_domains DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;
END
$$;

-- 3.5 Trigger `updated_at` (coluna `updated_at` já garantida no passo 3.1)
DROP TRIGGER IF EXISTS trg_clinic_domains_updated_at ON public.clinic_domains;
CREATE TRIGGER trg_clinic_domains_updated_at
  BEFORE UPDATE ON public.clinic_domains
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_set_updated_at();

-- 3.6 Preservar e normalizar registros existentes com segurança (sem marcar domínios não comprovados como ativos)
UPDATE public.clinic_domains cd
   SET domain = lower(trim(cd.domain))
 WHERE cd.domain IS NOT NULL
   AND cd.domain <> lower(trim(cd.domain))
   AND NOT EXISTS (
     SELECT 1
       FROM public.clinic_domains other
      WHERE other.id <> cd.id
        AND lower(trim(other.domain)) = lower(trim(cd.domain))
   );

UPDATE public.clinic_domains
   SET expected_cname = CASE
         WHEN NULLIF(trim(COALESCE(expected_cname, '')), '') IS NULL
           OR lower(trim(expected_cname)) = 'cname.medsync.io'
           THEN 'cname.vercel-dns.com'
         ELSE trim(expected_cname)
       END,
       verification_token = COALESCE(
         NULLIF(trim(COALESCE(verification_token, '')), ''),
         'nexclin-verify-' || left(replace(gen_random_uuid()::text, '-', ''), 24)
       ),
       domain_type = CASE
         WHEN lower(trim(COALESCE(domain_type, ''))) IN (
           'app', 'website', 'booking',
           'clinic_app', 'clinic_website', 'clinic_booking',
           'subdomain', 'custom_website'
         ) THEN lower(trim(domain_type))
         ELSE 'website'
       END,
       dns_status = CASE
         WHEN lower(trim(COALESCE(dns_status, ''))) IN ('pending', 'dns_configured', 'propagating', 'verified', 'error')
           THEN lower(trim(dns_status))
         ELSE 'pending'
       END,
       ssl_status = CASE
         WHEN lower(trim(COALESCE(ssl_status, ''))) IN ('pending', 'provisioning', 'active', 'error')
           THEN lower(trim(ssl_status))
         ELSE 'pending'
       END;

-- Backfill seguro de `clinic_id` caso exista registro antigo sem `clinic_id`
UPDATE public.clinic_domains cd
   SET clinic_id = (
     SELECT c.id
       FROM public.clinics c
      WHERE c.organization_id = cd.organization_id
      ORDER BY c.created_at ASC
      LIMIT 1
   )
 WHERE cd.clinic_id IS NULL
   AND cd.organization_id IS NOT NULL;

-- Atualiza ciclo de vida e hash usando `pg_catalog.sha256(convert_to(..., 'UTF8'))`
-- (imune a erro `digest(text, unknown)` e independente do schema de extensões)
UPDATE public.clinic_domains
   SET lifecycle_status = CASE
         WHEN is_active = false THEN 'DISABLED'
         WHEN is_verified = true AND ssl_status = 'active' THEN 'ACTIVE'
         WHEN is_verified = true AND ssl_status IN ('pending', 'provisioning') THEN 'AWAITING_SSL'
         WHEN dns_status = 'verified' THEN 'DOMAIN_VALIDATED'
         WHEN dns_status = 'error' OR ssl_status = 'error' THEN 'CONFIG_ERROR'
         WHEN dns_status IN ('dns_configured', 'propagating') THEN 'AWAITING_DNS'
         ELSE 'PENDING_VALIDATION'
       END,
       is_subdomain = (lower(COALESCE(domain, '')) LIKE '%.nexclin.com.br'),
       txt_record_host = COALESCE(
         NULLIF(trim(COALESCE(txt_record_host, '')), ''),
         '_nexclin-verification.' || lower(trim(COALESCE(domain, '')))
       ),
       verification_token_hash = COALESCE(
         NULLIF(trim(COALESCE(verification_token_hash, '')), ''),
         encode(pg_catalog.sha256(convert_to(verification_token::text, 'UTF8')), 'hex')
       );

-- 3.7 Recriar CHECK constraints e garantir unicidade de `domain` para `ON CONFLICT (domain)`
ALTER TABLE public.clinic_domains
  ADD CONSTRAINT clinic_domains_domain_type_check
  CHECK (domain_type IN (
    'app', 'website', 'booking',
    'clinic_app', 'clinic_website', 'clinic_booking',
    'subdomain', 'custom_website'
  ));

ALTER TABLE public.clinic_domains
  ADD CONSTRAINT clinic_domains_dns_status_check
  CHECK (dns_status IN ('pending', 'dns_configured', 'propagating', 'verified', 'error'));

ALTER TABLE public.clinic_domains
  ADD CONSTRAINT clinic_domains_ssl_status_check
  CHECK (ssl_status IN ('pending', 'provisioning', 'active', 'error'));

ALTER TABLE public.clinic_domains
  ADD CONSTRAINT chk_clinic_domains_lifecycle_status
  CHECK (lifecycle_status IN (
    'NOT_CONFIGURED',
    'PENDING_VALIDATION',
    'AWAITING_DNS',
    'DOMAIN_VALIDATED',
    'AWAITING_SSL',
    'ACTIVE',
    'CONFIG_ERROR',
    'DISABLED'
  ));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_index idx
      JOIN pg_class tbl ON tbl.oid = idx.indrelid
      JOIN pg_namespace nsp ON nsp.oid = tbl.relnamespace
      JOIN pg_attribute att ON att.attrelid = tbl.oid AND att.attnum = idx.indkey[0]
     WHERE nsp.nspname = 'public'
       AND tbl.relname = 'clinic_domains'
       AND idx.indisunique = true
       AND idx.indpred IS NULL
       AND idx.indnatts = 1
       AND att.attname = 'domain'
  ) AND NOT EXISTS (
    SELECT 1 FROM public.clinic_domains
    GROUP BY domain
    HAVING count(*) > 1
  ) THEN
    ALTER TABLE public.clinic_domains
      ADD CONSTRAINT uq_clinic_domains_domain UNIQUE (domain);
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.clinic_domains
    GROUP BY lower(domain)
    HAVING count(*) > 1
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS uq_clinic_domains_domain_lower
      ON public.clinic_domains (lower(domain));
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_clinic_domains_domain
  ON public.clinic_domains (domain);

CREATE INDEX IF NOT EXISTS idx_clinic_domains_org
  ON public.clinic_domains (organization_id);

CREATE INDEX IF NOT EXISTS idx_clinic_domains_clinic
  ON public.clinic_domains (clinic_id);

CREATE INDEX IF NOT EXISTS idx_clinic_domains_org_active
  ON public.clinic_domains (organization_id, is_active, is_verified);

-- 3.8 Hardening RLS em `public.clinic_domains`
ALTER TABLE public.clinic_domains ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public domain resolution read" ON public.clinic_domains;
DROP POLICY IF EXISTS "Clinic domains tenant or active read" ON public.clinic_domains;
DROP POLICY IF EXISTS "Clinic domains tenant write" ON public.clinic_domains;

CREATE POLICY "Clinic domains tenant or active read"
  ON public.clinic_domains
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    OR (
      is_active = true
      AND is_verified = true
      AND lifecycle_status = 'ACTIVE'
      AND EXISTS (
        SELECT 1
        FROM public.organizations o
        WHERE o.id = organization_id
          AND o.status IN ('active', 'trial')
      )
    )
  );

CREATE POLICY "Clinic domains tenant write"
  ON public.clinic_domains
  FOR ALL
  TO authenticated
  USING (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_is_saas_platform_admin()
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('website_builder', 'admin')
      OR public.medsync_has_menu_permission('website_builder', 'edit')
      OR public.medsync_has_menu_permission('settings', 'admin')
    )
  )
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_is_saas_platform_admin()
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('website_builder', 'admin')
      OR public.medsync_has_menu_permission('website_builder', 'edit')
      OR public.medsync_has_menu_permission('settings', 'admin')
    )
  );

-- -----------------------------------------------------------------------------
-- 4. Auditoria de Publicações de Site e Eventos de Domínio
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.website_publications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  website_id UUID NOT NULL REFERENCES public.websites(id) ON DELETE CASCADE,
  actor_user_id UUID,
  action VARCHAR(40) NOT NULL CHECK (action IN ('draft_saved', 'published', 'unpublished', 'subdomain_changed')),
  version INTEGER NOT NULL DEFAULT 1,
  summary TEXT,
  snapshot_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_website_publications_org
  ON public.website_publications (organization_id, created_at DESC);

ALTER TABLE public.website_publications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Website publications tenant read" ON public.website_publications;
CREATE POLICY "Website publications tenant read"
  ON public.website_publications
  FOR SELECT
  TO authenticated
  USING (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_is_saas_platform_admin()
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('website_builder', 'view')
      OR public.medsync_has_menu_permission('website_builder', 'edit')
      OR public.medsync_has_menu_permission('website_builder', 'admin')
    )
  );

DROP POLICY IF EXISTS "Website publications tenant insert" ON public.website_publications;
CREATE POLICY "Website publications tenant insert"
  ON public.website_publications
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_is_saas_platform_admin()
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('website_builder', 'edit')
      OR public.medsync_has_menu_permission('website_builder', 'admin')
    )
  );

CREATE TABLE IF NOT EXISTS public.clinic_domain_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  clinic_domain_id UUID REFERENCES public.clinic_domains(id) ON DELETE SET NULL,
  domain VARCHAR(255) NOT NULL,
  actor_user_id UUID,
  event_type VARCHAR(50) NOT NULL,
  previous_status VARCHAR(40),
  new_status VARCHAR(40),
  diagnostics JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_clinic_domain_events_org
  ON public.clinic_domain_events (organization_id, created_at DESC);

ALTER TABLE public.clinic_domain_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Clinic domain events tenant read" ON public.clinic_domain_events;
CREATE POLICY "Clinic domain events tenant read"
  ON public.clinic_domain_events
  FOR SELECT
  TO authenticated
  USING (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_is_saas_platform_admin()
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('website_builder', 'view')
      OR public.medsync_has_menu_permission('settings', 'view')
    )
  );

-- -----------------------------------------------------------------------------
-- 5. Bucket de Storage dedicado para Mídias de Sites (`clinic-websites`)
--    Isolamento estrito em `websites/{organization_id}/...`
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'clinic-websites',
  'clinic-websites',
  true,
  5242880,
  ARRAY['image/png', 'image/jpeg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "NexClin public clinic-websites select" ON storage.objects;
CREATE POLICY "NexClin public clinic-websites select"
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'clinic-websites');

DROP POLICY IF EXISTS "NexClin tenant clinic-websites insert" ON storage.objects;
CREATE POLICY "NexClin tenant clinic-websites insert"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'clinic-websites'
    AND (storage.foldername(name))[1] = 'websites'
    AND CASE
      WHEN (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN public.medsync_can_access_org(((storage.foldername(name))[2])::uuid)
      ELSE false
    END
    AND (
      public.medsync_is_saas_platform_admin()
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('website_builder', 'edit')
      OR public.medsync_has_menu_permission('website_builder', 'admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
    )
  );

DROP POLICY IF EXISTS "NexClin tenant clinic-websites update" ON storage.objects;
CREATE POLICY "NexClin tenant clinic-websites update"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'clinic-websites'
    AND (storage.foldername(name))[1] = 'websites'
    AND CASE
      WHEN (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN public.medsync_can_access_org(((storage.foldername(name))[2])::uuid)
      ELSE false
    END
    AND (
      public.medsync_is_saas_platform_admin()
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('website_builder', 'edit')
      OR public.medsync_has_menu_permission('website_builder', 'admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
    )
  )
  WITH CHECK (
    bucket_id = 'clinic-websites'
    AND (storage.foldername(name))[1] = 'websites'
    AND CASE
      WHEN (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN public.medsync_can_access_org(((storage.foldername(name))[2])::uuid)
      ELSE false
    END
    AND (
      public.medsync_is_saas_platform_admin()
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('website_builder', 'edit')
      OR public.medsync_has_menu_permission('website_builder', 'admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
    )
  );

DROP POLICY IF EXISTS "NexClin tenant clinic-websites delete" ON storage.objects;
CREATE POLICY "NexClin tenant clinic-websites delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'clinic-websites'
    AND (storage.foldername(name))[1] = 'websites'
    AND CASE
      WHEN (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN public.medsync_can_access_org(((storage.foldername(name))[2])::uuid)
      ELSE false
    END
    AND (
      public.medsync_is_saas_platform_admin()
      OR public.medsync_current_role() IN ('super_admin', 'clinic_admin')
      OR public.medsync_has_menu_permission('website_builder', 'edit')
      OR public.medsync_has_menu_permission('website_builder', 'admin')
      OR public.medsync_has_menu_permission('settings', 'edit')
    )
  );

-- -----------------------------------------------------------------------------
-- 6. Preservação integral da Clínica Dr. Newton Mureb (primeiro cliente)
--    Sem sobrescrever dados caso o site já tenha sido customizado.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_mureb_org_id UUID := 'a0000000-0000-0000-0000-000000000001';
  v_mureb_clinic public.clinics%ROWTYPE;
  v_mureb_site public.websites%ROWTYPE;
  v_mureb_config JSONB;
  v_mureb_seo JSONB;
BEGIN
  SELECT *
    INTO v_mureb_clinic
    FROM public.clinics
   WHERE organization_id = v_mureb_org_id
   ORDER BY created_at ASC
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_mureb_seo := jsonb_build_object(
    'title', 'Dr. Newton Mureb | Clínica Médica, Endocrinologia e Metabologia em Cabo Frio',
    'metaDescription', 'Mais de 40 anos de experiência médica em Endocrinologia, Metabologia, Modulação Hormonal, Emagrecimento Saudável e Lipedema em Cabo Frio - RJ.',
    'keywords', 'Dr. Newton Mureb, Endocrinologia Cabo Frio, Metabologia, Emagrecimento, Lipedema, Modulação Hormonal',
    'faviconUrl', '',
    'ogImageUrl', '',
    'canonicalDomain', 'www.drnewtonmureb.com.br',
    'robotsIndex', true
  );

  v_mureb_config := jsonb_build_object(
    'version', 1,
    'theme', jsonb_build_object(
      'paletteName', 'elegancia',
      'accentColor', '#D4AF37',
      'headerStyle', 'dark',
      'fontPairing', 'editorial-serif',
      'heroAlignment', 'left'
    ),
    'header', jsonb_build_object(
      'showClinicName', true,
      'showLogo', true,
      'ctaLabel', 'Agendar Consulta',
      'showPatientPortalButton', true,
      'customLogoUrl', COALESCE(v_mureb_clinic.logo_url, ''),
      'navLinks', jsonb_build_array(
        jsonb_build_object('id', 'nav_about', 'label', 'Sobre & Filosofia', 'targetSection', 'about', 'enabled', true),
        jsonb_build_object('id', 'nav_treatments', 'label', 'Tratamentos', 'targetSection', 'treatments', 'enabled', true),
        jsonb_build_object('id', 'nav_team', 'label', 'Dr. Newton Mureb', 'targetSection', 'team', 'enabled', true),
        jsonb_build_object('id', 'nav_contact', 'label', 'Unidades & Localização', 'targetSection', 'contact', 'enabled', true)
      )
    ),
    'hero', jsonb_build_object(
      'eyebrow', 'Cabo Frio - RJ · Atendimento Especializado',
      'headline', 'Clínica Médica, Endocrinologia e Metabologia com Acompanhamento Individualizado',
      'subheadline', 'Com mais de 40 anos de experiência médica, tratamos as causas subjacentes de desequilíbrios metabólicos, hormonais, lipedema e emagrecimento saudável em Cabo Frio - RJ.',
      'primaryCtaLabel', 'Solicitar Agendamento Online',
      'secondaryCtaLabel', 'Conhecer Nossa Abordagem',
      'bannerImageUrl', '',
      'overlayOpacity', 68,
      'showLocationBadge', true
    ),
    'about', jsonb_build_object(
      'eyebrow', 'Clínica Médica, Endocrinologia e Metabologia',
      'title', 'Mais de 40 anos de experiência médica dedicados à saúde, bem-estar e longevidade.',
      'description', COALESCE(NULLIF(trim(v_mureb_clinic.institutional_bio), ''), 'Com mais de 40 anos de experiência médica, dediquei minha vida à busca incansável pela saúde, bem-estar e longevidade dos meus pacientes. Nossa missão é compreender, confortar e tratar não apenas sintomas, mas as causas subjacentes, com acompanhamento semanal individualizado e assessoria próxima.'),
      'ethicalTitle', 'Compromisso Ético e Responsabilidade Médica (CFM)',
      'ethicalText', 'Nossa atuação médica é pautada pela ética, evidência científica e atenção integral ao paciente. Realizamos modulação hormonal bioidêntica, emagrecimento saudável, tratamentos injetáveis (análogos de GLP-1 e GIP), tratamento de lipedema, soroterapia, implantes hormonais bioidênticos, acompanhamento pós-bariátrica e manejo de distúrbios da tireoide, SOP e fibromialgia, com acompanhamento semanal individualizado e assessoria próxima via WhatsApp 24/7.',
      'highlights', jsonb_build_array(
        jsonb_build_object(
          'id', 'hl_1',
          'title', 'Endocrinologia & Modulação Hormonal',
          'description', 'Investigação criteriosa das causas subjacentes dos distúrbios hormonais, tireoidianos e metabólicos com acompanhamento semanal individualizado.',
          'icon', 'stethoscope'
        ),
        jsonb_build_object(
          'id', 'hl_2',
          'title', 'Emagrecimento & Lipedema',
          'description', 'Protocolos médicos para emagrecimento saudável, tratamentos injetáveis com análogos de GLP-1/GIP, manejo clínico do lipedema e avaliação por bioimpedância.',
          'icon', 'activity'
        ),
        jsonb_build_object(
          'id', 'hl_3',
          'title', 'Longevidade & Assessoria 24/7',
          'description', 'Acompanhamento contínuo em soroterapia, hipertrofia, pós-bariátrica, fibromialgia e SOP com assessoria médica próxima via WhatsApp.',
          'icon', 'shield'
        )
      )
    ),
    'treatments', jsonb_build_object(
      'eyebrow', 'Áreas de Atuação Médica',
      'title', 'Tratamentos & Protocolos Especializados',
      'subtitle', 'Atendimento individualizado em Cabo Frio - RJ com acompanhamento clínico contínuo.',
      'mode', 'services_and_custom',
      'items', jsonb_build_array()
    ),
    'practiceAreas', jsonb_build_object(
      'eyebrow', 'Especialidades & Condições Tratadas',
      'title', 'Abordagem Integrativa e Baseada em Evidências',
      'subtitle', 'Foco na investigação metabólica profunda e cuidado contínuo.',
      'items', jsonb_build_array(
        jsonb_build_object('id', 'pa_1', 'title', 'Endocrinologia Clínica e Metabologia', 'description', 'Avaliação completa de distúrbios metabólicos, resistência insulínica e tireoide.', 'enabled', true),
        jsonb_build_object('id', 'pa_2', 'title', 'Emagrecimento Saudável & Lipedema', 'description', 'Estratégias clínicas individualizadas com bioimpedância e suporte nutricional.', 'enabled', true),
        jsonb_build_object('id', 'pa_3', 'title', 'Modulação Hormonal & Longevidade', 'description', 'Equilíbrio hormonal seguro com acompanhamento laboratorial rigoroso.', 'enabled', true)
      )
    ),
    'team', jsonb_build_object(
      'eyebrow', 'Responsável Técnico & Corpo Clínico',
      'title', 'Atendimento Médico Direto',
      'subtitle', 'Cuidado conduzido diretamente por médico experiente e equipe dedicada.',
      'displayMode', 'directory_and_custom',
      'members', jsonb_build_array()
    ),
    'contact', jsonb_build_object(
      'eyebrow', 'Estrutura e Localização',
      'title', 'Atendimento em Cabo Frio - RJ',
      'subtitle', 'Agende sua consulta presencial ou tire dúvidas com nossa equipe.',
      'phone', COALESCE(v_mureb_clinic.phone, '(22) 9908-9122'),
      'whatsapp', COALESCE(v_mureb_clinic.whatsapp, '(22) 99908-9122'),
      'email', COALESCE(v_mureb_clinic.email, 'roseneco1@gmail.com'),
      'scheduleNote', 'Atendimento de segunda a sexta e sábados mediante agendamento prévio.',
      'addressNote', 'Edifício Premier Center · Centro, Cabo Frio - RJ',
      'showBranchesMapLink', true,
      'socialLinks', jsonb_build_object()
    ),
    'footer', jsonb_build_object(
      'legalName', COALESCE(v_mureb_clinic.legal_name, 'NEWTON MUREB CLINICA MEDICA LTDA'),
      'documentNumber', COALESCE(v_mureb_clinic.document_number, '55.937.470/0001-78'),
      'technicalResponsible', 'Dr. Newton Mureb (CRM/RJ 52-444985)',
      'cnaeNote', 'CNAE 86.30-5-01 · 86.30-5-03 (Consultas) · 86.40-2-99 · 96.02-5-02',
      'extraNote', '',
      'copyrightText', ''
    ),
    'seo', v_mureb_seo,
    'sections', jsonb_build_array(
      jsonb_build_object('key', 'hero', 'label', 'Banner Principal', 'enabled', true, 'order', 1),
      jsonb_build_object('key', 'about', 'label', 'Apresentação & Filosofia', 'enabled', true, 'order', 2),
      jsonb_build_object('key', 'highlights', 'label', 'Pilares & Diferenciais', 'enabled', true, 'order', 3),
      jsonb_build_object('key', 'treatments', 'label', 'Tratamentos & Serviços', 'enabled', true, 'order', 4),
      jsonb_build_object('key', 'practiceAreas', 'label', 'Áreas de Atuação', 'enabled', false, 'order', 5),
      jsonb_build_object('key', 'team', 'label', 'Corpo Clínico', 'enabled', true, 'order', 6),
      jsonb_build_object('key', 'contact', 'label', 'Unidades & Contato', 'enabled', true, 'order', 7),
      jsonb_build_object('key', 'footer', 'label', 'Rodapé Institucional', 'enabled', true, 'order', 8)
    )
  );

  SELECT *
    INTO v_mureb_site
    FROM public.websites
   WHERE organization_id = v_mureb_org_id
   LIMIT 1;

  IF NOT FOUND THEN
    INSERT INTO public.websites (
      organization_id, clinic_id, slug, subdomain, custom_domain, primary_domain_mode,
      title, tagline, palette_name, hero_headline, hero_subheadline, about_text,
      medical_approach, online_booking_enabled, contact_phone, contact_whatsapp,
      contact_email, is_published, draft_config, published_config, seo_config,
      theme_config, published_at, published_version
    )
    VALUES (
      v_mureb_org_id,
      v_mureb_clinic.id,
      'dr-newton-mureb',
      'drnewtonmureb',
      'www.drnewtonmureb.com.br',
      'custom_domain',
      'Dr. Newton Mureb | Clínica Médica, Endocrinologia e Metabologia em Cabo Frio',
      'Mais de 40 anos de experiência médica dedicados à saúde, bem-estar e longevidade.',
      'elegancia',
      'Clínica Médica, Endocrinologia e Metabologia com Acompanhamento Individualizado',
      'Com mais de 40 anos de experiência médica, tratamos as causas subjacentes de desequilíbrios metabólicos, hormonais, lipedema e emagrecimento saudável em Cabo Frio - RJ.',
      v_mureb_config->'about'->>'description',
      v_mureb_config->'about'->>'ethicalText',
      true,
      COALESCE(v_mureb_clinic.phone, '(22) 9908-9122'),
      COALESCE(v_mureb_clinic.whatsapp, '(22) 99908-9122'),
      COALESCE(v_mureb_clinic.email, 'roseneco1@gmail.com'),
      true,
      v_mureb_config,
      v_mureb_config,
      v_mureb_seo,
      v_mureb_config->'theme',
      now(),
      1
    )
    ON CONFLICT DO NOTHING;
  ELSE
    UPDATE public.websites
       SET subdomain = COALESCE(subdomain, 'drnewtonmureb'),
           draft_config = CASE WHEN draft_config IS NULL OR draft_config = '{}'::jsonb THEN v_mureb_config ELSE draft_config END,
           published_config = CASE WHEN published_config IS NULL OR published_config = '{}'::jsonb THEN v_mureb_config ELSE published_config END,
           seo_config = CASE WHEN seo_config IS NULL OR seo_config = '{}'::jsonb THEN v_mureb_seo ELSE seo_config END,
           theme_config = CASE WHEN theme_config IS NULL OR theme_config = '{}'::jsonb THEN v_mureb_config->'theme' ELSE theme_config END,
           published_at = COALESCE(published_at, now()),
           published_version = GREATEST(published_version, 1)
     WHERE id = v_mureb_site.id;
  END IF;

  -- Garantir entrada para o subdomínio automático drnewtonmureb.nexclin.com.br
  IF EXISTS (
    SELECT 1
      FROM public.clinic_domains cd
     WHERE lower(cd.domain) = 'drnewtonmureb.nexclin.com.br'
  ) THEN
    UPDATE public.clinic_domains
       SET is_verified = true,
           is_active = true,
           is_subdomain = true,
           expected_cname = COALESCE(NULLIF(trim(expected_cname), ''), 'cname.vercel-dns.com'),
           lifecycle_status = 'ACTIVE',
           dns_status = 'verified',
           ssl_status = 'active',
           txt_record_host = COALESCE(NULLIF(trim(txt_record_host), ''), '_nexclin-verification.drnewtonmureb.nexclin.com.br'),
           verification_token_hash = COALESCE(
             NULLIF(trim(verification_token_hash), ''),
             encode(pg_catalog.sha256(convert_to(COALESCE(verification_token, 'nexclin-subdomain-drnewtonmureb'), 'UTF8')), 'hex')
           ),
           verified_at = COALESCE(verified_at, now()),
           last_dns_check_at = COALESCE(last_dns_check_at, now())
     WHERE lower(domain) = 'drnewtonmureb.nexclin.com.br';
  ELSE
    INSERT INTO public.clinic_domains (
      organization_id, clinic_id, domain, domain_type, is_verified, is_active,
      verification_token, verification_token_hash, dns_status, ssl_status, expected_cname, lifecycle_status,
      is_primary, is_subdomain, txt_record_host, verified_at, last_dns_check_at
    )
    VALUES (
      v_mureb_org_id,
      v_mureb_clinic.id,
      'drnewtonmureb.nexclin.com.br',
      'subdomain',
      true,
      true,
      'nexclin-subdomain-drnewtonmureb',
      encode(pg_catalog.sha256(convert_to('nexclin-subdomain-drnewtonmureb', 'UTF8')), 'hex'),
      'verified',
      'active',
      'cname.vercel-dns.com',
      'ACTIVE',
      false,
      true,
      '_nexclin-verification.drnewtonmureb.nexclin.com.br',
      now(),
      now()
    );
  END IF;
END
$$;

-- -----------------------------------------------------------------------------
-- 7. Provisionamento automático de website neutro + subdomínio para novas clínicas
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.medsync_ensure_clinic_starter_website()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org public.organizations%ROWTYPE;
  v_base_slug TEXT;
  v_candidate_slug TEXT;
  v_counter INTEGER := 0;
  v_starter_config JSONB;
  v_seo_config JSONB;
  v_title TEXT;
  v_starter_token TEXT := 'nexclin-subdomain-' || left(replace(gen_random_uuid()::text, '-', ''), 16);
BEGIN
  IF NEW.organization_id = 'a0000000-0000-0000-0000-000000000001'::uuid THEN
    RETURN NEW;
  END IF;

  IF EXISTS (SELECT 1 FROM public.websites w WHERE w.organization_id = NEW.organization_id) THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_org FROM public.organizations WHERE id = NEW.organization_id LIMIT 1;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  v_base_slug := public.medsync_normalize_subdomain_slug(COALESCE(NULLIF(v_org.slug, ''), NULLIF(NEW.trade_name, ''), 'clinica'));
  IF length(v_base_slug) < 3 OR public.medsync_is_reserved_subdomain(v_base_slug) THEN
    v_base_slug := 'clinica-' || left(replace(NEW.organization_id::text, '-', ''), 8);
  END IF;

  v_candidate_slug := left(v_base_slug, 58);
  WHILE EXISTS (SELECT 1 FROM public.websites w WHERE lower(w.subdomain) = v_candidate_slug)
     OR EXISTS (SELECT 1 FROM public.websites w WHERE lower(w.slug) = v_candidate_slug)
     OR public.medsync_is_reserved_subdomain(v_candidate_slug)
  LOOP
    v_counter := v_counter + 1;
    v_candidate_slug := left(v_base_slug, 50) || '-' || v_counter::text;
  END LOOP;

  v_title := COALESCE(NULLIF(trim(NEW.trade_name), ''), NULLIF(trim(NEW.legal_name), ''), v_org.name, 'Clínica Médica');

  v_seo_config := jsonb_build_object(
    'title', v_title || ' | Atendimento Médico Especializado',
    'metaDescription', 'Conheça os profissionais, especialidades e horários de atendimento de ' || v_title || '.',
    'keywords', v_title || ', clínica médica, agendamento online, atendimento médico',
    'faviconUrl', '',
    'ogImageUrl', '',
    'canonicalDomain', v_candidate_slug || '.nexclin.com.br',
    'robotsIndex', true
  );

  v_starter_config := jsonb_build_object(
    'version', 1,
    'theme', jsonb_build_object(
      'paletteName', 'azul-clinico',
      'accentColor', COALESCE(NULLIF(trim(NEW.primary_color), ''), '#0284c7'),
      'headerStyle', 'light',
      'fontPairing', 'clinical-sans',
      'heroAlignment', 'left'
    ),
    'header', jsonb_build_object(
      'showClinicName', true,
      'showLogo', true,
      'ctaLabel', 'Agendar Consulta',
      'showPatientPortalButton', true,
      'customLogoUrl', COALESCE(NEW.logo_url, ''),
      'navLinks', jsonb_build_array(
        jsonb_build_object('id', 'nav_about', 'label', 'Sobre a Clínica', 'targetSection', 'about', 'enabled', true),
        jsonb_build_object('id', 'nav_treatments', 'label', 'Serviços', 'targetSection', 'treatments', 'enabled', true),
        jsonb_build_object('id', 'nav_team', 'label', 'Corpo Clínico', 'targetSection', 'team', 'enabled', true),
        jsonb_build_object('id', 'nav_contact', 'label', 'Unidades & Contato', 'targetSection', 'contact', 'enabled', true)
      )
    ),
    'hero', jsonb_build_object(
      'eyebrow', 'Atendimento Médico Humanizado',
      'headline', v_title || ' — Cuidado médico integrado para sua saúde',
      'subheadline', 'Agende sua consulta, conheça nossa equipe e acompanhe seu atendimento com praticidade e segurança.',
      'primaryCtaLabel', 'Agendar Consulta Online',
      'secondaryCtaLabel', 'Conhecer Especialidades',
      'bannerImageUrl', '',
      'overlayOpacity', 65,
      'showLocationBadge', true
    ),
    'about', jsonb_build_object(
      'eyebrow', 'Sobre a Clínica',
      'title', 'Excelência assistencial e atendimento acolhedor em ' || v_title,
      'description', COALESCE(NULLIF(trim(NEW.institutional_bio), ''), 'Estrutura preparada para oferecer atendimento clínico humanizado, diagnóstico preciso e acompanhamento próximo em cada etapa do cuidado.'),
      'ethicalTitle', 'Compromisso Ético e Segurança Assistencial',
      'ethicalText', 'Atendimento conduzido conforme as diretrizes do Conselho Federal de Medicina (CFM) e rigorosa proteção dos dados pessoais e clínicos (LGPD).',
      'highlights', jsonb_build_array(
        jsonb_build_object('id', 'hl_1', 'title', 'Atendimento Especializado', 'description', 'Consultas planejadas com escuta ativa, avaliação detalhada e foco em resolutividade clínica.', 'icon', 'stethoscope'),
        jsonb_build_object('id', 'hl_2', 'title', 'Cuidado Preventivo e Contínuo', 'description', 'Acompanhamento estruturado de exames, protocolos e evolução clínica do paciente.', 'icon', 'activity'),
        jsonb_build_object('id', 'hl_3', 'title', 'Agendamento Prático', 'description', 'Canal direto com a recepção e agendamento online integrado à agenda da unidade.', 'icon', 'shield')
      )
    ),
    'treatments', jsonb_build_object(
      'eyebrow', 'Serviços & Procedimentos',
      'title', 'Consultas e Atendimentos Disponíveis',
      'subtitle', 'Confira as opções de atendimento da nossa equipe.',
      'mode', 'services_and_custom',
      'items', jsonb_build_array()
    ),
    'practiceAreas', jsonb_build_object(
      'eyebrow', 'Áreas de Atuação',
      'title', 'Especialidades Atendidas',
      'subtitle', 'Atendimento multidisciplinar voltado à promoção da saúde.',
      'items', jsonb_build_array()
    ),
    'team', jsonb_build_object(
      'eyebrow', 'Corpo Clínico',
      'title', 'Profissionais de Saúde',
      'subtitle', 'Conheça os especialistas responsáveis pelo atendimento.',
      'displayMode', 'directory_and_custom',
      'members', jsonb_build_array()
    ),
    'contact', jsonb_build_object(
      'eyebrow', 'Unidades & Localização',
      'title', 'Onde Estamos',
      'subtitle', 'Entre em contato ou escolha a unidade mais próxima.',
      'phone', COALESCE(NEW.phone, ''),
      'whatsapp', COALESCE(NEW.whatsapp, ''),
      'email', COALESCE(NEW.email, ''),
      'scheduleNote', '',
      'addressNote', '',
      'showBranchesMapLink', true,
      'socialLinks', jsonb_build_object()
    ),
    'footer', jsonb_build_object(
      'legalName', COALESCE(NULLIF(trim(NEW.legal_name), ''), v_title),
      'documentNumber', COALESCE(NEW.document_number, ''),
      'technicalResponsible', '',
      'cnaeNote', '',
      'extraNote', '',
      'copyrightText', ''
    ),
    'seo', v_seo_config,
    'sections', jsonb_build_array(
      jsonb_build_object('key', 'hero', 'label', 'Banner Principal', 'enabled', true, 'order', 1),
      jsonb_build_object('key', 'about', 'label', 'Apresentação & Filosofia', 'enabled', true, 'order', 2),
      jsonb_build_object('key', 'highlights', 'label', 'Pilares & Diferenciais', 'enabled', true, 'order', 3),
      jsonb_build_object('key', 'treatments', 'label', 'Tratamentos & Serviços', 'enabled', true, 'order', 4),
      jsonb_build_object('key', 'practiceAreas', 'label', 'Áreas de Atuação', 'enabled', false, 'order', 5),
      jsonb_build_object('key', 'team', 'label', 'Corpo Clínico', 'enabled', true, 'order', 6),
      jsonb_build_object('key', 'contact', 'label', 'Unidades & Contato', 'enabled', true, 'order', 7),
      jsonb_build_object('key', 'footer', 'label', 'Rodapé Institucional', 'enabled', true, 'order', 8)
    )
  );

  INSERT INTO public.websites (
    organization_id, clinic_id, slug, subdomain, primary_domain_mode,
    title, tagline, palette_name, hero_headline, hero_subheadline, about_text,
    medical_approach, online_booking_enabled, contact_phone, contact_whatsapp,
    contact_email, is_published, draft_config, published_config, seo_config, theme_config
  )
  VALUES (
    NEW.organization_id,
    NEW.id,
    v_candidate_slug,
    v_candidate_slug,
    'subdomain',
    v_title,
    'Atendimento médico humanizado e cuidado contínuo.',
    'azul-clinico',
    v_starter_config->'hero'->>'headline',
    v_starter_config->'hero'->>'subheadline',
    v_starter_config->'about'->>'description',
    v_starter_config->'about'->>'ethicalText',
    true,
    COALESCE(NEW.phone, ''),
    COALESCE(NEW.whatsapp, ''),
    COALESCE(NEW.email, ''),
    false,
    v_starter_config,
    '{}'::jsonb,
    v_seo_config,
    v_starter_config->'theme'
  )
  ON CONFLICT DO NOTHING;

  IF NOT EXISTS (
    SELECT 1
      FROM public.clinic_domains cd
     WHERE lower(cd.domain) = (v_candidate_slug || '.nexclin.com.br')
  ) THEN
    INSERT INTO public.clinic_domains (
      organization_id, clinic_id, domain, domain_type, is_verified, is_active,
      verification_token, verification_token_hash, dns_status, ssl_status, expected_cname, lifecycle_status,
      is_primary, is_subdomain, txt_record_host, verified_at, last_dns_check_at
    )
    VALUES (
      NEW.organization_id,
      NEW.id,
      v_candidate_slug || '.nexclin.com.br',
      'subdomain',
      true,
      true,
      v_starter_token,
      encode(pg_catalog.sha256(convert_to(v_starter_token, 'UTF8')), 'hex'),
      'verified',
      'active',
      'cname.vercel-dns.com',
      'ACTIVE',
      true,
      true,
      '_nexclin-verification.' || v_candidate_slug || '.nexclin.com.br',
      now(),
      now()
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_clinics_ensure_starter_website ON public.clinics;
CREATE TRIGGER trg_clinics_ensure_starter_website
  AFTER INSERT ON public.clinics
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_ensure_clinic_starter_website();

-- -----------------------------------------------------------------------------
-- 8. RPC pública segura de resolução por Hostname (Subdomínio & Domínio Próprio)
--    Retorna SOMENTE published_config para sites publicados e domínios ativos.
--    Domínios desconhecidos, pendentes, desativados ou sites não publicados
--    retornam found = false + reason explícito, SEM vazar dados ou redirecionar.
-- -----------------------------------------------------------------------------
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

  -- Nunca resolver domínios centrais do SaaS como site institucional de clínica
  IF v_host IN ('nexclin.com.br', 'www.nexclin.com.br', 'app.nexclin.com.br', 'admin.nexclin.com.br') THEN
    RETURN jsonb_build_object('found', false, 'reason', 'RESERVED_HOST', 'hostname', v_host);
  END IF;

  -- Caso A: Subdomínio automático *.nexclin.com.br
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
    -- Caso B: Domínio personalizado externo (website, app ou booking)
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

  -- Retorna exclusivamente campos públicos + published_config (NUNCA draft_config!)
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

-- Atualiza também `medsync_get_public_clinic_identity` para suportar `{slug}.nexclin.com.br`
-- e continuar compatível com fluxos de agenda/portal existentes.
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
  IF v_norm_slug = '' AND v_norm_domain ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.nexclin\.com\.br$' THEN
    v_norm_slug := split_part(v_norm_domain, '.nexclin.com.br', 1);
    IF public.medsync_is_reserved_subdomain(v_norm_slug) THEN
      v_norm_slug := '';
    END IF;
  END IF;

  IF v_org_id IS NULL AND v_norm_domain <> '' THEN
    SELECT cd.organization_id
      INTO v_org_id
      FROM public.clinic_domains cd
      JOIN public.organizations o ON o.id = cd.organization_id
     WHERE lower(cd.domain) IN (v_norm_domain, v_bare_domain, 'www.' || v_bare_domain)
       AND cd.is_active = true
       AND cd.is_verified = true
       AND o.status IN ('active', 'trial')
     LIMIT 1;
  END IF;

  IF v_org_id IS NULL AND v_norm_slug <> '' THEN
    SELECT w.organization_id
      INTO v_org_id
      FROM public.websites w
      JOIN public.organizations o ON o.id = w.organization_id
     WHERE (lower(COALESCE(w.subdomain, '')) = v_norm_slug OR lower(w.slug) = v_norm_slug)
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
    'website', CASE
      WHEN v_has_website THEN jsonb_build_object(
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
        'published_version', v_website.published_version
      )
      ELSE NULL
    END,
    'branches', v_branches,
    'professionals', v_professionals,
    'services', v_services
  );
END;
$$;
