import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  PatientSearchOption,
  buildPatientSubtitle,
  dedupePatientOptions,
  filterPatientSearchOptions,
  formatPatientOptionPrimaryLabel,
  normalizePatientSearchText,
  normalizeSearchDigits,
  sanitizePostgrestSearchTerm,
} from '../src/services/patientSearch.ts';

const ROOT = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

const CLINIC_A = 'org-clinica-alpha';
const CLINIC_B = 'org-clinica-beta';

const SAMPLE_PATIENTS: PatientSearchOption[] = [
  {
    id: 'pat-1',
    fullName: 'Maria Oliveira',
    documentCpf: '111.222.333-44',
    phone: '(11) 98888-1111',
    whatsapp: '(11) 98888-1111',
    isActive: true,
    organizationId: CLINIC_A,
  },
  {
    id: 'pat-2',
    fullName: 'Maria Clara Santos',
    documentCpf: '222.333.444-55',
    phone: '(11) 97777-2222',
    isActive: true,
    organizationId: CLINIC_A,
  },
  {
    id: 'pat-3',
    fullName: 'Ana Maria Costa',
    documentCpf: '333.444.555-66',
    phone: '(21) 96666-3333',
    isActive: true,
    organizationId: CLINIC_A,
  },
  {
    id: 'pat-4',
    fullName: 'João José da Conceição',
    socialName: 'Jota Conceição',
    documentCpf: '444.555.666-77',
    phone: '(11) 95555-4444',
    isActive: true,
    organizationId: CLINIC_A,
  },
  {
    id: 'pat-5',
    fullName: 'Lúcia Gonçalves de Araújo',
    documentCpf: '555.666.777-88',
    phone: '(11) 94444-5555',
    isActive: true,
    organizationId: CLINIC_A,
  },
  // Homônimo legítimo com ID e CPF distintos (NÃO deve ser deduplicado por nome!)
  {
    id: 'pat-6',
    fullName: 'Maria Oliveira',
    documentCpf: '666.777.888-99',
    phone: '(11) 93333-6666',
    isActive: true,
    organizationId: CLINIC_A,
  },
  // Duplicata acidental com mesmo ID (DEVE ser deduplicada)
  {
    id: 'pat-1',
    fullName: 'Maria Oliveira',
    documentCpf: '111.222.333-44',
    phone: '(11) 98888-1111',
    isActive: true,
    organizationId: CLINIC_A,
  },
  // Paciente inativo preservado para edição histórica
  {
    id: 'pat-inativo',
    fullName: 'Carlos Eduardo Inativo',
    documentCpf: '777.888.999-00',
    phone: '(11) 92222-7777',
    isActive: false,
    organizationId: CLINIC_A,
    displayLabel: 'CARLOS EDUARDO INATIVO (INATIVO — histórico preservado)',
    disabled: true,
  },
  // Paciente de outra clínica (NUNCA deve vazar quando organizationId === CLINIC_A)
  {
    id: 'pat-outra-clinica',
    fullName: 'Maria Secreta Outra Clínica',
    documentCpf: '999.888.777-66',
    phone: '(31) 91111-9999',
    isActive: true,
    organizationId: CLINIC_B,
  },
];

test('normalizePatientSearchText ignora acentos, maiúsculas e espaços extras', () => {
  assert.equal(normalizePatientSearchText('  João   José da CONCEIÇÃO '), 'joao jose da conceicao');
  assert.equal(normalizePatientSearchText('Lúcia Gonçalves de Araújo'), 'lucia goncalves de araujo');
  assert.equal(normalizePatientSearchText(null), '');
  assert.equal(normalizeSearchDigits('123.456.789-00'), '12345678900');
});

test('Pesquisa por parte do nome ("maria") encontra início e trechos, sem vazar outra clínica', () => {
  const res = filterPatientSearchOptions(SAMPLE_PATIENTS, 'maria', { organizationId: CLINIC_A });
  const ids = res.items.map((p) => p.id);

  assert.equal(res.totalMatches, 4);
  assert.ok(ids.includes('pat-1')); // Maria Oliveira
  assert.ok(ids.includes('pat-6')); // Maria Oliveira (homônimo com ID distinto!)
  assert.ok(ids.includes('pat-2')); // Maria Clara Santos
  assert.ok(ids.includes('pat-3')); // Ana Maria Costa
  assert.ok(!ids.includes('pat-outra-clinica'), 'Não deve retornar paciente de outra clínica');

  // Nomes que começam com "maria" devem vir ranqueados antes de "Ana Maria Costa"
  assert.notEqual(res.items[res.items.length - 1].id, 'pat-1');
  assert.equal(res.items[res.items.length - 1].id, 'pat-3');
});

