-- ====================================================================
-- MIGRAÇÃO: INATIVAÇÃO LÓGICA, REATIVAÇÃO E AUDITORIA DE PACIENTES
-- NexClin / MedSync SaaS — Multi-Tenant, RBAC & Preservação Histórica
-- ====================================================================

-- --------------------------------------------------------------------
-- 1. EVOLUÇÃO DA TABELA PUBLIC.PATIENTS (INATIVAÇÃO LÓGICA)
-- --------------------------------------------------------------------
-- Reaproveita o campo existente `is_active` (BOOLEAN NOT NULL DEFAULT true)
-- e adiciona metadados auditáveis de inativação e reativação sem alterar IDs
-- ou apagar relacionamentos existentes.

ALTER TABLE public.patients
  ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deactivated_by UUID,
  ADD COLUMN IF NOT EXISTS deactivated_by_name VARCHAR(150),
  ADD COLUMN IF NOT EXISTS deactivation_reason TEXT,
  ADD COLUMN IF NOT EXISTS reactivated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reactivated_by UUID,
  ADD COLUMN IF NOT EXISTS reactivated_by_name VARCHAR(150);

UPDATE public.patients
SET is_active = true
WHERE is_active IS NULL;

CREATE INDEX IF NOT EXISTS idx_patients_org_active_name
  ON public.patients (organization_id, is_active, full_name);

-- Reforça em nível de privilégio SQL a proibição de DELETE físico em pacientes
REVOKE DELETE ON public.patients FROM anon, authenticated;

-- --------------------------------------------------------------------
-- 2. TABELA DE AUDITORIA IMUTÁVEL: PUBLIC.PATIENT_STATUS_HISTORY
-- --------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.patient_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  action VARCHAR(20) NOT NULL CHECK (action IN ('inactivated', 'reactivated')),
  previous_is_active BOOLEAN NOT NULL,
  new_is_active BOOLEAN NOT NULL,
  reason TEXT,
  actor_user_id UUID,
  actor_profile_id UUID,
  actor_name VARCHAR(150) NOT NULL,
  actor_role VARCHAR(50),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_patient_status_history_org_patient
  ON public.patient_status_history (organization_id, patient_id, created_at DESC);

