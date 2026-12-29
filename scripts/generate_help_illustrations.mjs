import fs from 'node:fs';
import path from 'node:path';

const OUT_ROOT = path.resolve(process.cwd(), 'public/images/help');
const FONT = 'Plus Jakarta Sans, Liberation Sans, DejaVu Sans, system-ui, sans-serif';
const MONO = 'JetBrains Mono, Liberation Mono, DejaVu Sans Mono, monospace';

const MENU_ITEMS = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'appointments', label: 'Agenda de Consultas' },
  { id: 'services', label: 'Procedimentos e Serviços' },
  { id: 'specialties', label: 'Especialidades Médicas' },
  { id: 'call_panel', label: 'Painel de Chamada' },
  { id: 'patients', label: 'Gestão de Pacientes' },
  { id: 'medical_records', label: 'Prontuário Eletrônico' },
  { id: 'communication', label: 'Central WhatsApp' },
  { id: 'financial', label: 'Módulo Financeiro' },
  { id: 'users', label: 'Equipe & Permissões' },
  { id: 'settings', label: 'Clínica & Filiais' },
  { id: 'website_builder', label: 'Site Institucional' },
];

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function wrapSvg(body, { title, desc, w = 1280, h = 720 } = {}) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}">
  <title>${esc(title)}</title>
  <desc>${esc(desc || title)}</desc>
  <defs>
    <linearGradient id="nexLogoGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0ea5e9"/>
      <stop offset="55%" stop-color="#0369a1"/>
      <stop offset="100%" stop-color="#0f766e"/>
    </linearGradient>
    <linearGradient id="darkHeaderGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#082f49"/>
    </linearGradient>
    <linearGradient id="lightBgGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f8fafc"/>
      <stop offset="55%" stop-color="#f0f9ff"/>
      <stop offset="100%" stop-color="#f1f5f9"/>
    </linearGradient>
    <filter id="cardShadow" x="-4%" y="-4%" width="108%" height="112%">
      <feDropShadow dx="0" dy="4" stdDeviation="10" flood-color="#0f172a" flood-opacity="0.06"/>
    </filter>
    <filter id="pinShadow" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#0f172a" flood-opacity="0.28"/>
    </filter>
    <marker id="arrowSky" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto">
      <path d="M0,1 L9,5 L0,9 z" fill="#0369a1"/>
    </marker>
    <marker id="arrowSlate" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto">
      <path d="M0,1 L9,5 L0,9 z" fill="#64748b"/>
    </marker>
  </defs>
  <style>
    .t { font-family: ${FONT}; }
    .m { font-family: ${MONO}; }
  </style>
${body}
  <!-- Subtle illustrative watermark bar -->
  <g transform="translate(${w - 280}, ${h - 28})">
    <rect x="0" y="0" width="268" height="20" rx="6" fill="#0f172a" fill-opacity="0.06"/>
    <text x="134" y="13.5" text-anchor="middle" class="t" font-size="10.5" font-weight="600" fill="#475569">Demonstração ilustrativa · Dados fictícios</text>
  </g>
