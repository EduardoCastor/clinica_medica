-- ============================================================================
-- NEXCLIN — EVOLUÇÃO DO PEP: ALTERNÂNCIA SOAP / EVOLUÇÃO LIVRE & ANEXOS POR CAMPO
-- ============================================================================
-- Objetivos (100% incremental e não destrutivo):
--   1. Permitir persistência legítima de evoluções no método `free_text`
--      (Evolução Livre) em `public.medical_records` sem exigir preenchimento
--      artificial de campos SOAP (`chief_complaint` e `therapeutic_plan`),
--      preservando integralmente 100% dos registros existentes (Dr. Newton Mureb).
--   2. Criar a tabela `public.medical_record_field_attachments` para vincular
--      múltiplos anexos (imagens JPG/PNG/WEBP e documentos PDF) a cada campo
--      clínico do SOAP (`subjective`, `objective`, `assessment`, `plan`) ou da
--      Evolução Livre (`free_evolution`), além de suportar anexos em adendos
--      pós-assinatura (`addendum_id`).
--   3. Garantir imutabilidade CFM nº 1.821/2007 tanto no banco quanto nas
--      políticas do bucket privado `medical-documents` (`storage.objects`):
--      após assinatura da evolução, anexos não podem ser adicionados
--      diretamente, alterados ou removidos (somente via Adendo / Errata).
--   4. Manter isolamento multi-tenant, por filial, RBAC, bloqueio para paciente
--      inativo e guarda de licença SaaS ativa.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. AJUSTE INCREMENTAL E NÃO DESTRUTIVO EM public.medical_records
-- ----------------------------------------------------------------------------
ALTER TABLE public.medical_records
  ALTER COLUMN chief_complaint DROP NOT NULL,
  ALTER COLUMN therapeutic_plan DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_medical_records_consultation_type'
      AND conrelid = 'public.medical_records'::regclass
  ) THEN
    ALTER TABLE public.medical_records
      ADD CONSTRAINT chk_medical_records_consultation_type
      CHECK (consultation_type IS NULL OR consultation_type IN ('soap', 'free_text')) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_medical_records_signed_content_by_method'
      AND conrelid = 'public.medical_records'::regclass
  ) THEN
    ALTER TABLE public.medical_records
      ADD CONSTRAINT chk_medical_records_signed_content_by_method
      CHECK (
        status <> 'signed'
        OR (
          COALESCE(consultation_type, 'soap') = 'soap'
          AND length(btrim(COALESCE(chief_complaint, ''))) > 0
          AND length(btrim(COALESCE(therapeutic_plan, ''))) > 0
        )
        OR (
          consultation_type = 'free_text'
          AND length(btrim(COALESCE(evolution_notes, ''))) > 0
        )
      ) NOT VALID;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. TABELA DEDICADA DE ANEXOS POR CAMPO CLÍNICO DO PEP
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.medical_record_field_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE RESTRICT,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  medical_record_id UUID NOT NULL REFERENCES public.medical_records(id) ON DELETE CASCADE,
  addendum_id UUID REFERENCES public.medical_record_addendums(id) ON DELETE RESTRICT,
  professional_id UUID REFERENCES public.professionals(id) ON DELETE SET NULL,
  uploaded_by_user_id UUID DEFAULT auth.uid(),
  uploaded_by_profile_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  uploaded_by_name VARCHAR(150) NOT NULL DEFAULT '',
  evolution_method VARCHAR(20) NOT NULL CHECK (evolution_method IN ('soap', 'free_text')),
  field_key VARCHAR(30) NOT NULL CHECK (
    field_key IN ('subjective', 'objective', 'assessment', 'plan', 'free_evolution')
  ),
  storage_bucket VARCHAR(100) NOT NULL DEFAULT 'medical-documents' CHECK (storage_bucket = 'medical-documents'),
  storage_path TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  mime_type VARCHAR(100) NOT NULL CHECK (
    mime_type IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
  ),
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 15728640),
  file_sha256 CHAR(64),
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_mr_attachment_method_field_compat CHECK (
    (evolution_method = 'soap' AND field_key IN ('subjective', 'objective', 'assessment', 'plan'))
    OR (evolution_method = 'free_text' AND field_key = 'free_evolution')
    OR addendum_id IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS idx_mr_field_attachments_record
  ON public.medical_record_field_attachments (medical_record_id, field_key, created_at);

CREATE INDEX IF NOT EXISTS idx_mr_field_attachments_patient
  ON public.medical_record_field_attachments (organization_id, patient_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mr_field_attachments_addendum
  ON public.medical_record_field_attachments (addendum_id)
  WHERE addendum_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_mr_field_attachments_storage_lookup
  ON public.medical_record_field_attachments (storage_bucket, storage_path);

DROP TRIGGER IF EXISTS trg_mr_field_attachments_updated_at ON public.medical_record_field_attachments;
CREATE TRIGGER trg_mr_field_attachments_updated_at
  BEFORE UPDATE ON public.medical_record_field_attachments
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. TRIGGERS DE SEGURANÇA: IMUTABILIDADE CFM + PACIENTE ATIVO + INTEGRIDADE
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.medsync_validate_mr_field_attachment_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_record public.medical_records%ROWTYPE;
  v_addendum public.medical_record_addendums%ROWTYPE;
  v_expected_prefix TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT * INTO v_record
    FROM public.medical_records
    WHERE id = OLD.medical_record_id;

    IF OLD.addendum_id IS NOT NULL THEN
      RAISE EXCEPTION 'CFM_IMMUTABLE: Anexos vinculados a adendos/erratas são imutáveis e não podem ser excluídos.';
    END IF;

    IF FOUND AND (v_record.is_signed = true OR v_record.status = 'signed') THEN
      RAISE EXCEPTION 'CFM_IMMUTABLE: Anexos de uma evolução médica assinada são imutáveis e não podem ser excluídos (CFM nº 1.821/2007).';
    END IF;

    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    SELECT * INTO v_record
    FROM public.medical_records
    WHERE id = OLD.medical_record_id;

    IF OLD.addendum_id IS NOT NULL THEN
      RAISE EXCEPTION 'CFM_IMMUTABLE: Anexos vinculados a adendos/erratas são imutáveis e não podem ser alterados.';
    END IF;

    IF FOUND AND (v_record.is_signed = true OR v_record.status = 'signed') THEN
      RAISE EXCEPTION 'CFM_IMMUTABLE: Anexos de uma evolução médica assinada são imutáveis e não podem ser alterados (CFM nº 1.821/2007).';
    END IF;

    IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
       OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
       OR NEW.medical_record_id IS DISTINCT FROM OLD.medical_record_id
       OR NEW.storage_bucket IS DISTINCT FROM OLD.storage_bucket
       OR NEW.storage_path IS DISTINCT FROM OLD.storage_path THEN
      RAISE EXCEPTION 'INTEGRITY_ERROR: Não é permitido alterar os vínculos estruturais ou o caminho de armazenamento de um anexo.';
    END IF;

    RETURN NEW;
  END IF;

  -- TG_OP = 'INSERT'
  PERFORM public.medsync_assert_patient_is_active(NEW.patient_id, 'novos anexos clínicos na evolução');

  SELECT * INTO v_record
  FROM public.medical_records
  WHERE id = NEW.medical_record_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INTEGRITY_ERROR: Evolução clínica de referência não encontrada.';
  END IF;

  IF v_record.organization_id IS DISTINCT FROM NEW.organization_id
     OR v_record.patient_id IS DISTINCT FROM NEW.patient_id THEN
    RAISE EXCEPTION 'TENANT_INTEGRITY_ERROR: O anexo deve pertencer à mesma organização e paciente da evolução clínica.';
  END IF;

  v_expected_prefix := NEW.organization_id::text || '/' || NEW.patient_id::text || '/evolutions/';
  IF left(NEW.storage_path, length(v_expected_prefix)) <> v_expected_prefix THEN
    RAISE EXCEPTION 'STORAGE_PATH_ERROR: O caminho do anexo no bucket privado deve seguir o prefixo da organização e do paciente.';
  END IF;

  IF NEW.addendum_id IS NOT NULL THEN
    SELECT * INTO v_addendum
    FROM public.medical_record_addendums
    WHERE id = NEW.addendum_id;

    IF NOT FOUND OR v_addendum.record_id IS DISTINCT FROM NEW.medical_record_id THEN
      RAISE EXCEPTION 'INTEGRITY_ERROR: O adendo informado não pertence à evolução clínica selecionada.';
    END IF;
  ELSIF v_record.is_signed = true OR v_record.status = 'signed' THEN
    RAISE EXCEPTION 'CFM_IMMUTABLE: Evolução médica já assinada. Para anexar documentos complementares, registre um Adendo / Errata (CFM nº 1.821/2007).';
  END IF;

  NEW.uploaded_by_user_id := COALESCE(NEW.uploaded_by_user_id, auth.uid());
  NEW.uploaded_by_profile_id := COALESCE(NEW.uploaded_by_profile_id, public.medsync_current_user_profile_id());

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mr_field_attachments_security ON public.medical_record_field_attachments;
CREATE TRIGGER trg_mr_field_attachments_security
  BEFORE INSERT OR UPDATE OR DELETE ON public.medical_record_field_attachments
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_validate_mr_field_attachment_write();

-- Função auxiliar para proteger objetos no Storage vinculados a evoluções assinadas ou adendos
CREATE OR REPLACE FUNCTION public.medsync_storage_object_is_immutable(
  p_bucket_id TEXT,
  p_object_name TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.medical_record_field_attachments a
    JOIN public.medical_records mr ON mr.id = a.medical_record_id
    WHERE a.storage_bucket = p_bucket_id
      AND a.storage_path = p_object_name
      AND (
        a.addendum_id IS NOT NULL
        OR mr.is_signed = true
        OR mr.status = 'signed'
      )
  );
$$;

REVOKE ALL ON FUNCTION public.medsync_storage_object_is_immutable(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_storage_object_is_immutable(TEXT, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. RLS MULTI-TENANT, FILIAL, RBAC E GUARDA DE LICENÇA
-- ----------------------------------------------------------------------------
ALTER TABLE public.medical_record_field_attachments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Medical record field attachments select" ON public.medical_record_field_attachments;
DROP POLICY IF EXISTS "Medical record field attachments insert" ON public.medical_record_field_attachments;
DROP POLICY IF EXISTS "Medical record field attachments update draft only" ON public.medical_record_field_attachments;
DROP POLICY IF EXISTS "Medical record field attachments delete draft only" ON public.medical_record_field_attachments;
DROP POLICY IF EXISTS "License write guard insert" ON public.medical_record_field_attachments;
DROP POLICY IF EXISTS "License write guard update" ON public.medical_record_field_attachments;
DROP POLICY IF EXISTS "License write guard delete" ON public.medical_record_field_attachments;

CREATE POLICY "Medical record field attachments select" ON public.medical_record_field_attachments
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
    AND public.medsync_has_menu_permission('medical_records', 'consult')
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
  );

CREATE POLICY "Medical record field attachments insert" ON public.medical_record_field_attachments
  FOR INSERT
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
    AND (
      public.medsync_has_menu_permission('medical_records', 'create')
      OR public.medsync_has_menu_permission('medical_records', 'edit')
    )
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
  );

CREATE POLICY "Medical record field attachments update draft only" ON public.medical_record_field_attachments
  FOR UPDATE
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
    AND public.medsync_has_menu_permission('medical_records', 'edit')
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
    AND addendum_id IS NULL
    AND EXISTS (
      SELECT 1 FROM public.medical_records mr
      WHERE mr.id = medical_record_id
        AND mr.is_signed = false
        AND mr.status = 'draft'
    )
  )
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
    AND public.medsync_has_menu_permission('medical_records', 'edit')
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
    AND addendum_id IS NULL
  );

