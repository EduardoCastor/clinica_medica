import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PatientRegistrationFormState,
  resolvePatientClinicalTabsPermissions,
  resolvePatientModalCloseGuard,
  serializePatientRegistrationSnapshot,
} from '../src/services/clinicalAccess.ts';
import {
  hasAnyAnthropometricMetric,
  hasStructuredAnamnesisContent,
  normalizeStructuredAnamnesis,
  parseOptionalPositiveMetric,
} from '../src/services/pepClinicalUtils.ts';
import { DEFAULT_ROLE_PERMISSIONS } from '../src/services/rbacConfig.ts';

function makeBaseFormState(): PatientRegistrationFormState {
  return {
    fullName: 'Maria Clara',
    socialName: '',
    documentCpf: '123.456.789-00',
    documentRg: '',
    documentRgIssuer: '',
    birthDate: '1990-05-12',
    gender: 'Feminino',
    biologicalSex: 'F',
    genderIdentity: '',
    maritalStatus: '',
    profession: '',
    nationality: 'Brasileira',
    naturalness: '',
    phone: '(11) 99999-8888',
    whatsapp: '(11) 99999-8888',
    email: 'maria@example.com',
    postalCode: '',
    address: '',
    addressNumber: '',
    complement: '',
    neighborhood: '',
    city: '',
    state: '',
    bloodType: 'desconhecido',
    weightKg: '',
    heightCm: '',
    allergiesText: '',
    chronicDiseasesText: '',
    continuousMedicationsText: '',
    healthPlanType: 'particular',
    healthPlanOperator: '',
    healthPlanNumber: '',
    healthPlanValidity: '',
    healthPlanCategory: '',
    cnsNumber: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    emergencyContactKinship: '',
    legalGuardianName: '',
    legalGuardianCpf: '',
    legalGuardianKinship: '',
    legalGuardianPhone: '',
    originBranchId: 'branch-1',
    sharingMode: 'model_b_shared',
    authorizedBranchIds: ['branch-1', 'branch-2'],
    lgpdConsent: true,
    administrativeNotes: '',
  };
}

test('RBAC: user with patients.create only can add anamnesis/anthropometry drafts but cannot edit existing or sign', () => {
  const perms = resolvePatientClinicalTabsPermissions({
    isPatientActive: true,
    canViewPatients: true,
    canConsultPatients: true,
    canCreatePatients: true,
    canEditPatients: false,
    canViewMedicalRecords: false,
    canConsultMedicalRecords: false,
    canCreateMedicalRecords: false,
    canEditMedicalRecords: false,
  });

  assert.equal(perms.canView, true);
  assert.equal(perms.canCreate, true);
  assert.equal(perms.canEdit, false);
  assert.equal(perms.canSignOnCreate, false);
  assert.equal(perms.canSignOnEdit, false);
});

test('RBAC: receptionist default role (patients create+edit, no medical_records) can register evaluations without signing', () => {
  const rec = DEFAULT_ROLE_PERMISSIONS.receptionist;
  const perms = resolvePatientClinicalTabsPermissions({
    isPatientActive: true,
    canViewPatients: rec.patients.canView,
    canConsultPatients: rec.patients.canConsult,
    canCreatePatients: rec.patients.canCreate,
    canEditPatients: rec.patients.canEdit,
    canViewMedicalRecords: rec.medical_records.canView,
    canConsultMedicalRecords: rec.medical_records.canConsult,
    canCreateMedicalRecords: rec.medical_records.canCreate,
    canEditMedicalRecords: rec.medical_records.canEdit,
  });

  assert.equal(perms.canView, true);
  assert.equal(perms.canCreate, true);
  assert.equal(perms.canEdit, true);
  assert.equal(perms.canSignOnCreate, false);
  assert.equal(perms.canSignOnEdit, false);
});

test('RBAC: read-only patient viewer (view/consult only) cannot create, edit, or sign clinical tabs', () => {
  const perms = resolvePatientClinicalTabsPermissions({
    isPatientActive: true,
    canViewPatients: true,
    canConsultPatients: true,
    canCreatePatients: false,
    canEditPatients: false,
    canViewMedicalRecords: false,
    canConsultMedicalRecords: false,
    canCreateMedicalRecords: false,
    canEditMedicalRecords: false,
  });

  assert.equal(perms.canView, true);
  assert.equal(perms.canCreate, false);
  assert.equal(perms.canEdit, false);
  assert.equal(perms.canSignOnCreate, false);
  assert.equal(perms.canSignOnEdit, false);
});

