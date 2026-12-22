import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  BUSINESS_TIMEZONE,
  comparePatientNamesPtBr,
  formatPatientNameUppercase,
  getDateYmdInTimezone,
  getTodayInBusinessTimezone,
  sortItemsByPatientName,
  sortPatientsAlphabetically,
} from '../src/services/patientFormatting.ts';
import { formatCallPanelPatientName } from '../src/services/attendanceQueueUtils.ts';
import {
  CLINIC_LOGO_DATA_URI,
  NEWTON_MUREB_LOGO_RECTANGULAR_URL,
  NEWTON_MUREB_LOGO_SQUARE_URL,
  NEWTON_MUREB_ORG_UUID,
  resolveClinicLogoAsset,
} from '../src/config/newtonMurebIdentity.ts';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('formatPatientNameUppercase formats accents and cedilla in pt-BR uppercase without mutating input', () => {
  const original = { id: 'p1', fullName: 'José Conceição de Ávila Júnior', socialName: 'Érica D’Ávila' };
  const snapshot = { ...original };

  assert.equal(formatPatientNameUppercase(original.fullName), 'JOSÉ CONCEIÇÃO DE ÁVILA JÚNIOR');
  assert.equal(formatPatientNameUppercase(original.socialName), 'ÉRICA D’ÁVILA');
  assert.equal(formatPatientNameUppercase('  maria joão  '), 'MARIA JOÃO');
  assert.equal(formatPatientNameUppercase(''), '');
  assert.equal(formatPatientNameUppercase(null), '');
  assert.equal(formatPatientNameUppercase(undefined), '');
  assert.deepEqual(original, snapshot);
});

test('formatCallPanelPatientName always outputs pt-BR uppercase across display modes', () => {
  assert.equal(formatCallPanelPatientName('João Pedro da Conceição', 'full'), 'JOÃO PEDRO DA CONCEIÇÃO');
  assert.equal(formatCallPanelPatientName('João Pedro da Conceição', 'first_last'), 'JOÃO CONCEIÇÃO');
  assert.equal(formatCallPanelPatientName('João Pedro da Conceição', 'initials'), 'JOÃO P. D. C.');
  assert.equal(formatCallPanelPatientName('   ', 'full'), 'PACIENTE');
});

test('sortPatientsAlphabetically and comparePatientNamesPtBr sort A–Z accurately in pt-BR', () => {
  const patients = [
    { id: '1', fullName: 'Zélia Martins' },
    { id: '2', fullName: 'carlos eduardo' },
    { id: '3', fullName: 'Álvaro Mendes' },
    { id: '4', fullName: 'Ana Paula' },
    { id: '5', fullName: 'Átila Costa' },
    { id: '6', fullName: 'Bruna Lima' },
    { id: '7', fullName: 'Érica Souza' },
    { id: '8', fullName: 'João Vitor' },
    { id: '9', fullName: 'José Antônio' },
  ];

  const asc = sortPatientsAlphabetically(patients, 'asc').map((p) => p.fullName);
  assert.deepEqual(asc, [
    'Álvaro Mendes',
    'Ana Paula',
    'Átila Costa',
    'Bruna Lima',
    'carlos eduardo',
    'Érica Souza',
    'João Vitor',
    'José Antônio',
    'Zélia Martins',
  ]);

  const desc = sortPatientsAlphabetically(patients, 'desc').map((p) => p.fullName);
  assert.equal(desc[0], 'Zélia Martins');
  assert.equal(desc[desc.length - 1], 'Álvaro Mendes');
  assert.ok(comparePatientNamesPtBr('Álvaro', 'Bruna') < 0);

  // Does not mutate original array or stored names
  assert.equal(patients[0].fullName, 'Zélia Martins');
  assert.equal(patients[1].fullName, 'carlos eduardo');

  const items = sortItemsByPatientName(
    [{ name: 'Pedro' }, { name: 'Ana' }],
    (x) => x.name
  );
  assert.deepEqual(items.map((i) => i.name), ['Ana', 'Pedro']);
});