test('Pesquisa por nome completo, múltiplos tokens, case-insensitive e sem acentuação', () => {
  const exact = filterPatientSearchOptions(SAMPLE_PATIENTS, 'MARIA CLARA SANTOS', {
    organizationId: CLINIC_A,
  });
  assert.equal(exact.items.length, 1);
  assert.equal(exact.items[0].id, 'pat-2');

  const noAccent = filterPatientSearchOptions(SAMPLE_PATIENTS, 'joao jose conceicao', {
    organizationId: CLINIC_A,
  });
  assert.equal(noAccent.items.length, 1);
  assert.equal(noAccent.items[0].id, 'pat-4');

  const mixedCase = filterPatientSearchOptions(SAMPLE_PATIENTS, 'LuCiA gOnCaLvEs', {
    organizationId: CLINIC_A,
  });
  assert.equal(mixedCase.items.length, 1);
  assert.equal(mixedCase.items[0].id, 'pat-5');

  const bySocialName = filterPatientSearchOptions(SAMPLE_PATIENTS, 'jota', {
    organizationId: CLINIC_A,
  });
  assert.equal(bySocialName.items.length, 1);
  assert.equal(bySocialName.items[0].id, 'pat-4');

  const multiTokenOrderIndependent = filterPatientSearchOptions(SAMPLE_PATIENTS, 'costa ana', {
    organizationId: CLINIC_A,
  });
  assert.equal(multiTokenOrderIndependent.items.length, 1);
  assert.equal(multiTokenOrderIndependent.items[0].id, 'pat-3');
});

test('Deduplicação ocorre estritamente por ID (preservando homônimos distintos)', () => {
  const unique = dedupePatientOptions(SAMPLE_PATIENTS);
  const mariaOliv = unique.filter((p) => p.fullName === 'Maria Oliveira');
  assert.equal(mariaOliv.length, 2);
  assert.deepEqual(
    mariaOliv.map((p) => p.id).sort(),
    ['pat-1', 'pat-6']
  );
});

test('Pesquisa por CPF/telefone funciona com ou sem pontuação apenas com >= 3 dígitos', () => {
  // 2 dígitos não devem retornar falsos positivos
  const tooShort = filterPatientSearchOptions(SAMPLE_PATIENTS, '98', {
    organizationId: CLINIC_A,
  });
  assert.equal(tooShort.items.length, 0);

  const byCpfFormatted = filterPatientSearchOptions(SAMPLE_PATIENTS, '444.555', {
    organizationId: CLINIC_A,
  });
  assert.ok(byCpfFormatted.items.some((p) => p.id === 'pat-4'));

  const byCpfDigits = filterPatientSearchOptions(SAMPLE_PATIENTS, '555666777', {
    organizationId: CLINIC_A,
  });
  assert.equal(byCpfDigits.items.length, 1);
  assert.equal(byCpfDigits.items[0].id, 'pat-5');

  const byPhone = filterPatientSearchOptions(SAMPLE_PATIENTS, '966663333', {
    organizationId: CLINIC_A,
  });
  assert.equal(byPhone.items.length, 1);
  assert.equal(byPhone.items[0].id, 'pat-3');
});

test('Lista vazia, ausência de resultados e registro inativo preservado', () => {
  const emptyQuery = filterPatientSearchOptions(SAMPLE_PATIENTS, '', {
    organizationId: CLINIC_A,
  });
  assert.equal(emptyQuery.totalMatches, 7); // 8 da clínica Alpha menos 1 duplicata exata
  assert.ok(emptyQuery.items.some((p) => p.id === 'pat-inativo'));

  const none = filterPatientSearchOptions(SAMPLE_PATIENTS, 'Paciente Inexistente XYZ', {
    organizationId: CLINIC_A,
  });
  assert.equal(none.totalMatches, 0);
  assert.equal(none.items.length, 0);

  const inactive = emptyQuery.items.find((p) => p.id === 'pat-inativo')!;
  assert.match(formatPatientOptionPrimaryLabel(inactive), /INATIVO/);
  assert.equal(inactive.disabled, true);

  // Subtítulo ajuda a diferenciar homônimos por CPF e telefone
  const sub = buildPatientSubtitle(SAMPLE_PATIENTS[0], 'full');
  assert.equal(sub, 'CPF: 111.222.333-44 · (11) 98888-1111');
});

