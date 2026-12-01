import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Appointment, AttendanceCallRecord, Patient } from '../src/types';
import {
  buildEligibleWaitingQueue,
  resolvePhysicianPanelSnapshot,
} from '../src/services/attendanceQueueUtils';

function installMockStorage() {
  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    key: (idx: number) => Array.from(store.keys())[idx] ?? null,
    get length() {
      return store.size;
    },
  };

  (globalThis as Record<string, unknown>).window = {
    localStorage: mockLocalStorage,
    dispatchEvent: () => true,
  };
  (globalThis as Record<string, unknown>).localStorage = mockLocalStorage;
  (globalThis as Record<string, unknown>).CustomEvent = class MockCustomEvent {
    type: string;
    detail: unknown;
    constructor(type: string, init?: { detail?: unknown }) {
      this.type = type;
      this.detail = init?.detail;
    }
  };
  return store;
}

async function runTests() {
  const root = process.cwd();
  installMockStorage();

  // Import StorageService after mock window/localStorage are registered
  const { StorageService } = await import('../src/services/storage');

  // 1. Migration invariants (logical deactivation, zero physical delete, triggers, RPCs, audit history)
  {
    const migrationPath = path.join(
      root,
      'supabase/migrations/20261203000000_patient_inactivation_reactivation.sql'
    );
    assert.equal(fs.existsSync(migrationPath), true, 'Migration 20261203000000 must exist');
    const sql = fs.readFileSync(migrationPath, 'utf8');

    const requiredColumns = [
      'deactivated_at',
      'deactivated_by',
      'deactivated_by_name',
      'deactivation_reason',
      'reactivated_at',
      'reactivated_by',
      'reactivated_by_name',
    ];
    for (const col of requiredColumns) {
      assert.equal(sql.includes(col), true, `Migration must define column ${col}`);
    }

    assert.equal(
      sql.includes('REVOKE DELETE ON public.patients FROM anon, authenticated;'),
      true,
      'Physical DELETE on public.patients must be revoked for anon and authenticated'
    );
    assert.equal(
      sql.includes('CREATE TABLE IF NOT EXISTS public.patient_status_history') &&
        sql.includes('trg_patient_status_history_immutable'),
      true,
      'Immutable patient_status_history table and trigger must exist'
    );
    assert.equal(
      sql.includes('medsync_set_patient_active_status') &&
        sql.includes("medsync_has_menu_permission('patients', 'admin')") &&
        sql.includes("length(COALESCE(v_clean_reason, '')) < 5"),
      true,
      'medsync_set_patient_active_status RPC must check admin permission and min 5-char inactivation reason'
    );
    assert.equal(
      sql.includes('trg_patients_guard_status_transition') &&
        sql.includes('trg_appointments_require_active_patient') &&
        sql.includes('trg_waitlist_require_active_patient') &&
        sql.includes('trg_attendance_calls_require_active_patient') &&
        sql.includes('trg_medical_records_require_active_patient') &&
        sql.includes('trg_anamnesis_require_active_patient') &&
        sql.includes('trg_anthropometry_require_active_patient') &&
        sql.includes('trg_prescriptions_require_active_patient') &&
        sql.includes('trg_certificates_require_active_patient') &&
        sql.includes('trg_lab_orders_require_active_patient') &&
        sql.includes('trg_exam_results_require_active_patient') &&
        sql.includes('trg_medical_documents_require_active_patient') &&
        sql.includes('trg_financial_require_active_patient'),
      true,
      'All clinical, scheduling, call-panel and receivable write triggers must guard active patient state'
    );
    assert.equal(
      sql.includes('PATIENT_INACTIVE') &&
        sql.includes('medsync_public_book_appointment') &&
        sql.includes('medsync_call_panel_call_patient'),
      true,
      'Public online booking and call panel RPCs must reject inactive patients with PATIENT_INACTIVE'
    );
  }

  // 2. Runtime tests for StorageService logical filtering and non-reactivation
  {
    const orgId = '11111111-1111-4111-8111-111111111111';
    const branchId = '22222222-2222-4222-8222-222222222222';
    const activePatient: Patient = {
      id: '33333333-3333-4333-8333-333333333331',
      organizationId: orgId,
      originBranchId: branchId,
      fullName: 'Maria Ativa Teste',
      documentCpf: '111.222.333-44',
      phone: '(22) 99999-1111',
      whatsapp: '(22) 99999-1111',
      email: 'maria.teste@nexclin.com.br',
      birthDate: '1985-04-12',
      gender: 'Feminino',
      allergies: [],
      chronicDiseases: [],
      isActive: true,
      sharingMode: 'model_b_shared',
      lgpdConsent: true,
      createdAt: '2026-10-01T10:00:00.000Z',
    };
    const inactivePatient: Patient = {
      ...activePatient,
      id: '33333333-3333-4333-8333-333333333332',
      fullName: 'João Inativo Teste',
      documentCpf: '555.666.777-88',
      isActive: false,
      deactivatedAt: '2026-11-15T14:30:00.000Z',
      deactivatedByName: 'Admin Teste',
      deactivationReason: 'Solicitação de encerramento de cadastro pelo paciente.',
    };

    StorageService.savePatient(activePatient);
    StorageService.savePatient(inactivePatient);

    const defaultList = StorageService.getPatients(branchId);
    assert.equal(defaultList.some((p) => p.id === activePatient.id), true);
    assert.equal(
      defaultList.some((p) => p.id === inactivePatient.id),
      false,
      'getPatients() without includeInactive must hide inactive patients'
    );

    const allList = StorageService.getPatients(branchId, { includeInactive: true });
    assert.equal(allList.some((p) => p.id === activePatient.id), true);
    assert.equal(
      allList.some((p) => p.id === inactivePatient.id),
      true,
      'getPatients(branchId, { includeInactive: true }) must include inactive patients'
    );

    assert.equal(
      StorageService.findPatientByCpf('555.666.777-88'),
      undefined,
      'findPatientByCpf must not return inactive patients by default'
    );
    assert.equal(
      StorageService.findPatientByCpf('555.666.777-88', { includeInactive: true })?.id,
      inactivePatient.id,
      'findPatientByCpf with includeInactive must locate historical inactive patient'
    );

    const upsertRes = StorageService.upsertPatientByCpf({
      id: '33333333-3333-4333-8333-333333333399',
      organizationId: orgId,
      originBranchId: branchId,
      fullName: 'João Tentativa Sobrescrita',
      documentCpf: '555.666.777-88',
      birthDate: '1985-04-12',
      gender: 'Masculino',
      phone: '(22) 98888-0000',
      whatsapp: '(22) 98888-0000',
      email: 'joao.teste@nexclin.com.br',
      sharingMode: 'model_b_shared',
      isActive: true,
      createdAt: '2026-12-01T10:00:00.000Z',
    });
    assert.equal(
      upsertRes.isActive,
      false,
      'upsertPatientByCpf must NEVER silently reactivate an inactive patient'
    );
    assert.equal(
      upsertRes.fullName,
      'João Inativo Teste',
      'upsertPatientByCpf must preserve original inactive patient record intact'
    );

    const aptAttempt = await StorageService.createAppointmentInCloud({
      existingPatientId: inactivePatient.id,
      branchId,
      professionalId: '44444444-4444-4444-8444-444444444444',
      startTime: '2026-12-10T13:00:00.000Z',
      endTime: '2026-12-10T13:50:00.000Z',
      status: 'scheduled',
      appointmentType: 'presencial',
    });
    assert.equal(aptAttempt.success, false, 'createAppointmentInCloud must block inactive patients');
    assert.equal(
      /inativo/i.test(aptAttempt.message || ''),
      true,
      'Appointment failure message for inactive patient must clearly mention inactive status'
    );
  }

  // 3. Call Panel queue filtering excludes inactive patients while preserving completed history
  {
    const orgId = 'org-1';
    const branchId = 'branch-1';
    const profId = 'prof-1';
    const todayYmd = '2026-12-01';
    const activeApt: Appointment = {
      id: 'apt-active',
      organizationId: orgId,
      branchId,
      patientId: 'pat-active',
      patientName: 'Paciente Ativo',
      patientPhone: '22999990001',
      professionalId: profId,
      professionalName: 'Dr. Teste',
      startTime: `${todayYmd}T12:00:00-03:00`,
      endTime: `${todayYmd}T12:30:00-03:00`,
      status: 'waiting_room',
      appointmentType: 'presencial',
      createdAt: `${todayYmd}T08:00:00-03:00`,
    };
    const inactiveApt: Appointment = {
      ...activeApt,
      id: 'apt-inactive',
      patientId: 'pat-inactive',
      patientName: 'Paciente Inativo',
    };
    const completedHistoricalCall: AttendanceCallRecord = {
      id: 'call-hist',
      organizationId: orgId,
      branchId,
      appointmentId: 'apt-old-inactive',
      patientId: 'pat-inactive',
      patientName: 'Paciente Inativo',
      professionalId: profId,
      professionalName: 'Dr. Teste',
      roomId: 'room-1',
      roomName: 'Consultório 01',
      procedureName: 'Consulta Médica',
      attendanceDate: todayYmd,
      status: 'concluido',
      callCount: 1,
      autoStartDelaySeconds: 120,
      endedAt: `${todayYmd}T10:30:00-03:00`,
      createdAt: `${todayYmd}T09:50:00-03:00`,
    };

    const inactiveIds = new Set(['pat-inactive']);
    const queue = buildEligibleWaitingQueue([activeApt, inactiveApt], [completedHistoricalCall], {
      organizationId: orgId,
      branchId,
      professionalId: profId,
      targetDateYmd: todayYmd,
      inactivePatientIds: inactiveIds,
    });
    assert.deepEqual(
      queue.map((a) => a.id),
      ['apt-active'],
      'Waiting queue must exclude inactive patients'
    );

    const snapshot = resolvePhysicianPanelSnapshot(
      [activeApt, inactiveApt],
      [completedHistoricalCall],
      {
        organizationId: orgId,
        branchId,
        professionalId: profId,
        targetDateYmd: todayYmd,
        inactivePatientIds: inactiveIds,
      }
    );
    assert.equal(snapshot.waitingCount, 1);
    assert.equal(snapshot.nextPatient?.id, 'apt-active');
    assert.equal(
      snapshot.lastCompleted?.id,
      'call-hist',
      'Historical completed attendance calls of inactive patients must remain preserved'
    );
  }

  // 4. UI Modules, RBAC & Cloud Services invariants
  {
    const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

    const patientsModule = read('src/modules/patients/PatientsModule.tsx');
    const patientDetails = read('src/modules/patients/PatientDetailsModal.tsx');
    const patientForm = read('src/modules/patients/PatientFormModal.tsx');
    const patientStatusModal = read('src/modules/patients/PatientStatusModal.tsx');
    const clinicalCloud = read('src/services/clinicalCloudService.ts');
    const financialCloud = read('src/services/financialCloudService.ts');
    const n8nService = read('src/services/n8nService.ts');
    const medicalRecords = read('src/modules/medical-records/MedicalRecordsModule.tsx');
    const appointmentsModule = read('src/modules/appointments/AppointmentsModule.tsx');
    const appointmentForm = read('src/modules/appointments/AppointmentFormModal.tsx');
    const waitlistModal = read('src/modules/appointments/WaitlistModal.tsx');
    const callPanelModule = read('src/modules/call-panel/CallPanelModule.tsx');
    const financialModule = read('src/modules/financial/FinancialModule.tsx');
    const financialTxModal = read('src/modules/financial/FinancialTransactionModal.tsx');
    const billOriginModal = read('src/modules/financial/BillClinicalOriginModal.tsx');
    const communicationModule = read('src/modules/communication/CommunicationModule.tsx');
    const patientPortal = read('src/modules/patient-portal/PatientPortal.tsx');
    const appCode = read('src/App.tsx');

    // Gestão de Pacientes UI & RBAC
    assert.equal(
      patientsModule.includes('const [showInactive, setShowInactive] = useState(false)') &&
        patientsModule.includes('Exibir pacientes inativos') &&
        patientsModule.includes('INATIVO') &&
        patientsModule.includes("canAdminMenu('patients')"),
      true,
      'PatientsModule must provide default-OFF Exibir pacientes inativos switch, INATIVO visual badges and admin RBAC guard'
    );
    assert.equal(
      patientForm.includes('existingPatient ? existingPatient.isActive : true') &&
        patientForm.includes('Paciente inativo: a edição cadastral preserva os dados'),
      true,
      'PatientFormModal must preserve existing isActive flag and show read-only INATIVO status notice'
    );
    assert.equal(
      patientStatusModal.includes('Inativar Paciente') &&
        patientStatusModal.includes('Reativar Paciente') &&
        patientStatusModal.includes('Dados e histórico clínico serão 100% preservados') &&
        patientStatusModal.includes('cleanReason.length < 5'),
      true,
      'PatientStatusModal must require >=5 char justification for inactivation and display data preservation notice'
    );
    assert.equal(
      patientDetails.includes('fetchPatientStatusHistoryFromCloud') &&
        patientDetails.includes('onNewAppointment && patient.isActive !== false') &&
        patientDetails.includes('onOpenRecord') &&
        patientDetails.includes("canAdminMenu('patients')"),
      true,
      'PatientDetailsModal must display status audit history, hide New Appointment for inactive patients, and preserve PEP access'
    );

    // Cloud service & RPC security checks
    assert.equal(
      clinicalCloud.includes("'medsync_set_patient_active_status'") &&
        clinicalCloud.includes('assertCloudPatientIsActive') &&
        clinicalCloud.includes('PATIENT_INACTIVE:'),
      true,
      'ClinicalCloudService must use medsync_set_patient_active_status RPC and guard clinical writes for inactive patients'
    );
    assert.equal(
      financialCloud.includes('PATIENT_INACTIVE:') &&
        financialCloud.includes('pat?.is_active !== false'),
      true,
      'FinancialCloudService must reject inactive receivables and exclude inactive patients from billable list'
    );
    assert.equal(
      n8nService.includes('PATIENT_INACTIVE'),
      true,
      'n8nService must block online appointment booking for inactive patients'
    );

    // Cross-module UI enforcement
    assert.equal(
      medicalRecords.includes('isSelectedPatientInactive') &&
        medicalRecords.includes('canWriteClinicalForSelected') &&
        medicalRecords.includes('Modo Consulta Histórica (Somente Leitura)'),
      true,
      'MedicalRecordsModule must lock clinical writes while keeping history readable/printable'
    );
    assert.equal(
      appointmentsModule.includes('inactivePatientIds') &&
        appointmentsModule.includes('includeInactive: true') &&
        appointmentForm.includes('includeInactive: false') &&
        waitlistModal.includes('includeInactive: false'),
      true,
      'Appointments modules must exclude inactive patients from new scheduling/waitlist while preserving historical PEP consultation'
    );
    assert.equal(
      callPanelModule.includes('inactivePatientIds') &&
        financialModule.includes('filterPatientOptions') &&
        financialTxModal.includes('activePatients') &&
        billOriginModal.includes('activePatients') &&
        communicationModule.includes('includeInactive: false') &&
        patientPortal.includes('Cadastro Inativo') &&
        appCode.includes('if (patient.isActive === false) return;'),
      true,
      'CallPanel, Financial, Communication, PatientPortal and App navigation must enforce inactive patient boundaries'
    );
  }

  console.log('✅ verify_patient_inactivation: todos os testes passaram com sucesso!');
}

runTests().catch((err) => {
  console.error('❌ verify_patient_inactivation falhou:', err);
  process.exit(1);
});