CREATE POLICY "Medical record field attachments delete draft only" ON public.medical_record_field_attachments
  FOR DELETE
  USING (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
    AND public.medsync_has_menu_permission('medical_records', 'edit')
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
    AND addendum_id IS NULL
    AND EXISTS (
      SELECT 1 FROM public.medical_records mr
      WHERE mr.id = medical_record_id
        AND mr.is_signed = false
        AND mr.status = 'draft'
    )
  );

CREATE POLICY "License write guard insert" ON public.medical_record_field_attachments
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (public.medsync_org_has_active_write_access(organization_id));

CREATE POLICY "License write guard update" ON public.medical_record_field_attachments
  AS RESTRICTIVE FOR UPDATE
  USING (public.medsync_org_has_active_write_access(organization_id))
  WITH CHECK (public.medsync_org_has_active_write_access(organization_id));

CREATE POLICY "License write guard delete" ON public.medical_record_field_attachments
  AS RESTRICTIVE FOR DELETE
  USING (public.medsync_org_has_active_write_access(organization_id));

-- ----------------------------------------------------------------------------
-- 5. ENDURECIMENTO DAS POLÍTICAS DO BUCKET PRIVADO 'medical-documents'
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'medical-documents',
  'medical-documents',
  false,
  15728640,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 15728640,
  allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

