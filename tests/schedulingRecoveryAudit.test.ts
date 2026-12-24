import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  getWeekdayForDateYmd,
  hasOverlappingAvailabilityRule,
} from '../src/services/servicesCloudService.ts';

const ROOT = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

const EDGE_FN_SRC = read('supabase/functions/google-calendar-sync/index.ts');
const MODAL_SRC = read('src/modules/appointments/AppointmentFormModal.tsx');
const MODULE_SRC = read('src/modules/appointments/AppointmentsModule.tsx');
const SERVICES_MODULE_SRC = read('src/modules/services/ServicesModule.tsx');
const TEAM_SRC = read('src/modules/clinic/TeamManagement.tsx');
const STORAGE_SRC = read('src/services/storage.ts');
const DIAG_SQL_SRC = read('supabase/sql/diagnostico_agendamentos_ihebxlhbrihgzrjvwdwb.sql');

test('getWeekdayForDateYmd calcula dia da semana independente do fuso local do navegador', () => {
  assert.equal(getWeekdayForDateYmd('2026-12-20'), 0); // Domingo
  assert.equal(getWeekdayForDateYmd('2026-12-21'), 1); // Segunda
  assert.equal(getWeekdayForDateYmd('2026-12-25'), 5); // Sexta
  assert.equal(getWeekdayForDateYmd('2026-12-26'), 6); // Sábado
  assert.equal(getWeekdayForDateYmd(''), -1);
});

test('hasOverlappingAvailabilityRule detecta sobreposição real e permite períodos adjacentes/distintos', () => {
  const existing = [
    { id: 'r1', dayOfWeek: 1, branchId: 'br-1', startTime: '08:00', endTime: '12:00', isActive: true },
  ];

  // Sobreposição parcial na mesma filial
  assert.equal(
    hasOverlappingAvailabilityRule(
      { dayOfWeek: 1, branchId: 'br-1', startTime: '11:30', endTime: '15:00', isActive: true },
      existing
    ),
    true
  );

  // Período adjacente (12:00-18:00) NÃO sobrepõe
  assert.equal(
    hasOverlappingAvailabilityRule(
      { dayOfWeek: 1, branchId: 'br-1', startTime: '12:00', endTime: '18:00', isActive: true },
      existing
    ),
    false
  );

  // Regra em filial diferente NÃO sobrepõe
  assert.equal(
    hasOverlappingAvailabilityRule(
      { dayOfWeek: 1, branchId: 'br-2', startTime: '09:00', endTime: '11:00', isActive: true },
      existing
    ),
    false
  );

  // Editar a própria regra NÃO acusa sobreposição consigo mesma
  assert.equal(
    hasOverlappingAvailabilityRule(
      { id: 'r1', dayOfWeek: 1, branchId: 'br-1', startTime: '08:00', endTime: '12:30', isActive: true },
      existing
    ),
    false
  );

  // Regra global (branchId null) sobrepõe qualquer filial no mesmo horário
  assert.equal(
    hasOverlappingAvailabilityRule(
      { dayOfWeek: 1, branchId: null, startTime: '10:00', endTime: '11:00', isActive: true },
      existing
    ),
    true
  );

  // Regra inativa NÃO gera conflito
  assert.equal(
    hasOverlappingAvailabilityRule(
      { dayOfWeek: 1, branchId: 'br-1', startTime: '08:00', endTime: '12:00', isActive: false },
      existing
    ),
    false
  );
});

test('Edge Function usa user_branch_access (fail-closed) e ignora reservas pending_reservation expiradas', () => {
  assert.doesNotMatch(EDGE_FN_SRC, /\.from\('user_branches'\)/);
  assert.match(EDGE_FN_SRC, /\.from\('user_branch_access'\)/);
  assert.match(EDGE_FN_SRC, /if \(branchErr\) return false;/);
  assert.match(EDGE_FN_SRC, /if \(!branchRows \|\| branchRows\.length === 0\) return false;/);
  assert.match(EDGE_FN_SRC, /pending_reservation/);
  assert.match(EDGE_FN_SRC, /reservationExpiresAt/);
});

