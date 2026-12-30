export type UserRole = 
  | 'super_admin'
  | 'clinic_admin'
  | 'branch_admin'
  | 'doctor'
  | 'physiotherapist'
  | 'receptionist'
  | 'financial'
  | 'patient';

export type PatientSharingMode = 'model_a_exclusive' | 'model_b_shared' | 'inherit_branch';

export type AppointmentStatus = 
  | 'scheduled'      // Agendado
  | 'confirmed'      // Confirmado
  | 'waiting_room'   // Na Sala de Espera / Chegada
  | 'in_consultation'// Em Atendimento
  | 'completed'      // Finalizado
  | 'no_show'        // Não Compareceu
  | 'cancelled';     // Cancelado

export type ColorPalette = 'azul-clinico' | 'verde-saude' | 'elegancia' | 'minimalista' | 'natural';

export type BillingCycle = 'trial' | 'monthly' | 'quarterly' | 'yearly';

export type LicenseStatus =
  | 'TESTE_ATIVO'
  | 'TESTE_EXPIRADO'
  | 'ATIVA'
  | 'PAGAMENTO_PENDENTE'
  | 'INADIMPLENTE'
  | 'SUSPENSA'
  | 'CANCELADA';

export interface Plan {
  id: string;
  code: 'trial' | 'basic' | 'advanced' | string;
  name: string;
  description: string;
  priceMonthly: number;
  priceQuarterly?: number;
  priceYearly: number;
  quarterlyDiscountPercent?: number;
  yearlyDiscountPercent?: number;
  displayOrder?: number;
  trialDays: number;
  maxBranches: number;
  maxUsers: number;
  maxPatients: number;
  hasPatientSharing: boolean;
  hasWhatsAppAutomation: boolean;
  hasWhatsappAutomation?: boolean;
  hasCustomWebsite: boolean;
  hasFinancialModule: boolean;
  hasAdvancedReports: boolean;
  isPopular?: boolean;
  features?: string[];
  isActive: boolean;
  archivedAt?: string;
  archivedReason?: string;
}

export type SaasPlan = Plan;

export interface OnboardingProgress {
  completedSteps: string[];
  skipped?: boolean;
  currentStep?: number;
  updatedAt?: string;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  planId: string;
  status: 'trial' | 'active' | 'overdue' | 'suspended';
  licenseStatus?: LicenseStatus;
  billingCycle?: BillingCycle;
  responsibleName?: string;
  contactEmail?: string;
  contactPhone?: string;
  onboardingCompleted?: boolean;
  onboardingProgress?: OnboardingProgress;
  lastAccessedAt?: string;
  statusReason?: string;
  trialStartedAt?: string;
  trialEndsAt: string;
  subscriptionRenewsAt: string;
  accessUntil?: string;
  graceUntil?: string;
  cancelAtPeriodEnd?: boolean;
  timezone?: string;
  createdAt: string;
}

export interface SaasSubscription {
  id: string;
  organizationId: string;
  planId?: string;
  planCode?: string;
  planName?: string;
  billingCycle: BillingCycle;
  licenseStatus: LicenseStatus;
  startedAt: string;
  trialEndsAt?: string;
  currentPeriodStart?: string;
  currentPeriodEnd?: string;
  nextDueDate?: string;
  accessUntil?: string;
  graceUntil?: string;
  unitMonthlyPrice: number;
  discountPercent: number;
  finalCycleAmount: number;
  paymentProvider?: string;
  externalSubscriptionId?: string;
  kiwifyProductId?: string;
  kiwifyOfferId?: string;
  lastKiwifyOrderId?: string;
  cancelAtPeriodEnd?: boolean;
  cancelledAt?: string;
  cancellationReason?: string;
  lastEventType?: string;
  lastEventAt?: string;
  updatedAt?: string;
}

export type SaasInvoiceStatus = 'pending' | 'paid' | 'overdue' | 'cancelled' | 'refunded';

export interface SaasInvoice {
  id: string;
  organizationId: string;
  organizationName?: string;
  subscriptionId?: string;
  checkoutIntentId?: string;
  planId?: string;
  planName?: string;
  billingCycle: BillingCycle;
  referenceCode: string;
  grossAmount: number;
  discountPercent: number;
  finalAmount: number;
  currency: string;
  status: SaasInvoiceStatus;
  paymentMethod?: string;
  paymentProvider?: string;
  externalOrderId?: string;
  kiwifySubscriptionId?: string;
  kiwifyProductId?: string;
  kiwifyOfferId?: string;
  externalCheckoutUrl?: string;
  dueDate?: string;
  paidAt?: string;
  manualConfirmationReason?: string;
  confirmedByEmail?: string;
  createdAt: string;
}

export interface SaasKiwifyPlanMapping {
  id: string;
  planId: string;
  planCode?: string;
  planName?: string;
  billingCycle: 'monthly' | 'quarterly' | 'yearly';
  kiwifyProductId?: string | null;
  kiwifyOfferId?: string | null;
  kiwifyCheckoutUrl?: string | null;
  expectedAmount: number;
  isActive: boolean;
  notes?: string | null;
  updatedAt?: string;
}

export type SaasCheckoutIntentStatus =
  | 'pending'
  | 'awaiting_payment'
  | 'completed'
  | 'failed'
  | 'expired'
  | 'cancelled';