DROP POLICY IF EXISTS "MedSync private medical-documents select" ON storage.objects;
CREATE POLICY "MedSync private medical-documents select" ON storage.objects
  FOR SELECT
  USING (
    bucket_id = 'medical-documents'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.medsync_can_access_org(((storage.foldername(name))[1])::uuid)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
    AND public.medsync_has_menu_permission('medical_records', 'consult')
  );

DROP POLICY IF EXISTS "MedSync private medical-documents insert" ON storage.objects;
CREATE POLICY "MedSync private medical-documents insert" ON storage.objects
  FOR INSERT
  WITH CHECK (
    bucket_id = 'medical-documents'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.medsync_can_access_org(((storage.foldername(name))[1])::uuid)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
    AND (
      public.medsync_has_menu_permission('medical_records', 'create')
      OR public.medsync_has_menu_permission('medical_records', 'edit')
    )
    AND public.medsync_org_has_active_write_access(((storage.foldername(name))[1])::uuid)
  );

DROP POLICY IF EXISTS "MedSync private medical-documents update" ON storage.objects;
CREATE POLICY "MedSync private medical-documents update" ON storage.objects
  FOR UPDATE
  USING (
    bucket_id = 'medical-documents'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.medsync_can_access_org(((storage.foldername(name))[1])::uuid)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
    AND public.medsync_has_menu_permission('medical_records', 'edit')
    AND public.medsync_org_has_active_write_access(((storage.foldername(name))[1])::uuid)
    AND NOT public.medsync_storage_object_is_immutable(bucket_id, name)
  )
  WITH CHECK (
    bucket_id = 'medical-documents'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.medsync_can_access_org(((storage.foldername(name))[1])::uuid)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
    AND public.medsync_has_menu_permission('medical_records', 'edit')
    AND public.medsync_org_has_active_write_access(((storage.foldername(name))[1])::uuid)
  );

DROP POLICY IF EXISTS "MedSync private medical-documents delete" ON storage.objects;
CREATE POLICY "MedSync private medical-documents delete" ON storage.objects
  FOR DELETE
  USING (
    bucket_id = 'medical-documents'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.medsync_can_access_org(((storage.foldername(name))[1])::uuid)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
    AND public.medsync_has_menu_permission('medical_records', 'edit')
    AND public.medsync_org_has_active_write_access(((storage.foldername(name))[1])::uuid)
    AND NOT public.medsync_storage_object_is_immutable(bucket_id, name)
  );

COMMIT;
