-- ============================================================================
-- NEXCLIN — AUDITORIA E EXCLUSÃO CONTROLADA DE AGENDAMENTOS DE TREINAMENTO
-- Projeto Supabase: ihebxlhbrihgzrjvwdwb
-- Data de corte: 21/12/2026 00:00:00 (America/Sao_Paulo)
--                Equivalente UTC: 2026-12-21T03:00:00Z
--
-- ATENÇÃO — NÃO EXECUTAR AUTOMATICAMENTE:
-- Este script foi preparado exclusivamente para revisão e aprovação humana
-- no SQL Editor do Supabase. Execute primeiro as Etapas A, B e C (somente
-- leitura). A Etapa D permanece comentada por segurança dentro de transação
-- BEGIN ... ROLLBACK para conferência antes de alterar para COMMIT.
--
-- TABELA REAL AUDITADA: public.appointments (coluna: start_time TIMESTAMPTZ)
-- RELACIONAMENTOS ENCONTRADOS NAS MIGRATIONS:
--   • ON DELETE CASCADE  (serão EXCLUÍDOS em cascata ao deletar appointment):
--       - public.attendance_calls (appointment_id NOT NULL)
--       - public.attendance_call_events (appointment_id NOT NULL)
--   • ON DELETE SET NULL (serão PRESERVADOS, apenas com appointment_id = NULL):
--       - public.medical_records
--       - public.messages
--       - public.financial_transactions
--       - public.whatsapp_automation_executions
--       - public.google_calendar_sync_logs
--   • INTEGRAÇÃO EXTERNA (NÃO apagada automaticamente):
--       - Eventos do Google Calendar vinculados via google_event_id / google_calendar_id
-- ============================================================================

-- ============================================================================
-- ETAPA A — DIAGNÓSTICO DETALHADO (SOMENTE LEITURA)
-- Lista todos os agendamentos anteriores a 21/12/2026 00:00:00 (America/Sao_Paulo)
-- ============================================================================
SELECT
  a.id AS appointment_id,
  o.name AS organization_name,
  a.organization_id,
  b.name AS branch_name,
  a.branch_id,
  p.full_name AS patient_name,
  a.patient_id,
  pr.full_name AS professional_name,
  a.professional_id,
  a.start_time AT TIME ZONE 'America/Sao_Paulo' AS start_time_sp,
  a.end_time AT TIME ZONE 'America/Sao_Paulo' AS end_time_sp,
  a.status,
  a.booking_origin,
  a.google_sync_status,
  a.google_calendar_id,
  a.google_event_id
FROM public.appointments a
LEFT JOIN public.organizations o ON o.id = a.organization_id
LEFT JOIN public.branches b ON b.id = a.branch_id
LEFT JOIN public.patients p ON p.id = a.patient_id
LEFT JOIN public.professionals pr ON pr.id = a.professional_id
WHERE a.start_time < ('2026-12-21 00:00:00'::timestamp AT TIME ZONE 'America/Sao_Paulo')
ORDER BY o.name NULLS LAST, b.name NULLS LAST, a.start_time ASC;

-- ============================================================================
-- ETAPA B — RESUMO MULTI-TENANT POR ORGANIZAÇÃO E FILIAL (SOMENTE LEITURA)
-- ============================================================================
SELECT
  o.name AS organization_name,
  a.organization_id,
  b.name AS branch_name,
  a.branch_id,
  COUNT(*) FILTER (
    WHERE a.start_time < ('2026-12-21 00:00:00'::timestamp AT TIME ZONE 'America/Sao_Paulo')
  ) AS qtd_antes_corte_excluir,
  COUNT(*) FILTER (
    WHERE a.start_time >= ('2026-12-21 00:00:00'::timestamp AT TIME ZONE 'America/Sao_Paulo')
  ) AS qtd_a_partir_corte_preservar,
  COUNT(DISTINCT a.patient_id) FILTER (
    WHERE a.start_time < ('2026-12-21 00:00:00'::timestamp AT TIME ZONE 'America/Sao_Paulo')
  ) AS pacientes_envolvidos_antes_corte
FROM public.appointments a
LEFT JOIN public.organizations o ON o.id = a.organization_id
LEFT JOIN public.branches b ON b.id = a.branch_id
GROUP BY o.name, a.organization_id, b.name, a.branch_id
ORDER BY o.name NULLS LAST, b.name NULLS LAST;

-- ============================================================================
-- ETAPA C — VERIFICAÇÃO DE INTEGRIDADE, CASCATAS E GOOGLE CALENDAR (SOMENTE LEITURA)
-- ============================================================================
WITH target_appointments AS (
  SELECT id, organization_id, branch_id, google_calendar_id, google_event_id, google_sync_status
  FROM public.appointments
  WHERE start_time < ('2026-12-21 00:00:00'::timestamp AT TIME ZONE 'America/Sao_Paulo')
)
SELECT 'appointments (EXCLUSAO DIRETA)' AS tabela_afetada, 'DELETE' AS efeito, COUNT(*)::bigint AS registros
FROM target_appointments
UNION ALL
SELECT 'attendance_calls (CASCADE — painel de chamadas)', 'DELETE CASCADE', COUNT(*)::bigint
FROM public.attendance_calls ac
JOIN target_appointments t ON t.id = ac.appointment_id
UNION ALL
SELECT 'attendance_call_events (CASCADE — log de chamadas)', 'DELETE CASCADE', COUNT(*)::bigint
FROM public.attendance_call_events ace
JOIN target_appointments t ON t.id = ace.appointment_id
UNION ALL
SELECT 'medical_records (prontuarios — PRESERVADOS)', 'SET NULL', COUNT(*)::bigint
FROM public.medical_records mr
JOIN target_appointments t ON t.id = mr.appointment_id
UNION ALL
SELECT 'financial_transactions (financeiro — PRESERVADOS)', 'SET NULL', COUNT(*)::bigint
FROM public.financial_transactions ft
JOIN target_appointments t ON t.id = ft.appointment_id
UNION ALL
SELECT 'messages (comunicacao — PRESERVADOS)', 'SET NULL', COUNT(*)::bigint
FROM public.messages m
JOIN target_appointments t ON t.id = m.appointment_id
UNION ALL
SELECT 'whatsapp_automation_executions (PRESERVADOS)', 'SET NULL', COUNT(*)::bigint
FROM public.whatsapp_automation_executions wae
JOIN target_appointments t ON t.id = wae.appointment_id
UNION ALL
SELECT 'google_calendar_sync_logs (PRESERVADOS)', 'SET NULL', COUNT(*)::bigint
FROM public.google_calendar_sync_logs gcl
JOIN target_appointments t ON t.id = gcl.appointment_id;

