# NexClin — Integração Multi-Tenant com Google Agenda por Clínica e Profissional

Este guia documenta a arquitetura, configuração OAuth no Google Cloud Console, segredos de servidor, fluxo n8n importável e procedimento seguro de migração da Clínica Dr. Newton Mureb (`AGENDA CLÍNICA`).

## 1. Arquitetura de Segurança e Multi-Tenant

1. **Conta Google Central por Clínica**:
   - Cada clínica conecta sua conta Gmail ou Google Workspace em **Configurações → Integrações → Google Agenda**.
   - O `refresh_token` e `access_token` são cifrados com **AES-256-GCM** usando `GOOGLE_TOKENS_ENCRYPTION_KEY` e armazenados exclusivamente em `public.google_calendar_oauth_secrets` (tabela com RLS e privilégios revogados para `anon` e `authenticated`, acessível apenas por `service_role`).
   - O frontend nunca recebe nem persiste `refresh_token`, `client_secret` ou `access_token`.
2. **Agenda Individual por Profissional**:
   - Cada profissional ativo recebe sua própria agenda (`AGENDA - NOME DO PROFISSIONAL`) registrada em `public.professional_google_calendars` com `UNIQUE(organization_id, professional_id)`.
   - A trigger `trg_prof_google_cal_guard` garante integridade multi-tenant e bloqueia alterações destrutivas sobre vínculos protegidos (`is_protected_mapping = true`).
3. **Preservação Integral da Clínica Dr. Newton Mureb**:
   - A conta central `admin@drnewtonmureb.com.br` e a agenda existente `AGENDA CLÍNICA` são detectadas automaticamente durante o OAuth callback e vinculadas ao Dr. Newton Mureb com `is_primary_calendar = true` e `is_protected_mapping = true`, **sem renomear e sem duplicar**.

## 2. Configuração no Google Cloud Console (OAuth 2.0)