test('AppointmentFormModal não pré-seleciona serviço, protege concorrência, prioriza Edge e exibe atalho', () => {
  assert.doesNotMatch(MODAL_SRC, /const initialSrv = activeServicesInit\[0\]/);
  assert.doesNotMatch(MODAL_SRC, /activeSrvs\.find\(\(s\) => s\.id === prevSrvId\) \|\| activeSrvs\[0\]/);
  assert.match(MODAL_SRC, /Todos os profissionais \/ Selecione o procedimento\.\.\./);
  assert.match(MODAL_SRC, /loadSlotsSeqRef/);
  assert.match(MODAL_SRC, /preferEdge:\s*true/);
  assert.match(MODAL_SRC, /GoogleCalendarService\.fetchStatus/);
  assert.match(MODAL_SRC, /onOpenScheduleSettings/);
  assert.match(MODAL_SRC, /Configurar expediente do profissional/);
});

test('AppointmentsModule, ServicesModule, TeamManagement e storage corrigem listagem e expediente', () => {
  assert.match(MODULE_SRC, /fetchActiveProfessionalsFromCloud/);
  assert.match(MODULE_SRC, /scheduleSettingsTarget/);

  assert.doesNotMatch(SERVICES_MODULE_SRC, /horário padrão livre das 08:00 às 18:00/i);
  assert.doesNotMatch(SERVICES_MODULE_SRC, /StorageService\.getProfessionals\(\)/);
  assert.match(SERVICES_MODULE_SRC, /StorageService\.getProfessionals\(organization\.id\)/);
  assert.match(SERVICES_MODULE_SRC, /fetchActiveProfessionalsFromCloud/);

  assert.match(TEAM_SRC, /ProfessionalScheduleEditor/);
  assert.match(TEAM_SRC, /profSchedulePeriods/);
  assert.match(TEAM_SRC, /hasOverlappingAvailabilityRule/);

  // storage.ts não força o primeiro serviço alfabético silenciosamente quando serviceId vem vazio
  assert.doesNotMatch(
    STORAGE_SRC,
    /\} else if \(!isUuid\(input\.existingAppointmentId\)\) \{\s*const \{ data: srvRow \} = await supabase\s*\.from\('services'\)/
  );
});

test('SQL diagnóstica é estritamente somente leitura e direcionada a ihebxlhbrihgzrjvwdwb', () => {
  assert.match(DIAG_SQL_SRC, /ihebxlhbrihgzrjvwdwb/);
  assert.doesNotMatch(DIAG_SQL_SRC, /^\s*(INSERT|UPDATE|DELETE|ALTER|DROP|TRUNCATE|CREATE)\b/im);
  assert.match(DIAG_SQL_SRC, /auto_select_professional/);
  assert.match(DIAG_SQL_SRC, /medsync_get_google_availability_context/);
  assert.match(DIAG_SQL_SRC, /user_branch_access/);
  assert.match(DIAG_SQL_SRC, /professional_availability_rules/);
});

test('Hotfix SQL evita erro "record v_service is not assigned yet" quando p_service_id é NULL', () => {
  const hotfixSql = read('supabase/migrations/20261224010000_fix_unassigned_v_service_record.sql');
  const mainMigSql = read(
    'supabase/migrations/20261224000000_auto_select_professional_and_double_validation.sql'
  );
  assert.doesNotMatch(hotfixSql, /v_service\s+RECORD/i);
  assert.match(hotfixSql, /v_service\s+public\.services%ROWTYPE/);
  assert.match(hotfixSql, /v_has_service\s+BOOLEAN\s*:=\s*false/);
  assert.match(hotfixSql, /v_has_org\s+BOOLEAN\s*:=\s*false/);
  const hotfixExecutableSql = hotfixSql.replace(/--.*$/gm, '');
  assert.doesNotMatch(hotfixExecutableSql, /\b(DROP\s+TABLE|TRUNCATE)\b/i);

  assert.doesNotMatch(mainMigSql, /v_service\s+RECORD/i);
  assert.match(mainMigSql, /v_service\s+public\.services%ROWTYPE/);
  assert.match(mainMigSql, /v_has_service\s+BOOLEAN\s*:=\s*false/);
});
