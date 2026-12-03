# NexClin — Integração Kiwify → n8n → Supabase → NexClin

## 1. Visão Geral da Arquitetura

Fluxo oficial ponta a ponta sem liberação antecipada no cliente e com o Supabase PostgreSQL atuando como única fonte de verdade de planos, valores, faturas e licenças:

1. **Clínica no NexClin (`ClinicSubscriptionModal`)**:
   - Consulta a tabela oficial `public.plans` via `saas-billing` (`get_org_billing_status`).
   - Seleciona plano pago (`basic` ou `advanced`), periodicidade (`monthly`, `quarterly` -10%, `yearly` -20%) e forma de pagamento preferida (`credit_card`, `pix`, `boleto`).
   - Chama `saas-billing` (`create_checkout_session`), que grava `saas_checkout_intents` (`NXI-...`, `NEX-...`, validade 24h) + fatura `pending` em `saas_invoices` usando exclusivamente os valores calculados no banco (`monthly * 3 * 0.90` e `monthly * 12 * 0.80`).
   - Direciona o usuário para a URL HTTPS oficial configurada em `saas_kiwify_plan_mappings` com os parâmetros de rastreio `s1` (`intentToken`), `sck` (`referenceCode`), `src=nexclin` e `email`.
   - **Importante**: criar checkout ou retornar da Kiwify **não ativa a licença** (organização permanece no estado atual ou `PAGAMENTO_PENDENTE` se o trial já expirou).

2. **Kiwify → n8n (`docs/n8n/nexclin-kiwify-supabase-workflow.json`)**:
   - A Kiwify dispara webhooks transacionais para o endpoint Webhook POST do n8n (`kiwify/nexclin`).
   - O n8n atua apenas como roteador resiliente (sem regra de negócio ou cálculo de licença), preservando o `rawBody` e o cabeçalho `x-kiwify-signature`, e encaminha via HTTPS POST para:
     `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/nexclin-kiwify-ingest`
   - Inclui o cabeçalho obrigatório `x-nexclin-webhook-secret: $env.NEXCLIN_KIWIFY_INGEST_SECRET`.

3. **Supabase Edge Function (`nexclin-kiwify-ingest`) + RPC PostgreSQL (`medsync_process_kiwify_webhook_event`)**:
   - Validação fail-closed de `NEXCLIN_KIWIFY_INGEST_SECRET` em tempo constante.
   - Validação de assinatura Kiwify HMAC-SHA1 (`x-kiwify-signature` / `body.signature`) quando `KIWIFY_SIGNATURE_ENFORCED=true` e `KIWIFY_WEBHOOK_SECRET` configurado (nunca lê assinatura da URL/querystring).
   - Verificação de idempotência via `saas_payment_webhook_events(provider, provider_event_id)`.
   - Correlação por `intentToken` (`s1`/`sck`) → `kiwify_subscription_id` → e-mail do cliente.
   - Validação estrita da oferta (`kiwify_offer_id`) e do valor pago (`paid_amount` vs `expected_amount` com tolerância máxima de R$ 0,05). Divergências bloqueiam a ativação automática e marcam o evento como `unreconciled` para conciliação no painel Super Admin.
   - Atualização transacional da assinatura (`saas_subscriptions`), fatura (`saas_invoices`), organização (`organizations`) e trilha imutável (`saas_audit_logs`).

---

## 2. Tabela Comercial Oficial (Fonte Única de Verdade)

| Plano | Mensal (0%) | Trimestral (-10%) | Anual (-20%) | Limites |
|---|---:|---:|---:|---|
| **Grátis (`trial`)** | R$ 0,00 (10 dias) | Não aplicável | Não aplicável | Sem cartão; somente novos cadastros |
| **Básico (`basic`)** | R$ 399,00 | R$ 1.077,30 (equiv. R$ 359,10/mês) | R$ 3.830,40 (equiv. R$ 319,20/mês) | 1 unidade, 3 usuários, 600 pacientes, Modelo A, Site + Agendamento, WhatsApp manual, Financeiro |
| **Avançado (`advanced`)** | R$ 799,00 | R$ 2.157,30 (equiv. R$ 719,10/mês) | R$ 7.670,40 (equiv. R$ 639,20/mês) | 10 unidades, 25 usuários, 10.000 pacientes, Modelos A & B, Site + Agendamento, Automação WhatsApp Oficial, Financeiro, Indicadores BI |

---

## 3. Regras de Ciclo de Vida da Licença