1. Acesse o [Google Cloud Console](https://console.cloud.google.com/) e selecione ou crie o projeto oficial do NexClin.
2. Em **APIs & Services → Library**, ative:
   - **Google Calendar API**
3. Em **APIs & Services → OAuth consent screen**:
   - Tipo: **External** (ou Internal caso exclusivo Workspace da mesma organização, porém para SaaS multi-clínica usar **External** e publicar em Produção).
   - App name: `NexClin`
   - User support email e Developer contact: e-mail administrativo do NexClin.
   - Escopos obrigatórios:
     - `https://www.googleapis.com/auth/calendar`
     - `https://www.googleapis.com/auth/userinfo.email`
     - `https://www.googleapis.com/auth/userinfo.profile`
4. Em **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Application type: **Web application**
   - Authorized JavaScript origins:
     - `https://app.nexclin.com.br`
     - `https://www.nexclin.com.br`
   - Authorized redirect URIs:
     - `https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth`
5. Copie **Client ID** e **Client Secret**.

## 3. Segredos nas Supabase Edge Functions (Projeto `ihebxlhbrihgzrjvwdwb`)

Configure no **Supabase Dashboard → Edge Functions → Secrets** ou via CLI:

```bash
supabase secrets set --project-ref ihebxlhbrihgzrjvwdwb \
  GOOGLE_OAUTH_CLIENT_ID="SEU_CLIENT_ID.apps.googleusercontent.com" \
  GOOGLE_OAUTH_CLIENT_SECRET="GOCSPX-SEU_CLIENT_SECRET" \
  GOOGLE_OAUTH_REDIRECT_URI="https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/google-calendar-oauth" \
  GOOGLE_TOKENS_ENCRYPTION_KEY="$(openssl rand -hex 32)" \
  NEXCLIN_GOOGLE_N8N_SECRET="$(openssl rand -hex 32)" \
  ALLOWED_APP_ORIGINS="https://app.nexclin.com.br,https://www.nexclin.com.br,http://localhost:3000"
```

> Nunca coloque esses segredos em variáveis `VITE_*` nem no Vercel. No Vercel permanecem apenas `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.

## 4. Variáveis no n8n e Importação do Fluxo

No ambiente do n8n (Docker / VPS / Hostinger), defina:

- `NEXCLIN_SUPABASE_URL=https://ihebxlhbrihgzrjvwdwb.supabase.co`
- `NEXCLIN_GOOGLE_N8N_SECRET=<mesmo valor configurado no Supabase>`

Importe o arquivo:
- `/docs/n8n/Atendimento Clínica - Supabase.json`

Endpoints preservados:
- `GET /webhook/agendadisp`
- `POST /webhook/agendaclinica`
- Notificação WhatsApp: `https://n8n.srv1352561.hstgr.cloud/webhook/medsync-enviar-mensagem`

## 5. Procedimento Seguro de Migração — Clínica Dr. Newton Mureb (`AGENDA CLÍNICA`)

1. Aplicar as migrations `/supabase/migrations/20261209000000_multi_tenant_google_calendar.sql` e `/supabase/migrations/20261210000000_google_oauth_single_use_states.sql` no projeto `ihebxlhbrihgzrjvwdwb`.
2. Publicar as Edge Functions `google-calendar-oauth` (com `--no-verify-jwt`, pois o callback GET do Google não envia header `Authorization`) e `google-calendar-sync`.
3. Acessar `https://app.nexclin.com.br` com administrador da Clínica Dr. Newton Mureb.
4. Ir em **Configurações → Integrações → Google Agenda**:
   - Informar `admin@drnewtonmureb.com.br` no campo de conta sugerida e clicar em **Conectar com Google Agenda**.
   - Concluir o consentimento OAuth com a conta `admin@drnewtonmureb.com.br`.
5. No callback automático:
   - O sistema valida o `state` (assinatura HMAC-SHA256, expiração e consumo atômico de uso único em `google_calendar_oauth_states`), troca o código por tokens no servidor, busca as agendas da conta e localiza `AGENDA CLÍNICA`.
   - Vincula o registro do Dr. Newton Mureb diretamente a `AGENDA CLÍNICA` com `is_primary_calendar = true` e `is_protected_mapping = true`.
   - Para demais profissionais da mesma clínica, gera/associa agendas individuais no formato `AGENDA - NOME DO PROFISSIONAL`.
6. Atualizar o workflow no n8n importando `/docs/n8n/Atendimento Clínica - Supabase.json` e ativando-o com `NEXCLIN_GOOGLE_N8N_SECRET`.
7. Executar teste de disponibilidade (`/webhook/agendadisp`) e agendamento teste em horário futuro seguido de cancelamento.

## 6. Deploy e Checklist de Onboarding de Novas Clínicas

### Deploy
```bash
supabase db push --linked
supabase functions deploy google-calendar-oauth --project-ref ihebxlhbrihgzrjvwdwb --no-verify-jwt
supabase functions deploy google-calendar-sync --project-ref ihebxlhbrihgzrjvwdwb --no-verify-jwt
npm run build
```

> **Importante (Supabase Dashboard):** caso realize deploy pelo Dashboard, mantenha a opção **Enforce JWT Verification / Verify JWT with legacy secret** DESATIVADA em `google-calendar-oauth`, pois a rota `start_oauth` valida manualmente o JWT via `auth.getUser()` + RBAC e a rota `GET` de callback do Google não recebe JWT do navegador.

### Checklist para cada nova clínica
- [ ] Garantir fuso horário da organização preenchido (`organizations.timezone`, padrão `America/Sao_Paulo`).
- [ ] Definir conta Gmail / Workspace central da clínica em **Configurações → Integrações**.
- [ ] Autorizar via botão **Conectar com Google Agenda** (OAuth 2.0).
- [ ] Confirmar status **Conectado** e testar com **Testar Conexão**.
- [ ] Cadastrar/ativar profissionais em **Equipe & Profissionais** (agendas individuais `AGENDA - NOME DO PROFISSIONAL` são criadas automaticamente).
- [ ] Configurar expediente e regras em **Procedimentos & Disponibilidade**.
- [ ] Validar 1 agendamento pelo Portal Público ou ERP e confirmar o evento no Google Agenda do profissional correto.
