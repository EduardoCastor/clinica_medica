-- ============================================================================
-- NEXCLIN — INATIVAÇÃO LÓGICA E REATIVAÇÃO DE PACIENTES COM AUDITORIA E RLS
-- Migration: 20261203000000_patient_inactivation_and_audit.sql
--
-- OBJETIVOS:
--   1. Reutilizar public.patients.is_active e adicionar metadados completos de
--      inativação e reativação (deactivated_at, deactivated_by, deactivation_reason,
--      reactivated_at, reactivated_by) sem qualquer exclusão física ou em cascata.
--   2. Criar tabela imutável public.patient_status_audit_logs para trilha formal.
--   3. Criar RPC SECURITY DEFINER medsync_set_patient_active_status com validação
--      estrita de autenticação, tenant (organization_id), filial, RBAC, justificativa
--      obrigatória e proteção contra alteração direta de is_active fora do fluxo.
--   4. Blindar novos agendamentos, lista de espera, agendamento público online,
--      painel de chamada e novos registros clínicos contra pacientes inativos,
--      preservando integralmente todo o histórico existente para consulta.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. CAMPOS DE INATIVAÇÃO E REATIVAÇÃO EM public.patients
-- ----------------------------------------------------------------------------
ALTER TABLE public.patients
  ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deactivated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS deactivation_reason TEXT,
  ADD COLUMN IF NOT EXISTS reactivated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reactivated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

UPDATE public.patients
SET is_active = true
WHERE is_active IS NULL;

CREATE INDEX IF NOT EXISTS idx_patients_org_is_active_name
  ON public.patients (organization_id, is_active, full_name);