test('RBAC: doctor role has full create/edit and CFM clinical signature authority', () => {
  const doc = DEFAULT_ROLE_PERMISSIONS.doctor;
  const perms = resolvePatientClinicalTabsPermissions({
    isPatientActive: true,
    canViewPatients: doc.patients.canView,
    canConsultPatients: doc.patients.canConsult,
    canCreatePatients: doc.patients.canCreate,
    canEditPatients: doc.patients.canEdit,
    canViewMedicalRecords: doc.medical_records.canView,
    canConsultMedicalRecords: doc.medical_records.canConsult,
    canCreateMedicalRecords: doc.medical_records.canCreate,
    canEditMedicalRecords: doc.medical_records.canEdit,
  });

  assert.equal(perms.canView, true);
  assert.equal(perms.canCreate, true);
  assert.equal(perms.canEdit, true);
  assert.equal(perms.canSignOnCreate, true);
  assert.equal(perms.canSignOnEdit, true);
});

test('RBAC: inactive patient blocks all clinical writes while preserving read-only consultation', () => {
  const doc = DEFAULT_ROLE_PERMISSIONS.doctor;
  const perms = resolvePatientClinicalTabsPermissions({
    isPatientActive: false,
    canViewPatients: doc.patients.canView,
    canConsultPatients: doc.patients.canConsult,
    canCreatePatients: doc.patients.canCreate,
    canEditPatients: doc.patients.canEdit,
    canViewMedicalRecords: doc.medical_records.canView,
    canConsultMedicalRecords: doc.medical_records.canConsult,
    canCreateMedicalRecords: doc.medical_records.canCreate,
    canEditMedicalRecords: doc.medical_records.canEdit,
  });

  assert.equal(perms.canView, true);
  assert.equal(perms.canCreate, false);
  assert.equal(perms.canEdit, false);
  assert.equal(perms.canSignOnCreate, false);
  assert.equal(perms.canSignOnEdit, false);
});

test('Registration dirty tracking & close guard accurately detect pending edits without false positives', () => {
  const initial = makeBaseFormState();
  const reorderedBranches = {
    ...initial,
    authorizedBranchIds: ['branch-2', 'branch-1'],
  };

  assert.equal(
    serializePatientRegistrationSnapshot(initial),
    serializePatientRegistrationSnapshot(reorderedBranches)
  );

  assert.deepEqual(
    resolvePatientModalCloseGuard({ isRegistrationDirty: false, hasUnsavedAnamnesis: false }),
    { requiresConfirmation: false, dirtyAreas: [] }
  );

  assert.deepEqual(
    resolvePatientModalCloseGuard({ isRegistrationDirty: true, hasUnsavedAnamnesis: false }),
    { requiresConfirmation: true, dirtyAreas: ['dados'] }
  );

  assert.deepEqual(
    resolvePatientModalCloseGuard({ isRegistrationDirty: true, hasUnsavedAnamnesis: true }),
    { requiresConfirmation: true, dirtyAreas: ['dados', 'anamnesis'] }
  );
});

test('PEP reuse validation rules: blank metrics stay null (never 0) and anamnesis content check enforces clinical data', () => {
  const blankWeight = parseOptionalPositiveMetric('', 'Peso (kg)', 500);
  assert.deepEqual(blankWeight, { value: null });

  const zeroWeight = parseOptionalPositiveMetric('0', 'Peso (kg)', 500);
  assert.ok(zeroWeight.error);

  assert.equal(
    hasAnyAnthropometricMetric({
      weightKg: null,
      abdominalCircumferenceCm: null,
    }),
    false
  );

  assert.equal(
    hasAnyAnthropometricMetric({
      weightKg: null,
      hipCircumferenceCm: 102.5,
    }),
    true
  );

  const emptyAnam = normalizeStructuredAnamnesis({});
  assert.equal(hasStructuredAnamnesisContent(emptyAnam), false);

  const populatedAnam = normalizeStructuredAnamnesis({ objetivoConsulta: 'Avaliação metabólica' });
  assert.equal(hasStructuredAnamnesisContent(populatedAnam), true);
});
