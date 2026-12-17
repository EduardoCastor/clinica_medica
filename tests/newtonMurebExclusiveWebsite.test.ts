import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  NewtonMurebPublicWebsite,
  NEWTON_MUREB_CRM_DISPLAY,
  NEWTON_MUREB_NAV_ITEMS,
  NEWTON_MUREB_REFERENCE_IMAGE,
  NEWTON_MUREB_THEME_TOKENS,
  NEWTON_MUREB_WHATSAPP_DISPLAY,
  NEWTON_MUREB_WHATSAPP_URL,
} from '../src/modules/website-builder/NewtonMurebPublicWebsite.tsx';
import {
  buildMurebWebsiteTemplate,
  buildStarterWebsiteTemplate,
  resolveExclusiveWebsiteVariant,
} from '../src/services/websiteTemplateService.ts';
import { CLINIC_OFFICIAL_DATA, NEWTON_MUREB_ORG_UUID } from '../src/config/newtonMurebIdentity.ts';
import type { Branch, Clinic, Organization, Professional, Service } from '../src/types';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

const INDEX_HTML = readProjectFile('index.html');
const INDEX_CSS = readProjectFile('src/index.css');
const WEBSITE_SRC = readProjectFile('src/modules/website-builder/NewtonMurebPublicWebsite.tsx');
const PREVIEW_SRC = readProjectFile('src/modules/website-builder/ClinicWebsitePreview.tsx');

const NEWTON_ORG: Organization = {
  id: NEWTON_MUREB_ORG_UUID,
  name: CLINIC_OFFICIAL_DATA.tradeName,
  slug: 'dr-newton-mureb',
  planId: 'plan_pro',
  status: 'active',
  trialEndsAt: '',
  subscriptionRenewsAt: '',
  createdAt: '2024-07-15T00:00:00Z',
};

const NEWTON_CLINIC: Clinic = {
  id: 'clinic_mureb_01',
  organizationId: NEWTON_MUREB_ORG_UUID,
  legalName: CLINIC_OFFICIAL_DATA.legalName,
  tradeName: CLINIC_OFFICIAL_DATA.tradeName,
  documentNumber: CLINIC_OFFICIAL_DATA.cnpj,
  email: CLINIC_OFFICIAL_DATA.email,
  phone: CLINIC_OFFICIAL_DATA.phone,
  whatsapp: CLINIC_OFFICIAL_DATA.whatsapp,
  logoUrl: '',
  primaryColor: '#081B33',
  institutionalBio: CLINIC_OFFICIAL_DATA.bio,
  createdAt: '2024-07-15T00:00:00Z',
};

const NEWTON_BRANCHES: Branch[] = [
  {
    id: 'branch_cf_centro',
    organizationId: NEWTON_MUREB_ORG_UUID,
    clinicId: NEWTON_CLINIC.id,
    name: 'Unidade Matriz Cabo Frio (Centro)',
    code: 'CF-01',
    isHeadquarters: true,
    documentNumber: CLINIC_OFFICIAL_DATA.cnpj,
    phone: CLINIC_OFFICIAL_DATA.phone,
    whatsapp: CLINIC_OFFICIAL_DATA.whatsapp,
    email: CLINIC_OFFICIAL_DATA.email,
    postalCode: CLINIC_OFFICIAL_DATA.cep,
    street: CLINIC_OFFICIAL_DATA.street,
    number: CLINIC_OFFICIAL_DATA.number,
    complement: CLINIC_OFFICIAL_DATA.complement,
    neighborhood: CLINIC_OFFICIAL_DATA.neighborhood,
    city: CLINIC_OFFICIAL_DATA.city,
    state: CLINIC_OFFICIAL_DATA.state,
    openingHours: { weekday: '08:00 - 19:00', saturday: '08:00 - 13:00' },
    patientSharingMode: 'model_b',
    isActive: true,
  },
];

const NEWTON_PROFS: Professional[] = [
  {
    id: 'prof_newton_mureb',
    organizationId: NEWTON_MUREB_ORG_UUID,
    fullName: 'Dr. Newton Mureb',
    councilNumber: 'CRM/RJ 52-444985',
    specialtyId: 'spec_endocrino',
    specialtyName: CLINIC_OFFICIAL_DATA.specialty,
    branchIds: ['branch_cf_centro'],
    phone: CLINIC_OFFICIAL_DATA.phone,
    email: CLINIC_OFFICIAL_DATA.email,
    bio: CLINIC_OFFICIAL_DATA.bio,
    color: '#081B33',
    isActive: true,
  },
];