- `paid` / `order_approved` / `subscription_renewed`: ativa licença (`ATIVA`), quita/cria fatura `paid`, limpa `grace_until = NULL`, define `current_period_start`, `current_period_end`, `access_until` e `subscription_renews_at` conforme ciclo (`1 month`, `3 months`, `1 year`).
- `subscription_late`: registra status `INADIMPLENTE` com tolerância de **3 dias corridos** (`grace_until = COALESCE(grace_until, now() + interval '3 days')`), mantendo escrita ativa durante a carência e exibindo aviso explícito; após vencer `grace_until`, escrita é bloqueada com dados preservados.
- `subscription_canceled`: marca `cancel_at_period_end = true` e mantém escrita ativa até o término de `access_until` / `subscription_renews_at`; ao expirar, o acesso de escrita é encerrado automaticamente.
- `order_refunded` / `chargeback`: bloqueio imediato (`SUSPENSA`), quitação estornada (`refunded`) e **preservação total** dos dados clínicos, pacientes, agendamentos e prontuários (nunca apaga dados da clínica).
- `pix_created` / `waiting_payment` / `billet_created` / `order_rejected`: mantém ou registra status pendente/aguardando pagamento sem liberar licença.

---

## 4. Segredos / Variáveis de Ambiente Requeridos

### Supabase Edge Functions (`ihebxlhbrihgzrjvwdwb`)
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (exclusiva no servidor / Edge Functions)
- `NEXCLIN_KIWIFY_INGEST_SECRET` — segredo compartilhado entre n8n e a Edge Function `nexclin-kiwify-ingest` (`x-nexclin-webhook-secret`).
- `KIWIFY_WEBHOOK_SECRET` — token/secret oficial configurado na Kiwify para validação HMAC-SHA1.
- `KIWIFY_SIGNATURE_ENFORCED` — defina `true` após configurar `KIWIFY_WEBHOOK_SECRET` em produção (fail-closed caso habilitado sem segredo).

### n8n
- `NEXCLIN_KIWIFY_INGEST_SECRET` — mesmo valor configurado no Supabase para envio no header `x-nexclin-webhook-secret`.

---

## 5. Passo a Passo na Kiwify (6 Ofertas Reais)

Crie os produtos e ofertas diretamente na sua conta oficial da Kiwify com os valores exatos abaixo (nunca inventar IDs fictícios):

1. **NexClin Básico — Mensal**: R$ 399,00 / mês (recorrente mensal)
2. **NexClin Básico — Trimestral**: R$ 1.077,30 / trimestre (recorrente trimestral)
3. **NexClin Básico — Anual**: R$ 3.830,40 / ano (recorrente anual)
4. **NexClin Avançado — Mensal**: R$ 799,00 / mês (recorrente mensal)
5. **NexClin Avançado — Trimestral**: R$ 2.157,30 / trimestre (recorrente trimestral)
6. **NexClin Avançado — Anual**: R$ 7.670,40 / ano (recorrente anual)

Em cada oferta na Kiwify:
- Habilite **Cartão de crédito**, **PIX** e **Boleto bancário** (conforme ciclo recorrente).
- Copie o **Product ID**, o **Offer ID** e a **URL HTTPS oficial de checkout** (`https://pay.kiwify.com.br/...`) de cada uma das 6 ofertas.
- Acesse `https://admin.nexclin.com.br` → aba **Financeiro & Kiwify** → sub-aba **Mapeamento Kiwify** e cadastre cada oferta marcando **Oferta pronta e ativa**.
- Na Kiwify, configure o Webhook apontando para a URL do seu workflow no n8n (`/webhook/kiwify/nexclin`) selecionando os eventos: `order_approved`, `order_rejected`, `order_refunded`, `chargeback`, `pix_created`, `billet_created`, `subscription_renewed`, `subscription_late`, `subscription_canceled`.

---

## 6. Aplicação de Migrations & Publicação Segura (GitHub → GitHub Actions → Produção)

1. Revisar e aprovar as migrations em `supabase/migrations/`:
   - `20261206000000_kiwify_n8n_subscriptions_billing.sql`
   - `20261207000000_kiwify_grace_reconciliation_and_sync_fixes.sql`
2. Garantir no repositório GitHub (Settings → Secrets and variables → Actions) os segredos de build e deploy configurados pelo time.
3. Realizar commit e push das alterações aprovadas para a branch configurada no workflow `.github/workflows/deploy.yml`.
4. Aplicar as migrations e publicar as Edge Functions (`saas-billing`, `saas-platform-admin`, `nexclin-kiwify-ingest`) via CLI Supabase autenticada após revisão.
5. Importar `/docs/n8n/nexclin-kiwify-supabase-workflow.json` no n8n, definir `NEXCLIN_KIWIFY_INGEST_SECRET`, ativar o workflow e validar com um evento de teste assinado.