ALTER TABLE public.patient_status_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Patient status history select" ON public.patient_status_history;
CREATE POLICY "Patient status history select" ON public.patient_status_history
  FOR SELECT
  USING (
    public.medsync_can_access_org(organization_id)
    AND (
      public.medsync_has_menu_permission('patients', 'consult')
      OR public.medsync_has_menu_permission('medical_records', 'consult')
    )
    AND EXISTS (
      SELECT 1
      FROM public.patients p
      WHERE p.id = patient_id
        AND p.organization_id = patient_status_history.organization_id
        AND (
          public.medsync_user_has_branch_access(p.organization_id, p.origin_branch_id)
          OR (
            p.sharing_mode = 'model_b_shared'
            AND EXISTS (
              SELECT 1
              FROM public.patient_branch_access pba
              WHERE pba.patient_id = p.id
                AND public.medsync_user_has_branch_access(p.organization_id, pba.branch_id)
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS "License write guard insert" ON public.patient_status_history;
CREATE POLICY "License write guard insert" ON public.patient_status_history
  AS RESTRICTIVE
  FOR INSERT
  WITH CHECK (public.medsync_org_has_active_write_access(organization_id));

DROP POLICY IF EXISTS "License write guard update" ON public.patient_status_history;
CREATE POLICY "License write guard update" ON public.patient_status_history
  AS RESTRICTIVE
  FOR UPDATE
  USING (public.medsync_org_has_active_write_access(organization_id))
  WITH CHECK (public.medsync_org_has_active_write_access(organization_id));

DROP POLICY IF EXISTS "License write guard delete" ON public.patient_status_history;
CREATE POLICY "License write guard delete" ON public.patient_status_history
  AS RESTRICTIVE
  FOR DELETE
  USING (public.medsync_org_has_active_write_access(organization_id));

REVOKE UPDATE, DELETE ON public.patient_status_history FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.medsync_prevent_patient_status_history_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'AUDIT_IMMUTABLE: O histórico de status do paciente é append-only e não pode ser alterado ou excluído.';
END;
$$;

DROP TRIGGER IF EXISTS trg_patient_status_history_immutable ON public.patient_status_history;
CREATE TRIGGER trg_patient_status_history_immutable
  BEFORE UPDATE OR DELETE ON public.patient_status_history
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_prevent_patient_status_history_mutation();

-- --------------------------------------------------------------------
-- 3. GUARDA DE TRANSIÇÃO DIRETA DE IS_ACTIVE EM PUBLIC.PATIENTS
-- --------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.medsync_guard_patient_status_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_via_rpc BOOLEAN := (current_setting('app.medsync_patient_status_rpc', true) = '1');
  v_is_privileged_backend BOOLEAN := (
    COALESCE(auth.role(), '') = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin')
  );
  v_actor RECORD;
BEGIN
  IF OLD.is_active IS NOT DISTINCT FROM NEW.is_active THEN
    RETURN NEW;
  END IF;

  IF v_via_rpc THEN
    RETURN NEW;
  END IF;

  IF NOT v_is_privileged_backend THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'AUTH_REQUIRED: Autenticação obrigatória para alterar status do paciente.';
    END IF;

    IF NOT public.medsync_has_menu_permission('patients', 'admin') THEN
      RAISE EXCEPTION 'RBAC_DENIED: Usuário sem permissão administrativa para inativar ou reativar pacientes.';
    END IF;
  END IF;

  IF NEW.is_active = false AND length(trim(COALESCE(NEW.deactivation_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'REASON_REQUIRED: É obrigatório informar uma justificativa válida (mínimo 5 caracteres) ao inativar o paciente.';
  END IF;

  IF auth.uid() IS NOT NULL THEN
    SELECT id, full_name, role_code INTO v_actor
    FROM public.user_profiles
    WHERE user_id = auth.uid() AND is_active = true
    LIMIT 1;
  END IF;

  IF NEW.is_active = false THEN
    NEW.deactivated_at := COALESCE(NEW.deactivated_at, now());
    NEW.deactivated_by := COALESCE(NEW.deactivated_by, v_actor.id);
    NEW.deactivated_by_name := COALESCE(NULLIF(trim(COALESCE(NEW.deactivated_by_name, '')), ''), v_actor.full_name, 'Administrador');
    NEW.deactivation_reason := trim(NEW.deactivation_reason);
  ELSE
    NEW.reactivated_at := COALESCE(NEW.reactivated_at, now());
    NEW.reactivated_by := COALESCE(NEW.reactivated_by, v_actor.id);
    NEW.reactivated_by_name := COALESCE(NULLIF(trim(COALESCE(NEW.reactivated_by_name, '')), ''), v_actor.full_name, 'Administrador');
  END IF;

  INSERT INTO public.patient_status_history (
    organization_id,
    branch_id,
    patient_id,
    action,
    previous_is_active,
    new_is_active,
    reason,
    actor_user_id,
    actor_profile_id,
    actor_name,
    actor_role
  )
  VALUES (
    NEW.organization_id,
    NEW.origin_branch_id,
    NEW.id,
    CASE WHEN NEW.is_active = false THEN 'inactivated' ELSE 'reactivated' END,
    OLD.is_active,
    NEW.is_active,
    CASE WHEN NEW.is_active = false THEN NEW.deactivation_reason ELSE NULLIF(trim(COALESCE(NEW.deactivation_reason, '')), '') END,
    auth.uid(),
    v_actor.id,
    COALESCE(v_actor.full_name, 'Sistema'),
    v_actor.role_code
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_patients_guard_status_transition ON public.patients;
CREATE TRIGGER trg_patients_guard_status_transition
  BEFORE UPDATE ON public.patients
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_guard_patient_status_transition();

-- --------------------------------------------------------------------
-- 4. RPC CANÔNICA PARA INATIVAR / REATIVAR PACIENTE COM AUDITORIA
-- --------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.medsync_set_patient_active_status(
  p_patient_id UUID,
  p_is_active BOOLEAN,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.user_profiles;
  v_patient public.patients;
  v_updated public.patients;
  v_now TIMESTAMPTZ := now();
  v_clean_reason TEXT := NULLIF(trim(COALESCE(p_reason, '')), '');
  v_has_branch_access BOOLEAN := false;
  v_action TEXT;
BEGIN
  IF p_patient_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'PATIENT_ID_REQUIRED', 'error', 'Identificador do paciente obrigatório.');
  END IF;

  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'AUTH_REQUIRED', 'error', 'Sessão expirada ou não autenticada.');
  END IF;

  SELECT *
  INTO v_actor
  FROM public.user_profiles up
  WHERE up.user_id = auth.uid()
    AND up.is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'USER_INACTIVE', 'error', 'Perfil de usuário inválido ou inativo.');
  END IF;

  SELECT *
  INTO v_patient
  FROM public.patients p
  WHERE p.id = p_patient_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'PATIENT_NOT_FOUND', 'error', 'Paciente não encontrado.');
  END IF;

  IF NOT public.medsync_can_access_org(v_patient.organization_id) THEN
    RETURN jsonb_build_object('success', false, 'code', 'TENANT_FORBIDDEN', 'error', 'Acesso negado ao paciente de outra organização.');
  END IF;

  IF NOT public.medsync_org_has_active_write_access(v_patient.organization_id) THEN
    RETURN jsonb_build_object('success', false, 'code', 'LICENSE_READ_ONLY', 'error', 'Licença da clínica em modo somente leitura. Regularize a assinatura para alterar cadastros.');
  END IF;

  IF NOT public.medsync_has_menu_permission('patients', 'admin') THEN
    RETURN jsonb_build_object('success', false, 'code', 'RBAC_DENIED', 'error', 'Seu perfil não possui permissão administrativa para inativar ou reativar pacientes.');
  END IF;

  v_has_branch_access := (
    public.medsync_user_has_branch_access(v_patient.organization_id, v_patient.origin_branch_id)
    OR (
      v_patient.sharing_mode = 'model_b_shared'
      AND EXISTS (
        SELECT 1
        FROM public.patient_branch_access pba
        WHERE pba.patient_id = v_patient.id
          AND public.medsync_user_has_branch_access(v_patient.organization_id, pba.branch_id)
      )
    )
  );

  IF NOT v_has_branch_access THEN
    RETURN jsonb_build_object('success', false, 'code', 'BRANCH_FORBIDDEN', 'error', 'Usuário sem acesso à unidade de origem deste paciente.');
  END IF;

  IF p_is_active = false AND length(COALESCE(v_clean_reason, '')) < 5 THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'REASON_REQUIRED',
      'error', 'Informe uma justificativa obrigatória (mínimo 5 caracteres) para inativar o paciente.'
    );
  END IF;

  IF v_patient.is_active IS NOT DISTINCT FROM p_is_active THEN
    RETURN jsonb_build_object(
      'success', true,
      'unchanged', true,
      'action', CASE WHEN p_is_active THEN 'reactivated' ELSE 'inactivated' END,
      'patient', to_jsonb(v_patient)
    );
  END IF;

  v_action := CASE WHEN p_is_active = false THEN 'inactivated' ELSE 'reactivated' END;

  PERFORM set_config('app.medsync_patient_status_rpc', '1', true);

  IF p_is_active = false THEN
    UPDATE public.patients
    SET
      is_active = false,
      deactivated_at = v_now,
      deactivated_by = v_actor.id,
      deactivated_by_name = v_actor.full_name,
      deactivation_reason = v_clean_reason,
      updated_at = v_now
    WHERE id = p_patient_id
    RETURNING * INTO v_updated;
  ELSE
    UPDATE public.patients
    SET
      is_active = true,
      reactivated_at = v_now,
      reactivated_by = v_actor.id,
      reactivated_by_name = v_actor.full_name,
      updated_at = v_now
    WHERE id = p_patient_id
    RETURNING * INTO v_updated;
  END IF;

  INSERT INTO public.patient_status_history (
    organization_id,
    branch_id,
    patient_id,
    action,
    previous_is_active,
    new_is_active,
    reason,
    actor_user_id,
    actor_profile_id,
    actor_name,
    actor_role,
    created_at
  )
  VALUES (
    v_updated.organization_id,
    v_updated.origin_branch_id,
    v_updated.id,
    v_action,
    v_patient.is_active,
    v_updated.is_active,
    COALESCE(v_clean_reason, CASE WHEN p_is_active THEN 'Reativação cadastral autorizada.' ELSE NULL END),
    auth.uid(),
    v_actor.id,
    v_actor.full_name,
    v_actor.role_code,
    v_now
  );

  INSERT INTO public.audit_logs (
    organization_id,
    user_id,
    user_role,
    action,
    entity,
    entity_id,
    details,
    created_at
  )
  VALUES (
    v_updated.organization_id,
    v_actor.id,
    v_actor.role_code,
    CASE WHEN p_is_active = false THEN 'inactivate_patient' ELSE 'reactivate_patient' END,
    'patients',
    v_updated.id,
    jsonb_build_object(
      'patient_name', v_updated.full_name,
      'previous_is_active', v_patient.is_active,
      'new_is_active', v_updated.is_active,
      'reason', v_clean_reason,
      'actor_name', v_actor.full_name
    ),
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'unchanged', false,
    'action', v_action,
    'patient', to_jsonb(v_updated)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_set_patient_active_status(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_set_patient_active_status(UUID, BOOLEAN, TEXT) TO authenticated, service_role;

-- --------------------------------------------------------------------
-- 5. BLOQUEIO NO BANCO PARA NOVAS OPERAÇÕES COM PACIENTE INATIVO
-- --------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.medsync_assert_patient_is_active(
  p_patient_id UUID,
  p_operation_label TEXT DEFAULT 'novas operações'
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pat RECORD;
BEGIN
  IF p_patient_id IS NULL THEN
    RETURN;
  END IF;

  SELECT id, full_name, is_active
  INTO v_pat
  FROM public.patients
  WHERE id = p_patient_id
  LIMIT 1;

  IF FOUND AND v_pat.is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'PATIENT_INACTIVE: O paciente "%" está INATIVO e não pode receber %. Reative o cadastro para continuar.', v_pat.full_name, p_operation_label;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_assert_patient_is_active(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_assert_patient_is_active(UUID, TEXT) TO authenticated, service_role;

-- 5.1 Appointments: bloqueia novo agendamento, troca para paciente inativo ou reabertura de agendamento encerrado/cancelado
CREATE OR REPLACE FUNCTION public.medsync_trg_appointments_active_patient()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.medsync_assert_patient_is_active(NEW.patient_id, 'novos agendamentos');
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.patient_id IS DISTINCT FROM OLD.patient_id THEN
      PERFORM public.medsync_assert_patient_is_active(NEW.patient_id, 'transferência de agendamento');
    ELSIF OLD.status IN ('cancelled', 'no_show', 'completed')
      AND NEW.status IN ('scheduled', 'confirmed', 'waiting_room', 'in_consultation') THEN
      PERFORM public.medsync_assert_patient_is_active(NEW.patient_id, 'reabertura ou reagendamento');
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_appointments_require_active_patient ON public.appointments;
CREATE TRIGGER trg_appointments_require_active_patient
  BEFORE INSERT OR UPDATE ON public.appointments
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_trg_appointments_active_patient();

-- 5.2 Waitlist: bloqueia inclusão/reativação na lista de espera para paciente inativo
CREATE OR REPLACE FUNCTION public.medsync_trg_waitlist_active_patient()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.medsync_assert_patient_is_active(NEW.patient_id, 'inclusão na lista de espera');
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.patient_id IS DISTINCT FROM OLD.patient_id
      OR (OLD.status NOT IN ('waiting', 'notified') AND NEW.status IN ('waiting', 'notified')) THEN
      PERFORM public.medsync_assert_patient_is_active(NEW.patient_id, 'reativação na lista de espera');
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_waitlist_require_active_patient ON public.waitlist;
CREATE TRIGGER trg_waitlist_require_active_patient
  BEFORE INSERT OR UPDATE ON public.waitlist
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_trg_waitlist_active_patient();

-- 5.3 Attendance Calls: bloqueia novas chamadas no painel para paciente inativo
CREATE OR REPLACE FUNCTION public.medsync_trg_attendance_calls_active_patient()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.medsync_assert_patient_is_active(NEW.patient_id, 'novas chamadas ou atendimentos');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_attendance_calls_require_active_patient ON public.attendance_calls;
CREATE TRIGGER trg_attendance_calls_require_active_patient
  BEFORE INSERT ON public.attendance_calls
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_trg_attendance_calls_active_patient();

-- 5.4 PEP, Anamnese, Antropometria, Receitas, Atestados, Exames e Documentos
CREATE OR REPLACE FUNCTION public.medsync_trg_clinical_records_active_patient()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_label TEXT := COALESCE(NULLIF(TG_ARGV[0], ''), 'novos registros clínicos');
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.medsync_assert_patient_is_active(NEW.patient_id, v_label);
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.patient_id IS DISTINCT FROM OLD.patient_id THEN
      PERFORM public.medsync_assert_patient_is_active(NEW.patient_id, v_label);
    ELSIF TG_TABLE_NAME = 'medical_records' AND OLD.status = 'draft' THEN
      PERFORM public.medsync_assert_patient_is_active(NEW.patient_id, 'alteração ou assinatura de rascunho clínico');
    ELSIF TG_TABLE_NAME IN ('patient_anamnesis_records', 'patient_anthropometric_measurements') THEN
      PERFORM public.medsync_assert_patient_is_active(NEW.patient_id, v_label);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_medical_records_require_active_patient ON public.medical_records;
CREATE TRIGGER trg_medical_records_require_active_patient
  BEFORE INSERT OR UPDATE ON public.medical_records
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_trg_clinical_records_active_patient('novas evoluções clínicas');

DROP TRIGGER IF EXISTS trg_anamnesis_require_active_patient ON public.patient_anamnesis_records;
CREATE TRIGGER trg_anamnesis_require_active_patient
  BEFORE INSERT OR UPDATE ON public.patient_anamnesis_records
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_trg_clinical_records_active_patient('registros de anamnese');

DROP TRIGGER IF EXISTS trg_anthropometry_require_active_patient ON public.patient_anthropometric_measurements;
CREATE TRIGGER trg_anthropometry_require_active_patient
  BEFORE INSERT OR UPDATE ON public.patient_anthropometric_measurements
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_trg_clinical_records_active_patient('avaliações físicas e antropométricas');

DROP TRIGGER IF EXISTS trg_prescriptions_require_active_patient ON public.prescriptions;
CREATE TRIGGER trg_prescriptions_require_active_patient
  BEFORE INSERT ON public.prescriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_trg_clinical_records_active_patient('novas prescrições e receitas');

DROP TRIGGER IF EXISTS trg_certificates_require_active_patient ON public.medical_certificates;
CREATE TRIGGER trg_certificates_require_active_patient
  BEFORE INSERT ON public.medical_certificates
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_trg_clinical_records_active_patient('novos atestados médicos');

DROP TRIGGER IF EXISTS trg_lab_orders_require_active_patient ON public.lab_orders;
CREATE TRIGGER trg_lab_orders_require_active_patient
  BEFORE INSERT ON public.lab_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_trg_clinical_records_active_patient('novas solicitações de exames');

DROP TRIGGER IF EXISTS trg_exam_results_require_active_patient ON public.exam_results;
CREATE TRIGGER trg_exam_results_require_active_patient
  BEFORE INSERT ON public.exam_results
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_trg_clinical_records_active_patient('novos resultados de exames');

DROP TRIGGER IF EXISTS trg_medical_documents_require_active_patient ON public.medical_documents;
CREATE TRIGGER trg_medical_documents_require_active_patient
  BEFORE INSERT ON public.medical_documents
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_trg_clinical_records_active_patient('novos documentos médicos');

-- 5.5 Financeiro: bloqueia novas cobranças (receivables) vinculadas a paciente inativo,
-- preservando baixa/cancelamento/consulta de lançamentos históricos já existentes.
CREATE OR REPLACE FUNCTION public.medsync_trg_financial_active_patient()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.patient_id IS NOT NULL AND COALESCE(NEW.transaction_type, 'receivable') = 'receivable' THEN
      PERFORM public.medsync_assert_patient_is_active(NEW.patient_id, 'novos lançamentos financeiros a receber');
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.patient_id IS NOT NULL
      AND NEW.patient_id IS DISTINCT FROM OLD.patient_id
      AND COALESCE(NEW.transaction_type, 'receivable') = 'receivable' THEN
      PERFORM public.medsync_assert_patient_is_active(NEW.patient_id, 'vinculação financeira');
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_financial_require_active_patient ON public.financial_transactions;
CREATE TRIGGER trg_financial_require_active_patient
  BEFORE INSERT OR UPDATE ON public.financial_transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_trg_financial_active_patient();

-- --------------------------------------------------------------------
-- 6. ATUALIZAÇÃO DAS RPCS OPERACIONAIS (AGENDAMENTO PÚBLICO E CHAMADA)
-- --------------------------------------------------------------------

-- 6.1 Agendamento online público: impede novo agendamento por CPF de paciente inativo
CREATE OR REPLACE FUNCTION public.medsync_public_book_appointment(
  p_org_slug TEXT,
  p_full_name TEXT,
  p_document_cpf TEXT,
  p_phone TEXT,
  p_email TEXT,
  p_start_time TIMESTAMPTZ,
  p_end_time TIMESTAMPTZ,
  p_notes TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id UUID;
  v_branch_id UUID;
  v_prof_id UUID;
  v_service_id UUID;
  v_patient_id UUID;
  v_patient_is_active BOOLEAN;
  v_appointment_id UUID;
  v_cpf_digits TEXT;
  v_formatted_cpf TEXT;
BEGIN
  v_cpf_digits := regexp_replace(COALESCE(p_document_cpf, ''), '[^0-9]', '', 'g');
  IF length(v_cpf_digits) <> 11 OR length(trim(COALESCE(p_full_name, ''))) < 3 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Dados inválidos para agendamento.');
  END IF;

  v_formatted_cpf := substring(v_cpf_digits from 1 for 3) || '.' ||
                     substring(v_cpf_digits from 4 for 3) || '.' ||
                     substring(v_cpf_digits from 7 for 3) || '-' ||
                     substring(v_cpf_digits from 10 for 2);

  SELECT o.id INTO v_org_id
  FROM public.organizations o
  WHERE o.slug = COALESCE(NULLIF(trim(p_org_slug), ''), 'dr-newton-mureb')
    AND o.status IN ('active', 'trial')
  LIMIT 1;

  IF v_org_id IS NULL OR NOT public.medsync_org_has_active_write_access(v_org_id) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Clínica indisponível para agendamento online no momento.');
  END IF;

  SELECT b.id INTO v_branch_id
  FROM public.branches b
  WHERE b.organization_id = v_org_id AND b.is_active = true
  ORDER BY b.is_headquarters DESC, b.created_at ASC
  LIMIT 1;

  SELECT pr.id INTO v_prof_id
  FROM public.professionals pr
  WHERE pr.organization_id = v_org_id AND pr.is_active = true
  ORDER BY pr.created_at ASC
  LIMIT 1;

  SELECT s.id INTO v_service_id
  FROM public.services s
  WHERE s.organization_id = v_org_id AND s.is_active = true
  ORDER BY s.created_at ASC
  LIMIT 1;

  IF v_branch_id IS NULL OR v_prof_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Unidade ou profissional indisponível.');
  END IF;

  SELECT p.id, p.is_active
  INTO v_patient_id, v_patient_is_active
  FROM public.patients p
  WHERE p.organization_id = v_org_id
    AND regexp_replace(p.document_cpf, '[^0-9]', '', 'g') = v_cpf_digits
  LIMIT 1;

  IF v_patient_id IS NOT NULL AND v_patient_is_active IS NOT TRUE THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'PATIENT_INACTIVE',
      'error', 'Cadastro de paciente inativo nesta clínica. Entre em contato com a recepção para reativar seu cadastro.'
    );
  END IF;

  IF v_patient_id IS NULL THEN
    INSERT INTO public.patients (
      organization_id, origin_branch_id, full_name, document_cpf,
      phone, whatsapp, email, lgpd_consent, lgpd_consent_date, sharing_mode, administrative_notes
    )
    VALUES (
      v_org_id, v_branch_id, trim(p_full_name), v_formatted_cpf,
      trim(p_phone), trim(p_phone), NULLIF(trim(COALESCE(p_email, '')), ''),
      true, now(), 'model_b_shared', NULLIF(trim(COALESCE(p_notes, '')), '')
    )
    RETURNING id INTO v_patient_id;
  END IF;

  INSERT INTO public.appointments (
    organization_id, branch_id, patient_id, professional_id, service_id,
    start_time, end_time, status, appointment_type, notes
  )
  VALUES (
    v_org_id, v_branch_id, v_patient_id, v_prof_id, v_service_id,
    p_start_time, p_end_time, 'scheduled', 'presencial', p_notes
  )
  RETURNING id INTO v_appointment_id;

  RETURN jsonb_build_object('success', true, 'appointment_id', v_appointment_id);
END;
$$;

-- 6.2 Painel de Chamada: ignora pacientes inativos na seleção automática e bloqueia chamada explícita
CREATE OR REPLACE FUNCTION public.medsync_call_panel_call_patient(
  p_organization_id UUID,
  p_branch_id UUID DEFAULT NULL,
  p_professional_id UUID DEFAULT NULL,
  p_room_id UUID DEFAULT NULL,
  p_appointment_id UUID DEFAULT NULL,
  p_confirm_auto_close BOOLEAN DEFAULT false,
  p_allow_recall BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.user_profiles;
  v_now TIMESTAMPTZ := now();
  v_today_sp DATE := (v_now AT TIME ZONE 'America/Sao_Paulo')::date;
  v_prof_id UUID := p_professional_id;
  v_branch_id UUID := p_branch_id;
  v_room_id UUID := p_room_id;
  v_appt RECORD;
  v_active_in_progress RECORD;
  v_active_called RECORD;
  v_closed_session JSONB := NULL;
  v_auto_delay INTEGER := 120;
  v_patient_name TEXT;
  v_patient_is_active BOOLEAN;
  v_prof_name TEXT;
  v_room_name TEXT;
  v_procedure_name TEXT;
  v_call_row public.attendance_calls;
  v_event_type TEXT := 'called';
  v_duration_secs INTEGER;
BEGIN
  IF p_appointment_id IS NOT NULL THEN
    SELECT a.*
    INTO v_appt
    FROM public.appointments a
    WHERE a.id = p_appointment_id
    LIMIT 1;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'code', 'APPOINTMENT_NOT_FOUND', 'error', 'Agendamento não encontrado.');
    END IF;

    IF v_appt.organization_id <> p_organization_id THEN
      RAISE EXCEPTION 'TENANT_FORBIDDEN: Agendamento pertence a outra organização.';
    END IF;

    v_branch_id := v_appt.branch_id;
    v_prof_id := COALESCE(p_professional_id, v_appt.professional_id);
  END IF;

  v_actor := public.medsync_assert_call_panel_actor(p_organization_id, v_branch_id);

  IF v_prof_id IS NULL THEN
    SELECT pr.id INTO v_prof_id
    FROM public.professionals pr
    WHERE pr.organization_id = p_organization_id AND pr.is_active = true
    ORDER BY pr.created_at ASC
    LIMIT 1;
  END IF;

  IF v_prof_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'PROFESSIONAL_REQUIRED', 'error', 'Selecione um médico ativo para realizar a chamada.');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('call_panel:' || p_organization_id::text || ':' || v_prof_id::text));

  SELECT COALESCE(cps.auto_start_delay_seconds, 120)
  INTO v_auto_delay
  FROM public.call_panel_settings cps
  WHERE cps.organization_id = p_organization_id
    AND (cps.branch_id = v_branch_id OR cps.branch_id IS NULL)
  ORDER BY (cps.branch_id IS NOT NULL) DESC
  LIMIT 1;
  v_auto_delay := COALESCE(v_auto_delay, 120);

  IF p_appointment_id IS NULL THEN
    SELECT a.*
    INTO v_appt
    FROM public.appointments a
    JOIN public.patients p ON p.id = a.patient_id
    WHERE a.organization_id = p_organization_id
      AND a.professional_id = v_prof_id
      AND (v_branch_id IS NULL OR a.branch_id = v_branch_id)
      AND (a.start_time AT TIME ZONE 'America/Sao_Paulo')::date = v_today_sp
      AND a.status IN ('waiting_room', 'confirmed', 'scheduled')
      AND p.is_active = true
      AND NOT EXISTS (
        SELECT 1
        FROM public.attendance_calls ac
        WHERE ac.appointment_id = a.id
          AND ac.status IN ('em_andamento', 'concluido')
      )
    ORDER BY
      CASE a.status
        WHEN 'waiting_room' THEN 0
        WHEN 'confirmed' THEN 1
        ELSE 2
      END,
      a.start_time ASC,
      a.created_at ASC
    LIMIT 1;

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'QUEUE_EMPTY',
        'error', 'Não há pacientes ativos elegíveis aguardando na fila de hoje para este médico.'
      );
    END IF;
    v_branch_id := v_appt.branch_id;
  ELSE
    SELECT p.is_active
    INTO v_patient_is_active
    FROM public.patients p
    WHERE p.id = v_appt.patient_id
    LIMIT 1;

    IF v_patient_is_active IS NOT TRUE THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'PATIENT_INACTIVE',
        'error', 'Este paciente está INATIVO e não pode ser chamado para novos atendimentos.'
      );
    END IF;

    IF v_appt.status IN ('cancelled', 'no_show', 'completed') THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'APPOINTMENT_TERMINAL',
        'error', 'Este agendamento está finalizado, cancelado ou marcado como falta.'
      );
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.attendance_calls ac
      WHERE ac.appointment_id = v_appt.id
        AND ac.status IN ('em_andamento', 'concluido')
    ) THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'APPOINTMENT_ALREADY_ATTENDED',
        'error', 'Este agendamento já possui atendimento em andamento ou concluído.'
      );
    END IF;
  END IF;

  SELECT *
  INTO v_active_in_progress
  FROM public.attendance_calls ac
  WHERE ac.organization_id = p_organization_id
    AND ac.professional_id = v_prof_id
    AND ac.status = 'em_andamento'
  FOR UPDATE;

  IF FOUND THEN
    IF p_confirm_auto_close IS NOT TRUE THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'ACTIVE_CONSULTATION_EXISTS',
        'error', 'Existe um atendimento em andamento para este médico. Ao chamar outro paciente, o atendimento atual será encerrado automaticamente. Deseja continuar?',
        'active_attendance', to_jsonb(v_active_in_progress)
      );
    END IF;

    v_duration_secs := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_now - v_active_in_progress.started_at)))::integer);

    UPDATE public.attendance_calls
    SET
      status = 'concluido',
      ended_at = v_now,
      duration_seconds = v_duration_secs,
      end_origin = 'automatic',
      auto_end_reason = 'new_call_started',
      ended_by = v_actor.id,
      updated_at = v_now
    WHERE id = v_active_in_progress.id
    RETURNING to_jsonb(attendance_calls.*) INTO v_closed_session;

    UPDATE public.appointments
    SET status = 'completed', updated_at = v_now
    WHERE id = v_active_in_progress.appointment_id;

    INSERT INTO public.attendance_call_events (
      organization_id, branch_id, attendance_call_id, appointment_id, patient_id, professional_id,
      room_id, patient_name, professional_name, room_name, procedure_name,
      event_type, actor_user_profile_id, actor_name, notes
    )
    VALUES (
      v_active_in_progress.organization_id, v_active_in_progress.branch_id, v_active_in_progress.id,
      v_active_in_progress.appointment_id, v_active_in_progress.patient_id, v_active_in_progress.professional_id,
      v_active_in_progress.room_id, v_active_in_progress.patient_name_snapshot, v_active_in_progress.professional_name_snapshot,
      v_active_in_progress.room_name_snapshot, v_active_in_progress.procedure_name_snapshot,
      'completed_auto', v_actor.id, v_actor.full_name,
      'Encerrado automaticamente ao chamar próximo paciente.'
    );
  END IF;

  SELECT COALESCE(NULLIF(trim(p.social_name), ''), p.full_name)
  INTO v_patient_name
  FROM public.patients p
  WHERE p.id = v_appt.patient_id;

  SELECT pr.full_name
  INTO v_prof_name
  FROM public.professionals pr
  WHERE pr.id = v_prof_id;

  v_room_id := COALESCE(p_room_id, v_appt.room_id);
  IF v_room_id IS NULL THEN
    SELECT r.id INTO v_room_id
    FROM public.rooms r
    WHERE r.organization_id = p_organization_id
      AND r.branch_id = v_branch_id
      AND r.is_active = true
    ORDER BY r.created_at ASC
    LIMIT 1;
  END IF;

  IF v_room_id IS NOT NULL THEN
    SELECT r.name INTO v_room_name FROM public.rooms r WHERE r.id = v_room_id;
  END IF;
  v_room_name := COALESCE(NULLIF(trim(v_room_name), ''), 'Consultório 01');

  IF v_appt.service_id IS NOT NULL THEN
    SELECT s.name INTO v_procedure_name FROM public.services s WHERE s.id = v_appt.service_id;
  END IF;
  v_procedure_name := COALESCE(NULLIF(trim(v_procedure_name), ''), 'Consulta Médica');

  SELECT *
  INTO v_active_called
  FROM public.attendance_calls ac
  WHERE ac.organization_id = p_organization_id
    AND ac.professional_id = v_prof_id
    AND ac.status = 'chamado'
  FOR UPDATE;

  IF FOUND THEN
    IF v_active_called.appointment_id = v_appt.id THEN
      IF p_allow_recall IS NOT TRUE THEN
        RETURN jsonb_build_object(
          'success', false,
          'code', 'ALREADY_CALLED_SAME_PATIENT',
          'error', 'Este paciente já está sendo chamado no painel. Confirme se deseja chamar novamente.',
          'attendance', to_jsonb(v_active_called)
        );
      END IF;

      UPDATE public.attendance_calls
      SET
        room_id = v_room_id,
        room_name_snapshot = v_room_name,
        called_at = v_now,
        call_count = call_count + 1,
        auto_start_delay_seconds = v_auto_delay,
        last_called_by = v_actor.id,
        updated_at = v_now
      WHERE id = v_active_called.id
      RETURNING * INTO v_call_row;

      v_event_type := 'recalled';
    ELSE
      UPDATE public.attendance_calls
      SET
        status = 'cancelado',
        cancelled_by = v_actor.id,
        cancellation_reason = 'Substituído pela chamada do próximo paciente.',
        updated_at = v_now
      WHERE id = v_active_called.id;

      INSERT INTO public.attendance_call_events (
        organization_id, branch_id, attendance_call_id, appointment_id, patient_id, professional_id,
        room_id, patient_name, professional_name, room_name, procedure_name,
        event_type, actor_user_profile_id, actor_name, notes
      )
      VALUES (
        v_active_called.organization_id, v_active_called.branch_id, v_active_called.id,
        v_active_called.appointment_id, v_active_called.patient_id, v_active_called.professional_id,
        v_active_called.room_id, v_active_called.patient_name_snapshot, v_active_called.professional_name_snapshot,
        v_active_called.room_name_snapshot, v_active_called.procedure_name_snapshot,
        'cancelled', v_actor.id, v_actor.full_name,
        'Chamada anterior substituída antes do início.'
      );
    END IF;
  END IF;

  IF v_call_row.id IS NULL THEN
    UPDATE public.attendance_calls
    SET
      professional_id = v_prof_id,
      room_id = v_room_id,
      patient_name_snapshot = COALESCE(v_patient_name, 'Paciente'),
      professional_name_snapshot = COALESCE(v_prof_name, 'Médico'),
      room_name_snapshot = v_room_name,
      procedure_name_snapshot = v_procedure_name,
      status = 'chamado',
      called_at = v_now,
      call_count = GREATEST(call_count, 0) + 1,
      auto_start_delay_seconds = v_auto_delay,
      last_called_by = v_actor.id,
      updated_at = v_now
    WHERE appointment_id = v_appt.id
      AND status = 'aguardando'
    RETURNING * INTO v_call_row;

    IF v_call_row.id IS NULL THEN
      INSERT INTO public.attendance_calls (
        organization_id, branch_id, appointment_id, patient_id, professional_id,
        room_id, service_id,
        patient_name_snapshot, professional_name_snapshot, room_name_snapshot, procedure_name_snapshot,
        attendance_date, status, called_at, call_count, auto_start_delay_seconds, last_called_by
      )
      VALUES (
        p_organization_id, v_branch_id, v_appt.id, v_appt.patient_id, v_prof_id,
        v_room_id, v_appt.service_id,
        COALESCE(v_patient_name, 'Paciente'),
        COALESCE(v_prof_name, 'Médico'),
        v_room_name,
        v_procedure_name,
        (v_appt.start_time AT TIME ZONE 'America/Sao_Paulo')::date,
        'chamado',
        v_now,
        1,
        v_auto_delay,
        v_actor.id
      )
      RETURNING * INTO v_call_row;
    END IF;

    v_event_type := 'called';
  END IF;

  UPDATE public.appointments
  SET
    room_id = COALESCE(v_room_id, room_id),
    status = CASE WHEN status IN ('scheduled', 'confirmed') THEN 'waiting_room' ELSE status END,
    updated_at = v_now
  WHERE id = v_appt.id;

  INSERT INTO public.attendance_call_events (
    organization_id, branch_id, attendance_call_id, appointment_id, patient_id, professional_id,
    room_id, patient_name, professional_name, room_name, procedure_name,
    event_type, actor_user_profile_id, actor_name, notes
  )
  VALUES (
    v_call_row.organization_id, v_call_row.branch_id, v_call_row.id,
    v_call_row.appointment_id, v_call_row.patient_id, v_call_row.professional_id,
    v_call_row.room_id, v_call_row.patient_name_snapshot, v_call_row.professional_name_snapshot,
    v_call_row.room_name_snapshot, v_call_row.procedure_name_snapshot,
    v_event_type, v_actor.id, v_actor.full_name,
    CASE WHEN v_event_type = 'recalled' THEN 'Rechamada do paciente no painel.' ELSE 'Paciente chamado no painel.' END
  );

  RETURN jsonb_build_object(
    'success', true,
    'event_type', v_event_type,
    'attendance', to_jsonb(v_call_row),
    'auto_closed_attendance', v_closed_session
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.medsync_call_panel_call_patient(UUID, UUID, UUID, UUID, UUID, BOOLEAN, BOOLEAN) TO authenticated;