const NEWTON_SERVICES: Service[] = [
  {
    id: 'srv_consulta_integrativa',
    organizationId: NEWTON_MUREB_ORG_UUID,
    name: 'Consulta Médica Ortomolecular & Integrativa',
    durationMinutes: 60,
    price: 650,
    description: 'Avaliação metabólica integral e plano terapêutico individualizado.',
    isActive: true,
  },
  {
    id: 'srv_bioimpedancia',
    organizationId: NEWTON_MUREB_ORG_UUID,
    name: 'Exame de Bioimpedância Tetrapolar',
    durationMinutes: 25,
    price: 180,
    description: 'Análise segmentada de massa magra, gordura visceral e hidratação celular.',
    isActive: true,
  },
];

function renderNewtonWebsite(overrides?: {
  services?: Service[];
  authorizedTestimonials?: Array<{
    id: string;
    authorName: string;
    context?: string;
    quote: string;
    dateLabel?: string;
  }>;
}) {
  const effectiveTemplate = buildMurebWebsiteTemplate(NEWTON_CLINIC, NEWTON_ORG);
  return renderToStaticMarkup(
    React.createElement(NewtonMurebPublicWebsite, {
      organization: NEWTON_ORG,
      clinic: NEWTON_CLINIC,
      branches: NEWTON_BRANCHES,
      professionals: NEWTON_PROFS,
      services: overrides?.services ?? NEWTON_SERVICES,
      effectiveTemplate,
      onlineBookingEnabled: true,
      onOpenBookingPortal: () => {},
      authorizedTestimonials: overrides?.authorizedTestimonials ?? [],
    })
  );
}