</svg>
`;
}

function logoMark(x, y, size = 34) {
  return `
  <g transform="translate(${x}, ${y})">
    <rect width="${size}" height="${size}" rx="${Math.round(size * 0.28)}" fill="url(#nexLogoGrad)"/>
    <svg x="0" y="0" width="${size}" height="${size}" viewBox="0 0 32 32">
      <rect x="4" y="4" width="24" height="24" rx="6" fill="none" stroke="rgba(255,255,255,0.32)" stroke-width="1.5"/>
      <path d="M10 21.5V10.5L16 17.2L22 10.5V21.5" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M16 7.8V12.2M13.8 10H18.2" fill="none" stroke="#7DD3FC" stroke-width="2" stroke-linecap="round"/>
    </svg>
  </g>`;
}

function brandLockup(x, y, { dark = false, size = 34, subtitle = '' } = {}) {
  const titleColor = dark ? '#ffffff' : '#0f172a';
  const accentColor = dark ? '#38bdf8' : '#0369a1';
  const subColor = dark ? '#94a3b8' : '#64748b';
  return `
  <g>
    ${logoMark(x, y, size)}
    <text x="${x + size + 10}" y="${y + (subtitle ? size * 0.48 : size * 0.67)}" class="t" font-size="${subtitle ? 17 : 18}" font-weight="800" fill="${titleColor}">Nex<tspan fill="${accentColor}">Clin</tspan></text>
    ${subtitle ? `<text x="${x + size + 10}" y="${y + size * 0.84}" class="t" font-size="10.5" font-weight="500" fill="${subColor}">${esc(subtitle)}</text>` : ''}
  </g>`;
}

function calloutPin(x, y, num, ringW = 0, ringH = 0, ringX = 0, ringY = 0) {
  const ring = ringW > 0 && ringH > 0
    ? `<rect x="${ringX}" y="${ringY}" width="${ringW}" height="${ringH}" rx="10" fill="none" stroke="#0284c7" stroke-width="2.5" stroke-dasharray="6 4"/>`
    : '';
  return `
  ${ring}
  <g filter="url(#pinShadow)" transform="translate(${x}, ${y})">
    <circle r="14" fill="#0369a1" stroke="#ffffff" stroke-width="2.5"/>
    <text x="0" y="5" text-anchor="middle" class="t" font-size="13" font-weight="800" fill="#ffffff">${num}</text>
  </g>`;
}

function browserFrame(url = 'https://app.nexclin.com.br') {
  return `
  <rect x="0" y="0" width="1280" height="720" fill="#f1f5f9"/>
  <rect x="16" y="14" width="1248" height="692" rx="14" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1" filter="url(#cardShadow)"/>
  <!-- Browser chrome -->
  <path d="M16 28 a14 14 0 0 1 14 -14 h1220 a14 14 0 0 1 14 14 v26 h-1248 z" fill="#e2e8f0"/>
  <circle cx="38" cy="34" r="5" fill="#94a3b8"/>
  <circle cx="54" cy="34" r="5" fill="#94a3b8"/>
  <circle cx="70" cy="34" r="5" fill="#94a3b8"/>
  <rect x="180" y="22" width="600" height="24" rx="6" fill="#ffffff" stroke="#cbd5e1"/>
  <text x="196" y="38" class="m" font-size="11.5" fill="#475569">${esc(url)}</text>`;
}

function appShell({
  activeMenu = 'dashboard',
  branch = 'Unidade Matriz',
  userLabel = 'Dra. Mariana Oliveira · Admin + Médica',
  url = 'https://app.nexclin.com.br',
  content = '',
  highlightBranch = false,
  highlightMenuId = '',
}) {
  const sidebarItems = MENU_ITEMS.map((item, idx) => {
    const y = 132 + idx * 36;
    const isActive = item.id === activeMenu;
    const isHl = item.id === highlightMenuId;
    return `
      <g>
        <rect x="28" y="${y}" width="194" height="31" rx="8" fill="${isActive ? '#f0f9ff' : 'transparent'}" stroke="${isActive ? '#bae6fd' : isHl ? '#0284c7' : 'transparent'}" stroke-width="${isHl ? 2 : 1}"/>
        <rect x="40" y="${y + 9.5}" width="12" height="12" rx="3" fill="${isActive ? '#0284c7' : '#cbd5e1'}"/>
        <text x="60" y="${y + 20}" class="t" font-size="11.5" font-weight="${isActive ? '700' : '600'}" fill="${isActive ? '#0369a1' : '#475569'}">${esc(item.label)}</text>
      </g>`;
  }).join('');

  return `
  ${browserFrame(url)}
  <!-- Top Navbar -->
  <rect x="16" y="54" width="1248" height="52" fill="#ffffff"/>
  <line x1="16" y1="106" x2="1264" y2="106" stroke="#e2e8f0" stroke-width="1"/>
  ${brandLockup(32, 64, { size: 32, subtitle: 'Clínica Modelo NexClin' })}
  <!-- Branch selector -->
  <rect x="740" y="65" width="196" height="30" rx="8" fill="${highlightBranch ? '#e0f2fe' : '#f8fafc'}" stroke="${highlightBranch ? '#0284c7' : '#cbd5e1'}" stroke-width="${highlightBranch ? 2 : 1}"/>
  <text x="756" y="84" class="t" font-size="11.5" font-weight="600" fill="#0f172a">Filial: ${esc(branch)}</text>
  <text x="920" y="84" class="t" font-size="11" fill="#64748b">▾</text>
  <!-- User badge -->
  <rect x="950" y="65" width="294" height="30" rx="8" fill="#f8fafc" stroke="#e2e8f0"/>
  <circle cx="968" cy="80" r="10" fill="#0369a1"/>
  <text x="968" y="84" text-anchor="middle" class="t" font-size="9.5" font-weight="700" fill="#ffffff">MO</text>
  <text x="986" y="84" class="t" font-size="11" font-weight="600" fill="#334155">${esc(userLabel)}</text>
  <!-- Sidebar -->
  <rect x="16" y="106" width="218" height="584" fill="#ffffff"/>
  <line x1="234" y1="106" x2="234" y2="690" stroke="#e2e8f0" stroke-width="1"/>
  <text x="40" y="124" class="t" font-size="9.5" font-weight="700" fill="#94a3b8" letter-spacing="0.6">MENU OPERACIONAL</text>
  ${sidebarItems}
  <!-- Sidebar Clinic card -->
  <rect x="28" y="576" width="194" height="86" rx="12" fill="#0f172a"/>
  ${brandLockup(40, 588, { dark: true, size: 24 })}
  <line x1="40" y1="620" x2="210" y2="620" stroke="#334155"/>
  <text x="40" y="637" class="m" font-size="9.5" font-weight="600" fill="#7dd3fc">CNPJ 00.000.000/0001-00</text>
  <text x="40" y="652" class="t" font-size="9.5" fill="#cbd5e1">Dra. Mariana Oliveira · CRM-SP 000123</text>
  <!-- Main Area -->
  <g>${content}</g>`;
}

function pageHeader(title, subtitle, buttonLabel = '', x = 258, y = 136, btnW = 178) {
  return `
  <text x="${x}" y="${y}" class="t" font-size="20" font-weight="800" fill="#0f172a">${esc(title)}</text>
  <text x="${x}" y="${y + 20}" class="t" font-size="11.5" fill="#64748b">${esc(subtitle)}</text>
  ${buttonLabel ? `
    <rect x="${1240 - btnW}" y="${y - 16}" width="${btnW}" height="34" rx="9" fill="#0369a1"/>
    <text x="${1240 - btnW / 2}" y="${y + 5}" text-anchor="middle" class="t" font-size="11.5" font-weight="700" fill="#ffffff">${esc(buttonLabel)}</text>` : ''}
  <line x1="${x}" y1="${y + 32}" x2="1240" y2="${y + 32}" stroke="#e2e8f0"/>`;
}

function field(x, y, w, label, value, { mono = false, focus = false, placeholder = false, h = 34 } = {}) {
  return `
  <g>
    <text x="${x}" y="${y - 6}" class="t" font-size="11" font-weight="700" fill="#334155">${esc(label)}</text>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="#ffffff" stroke="${focus ? '#0284c7' : '#cbd5e1'}" stroke-width="${focus ? 2 : 1}"/>
    <text x="${x + 12}" y="${y + Math.round(h * 0.62)}" class="${mono ? 'm' : 't'}" font-size="11.5" fill="${placeholder ? '#94a3b8' : '#0f172a'}">${esc(value)}</text>
  </g>`;
}

function saveFile(relPath, content) {
  const full = path.join(OUT_ROOT, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
  return full;
}

const files = [];

// 1. Login NexClin
files.push(saveFile('primeiros-passos/login-nexclin.svg', wrapSvg(`
  <rect width="1280" height="720" fill="url(#lightBgGrad)"/>
  ${browserFrame('https://app.nexclin.com.br/login')}
  <rect x="16" y="54" width="1248" height="652" fill="url(#lightBgGrad)"/>
  <!-- Login card -->
  <rect x="430" y="96" width="420" height="552" rx="22" fill="#ffffff" stroke="#e2e8f0" filter="url(#cardShadow)"/>
  <path d="M430 118 a22 22 0 0 1 22 -22 h376 a22 22 0 0 1 22 22 v132 h-420 z" fill="url(#darkHeaderGrad)"/>
  ${brandLockup(550, 124, { dark: true, size: 40, subtitle: 'Gestão de Clínicas Médicas' })}
  <text x="640" y="196" text-anchor="middle" class="t" font-size="16" font-weight="700" fill="#ffffff">Acesso à Clínica</text>
  <text x="640" y="218" text-anchor="middle" class="t" font-size="11.5" fill="#cbd5e1">Informe seu e-mail e senha para entrar no sistema</text>
  <!-- Form -->
  ${field(466, 300, 348, 'E-mail de Acesso', 'mariana.oliveira@clinicamodelo.example', { focus: true, h: 40 })}
  <text x="466" y="370" class="t" font-size="11" font-weight="700" fill="#334155">Senha de Acesso</text>
  <text x="814" y="370" text-anchor="end" class="t" font-size="11" font-weight="600" fill="#0369a1">Esqueci minha senha</text>
  <rect x="466" y="378" width="348" height="40" rx="8" fill="#ffffff" stroke="#cbd5e1"/>
  <text x="480" y="403" class="m" font-size="14" fill="#475569">••••••••••••</text>
  <rect x="466" y="440" width="348" height="44" rx="10" fill="#0284c7"/>
  <text x="640" y="467" text-anchor="middle" class="t" font-size="13" font-weight="700" fill="#ffffff">Entrar na Clínica →</text>
  <line x1="466" y1="510" x2="814" y2="510" stroke="#f1f5f9"/>
  <rect x="466" y="528" width="348" height="72" rx="10" fill="#f8fafc" stroke="#e2e8f0"/>
  <text x="484" y="553" class="t" font-size="11" font-weight="700" fill="#0f172a">Novo cliente NexClin?</text>
  <text x="484" y="572" class="t" font-size="10.5" fill="#475569">Inicie o teste gratuito de 10 dias em www.nexclin.com.br</text>
  <text x="484" y="588" class="t" font-size="10.5" fill="#0369a1">e use o mesmo e-mail e senha para acessar aqui.</text>
  <!-- Left & Right callouts -->
  <g transform="translate(86, 178)">
    <rect width="300" height="84" rx="12" fill="#ffffff" stroke="#bae6fd"/>
    <text x="18" y="28" class="t" font-size="12" font-weight="700" fill="#0369a1">Endereço correto da aplicação</text>
    <text x="18" y="48" class="m" font-size="11.5" fill="#0f172a">app.nexclin.com.br/login</text>
    <text x="18" y="66" class="t" font-size="10.5" fill="#64748b">O site comercial fica em www.nexclin.com.br</text>
  </g>
  <line x1="386" y1="210" x2="462" y2="40" stroke="#0369a1" stroke-width="1.8" stroke-dasharray="5 4" opacity="0.55"/>
  ${calloutPin(178, 35, 1)}
  ${calloutPin(452, 320, 2, 354, 46, 463, 297)}
  ${calloutPin(832, 366, 3)}
  ${calloutPin(832, 462, 4)}
`, { title: 'Tela de login do NexClin em app.nexclin.com.br' })));

// 2. Redefinir senha
files.push(saveFile('primeiros-passos/redefinir-senha.svg', wrapSvg(`
  ${browserFrame('https://app.nexclin.com.br/reset-password')}
  <rect x="16" y="54" width="1248" height="652" fill="url(#lightBgGrad)"/>
  <!-- Step flow top bar -->
  <g transform="translate(110, 82)">
    <rect x="0" y="0" width="232" height="58" rx="12" fill="#ffffff" stroke="#cbd5e1"/>
    <text x="18" y="24" class="t" font-size="10.5" font-weight="700" fill="#0369a1">1. Login</text>
    <text x="18" y="43" class="t" font-size="11" fill="#334155">Clique em "Esqueci minha senha"</text>
    <line x1="232" y1="29" x2="268" y2="29" stroke="#0369a1" stroke-width="2" marker-end="url(#arrowSky)"/>
    <rect x="276" y="0" width="232" height="58" rx="12" fill="#ffffff" stroke="#cbd5e1"/>
    <text x="294" y="24" class="t" font-size="10.5" font-weight="700" fill="#0369a1">2. E-mail</text>
    <text x="294" y="43" class="t" font-size="11" fill="#334155">Abra o link de uso único recebido</text>
    <line x1="508" y1="29" x2="544" y2="29" stroke="#0369a1" stroke-width="2" marker-end="url(#arrowSky)"/>
    <rect x="552" y="0" width="232" height="58" rx="12" fill="#f0f9ff" stroke="#0284c7" stroke-width="2"/>
    <text x="570" y="24" class="t" font-size="10.5" font-weight="700" fill="#0369a1">3. Nova senha</text>
    <text x="570" y="43" class="t" font-size="11" fill="#0f172a">Preencha e confirme abaixo</text>
    <line x1="784" y1="29" x2="820" y2="29" stroke="#0369a1" stroke-width="2" marker-end="url(#arrowSky)"/>
    <rect x="828" y="0" width="232" height="58" rx="12" fill="#ecfdf5" stroke="#86efac"/>
    <text x="846" y="24" class="t" font-size="10.5" font-weight="700" fill="#047857">4. Concluído</text>
    <text x="846" y="43" class="t" font-size="11" fill="#065f46">Entre novamente com a nova senha</text>
  </g>
  <!-- Reset card -->
  <rect x="425" y="170" width="430" height="486" rx="22" fill="#ffffff" stroke="#e2e8f0" filter="url(#cardShadow)"/>
  <path d="M425 192 a22 22 0 0 1 22 -22 h386 a22 22 0 0 1 22 22 v116 h-430 z" fill="url(#darkHeaderGrad)"/>
  ${brandLockup(552, 194, { dark: true, size: 34 })}
  <text x="640" y="256" text-anchor="middle" class="t" font-size="17" font-weight="800" fill="#ffffff">Redefinir sua senha</text>
  <text x="640" y="278" text-anchor="middle" class="t" font-size="11" fill="#cbd5e1">Informe sua nova senha para recuperar o acesso à sua conta.</text>
  ${field(460, 344, 360, 'Nova senha', '••••••••••••', { mono: true, focus: true, h: 38 })}
  ${field(460, 412, 360, 'Confirmar nova senha', '••••••••••••', { mono: true, h: 38 })}
  <!-- Checklist -->
  <rect x="460" y="468" width="360" height="96" rx="10" fill="#f8fafc" stroke="#e2e8f0"/>
  <text x="478" y="490" class="t" font-size="11" font-weight="700" fill="#0f172a">Requisitos de segurança</text>
  <text x="478" y="510" class="t" font-size="11" fill="#047857">✓ Pelo menos 8 caracteres</text>
  <text x="478" y="528" class="t" font-size="11" fill="#047857">✓ Pelo menos uma letra e um número</text>
  <text x="478" y="546" class="t" font-size="11" fill="#047857">✓ Confirmar que os dois campos são iguais</text>
  <rect x="460" y="582" width="360" height="42" rx="10" fill="#0284c7"/>
  <text x="640" y="608" text-anchor="middle" class="t" font-size="12.5" font-weight="700" fill="#ffffff">Salvar nova senha e voltar ao login</text>
  ${calloutPin(446, 362, 1)}
  ${calloutPin(446, 514, 2)}
  ${calloutPin(832, 603, 3)}
`, { title: 'Fluxo e tela de redefinição de senha do NexClin' })));

// 3. Menu operacional e troca de filial
files.push(saveFile('primeiros-passos/menu-e-filiais.svg', wrapSvg(appShell({
  activeMenu: 'dashboard',
  highlightBranch: true,
  content: `
    ${pageHeader('Dashboard', 'Visão geral dos módulos disponíveis e da filial selecionada no topo')}
    <!-- Welcome callouts -->
    <rect x="258" y="196" width="982" height="122" rx="14" fill="#ffffff" stroke="#e2e8f0"/>
    <text x="282" y="226" class="t" font-size="14" font-weight="700" fill="#0f172a">Como se localizar no ambiente operacional</text>
    <text x="282" y="248" class="t" font-size="12" fill="#475569">1. Use o Menu Operacional à esquerda para acessar apenas os módulos autorizados para suas funções.</text>
    <text x="282" y="270" class="t" font-size="12" fill="#475569">2. Confira sempre o seletor de Filial no canto superior direito antes de agendar ou lançar registros.</text>
    <text x="282" y="292" class="t" font-size="12" fill="#475569">3. No desktop, recolha a barra lateral para ganhar espaço em telas como Agenda e Prontuário.</text>
    <!-- Module overview grid -->
    <g transform="translate(258, 344)">
      ${[
        ['Operação Diária', 'Agenda de Consultas · Painel de Chamada', 'Agendamentos, confirmações e fila TV'],
        ['Atendimento Clínico', 'Gestão de Pacientes · Prontuário Eletrônico', 'Histórico, anamnese, evolução e exames'],
        ['Catálogo e Equipe', 'Serviços · Especialidades · Equipe & Permissões', 'Procedimentos, expediente e papéis'],
        ['Gestão e Presença', 'Financeiro · Central WhatsApp · Site Institucional', 'Caixa, lembretes e domínio próprio'],
      ].map(([title, mods, desc], i) => {
        const cx = (i % 2) * 500;
        const cy = Math.floor(i / 2) * 124;
        return `
          <rect x="${cx}" y="${cy}" width="482" height="106" rx="14" fill="#ffffff" stroke="#e2e8f0"/>
          <text x="${cx + 22}" y="${cy + 30}" class="t" font-size="11" font-weight="700" fill="#0369a1">${esc(title)}</text>
          <text x="${cx + 22}" y="${cy + 55}" class="t" font-size="13.5" font-weight="700" fill="#0f172a">${esc(mods)}</text>
          <text x="${cx + 22}" y="${cy + 78}" class="t" font-size="11.5" fill="#64748b">${esc(desc)}</text>`;
      }).join('')}
    </g>
    ${calloutPin(234, 152, 1)}
    ${calloutPin(740, 80, 2)}
    ${calloutPin(950, 80, 3)}
  `,
}), { title: 'Menu lateral operacional e seletor de filial do NexClin' })));

// 4. Clínica, Filiais e Salas
files.push(saveFile('configuracao-clinica/clinica-e-filiais.svg', wrapSvg(appShell({
  activeMenu: 'settings',
  content: `
    ${pageHeader('Configurações da Clínica & Rede de Filiais', 'Identidade jurídica, informações de contato, unidades e salas cadastradas', 'Salvar alterações')}
    <!-- Segmented tabs -->
    <rect x="258" y="182" width="320" height="36" rx="10" fill="#f1f5f9" stroke="#e2e8f0"/>
    <rect x="262" y="186" width="148" height="28" rx="7" fill="#ffffff"/>
    <text x="336" y="204" text-anchor="middle" class="t" font-size="11.5" font-weight="700" fill="#0f172a">Clínica &amp; Unidades</text>
    <text x="494" y="204" text-anchor="middle" class="t" font-size="11.5" font-weight="600" fill="#64748b">Integrações Avançadas</text>
    <!-- Institutional Data Card -->
    <rect x="258" y="232" width="982" height="174" rx="14" fill="#ffffff" stroke="#e2e8f0"/>
    <text x="282" y="260" class="t" font-size="13.5" font-weight="700" fill="#0f172a">Dados Institucionais da Organização</text>
    ${field(282, 294, 300, 'Nome Fantasia', 'Clínica Modelo NexClin')}
    ${field(600, 294, 300, 'Razão Social', 'Clínica Modelo Saúde Ltda.')}
    ${field(918, 294, 298, 'CNPJ', '00.000.000/0001-00', { mono: true })}
    ${field(282, 356, 300, 'Telefone Principal', '(11) 90000-0101', { mono: true })}
    ${field(600, 356, 300, 'E-mail Institucional', 'contato@clinicamodelo.example')}
    ${field(918, 356, 298, 'Política Padrão', 'Multiunidade (Matriz + Filial)')}
    <!-- Branches Card -->
    <rect x="258" y="424" width="982" height="236" rx="14" fill="#ffffff" stroke="#e2e8f0"/>
    <text x="282" y="454" class="t" font-size="13.5" font-weight="700" fill="#0f172a">Unidades (Matriz e Filiais) e Compartilhamento de Pacientes</text>
    <rect x="1086" y="435" width="130" height="30" rx="8" fill="#f0f9ff" stroke="#bae6fd"/>
    <text x="1151" y="454" text-anchor="middle" class="t" font-size="11" font-weight="700" fill="#0369a1">+ Nova Filial</text>
    <!-- Matriz -->
    <rect x="282" y="476" width="458" height="162" rx="12" fill="#f8fafc" stroke="#cbd5e1"/>
    <text x="304" y="504" class="t" font-size="13.5" font-weight="700" fill="#0f172a">Unidade Matriz · Centro</text>
    <text x="304" y="524" class="t" font-size="11" fill="#64748b">Av. Exemplo Central, 100 · São Paulo - SP · CEP 00000-000</text>
    <text x="304" y="552" class="t" font-size="11" font-weight="700" fill="#0369a1">Regra: Modelo B (Compartilhado com outras filiais)</text>
    <line x1="304" y1="570" x2="718" y2="570" stroke="#e2e8f0"/>
    <text x="304" y="594" class="t" font-size="11" font-weight="600" fill="#334155">Consultórios cadastrados:</text>
    <text x="304" y="614" class="t" font-size="11" fill="#475569">Consultório 1 (Cardiologia) · Consultório 2 (Clínica Geral) · Sala 3</text>
    <!-- Filial Sul -->
    <rect x="758" y="476" width="458" height="162" rx="12" fill="#f8fafc" stroke="#cbd5e1"/>
    <text x="780" y="504" class="t" font-size="13.5" font-weight="700" fill="#0f172a">Filial Sul · Bairro Exemplo</text>
    <text x="780" y="524" class="t" font-size="11" fill="#64748b">Rua das Acácias, 250 · São Paulo - SP · CEP 00000-001</text>
    <text x="780" y="552" class="t" font-size="11" font-weight="700" fill="#475569">Regra: Modelo A (Exclusivo da filial)</text>
    <line x1="780" y1="570" x2="1194" y2="570" stroke="#e2e8f0"/>
    <text x="780" y="594" class="t" font-size="11" font-weight="600" fill="#334155">Consultórios cadastrados:</text>
    <text x="780" y="614" class="t" font-size="11" fill="#475569">Consultório A (Dermatologia) · Consultório B (Retornos)</text>
    ${calloutPin(336, 178, 1)}
    ${calloutPin(1151, 476, 2)}
    ${calloutPin(512, 550, 3)}
  `,
}), { title: 'Tela de configuração da clínica, filiais e salas no NexClin' })));

// 5. Seleção automática e Google Calendar
files.push(saveFile('configuracao-clinica/selecao-automatica-e-google-calendar.svg', wrapSvg(appShell({
  activeMenu: 'settings',
  content: `
    ${pageHeader('Configurações da Clínica & Rede de Filiais', 'Preferências de seleção de profissionais e integração OAuth 2.0 com Google Calendar', 'Salvar preferências')}
    <!-- Tabs -->
    <rect x="258" y="182" width="320" height="36" rx="10" fill="#f1f5f9" stroke="#e2e8f0"/>
    <text x="336" y="204" text-anchor="middle" class="t" font-size="11.5" font-weight="600" fill="#64748b">Clínica &amp; Unidades</text>
    <rect x="412" y="186" width="162" height="28" rx="7" fill="#ffffff"/>
    <text x="493" y="204" text-anchor="middle" class="t" font-size="11.5" font-weight="700" fill="#0f172a">Integrações Avançadas</text>
    <!-- Auto select card -->
    <rect x="258" y="234" width="982" height="148" rx="14" fill="#ffffff" stroke="#e2e8f0"/>
    <text x="284" y="264" class="t" font-size="13.5" font-weight="700" fill="#0f172a">Seleção automática de profissional pela especialidade</text>
    <rect x="676" y="246" width="142" height="24" rx="6" fill="#f1f5f9" stroke="#cbd5e1"/>
    <text x="747" y="262" text-anchor="middle" class="t" font-size="10.5" font-weight="700" fill="#475569">Desabilitado (Padrão)</text>
    <text x="284" y="294" class="t" font-size="11.5" fill="#475569">Desabilitado (padrão): a recepção e o portal exigem seleção manual do profissional antes de exibir horários.</text>
    <text x="284" y="314" class="t" font-size="11.5" fill="#475569">Habilitado: escolhe profissional elegível com expediente aberto + Google Agenda livre + sem conflito no NexClin.</text>
    <rect x="284" y="330" width="600" height="34" rx="8" fill="#f0f9ff" stroke="#bae6fd"/>
    <text x="300" y="351" class="t" font-size="11" font-weight="600" fill="#0369a1">Recomendação: mantenha Desabilitado se os pacientes preferem escolher seu médico.</text>
    <!-- Toggle OFF -->
    <rect x="1146" y="278" width="58" height="30" rx="15" fill="#cbd5e1"/>
    <circle cx="1162" cy="293" r="11" fill="#ffffff"/>
    <!-- Google Calendar Card -->
    <rect x="258" y="400" width="982" height="260" rx="14" fill="#ffffff" stroke="#e2e8f0"/>
    <text x="284" y="432" class="t" font-size="14" font-weight="700" fill="#0f172a">Google Agenda Multi-Tenant (OAuth 2.0 por Clínica)</text>
    <text x="284" y="452" class="t" font-size="11.5" fill="#64748b">Cada profissional mantém sua própria subagenda sincronizada com validação dupla contra sobreposição.</text>
    <rect x="1038" y="418" width="174" height="34" rx="9" fill="#0f766e"/>
    <text x="1125" y="439" text-anchor="middle" class="t" font-size="11.5" font-weight="700" fill="#ffffff">Conectar conta Google</text>
    <!-- 3-step sync diagram -->
    <g transform="translate(284, 480)">
      <rect x="0" y="0" width="276" height="148" rx="12" fill="#f8fafc" stroke="#cbd5e1"/>
      <text x="18" y="28" class="t" font-size="11" font-weight="700" fill="#0369a1">Etapa 1 · Clínica</text>
      <text x="18" y="54" class="t" font-size="13" font-weight="700" fill="#0f172a">Autorização OAuth 2.0</text>
      <text x="18" y="78" class="t" font-size="11" fill="#475569">Conecta a conta Google da</text>
      <text x="18" y="95" class="t" font-size="11" fill="#475569">Clínica Modelo NexClin</text>
      <text x="18" y="124" class="m" font-size="10.5" fill="#047857">Status: Exemplo ilustrativo</text>
      <line x1="276" y1="74" x2="318" y2="74" stroke="#0369a1" stroke-width="2" marker-end="url(#arrowSky)"/>
      <rect x="326" y="0" width="276" height="148" rx="12" fill="#f8fafc" stroke="#cbd5e1"/>
      <text x="344" y="28" class="t" font-size="11" font-weight="700" fill="#0369a1">Etapa 2 · Subagendas</text>
      <text x="344" y="54" class="t" font-size="13" font-weight="700" fill="#0f172a">Agenda individual por médico</text>
      <text x="344" y="78" class="t" font-size="11" fill="#475569">• Dra. Mariana Oliveira</text>
      <text x="344" y="96" class="t" font-size="11" fill="#475569">• Dr. Rafael Martins</text>
      <text x="344" y="124" class="t" font-size="10.5" fill="#64748b">Isoladas entre si e por clínica</text>
      <line x1="602" y1="74" x2="644" y2="74" stroke="#0369a1" stroke-width="2" marker-end="url(#arrowSky)"/>
      <rect x="652" y="0" width="276" height="148" rx="12" fill="#ecfdf5" stroke="#86efac"/>
      <text x="670" y="28" class="t" font-size="11" font-weight="700" fill="#047857">Etapa 3 · Fail-closed</text>
      <text x="670" y="54" class="t" font-size="13" font-weight="700" fill="#065f46">Validação dupla ativa</text>
      <text x="670" y="78" class="t" font-size="11" fill="#065f46">Só exibe horários realmente</text>
      <text x="670" y="95" class="t" font-size="11" fill="#065f46">livres no expediente e Google.</text>
      <text x="670" y="124" class="t" font-size="10.5" fill="#047857">Sem conflitos nem falsos livres</text>
    </g>
    ${calloutPin(493, 178, 1)}
    ${calloutPin(1175, 272, 2)}
    ${calloutPin(1125, 412, 3)}
  `,
}), { title: 'Configuração de seleção automática de profissional e Google Calendar' })));

// 6. Cadastro de Profissional
files.push(saveFile('profissionais/cadastro-profissional.svg', wrapSvg(appShell({
  activeMenu: 'users',
  content: `
    ${pageHeader('Equipe & Permissões', 'Profissionais de saúde, especialidades atendidas e vínculos com matriz e filiais', '+ Novo Profissional')}
    <!-- Subtabs -->
    <g transform="translate(258, 180)">
      <rect x="0" y="0" width="166" height="32" rx="8" fill="#f1f5f9" stroke="#e2e8f0"/>
      <text x="83" y="20" text-anchor="middle" class="t" font-size="11" font-weight="600" fill="#64748b">Visão Geral da Equipe</text>
      <rect x="174" y="0" width="210" height="32" rx="8" fill="#ffffff" stroke="#0284c7" stroke-width="1.5"/>
      <text x="279" y="20" text-anchor="middle" class="t" font-size="11" font-weight="700" fill="#0369a1">Profissionais de Saúde (2)</text>
      <rect x="392" y="0" width="174" height="32" rx="8" fill="#f1f5f9" stroke="#e2e8f0"/>
      <text x="479" y="20" text-anchor="middle" class="t" font-size="11" font-weight="600" fill="#64748b">Usuários do Sistema (3)</text>
      <rect x="574" y="0" width="168" height="32" rx="8" fill="#f1f5f9" stroke="#e2e8f0"/>
      <text x="658" y="20" text-anchor="middle" class="t" font-size="11" font-weight="600" fill="#64748b">Papéis e Permissões</text>
    </g>
    <!-- Two professional cards -->
    <rect x="258" y="232" width="480" height="422" rx="14" fill="#ffffff" stroke="#cbd5e1"/>
    <circle cx="298" cy="276" r="22" fill="#0369a1"/>
    <text x="298" y="281" text-anchor="middle" class="t" font-size="13" font-weight="700" fill="#ffffff">MO</text>
    <text x="332" y="270" class="t" font-size="14.5" font-weight="800" fill="#0f172a">Dra. Mariana Oliveira</text>
    <text x="332" y="289" class="m" font-size="11" fill="#0369a1">CRM-SP 000123 · Ativa</text>
    <line x1="280" y1="316" x2="716" y2="316" stroke="#f1f5f9"/>
    <text x="282" y="344" class="t" font-size="11" font-weight="700" fill="#475569">Especialidades vinculadas</text>
    <text x="282" y="366" class="t" font-size="12" fill="#0f172a">Cardiologia · Clínica Geral</text>
    <text x="282" y="400" class="t" font-size="11" font-weight="700" fill="#475569">Unidades de atendimento</text>
    <text x="282" y="422" class="t" font-size="12" fill="#0f172a">Unidade Matriz · Centro</text>
    <text x="282" y="456" class="t" font-size="11" font-weight="700" fill="#475569">Procedimentos habilitados</text>
    <text x="282" y="478" class="t" font-size="11.5" fill="#334155">Primeira Consulta (40 min) · Retorno (20 min) · Eletrocardiograma</text>
    <text x="282" y="512" class="t" font-size="11" font-weight="700" fill="#475569">Expediente cadastrado</text>
    <text x="282" y="534" class="m" font-size="11.5" fill="#047857">Seg–Sex · 08:00–12:00 e 14:00–18:00</text>
    <rect x="282" y="576" width="212" height="36" rx="8" fill="#0369a1"/>
    <text x="388" y="598" text-anchor="middle" class="t" font-size="11.5" font-weight="700" fill="#ffffff">Editar dados e expediente</text>
    <rect x="506" y="576" width="208" height="36" rx="8" fill="#f8fafc" stroke="#cbd5e1"/>
    <text x="610" y="598" text-anchor="middle" class="t" font-size="11.5" font-weight="600" fill="#334155">Ver vínculos</text>
    <!-- Second card -->
    <rect x="760" y="232" width="480" height="422" rx="14" fill="#ffffff" stroke="#e2e8f0"/>
    <circle cx="800" cy="276" r="22" fill="#0f766e"/>
    <text x="800" y="281" text-anchor="middle" class="t" font-size="13" font-weight="700" fill="#ffffff">RM</text>
    <text x="834" y="270" class="t" font-size="14.5" font-weight="800" fill="#0f172a">Dr. Rafael Martins</text>
    <text x="834" y="289" class="m" font-size="11" fill="#0f766e">CRM-SP 000456 · Ativo</text>
    <line x1="782" y1="316" x2="1218" y2="316" stroke="#f1f5f9"/>
    <text x="784" y="344" class="t" font-size="11" font-weight="700" fill="#475569">Especialidades vinculadas</text>
    <text x="784" y="366" class="t" font-size="12" fill="#0f172a">Dermatologia</text>
    <text x="784" y="400" class="t" font-size="11" font-weight="700" fill="#475569">Unidades de atendimento</text>
    <text x="784" y="422" class="t" font-size="12" fill="#0f172a">Filial Sul · Bairro Exemplo</text>
    <text x="784" y="456" class="t" font-size="11" font-weight="700" fill="#475569">Procedimentos habilitados</text>
    <text x="784" y="478" class="t" font-size="11.5" fill="#334155">Consulta Dermatológica (30 min) · Avaliação de Pele (45 min)</text>
    <text x="784" y="512" class="t" font-size="11" font-weight="700" fill="#475569">Expediente cadastrado</text>
    <text x="784" y="534" class="m" font-size="11.5" fill="#047857">Ter e Qui · 09:00–17:00</text>
    <rect x="784" y="576" width="212" height="36" rx="8" fill="#f8fafc" stroke="#cbd5e1"/>
    <text x="890" y="598" text-anchor="middle" class="t" font-size="11.5" font-weight="600" fill="#334155">Editar dados e expediente</text>
    ${calloutPin(537, 178, 1)}
    ${calloutPin(1152, 120, 2)}
    ${calloutPin(388, 570, 3)}
  `,
}), { title: 'Tela de cadastro e vínculo de profissionais de saúde' })));

// 7. Expediente do Profissional
files.push(saveFile('profissionais/expediente-profissional.svg', wrapSvg(appShell({
  activeMenu: 'users',
  content: `
    ${pageHeader('Expediente e Dias de Atendimento', 'Dra. Mariana Oliveira · CRM-SP 000123 · Unidade Matriz', 'Salvar expediente')}
    <rect x="258" y="186" width="982" height="472" rx="14" fill="#ffffff" stroke="#e2e8f0"/>
    <!-- Preset buttons -->
    <text x="282" y="218" class="t" font-size="13" font-weight="700" fill="#0f172a">Grade semanal de atendimento</text>
    <rect x="820" y="198" width="250" height="30" rx="7" fill="#f0f9ff" stroke="#bae6fd"/>
    <text x="945" y="217" text-anchor="middle" class="t" font-size="11" font-weight="700" fill="#0369a1">Preencher seg–sex (08:00–18:00)</text>
    <rect x="1080" y="198" width="136" height="30" rx="7" fill="#ffffff" stroke="#cbd5e1"/>
    <text x="1148" y="217" text-anchor="middle" class="t" font-size="11" font-weight="600" fill="#475569">Limpar dias</text>
    <!-- Days -->
    ${[
      ['Segunda-feira', true, '08:00', '12:00', '14:00', '18:00'],
      ['Terça-feira', true, '08:00', '12:00', '14:00', '18:00'],
      ['Quarta-feira', true, '08:00', '12:00', '14:00', '18:00'],
      ['Quinta-feira', true, '08:00', '12:00', '14:00', '18:00'],
      ['Sexta-feira', true, '08:00', '12:00', '13:30', '17:00'],
      ['Sábado', false, '', '', '', ''],
      ['Domingo', false, '', '', '', ''],
    ].map(([day, active, s1, e1, s2, e2], idx) => {
      const y = 244 + idx * 52;
      return `
        <rect x="282" y="${y}" width="934" height="44" rx="9" fill="${active ? '#ffffff' : '#f1f5f9'}" stroke="${active ? '#bae6fd' : '#e2e8f0'}"/>
        <rect x="298" y="${y + 13}" width="18" height="18" rx="4" fill="${active ? '#0284c7' : '#ffffff'}" stroke="${active ? '#0284c7' : '#94a3b8'}"/>
        ${active ? `<path d="M302 ${y + 22} l3.5 3.5 l6 -7" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>` : ''}
        <text x="328" y="${y + 26}" class="t" font-size="12" font-weight="700" fill="${active ? '#0f172a' : '#64748b'}">${day}</text>
        ${active ? `
          <rect x="500" y="${y + 8}" width="142" height="28" rx="6" fill="#f8fafc" stroke="#cbd5e1"/>
          <text x="571" y="${y + 26}" text-anchor="middle" class="m" font-size="11.5" fill="#0f172a">${s1} – ${e1}</text>
          <rect x="656" y="${y + 8}" width="142" height="28" rx="6" fill="#f8fafc" stroke="#cbd5e1"/>
          <text x="727" y="${y + 26}" text-anchor="middle" class="m" font-size="11.5" fill="#0f172a">${s2} – ${e2}</text>
          <text x="822" y="${y + 26}" class="t" font-size="10.5" fill="#64748b">Intervalo: ${e1} às ${s2}</text>
          <text x="1192" y="${y + 26}" text-anchor="end" class="t" font-size="11" font-weight="600" fill="#0369a1">+ Turno</text>
        ` : `<text x="500" y="${y + 26}" class="t" font-size="11.5" fill="#94a3b8">Sem atendimento configurado neste dia</text>`}
      `;
    }).join('')}
    <!-- Warning footer note -->
    <rect x="282" y="614" width="934" height="32" rx="8" fill="#fffbeb" stroke="#fde68a"/>
    <text x="298" y="634" class="t" font-size="10.5" fill="#92400e">Sem expediente salvo, a agenda exibe: "Profissional sem agenda aberta para o período desejado".</text>
    ${calloutPin(945, 194, 1)}
    ${calloutPin(307, 250, 2)}
    ${calloutPin(571, 250, 3)}
    ${calloutPin(1152, 120, 4)}
  `,
}), { title: 'Editor de expediente semanal do profissional de saúde' })));

// 8. Gestão de Pacientes
files.push(saveFile('pacientes/gestao-pacientes.svg', wrapSvg(appShell({
  activeMenu: 'patients',
  content: `
    ${pageHeader('Gestão de Pacientes', 'Cadastro, busca rápida, status ativo/inativo e atalhos para Agenda e Prontuário', '+ Cadastrar Novo Paciente', 258, 136, 206)}
    <!-- Search bar -->
    <rect x="258" y="182" width="982" height="54" rx="12" fill="#ffffff" stroke="#e2e8f0"/>
    <rect x="276" y="194" width="540" height="30" rx="8" fill="#f8fafc" stroke="#cbd5e1"/>
    <text x="296" y="213" class="t" font-size="11.5" fill="#64748b">Pesquisar por Nome, CPF ou Telefone...</text>
    <rect x="836" y="194" width="180" height="30" rx="8" fill="#f8fafc" stroke="#cbd5e1"/>
    <text x="852" y="213" class="t" font-size="11" font-weight="600" fill="#334155">Status: Todos ▾</text>
    <rect x="1030" y="194" width="194" height="30" rx="8" fill="#f0f9ff" stroke="#bae6fd"/>
    <text x="1127" y="213" text-anchor="middle" class="t" font-size="11" font-weight="700" fill="#0369a1">Base: Modelo B (Compartilhado)</text>
    <!-- Table -->
    <rect x="258" y="252" width="982" height="398" rx="14" fill="#ffffff" stroke="#e2e8f0"/>
    <path d="M258 266 a14 14 0 0 1 14 -14 h954 a14 14 0 0 1 14 14 v28 h-982 z" fill="#f8fafc"/>
    <line x1="258" y1="294" x2="1240" y2="294" stroke="#e2e8f0"/>
    <text x="282" y="278" class="t" font-size="10.5" font-weight="700" fill="#64748b">PACIENTE</text>
    <text x="560" y="278" class="t" font-size="10.5" font-weight="700" fill="#64748b">TELEFONE / WHATSAPP</text>
    <text x="770" y="278" class="t" font-size="10.5" font-weight="700" fill="#64748b">STATUS</text>
    <text x="900" y="278" class="t" font-size="10.5" font-weight="700" fill="#64748b">AÇÕES RÁPIDAS</text>
    ${[
      ['Ana Carolina Souza', 'CPF 000.000.001-00 · Nasc. 14/05/1991', '(11) 90000-0201', 'Ativo', true],
      ['Pedro Henrique Almeida', 'CPF 000.000.002-00 · Nasc. 22/09/1986', '(11) 90000-0202', 'Ativo', true],
      ['Beatriz Lima Rocha', 'CPF 000.000.003-00 · Nasc. 03/11/1995', '(11) 90000-0203', 'Ativo', true],
      ['Lucas Ferreira Mendes', 'CPF 000.000.004-00 · Nasc. 18/02/1979', '(11) 90000-0204', 'Inativo', false],
    ].map(([name, meta, phone, status, isActive], i) => {
      const y = 294 + i * 74;
      return `
        <line x1="258" y1="${y + 74}" x2="1240" y2="${y + 74}" stroke="#f1f5f9"/>
        <text x="282" y="${y + 32}" class="t" font-size="12.5" font-weight="700" fill="#0f172a">${name}</text>
        <text x="282" y="${y + 50}" class="m" font-size="10.5" fill="#64748b">${meta}</text>
        <text x="560" y="${y + 41}" class="m" font-size="11.5" fill="#334155">${phone}</text>
        <text x="770" y="${y + 41}" class="t" font-size="11.5" font-weight="700" fill="${isActive ? '#047857' : '#64748b'}">${status}</text>
        <rect x="900" y="${y + 22}" width="92" height="28" rx="7" fill="${isActive ? '#f0f9ff' : '#f1f5f9'}" stroke="${isActive ? '#bae6fd' : '#e2e8f0'}"/>
        <text x="946" y="${y + 40}" text-anchor="middle" class="t" font-size="10.5" font-weight="700" fill="${isActive ? '#0369a1' : '#94a3b8'}">Agendar</text>
        <rect x="1002" y="${y + 22}" width="96" height="28" rx="7" fill="#f8fafc" stroke="#cbd5e1"/>
        <text x="1050" y="${y + 40}" text-anchor="middle" class="t" font-size="10.5" font-weight="600" fill="#334155">Prontuário</text>
        <rect x="1108" y="${y + 22}" width="104" height="28" rx="7" fill="#f8fafc" stroke="#cbd5e1"/>
        <text x="1160" y="${y + 40}" text-anchor="middle" class="t" font-size="10.5" font-weight="600" fill="#334155">Editar / Status</text>
      `;
    }).join('')}
    <text x="282" y="624" class="t" font-size="11" fill="#64748b">Pacientes inativos preservam histórico clínico e financeiro, mas ficam bloqueados para novos agendamentos diretos.</text>
    ${calloutPin(1136, 120, 1)}
    ${calloutPin(540, 194, 2)}
    ${calloutPin(946, 316, 3)}
  `,
}), { title: 'Tela de Gestão de Pacientes do NexClin com dados fictícios' })));

// 9. Agenda de Consultas + Modal Novo Agendamento
files.push(saveFile('agendamentos/agenda-e-novo-agendamento.svg', wrapSvg(appShell({
  activeMenu: 'appointments',
  content: `
    ${pageHeader('Agenda de Consultas', 'Terça-feira, 12/01/2027 · Unidade Matriz · Grade visual por profissional', '+ Novo Agendamento', 258, 136, 174)}
    <!-- Background simplified grid -->
    <rect x="258" y="182" width="440" height="476" rx="14" fill="#ffffff" stroke="#e2e8f0"/>
    <text x="280" y="210" class="t" font-size="12" font-weight="700" fill="#0f172a">Horários do dia — Dra. Mariana Oliveira</text>
    ${[
      ['08:00', 'Pedro Henrique Almeida · Retorno', '#ecfdf5', '#86efac', '#065f46', 'Confirmado'],
      ['09:00', 'Ana Carolina Souza · Primeira Consulta', '#f0f9ff', '#bae6fd', '#0369a1', 'Agendado'],
      ['10:00', 'Horário livre para agendamento', '#f8fafc', '#e2e8f0', '#64748b', 'Livre'],
      ['10:40', 'Beatriz Lima Rocha · Eletrocardiograma', '#fffbeb', '#fde68a', '#92400e', 'Aguardando'],
      ['14:00', 'Horário livre para agendamento', '#f8fafc', '#e2e8f0', '#64748b', 'Livre'],
      ['15:00', 'Horário livre para agendamento', '#f8fafc', '#e2e8f0', '#64748b', 'Livre'],
    ].map(([hr, lbl, bg, bd, fg, st], i) => {
      const y = 232 + i * 64;
      return `
        <text x="278" y="${y + 30}" class="m" font-size="11.5" font-weight="700" fill="#475569">${hr}</text>
        <rect x="330" y="${y + 6}" width="348" height="48" rx="9" fill="${bg}" stroke="${bd}"/>
        <text x="346" y="${y + 27}" class="t" font-size="11.5" font-weight="700" fill="${fg}">${lbl}</text>
        <text x="346" y="${y + 44}" class="t" font-size="10.5" fill="${fg}" opacity="0.85">${st}</text>
      `;
    }).join('')}
    <!-- Foreground Modal: Novo Agendamento -->
    <rect x="718" y="182" width="522" height="476" rx="16" fill="#ffffff" stroke="#0284c7" stroke-width="1.5" filter="url(#cardShadow)"/>
    <path d="M718 198 a16 16 0 0 1 16 -16 h490 a16 16 0 0 1 16 16 v38 h-522 z" fill="#0f172a"/>
    <text x="742" y="214" class="t" font-size="14" font-weight="700" fill="#ffffff">Novo Agendamento</text>
    <text x="1216" y="214" text-anchor="end" class="t" font-size="12" fill="#94a3b8">✕</text>
    ${field(742, 266, 474, '1. Paciente (ativo)', 'Ana Carolina Souza · (11) 90000-0201')}
    ${field(742, 326, 228, '2. Procedimento / Serviço', 'Primeira Consulta (40 min)')}
    ${field(988, 326, 228, '3. Profissional (manual)', 'Dra. Mariana Oliveira', { focus: true })}
    ${field(742, 386, 228, '4. Data da consulta', '12/01/2027', { mono: true })}
    ${field(988, 386, 228, 'Unidade', 'Unidade Matriz · Centro')}
    <text x="742" y="446" class="t" font-size="11" font-weight="700" fill="#334155">5. Horários disponíveis (validação dupla NexClin + Google)</text>
    ${['09:00', '10:00', '11:00', '14:00', '15:00', '16:20'].map((slot, idx) => {
      const sx = 742 + (idx % 3) * 162;
      const sy = 458 + Math.floor(idx / 3) * 42;
      const selected = slot === '10:00';
      return `
        <rect x="${sx}" y="${sy}" width="148" height="34" rx="8" fill="${selected ? '#0369a1' : '#f8fafc'}" stroke="${selected ? '#0369a1' : '#cbd5e1'}"/>
        <text x="${sx + 74}" y="${sy + 21}" text-anchor="middle" class="m" font-size="12" font-weight="700" fill="${selected ? '#ffffff' : '#0f172a'}">${slot}</text>`;
    }).join('')}
    <rect x="742" y="550" width="474" height="38" rx="8" fill="#ecfdf5" stroke="#86efac"/>
    <text x="758" y="573" class="t" font-size="11" font-weight="600" fill="#065f46">Horário 10:00 confirmado livre no expediente e na subagenda Google.</text>
    <rect x="1038" y="604" width="178" height="36" rx="9" fill="#0369a1"/>
    <text x="1127" y="626" text-anchor="middle" class="t" font-size="12" font-weight="700" fill="#ffffff">Confirmar Agendamento</text>
    <rect x="926" y="604" width="102" height="36" rx="9" fill="#f1f5f9"/>
    <text x="977" y="626" text-anchor="middle" class="t" font-size="11.5" font-weight="600" fill="#475569">Cancelar</text>
    ${calloutPin(730, 266, 1)}
    ${calloutPin(1218, 326, 2)}
    ${calloutPin(976, 458, 3)}
    ${calloutPin(1218, 604, 4)}
  `,
}), { title: 'Agenda de Consultas e formulário Novo Agendamento no NexClin' })));

// 10. Fluxo de disponibilidade fail-closed e Lista de Espera (Diagrama)
files.push(saveFile('agendamentos/fluxo-disponibilidade-e-espera.svg', wrapSvg(`
  <rect width="1280" height="720" fill="#f8fafc"/>
  <rect x="24" y="20" width="1232" height="680" rx="18" fill="#ffffff" stroke="#e2e8f0" filter="url(#cardShadow)"/>
  ${brandLockup(56, 46, { size: 32 })}
  <text x="200" y="69" class="t" font-size="12" font-weight="600" fill="#64748b">· Fluxo de disponibilidade fail-closed e Lista de Espera</text>
  <line x1="56" y1="94" x2="1224" y2="94" stroke="#e2e8f0"/>
  <text x="56" y="132" class="t" font-size="22" font-weight="800" fill="#0f172a">Como o NexClin decide quais horários exibir ao agendar</text>
  <text x="56" y="156" class="t" font-size="12.5" fill="#475569">Validação conservadora: nenhum horário é oferecido como livre sem confirmação real.</text>
  <!-- Row 1: Decision pipeline -->
  <g transform="translate(56, 196)">
    <rect x="0" y="0" width="246" height="148" rx="14" fill="#f0f9ff" stroke="#bae6fd"/>
    <text x="20" y="30" class="t" font-size="11" font-weight="700" fill="#0369a1">PASSO 1</text>
    <text x="20" y="56" class="t" font-size="15" font-weight="800" fill="#0f172a">Expediente do Médico</text>
    <text x="20" y="82" class="t" font-size="11.5" fill="#334155">O profissional possui turno</text>
    <text x="20" y="99" class="t" font-size="11.5" fill="#334155">ativo nesse dia da semana</text>
    <text x="20" y="116" class="t" font-size="11.5" fill="#334155">na filial selecionada?</text>
    <line x1="246" y1="74" x2="292" y2="74" stroke="#0369a1" stroke-width="2.5" marker-end="url(#arrowSky)"/>
    <rect x="300" y="0" width="246" height="148" rx="14" fill="#f0f9ff" stroke="#bae6fd"/>
    <text x="320" y="30" class="t" font-size="11" font-weight="700" fill="#0369a1">PASSO 2</text>
    <text x="320" y="56" class="t" font-size="15" font-weight="800" fill="#0f172a">Reservas NexClin</text>
    <text x="320" y="82" class="t" font-size="11.5" fill="#334155">Remove consultas confirmadas</text>
    <text x="320" y="99" class="t" font-size="11.5" fill="#334155">e reservas temporárias ativas</text>
    <text x="320" y="116" class="t" font-size="11.5" fill="#334155">considerando a duração.</text>
    <line x1="546" y1="74" x2="592" y2="74" stroke="#0369a1" stroke-width="2.5" marker-end="url(#arrowSky)"/>
    <rect x="600" y="0" width="246" height="148" rx="14" fill="#f0f9ff" stroke="#bae6fd"/>
    <text x="620" y="30" class="t" font-size="11" font-weight="700" fill="#0369a1">PASSO 3</text>
    <text x="620" y="56" class="t" font-size="15" font-weight="800" fill="#0f172a">Google Calendar</text>
    <text x="620" y="82" class="t" font-size="11.5" fill="#334155">Quando ativo, valida bloqueios</text>
    <text x="620" y="99" class="t" font-size="11.5" fill="#334155">e compromissos externos na</text>
    <text x="620" y="116" class="t" font-size="11.5" fill="#334155">subagenda do profissional.</text>
    <line x1="846" y1="74" x2="892" y2="74" stroke="#0369a1" stroke-width="2.5" marker-end="url(#arrowSky)"/>
    <rect x="900" y="0" width="268" height="148" rx="14" fill="#ecfdf5" stroke="#86efac"/>
    <text x="920" y="30" class="t" font-size="11" font-weight="700" fill="#047857">RESULTADO LIVRE</text>
    <text x="920" y="56" class="t" font-size="15" font-weight="800" fill="#065f46">Exibe horários</text>
    <text x="920" y="82" class="t" font-size="11.5" fill="#065f46">Ex.: 09:00 · 10:00 · 14:00</text>
    <text x="920" y="106" class="t" font-size="11.5" fill="#065f46">Pronto para agendamento</text>
    <text x="920" y="123" class="t" font-size="11.5" fill="#065f46">com dupla confirmação.</text>
  </g>
  <!-- Branch down to fail-closed & waitlist -->
  <line x1="423" y1="344" x2="423" y2="412" stroke="#64748b" stroke-width="2" stroke-dasharray="6 4" marker-end="url(#arrowSlate)"/>
  <line x1="723" y1="344" x2="723" y2="412" stroke="#64748b" stroke-width="2" stroke-dasharray="6 4" marker-end="url(#arrowSlate)"/>
  <!-- Fail-closed box -->
  <rect x="56" y="424" width="540" height="222" rx="14" fill="#fffbeb" stroke="#fde68a"/>
  <text x="80" y="458" class="t" font-size="12" font-weight="800" fill="#92400e">Se não houver agenda aberta ou Google falhar (Fail-Closed)</text>
  <rect x="80" y="476" width="492" height="58" rx="10" fill="#ffffff" stroke="#fde68a"/>
  <text x="100" y="502" class="t" font-size="12" font-weight="700" fill="#78350f">"Profissional sem agenda aberta para o período desejado."</text>
  <text x="100" y="520" class="t" font-size="11" fill="#92400e">Nenhum horário local é exibido falsamente como confirmado.</text>
  <text x="80" y="566" class="t" font-size="11.5" fill="#78350f">Ações recomendadas:</text>
  <text x="80" y="588" class="t" font-size="11.5" fill="#92400e">• Revisar dias e turnos no cadastro do profissional.</text>
  <text x="80" y="608" class="t" font-size="11.5" fill="#92400e">• Conferir conexão Google Agenda em Integrações Avançadas.</text>
  <text x="80" y="628" class="t" font-size="11.5" fill="#92400e">• Registrar o paciente na Lista de Espera ao lado.</text>
  <!-- Waitlist box -->
  <line x1="596" y1="535" x2="652" y2="535" stroke="#0369a1" stroke-width="2.5" marker-end="url(#arrowSky)"/>
  <rect x="660" y="424" width="564" height="222" rx="14" fill="#f8fafc" stroke="#cbd5e1"/>
  <text x="684" y="458" class="t" font-size="12.5" font-weight="800" fill="#0f172a">Lista de Espera e Cancelamentos (Unidade Matriz)</text>
  ${[
    ['Beatriz Lima Rocha', 'Preferência: Manhã · Cardiologia', 'Aguardando vaga'],
    ['Lucas Ferreira Mendes', 'Preferência: Tarde · Clínica Geral', 'Aguardando vaga'],
    ['Ana Carolina Souza', 'Cancelamento 12/01 · 10:00', 'Vaga liberada → Agendar'],
  ].map(([p, pref, st], i) => {
    const ry = 478 + i * 50;
    const isOpen = i === 2;
    return `
      <rect x="684" y="${ry}" width="516" height="40" rx="8" fill="${isOpen ? '#ecfdf5' : '#ffffff'}" stroke="${isOpen ? '#86efac' : '#e2e8f0'}"/>
      <text x="700" y="${ry + 24}" class="t" font-size="11.5" font-weight="700" fill="#0f172a">${p}</text>
      <text x="880" y="${ry + 24}" class="t" font-size="10.5" fill="#64748b">${pref}</text>
      <text x="1184" y="${ry + 24}" text-anchor="end" class="t" font-size="10.5" font-weight="700" fill="${isOpen ? '#047857' : '#0369a1'}">${st}</text>`;
  }).join('')}
`, { title: 'Fluxo de disponibilidade fail-closed e Lista de Espera' })));

// 11. Prontuário Eletrônico: Anamnese e Evolução
files.push(saveFile('atendimento-clinico/prontuario-eletronico-anamnese-evolucao.svg', wrapSvg(appShell({
  activeMenu: 'medical_records',
  content: `
    ${pageHeader('Prontuário Eletrônico', 'Paciente: Ana Carolina Souza · Dados demonstrativos fictícios · Sigilo clínico ativo', 'Salvar evolução')}
    <!-- Patient header strip -->
    <rect x="258" y="182" width="982" height="44" rx="10" fill="#f0f9ff" stroke="#bae6fd"/>
    <text x="278" y="208" class="t" font-size="12" font-weight="700" fill="#0f172a">Ana Carolina Souza</text>
    <text x="430" y="208" class="m" font-size="11" fill="#475569">CPF 000.000.001-00 · 35 anos · Alergias: nenhuma relatada (exemplo)</text>
    <text x="1220" y="208" text-anchor="end" class="t" font-size="11" font-weight="700" fill="#0369a1">Acesso autorizado: Função Médica</text>
    <!-- 7 real tabs -->
    <g transform="translate(258, 240)">
      ${[
        ['Anamnese', false, 110],
        ['Evoluções', true, 112],
        ['Antropometria', false, 134],
        ['Prescrições', false, 118],
        ['Atestados', false, 108],
        ['Exames', false, 96],
        ['Linha do Tempo', false, 140],
      ].reduce((acc, [label, act, w]) => {
        acc.html += `<rect x="${acc.x}" y="0" width="${w}" height="32" rx="8" fill="${act ? '#0284c7' : '#f1f5f9'}" stroke="${act ? '#0284c7' : '#e2e8f0'}"/>
        <text x="${acc.x + w / 2}" y="20" text-anchor="middle" class="t" font-size="11" font-weight="700" fill="${act ? '#ffffff' : '#475569'}">${label}</text>`;
        acc.x += w + 8;
        return acc;
      }, { x: 0, html: '' }).html}
    </g>
    <!-- Evolution content -->
    <rect x="258" y="288" width="664" height="370" rx="14" fill="#ffffff" stroke="#e2e8f0"/>
    <text x="282" y="318" class="t" font-size="13.5" font-weight="700" fill="#0f172a">Registro de Evolução Clínica (SOAP ou Evolução Livre)</text>
    <!-- Vitals strip -->
    <g transform="translate(282, 334)">
      ${[['PA', '120/80 mmHg'], ['FC', '72 bpm'], ['Temp.', '36,5 °C'], ['SpO₂', '98%'], ['Peso', '68 kg']].map(([k, v], i) => `
        <rect x="${i * 124}" y="0" width="114" height="48" rx="8" fill="#f8fafc" stroke="#e2e8f0"/>
        <text x="${i * 124 + 12}" y="18" class="t" font-size="10" font-weight="700" fill="#64748b">${k}</text>
        <text x="${i * 124 + 12}" y="37" class="m" font-size="12" font-weight="700" fill="#0f172a">${v}</text>
      `).join('')}
    </g>
    <text x="282" y="408" class="t" font-size="11" font-weight="700" fill="#334155">S / O / A / P — Evolução demonstrativa</text>
    <rect x="282" y="418" width="616" height="162" rx="10" fill="#f8fafc" stroke="#cbd5e1"/>
    <text x="298" y="444" class="t" font-size="11.5" fill="#334155">• Subjetivo: Paciente comparece para consulta de rotina preventiva (texto fictício).</text>
    <text x="298" y="468" class="t" font-size="11.5" fill="#334155">• Objetivo: Sinais vitais estáveis conforme aferição de exemplo registrada acima.</text>
    <text x="298" y="492" class="t" font-size="11.5" fill="#334155">• Avaliação: Quadro clínico simulado sem achados de urgência.</text>
    <text x="298" y="516" class="t" font-size="11.5" fill="#334155">• Plano: Orientações gerais de acompanhamento e retorno programado.</text>
    <text x="298" y="556" class="t" font-size="10.5" fill="#64748b">Anexos opcionais · Retificações registradas via adendo auditável</text>
    <rect x="748" y="596" width="150" height="36" rx="9" fill="#0f766e"/>
    <text x="823" y="618" text-anchor="middle" class="t" font-size="11.5" font-weight="700" fill="#ffffff">Adicionar Adendo</text>
    <!-- Right sidebar: Timeline preview -->
    <rect x="940" y="288" width="300" height="370" rx="14" fill="#ffffff" stroke="#e2e8f0"/>
    <text x="964" y="318" class="t" font-size="13" font-weight="700" fill="#0f172a">Histórico / Linha do Tempo</text>
    ${[
      ['12/01/2027', 'Evolução Clínica', 'Dra. Mariana Oliveira'],
      ['10/11/2026', 'Anamnese estruturada', 'Dra. Mariana Oliveira'],
      ['10/11/2026', 'Antropometria', 'Medidas registradas'],
      ['12/10/2026', 'Pedido de exame', 'Rotina laboratorial'],
    ].map(([dt, ttl, sub], i) => {
      const ty = 344 + i * 74;
      return `
        <line x1="974" y1="${ty + 18}" x2="974" y2="${ty + 66}" stroke="#cbd5e1" stroke-width="1.5"/>
        <circle cx="974" cy="${ty + 14}" r="6" fill="#0284c7"/>
        <text x="992" y="${ty + 14}" class="m" font-size="10" font-weight="700" fill="#0369a1">${dt}</text>
        <text x="992" y="${ty + 32}" class="t" font-size="12" font-weight="700" fill="#0f172a">${ttl}</text>
        <text x="992" y="${ty + 49}" class="t" font-size="10.5" fill="#64748b">${sub}</text>`;
    }).join('')}
    ${calloutPin(426, 236, 1)}
    ${calloutPin(823, 592, 2)}
    ${calloutPin(1090, 286, 3)}
  `,
}), { title: 'Tela do Prontuário Eletrônico com abas de anamnese, evolução e linha do tempo' })));

// 12. Antropometria, Prescrições, Atestados e Exames
files.push(saveFile('atendimento-clinico/documentos-clinicos-e-exames.svg', wrapSvg(appShell({
  activeMenu: 'medical_records',
  content: `
    ${pageHeader('Prontuário Eletrônico — Documentos e Avaliações', 'Abas complementares reunidas na ficha do paciente (dados fictícios)')}
    <g transform="translate(258, 190)">
      ${[
        ['Antropometria e Bioimpedância', 'Acompanhamento físico', '#f0f9ff', '#bae6fd', '#0369a1',
          ['Peso: 68,4 kg · Altura: 1,70 m', 'IMC calculado: 23,7 kg/m²', 'Evolução comparativa por consulta']],
        ['Prescrições', 'Receituário organizado', '#ffffff', '#cbd5e1', '#0f172a',
          ['Cadastro de medicamentos/orientações', 'Posologia e duração de exemplo', 'Registro salvo no histórico do paciente']],
        ['Atestados', 'Emissão estruturada', '#ffffff', '#cbd5e1', '#0f172a',
          ['Finalidade e período em dias', 'Identificação do profissional emissor', 'Associação automática à linha do tempo']],
        ['Exames', 'Solicitações e resultados', '#ffffff', '#cbd5e1', '#0f172a',
          ['Pedidos laboratoriais e de imagem', 'Cadastro de resultados recebidos', 'Consulta rápida nos retornos']],
      ].map(([title, sub, bg, bd, fg, bullets], i) => {
        const cx = (i % 2) * 500;
        const cy = Math.floor(i / 2) * 196;
        return `
          <rect x="${cx}" y="${cy}" width="482" height="176" rx="14" fill="${bg}" stroke="${bd}"/>
          <text x="${cx + 24}" y="${cy + 34}" class="t" font-size="10.5" font-weight="700" fill="#0369a1">${esc(sub)}</text>
          <text x="${cx + 24}" y="${cy + 58}" class="t" font-size="15" font-weight="800" fill="${fg}">${esc(title)}</text>
          <line x1="${cx + 24}" y1="${cy + 74}" x2="${cx + 458}" y2="${cy + 74}" stroke="#e2e8f0"/>
          ${bullets.map((b, bi) => `<text x="${cx + 24}" y="${cy + 100 + bi * 24}" class="t" font-size="12" fill="#334155">• ${esc(b)}</text>`).join('')}
        `;
      }).join('')}
    </g>
    <!-- Honest note -->
    <rect x="258" y="592" width="982" height="62" rx="12" fill="#fff1f2" stroke="#fecdd3"/>
    <text x="282" y="619" class="t" font-size="12" font-weight="700" fill="#9f1239">Nota de transparência sobre integrações externas</text>
    <text x="282" y="639" class="t" font-size="11.5" fill="#881337">Os documentos ficam organizados dentro da plataforma. Certificado digital externo ICP-Brasil e telemedicina exigem validação prévia.</text>
  `,
}), { title: 'Abas complementares do Prontuário Eletrônico: antropometria, prescrições, atestados e exames' })));

// 13. Especialidades e Procedimentos
files.push(saveFile('servicos/especialidades-e-procedimentos.svg', wrapSvg(appShell({
  activeMenu: 'services',
  content: `
    ${pageHeader('Procedimentos e Serviços', 'Catálogo clínico vinculado às especialidades, durações e profissionais habilitados', '+ Novo Procedimento')}
    <!-- Relationship diagram strip -->
    <rect x="258" y="182" width="982" height="92" rx="12" fill="#f0f9ff" stroke="#bae6fd"/>
    <g transform="translate(284, 200)">
      <rect x="0" y="0" width="256" height="56" rx="10" fill="#ffffff" stroke="#bae6fd"/>
      <text x="16" y="23" class="t" font-size="10.5" font-weight="700" fill="#0369a1">1. Especialidade Médica</text>
      <text x="16" y="42" class="t" font-size="12" font-weight="700" fill="#0f172a">Cardiologia · Clínica Geral</text>
      <line x1="256" y1="28" x2="322" y2="28" stroke="#0369a1" stroke-width="2" marker-end="url(#arrowSky)"/>
      <rect x="330" y="0" width="256" height="56" rx="10" fill="#ffffff" stroke="#bae6fd"/>
      <text x="346" y="23" class="t" font-size="10.5" font-weight="700" fill="#0369a1">2. Procedimento + Duração</text>
      <text x="346" y="42" class="t" font-size="12" font-weight="700" fill="#0f172a">Primeira Consulta · 40 min</text>
      <line x1="586" y1="28" x2="652" y2="28" stroke="#0369a1" stroke-width="2" marker-end="url(#arrowSky)"/>
      <rect x="660" y="0" width="270" height="56" rx="10" fill="#ecfdf5" stroke="#86efac"/>
      <text x="676" y="23" class="t" font-size="10.5" font-weight="700" fill="#047857">3. Profissionais Habilitados</text>
      <text x="676" y="42" class="t" font-size="12" font-weight="700" fill="#065f46">Dra. Mariana Oliveira (Matriz)</text>
    </g>
    <!-- Table -->
    <rect x="258" y="294" width="982" height="358" rx="14" fill="#ffffff" stroke="#e2e8f0"/>
    <path d="M258 308 a14 14 0 0 1 14 -14 h954 a14 14 0 0 1 14 14 v28 h-982 z" fill="#f8fafc"/>
    <line x1="258" y1="336" x2="1240" y2="336" stroke="#e2e8f0"/>
    <text x="282" y="320" class="t" font-size="10.5" font-weight="700" fill="#64748b">PROCEDIMENTO</text>
    <text x="560" y="320" class="t" font-size="10.5" font-weight="700" fill="#64748b">ESPECIALIDADE</text>
    <text x="740" y="320" class="t" font-size="10.5" font-weight="700" fill="#64748b">DURAÇÃO</text>
    <text x="850" y="320" class="t" font-size="10.5" font-weight="700" fill="#64748b">VALOR REF.</text>
    <text x="980" y="320" class="t" font-size="10.5" font-weight="700" fill="#64748b">PROFISSIONAL VINCULADO</text>
    ${[
      ['Primeira Consulta', 'Cardiologia', '40 min', 'R$ 350,00', 'Dra. Mariana Oliveira'],
      ['Retorno de Acompanhamento', 'Cardiologia', '20 min', 'R$ 0,00', 'Dra. Mariana Oliveira'],
      ['Consulta Clínica Geral', 'Clínica Geral', '30 min', 'R$ 240,00', 'Dra. Mariana Oliveira'],
      ['Consulta Dermatológica', 'Dermatologia', '30 min', 'R$ 320,00', 'Dr. Rafael Martins'],
    ].map(([p, e, d, v, doc], i) => {
      const y = 336 + i * 70;
      return `
        <line x1="258" y1="${y + 70}" x2="1240" y2="${y + 70}" stroke="#f1f5f9"/>
        <text x="282" y="${y + 40}" class="t" font-size="12.5" font-weight="700" fill="#0f172a">${p}</text>
        <text x="560" y="${y + 40}" class="t" font-size="12" fill="#334155">${e}</text>
        <text x="740" y="${y + 40}" class="m" font-size="11.5" font-weight="600" fill="#0369a1">${d}</text>
        <text x="850" y="${y + 40}" class="m" font-size="11.5" fill="#334155">${v}</text>
        <text x="980" y="${y + 40}" class="t" font-size="11.5" font-weight="600" fill="#047857">${doc}</text>`;
    }).join('')}
    <text x="282" y="636" class="t" font-size="11" fill="#64748b">Dica: se um procedimento não tiver profissional habilitado na filial, a agenda não conseguirá listar horários para ele.</text>
  `,
}), { title: 'Catálogo de Especialidades Médicas, Serviços e Procedimentos' })));

// 14. Dashboard e Painel de Chamada (TV / Fila)
files.push(saveFile('gestao/dashboard-e-painel-chamada.svg', wrapSvg(appShell({
  activeMenu: 'dashboard',
  content: `
    ${pageHeader('Dashboard & Painel de Chamada', 'Indicadores operacionais da unidade e visualização pública da fila na TV da recepção', 'Abrir Painel TV')}
    <!-- 4 KPI cards -->
    <g transform="translate(258, 184)">
      ${[
        ['Consultas hoje', '18', 'Unidade Matriz (exemplo)', '#0369a1'],
        ['Confirmadas', '14', 'Prontas para atendimento', '#047857'],
        ['Em espera na recepção', '3', 'Fila ativa no painel', '#b45309'],
        ['Lista de espera', '2', 'Aguardando encaixe', '#475569'],
      ].map(([k, v, s, c], i) => `
        <rect x="${i * 250}" y="0" width="232" height="106" rx="14" fill="#ffffff" stroke="#e2e8f0"/>
        <text x="${i * 250 + 20}" y="28" class="t" font-size="11" font-weight="600" fill="#64748b">${k}</text>
        <text x="${i * 250 + 20}" y="68" class="m" font-size="30" font-weight="800" fill="${c}">${v}</text>
        <text x="${i * 250 + 20}" y="90" class="t" font-size="10.5" fill="#94a3b8">${s}</text>
      `).join('')}
    </g>
    <!-- TV Preview panel -->
    <rect x="258" y="312" width="584" height="344" rx="16" fill="#0f172a"/>
    <text x="284" y="344" class="t" font-size="11" font-weight="700" fill="#7dd3fc">PRÉVIA · TELA PÚBLICA DE TV (/painel-atendimento)</text>
    <rect x="284" y="362" width="532" height="162" rx="14" fill="#0369a1"/>
    <text x="314" y="396" class="t" font-size="12" font-weight="700" fill="#bae6fd">CHAMANDO AGORA</text>
    <text x="314" y="446" class="t" font-size="30" font-weight="800" fill="#ffffff">Ana Carolina Souza</text>
    <text x="314" y="482" class="t" font-size="15" font-weight="600" fill="#e0f2fe">Consultório 1 · Dra. Mariana Oliveira</text>
    <text x="314" y="508" class="m" font-size="11" fill="#bae6fd">10:02 · Origem: Chamada manual</text>
    <text x="284" y="556" class="t" font-size="11" font-weight="700" fill="#94a3b8">ÚLTIMAS CHAMADAS</text>
    <rect x="284" y="568" width="258" height="60" rx="10" fill="#1e293b"/>
    <text x="302" y="594" class="t" font-size="13" font-weight="700" fill="#f8fafc">Pedro Henrique Almeida</text>
    <text x="302" y="614" class="t" font-size="11" fill="#94a3b8">Consultório 1 · Concluído</text>
    <rect x="558" y="568" width="258" height="60" rx="10" fill="#1e293b"/>
    <text x="576" y="594" class="t" font-size="13" font-weight="700" fill="#f8fafc">Beatriz Lima Rocha</text>
    <text x="576" y="614" class="t" font-size="11" fill="#94a3b8">Consultório 2 · Em atendimento</text>
    <!-- Right: Queue controls -->
    <rect x="862" y="312" width="378" height="344" rx="14" fill="#ffffff" stroke="#e2e8f0"/>
    <text x="886" y="344" class="t" font-size="13.5" font-weight="700" fill="#0f172a">Controles da Fila</text>
    ${[
      ['Ana Carolina Souza', 'Chamado · 10:02', 'Rechamar'],
      ['Beatriz Lima Rocha', 'Em andamento', 'Concluir'],
      ['Lucas Ferreira Mendes', 'Aguardando na recepção', 'Chamar'],
    ].map(([p, s, btn], i) => {
      const y = 368 + i * 86;
      return `
        <rect x="886" y="${y}" width="330" height="72" rx="10" fill="#f8fafc" stroke="#e2e8f0"/>
        <text x="902" y="${y + 28}" class="t" font-size="12.5" font-weight="700" fill="#0f172a">${p}</text>
        <text x="902" y="${y + 48}" class="t" font-size="11" fill="#64748b">${s}</text>
        <rect x="1116" y="${y + 20}" width="84" height="30" rx="7" fill="${i === 2 ? '#0369a1' : '#ffffff'}" stroke="${i === 2 ? '#0369a1' : '#cbd5e1'}"/>
        <text x="1158" y="${y + 39}" text-anchor="middle" class="t" font-size="10.5" font-weight="700" fill="${i === 2 ? '#ffffff' : '#334155'}">${btn}</text>`;
    }).join('')}
    ${calloutPin(1152, 120, 1)}
    ${calloutPin(1158, 540, 2)}
  `,
}), { title: 'Dashboard gerencial e Painel de Chamada para TV na recepção' })));

// 15. Módulo Financeiro
files.push(saveFile('gestao/modulo-financeiro.svg', wrapSvg(appShell({
  activeMenu: 'financial',
  content: `
    ${pageHeader('Módulo Financeiro', 'Receitas, despesas, categorias, baixas auditadas e faturamento de origem clínica', '+ Novo Recebimento')}
    <!-- Segmented tabs -->
    <rect x="258" y="182" width="380" height="34" rx="9" fill="#f1f5f9" stroke="#e2e8f0"/>
    <rect x="262" y="186" width="124" height="26" rx="6" fill="#ffffff"/>
    <text x="324" y="203" text-anchor="middle" class="t" font-size="11" font-weight="700" fill="#0f172a">Recebimentos</text>
    <text x="448" y="203" text-anchor="middle" class="t" font-size="11" font-weight="600" fill="#64748b">Despesas</text>
    <text x="568" y="203" text-anchor="middle" class="t" font-size="11" font-weight="600" fill="#64748b">Categorias</text>
    <!-- Summary row -->
    <g transform="translate(258, 232)">
      <rect x="0" y="0" width="314" height="74" rx="12" fill="#ecfdf5" stroke="#bbf7d0"/>
      <text x="20" y="26" class="t" font-size="11" font-weight="600" fill="#065f46">Receitas baixadas (exemplo)</text>
      <text x="20" y="56" class="m" font-size="22" font-weight="800" fill="#047857">R$ 1.260,00</text>
      <rect x="334" y="0" width="314" height="74" rx="12" fill="#fffbeb" stroke="#fde68a"/>
      <text x="354" y="26" class="t" font-size="11" font-weight="600" fill="#92400e">Em aberto (exemplo)</text>
      <text x="354" y="56" class="m" font-size="22" font-weight="800" fill="#b45309">R$ 350,00</text>
      <rect x="668" y="0" width="314" height="74" rx="12" fill="#f8fafc" stroke="#e2e8f0"/>
      <text x="688" y="26" class="t" font-size="11" font-weight="600" fill="#475569">Despesas do período (exemplo)</text>
      <text x="688" y="56" class="m" font-size="22" font-weight="800" fill="#0f172a">R$ 420,00</text>
    </g>
    <!-- Table -->
    <rect x="258" y="324" width="982" height="270" rx="14" fill="#ffffff" stroke="#e2e8f0"/>
    <path d="M258 338 a14 14 0 0 1 14 -14 h954 a14 14 0 0 1 14 14 v28 h-982 z" fill="#f8fafc"/>
    <line x1="258" y1="366" x2="1240" y2="366" stroke="#e2e8f0"/>
    <text x="282" y="350" class="t" font-size="10.5" font-weight="700" fill="#64748b">DATA</text>
    <text x="380" y="350" class="t" font-size="10.5" font-weight="700" fill="#64748b">DESCRIÇÃO / PACIENTE</text>
    <text x="690" y="350" class="t" font-size="10.5" font-weight="700" fill="#64748b">CATEGORIA</text>
    <text x="860" y="350" class="t" font-size="10.5" font-weight="700" fill="#64748b">VALOR</text>
    <text x="980" y="350" class="t" font-size="10.5" font-weight="700" fill="#64748b">STATUS</text>
    <text x="1120" y="350" class="t" font-size="10.5" font-weight="700" fill="#64748b">AÇÃO</text>
    ${[
      ['12/01/2027', 'Primeira Consulta · Ana Carolina Souza', 'Consultas', 'R$ 350,00', 'Em aberto', 'Dar baixa', false],
      ['11/01/2027', 'Consulta Clínica Geral · Pedro Henrique', 'Consultas', 'R$ 240,00', 'Recebido', 'Ver detalhes', true],
      ['10/01/2027', 'Consulta Dermatológica · Beatriz Lima', 'Especialidades', 'R$ 320,00', 'Recebido', 'Ver detalhes', true],
    ].map(([dt, desc, cat, val, st, act, paid], i) => {
      const y = 366 + i * 68;
      return `
        <line x1="258" y1="${y + 68}" x2="1240" y2="${y + 68}" stroke="#f1f5f9"/>
        <text x="282" y="${y + 40}" class="m" font-size="11.5" fill="#475569">${dt}</text>
        <text x="380" y="${y + 40}" class="t" font-size="12" font-weight="700" fill="#0f172a">${desc}</text>
        <text x="690" y="${y + 40}" class="t" font-size="11.5" fill="#475569">${cat}</text>
        <text x="860" y="${y + 40}" class="m" font-size="12" font-weight="700" fill="#0f172a">${val}</text>
        <text x="980" y="${y + 40}" class="t" font-size="11.5" font-weight="700" fill="${paid ? '#047857' : '#b45309'}">${st}</text>
        <rect x="1116" y="${y + 20}" width="102" height="28" rx="7" fill="${paid ? '#f8fafc' : '#0369a1'}" stroke="${paid ? '#cbd5e1' : '#0369a1'}"/>
        <text x="1167" y="${y + 38}" text-anchor="middle" class="t" font-size="10.5" font-weight="700" fill="${paid ? '#334155' : '#ffffff'}">${act}</text>`;
    }).join('')}
    <rect x="258" y="612" width="982" height="44" rx="10" fill="#fffbeb" stroke="#fde68a"/>
    <text x="280" y="638" class="t" font-size="11" fill="#92400e">Nota: o módulo abrange gestão financeira interna; emissão automática de NFSe e faturamento TISS não estão incluídos na documentação validada atual.</text>
    ${calloutPin(1152, 120, 1)}
    ${calloutPin(568, 178, 2)}
    ${calloutPin(1167, 386, 3)}
  `,
}), { title: 'Tela do Módulo Financeiro do NexClin com lançamentos demonstrativos' })));

// 16. Central WhatsApp / Megaapi
files.push(saveFile('gestao/central-whatsapp-megaapi.svg', wrapSvg(appShell({
  activeMenu: 'communication',
  content: `
    ${pageHeader('Central WhatsApp', 'Disparos e automações com instância externa Megaapi configurada pela própria clínica', 'Testar conexão')}
    <!-- Config left -->
    <rect x="258" y="184" width="468" height="468" rx="14" fill="#ffffff" stroke="#e2e8f0"/>
    <text x="282" y="216" class="t" font-size="13.5" font-weight="700" fill="#0f172a">Configuração Megaapi</text>
    <text x="282" y="236" class="t" font-size="11" fill="#64748b">Credenciais externas (preencher com os dados da sua instância).</text>
    ${field(282, 274, 420, 'Host (URL da instância)', 'https://sua-instancia-megaapi.example', { mono: true })}
    ${field(282, 336, 420, 'Instance Key', 'EXEMPLO-CHAVE-INSTANCIA-000', { mono: true })}
    ${field(282, 398, 420, 'Token', '••••••••••••••••••••••••', { mono: true })}
    ${field(282, 460, 420, 'Webhook de Entrada (opcional)', 'https://seu-fluxo-webhook.example/inbound', { mono: true })}
    <rect x="282" y="518" width="420" height="48" rx="9" fill="#fffbeb" stroke="#fde68a"/>
    <text x="298" y="539" class="t" font-size="11" font-weight="700" fill="#92400e">Dependência externa</text>
    <text x="298" y="555" class="t" font-size="10.5" fill="#92400e">Sem credenciais ativas, o sistema exibe "Megaapi Não Configurado".</text>
    <rect x="282" y="586" width="212" height="36" rx="9" fill="#0369a1"/>
    <text x="388" y="608" text-anchor="middle" class="t" font-size="11.5" font-weight="700" fill="#ffffff">Salvar credenciais</text>
    <!-- Right: Template & preview -->
    <rect x="746" y="184" width="494" height="468" rx="14" fill="#ffffff" stroke="#e2e8f0"/>
    <text x="770" y="216" class="t" font-size="13.5" font-weight="700" fill="#0f172a">Modelo de Lembrete com Variáveis Dinâmicas</text>
    <text x="770" y="246" class="t" font-size="11" font-weight="600" fill="#475569">Tags disponíveis no NexClin:</text>
    <text x="770" y="268" class="m" font-size="10.5" fill="#0369a1">{{nome_paciente}} · {{nome_clinica}} · {{nome_profissional}}</text>
    <text x="770" y="286" class="m" font-size="10.5" fill="#0369a1">{{data_consulta}} · {{horario_consulta}} · {{endereco_filial}}</text>
    <!-- Phone bubble preview -->
    <rect x="770" y="310" width="446" height="218" rx="14" fill="#ecfdf5" stroke="#bbf7d0"/>
    <text x="794" y="338" class="t" font-size="11" font-weight="700" fill="#065f46">Prévia da mensagem preenchida (exemplo)</text>
    <rect x="794" y="354" width="398" height="150" rx="12" fill="#ffffff" stroke="#bbf7d0"/>
    <text x="814" y="384" class="t" font-size="12" fill="#0f172a">Olá, <tspan font-weight="700">Ana Carolina Souza</tspan>!</text>
    <text x="814" y="408" class="t" font-size="12" fill="#0f172a">Sua consulta na <tspan font-weight="700">Clínica Modelo NexClin</tspan> está</text>
    <text x="814" y="430" class="t" font-size="12" fill="#0f172a">agendada com <tspan font-weight="700">Dra. Mariana Oliveira</tspan> em</text>
    <text x="814" y="452" class="t" font-size="12" fill="#0f172a"><tspan font-weight="700">12/01/2027 às 10:00</tspan> — Unidade Matriz.</text>
    <text x="814" y="482" class="t" font-size="10.5" fill="#64748b">Av. Exemplo Central, 100 · São Paulo - SP</text>
    <rect x="770" y="548" width="446" height="74" rx="10" fill="#f8fafc" stroke="#e2e8f0"/>
    <text x="790" y="576" class="t" font-size="11.5" font-weight="700" fill="#0f172a">Histórico de execuções</text>
    <text x="790" y="598" class="t" font-size="11" fill="#475569">Acompanhe status de cada disparo automático na aba Execuções.</text>
  `,
}), { title: 'Central WhatsApp e configuração Megaapi com variáveis dinâmicas' })));

// 17. Editor do Site Institucional
files.push(saveFile('site-clinica/editor-site-institucional.svg', wrapSvg(appShell({
  activeMenu: 'website_builder',
  content: `
    ${pageHeader('Site Institucional da Clínica', 'Editor visual white-label isolado do site comercial www.nexclin.com.br', 'Pré-visualizar site')}
    <!-- 6 real tabs -->
    <g transform="translate(258, 182)">
      ${[
        ['Identidade & Tema', true, 148],
        ['Banner & Sobre', false, 132],
        ['Serviços & Áreas', false, 138],
        ['Equipe & Contato', false, 138],
        ['Seções & SEO', false, 122],
        ['Subdomínio & Domínio', false, 168],
      ].reduce((acc, [l, act, w]) => {
        acc.html += `<rect x="${acc.x}" y="0" width="${w}" height="32" rx="8" fill="${act ? '#0284c7' : '#f1f5f9'}" stroke="${act ? '#0284c7' : '#e2e8f0'}"/>
        <text x="${acc.x + w / 2}" y="20" text-anchor="middle" class="t" font-size="10.5" font-weight="700" fill="${act ? '#ffffff' : '#475569'}">${esc(l)}</text>`;
        acc.x += w + 8;
        return acc;
      }, { x: 0, html: '' }).html}
    </g>
    <!-- Left editor panel -->
    <rect x="258" y="232" width="400" height="422" rx="14" fill="#ffffff" stroke="#e2e8f0"/>
    <text x="282" y="262" class="t" font-size="13.5" font-weight="700" fill="#0f172a">Paleta de Cores &amp; Estilo Visual</text>
    <g transform="translate(282, 282)">
      ${['#0f172a', '#0369a1', '#0f766e', '#334155', '#0284c7'].map((c, i) => `
        <rect x="${i * 68}" y="0" width="54" height="36" rx="8" fill="${c}" stroke="${i === 1 ? '#0f172a' : 'transparent'}" stroke-width="2"/>
      `).join('')}
    </g>
    ${field(282, 358, 352, 'Título principal (Hero)', 'Cuidado médico integrado e humanizado')}
    ${field(282, 424, 352, 'Especialidades exibidas', 'Cardiologia · Clínica Geral · Dermatologia')}
    ${field(282, 490, 352, 'Corpo clínico público', 'Dra. Mariana Oliveira · Dr. Rafael Martins')}
    <rect x="282" y="556" width="352" height="72" rx="10" fill="#f8fafc" stroke="#e2e8f0"/>
    <text x="300" y="582" class="t" font-size="11" font-weight="700" fill="#0f172a">SEO independente</text>
    <text x="300" y="601" class="t" font-size="10.5" fill="#475569">Defina título e descrição próprios da clínica na aba</text>
    <text x="300" y="616" class="t" font-size="10.5" fill="#475569">Seções &amp; SEO antes de publicar.</text>
    <!-- Right mini live preview -->
    <rect x="678" y="232" width="562" height="422" rx="14" fill="#ffffff" stroke="#cbd5e1"/>
    <path d="M678 246 a14 14 0 0 1 14 -14 h534 a14 14 0 0 1 14 14 v24 h-562 z" fill="#f1f5f9"/>
    <text x="700" y="261" class="m" font-size="10.5" fill="#64748b">https://clinica-modelo.nexclin.com.br</text>
    <!-- Preview site header -->
    <rect x="698" y="286" width="522" height="44" rx="8" fill="#0f172a"/>
    <text x="718" y="313" class="t" font-size="13" font-weight="800" fill="#ffffff">Clínica Modelo NexClin</text>
    <rect x="1084" y="295" width="120" height="26" rx="6" fill="#0284c7"/>
    <text x="1144" y="312" text-anchor="middle" class="t" font-size="10" font-weight="700" fill="#ffffff">Agendar Consulta</text>
    <!-- Hero preview -->
    <rect x="698" y="344" width="522" height="162" rx="10" fill="url(#lightBgGrad)" stroke="#e2e8f0"/>
    <text x="722" y="388" class="t" font-size="20" font-weight="800" fill="#0f172a">Cuidado médico integrado</text>
    <text x="722" y="414" class="t" font-size="20" font-weight="800" fill="#0369a1">e humanizado</text>
    <text x="722" y="446" class="t" font-size="11.5" fill="#475569">Atendimento em Cardiologia, Clínica Geral e Dermatologia.</text>
    <text x="722" y="468" class="t" font-size="11" fill="#64748b">Unidade Matriz · Filial Sul</text>
    <!-- Team cards preview -->
    <rect x="698" y="524" width="252" height="110" rx="10" fill="#f8fafc" stroke="#e2e8f0"/>
    <text x="718" y="556" class="t" font-size="12.5" font-weight="700" fill="#0f172a">Dra. Mariana Oliveira</text>
    <text x="718" y="576" class="t" font-size="11" fill="#0369a1">Cardiologia · CRM-SP 000123</text>
    <text x="718" y="606" class="t" font-size="10.5" fill="#64748b">Unidade Matriz</text>
    <rect x="968" y="524" width="252" height="110" rx="10" fill="#f8fafc" stroke="#e2e8f0"/>
    <text x="988" y="556" class="t" font-size="12.5" font-weight="700" fill="#0f172a">Dr. Rafael Martins</text>
    <text x="988" y="576" class="t" font-size="11" fill="#0f766e">Dermatologia · CRM-SP 000456</text>
    <text x="988" y="606" class="t" font-size="10.5" fill="#64748b">Filial Sul</text>
    ${calloutPin(332, 178, 1)}
    ${calloutPin(1152, 120, 2)}
  `,
}), { title: 'Editor visual do Site Institucional white-label da clínica' })));

// 18. Subdomínio e Domínio Próprio (Diagrama DNS)
files.push(saveFile('site-clinica/subdominio-e-dominio-proprio.svg', wrapSvg(`
  <rect width="1280" height="720" fill="#f8fafc"/>
  <rect x="24" y="20" width="1232" height="680" rx="18" fill="#ffffff" stroke="#e2e8f0" filter="url(#cardShadow)"/>
  ${brandLockup(56, 46, { size: 32 })}
  <text x="200" y="69" class="t" font-size="12" font-weight="600" fill="#64748b">· Publicação por subdomínio ou domínio próprio</text>
  <line x1="56" y1="94" x2="1224" y2="94" stroke="#e2e8f0"/>
  <text x="56" y="132" class="t" font-size="22" font-weight="800" fill="#0f172a">Como conectar o endereço web da sua clínica</text>
  <text x="56" y="156" class="t" font-size="12.5" fill="#475569">Escolha entre o subdomínio automático NexClin ou um domínio próprio validado via DNS e SSL.</text>
  <!-- Option 1 -->
  <rect x="56" y="186" width="560" height="230" rx="14" fill="#f0f9ff" stroke="#bae6fd"/>
  <text x="84" y="220" class="t" font-size="12" font-weight="800" fill="#0369a1">OPÇÃO 1 · Subdomínio automático NexClin</text>
  <rect x="84" y="242" width="504" height="44" rx="9" fill="#ffffff" stroke="#0284c7" stroke-width="1.5"/>
  <text x="104" y="270" class="m" font-size="14" font-weight="700" fill="#0f172a">clinica-modelo<tspan fill="#0369a1">.nexclin.com.br</tspan></text>
  <text x="84" y="320" class="t" font-size="12" fill="#334155">• Mínimo 3 caracteres (letras minúsculas, números e hífens).</text>
  <text x="84" y="346" class="t" font-size="12" fill="#334155">• Sem necessidade de configurar DNS externo.</text>
  <text x="84" y="372" class="t" font-size="12" fill="#334155">• Slugs reservados são bloqueados automaticamente.</text>
  <!-- Option 2 -->
  <rect x="644" y="186" width="580" height="230" rx="14" fill="#f8fafc" stroke="#cbd5e1"/>
  <text x="672" y="220" class="t" font-size="12" font-weight="800" fill="#0f172a">OPÇÃO 2 · Domínio próprio personalizado</text>
  <rect x="672" y="242" width="524" height="44" rx="9" fill="#ffffff" stroke="#cbd5e1"/>
  <text x="692" y="270" class="m" font-size="14" font-weight="700" fill="#0f172a">www.clinicamodelo.example</text>
  <text x="672" y="320" class="t" font-size="12" fill="#334155">1. Adicione o domínio na aba Subdomínio &amp; Domínio.</text>
  <text x="672" y="346" class="t" font-size="12" fill="#334155">2. Crie os registros CNAME/TXT exibidos no seu provedor DNS.</text>
  <text x="672" y="372" class="t" font-size="12" fill="#334155">3. Aguarde validação DNS e ativação do certificado SSL.</text>
  <!-- Reserved hosts matrix -->
  <rect x="56" y="446" width="1168" height="206" rx="14" fill="#0f172a"/>
  <text x="84" y="482" class="t" font-size="13" font-weight="700" fill="#7dd3fc">Separação de domínios reservados do ecossistema NexClin</text>
  <g transform="translate(84, 504)">
    ${[
      ['www.nexclin.com.br', 'Site comercial', 'Público · Institucional'],
      ['ajuda.nexclin.com.br', 'Central de Ajuda', 'Público · Documentação'],
      ['app.nexclin.com.br', 'Aplicação / ERP', 'Privado · Login obrigatório'],
      ['admin.nexclin.com.br', 'Administração SaaS', 'Restrito · Super Admin'],
    ].map(([d, n, r], i) => `
      <rect x="${i * 282}" y="0" width="264" height="118" rx="12" fill="#1e293b" stroke="#334155"/>
      <text x="${i * 282 + 18}" y="34" class="m" font-size="12" font-weight="700" fill="#ffffff">${d}</text>
      <text x="${i * 282 + 18}" y="62" class="t" font-size="13" font-weight="700" fill="#38bdf8">${n}</text>
      <text x="${i * 282 + 18}" y="88" class="t" font-size="11" fill="#94a3b8">${r}</text>
    `).join('')}
  </g>
`, { title: 'Configuração de subdomínio automático e domínio próprio da clínica' })));

// 19. Equipe e Matriz de Permissões
files.push(saveFile('administracao/equipe-permissoes-e-multipapel.svg', wrapSvg(appShell({
  activeMenu: 'users',
  content: `
    ${pageHeader('Equipe & Permissões — Usuários do Sistema', 'Controle granular de 6 ações por módulo para cada usuário da clínica', '+ Cadastrar Novo Usuário', 258, 136, 206)}
    <!-- Subtabs -->
    <g transform="translate(258, 180)">
      <rect x="0" y="0" width="166" height="32" rx="8" fill="#f1f5f9" stroke="#e2e8f0"/>
      <text x="83" y="20" text-anchor="middle" class="t" font-size="11" font-weight="600" fill="#64748b">Visão Geral</text>
      <rect x="174" y="0" width="204" height="32" rx="8" fill="#f1f5f9" stroke="#e2e8f0"/>
      <text x="276" y="20" text-anchor="middle" class="t" font-size="11" font-weight="600" fill="#64748b">Profissionais de Saúde</text>
      <rect x="386" y="0" width="194" height="32" rx="8" fill="#ffffff" stroke="#0284c7" stroke-width="1.5"/>
      <text x="483" y="20" text-anchor="middle" class="t" font-size="11" font-weight="700" fill="#0369a1">Usuários do Sistema (3)</text>
      <rect x="588" y="0" width="174" height="32" rx="8" fill="#f1f5f9" stroke="#e2e8f0"/>
      <text x="675" y="20" text-anchor="middle" class="t" font-size="11" font-weight="600" fill="#64748b">Papéis e Permissões</text>
    </g>
    <!-- Matrix card -->
    <rect x="258" y="228" width="982" height="426" rx="14" fill="#ffffff" stroke="#e2e8f0"/>
    <text x="282" y="258" class="t" font-size="13.5" font-weight="700" fill="#0f172a">Editando usuário: Juliana Costa · Papel: Recepção · Filial: Unidade Matriz</text>
    <text x="282" y="278" class="t" font-size="11" fill="#64748b">Exemplo demonstrativo de matriz de permissões por módulo (6 ações independentes).</text>
    <!-- Table header -->
    <rect x="282" y="298" width="934" height="34" rx="8" fill="#f8fafc"/>
    <text x="302" y="320" class="t" font-size="10.5" font-weight="700" fill="#475569">MÓDULO</text>
    ${['Ver', 'Cons.', 'Incl.', 'Edit.', 'Excl.', 'Adm.'].map((h, i) => `
      <text x="${680 + i * 86}" y="320" text-anchor="middle" class="t" font-size="10.5" font-weight="700" fill="#475569">${h}</text>
    `).join('')}
    ${[
      ['Agenda de Consultas', [1, 1, 1, 1, 0, 0]],
      ['Gestão de Pacientes', [1, 1, 1, 1, 0, 0]],
      ['Painel de Chamada', [1, 1, 1, 1, 0, 0]],
      ['Prontuário Eletrônico (sigilo)', [0, 0, 0, 0, 0, 0]],
      ['Módulo Financeiro', [1, 1, 0, 0, 0, 0]],
      ['Equipe & Permissões', [0, 0, 0, 0, 0, 0]],
    ].map(([mod, flags], r) => {
      const y = 340 + r * 44;
      const isClinical = r === 3;
      return `
        <line x1="282" y1="${y + 44}" x2="1216" y2="${y + 44}" stroke="#f1f5f9"/>
        ${isClinical ? `<rect x="282" y="${y + 2}" width="934" height="40" fill="#fff1f2" fill-opacity="0.5"/>` : ''}
        <text x="302" y="${y + 27}" class="t" font-size="12" font-weight="${isClinical ? '700' : '600'}" fill="${isClinical ? '#9f1239' : '#0f172a'}">${esc(mod)}</text>
        ${flags.map((on, i) => `
          <rect x="${669 + i * 86}" y="${y + 11}" width="22" height="22" rx="6" fill="${on ? '#0284c7' : '#ffffff'}" stroke="${on ? '#0284c7' : '#cbd5e1'}"/>
          ${on ? `<path d="M${674 + i * 86} ${y + 22} l4 4 l8 -8" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>` : ''}
        `).join('')}
      `;
    }).join('')}
    <rect x="1044" y="610" width="172" height="32" rx="8" fill="#0369a1"/>
    <text x="1130" y="630" text-anchor="middle" class="t" font-size="11.5" font-weight="700" fill="#ffffff">Salvar permissões</text>
    <text x="282" y="630" class="t" font-size="11" fill="#64748b">As permissões atualizadas passam a valer no menu lateral e nas validações do servidor.</text>
    ${calloutPin(483, 176, 1)}
    ${calloutPin(938, 294, 2)}
    ${calloutPin(1130, 606, 3)}
  `,
}), { title: 'Matriz de permissões por módulo em Equipe e Permissões' })));

// 20. Acúmulo de funções e autogerenciamento (Diagrama)
files.push(saveFile('administracao/acumulo-funcoes-admin-medico.svg', wrapSvg(`
  <rect width="1280" height="720" fill="#f8fafc"/>
  <rect x="24" y="20" width="1232" height="680" rx="18" fill="#ffffff" stroke="#e2e8f0" filter="url(#cardShadow)"/>
  ${brandLockup(56, 46, { size: 32 })}
  <text x="200" y="69" class="t" font-size="12" font-weight="600" fill="#64748b">· Acúmulo de múltiplas funções e sigilo clínico</text>
  <line x1="56" y1="94" x2="1224" y2="94" stroke="#e2e8f0"/>
  <text x="56" y="132" class="t" font-size="22" font-weight="800" fill="#0f172a">Um mesmo usuário pode acumular funções na clínica</text>
  <text x="56" y="156" class="t" font-size="12.5" fill="#475569">Exemplo: Dra. Mariana Oliveira acumula Administrador da Clínica + Médica (união aditiva de permissões).</text>
  <!-- Left Role A -->
  <rect x="56" y="196" width="330" height="270" rx="14" fill="#f0f9ff" stroke="#bae6fd"/>
  <text x="82" y="232" class="t" font-size="11" font-weight="700" fill="#0369a1">FUNÇÃO 1</text>
  <text x="82" y="260" class="t" font-size="18" font-weight="800" fill="#0f172a">Administrador</text>
  <line x1="82" y1="278" x2="360" y2="278" stroke="#bae6fd"/>
  <text x="82" y="308" class="t" font-size="12" fill="#0f172a">✓ Clínica &amp; Filiais</text>
  <text x="82" y="334" class="t" font-size="12" fill="#0f172a">✓ Equipe &amp; Permissões</text>
  <text x="82" y="360" class="t" font-size="12" fill="#0f172a">✓ Financeiro e Site Institucional</text>
  <text x="82" y="394" class="t" font-size="11.5" font-weight="700" fill="#9f1239">✗ Prontuário NÃO liberado</text>
  <text x="82" y="414" class="t" font-size="11" fill="#9f1239">automaticamente sem papel clínico</text>
  <!-- Plus sign -->
  <circle cx="430" cy="331" r="24" fill="#0f172a"/>
  <text x="430" y="339" text-anchor="middle" class="t" font-size="24" font-weight="800" fill="#ffffff">+</text>
  <!-- Middle Role B -->
  <rect x="474" y="196" width="330" height="270" rx="14" fill="#ecfdf5" stroke="#86efac"/>
  <text x="500" y="232" class="t" font-size="11" font-weight="700" fill="#047857">FUNÇÃO 2</text>
  <text x="500" y="260" class="t" font-size="18" font-weight="800" fill="#065f46">Médica</text>
  <line x1="500" y1="278" x2="778" y2="278" stroke="#86efac"/>
  <text x="500" y="308" class="t" font-size="12" fill="#065f46">✓ Agenda de Consultas</text>
  <text x="500" y="334" class="t" font-size="12" fill="#065f46">✓ Gestão de Pacientes</text>
  <text x="500" y="360" class="t" font-size="12" font-weight="700" fill="#065f46">✓ Prontuário Eletrônico (PEP)</text>
  <text x="500" y="386" class="t" font-size="12" fill="#065f46">✓ Anamnese, Evolução e Exames</text>
  <!-- Equals arrow -->
  <line x1="804" y1="331" x2="862" y2="331" stroke="#0369a1" stroke-width="3" marker-end="url(#arrowSky)"/>
  <!-- Result -->
  <rect x="870" y="196" width="354" height="270" rx="14" fill="#0f172a"/>
  <text x="896" y="232" class="t" font-size="11" font-weight="700" fill="#7dd3fc">PERFIL EFETIVO</text>
  <text x="896" y="260" class="t" font-size="17" font-weight="800" fill="#ffffff">Admin + Médica</text>
  <line x1="896" y1="278" x2="1198" y2="278" stroke="#334155"/>
  <text x="896" y="308" class="t" font-size="12" fill="#e2e8f0">✓ Gerencia toda a clínica</text>
  <text x="896" y="334" class="t" font-size="12" fill="#e2e8f0">✓ Edita as próprias permissões</text>
  <text x="896" y="360" class="t" font-size="12" fill="#7dd3fc">✓ Atende pacientes e acessa PEP</text>
  <text x="896" y="394" class="t" font-size="11.5" font-weight="700" fill="#86efac">✓ Auditoria preservada</text>
  <text x="896" y="416" class="t" font-size="11" fill="#94a3b8">Sem compartilhar contas ou senhas</text>
  <!-- Guardrails bar -->
  <rect x="56" y="502" width="1168" height="142" rx="14" fill="#f8fafc" stroke="#cbd5e1"/>
  <text x="84" y="536" class="t" font-size="13.5" font-weight="800" fill="#0f172a">Travas de segurança mantidas mesmo no autogerenciamento</text>
  <g transform="translate(84, 558)">
    ${[
      'Bloqueia elevação para Super Admin da plataforma.',
      'Mantém isolamento estrito entre clínicas (multi-tenant).',
      'Impede remover o último administrador ativo da organização.',
    ].map((msg, i) => `
      <rect x="${i * 376}" y="0" width="356" height="62" rx="10" fill="#ffffff" stroke="#e2e8f0"/>
      <text x="${i * 376 + 18}" y="36" class="t" font-size="11.5" font-weight="600" fill="#334155">✓ ${msg}</text>
    `).join('')}
  </g>
`, { title: 'Diagrama de acúmulo de funções Administrador e Médico no NexClin' })));

// 21. Diagnóstico: sem horários ou profissional oculto (Diagrama)
files.push(saveFile('solucoes-problemas/diagnostico-agenda-sem-horarios.svg', wrapSvg(`
  <rect width="1280" height="720" fill="#f8fafc"/>
  <rect x="24" y="20" width="1232" height="680" rx="18" fill="#ffffff" stroke="#e2e8f0" filter="url(#cardShadow)"/>
  ${brandLockup(56, 46, { size: 32 })}
  <text x="200" y="69" class="t" font-size="12" font-weight="600" fill="#64748b">· Diagnóstico rápido da agenda</text>
  <line x1="56" y1="94" x2="1224" y2="94" stroke="#e2e8f0"/>
  <text x="56" y="132" class="t" font-size="22" font-weight="800" fill="#0f172a">Checklist: profissional ausente ou sem horários livres</text>
  <text x="56" y="156" class="t" font-size="12.5" fill="#475569">Verifique os 4 pontos na ordem abaixo antes de abrir chamado de suporte.</text>
  <g transform="translate(56, 198)">
    ${[
      ['1', 'Filial selecionada', 'Confira no topo se a unidade ativa corresponde à filial onde o profissional atende.', 'Topo da aplicação → Seletor de Filial', '#0369a1'],
      ['2', 'Status e vínculo', 'Confirme se o profissional está Ativo, vinculado à filial e habilitado no procedimento escolhido.', 'Equipe & Permissões + Procedimentos e Serviços', '#0369a1'],
      ['3', 'Expediente aberto', 'Revise se o dia da semana pesquisado está marcado com turnos ativos e sem bloqueios totais.', 'Profissionais → Editar → Expediente semanal', '#0369a1'],
      ['4', 'Google Calendar', 'Se a clínica usa integração Google, valide se o OAuth está ativo e a subagenda sincronizada.', 'Clínica & Filiais → Integrações Avançadas', '#0f766e'],
    ].map(([n, ttl, desc, where, col], i) => {
      const y = i * 112;
      return `
        <rect x="0" y="${y}" width="1168" height="92" rx="14" fill="#f8fafc" stroke="#cbd5e1"/>
        <circle cx="48" cy="${y + 46}" r="22" fill="${col}"/>
        <text x="48" y="${y + 53}" text-anchor="middle" class="t" font-size="18" font-weight="800" fill="#ffffff">${n}</text>
        <text x="94" y="${y + 38}" class="t" font-size="15.5" font-weight="800" fill="#0f172a">${esc(ttl)}</text>
        <text x="94" y="${y + 62}" class="t" font-size="12.5" fill="#334155">${esc(desc)}</text>
        <rect x="816" y="${y + 28}" width="330" height="36" rx="8" fill="#ffffff" stroke="#bae6fd"/>
        <text x="981" y="${y + 50}" text-anchor="middle" class="t" font-size="11" font-weight="700" fill="${col}">${esc(where)}</text>
      `;
    }).join('')}
  </g>
`, { title: 'Checklist visual de diagnóstico para agenda sem horários e profissionais ausentes' })));

console.log(`Generated ${files.length} SVG illustrations in ${OUT_ROOT}`);