-- ----------------------------------------------------------------------------
-- 2. TABELA IMUTÁVEL DE AUDITORIA DE STATUS DO PACIENTE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.patient_status_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  action VARCHAR(20) NOT NULL CHECK (action IN ('inactivated', 'reactivated')),
  reason TEXT,
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_profile_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  actor_name VARCHAR(150),
  actor_role VARCHAR(40),
  previous_is_active BOOLEAN NOT NULL,
  new_is_active BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_patient_status_audit_org_patient_date
  ON public.patient_status_audit_logs (organization_id, patient_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_patient_status_audit_org_date
  ON public.patient_status_audit_logs (organization_id, created_at DESC);

ALTER TABLE public.patient_status_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Patient status audit logs select strict" ON public.patient_status_audit_logs;
CREATE POLICY "Patient status audit logs select strict"
  ON public.patient_status_audit_logs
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
      WHERE p.id = patient_status_audit_logs.patient_id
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

CREATE OR REPLACE FUNCTION public.medsync_prevent_patient_status_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_AUDIT_LOG: Registros de auditoria de status de paciente são imutáveis.';
END;
$$;

DROP TRIGGER IF EXISTS trg_patient_status_audit_logs_immutable ON public.patient_status_audit_logs;
CREATE TRIGGER trg_patient_status_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.patient_status_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_prevent_patient_status_audit_mutation();

-- ----------------------------------------------------------------------------
-- 3. PROTEÇÃO DE is_active CONTRA ALTERAÇÃO DIRETA FORA DA RPC DE AUDITORIA
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.medsync_guard_patient_active_status_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.is_active IS DISTINCT FROM NEW.is_active THEN
    IF COALESCE(current_setting('app.patient_status_rpc', true), '') <> 'on'
       AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
      RAISE EXCEPTION 'STATUS_CHANGE_FORBIDDEN: Utilize a ação oficial de Inativar/Reativar Paciente (medsync_set_patient_active_status) para alterar o status cadastral.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_patients_guard_active_status ON public.patients;
CREATE TRIGGER trg_patients_guard_active_status
  BEFORE UPDATE ON public.patients
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_guard_patient_active_status_change();

-- ----------------------------------------------------------------------------
-- 4. RPC SEGURA PARA INATIVAR E REATIVAR PACIENTE (SECURITY DEFINER)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.medsync_can_manage_patient_status()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
BEGIN
  IF NOT public.medsync_is_active_user() THEN
    RETURN false;
  END IF;

  v_role := public.medsync_current_role();
  RETURN (
    v_role = 'super_admin'
    OR public.medsync_has_menu_permission('patients', 'admin')
    OR public.medsync_has_menu_permission('patients', 'delete')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_can_manage_patient_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_can_manage_patient_status() TO authenticated;

CREATE OR REPLACE FUNCTION public.medsync_set_patient_active_status(
  p_patient_id UUID,
  p_target_active BOOLEAN,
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
  v_audit_id UUID;
BEGIN
  IF auth.uid() IS NULL OR NOT public.medsync_is_active_user() THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'UNAUTHORIZED',
      'error', 'Sessão inválida ou usuário inativo.'
    );
  END IF;

  IF p_patient_id IS NULL OR p_target_active IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_PARAMS',
      'error', 'Parâmetros inválidos para alteração de status do paciente.'
    );
  END IF;

  SELECT up.*
  INTO v_actor
  FROM public.user_profiles up
  WHERE up.auth_user_id = auth.uid()
    AND up.is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'ACTOR_NOT_FOUND',
      'error', 'Perfil de usuário não encontrado no banco.'
    );
  END IF;

  SELECT p.*
  INTO v_patient
  FROM public.patients p
  WHERE p.id = p_patient_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'PATIENT_NOT_FOUND',
      'error', 'Paciente não localizado no banco de dados.'
    );
  END IF;

  IF NOT public.medsync_can_access_org(v_patient.organization_id) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'TENANT_FORBIDDEN',
      'error', 'Acesso negado: paciente pertence a outra organização.'
    );
  END IF;

  v_has_branch_access :=
    public.medsync_user_has_branch_access(v_patient.organization_id, v_patient.origin_branch_id)
    OR (
      v_patient.sharing_mode = 'model_b_shared'
      AND EXISTS (
        SELECT 1
        FROM public.patient_branch_access pba
        WHERE pba.patient_id = v_patient.id
          AND public.medsync_user_has_branch_access(v_patient.organization_id, pba.branch_id)
      )
    );

  IF NOT v_has_branch_access THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'BRANCH_FORBIDDEN',
      'error', 'Sem permissão de filial para gerenciar o status deste paciente.'
    );
  END IF;

  IF NOT public.medsync_can_manage_patient_status() THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'PERMISSION_DENIED',
      'error', 'Seu perfil não possui permissão para inativar ou reativar pacientes.'
    );
  END IF;

  IF p_target_active = false AND v_patient.is_active = false THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'ALREADY_INACTIVE',
      'error', 'Este paciente já encontra-se com cadastro inativo.'
    );
  END IF;

  IF p_target_active = true AND v_patient.is_active = true THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'ALREADY_ACTIVE',
      'error', 'Este paciente já encontra-se ativo no sistema.'
    );
  END IF;

  IF p_target_active = false AND (v_clean_reason IS NULL OR length(v_clean_reason) < 3) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'REASON_REQUIRED',
      'error', 'Informe uma justificativa com pelo menos 3 caracteres para inativar o paciente.'
    );
  END IF;

  PERFORM set_config('app.patient_status_rpc', 'on', true);

  IF p_target_active = false THEN
    UPDATE public.patients
    SET
      is_active = false,
      deactivated_at = v_now,
      deactivated_by = auth.uid(),
      deactivation_reason = v_clean_reason,
      updated_at = v_now
    WHERE id = v_patient.id
    RETURNING * INTO v_updated;
  ELSE
    -- Preserva deactivated_at, deactivated_by e deactivation_reason anteriores para histórico
    UPDATE public.patients
    SET
      is_active = true,
      reactivated_at = v_now,
      reactivated_by = auth.uid(),
      updated_at = v_now
    WHERE id = v_patient.id
    RETURNING * INTO v_updated;
  END IF;

  INSERT INTO public.patient_status_audit_logs (
    organization_id,
    branch_id,
    patient_id,
    action,
    reason,
    actor_user_id,
    actor_profile_id,
    actor_name,
    actor_role,
    previous_is_active,
    new_is_active,
    created_at
  )
  VALUES (
    v_patient.organization_id,
    v_patient.origin_branch_id,
    v_patient.id,
    CASE WHEN p_target_active THEN 'reactivated' ELSE 'inactivated' END,
    COALESCE(v_clean_reason, CASE WHEN p_target_active THEN 'Reativação cadastral confirmada' ELSE NULL END),
    auth.uid(),
    v_actor.id,
    v_actor.full_name,
    v_actor.role_code,
    v_patient.is_active,
    v_updated.is_active,
    v_now
  )
  RETURNING id INTO v_audit_id;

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
    v_patient.organization_id,
    auth.uid(),
    v_actor.role_code,
    CASE WHEN p_target_active THEN 'reactivate_patient' ELSE 'inactivate_patient' END,
    'patient',
    v_patient.id,
    jsonb_build_object(
      'patient_name', v_patient.full_name,
      'document_cpf', v_patient.document_cpf,
      'previous_is_active', v_patient.is_active,
      'new_is_active', v_updated.is_active,
      'reason', COALESCE(v_clean_reason, ''),
      'actor_name', v_actor.full_name,
      'audit_log_id', v_audit_id
    ),
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'audit_log_id', v_audit_id,
    'patient', to_jsonb(v_updated)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_set_patient_active_status(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medsync_set_patient_active_status(UUID, BOOLEAN, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. BLOQUEIO BACKEND DE NOVAS OPERAÇÕES PARA PACIENTES INATIVOS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.medsync_assert_patient_is_active_for_new_ops()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_is_active BOOLEAN;
  v_should_check BOOLEAN := false;
BEGIN
  IF NEW.patient_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'appointments' THEN
    IF TG_OP = 'INSERT' THEN
      v_should_check := true;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.patient_id IS DISTINCT FROM OLD.patient_id THEN
        v_should_check := true;
      ELSIF OLD.status IN ('cancelled', 'no_show', 'completed')
        AND NEW.status IN ('scheduled', 'confirmed', 'waiting_room', 'in_consultation') THEN
        v_should_check := true;
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'waitlist' THEN
    IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.patient_id IS DISTINCT FROM OLD.patient_id) THEN
      v_should_check := true;
    END IF;
  ELSE
    -- Tabelas clínicas (novos registros não permitidos para paciente inativo)
    IF TG_OP = 'INSERT' THEN
      v_should_check := true;
    END IF;
  END IF;

  IF NOT v_should_check THEN
    RETURN NEW;
  END IF;

  SELECT p.is_active
  INTO v_is_active
  FROM public.patients p
  WHERE p.id = NEW.patient_id;

  IF NOT FOUND OR v_is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'PATIENT_INACTIVE: Operação bloqueada porque o cadastro do paciente encontra-se inativo.'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_appointments_require_active_patient ON public.appointments;
CREATE TRIGGER trg_appointments_require_active_patient
  BEFORE INSERT OR UPDATE OF patient_id, status ON public.appointments
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_assert_patient_is_active_for_new_ops();

DROP TRIGGER IF EXISTS trg_waitlist_require_active_patient ON public.waitlist;
CREATE TRIGGER trg_waitlist_require_active_patient
  BEFORE INSERT OR UPDATE OF patient_id ON public.waitlist
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_assert_patient_is_active_for_new_ops();

DROP TRIGGER IF EXISTS trg_medical_records_require_active_patient ON public.medical_records;
CREATE TRIGGER trg_medical_records_require_active_patient
  BEFORE INSERT ON public.medical_records
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_assert_patient_is_active_for_new_ops();

DROP TRIGGER IF EXISTS trg_anamnesis_require_active_patient ON public.patient_anamnesis_records;
CREATE TRIGGER trg_anamnesis_require_active_patient
  BEFORE INSERT ON public.patient_anamnesis_records
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_assert_patient_is_active_for_new_ops();

DROP TRIGGER IF EXISTS trg_anthropometry_require_active_patient ON public.patient_anthropometric_measurements;
CREATE TRIGGER trg_anthropometry_require_active_patient
  BEFORE INSERT ON public.patient_anthropometric_measurements
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_assert_patient_is_active_for_new_ops();

DROP TRIGGER IF EXISTS trg_prescriptions_require_active_patient ON public.prescriptions;
CREATE TRIGGER trg_prescriptions_require_active_patient
  BEFORE INSERT ON public.prescriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_assert_patient_is_active_for_new_ops();

DROP TRIGGER IF EXISTS trg_certificates_require_active_patient ON public.medical_certificates;
CREATE TRIGGER trg_certificates_require_active_patient
  BEFORE INSERT ON public.medical_certificates
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_assert_patient_is_active_for_new_ops();

DROP TRIGGER IF EXISTS trg_lab_orders_require_active_patient ON public.lab_orders;
CREATE TRIGGER trg_lab_orders_require_active_patient
  BEFORE INSERT ON public.lab_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_assert_patient_is_active_for_new_ops();

DROP TRIGGER IF EXISTS trg_exam_results_require_active_patient ON public.exam_results;
CREATE TRIGGER trg_exam_results_require_active_patient
  BEFORE INSERT ON public.exam_results
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_assert_patient_is_active_for_new_ops();

DROP TRIGGER IF EXISTS trg_medical_documents_require_active_patient ON public.medical_documents;
CREATE TRIGGER trg_medical_documents_require_active_patient
  BEFORE INSERT ON public.medical_documents
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_assert_patient_is_active_for_new_ops();

-- ----------------------------------------------------------------------------
-- 6. ATUALIZAR RPC PÚBLICA DE AGENDAMENTO PARA BLOQUEAR PACIENTES INATIVOS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.medsync_public_book_appointment(
  p_org_slug TEXT,
  p_full_name TEXT,
  p_document_cpf TEXT,
  p_phone TEXT,
  p_email TEXT DEFAULT NULL,
  p_start_time TIMESTAMPTZ DEFAULT now(),
  p_end_time TIMESTAMPTZ DEFAULT (now() + interval '50 minutes'),
  p_notes TEXT DEFAULT NULL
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
    RETURN jsonb_build_object('success', false, 'error', 'Dados do paciente inválidos para agendamento.');
  END IF;

  v_formatted_cpf := substr(v_cpf_digits, 1, 3) || '.' || substr(v_cpf_digits, 4, 3) || '.' || substr(v_cpf_digits, 7, 3) || '-' || substr(v_cpf_digits, 10, 2);

  SELECT o.id INTO v_org_id
  FROM public.organizations o
  WHERE o.slug = p_org_slug AND o.is_active = true
  LIMIT 1;

  IF v_org_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Clínica não encontrada.');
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
      'error', 'Não foi possível concluir o agendamento online. O cadastro deste paciente encontra-se inativo na clínica. Entre em contato com a recepção.'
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

GRANT EXECUTE ON FUNCTION public.medsync_public_book_appointment(TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 7. ATUALIZAR RPC DO PAINEL DE CHAMADA PARA IGNORAR/BLOQUEAR PACIENTE INATIVO
-- ----------------------------------------------------------------------------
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
  v_patient_is_active BOOLEAN;
  v_active_in_progress RECORD;
  v_active_called RECORD;
  v_closed_session JSONB := NULL;
  v_auto_delay INTEGER := 120;
  v_patient_name TEXT;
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

    SELECT p.is_active
    INTO v_patient_is_active
    FROM public.patients p
    WHERE p.id = v_appt.patient_id;

    IF COALESCE(v_patient_is_active, false) IS NOT TRUE THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'PATIENT_INACTIVE',
        'error', 'Este paciente está com cadastro INATIVO e não pode ser chamado para novo atendimento.'
      );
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
    JOIN public.patients pat
      ON pat.id = a.patient_id
     AND pat.is_active = true
    WHERE a.organization_id = p_organization_id
      AND a.professional_id = v_prof_id
      AND (v_branch_id IS NULL OR a.branch_id = v_branch_id)
      AND (a.start_time AT TIME ZONE 'America/Sao_Paulo')::date = v_today_sp
      AND a.status IN ('waiting_room', 'confirmed', 'scheduled')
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
        'error', 'Não há pacientes elegíveis aguardando na fila de hoje para este médico.'
      );
    END IF;
    v_branch_id := v_appt.branch_id;
  ELSE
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
