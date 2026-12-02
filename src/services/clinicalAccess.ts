import { PatientSharingMode } from '../types';

export interface PatientClinicalTabsPermissionInput {
  isPatientActive: boolean;
  canViewPatients: boolean;
  canConsultPatients: boolean;
  canCreatePatients: boolean;
  canEditPatients: boolean;
  canViewMedicalRecords: boolean;
  canConsultMedicalRecords: boolean;
  canCreateMedicalRecords: boolean;
  canEditMedicalRecords: boolean;
}

export interface PatientClinicalTabsPermissions {
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canSignOnCreate: boolean;
  canSignOnEdit: boolean;
}

/**
 * Unifica autorização de Anamnese e Antropometria/Bioimpedância entre
 * Gestão de Pacientes e Prontuário Eletrônico:
 * - Consulta/Visualização de pacientes ou PEP -> leitura.
 * - Criação/Edição de pacientes ou PEP (com paciente ativo) -> registrar/editar rascunhos
 *   e aferições manuais/bioimpedância.
 * - Assinatura digital definitiva (CFM) -> restrita a quem tem escrita clínica em `medical_records`.
 */
export function resolvePatientClinicalTabsPermissions(
  input: PatientClinicalTabsPermissionInput
): PatientClinicalTabsPermissions {
  const canView =
    input.canViewPatients ||
    input.canConsultPatients ||
    input.canViewMedicalRecords ||
    input.canConsultMedicalRecords;

  if (!input.isPatientActive) {
    return {
      canView,
      canCreate: false,
      canEdit: false,
      canSignOnCreate: false,
      canSignOnEdit: false,
    };
  }

  return {
    canView,
    canCreate:
      input.canCreatePatients ||
      input.canEditPatients ||
      input.canCreateMedicalRecords,
    canEdit: input.canEditPatients || input.canEditMedicalRecords,
    canSignOnCreate: input.canCreateMedicalRecords,
    canSignOnEdit: input.canEditMedicalRecords,
  };
}

export interface PatientRegistrationFormState {
  fullName: string;
  socialName: string;
  documentCpf: string;
  documentRg: string;
  documentRgIssuer: string;
  birthDate: string;
  gender: string;
  biologicalSex: '' | 'M' | 'F' | 'outro';
  genderIdentity: string;
  maritalStatus: '' | 'solteiro' | 'casado' | 'uniao_estavel' | 'divorciado' | 'viuvo' | 'outro';
  profession: string;
  nationality: string;
  naturalness: string;
  phone: string;
  whatsapp: string;
  email: string;
  postalCode: string;
  address: string;
  addressNumber: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
  bloodType: string;
  weightKg: string;
  heightCm: string;
  allergiesText: string;
  chronicDiseasesText: string;
  continuousMedicationsText: string;
  healthPlanType: 'particular' | 'convenio';
  healthPlanOperator: string;
  healthPlanNumber: string;
  healthPlanValidity: string;
  healthPlanCategory: string;
  cnsNumber: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  emergencyContactKinship: string;
  legalGuardianName: string;
  legalGuardianCpf: string;
  legalGuardianKinship: string;
  legalGuardianPhone: string;
  originBranchId: string;
  sharingMode: PatientSharingMode;
  authorizedBranchIds: string[];
  lgpdConsent: boolean;
  administrativeNotes: string;
}

export function serializePatientRegistrationSnapshot(
  state: PatientRegistrationFormState
): string {
  return JSON.stringify({
    ...state,
    authorizedBranchIds: [...state.authorizedBranchIds].sort(),
  });
}

export interface PatientModalCloseGuardResult {
  requiresConfirmation: boolean;
  dirtyAreas: Array<'dados' | 'anamnesis'>;
}

export function resolvePatientModalCloseGuard(params: {
  isRegistrationDirty: boolean;
  hasUnsavedAnamnesis: boolean;
}): PatientModalCloseGuardResult {
  const dirtyAreas: Array<'dados' | 'anamnesis'> = [];
  if (params.isRegistrationDirty) dirtyAreas.push('dados');
  if (params.hasUnsavedAnamnesis) dirtyAreas.push('anamnesis');
  return {
    requiresConfirmation: dirtyAreas.length > 0,
    dirtyAreas,
  };
}
