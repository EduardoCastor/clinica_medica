-- ============================================================================
-- NEXCLIN — MIGRAÇÃO INCREMENTAL DE ENDURECIMENTO RBAC / RLS
-- Integração de Anamnese, Antropometria & Bioimpedância no Cadastro de Pacientes
-- ============================================================================
-- Objetivos:
--   1. Garantir que usuários com permissão em `patients` (create/edit) possam
--      registrar rascunhos de Anamnese e aferições manuais/bioimpedância em
--      Antropometria tanto na ficha de cadastro/edição do paciente quanto no PEP.
--   2. Impedir que usuários sem permissão clínica (`medical_records`) possam
--      assinar (`is_signed = true` / `status = 'signed'`), alterar registros
--      assinados, inserir/alterar aferições vindas de `soap_evolution` ou
--      excluir registros clínicos.
--   3. Garantir que usuários com apenas `patients.view`/`consult` permaneçam
--      restritos a consulta (SELECT), sem qualquer permissão de escrita.
--   4. Preservar integralmente isolamento por `organization_id`, `branch_id`,
--      usuário ativo e bloqueio para perfil `patient` ou paciente inativo.
-- ============================================================================

BEGIN;

-- Bloqueio explícito de exclusão física nas tabelas clínicas de anamnese e antropometria
REVOKE DELETE ON public.patient_anamnesis_records FROM anon, authenticated;
REVOKE DELETE ON public.patient_anthropometric_measurements FROM anon, authenticated;

-- Imutabilidade em nível de trigger para aferições geradas por evolução SOAP assinada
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

-- ============================================================================
-- 1. RLS — public.patient_anamnesis_records
-- ============================================================================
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

-- Quem possui apenas permissão de Pacientes (`patients.create`/`edit`) só pode
-- inserir RASCUNHOS (`is_signed = false AND status = 'draft'`).
-- Assinatura na criação (`is_signed = true` / `status = 'signed'`) requer `medical_records.create`.
CREATE POLICY "Patient anamnesis insert" ON public.patient_anamnesis_records
  FOR INSERT
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
    AND (
      public.medsync_has_menu_permission('medical_records', 'create')
      OR (
        (
          public.medsync_has_menu_permission('patients', 'create')
          OR public.medsync_has_menu_permission('patients', 'edit')
        )
        AND is_signed = false
        AND status = 'draft'
      )
    )
  );

-- Somente rascunhos podem ser atualizados. Quem possui apenas `patients.edit`
-- permanece restrito a manter o registro como rascunho; finalizar/assinar
-- (`is_signed = true` / `status = 'signed'`) requer `medical_records.edit`.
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
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
    AND (
      public.medsync_has_menu_permission('medical_records', 'edit')
      OR (
        public.medsync_has_menu_permission('patients', 'edit')
        AND is_signed = false
        AND status = 'draft'
      )
    )
  );

-- ============================================================================
-- 2. RLS — public.patient_anthropometric_measurements
-- ============================================================================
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

-- Usuários de Pacientes (`patients.create`/`edit`) só podem inserir medições
-- `manual` ou `bioimpedance`; registros `soap_evolution` exigem `medical_records.create`.
CREATE POLICY "Patient anthropometry insert" ON public.patient_anthropometric_measurements
  FOR INSERT
  WITH CHECK (
    public.medsync_can_access_org(organization_id)
    AND public.medsync_is_active_user()
    AND public.medsync_current_role() <> 'patient'
    AND public.medsync_user_has_branch_access(organization_id, branch_id)
    AND (
      public.medsync_has_menu_permission('medical_records', 'create')
      OR (
        (
          public.medsync_has_menu_permission('patients', 'create')
          OR public.medsync_has_menu_permission('patients', 'edit')
        )
        AND source_type IN ('manual', 'bioimpedance')
      )
    )
  );

-- Aferições vindas de `soap_evolution` permanecem protegidas contra edição por qualquer perfil.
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
    AND source_type IN ('manual', 'bioimpedance')
  );

COMMIT;
