-- ============================================================================
-- NexClin — GUIA OPERACIONAL: AGENDAMENTO AUTOMÁTICO VIA PG_CRON + PG_NET
-- Projeto Supabase alvo: ihebxlhbrihgzrjvwdwb
--
-- ATENÇÃO:
--   Execute este script SOMENTE após:
--   1. Aplicar a migration 20261230000000_whatsapp_automation_scheduler_and_hardening.sql
--   2. Publicar a Edge Function `whatsapp-automation-scheduler`
--   3. Definir o secret `WHATSAPP_SCHEDULER_SECRET` nos Secrets das Edge Functions
--      (Supabase Dashboard → Edge Functions → Secrets)
--   4. Cadastrar o mesmo valor no Supabase Vault com o nome
--      `whatsapp_scheduler_secret` (nunca grave o segredo em texto puro no SQL!)
--   5. Validar previamente com `dryRun: true` e `organizationId` da Clínica Alternativa.
--
-- Nenhuma credencial ou dado de clínica é alterado por este script.
-- ============================================================================

-- 1. Habilitar extensões necessárias (idempotente)
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- 2. Remover job anterior de mesmo nome (evita duplicidade ao reexecutar)
SELECT cron.unschedule('nexclin-whatsapp-automation-scheduler')
WHERE EXISTS (
  SELECT 1 FROM cron.job WHERE jobname = 'nexclin-whatsapp-automation-scheduler'
);

-- 3. Agendar execução automática a cada 5 minutos (24/7, independente de navegador aberto)
SELECT cron.schedule(
  'nexclin-whatsapp-automation-scheduler',
  '*/5 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/whatsapp-automation-scheduler',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-nexclin-cron-secret', (
        SELECT decrypted_secret
        FROM vault.decrypted_secrets
        WHERE name = 'whatsapp_scheduler_secret'
        LIMIT 1
      )
    ),
    body := jsonb_build_object(
      'action', 'run_cycle',
      'batchLimit', 50,
      'maxOverdueMinutes', 360,
      'maxEventAgeHours', 72,
      'upcomingHorizonHours', 96
    )
  ) AS request_id;
  $$
);

-- 4. Verificar se o job está registrado e ativo:
-- SELECT jobid, jobname, schedule, active FROM cron.job WHERE jobname = 'nexclin-whatsapp-automation-scheduler';

-- 5. Verificar histórico recente de execuções do pg_cron:
-- SELECT jobid, status, return_message, start_time, end_time
-- FROM cron.job_run_details
-- ORDER BY start_time DESC
-- LIMIT 20;
