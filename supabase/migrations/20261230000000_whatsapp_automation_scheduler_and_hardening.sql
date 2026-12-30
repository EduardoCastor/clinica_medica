-- ============================================================================
-- NexClin — INFRAESTRUTURA DE AGENDAMENTO E PROCESSAMENTO AUTOMÁTICO WHATSAPP
-- Migration incremental e não destrutiva:
--   20261230000000_whatsapp_automation_scheduler_and_hardening.sql
--
-- Regras absolutas atendidas:
--   - NÃO executa DROP TABLE, TRUNCATE, DELETE nem altera registros históricos.
--   - NÃO modifica credenciais, configurações ou dados de nenhuma clínica.
--   - NÃO altera nem desabilita políticas RLS existentes.
--   - Todas as novas RPCs administrativas rodam com SECURITY DEFINER e têm
--     EXECUTE restrito exclusivamente a service_role.
-- ============================================================================

BEGIN;

-- 1. Evolução incremental de metadados de processamento e diagnóstico na fila
ALTER TABLE public.whatsapp_automation_executions
  ADD COLUMN IF NOT EXISTS event_type VARCHAR(60),
  ADD COLUMN IF NOT EXISTS source_event_ref VARCHAR(120),
  ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS locked_by VARCHAR(120),
  ADD COLUMN IF NOT EXISTS last_attempt_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS provider_status_code INTEGER,
  ADD COLUMN IF NOT EXISTS provider_error_code VARCHAR(80);

-- 2. Índices de performance para busca segura, locking concorrente e diagnóstico
CREATE INDEX IF NOT EXISTS idx_whatsapp_exec_claim_queue
  ON public.whatsapp_automation_executions (status, scheduled_for, next_attempt_at)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_whatsapp_exec_stale_processing
  ON public.whatsapp_automation_executions (status, locked_at)
  WHERE status = 'processing';