test('Business timezone helpers handle UTC midnight boundary accurately in America/Sao_Paulo', () => {
  assert.equal(BUSINESS_TIMEZONE, 'America/Sao_Paulo');
  // 2026-12-21T01:30:00Z is 2026-12-20 22:30 in America/Sao_Paulo (UTC-3)
  assert.equal(getDateYmdInTimezone('2026-12-21T01:30:00Z'), '2026-12-20');
  assert.equal(getTodayInBusinessTimezone(new Date('2026-12-21T01:30:00Z')), '2026-12-20');
  // 2026-12-21T03:00:00Z is 2026-12-21 00:00 in America/Sao_Paulo (UTC-3)
  assert.equal(getDateYmdInTimezone('2026-12-21T03:00:00Z'), '2026-12-21');
  assert.equal(getTodayInBusinessTimezone(new Date('2026-12-21T03:00:00Z')), '2026-12-21');
  // Date-only strings stay untouched
  assert.equal(getDateYmdInTimezone('2026-12-21'), '2026-12-21');
});

test('Defaults in PatientsModule, clinicalCloudService, storage, and AppointmentsModule match requirements', () => {
  const patientsModule = readProjectFile('src/modules/patients/PatientsModule.tsx');
  assert.match(patientsModule, /useState<'recent' \| 'name_asc' \| 'name_desc'>\('name_asc'\)/);
  assert.match(patientsModule, /comparePatientNamesPtBr/);
  assert.match(patientsModule, /formatPatientNameUppercase/);

  const cloudService = readProjectFile('src/services/clinicalCloudService.ts');
  assert.match(cloudService, /\.order\('full_name',\s*\{\s*ascending:\s*true\s*\}\)/);
  assert.match(cloudService, /sortPatientsAlphabetically/);

  const storageService = readProjectFile('src/services/storage.ts');
  assert.match(storageService, /sortPatientsAlphabetically/);

  const appointmentsModule = readProjectFile('src/modules/appointments/AppointmentsModule.tsx');
  assert.match(appointmentsModule, /const todayYmd = getTodayInBusinessTimezone\(\)/);
  assert.match(appointmentsModule, /useState<ViewPeriodMode>\('day'\)/);
  assert.match(appointmentsModule, /getDateYmdInTimezone/);
  assert.match(appointmentsModule, /formatPatientNameUppercase/);
});

test('Printed documents CSS and modal prevent orphan signature pages while preserving ANVISA 2nd via page break', () => {
  const indexCss = readProjectFile('src/index.css');
  assert.match(indexCss, /@page\s*\{[^}]*size:\s*A4 portrait/s);
  assert.match(indexCss, /\.medsync-print-flow/);
  assert.match(indexCss, /\.medsync-signature-block/);

  const brandLogo = readProjectFile('src/components/ClinicBrandLogo.tsx');
  assert.match(brandLogo, /medsync-signature-block/);
  assert.match(brandLogo, /print:pt-3 print:mt-3/);
  assert.match(brandLogo, /shape="rectangular"/);

  const printModal = readProjectFile('src/components/medical-documents/DocumentPrintModal.tsx');
  assert.match(printModal, /medsync-print-flow/);
  assert.match(printModal, /formatPatientNameUppercase/);
  assert.equal((printModal.match(/print:break-before-page/g) || []).length, 1);
  assert.match(printModal, /print:break-before-page/);
});