test('Teste A: Fidelidade visual fiel à identidade oficial (cores, tipografia serifada, fotografia original e textos exatos)', () => {
  assert.equal(NEWTON_MUREB_THEME_TOKENS.navyDeep, '#061326');
  assert.equal(NEWTON_MUREB_THEME_TOKENS.navyPrimary, '#081B33');
  assert.equal(NEWTON_MUREB_THEME_TOKENS.goldMid, '#E2B94D');
  assert.equal(NEWTON_MUREB_THEME_TOKENS.goldLight, '#F4D57B');
  assert.match(NEWTON_MUREB_THEME_TOKENS.serifFont, /Cormorant Garamond/);

  // Fonte Cormorant Garamond carregada com itálico no index.html sem alterar CSS global do SaaS
  assert.match(INDEX_HTML, /Cormorant\+Garamond:ital,wght@0,500;0,600;0,700;.*1,600;1,700/);

  // Imagem oficial da referência existe no diretório público e é usada intacta no site
  const refAssetPath = path.join(ROOT, 'public', NEWTON_MUREB_REFERENCE_IMAGE.replace(/^\//, ''));
  assert.equal(fs.existsSync(refAssetPath), true, 'Asset oficial da referência deve existir em public/assets/aistudio');

  const html = renderNewtonWebsite();
  assert.ok(html.includes(NEWTON_MUREB_REFERENCE_IMAGE));
  assert.ok(html.includes('Dr. Newton Mureb'));
  assert.ok(html.includes(NEWTON_MUREB_CRM_DISPLAY));
  assert.ok(html.includes('Ortomolecular,'));
  assert.ok(html.includes('Medicina Integrativa e'));
  assert.ok(html.includes('Longevidade de Vida'));
  assert.ok(html.includes('Avaliação metabólica integral,'));
  assert.ok(html.includes('tratamentos individualizados e'));
  assert.ok(html.includes('acompanhamento contínuo.'));

  // 3 destaques da faixa inferior exatos da arte de referência
  assert.ok(html.includes('Avaliação metabólica'));
  assert.ok(html.includes('integral criteriosa'));
  assert.ok(html.includes('Exames trimestrais'));
  assert.ok(html.includes('de acompanhamento'));
  assert.ok(html.includes('Consultas semanais'));
  assert.ok(html.includes('quando necessário'));
});

test('Teste B: Presença exata dos 7 itens de navegação e âncoras de rolagem para todas as seções', () => {
  assert.deepEqual(
    NEWTON_MUREB_NAV_ITEMS.map((i) => ({ id: i.id, label: i.label })),
    [
      { id: 'inicio', label: 'Início' },
      { id: 'sobre-nos', label: 'Sobre Nós' },
      { id: 'tratamentos', label: 'Tratamentos' },
      { id: 'protocolos', label: 'Protocolos' },
      { id: 'bioimpedancia', label: 'Bioimpedância' },
      { id: 'depoimentos', label: 'Depoimentos' },
      { id: 'contato', label: 'Contato' },
    ]
  );

  const html = renderNewtonWebsite();
  for (const item of NEWTON_MUREB_NAV_ITEMS) {
    assert.ok(html.includes(`href="#${item.id}"`), `Link de navegação #${item.id} deve existir`);
    assert.ok(html.includes(`id="${item.id}"`), `Seção com id="${item.id}" deve existir para rolagem suave`);
    assert.ok(html.includes(item.label), `Rótulo "${item.label}" deve ser renderizado`);
  }

  assert.match(WEBSITE_SRC, /scrollIntoView\(\{\s*behavior:\s*['"]smooth['"]/);
  assert.match(WEBSITE_SRC, /IntersectionObserver/);
});

test('Teste C: Botão "Agende sua Consulta" integrado ao fluxo de agendamento NexClin (PatientPortal) no contexto da clínica', () => {
  const html = renderNewtonWebsite();
  assert.ok(html.includes('Agende sua Consulta'));

  // No preview exclusivo da clínica, onOpenBookingPortal aponta para handleOpenBookingPortal -> PatientPortal
  assert.match(PREVIEW_SRC, /exclusiveVariant\s*===\s*'newton_mureb'/);
  assert.match(PREVIEW_SRC, /<NewtonMurebPublicWebsite[\s\S]*onOpenBookingPortal=\{handleOpenBookingPortal\}/);
  assert.match(PREVIEW_SRC, /isPatientPortalOpen[\s\S]*<PatientPortal\s*\/>/);
});

test('Teste D: Link funcional de WhatsApp (22) 99908-9122 e endereço wa.me oficial', () => {
  const html = renderNewtonWebsite();
  assert.ok(html.includes(NEWTON_MUREB_WHATSAPP_DISPLAY));
  assert.ok(html.includes(`href="${NEWTON_MUREB_WHATSAPP_URL}"`));
  assert.ok(html.includes('rel="noopener noreferrer"'));
});

test('Teste E: Estrutura responsiva desktop + mobile/tablet preservando enquadramento e menu responsivo', () => {
  const html = renderNewtonWebsite();
  // Frame Desktop 1600/615 preservando a fotografia original sem distorção
  assert.ok(html.includes('lg:aspect-[1600/615]'));
  // Frame dedicado Mobile/Tablet preservando rosto e logotipo da parede sem cortes
  assert.ok(html.includes('lg:hidden'));
  assert.ok(html.includes('aspect-[912/621]'));
  // Botão hamburger mobile acessível
  assert.ok(html.includes('aria-label="Abrir menu"'));
});

test('Teste F: Isolamento multi-tenant rigoroso — personalização exclusiva jamais vaza para outras clínicas', () => {
  const otherOrg: Organization = {
    id: 'b0000000-0000-0000-0000-000000000099',
    name: 'Clínica Vida Plena',
    slug: 'clinica-vida-plena',
    planId: 'plan_pro',
    status: 'active',
    trialEndsAt: '',
    subscriptionRenewsAt: '',
    createdAt: '2025-01-10T00:00:00Z',
  };
  const otherClinic: Clinic = {
    id: 'clinic_vida_99',
    organizationId: otherOrg.id,
    legalName: 'CLINICA VIDA PLENA LTDA',
    tradeName: 'Clínica Vida Plena',
    documentNumber: '12.345.678/0001-99',
    email: 'contato@clinicavidaplena.com.br',
    phone: '(11) 3333-4444',
    whatsapp: '(11) 99999-0000',
    primaryColor: '#0284c7',
    institutionalBio: 'Atendimento médico multidisciplinar em São Paulo.',
    createdAt: '2025-01-10T00:00:00Z',
  };

  // Contexto oficial Dr. Newton Mureb (produção e preview interno no app.nexclin.com.br)
  assert.equal(
    resolveExclusiveWebsiteVariant({
      organization: NEWTON_ORG,
      clinic: NEWTON_CLINIC,
      hostname: 'www.drnewtonmureb.com.br',
    }),
    'newton_mureb'
  );
  assert.equal(
    resolveExclusiveWebsiteVariant({
      organization: NEWTON_ORG,
      clinic: NEWTON_CLINIC,
      hostname: 'dr-newton-mureb.nexclin.com.br',
    }),
    'newton_mureb'
  );
  assert.equal(
    resolveExclusiveWebsiteVariant({
      organization: NEWTON_ORG,
      clinic: NEWTON_CLINIC,
      hostname: 'app.nexclin.com.br',
    }),
    'newton_mureb'
  );

  // Outra clínica NUNCA recebe a variante exclusiva mesmo se hostname estiver vazio ou em preview interno
  assert.equal(
    resolveExclusiveWebsiteVariant({
      organization: otherOrg,
      clinic: otherClinic,
      hostname: 'app.nexclin.com.br',
    }),
    'standard'
  );
  assert.equal(
    resolveExclusiveWebsiteVariant({
      organization: otherOrg,
      clinic: otherClinic,
      hostname: 'clinica-vida-plena.nexclin.com.br',
    }),
    'standard'
  );
  assert.equal(
    resolveExclusiveWebsiteVariant({
      organization: otherOrg,
      clinic: otherClinic,
      hostname: 'www.clinicavidaplena.com.br',
    }),
    'standard'
  );

  // Mesmo se cache local estiver contaminado com dados do Newton, domínio público de outra clínica força 'standard'
  assert.equal(
    resolveExclusiveWebsiteVariant({
      organization: NEWTON_ORG,
      clinic: NEWTON_CLINIC,
      hostname: 'outra-clinica.nexclin.com.br',
    }),
    'standard'
  );
  assert.equal(
    resolveExclusiveWebsiteVariant({
      organization: NEWTON_ORG,
      clinic: NEWTON_CLINIC,
      hostname: 'www.clinicavidaplena.com.br',
    }),
    'standard'
  );

  // Template starter de outra clínica mantém padrão NexClin multi-tenant neutro
  const otherStarter = buildStarterWebsiteTemplate(otherClinic, otherOrg);
  assert.equal(otherStarter.theme.paletteName, 'azul-clinico');
  assert.equal(otherStarter.theme.fontPairing, 'clinical-sans');
  assert.equal(otherStarter.seo.canonicalDomain, 'clinica-vida-plena.nexclin.com.br');
});

test('Teste G: Proteção contra dados fictícios (depoimentos, tratamentos reais e CSS global intacto)', () => {
  // Sem depoimentos autorizados, exibe aviso ético CFM/LGPD e NÃO fabrica depoimentos falsos
  const htmlWithoutTestimonials = renderNewtonWebsite({ authorizedTestimonials: [] });
  assert.ok(htmlWithoutTestimonials.includes('Nenhum depoimento autorizado foi publicado até o momento.'));
  assert.ok(htmlWithoutTestimonials.includes('Conselho Federal de Medicina (CFM)'));

  // Com depoimento explicitamente autorizado, exibe o relato real
  const htmlWithAuthorized = renderNewtonWebsite({
    authorizedTestimonials: [
      {
        id: 'dep_real_1',
        authorName: 'Paciente M. S.',
        context: 'Cabo Frio - RJ',
        quote: 'Atendimento atencioso e acompanhamento contínuo excelente.',
      },
    ],
  });
  assert.ok(htmlWithAuthorized.includes('Paciente M. S.'));
  assert.ok(htmlWithAuthorized.includes('Atendimento atencioso e acompanhamento contínuo excelente.'));

  // Serviços reais cadastrados aparecem em #tratamentos e #bioimpedancia
  assert.ok(htmlWithoutTestimonials.includes('Consulta Médica Ortomolecular &amp; Integrativa'));
  assert.ok(htmlWithoutTestimonials.includes('Exame de Bioimpedância Tetrapolar'));

  // CSS global do NexClin não foi contaminado com cores ou fontes do site exclusivo
  assert.doesNotMatch(INDEX_CSS, /#061326|Cormorant Garamond|#E2B94D/);
});