CREATE INDEX IF NOT EXISTS idx_whatsapp_exec_org_created
  ON public.whatsapp_automation_executions (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_whatsapp_exec_org_apt_pending
  ON public.whatsapp_automation_executions (organization_id, appointment_id, status)
  WHERE appointment_id IS NOT NULL AND status = 'pending';

-- 3. Atualização compatível da view v_whatsapp_orchestrator_queue
--    Mantém todas as colunas originais na mesma ordem e apenas acrescenta novas
--    colunas diagnósticas ao final. NUNCA expõe megaapi_token nem instance_key.
CREATE OR REPLACE VIEW public.v_whatsapp_orchestrator_queue AS
SELECT
  e.id AS execution_id,
  e.organization_id,
  e.branch_id,
  e.trigger_id,
  e.patient_id,
  e.appointment_id,
  e.patient_name,
  e.patient_phone,
  e.step_number,
  e.scheduled_for,
  e.status AS execution_status,
  e.attempt_count,
  e.max_attempts,
  e.idempotency_key,
  t.name AS trigger_name,
  t.category AS trigger_category,
  t.event_type,
  t.total_sends,
  t.window_start,
  t.window_end,
  t.timezone,
  t.allowed_days,
  t.outside_window_policy,
  t.smart_rules,
  mt.id AS template_id,
  mt.name AS template_name,
  mt.category AS template_category,
  mt.content AS template_content,
  mt.is_active AS template_is_active,
  c.trade_name AS clinic_trade_name,
  b.name AS branch_name,
  b.street AS branch_street,
  b.number AS branch_number,
  b.neighborhood AS branch_neighborhood,
  b.city AS branch_city,
  b.state AS branch_state,
  a.start_time AS appointment_start_time,
  a.status AS appointment_status,
  p.full_name AS professional_name,
  e.source_event_ref,
  e.last_attempt_at,
  e.next_attempt_at,
  e.provider_status_code,
  e.provider_error_code,
  e.locked_at,
  e.locked_by
FROM public.whatsapp_automation_executions e
JOIN public.whatsapp_automation_triggers t ON t.id = e.trigger_id
LEFT JOIN public.message_templates mt ON mt.id = t.template_id
LEFT JOIN public.clinics c ON c.organization_id = e.organization_id
LEFT JOIN public.branches b ON b.id = COALESCE(e.branch_id, t.branch_id)
LEFT JOIN public.appointments a ON a.id = e.appointment_id
LEFT JOIN public.professionals p ON p.id = a.professional_id
WHERE t.status = 'active'
  AND e.status = 'pending'
  AND e.scheduled_for <= now()
  AND (e.next_attempt_at IS NULL OR e.next_attempt_at <= now());

-- 4. RPC transacional para claim concorrente seguro (FOR UPDATE SKIP LOCKED)
--    Também recupera tarefas presas em "processing" após crash de worker.
--    Aceita p_organization_id opcional para isolamento estrito ou teste unitário por clínica.
CREATE OR REPLACE FUNCTION public.nexclin_claim_whatsapp_executions(
  p_worker_id TEXT,
  p_limit INTEGER DEFAULT 50,
  p_organization_id UUID DEFAULT NULL,
  p_stale_lock_minutes INTEGER DEFAULT 10
)
RETURNS TABLE (
  execution_id UUID,
  organization_id UUID,
  branch_id UUID,
  trigger_id UUID,
  patient_id UUID,
  appointment_id UUID,
  patient_name VARCHAR,
  patient_phone VARCHAR,
  step_number INTEGER,
  scheduled_for TIMESTAMPTZ,
  attempt_count INTEGER,
  max_attempts INTEGER,
  idempotency_key VARCHAR,
  event_type VARCHAR,
  source_event_ref VARCHAR,
  rendered_message TEXT,
  trigger_name VARCHAR,
  trigger_category VARCHAR,
  trigger_event_type VARCHAR,
  trigger_timezone VARCHAR,
  trigger_window_start VARCHAR,
  trigger_window_end VARCHAR,
  trigger_allowed_days JSONB,
  trigger_outside_window_policy VARCHAR,
  trigger_smart_rules JSONB,
  trigger_template_id UUID,
  trigger_template_category VARCHAR
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_worker TEXT := COALESCE(NULLIF(trim(p_worker_id), ''), 'scheduler-worker');
  v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  v_stale_mins INTEGER := LEAST(GREATEST(COALESCE(p_stale_lock_minutes, 10), 2), 120);
BEGIN
  -- 4a. Recupera locks expirados (se estourou max_attempts, marca como failed definitivo)
  UPDATE public.whatsapp_automation_executions e
  SET
    status = CASE
      WHEN e.attempt_count >= e.max_attempts THEN 'failed'
      ELSE 'pending'
    END,
    next_attempt_at = CASE
      WHEN e.attempt_count >= e.max_attempts THEN NULL
      ELSE now() + INTERVAL '5 minutes'
    END,
    locked_at = NULL,
    locked_by = NULL,
    provider_error_code = 'STALE_LOCK_RECOVERED',
    error_message = CASE
      WHEN e.attempt_count >= e.max_attempts
        THEN 'Processamento interrompido após atingir o limite máximo de tentativas.'
      ELSE 'Lock expirado recuperado automaticamente para nova tentativa controlada.'
    END,
    updated_at = now()
  WHERE e.status = 'processing'
    AND e.locked_at IS NOT NULL
    AND e.locked_at < (now() - make_interval(mins => v_stale_mins))
    AND (p_organization_id IS NULL OR e.organization_id = p_organization_id);

  -- 4b. Seleciona e trava atomicamente apenas registros elegíveis vencidos
  RETURN QUERY
  WITH candidate_ids AS (
    SELECT e.id
    FROM public.whatsapp_automation_executions e
    JOIN public.whatsapp_automation_triggers t
      ON t.id = e.trigger_id
     AND t.organization_id = e.organization_id
    WHERE e.status = 'pending'
      AND t.status = 'active'
      AND e.scheduled_for <= now()
      AND (e.next_attempt_at IS NULL OR e.next_attempt_at <= now())
      AND e.attempt_count < e.max_attempts
      AND (p_organization_id IS NULL OR e.organization_id = p_organization_id)
    ORDER BY e.scheduled_for ASC, e.created_at ASC
    LIMIT v_limit
    FOR UPDATE OF e SKIP LOCKED
  ),
  claimed AS (
    UPDATE public.whatsapp_automation_executions e
    SET
      status = 'processing',
      locked_at = now(),
      locked_by = v_worker,
      last_attempt_at = now(),
      attempt_count = e.attempt_count + 1,
      updated_at = now()
    FROM candidate_ids c
    WHERE e.id = c.id
    RETURNING e.*
  )
  SELECT
    cl.id AS execution_id,
    cl.organization_id,
    cl.branch_id,
    cl.trigger_id,
    cl.patient_id,
    cl.appointment_id,
    cl.patient_name,
    cl.patient_phone,
    cl.step_number,
    cl.scheduled_for,
    cl.attempt_count,
    cl.max_attempts,
    cl.idempotency_key,
    COALESCE(cl.event_type, t.event_type) AS event_type,
    cl.source_event_ref,
    cl.rendered_message,
    t.name AS trigger_name,
    t.category AS trigger_category,
    t.event_type AS trigger_event_type,
    t.timezone AS trigger_timezone,
    t.window_start AS trigger_window_start,
    t.window_end AS trigger_window_end,
    t.allowed_days AS trigger_allowed_days,
    t.outside_window_policy AS trigger_outside_window_policy,
    t.smart_rules AS trigger_smart_rules,
    t.template_id AS trigger_template_id,
    t.template_category AS trigger_template_category
  FROM claimed cl
  JOIN public.whatsapp_automation_triggers t
    ON t.id = cl.trigger_id
   AND t.organization_id = cl.organization_id
  ORDER BY cl.scheduled_for ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.nexclin_claim_whatsapp_executions(TEXT, INTEGER, UUID, INTEGER)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nexclin_claim_whatsapp_executions(TEXT, INTEGER, UUID, INTEGER)
  TO service_role;

-- 5. RPC para cancelar apenas pendências substituídas de um agendamento específico
--    (ex.: consulta reagendada ou cancelada). NUNCA altera registros já enviados.
CREATE OR REPLACE FUNCTION public.nexclin_cancel_superseded_appointment_executions(
  p_organization_id UUID,
  p_appointment_id UUID,
  p_reason TEXT DEFAULT 'Agendamento alterado ou cancelado antes do disparo.',
  p_keep_source_ref TEXT DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cancelled INTEGER := 0;
BEGIN
  IF p_organization_id IS NULL OR p_appointment_id IS NULL THEN
    RETURN 0;
  END IF;

  UPDATE public.whatsapp_automation_executions e
  SET
    status = 'cancelled',
    error_message = COALESCE(NULLIF(trim(p_reason), ''), 'Agendamento alterado ou cancelado.'),
    locked_at = NULL,
    locked_by = NULL,
    next_attempt_at = NULL,
    updated_at = now()
  WHERE e.organization_id = p_organization_id
    AND e.appointment_id = p_appointment_id
    AND e.status = 'pending'
    AND (p_keep_source_ref IS NULL OR COALESCE(e.source_event_ref, '') <> p_keep_source_ref);

  GET DIAGNOSTICS v_cancelled = ROW_COUNT;
  RETURN v_cancelled;
END;
$$;

REVOKE ALL ON FUNCTION public.nexclin_cancel_superseded_appointment_executions(UUID, UUID, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nexclin_cancel_superseded_appointment_executions(UUID, UUID, TEXT, TEXT)
  TO service_role;

-- 6. RPC read-only de diagnóstico agregado (sem PII, sem tokens, sem conteúdo)
CREATE OR REPLACE FUNCTION public.nexclin_whatsapp_queue_diagnostics(
  p_organization_id UUID DEFAULT NULL
)
RETURNS TABLE (
  organization_id UUID,
  status VARCHAR,
  event_type VARCHAR,
  total_count BIGINT,
  due_now_count BIGINT,
  oldest_scheduled_for TIMESTAMPTZ,
  newest_scheduled_for TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    e.organization_id,
    e.status,
    COALESCE(e.event_type, t.event_type)::VARCHAR AS event_type,
    COUNT(*)::BIGINT AS total_count,
    COUNT(*) FILTER (
      WHERE e.status = 'pending'
        AND e.scheduled_for <= now()
        AND (e.next_attempt_at IS NULL OR e.next_attempt_at <= now())
    )::BIGINT AS due_now_count,
    MIN(e.scheduled_for) AS oldest_scheduled_for,
    MAX(e.scheduled_for) AS newest_scheduled_for
  FROM public.whatsapp_automation_executions e
  LEFT JOIN public.whatsapp_automation_triggers t ON t.id = e.trigger_id
  WHERE p_organization_id IS NULL OR e.organization_id = p_organization_id
  GROUP BY e.organization_id, e.status, COALESCE(e.event_type, t.event_type);
$$;

REVOKE ALL ON FUNCTION public.nexclin_whatsapp_queue_diagnostics(UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nexclin_whatsapp_queue_diagnostics(UUID)
  TO service_role;

COMMIT;
