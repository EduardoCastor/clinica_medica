import type { Clinic, Organization } from '../types';

export const CLINIC_OFFICIAL_DATA = {
  legalName: 'NEWTON MUREB CLINICA MEDICA LTDA',
  tradeName: 'NEWTON MUREB CLINICA MEDICA',
  displayTitle: 'Dr. Newton Mureb',
  cnpj: '55.937.470/0001-78',
  openedAt: '15/07/2024',
  companySize: 'ME',
  mainCnae: '86.30-5-01 - Atividade médica ambulatorial com recursos para realização de procedimentos cirúrgicos',
  secondaryCnaes: '86.30-5-03 (Consultas) · 86.40-2-99 (Complementação diagnóstica e terapêutica) · 96.02-5-02 (Estética)',
  street: 'Av. Júlia Kubitschek',
  number: '16',
  complement: 'Sala 307 A - Edif. Premier Center',
  neighborhood: 'Centro',
  city: 'Cabo Frio',
  state: 'RJ',
  cep: '28.905-000',
  phone: '(22) 9908-9122',
  whatsapp: '(22) 99908-9122',
  email: 'roseneco1@gmail.com',
  physicianName: 'Dr. Newton Mureb',
  crm: 'CRM/RJ 52-444985',
  cremerjNumber: '444985',
  specialty: 'Clínica Médica, Endocrinologia e Metabologia',
  bio: 'Com mais de 40 anos de experiência médica, dediquei minha vida à busca incansável pela saúde, bem-estar e longevidade dos meus pacientes. Nossa missão é compreender, confortar e tratar não apenas sintomas, mas as causas subjacentes, com acompanhamento semanal individualizado e assessoria próxima.',
};

const LOGO_SVG_RAW = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 160" width="240" height="160">
  <defs>
    <linearGradient id="marbleBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1E2024"/>
      <stop offset="50%" stop-color="#2A2D32"/>
      <stop offset="100%" stop-color="#17191C"/>
    </linearGradient>
    <linearGradient id="goldLeaf" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#E5C158"/>
      <stop offset="50%" stop-color="#D4AF37"/>
      <stop offset="100%" stop-color="#A68224"/>
    </linearGradient>
  </defs>
  <rect width="240" height="160" rx="16" fill="url(#marbleBg)"/>
  <rect x="6" y="6" width="228" height="148" rx="12" fill="none" stroke="#D4AF37" stroke-opacity="0.35" stroke-width="1"/>
  <text x="106" y="88" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="64" font-weight="600" fill="url(#goldLeaf)" letter-spacing="-4">N</text>
  <text x="136" y="88" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="64" font-weight="600" fill="url(#goldLeaf)" letter-spacing="-4">M</text>
  <line x1="48" y1="104" x2="192" y2="104" stroke="url(#goldLeaf)" stroke-width="1.5" stroke-opacity="0.85"/>
  <text x="120" y="128" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="16" font-weight="500" fill="#E5C158" letter-spacing="1.2">Dr. Newton Mureb</text>
</svg>`;

export const CLINIC_LOGO_DATA_URI = `data:image/svg+xml;utf8,${encodeURIComponent(LOGO_SVG_RAW)}`;

export const NEWTON_MUREB_ORG_UUID = 'a0000000-0000-0000-0000-000000000001';

export function isNewtonMurebTenant(
  organization?: Partial<Pick<Organization, 'id' | 'slug' | 'name'>> | null,
  clinic?: Partial<Pick<Clinic, 'organizationId' | 'tradeName' | 'legalName'>> | null
): boolean {
  if (!organization && !clinic) return false;
  const orgId = organization?.id || clinic?.organizationId || '';
  const orgSlug = (organization?.slug || '').trim().toLowerCase();
  const orgName = (organization?.name || '').trim().toLowerCase();
  const trade = (clinic?.tradeName || '').trim().toLowerCase();
  const legal = (clinic?.legalName || '').trim().toLowerCase();

  return (
    orgId === 'org_mureb_01' ||
    orgId === NEWTON_MUREB_ORG_UUID ||
    orgSlug === 'dr-newton-mureb' ||
    orgName.includes('newton mureb') ||
    trade.includes('newton mureb') ||
    legal.includes('newton mureb')
  );
}