test('Official rectangular and square logos are isolated strictly to Clínica Dr. Newton Mureb', () => {
  // Confirm official asset files exist in public/
  assert.ok(fs.existsSync(path.join(ROOT, 'public', NEWTON_MUREB_LOGO_RECTANGULAR_URL)));
  assert.ok(fs.existsSync(path.join(ROOT, 'public', NEWTON_MUREB_LOGO_SQUARE_URL)));

  const newtonOrg = { id: NEWTON_MUREB_ORG_UUID, slug: 'dr-newton-mureb', name: 'Clínica Dr. Newton Mureb' };
  const newtonClinicLegacySvg = {
    organizationId: NEWTON_MUREB_ORG_UUID,
    tradeName: 'NEWTON MUREB CLINICA MEDICA',
    legalName: 'NEWTON MUREB CLINICA MEDICA LTDA',
    logoUrl: CLINIC_LOGO_DATA_URI,
  };

  // Official logos resolve for Newton Mureb when using legacy SVG placeholder
  const newtonRect = resolveClinicLogoAsset(newtonClinicLegacySvg, newtonOrg, 'rectangular');
  assert.equal(newtonRect.url, NEWTON_MUREB_LOGO_RECTANGULAR_URL);
  assert.equal(newtonRect.format, 'rectangular');
  assert.equal(newtonRect.isOfficialNewtonMureb, true);

  const newtonSquare = resolveClinicLogoAsset(newtonClinicLegacySvg, newtonOrg, 'square');
  assert.equal(newtonSquare.url, NEWTON_MUREB_LOGO_SQUARE_URL);
  assert.equal(newtonSquare.format, 'square');
  assert.equal(newtonSquare.isOfficialNewtonMureb, true);

  // Explicit custom override on Newton Mureb takes priority
  const newtonCustom = resolveClinicLogoAsset(
    { ...newtonClinicLegacySvg, logoRectangularUrl: 'https://cdn.example.com/custom-rect.png' },
    newtonOrg,
    'rectangular'
  );
  assert.equal(newtonCustom.url, 'https://cdn.example.com/custom-rect.png');
  assert.equal(newtonCustom.isOfficialNewtonMureb, false);

  // Other clinic with NO logo MUST return empty string (zero Newton leakage)
  const otherOrg = { id: 'org_other_999', slug: 'clinica-exemplo', name: 'Clínica Exemplo' };
  const otherClinic = {
    organizationId: 'org_other_999',
    tradeName: 'Clínica Exemplo',
    legalName: 'Clínica Exemplo LTDA',
  };
  assert.equal(resolveClinicLogoAsset(otherClinic, otherOrg, 'rectangular').url, '');
  assert.equal(resolveClinicLogoAsset(otherClinic, otherOrg, 'square').url, '');
  assert.equal(resolveClinicLogoAsset(otherClinic, otherOrg, 'rectangular').isOfficialNewtonMureb, false);

  // Other clinic with its own format-specific logos gets its own assets
  const otherWithLogos = {
    ...otherClinic,
    logoRectangularUrl: 'https://cdn.clinicaexemplo.com.br/rect.png',
    logoSquareUrl: 'https://cdn.clinicaexemplo.com.br/square.png',
  };
  assert.equal(
    resolveClinicLogoAsset(otherWithLogos, otherOrg, 'rectangular').url,
    'https://cdn.clinicaexemplo.com.br/rect.png'
  );
  assert.equal(
    resolveClinicLogoAsset(otherWithLogos, otherOrg, 'square').url,
    'https://cdn.clinicaexemplo.com.br/square.png'
  );

  // Check Sidebar, Navbar, and Types expose the new logo architecture
  assert.match(readProjectFile('src/types/index.ts'), /logoRectangularUrl\?:\s*string;/);
  assert.match(readProjectFile('src/types/index.ts'), /logoSquareUrl\?:\s*string;/);
  assert.match(readProjectFile('src/components/Sidebar.tsx'), /shape=\{compact \? 'square' : 'rectangular'\}/);
  assert.match(readProjectFile('src/components/Navbar.tsx'), /shape="square"/);
});

test('SQL audit/deletion script is safe, targets America/Sao_Paulo cutoff, and keeps DELETE commented', () => {
  const sqlPath = 'supabase/scripts/audit_and_delete_training_appointments_before_2026_12_21.sql';
  const sql = readProjectFile(sqlPath);

  assert.match(sql, /2026-12-21 00:00:00/);
  assert.match(sql, /America\/Sao_Paulo/);
  assert.match(sql, /public\.appointments/);
  assert.match(sql, /attendance_calls/);
  assert.match(sql, /attendance_call_events/);
  assert.match(sql, /google_event_id/);
  assert.match(sql, /ROLLBACK/);
  assert.match(sql, /ETAPA A/i);
  assert.match(sql, /ETAPA B/i);
  assert.match(sql, /ETAPA C/i);
  assert.match(sql, /ETAPA D/i);

  // Ensure there is NO uncommented DELETE statement anywhere in the SQL file
  const uncommentedLines = sql
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'));
  const blockStripped = uncommentedLines.join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(blockStripped, /\bDELETE\s+FROM\b/i);
});
