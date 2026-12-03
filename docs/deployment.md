# Guia de Implantação e Configuração de Ambiente

## 1. Variáveis de Ambiente

Crie um arquivo `.env` baseado em `.env.example`:

```env
# Supabase Configuration (Projeto Oficial: ihebxlhbrihgzrjvwdwb)
VITE_SUPABASE_URL=https://ihebxlhbrihgzrjvwdwb.supabase.co
VITE_SUPABASE_ANON_KEY=<OBTER_NO_DASHBOARD_DO_PROJETO_ihebxlhbrihgzrjvwdwb>

# NexClin Brand & Public Canonical URLs
VITE_APP_NAME=NexClin
VITE_SITE_URL=https://nexclin.com.br
VITE_APP_URL=https://app.nexclin.com.br

# Optional Provider Integrations
VITE_WHATSAPP_API_URL=https://graph.facebook.com/v21.0
VITE_PAYMENT_GATEWAY_ENV=sandbox
```

## 2. Execução Local

```bash
# Instalação de dependências
npm install

# Execução em ambiente de desenvolvimento
npm run dev

# Verificação de tipos e compilação
npm run lint
npm run build
```

## 3. Aplicação das Migrations no Supabase

1. Acesse o SQL Editor do seu projeto Supabase.
2. Execute o conteúdo de `/supabase/migrations/20261109000000_initial_schema.sql` (Schema mestre).
3. Execute o conteúdo de `/supabase/migrations/20261110000000_clinic_domains.sql` (Tabela `clinic_domains`, restrições de unicidade e políticas RLS).
4. (Opcional) Execute `/supabase/seed/seed.sql` para carregar dados iniciais e a clínica modelo Dr. Newton Mureb.

## 4. Arquitetura de Hospedagem & Domínios Customizados Multi-Tenant

### 4.1. Avaliação de Provedores de Hospedagem