export interface SaasCheckoutIntent {
  id: string;
  organizationId: string;
  organizationName?: string;
  requestedByProfileId?: string;
  requestedByEmail: string;
  planId: string;
  planName?: string;
  billingCycle: 'monthly' | 'quarterly' | 'yearly';
  intentToken: string;
  referenceCode: string;
  expectedGrossAmount: number;
  expectedDiscountPercent: number;
  expectedAmount: number;
  currency: string;
  kiwifyProductId?: string | null;
  kiwifyOfferId?: string | null;
  checkoutUrl?: string | null;
  invoiceId?: string | null;
  status: SaasCheckoutIntentStatus;
  expiresAt?: string;
  completedAt?: string | null;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export type WebhookProcessingStatus =
  | 'received'
  | 'processed'
  | 'ignored'
  | 'rejected'
  | 'unreconciled';

export type WebhookReconciliationStatus =
  | 'not_needed'
  | 'matched'
  | 'unreconciled'
  | 'reconciled_manually'
  | 'rejected'
  | 'ignored';

export interface SaasPaymentWebhookEvent {
  id: string;
  provider: string;
  providerEventId: string;
  eventType: string;
  signatureValid: boolean;
  processingStatus: WebhookProcessingStatus;
  reconciliationStatus: WebhookReconciliationStatus;
  organizationId?: string | null;
  organizationName?: string;
  checkoutIntentId?: string | null;
  invoiceId?: string | null;
  kiwifyOrderId?: string | null;
  kiwifySubscriptionId?: string | null;
  kiwifyProductId?: string | null;
  kiwifyOfferId?: string | null;
  customerEmail?: string | null;
  paymentMethod?: string | null;
  paidAmount?: number | null;
  expectedAmount?: number | null;
  currency: string;
  intentToken?: string | null;
  errorMessage?: string | null;
  reconciliationNotes?: string | null;
  reconciledByEmail?: string | null;
  reconciledAt?: string | null;
  processedAt?: string | null;
  createdAt: string;
}

export interface SaasAuditLog {
  id: string;
  actorUserId?: string;
  actorProfileId?: string;
  actorEmail?: string;
  actorRole?: string;
  targetOrganizationId?: string;
  targetOrganizationName?: string;
  action: string;
  entity: string;
  entityId?: string;
  reason?: string;
  previousState?: Record<string, unknown>;
  newState?: Record<string, unknown>;
  createdAt: string;
}

export interface Branch {
  id: string;
  organizationId: string;
  clinicId: string;
  name: string;
  code: string;
  isHeadquarters: boolean;
  documentNumber: string; // CNPJ
  phone: string;
  whatsapp: string;
  email: string;
  postalCode: string;
  street: string;
  number: string;
  complement?: string;
  neighborhood: string;
  city: string;
  state: string;
  openingHours: {
    weekday: string;
    saturday?: string;
    sunday?: string;
  };
  patientSharingMode: 'model_a' | 'model_b';
  isActive: boolean;
}

export interface Clinic {
  id: string;
  organizationId: string;
  legalName: string;
  tradeName: string;
  documentNumber: string; // CNPJ
  municipalRegistration?: string;
  email: string;
  phone: string;
  whatsapp: string;
  logoUrl?: string;
  logoRectangularUrl?: string;
  logoSquareUrl?: string;
  primaryColor: string;
  institutionalBio: string;
  n8nWebhookDisponibilidade?: string;
  n8nWebhookAgendamento?: string;
  n8nWebhookMegaapiInbound?: string;
  automationTriggers?: AutomationTriggerSettings;
  megaapiInstanceUrl?: string;
  megaapiInstanceKey?: string;
  megaapiToken?: string;
  autoSelectProfessional?: boolean;
  createdAt: string;
}

export interface AutomationTriggerSettings {
  immediateConfirmation: boolean;
  confirmation48h: boolean;
  reminder24h: boolean;
  autoReplyConfirm: boolean;
  postCare: boolean;
}

export interface Room {
  id: string;
  organizationId: string;
  branchId: string;
  name: string;
  description: string;
  color: string;
  isActive: boolean;
}

export type MenuKey =
  | 'dashboard'
  | 'appointments'
  | 'services'
  | 'specialties'
  | 'call_panel'
  | 'patients'
  | 'medical_records'
  | 'communication'
  | 'financial'
  | 'users'
  | 'settings'
  | 'website_builder';

export interface MenuPermissionSet {
  canView: boolean;
  canConsult: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canAdmin: boolean;
}

export interface UserMenuPermissionRecord extends MenuPermissionSet {
  menuKey: MenuKey;
  isCustomOverride: boolean;
}

export type RolePermissionTemplate = Record<MenuKey, MenuPermissionSet>;

export interface UserProfile {
  id: string;
  userId?: string;
  organizationId: string;
  defaultBranchId?: string;
  authorizedBranchIds?: string[];
  fullName: string;
  email: string;
  phone: string;
  avatarUrl?: string;
  role: UserRole;
  additionalRoles?: UserRole[];
  isActive: boolean;
  permissions?: Partial<Record<MenuKey, UserMenuPermissionRecord>>;
  createdAt?: string;
  updatedAt?: string;
  lastSignInAt?: string;
  emailConfirmedAt?: string;
}

export type SpecialtyClassification = 'specialty' | 'practice_area' | 'custom';
export type SpecialtyBranchScope = 'all_branches' | 'specific_branches';

export interface Specialty {
  id: string;
  organizationId: string | null;
  code?: string;
  name: string;
  category?: string;
  classification?: SpecialtyClassification;
  councilType: 'CRM' | 'CREFITO' | 'CRN' | 'CRP';
  description?: string;
  isGlobalCatalog?: boolean;
  branchScope?: SpecialtyBranchScope;
  branchIds?: string[];
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProfessionalSpecialtyLink {
  id?: string;
  organizationId: string;
  professionalId: string;
  specialtyId: string;
  specialtyName?: string;
  isPrimary: boolean;
  branchScope?: 'inherit' | 'specific_branches';
  branchIds?: string[];
  isSpecialtyActive?: boolean;
  associatedAt?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface Professional {
  id: string;
  organizationId: string;
  userProfileId?: string;
  fullName: string;
  councilNumber: string; // ex: CRM 82.910/SP
  specialtyId: string;
  specialtyName?: string;
  specialtyIds?: string[];
  specialtyNames?: string[];
  professionalSpecialties?: ProfessionalSpecialtyLink[];
  branchIds: string[];
  phone: string;
  email: string;
  bio: string;
  color: string;
  avatarUrl?: string;
  isActive: boolean;
  googleCalendar?: ProfessionalGoogleCalendar | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface Service {
  id: string;
  organizationId: string;
  name: string;
  durationMinutes: number;
  price: number;
  description?: string;
  specialtyId?: string;
  specialtyIds?: string[];
  specialtyNames?: string[];
  defaultProfessionalId?: string;
  professionalIds?: string[];
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProfessionalAvailabilityRule {
  id: string;
  organizationId: string;
  branchId?: string | null;
  professionalId: string;
  dayOfWeek: number; // 0 = Domingo .. 6 = Sábado
  startTime: string; // HH:mm
  endTime: string;   // HH:mm
  breakStartTime?: string | null; // HH:mm
  breakEndTime?: string | null;   // HH:mm
  slotIntervalMinutes?: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProfessionalTimeBlock {
  id: string;
  organizationId: string;
  branchId?: string | null;
  professionalId: string;
  blockType: 'block' | 'absence' | 'vacation' | 'maintenance';
  title: string;
  startTime: string; // ISO
  endTime: string;   // ISO
  notes?: string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface Patient {
  id: string;
  organizationId: string;
  originBranchId: string;
  fullName: string;
  socialName?: string; // Nome Social (CFM / SUS)
  documentCpf: string;
  documentRg?: string;
  documentRgIssuer?: string; // Órgão Emissor / UF
  birthDate: string;
  gender: string; // Exibição amigável
  biologicalSex?: 'M' | 'F' | 'outro';
  genderIdentity?: string;
  maritalStatus?: 'solteiro' | 'casado' | 'uniao_estavel' | 'divorciado' | 'viuvo' | 'outro';
  profession?: string;
  nationality?: string;
  naturalness?: string; // Naturalidade (Cidade/UF)
  phone: string;
  whatsapp: string;
  email: string;
  postalCode?: string;
  address?: string;
  addressNumber?: string;
  complement?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  
  // Dados Clínicos Básicos e Triagem
  bloodType?: 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-' | 'desconhecido';
  weightKg?: number;
  heightCm?: number;
  calculatedBmi?: number;
  allergies?: string[]; // Alertas de alergias
  chronicDiseases?: string[]; // Comorbidades
  continuousMedications?: string[]; // Medicamentos contínuos

  // Convênio / Financeiro
  healthPlanType?: 'particular' | 'convenio';
  healthPlanOperator?: string;
  healthPlanNumber?: string;
  healthPlanValidity?: string;
  healthPlanCategory?: string;
  cnsNumber?: string; // Cartão Nacional de Saúde

  // Contato de Emergência e Responsável Legal
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyContactKinship?: string;
  legalGuardianName?: string;
  legalGuardianCpf?: string;
  legalGuardianKinship?: string;
  legalGuardianPhone?: string;

  // LGPD & Auditoria
  lgpdConsent?: boolean;
  lgpdConsentDate?: string;
  administrativeNotes?: string;
  sharingMode: PatientSharingMode;
  authorizedBranchIds?: string[];
  createdAt: string;
  updatedAt?: string;
  isActive: boolean;
  deactivatedAt?: string;
  deactivatedBy?: string;
  deactivatedByName?: string;
  deactivationReason?: string;
  reactivatedAt?: string;
  reactivatedBy?: string;
  reactivatedByName?: string;
}

export interface PatientStatusHistoryEntry {
  id: string;
  organizationId: string;
  branchId?: string;
  patientId: string;
  action: 'inactivated' | 'reactivated';
  previousIsActive: boolean;
  newIsActive: boolean;
  reason?: string;
  actorUserId?: string;
  actorProfileId?: string;
  actorName: string;
  actorRole?: string;
  createdAt: string;
}

export interface Appointment {
  id: string;
  organizationId: string;
  branchId: string;
  branchName?: string;
  patientId: string;
  patientName: string;
  patientPhone: string;
  professionalId: string;
  professionalName: string;
  professionalNameSnapshot?: string;
  serviceId?: string;
  serviceName?: string;
  serviceNameSnapshot?: string;
  serviceDurationMinutesSnapshot?: number;
  servicePriceSnapshot?: number;
  roomId?: string;
  roomName?: string;
  startTime: string; // ISO String
  endTime: string;   // ISO String
  status: AppointmentStatus;
  appointmentType: 'presencial' | 'telemedicina';
  notes?: string;
  cancellationReason?: string;
  isOverbook?: boolean; // Encaixe
  googleCalendarId?: string;
  googleEventId?: string;
  googleSyncStatus?:
    | 'not_linked'
    | 'pending_reservation'
    | 'synced'
    | 'sync_failed'
    | 'cancelled_external';
  googleSyncError?: string;
  googleSyncedAt?: string;
  reservationExpiresAt?: string;
  bookingOrigin?: string;
  createdAt: string;
}

export interface WaitlistEntry {
  id: string;
  organizationId: string;
  branchId: string;
  patientId: string;
  patientName: string;
  patientPhone: string;
  professionalId?: string;
  specialtyId?: string;
  preferredPeriod: 'qualquer' | 'manha' | 'tarde' | 'noite';
  preferredDays: string[];
  notes?: string;
  status: 'waiting' | 'notified' | 'booked';
  createdAt: string;
}

export interface VitalSigns {
  bloodPressureSystolic?: number;   // PA Sistólica (ex: 120)
  bloodPressureDiastolic?: number;  // PA Diastólica (ex: 80)
  heartRateBpm?: number;            // FC (bpm)
  respiratoryRateRpm?: number;      // FR (rpm)
  temperatureCelsius?: number;      // Temp (°C)
  oxygenSaturationPercent?: number; // SpO2 (%)
  capillaryBloodGlucoseMgDl?: number; // Glicemia capilar (mg/dL)
  weightKg?: number;
  heightCm?: number;
  bmi?: number;
}

export type EvolutionMethod = 'soap' | 'free_text';

export type EvolutionFieldKey =
  | 'subjective'
  | 'objective'
  | 'assessment'
  | 'plan'
  | 'free_evolution';

export type EvolutionAttachmentMimeType =
  | 'application/pdf'
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp';

export interface MedicalRecordFieldAttachment {
  id: string;
  organizationId: string;
  branchId: string;
  patientId: string;
  medicalRecordId: string;
  addendumId?: string;
  professionalId?: string;
  uploadedByUserId?: string;
  uploadedByProfileId?: string;
  uploadedByName?: string;
  evolutionMethod: EvolutionMethod;
  fieldKey: EvolutionFieldKey;
  storageBucket: string;
  storagePath: string;
  fileName: string;
  mimeType: EvolutionAttachmentMimeType;
  fileSizeBytes: number;
  fileSha256?: string;
  description?: string;
  signedUrl?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface MedicalRecordAddendum {
  id: string;
  recordId: string;
  authorId: string;
  authorName: string;
  authorCouncilNumber: string;
  note: string;
  createdAt: string;
  signatureHash: string;
  attachments?: MedicalRecordFieldAttachment[];
}

export type TriStateAnswer = 'sim' | 'nao' | '';

export interface StructuredAnamnesis {
  // 4.1 Histórico patológico e antecedentes pessoais
  internacoes?: string;
  historiaPatologicaPregressa?: string;
  pressaoArterial?: string;
  diabetes?: TriStateAnswer;
  diabetesDetalhes?: string;
  doencasTireoide?: TriStateAnswer;
  doencasTireoideDetalhes?: string;
  doencasTireoideFamilia?: TriStateAnswer;
  doencasTireoideFamiliaDetalhes?: string;
  fumante?: TriStateAnswer;
  fumanteDetalhes?: string;
  etilismo?: TriStateAnswer;
  etilismoDetalhes?: string;
  cancer?: TriStateAnswer;
  cancerDetalhes?: string;
  outrosAntecedentes?: string;

  // 4.2 Histórico cirúrgico e condições clínicas
  cirurgiasPrevias?: TriStateAnswer;
  cirurgiaQual?: string;
  cirurgiaQuando?: string;
  indicacaoCirurgia?: TriStateAnswer;
  indicacaoCirurgiaDetalhes?: string;
  transfusaoSanguinea?: TriStateAnswer;
  dor?: TriStateAnswer;
  dorDescricao?: string;
  alergiasAlimentares?: string;

  // 4.3 Hábitos e condições gerais
  atividadeFisica?: string;
  sono?: string;
  estresse?: string;
  ansiedade?: string;
  funcaoIntestinal?: string;
  ingestaoHidrica?: string;
  diurese?: string;

  // 4.4 Histórico alérgico e hormonal
  antecedentesAlergicos?: string;
  reposicaoHormonal?: TriStateAnswer;
  reposicaoHormonalDetalhes?: string;
  cicloMenstrual?: string;

  // 4.5 Histórico reprodutivo
  gestacoes?: number | null;
  nascidos?: number | null;
  abortos?: number | null;
  natimortos?: number | null;

  // 4.6 Objetivo e histórico familiar
  objetivoConsulta?: string;
  antecedentesPatologicosFamiliares?: string;
  antecedentesPatologicosPaciente?: string;
}

export interface PatientAnamnesisEntry {
  id: string;
  organizationId: string;
  branchId: string;
  patientId: string;
  medicalRecordId?: string;
  professionalId: string;
  professionalName: string;
  professionalCouncil?: string;
  evaluationDate: string;
  status: 'draft' | 'signed';
  structuredData: StructuredAnamnesis;
  isSigned: boolean;
  signedAt?: string;
  signatureHash?: string;
  createdAt: string;
  updatedAt?: string;
}

export type AnthropometrySourceType = 'manual' | 'soap_evolution' | 'bioimpedance';

export interface AnthropometricMeasurement {
  id: string;
  organizationId: string;
  branchId: string;
  patientId: string;
  medicalRecordId?: string;
  professionalId?: string;
  professionalName?: string;
  measuredAt: string;
  weightKg?: number | null;
  abdominalCircumferenceCm?: number | null;
  rightArmCircumferenceCm?: number | null;
  leftArmCircumferenceCm?: number | null;
  rightLegCircumferenceCm?: number | null;
  leftLegCircumferenceCm?: number | null;
  thoracicCircumferenceCm?: number | null;
  hipCircumferenceCm?: number | null;
  sourceType: AnthropometrySourceType;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface MedicalRecordEntry {
  id: string;
  organizationId: string;
  patientId: string;
  branchId: string;
  professionalId: string;
  professionalName: string;
  professionalCouncilNumber?: string;
  appointmentId?: string;
  recordDate: string;
  status: 'draft' | 'signed'; // Rascunho vs Assinado (CFM 1.638/2002 e 1.821/2007)
  consultationType?: EvolutionMethod;
  
  // Método SOAP
  chiefComplaint: string;         // S: Queixa Principal & HDA
  clinicalHistory: string;        // S: Anamnese, Hábitos, Antecedentes
  structuredAnamnesis?: StructuredAnamnesis; // Anamnese estruturada complementar (Páginas 1-2)
  vitalSigns?: VitalSigns;        // O: Sinais Vitais
  physicalExam?: string;          // O: Exame Físico & Avaliação Funcional
  diagnosticHypothesis?: string;  // A: Hipótese Diagnóstica & Avaliação
  cid10Codes?: Array<{ code: string; description: string }>; // A: CIDs selecionados
  therapeuticPlan: string;        // P: Plano Terapêutico & Condutas
  prescriptions: string;          // Prescrições e Suplementação em texto
  examRequests?: string;          // Pedidos de Exames em texto
  evolutionNotes?: string;        // Evolução Livre / Notas de evolução
  
  // Imutabilidade, Anexos e Adendos do CFM
  isSigned: boolean;
  signedAt?: string;
  signatureHash?: string;
  fieldAttachments?: MedicalRecordFieldAttachment[];
  addendums?: MedicalRecordAddendum[]; // Erratas / Adendos pós-assinatura
  createdAt: string;
  updatedAt?: string;
}

export interface PrescriptionItem {
  id: string;
  medicineName: string;        // Nome do fármaco / princípio ativo
  concentration: string;       // ex: 500mg, 10mg/mL
  pharmaceuticalForm: string;  // Comprimido, Cápsula, Gotas, Solução Injetável, Creme
  dosageInstruction: string;   // Posologia detalhada
  treatmentDuration: string;   // Duração: 7 dias, contínuo, 30 dias
  quantity: string;            // Quantidade: 1 caixa, 30 cápsulas, 2 frascos
  administrationRoute: string; // Oral, Tópica, Inalatória, Intramuscular, Intravenosa, Sublingual
}

export interface Prescription {
  id: string;
  organizationId: string;
  branchId: string;
  patientId: string;
  medicalRecordId?: string;
  patientName: string;
  patientCpf: string;
  patientAddress?: string;
  professionalId: string;
  professionalName: string;
  professionalCouncil: string;
  type: 'simples' | 'controle_especial'; // ANVISA Portaria 344/98
  specialControlNotificationType?: 'A1' | 'A2' | 'A3' | 'B1' | 'B2' | 'C1' | 'C2' | 'C5';
  prescriptionDate: string;
  validityDays: number; // 30 dias para controle especial
  items: PrescriptionItem[];
  generalInstructions?: string;
  isSigned: boolean;
  signatureHash?: string;
  buyerIdentification?: {
    name?: string;
    documentRg?: string;
    address?: string;
    phone?: string;
    city?: string;
    state?: string;
  };
  createdAt: string;
}

export type CertificateType = 
  | 'afastamento' 
  | 'aptidao_fisica' 
  | 'comparecimento' 
  | 'acompanhante' 
  | 'sanidade_mental';

export interface MedicalCertificate {
  id: string;
  organizationId: string;
  branchId: string;
  patientId: string;
  medicalRecordId?: string;
  patientName: string;
  patientCpf: string;
  patientSocialName?: string;
  professionalId: string;
  professionalName: string;
  professionalCouncil: string;
  type: CertificateType;
  issueDate: string;
  startDate?: string;
  daysOff?: number;
  hoursOff?: string; // ex: 08:00 às 12:00
  periodDescription?: string;
  activityPermitted?: string; // para aptidão física
  companionName?: string;     // para atestado de acompanhante
  companionKinship?: string;
  cid10Code?: string;         // Código CID-10 (salvo no prontuário)
  cid10Description?: string;
  showCidOnPrint: boolean;    // Resolução CFM nº 1.658/2002: apenas se solicitado expressamente pelo paciente
  purpose?: string;           // Fins periciais, trabalhistas, acadêmicos
  notes?: string;
  isSigned: boolean;
  signatureHash?: string;
  createdAt: string;
}

export interface LabExamCatalogItem {
  id: string;
  organizationId: string;
  name: string;
  examType: 'laboratorial' | 'imagem' | 'outros';
  defaultObservations?: string;
  displayOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface LabOrderItem {
  id: string;
  examName: string;
  examType: 'laboratorial' | 'imagem' | 'outros';
  urgency: 'rotina' | 'urgente';
  observations?: string;
  catalogExamId?: string;
  isCustom?: boolean;
}

export interface LabOrder {
  id: string;
  organizationId: string;
  branchId: string;
  patientId: string;
  medicalRecordId?: string;
  patientName: string;
  patientCpf: string;
  professionalId: string;
  professionalName: string;
  professionalCouncil: string;
  orderDate: string;
  clinicalIndication: string; // Justificativa clínica (exigência convênios/CFM)
  items: LabOrderItem[];
  notes?: string;
  isSigned: boolean;
  signatureHash?: string;
  status: 'requested' | 'completed' | 'cancelled';
  createdAt: string;
}

export interface ExamResult {
  id: string;
  organizationId: string;
  branchId?: string;
  patientId: string;
  orderId?: string;
  medicalRecordId?: string;
  professionalId?: string;
  examName: string;
  examCategory: 'laboratorial' | 'imagem' | 'outros';
  performedDate: string;
  laboratoryName: string;
  reportSummary: string; // Laudo / Conclusão
  referenceValues?: string;
  status: 'performed' | 'evaluated' | 'critical';
  attachmentUrl?: string; // Link externo ou URL assinada temporária
  storageBucket?: string;
  storagePath?: string;
  attachmentFilename?: string;
  attachmentMimeType?: string;
  attachmentSizeBytes?: number;
  evaluatedByProfessionalName?: string;
  evaluatedAt?: string;
  notes?: string;
  createdAt: string;
}

export type MedicalDocumentType =
  | 'laudo_externo'
  | 'exame_pdf'
  | 'receita_externa'
  | 'termo_consentimento'
  | 'relatorio_clinico'
  | 'outros';

export interface MedicalDocument {
  id: string;
  organizationId: string;
  branchId?: string;
  patientId: string;
  medicalRecordId?: string;
  professionalId?: string;
  professionalName?: string;
  documentType: MedicalDocumentType;
  title: string;
  description?: string;
  documentDate: string;
  storageBucket: string;
  storagePath: string;
  fileName: string;
  mimeType?: string;
  fileSizeBytes?: number;
  signedUrl?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface MessageTemplate {
  id: string;
  organizationId: string;
  name: string;
  category:
    | 'immediate_confirmation'
    | 'confirmation_48h'
    | 'reminder_24h'
    | 'day_reminder'
    | 'soon_reminder'
    | 'confirmation_reply'
    | 'post_care'
    | 'follow_up'
    | 'birthday'
    | 'custom';
  channel: 'whatsapp' | 'email' | 'sms';
  content: string;
  variables: string[];
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type AutomationTriggerStatus = 'active' | 'paused' | 'draft' | 'inactive';

export type AutomationTriggerCategory =
  | 'appointment_confirmation'
  | 'reminder'
  | 'auto_reply'
  | 'post_care'
  | 'birthday'
  | 'custom';

export type AutomationEventType =
  | 'appointment_created'
  | 'appointment_confirmed'
  | 'appointment_upcoming'
  | 'appointment_soon'
  | 'appointment_completed'
  | 'appointment_cancelled'
  | 'appointment_no_show'
  | 'post_care'
  | 'patient_birthday'
  | 'custom';

export type AutomationIntervalUnit = 'minutes' | 'hours' | 'days' | 'weeks';

export type AutomationLeadTimeUnit = 'minutes' | 'hours' | 'days';

export type AutomationScheduleMode = 'relative' | 'fixed_time';

export type AutomationWeekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export type AutomationOutsideWindowPolicy = 'next_allowed_window' | 'skip';

export type AutomationExecutionStatus =
  | 'pending'
  | 'processing'
  | 'sent'
  | 'delivered'
  | 'failed'
  | 'cancelled'
  | 'skipped';

export interface AutomationSmartRules {
  requireValidPhone: boolean;
  skipCancelledAppointments: boolean;
  stopOnAppointmentCancel: boolean;
  stopOnAppointmentConfirm: boolean;
  respectAppointmentStatus: boolean;
  respectOriginBranch: boolean;
  respectOrganizationIsolation: boolean;
  minIntervalMinutesPerPatient: number;
  dailyLimitPerPatient: number;
  retryOnFailure: boolean;
  maxRetries: number;
  preventDuplicates: boolean;
  autoReplyKeyword?: string;
}

export interface AutomationStepDefinition {
  stepNumber: number;
  offsetMinutes: number;
  label: string;
}

export interface WhatsAppAutomationTrigger {
  id: string;
  organizationId: string;
  clinicId?: string;
  branchId?: string | null; // null ou undefined = todas as filiais
  triggerCode?: string;
  name: string;
  description: string;
  category: AutomationTriggerCategory;
  eventType: AutomationEventType;
  templateId: string;
  templateName?: string;
  templateCategory?: MessageTemplate['category'];
  status: AutomationTriggerStatus;
  totalSends: number;
  intervalValue: number;
  intervalUnit: AutomationIntervalUnit;
  maxDurationDays: number;
  scheduleMode: AutomationScheduleMode;
  leadTimeValue: number;
  leadTimeUnit: AutomationLeadTimeUnit;
  preferredSendTime: string; // HH:mm
  allowedDays: AutomationWeekday[];
  windowStart: string; // HH:mm
  windowEnd: string; // HH:mm
  timezone: string; // America/Sao_Paulo
  outsideWindowPolicy: AutomationOutsideWindowPolicy;
  smartRules: AutomationSmartRules;
  stepSchedule?: AutomationStepDefinition[];
  nextRunEstimate?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationExecutionRecord {
  id: string;
  organizationId: string;
  branchId?: string | null;
  branchName?: string;
  triggerId: string;
  triggerName?: string;
  patientId?: string | null;
  patientName: string;
  patientPhone: string;
  appointmentId?: string | null;
  appointmentLabel?: string;
  stepNumber: number;
  totalSteps?: number;
  scheduledFor: string;
  executedAt?: string;
  status: AutomationExecutionStatus;
  renderedMessage?: string;
  externalMessageId?: string;
  attemptCount: number;
  maxAttempts: number;
  errorMessage?: string;
  eventType?: AutomationEventType;
  sourceEventRef?: string;
  lastAttemptAt?: string;
  nextAttemptAt?: string;
  providerStatusCode?: number;
  providerErrorCode?: string;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface MessageLog {
  id: string;
  organizationId: string;
  branchId?: string;
  patientId?: string;
  appointmentId?: string;
  patientName: string;
  recipientPhone: string;
  channel: 'whatsapp' | 'email' | 'sms';
  direction: 'outbound' | 'inbound';
  content: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  externalMessageId?: string;
  sentAt: string;
}

export type FinancialTransactionType = 'receivable' | 'payable';

export type FinancialOriginType = 'appointment' | 'treatment' | 'manual' | 'expense';

export type FinancialPaymentMethod =
  | 'pix'
  | 'credit_card'
  | 'debit_card'
  | 'cash'
  | 'transfer'
  | 'boleto';

export type FinancialComputedStatus = 'pending' | 'paid' | 'overdue' | 'cancelled';

export interface FinancialCategory {
  id: string;
  organizationId: string;
  name: string;
  normalizedName: string;
  categoryType: FinancialTransactionType;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface FinancialTransaction {
  id: string;
  organizationId: string;
  branchId: string;
  branchName: string;
  categoryId?: string;
  categoryName?: string;
  originType?: FinancialOriginType;
  patientId?: string;
  patientName?: string;
  appointmentId?: string;
  medicalRecordId?: string;
  professionalId?: string;
  professionalName?: string;
  serviceId?: string;
  treatmentName?: string;
  supplierName?: string;
  description: string;
  amount: number;
  type: FinancialTransactionType;
  paymentMethod: FinancialPaymentMethod;
  installments: number;
  status: 'paid' | 'pending' | 'cancelled';
  issueDate: string; // YYYY-MM-DD (America/Sao_Paulo)
  dueDate: string; // YYYY-MM-DD (America/Sao_Paulo)
  paymentDate?: string; // YYYY-MM-DD (America/Sao_Paulo)
  paidAt?: string;
  receiptNumber?: string;
  notes?: string;
  idempotencyKey?: string;
  cancelledAt?: string;
  cancellationReason?: string;
  createdAt: string;
  updatedAt?: string;
}

export type WebsiteSectionKey =
  | 'hero'
  | 'about'
  | 'highlights'
  | 'treatments'
  | 'practiceAreas'
  | 'team'
  | 'contact'
  | 'footer';

export interface WebsiteNavLinkConfig {
  id: string;
  label: string;
  targetSection: WebsiteSectionKey;
  enabled: boolean;
}

export interface WebsiteThemeConfig {
  paletteName: ColorPalette;
  accentColor?: string;
  headerStyle?: 'light' | 'dark' | 'transparent';
  fontPairing?: 'clinical-sans' | 'editorial-serif' | 'modern-geometric';
  heroAlignment?: 'left' | 'center';
}

export interface WebsiteHeaderConfig {
  showClinicName: boolean;
  showLogo: boolean;
  ctaLabel: string;
  showPatientPortalButton: boolean;
  customLogoUrl?: string;
  navLinks: WebsiteNavLinkConfig[];
}

export interface WebsiteHeroConfig {
  eyebrow: string;
  headline: string;
  subheadline: string;
  primaryCtaLabel: string;
  secondaryCtaLabel: string;
  bannerImageUrl?: string;
  overlayOpacity?: number;
  showLocationBadge?: boolean;
}

export interface WebsiteHighlightItem {
  id: string;
  title: string;
  description: string;
  icon: 'stethoscope' | 'activity' | 'shield' | 'sparkles' | 'heart' | 'calendar';
  imageUrl?: string;
}

export interface WebsiteAboutConfig {
  eyebrow: string;
  title: string;
  description: string;
  ethicalTitle: string;
  ethicalText: string;
  imageUrl?: string;
  highlights: WebsiteHighlightItem[];
}

export interface WebsiteTreatmentItem {
  id: string;
  title: string;
  description: string;
  durationLabel?: string;
  tag?: string;
  imageUrl?: string;
  enabled: boolean;
}

export interface WebsiteTreatmentsConfig {
  eyebrow: string;
  title: string;
  subtitle: string;
  mode: 'services_and_custom' | 'custom_only';
  items: WebsiteTreatmentItem[];
}

export interface WebsitePracticeAreaItem {
  id: string;
  title: string;
  description: string;
  highlight?: string;
  enabled: boolean;
}

export interface WebsitePracticeAreasConfig {
  eyebrow: string;
  title: string;
  subtitle: string;
  items: WebsitePracticeAreaItem[];
}

export interface WebsiteTeamMemberConfig {
  id: string;
  linkedProfessionalId?: string;
  fullName: string;
  roleTitle?: string;
  councilNumber?: string;
  specialty?: string;
  bio: string;
  photoUrl?: string;
  enabled: boolean;
  order: number;
}

export interface WebsiteTeamConfig {
  eyebrow: string;
  title: string;
  subtitle: string;
  displayMode: 'directory_and_custom' | 'custom_only';
  members: WebsiteTeamMemberConfig[];
}

export interface WebsiteSocialLinks {
  instagram?: string;
  facebook?: string;
  linkedin?: string;
  youtube?: string;
  tiktok?: string;
  website?: string;
}

export interface WebsiteContactConfig {
  eyebrow: string;
  title: string;
  subtitle: string;
  phone: string;
  whatsapp: string;
  email: string;
  scheduleNote?: string;
  addressNote?: string;
  showBranchesMapLink?: boolean;
  socialLinks?: WebsiteSocialLinks;
}

export interface WebsiteFooterConfig {
  legalName: string;
  documentNumber?: string;
  technicalResponsible?: string;
  cnaeNote?: string;
  extraNote?: string;
  copyrightText?: string;
}

export interface WebsiteSeoConfig {
  title: string;
  metaDescription: string;
  keywords?: string;
  faviconUrl?: string;
  ogImageUrl?: string;
  canonicalDomain?: string;
  robotsIndex: boolean;
}

export interface WebsiteSectionOrderItem {
  key: WebsiteSectionKey;
  label: string;
  enabled: boolean;
  order: number;
}

export interface WebsiteTemplateConfig {
  version: number;
  theme: WebsiteThemeConfig;
  header: WebsiteHeaderConfig;
  hero: WebsiteHeroConfig;
  about: WebsiteAboutConfig;
  treatments: WebsiteTreatmentsConfig;
  practiceAreas: WebsitePracticeAreasConfig;
  team: WebsiteTeamConfig;
  contact: WebsiteContactConfig;
  footer: WebsiteFooterConfig;
  seo: WebsiteSeoConfig;
  sections: WebsiteSectionOrderItem[];
}

export interface WebsiteConfig {
  id: string;
  organizationId: string;
  clinicId: string;
  slug: string;
  subdomain?: string;
  customDomain?: string;
  primaryDomainMode?: 'subdomain' | 'custom_domain';
  title: string;
  tagline: string;
  paletteName: ColorPalette;
  heroHeadline: string;
  heroSubheadline: string;
  aboutText: string;
  medicalApproach: string;
  onlineBookingEnabled: boolean;
  contactPhone: string;
  contactWhatsapp: string;
  contactEmail: string;
  isPublished: boolean;
  draftConfig?: WebsiteTemplateConfig;
  publishedConfig?: WebsiteTemplateConfig;
  seoConfig?: WebsiteSeoConfig;
  themeConfig?: WebsiteThemeConfig;
  publishedAt?: string;
  unpublishedAt?: string;
  draftVersion?: number;
  publishedVersion?: number;
  updatedAt?: string;
}

export interface AuditLog {
  id: string;
  organizationId: string;
  userId: string;
  userName: string;
  userRole: string;
  action: string;
  entity: string;
  entityId?: string;
  details: string;
  timestamp: string;
}

export type DomainType =
  | 'clinic_app'
  | 'clinic_website'
  | 'clinic_booking'
  | 'app'
  | 'website'
  | 'booking'
  | 'subdomain'
  | 'custom_website';

export type AppEnvironmentMode =
  | 'SAAS_LANDING'     // nexclin.com.br
  | 'SAAS_ADMIN'       // admin.nexclin.com.br
  | 'CENTRAL_DE_AJUDA' // ajuda.nexclin.com.br
  | 'CLINIC_APP'       // app.nexclin.com.br or app.drnewtonmureb.com.br
  | 'CLINIC_WEBSITE'   // {slug}.nexclin.com.br or custom verified website domain
  | 'CLINIC_BOOKING'   // agenda.drnewtonmureb.com.br
  | 'SITE_UNAVAILABLE'; // unknown, unverified, disabled, or unpublished clinic domain

export type DnsStatus = 'pending' | 'dns_configured' | 'propagating' | 'verified' | 'error';

export type SslStatus = 'pending' | 'provisioning' | 'active' | 'error';

export type CustomDomainLifecycleStatus =
  | 'NOT_CONFIGURED'
  | 'PENDING_VALIDATION'
  | 'AWAITING_DNS'
  | 'DOMAIN_VALIDATED'
  | 'AWAITING_SSL'
  | 'ACTIVE'
  | 'CONFIG_ERROR'
  | 'DISABLED';

export interface ClinicDomain {
  id: string;
  organizationId: string;
  clinicId: string;
  clinicName?: string;
  domain: string;
  domainType: DomainType;
  isVerified: boolean;
  isActive: boolean;
  verificationToken: string;
  dnsStatus: DnsStatus;
  sslStatus: SslStatus;
  lifecycleStatus?: CustomDomainLifecycleStatus;
  isPrimary?: boolean;
  isSubdomain?: boolean;
  txtRecordHost?: string;
  dnsRecordsSnapshot?: Record<string, unknown>;
  lastError?: string;
  expectedCname: string;
  verifiedAt?: string;
  lastDnsCheckAt?: string;
  sslCheckedAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export type UnknownDomainReason =
  | 'DOMAIN_NOT_FOUND'
  | 'DOMAIN_NOT_VERIFIED'
  | 'DOMAIN_DISABLED'
  | 'SITE_UNPUBLISHED'
  | 'ORGANIZATION_INACTIVE'
  | 'RESERVED_HOST';

export interface ResolvedTenantContext {
  resolved: boolean;
  mode: AppEnvironmentMode;
  environment: 'app' | 'website' | 'booking' | 'saas_root' | 'help_center' | 'unavailable';
  domain?: ClinicDomain;
  organizationId?: string;
  clinicId?: string;
  subdomainSlug?: string;
  hostname?: string;
  unknownReason?: UnknownDomainReason;
  isSimulation?: boolean;
  impersonatingClinicId?: string;
}

export type AttendanceCallStatus =
  | 'aguardando'
  | 'chamado'
  | 'em_andamento'
  | 'concluido'
  | 'cancelado';

export type AttendanceOrigin = 'manual' | 'automatic';

export type AttendanceCallEventType =
  | 'called'
  | 'recalled'
  | 'started_manual'
  | 'started_auto'
  | 'completed_manual'
  | 'completed_auto'
  | 'cancelled';

export type PatientNameDisplayMode = 'full' | 'first_last' | 'initials';

export interface AttendanceCallRecord {
  id: string;
  organizationId: string;
  branchId: string;
  appointmentId: string;
  patientId: string;
  professionalId: string;
  roomId?: string;
  serviceId?: string;
  patientName: string;
  professionalName: string;
  roomName: string;
  procedureName: string;
  attendanceDate: string; // YYYY-MM-DD (America/Sao_Paulo)
  status: AttendanceCallStatus;
  calledAt?: string;
  startedAt?: string;
  endedAt?: string;
  durationSeconds?: number;
  startOrigin?: AttendanceOrigin;
  endOrigin?: AttendanceOrigin;
  autoEndReason?: string;
  callCount: number;
  autoStartDelaySeconds: number;
  lastCalledBy?: string;
  startedBy?: string;
  endedBy?: string;
  cancelledBy?: string;
  cancellationReason?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AttendanceCallEvent {
  id: string;
  organizationId: string;
  branchId: string;
  attendanceCallId: string;
  appointmentId: string;
  patientId: string;
  professionalId: string;
  roomId?: string;
  patientName: string;
  professionalName: string;
  roomName: string;
  procedureName: string;
  eventType: AttendanceCallEventType;
  actorUserProfileId?: string;
  actorName?: string;
  notes?: string;
  createdAt: string;
}

export interface CallPanelSettings {
  id?: string;
  organizationId: string;
  branchId?: string | null;
  defaultProfessionalId?: string;
  defaultRoomId?: string;
  physicianDisplayLabel?: string;
  soundEnabled: boolean;
  voiceEnabled: boolean;
  chimeVolume: number; // 0..1
  autoStartDelaySeconds: number; // default 120
  patientNameDisplayMode: PatientNameDisplayMode;
  updatedAt?: string;
}

export type GoogleCalendarConnectionStatus =
  | 'disconnected'
  | 'pending_oauth'
  | 'connected'
  | 'error'
  | 'revoked';

export type GoogleCalendarOAuthStatus =
  | 'pending'
  | 'authorized'
  | 'expired'
  | 'revoked'
  | 'error';

export type ProfessionalGoogleCalendarSyncStatus =
  | 'synced'
  | 'pending'
  | 'missing_external'
  | 'error'
  | 'inactive_professional';

export interface GoogleCalendarIntegration {
  id: string;
  organizationId: string;
  googleAccountEmail?: string;
  connectionStatus: GoogleCalendarConnectionStatus;
  oauthStatus: GoogleCalendarOAuthStatus;
  scopes: string[];
  connectedAt?: string;
  connectedByUserId?: string;
  connectedByProfileId?: string;
  connectedByEmail?: string;
  lastSyncAt?: string;
  lastTestedAt?: string;
  lastError?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProfessionalGoogleCalendar {
  id: string;
  organizationId: string;
  professionalId: string;
  branchId?: string | null;
  googleAccountEmail: string;
  calendarId: string;
  calendarName: string;
  calendarTimezone: string;
  isPrimaryCalendar: boolean;
  isProtectedMapping: boolean;
  syncStatus: ProfessionalGoogleCalendarSyncStatus;
  lastSyncAt?: string;
  lastTestedAt?: string;
  lastError?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface GoogleCalendarSyncLog {
  id: string;
  organizationId: string;
  professionalId?: string;
  appointmentId?: string;
  action: string;
  status: 'success' | 'warning' | 'error' | 'skipped';
  details?: Record<string, unknown>;
  errorMessage?: string;
  actorEmail?: string;
  createdAt: string;
}

export interface GoogleAccountCalendarSummary {
  id: string;
  summary: string;
  timeZone?: string;
  primary?: boolean;
  accessRole?: string;
}

