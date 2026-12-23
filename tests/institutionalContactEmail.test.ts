import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  validateInstitutionalContactPayload,
  type InstitutionalContactPayload,
} from '../src/services/contactEmailService.ts';

const ROOT = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

const LANDING_SRC = read('src/modules/landing/LandingPage.tsx');
const FORM_SRC = read('src/components/InstitutionalContactForm.tsx');
const SERVICE_SRC = read('src/services/contactEmailService.ts');
const EDGE_FN_SRC = read('supabase/functions/nexclin-contact-email/index.ts');
const CONFIG_TOML_SRC = read('supabase/config.toml');
const ENV_EXAMPLE_SRC = read('.env.example');
const NEWTON_WEBSITE_SRC = read('src/modules/website-builder/NewtonMurebPublicWebsite.tsx');

const baseValidPayload: InstitutionalContactPayload = {
  reason: 'demo',
  fullName: 'Maria Oliveira',
  clinicName: 'Clínica Vida Plena',
  email: 'maria@vidaplena.com.br',
  phone: '(22) 99908-9122',
  professionalsCount: '6 profissionais',
  cityState: 'Campos dos Goytacazes - RJ',
  message: 'Gostaria de conhecer a agenda multiprofissional.',
  consentAccepted: true,
  website: '',
};

test('Validação: rejeita formulário vazio e campos obrigatórios ausentes', () => {
  const res = validateInstitutionalContactPayload({
    reason: 'demo',
    fullName: '',
    clinicName: '',
    email: '',
    phone: '',
    consentAccepted: false,
  });
  assert.equal(res.valid, false);
  assert.ok(res.fieldErrors.fullName);
  assert.ok(res.fieldErrors.clinicName);
  assert.ok(res.fieldErrors.email);
  assert.ok(res.fieldErrors.phone);
  assert.ok(res.fieldErrors.consentAccepted);
});

test('Validação: rejeita e-mail inválido e consentimento desmarcado', () => {
  const badEmail = validateInstitutionalContactPayload({
    ...baseValidPayload,
    email: 'email-invalido',
  });
  assert.equal(badEmail.valid, false);
  assert.ok(badEmail.fieldErrors.email);

  const noConsent = validateInstitutionalContactPayload({
    ...baseValidPayload,
    consentAccepted: false,
  });
  assert.equal(noConsent.valid, false);
  assert.ok(noConsent.fieldErrors.consentAccepted);
});

test('Validação: aceita formatos variados de telefone brasileiro e modo suporte', () => {
  const phones = [
    '(11) 98765-4321',
    '11987654321',
    '+55 21 3333-4444',
    '22 99908 9122',
    '33334444',
  ];
  for (const phone of phones) {
    const res = validateInstitutionalContactPayload({
      ...baseValidPayload,
      phone,
      reason: 'support',
      professionalsCount: '',
      cityState: '',
      message: '',
    });
    assert.equal(res.valid, true, `Telefone deveria ser válido: ${phone}`);
  }
});

test('Landing institucional: zero mailto, exibe Fale com o suporte, usa modal e formulário interno', () => {
  assert.doesNotMatch(LANDING_SRC, /mailto:/i);
  assert.doesNotMatch(LANDING_SRC, /suporte@nexclin\.com\.br/i);
  assert.doesNotMatch(FORM_SRC, /mailto:/i);
  assert.doesNotMatch(SERVICE_SRC, /mailto:/i);

  assert.match(LANDING_SRC, /Fale com o suporte/);
  assert.match(LANDING_SRC, /Solicite uma demonstração do NexClin/);
  assert.match(
    LANDING_SRC,
    /Conheça como o NexClin pode ajudar sua clínica a organizar atendimentos, profissionais, pacientes e processos de gestão em uma plataforma integrada\./
  );
  assert.match(LANDING_SRC, /<InstitutionalContactForm/);
  assert.match(LANDING_SRC, /openContactModal\('demo'\)/);
  assert.match(LANDING_SRC, /openContactModal\('support'\)/);

  // Preservação do design aprovado e imagens
  assert.match(LANDING_SRC, /nexclin_doctor_consultation_1798034996415\.jpg/);
  assert.match(LANDING_SRC, /nexclin_multiprofessional_team_1798034996442\.jpg/);

  // Checkbox sem link inventado para Política de Privacidade
  assert.match(
    FORM_SRC,
    /Autorizo o NexClin a utilizar os dados informados para entrar em contato sobre minha solicitação, conforme a Política de Privacidade\./
  );
  assert.doesNotMatch(FORM_SRC, /<a\s[^>]*privacidade/i);

  // Site da clínica cliente permanece intacto
  assert.match(NEWTON_WEBSITE_SRC, /mailto:/);
});

test('Edge Function Resend: destinatário fixo, Reply-To, assuntos, honeypot, sanitização e fail-closed', () => {
  assert.match(EDGE_FN_SRC, /const DEFAULT_RECIPIENT = 'contato@nexclin\.com\.br'/);
  assert.match(EDGE_FN_SRC, /https:\/\/api\.resend\.com\/emails/);
  assert.match(EDGE_FN_SRC, /reply_to:\s*validation\.data\.email/);
  assert.match(EDGE_FN_SRC, /\[NexClin\] Nova solicitação de demonstração/);
  assert.match(EDGE_FN_SRC, /\[NexClin\] Solicitação de suporte/);
  assert.match(EDGE_FN_SRC, /escapeHtml/);
  assert.match(EDGE_FN_SRC, /stripHeaderControls/);
  assert.match(EDGE_FN_SRC, /isRateLimited/);
  assert.match(EDGE_FN_SRC, /body\.website/);
  assert.match(EDGE_FN_SRC, /RESEND_API_KEY/);
  assert.match(EDGE_FN_SRC, /CONTACT_EMAIL_FROM/);
  assert.match(EDGE_FN_SRC, /503/);
  assert.doesNotMatch(SERVICE_SRC, /RESEND_API_KEY/);
  assert.doesNotMatch(FORM_SRC, /RESEND_API_KEY/);

  assert.match(CONFIG_TOML_SRC, /\[functions\.nexclin-contact-email\]/);
  assert.match(ENV_EXAMPLE_SRC, /RESEND_API_KEY=/);
  assert.match(ENV_EXAMPLE_SRC, /CONTACT_EMAIL_FROM=/);
});