| Provedor | Múltiplos Domínios por Tenant | Wildcard SSL Automático | Roteamento Edge Anycast | Recomendação NexClin |
| :--- | :--- | :--- | :--- | :--- |
| **GitHub Pages** | **Não** (apenas 1 CNAME por repo) | Não nativo para múltiplos FQDNs | Básico | Ambiente de demonstração e homologação |
| **Vercel** | **Sim** (Domains API com SSL Let's Encrypt) | Sim, automático | Sim, Vercel Edge Network | **Recomendado para Produção** |
| **Cloudflare Pages / Workers** | **Sim** (Cloudflare for SaaS / Custom Hostnames) | Sim (Universal SSL com emissão instantânea) | Sim, CDN global Anycast | **Recomendado para Produção em Escala** |

### 4.2. Domínios Oficiais NexClin & DNS para Clínicas Parceiras

Domínios oficiais da plataforma **NexClin** na Vercel:
- Site institucional: `nexclin.com.br` e `www.nexclin.com.br`
- Aplicação principal e login central: `app.nexclin.com.br`
- Painel Administrativo da plataforma (`NexClin Administração`): `admin.nexclin.com.br`

Para cada clínica contratante (exemplo: Dr. Newton Mureb):

1. **Painel do Sistema Administrativo**:
   - Tipo: `CNAME`
   - Entrada: `app` (ou `app.drnewtonmureb.com.br`)
   - Destino: `cname.vercel-dns.com`
   - TTL: `Auto` ou `3600`

2. **Site Institucional Público**:
   - Tipo: `CNAME`
   - Entrada: `www` (ou `www.drnewtonmureb.com.br`)
   - Destino: `cname.vercel-dns.com`
   - TTL: `Auto` ou `3600`

3. **Validação de Propriedade (TXT)**:
   - Entrada: `_nexclin-challenge.drnewtonmureb.com.br`
   - Valor: Token gerado pelo módulo "Domínios e Sites" no NexClin Administração.

## 5. Migração Segura para a Vercel (Etapa A: Homologação e Coexistência)

### 5.1. Princípio da Não-Interrupção (Zero Downtime)
A versão em produção no GitHub Pages (`https://eduardocastor.github.io/clinica_medica/`) permanece 100% ativa e funcional durante todo o processo.
- O workflow `.github/workflows/deploy.yml` permanece ativo na branch `main`.
- A configuração contém o arquivo `vercel.json` e a resolução dinâmica de `base` no `vite.config.ts`.
- Nenhuma alteração de DNS ou no Registro.br deve ser feita nesta Etapa A.

### 5.2. Como Conectar o GitHub à Vercel

1. **Acessar o Painel Vercel**: Faça login em [vercel.com](https://vercel.com) com sua conta.
2. **Adicionar Novo Projeto**: Clique em **"Add New..."** > **"Project"**.
3. **Importar Repositório**:
   - Localize o repositório `EduardoCastor/clinica_medica`.
   - Clique em **"Import"**.
4. **Configurações do Projeto (Configure Project)**:
   - **Framework Preset**: Selecione `Vite`.
   - **Root Directory**: `./` (raiz do repositório).
   - **Build and Output Settings**:
     - *Build Command*: `npm run build`
     - *Output Directory*: `dist`
     - *Install Command*: `npm ci`
5. **Configurar Variáveis de Ambiente**:
   - Adicione `VITE_SUPABASE_URL` com a URL do seu projeto Supabase.
   - Adicione `VITE_SUPABASE_ANON_KEY` com a chave anônima pública.
   - Marque as caixas de seleção: **Production**, **Preview** e **Development**.
6. **Selecionar a Branch de Migração**:
   - Para o deploy inicial, conecte a branch `main`.
7. **Deploy**: Clique em **"Deploy"**.

### 5.3. Checklist de Validação Pré-Produção
Após a conclusão do build na Vercel:
- [ ] O deploy gera uma URL de Preview (ex.: `https://clinica-medica-xxx.vercel.app`).
- [ ] A página inicial carrega todos os assets estáticos sem erros 404 no console.
- [ ] Ao recarregar páginas internas (F5), o arquivo `vercel.json` reescreve para `/index.html` sem retornar erro 404.
- [ ] A conexão com o Supabase é estabelecida com sucesso.
- [ ] O simulador de domínios reconhece os ambientes `app.drnewtonmureb.com.br` e `www.drnewtonmureb.com.br`.
- [ ] O endereço legado no GitHub Pages (`https://eduardocastor.github.io/clinica_medica/`) continua operando normalmente.

## 6. Configuração do Supabase Auth & E-mails Transacionais (NexClin)

No painel do Supabase (**Authentication → URL Configuration** e **Emails / SMTP**):

1. **Site URL**: `https://app.nexclin.com.br`
2. **Additional Redirect URLs**:
   - `https://app.nexclin.com.br/**`
   - `https://nexclin.com.br/**`
   - `https://www.nexclin.com.br/**`
   - `https://admin.nexclin.com.br/**`
3. **Remetente SMTP Customizado**:
   - Sender name: `NexClin`
   - Sender email: `nao-responda@nexclin.com.br`
4. **Templates de E-mail (Confirm Signup, Invite User, Reset Password, Magic Link)**:
   - Utilizar variáveis nativas `{{ .ConfirmationURL }}` e `{{ .SiteURL }}`, sem URLs de preview hardcoded.
5. **Edge Function Secrets (Projeto `ihebxlhbrihgzrjvwdwb`)**:
   - `APP_URL=https://app.nexclin.com.br`
   - `SITE_URL=https://nexclin.com.br`
   - `ADMIN_URL=https://admin.nexclin.com.br`
   - `NEXCLIN_KIWIFY_INGEST_SECRET`
   - `KIWIFY_WEBHOOK_SECRET`
   - `KIWIFY_SIGNATURE_ENFORCED=true`

## 7. Vinculação e Publicação via Supabase CLI (`ihebxlhbrihgzrjvwdwb`)

```bash
supabase login
supabase link --project-ref ihebxlhbrihgzrjvwdwb
supabase functions deploy saas-billing saas-platform-admin saas-trial-signup admin-team-management clinic-website-domains
supabase functions deploy nexclin-kiwify-ingest --no-verify-jwt
supabase functions deploy saas-payment-webhook --no-verify-jwt
```