-- Relatório separado de eventos EXTERNOS do Google Calendar vinculados a agendamentos antigos
-- (Esses eventos NÃO serão removidos do Google Agenda pela exclusão no banco!)
SELECT
  o.name AS organization_name,
  b.name AS branch_name,
  a.id AS appointment_id,
  a.start_time AT TIME ZONE 'America/Sao_Paulo' AS start_time_sp,
  a.status,
  a.google_sync_status,
  a.google_calendar_id,
  a.google_event_id
FROM public.appointments a
LEFT JOIN public.organizations o ON o.id = a.organization_id
LEFT JOIN public.branches b ON b.id = a.branch_id
WHERE a.start_time < ('2026-12-21 00:00:00'::timestamp AT TIME ZONE 'America/Sao_Paulo')
  AND a.google_event_id IS NOT NULL
ORDER BY o.name NULLS LAST, a.start_time ASC;

-- Verificar se existem FKs adicionais no banco atual apontando para public.appointments
SELECT
  tc.table_schema,
  tc.table_name,
  kcu.column_name,
  rc.delete_rule,
  tc.constraint_name
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu
  ON tc.constraint_name = kcu.constraint_name
 AND tc.table_schema = kcu.table_schema
JOIN information_schema.constraint_column_usage ccu
  ON ccu.constraint_name = tc.constraint_name
 AND ccu.table_schema = tc.table_schema
JOIN information_schema.referential_constraints rc
  ON rc.constraint_name = tc.constraint_name
 AND rc.constraint_schema = tc.table_schema
WHERE tc.constraint_type = 'FOREIGN KEY'
  AND ccu.table_schema = 'public'
  AND ccu.table_name = 'appointments'
ORDER BY rc.delete_rule, tc.table_name;

-- ============================================================================
-- ETAPA D — EXCLUSÃO CONTROLADA EM TRANSAÇÃO (EXIGE APROVAÇÃO HUMANA)
--
-- IMPORTANTE:
--   1. Revise o resultado das Etapas A, B e C antes de executar.
--   2. Para restringir a apenas UMA organização específica, descomente e informe
--      o UUID real no filtro opcional `AND organization_id = '...'`.
--   3. Se houver registros em `attendance_calls` / `attendance_call_events`
--      que precisem ser preservados para auditoria, faça backup/exportação antes.
--   4. Mantenha `ROLLBACK;` no primeiro teste para conferir as contagens;
--      troque para `COMMIT;` somente após confirmação explícita.
-- ============================================================================
/*
BEGIN;

-- Conferência prévia dentro da transação
SELECT
  COUNT(*) AS total_a_excluir,
  MIN(start_time AT TIME ZONE 'America/Sao_Paulo') AS primeiro_agendamento_sp,
  MAX(start_time AT TIME ZONE 'America/Sao_Paulo') AS ultimo_agendamento_antes_corte_sp
FROM public.appointments
WHERE start_time < ('2026-12-21 00:00:00'::timestamp AT TIME ZONE 'America/Sao_Paulo')
-- AND organization_id = 'INSERIR-UUID-DA-ORGANIZACAO-SE-DESEJAR-RESTRINGIR'
;

-- Exclusão controlada (preserva integralmente registros >= 21/12/2026 00:00:00 BRT)
-- ATENÇÃO: Dispara ON DELETE CASCADE em attendance_calls e attendance_call_events
-- e ON DELETE SET NULL em medical_records, financial_transactions, messages,
-- whatsapp_automation_executions e google_calendar_sync_logs.
DELETE FROM public.appointments
WHERE start_time < ('2026-12-21 00:00:00'::timestamp AT TIME ZONE 'America/Sao_Paulo')
-- AND organization_id = 'INSERIR-UUID-DA-ORGANIZACAO-SE-DESEJAR-RESTRINGIR'
;

-- Conferência pós-exclusão dentro da transação
SELECT
  COUNT(*) FILTER (
    WHERE start_time < ('2026-12-21 00:00:00'::timestamp AT TIME ZONE 'America/Sao_Paulo')
  ) AS restantes_antes_corte_deve_ser_zero,
  COUNT(*) FILTER (
    WHERE start_time >= ('2026-12-21 00:00:00'::timestamp AT TIME ZONE 'America/Sao_Paulo')
  ) AS preservados_a_partir_de_21_12_2026
FROM public.appointments;

-- SEGURANÇA: mantenha ROLLBACK na primeira execução de teste!
ROLLBACK;
-- COMMIT;
*/