test('sanitizePostgrestSearchTerm bloqueia caracteres especiais de filtro remoto', () => {
  assert.equal(
    sanitizePostgrestSearchTerm('maria,id.neq.0),full_name.ilike.%'),
    'maria id.neq.0 full name.ilike.'
  );
  assert.equal(sanitizePostgrestSearchTerm('  José   Silva  '), 'José Silva');
});

test('Todos os 7 seletores de pacientes do NexClin utilizam PatientAutocomplete com isolamento por clínica', () => {
  const filesUsingAutocomplete = [
    'src/modules/appointments/AppointmentFormModal.tsx',
    'src/modules/appointments/WaitlistModal.tsx',
    'src/modules/medical-records/MedicalRecordsModule.tsx',
    'src/modules/communication/CommunicationModule.tsx',
    'src/modules/financial/FinancialTransactionModal.tsx',
    'src/modules/financial/BillClinicalOriginModal.tsx',
    'src/modules/financial/FinancialModule.tsx',
  ];

  for (const rel of filesUsingAutocomplete) {
    const content = read(rel);
    assert.match(content, /<PatientAutocomplete\b/, `Falta <PatientAutocomplete> em ${rel}`);
    assert.match(content, /organizationId=/, `Falta organizationId defensivo em ${rel}`);
  }

  // Garantir que filtros/valores opcionais e modo PEP preservem regras específicas
  assert.match(
    read('src/modules/medical-records/MedicalRecordsModule.tsx'),
    /preserveSelectionOnEmptyClear/
  );
  assert.match(
    read('src/modules/financial/FinancialTransactionModal.tsx'),
    /Sem vínculo \/ Avulso/
  );
  assert.match(read('src/modules/financial/FinancialModule.tsx'), /Todos os Pacientes/);
  assert.match(read('src/modules/financial/FinancialModule.tsx'), /clearValue="all"/);

  // Garantir que nenhum <select> residual de paciente ficou nestes arquivos
  const residualCheck = [
    'src/modules/appointments/AppointmentFormModal.tsx',
    'src/modules/appointments/WaitlistModal.tsx',
    'src/modules/medical-records/MedicalRecordsModule.tsx',
    'src/modules/communication/CommunicationModule.tsx',
    'src/modules/financial/FinancialTransactionModal.tsx',
    'src/modules/financial/BillClinicalOriginModal.tsx',
  ];
  for (const rel of residualCheck) {
    const content = read(rel);
    assert.doesNotMatch(
      content,
      /<select\b[\s\S]{0,200}value=\{(patientId|selectedPatientId|patientFilter)\}/,
      `<select> residual de paciente encontrado em ${rel}`
    );
  }
  assert.doesNotMatch(
    read('src/modules/financial/FinancialModule.tsx'),
    /<select\b[\s\S]{0,200}Filtrar por paciente/
  );

  // Garantir que PatientAutocomplete implementa navegação por teclado e portal anti-clipping
  const comp = read('src/components/PatientAutocomplete.tsx');
  assert.match(comp, /createPortal/);
  assert.match(comp, /ArrowDown/);
  assert.match(comp, /ArrowUp/);
  assert.match(comp, /'Enter'/);
  assert.match(comp, /'Escape'/);
  assert.match(comp, /role="combobox"/);
  assert.match(comp, /role="listbox"/);
  assert.match(comp, /REMOTE_DEBOUNCE_MS/);

  // Garantir que searchPatientsFromCloud exige organization_id e limita resultados
  const cloud = read('src/services/clinicalCloudService.ts');
  assert.match(cloud, /searchPatientsFromCloud:/);
  assert.match(cloud, /\.eq\('organization_id', organizationId\)/);
  assert.match(cloud, /sanitizePostgrestSearchTerm/);
});
