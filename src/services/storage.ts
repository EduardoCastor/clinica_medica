import {
  Plan,
  Organization,
  Clinic,
  Branch,
  Room,
  UserProfile,
  Specialty,
  ProfessionalSpecialtyLink,
  Professional,
  Service,
  Patient,
  Appointment,
  WaitlistEntry,
  MedicalRecordEntry,
  MessageTemplate,
  MessageLog,
  FinancialTransaction,
  WebsiteConfig,
  AuditLog,
  AppointmentStatus,
  ColorPalette,
  ClinicDomain,
  Prescription,
  MedicalCertificate,
  LabOrder,
  ExamResult,
  MedicalRecordAddendum,
  MedicalDocument,
  PatientAnamnesisEntry,
  AnthropometricMeasurement,
  SaasPlan,
  WhatsAppAutomationTrigger,
  AutomationExecutionRecord,
  AutomationTriggerStatus,
  AutomationTriggerSettings,
  UserRole,
  RolePermissionTemplate,
} from '../types';
import { DEFAULT_ROLE_PERMISSIONS } from './rbacConfig';
import { sortPatientsAlphabetically } from './patientFormatting';

import {
  INITIAL_PLANS,
  INITIAL_ORGANIZATION,
  INITIAL_CLINIC,
  INITIAL_BRANCHES,
  INITIAL_ROOMS,
  INITIAL_SPECIALTIES,
  INITIAL_PROFESSIONALS,
  INITIAL_SERVICES,
  INITIAL_USERS,
  INITIAL_PATIENTS,
  INITIAL_APPOINTMENTS,
  INITIAL_WAITLIST,
  INITIAL_MEDICAL_RECORDS,
  INITIAL_TEMPLATES,
  INITIAL_MESSAGES,
  INITIAL_FINANCIAL,
  INITIAL_WEBSITE,
  INITIAL_AUDIT_LOGS,
  INITIAL_CLINIC_DOMAINS,
  INITIAL_PRESCRIPTIONS,
  INITIAL_CERTIFICATES,
  INITIAL_LAB_ORDERS,
  INITIAL_EXAM_RESULTS,
  INITIAL_AUTOMATION_TRIGGERS,
  INITIAL_AUTOMATION_EXECUTIONS
} from './mockData';
import { getSupabase } from './supabaseClient';
import { calculatePlanCyclePricing, sortPlansByCommercialOrder } from './saasCommercialUtils';
import { mapDbOrgRowToOrganization, mapDbPlanRowToPlan } from './saasCloudService';
import {
  mapDbClinicDomainRow,
  normalizeWebsiteSubdomainSlug,
  isReservedNexclinSubdomain,
  resolveClinicWebsiteByHostname,
} from './websiteTemplateService';
import { mapDbSpecialtyRow } from './specialtiesCloudService';

const STORAGE_KEYS = {
  PLANS: 'medsync_saas_plans',
  LEGACY_PLANS: 'medsync_plans',
  ORGANIZATION: 'medsync_org',
  CLINIC: 'medsync_clinic',
  BRANCHES: 'medsync_branches',
  ROOMS: 'medsync_rooms',
  SPECIALTIES: 'medsync_specialties',
  PROFESSIONALS: 'medsync_professionals',
  SERVICES: 'medsync_services',
  USERS: 'medsync_users',
  PATIENTS: 'medsync_patients',
  APPOINTMENTS: 'medsync_appointments',
  WAITLIST: 'medsync_waitlist',
  MEDICAL_RECORDS: 'medsync_records',
  PRESCRIPTIONS: 'medsync_prescriptions',
  CERTIFICATES: 'medsync_certificates',
  LAB_ORDERS: 'medsync_lab_orders',
  EXAM_RESULTS: 'medsync_exam_results',
  MEDICAL_DOCUMENTS: 'medsync_medical_documents',
  ANAMNESIS_RECORDS: 'medsync_anamnesis_records',
  ANTHROPOMETRY_MEASUREMENTS: 'medsync_anthropometry_measurements',
  TEMPLATES: 'medsync_templates',
  MESSAGES: 'medsync_messages',
  AUTOMATION_TRIGGERS: 'medsync_whatsapp_triggers',
  AUTOMATION_EXECUTIONS: 'medsync_whatsapp_executions',
  FINANCIAL: 'medsync_financial',
  WEBSITE: 'medsync_website',
  AUDIT_LOGS: 'medsync_audit',
  CLINIC_DOMAINS: 'medsync_clinic_domains',
  ACTIVE_BRANCH_ID: 'medsync_active_branch',
  ACTIVE_USER_ID: 'medsync_active_user',
  ROLE_PERMISSIONS: 'medsync_role_permissions',
  DATA_VERSION: 'medsync_data_version',
};

export const MEDSYNC_DATA_VERSION = '2026.11.30-multi-tenant-isolation-v1';

export const NEUTRAL_ORGANIZATION: Organization = {
  id: '',
  name: 'Clínica Médica',
  slug: '',
  planId: 'trial',
  status: 'trial',
  licenseStatus: 'TESTE_ATIVO',
  billingCycle: 'trial',
  trialEndsAt: '',
  subscriptionRenewsAt: '',
  createdAt: '',
};

export const NEUTRAL_CLINIC: Clinic = {
  id: '',
  organizationId: '',
  legalName: '',
  tradeName: '',
  documentNumber: '',
  municipalRegistration: '',
  email: '',
  phone: '',
  whatsapp: '',
  logoUrl: '',
  primaryColor: '#0369a1',
  institutionalBio: '',
  n8nWebhookDisponibilidade: '',
  n8nWebhookAgendamento: '',
  n8nWebhookMegaapiInbound: '',
  automationTriggers: {
    immediateConfirmation: true,
    confirmation48h: true,
    reminder24h: true,
    autoReplyConfirm: true,
    postCare: true,
  },
  megaapiInstanceUrl: '',
  megaapiInstanceKey: '',
  megaapiToken: '',
  createdAt: '',
};

export const NEUTRAL_WEBSITE: WebsiteConfig = {
  id: '',
  organizationId: '',
  clinicId: '',
  slug: '',
  customDomain: '',
  title: 'Clínica Médica',
  tagline: 'Atendimento médico e cuidado personalizado.',
  paletteName: 'azul-clinico',
  heroHeadline: 'Cuidado médico integrado com atendimento humanizado.',
  heroSubheadline: 'Agende sua consulta e acompanhe seu atendimento com praticidade e segurança.',
  aboutText: '',
  medicalApproach:
    'Atendimento médico pautado pela ética profissional, diretrizes do CFM e proteção integral dos dados do paciente (LGPD).',
  onlineBookingEnabled: true,
  contactPhone: '',
  contactWhatsapp: '',
  contactEmail: '',
  isPublished: false,
};

function hasCloudBackend(): boolean {
  return Boolean(getSupabase());
}

const isUuidString = (val?: string | null): val is string =>
  Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim()));

function getCachedOrganizationId(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ORGANIZATION);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { id?: string } | null;
    return parsed?.id ? String(parsed.id) : undefined;
  } catch {
    return undefined;
  }
}

function purgeCrossTenantCachedData(preserveKeys: string[] = []): void {
  if (typeof window === 'undefined') return;
  const preserveSet = new Set(preserveKeys);
  OPERATIONAL_STORAGE_KEYS.forEach((key) => {
    if (!preserveSet.has(key)) {
      localStorage.removeItem(key);
    }
  });
  TENANT_STRUCTURAL_KEYS.forEach((key) => {
    if (!preserveSet.has(key)) {
      localStorage.removeItem(key);
    }
  });
  localStorage.removeItem(STORAGE_KEYS.ACTIVE_BRANCH_ID);
  localStorage.removeItem(STORAGE_KEYS.ACTIVE_USER_ID);
}

function filterByOrganizationScope<T extends { organizationId?: string }>(
  items: T[],
  explicitOrgId?: string
): T[] {
  if (explicitOrgId !== undefined) {
    const trimmed = explicitOrgId.trim();
    if (!trimmed) return [];
    if (trimmed === 'all') return items;
    return items.filter((item) => item.organizationId === trimmed);
  }
  if (hasCloudBackend()) {
    const cachedOrgId = getCachedOrganizationId()?.trim();
    if (isUuidString(cachedOrgId)) {
      return items.filter((item) => item.organizationId === cachedOrgId);
    }
    return [];
  }
  return items;
}

const TENANT_STRUCTURAL_KEYS: string[] = [
  STORAGE_KEYS.ORGANIZATION,
  STORAGE_KEYS.CLINIC,
  STORAGE_KEYS.BRANCHES,
  STORAGE_KEYS.ROOMS,
  STORAGE_KEYS.SPECIALTIES,
  STORAGE_KEYS.PROFESSIONALS,
  STORAGE_KEYS.SERVICES,
  STORAGE_KEYS.USERS,
  STORAGE_KEYS.TEMPLATES,
  STORAGE_KEYS.WEBSITE,
  STORAGE_KEYS.ROLE_PERMISSIONS,
  STORAGE_KEYS.CLINIC_DOMAINS,
];

const OPERATIONAL_STORAGE_KEYS = new Set<string>([
  STORAGE_KEYS.PATIENTS,
  STORAGE_KEYS.APPOINTMENTS,
  STORAGE_KEYS.WAITLIST,
  STORAGE_KEYS.MEDICAL_RECORDS,
  STORAGE_KEYS.PRESCRIPTIONS,
  STORAGE_KEYS.CERTIFICATES,
  STORAGE_KEYS.LAB_ORDERS,
  STORAGE_KEYS.EXAM_RESULTS,
  STORAGE_KEYS.MEDICAL_DOCUMENTS,
  STORAGE_KEYS.ANAMNESIS_RECORDS,
  STORAGE_KEYS.ANTHROPOMETRY_MEASUREMENTS,
  STORAGE_KEYS.FINANCIAL,
  STORAGE_KEYS.AUDIT_LOGS,
  STORAGE_KEYS.MESSAGES,
  STORAGE_KEYS.AUTOMATION_EXECUTIONS,
]);

const SEEDED_DEMO_IDS = new Set<string>([
  ...INITIAL_PATIENTS.map((p) => p.id),
  ...INITIAL_APPOINTMENTS.map((a) => a.id),
  ...INITIAL_WAITLIST.map((w) => w.id),
  ...INITIAL_MEDICAL_RECORDS.map((r) => r.id),
  ...INITIAL_PRESCRIPTIONS.map((p) => p.id),
  ...INITIAL_CERTIFICATES.map((c) => c.id),
  ...INITIAL_LAB_ORDERS.map((l) => l.id),
  ...INITIAL_EXAM_RESULTS.map((e) => e.id),
  ...INITIAL_FINANCIAL.map((f) => f.id),
  ...INITIAL_AUDIT_LOGS.map((a) => a.id),
  ...INITIAL_MESSAGES.map((m) => m.id),
  ...INITIAL_AUTOMATION_EXECUTIONS.map((x) => x.id),
]);

function stripSeededDemoItemsFromStorageKey(storageKey: string): void {
  if (typeof window === 'undefined') return;
  const raw = localStorage.getItem(storageKey);
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    const cleaned = parsed.filter(
      (item: unknown) =>
        item &&
        typeof item === 'object' &&
        !SEEDED_DEMO_IDS.has(String((item as Record<string, unknown>).id || ''))
    );
    localStorage.setItem(storageKey, JSON.stringify(cleaned));
  } catch {
    localStorage.removeItem(storageKey);
  }
}

let migrationChecked = false;

export function runDataMigrationIfNeeded(): void {
  if (typeof window === 'undefined' || migrationChecked) return;
  migrationChecked = true;

  try {
    const hasCloud = Boolean(getSupabase());
    const currentVersion = localStorage.getItem(STORAGE_KEYS.DATA_VERSION);
    const rawClinic = localStorage.getItem(STORAGE_KEYS.CLINIC);
    const rawProfessionals = localStorage.getItem(STORAGE_KEYS.PROFESSIONALS);
    const rawBranches = localStorage.getItem(STORAGE_KEYS.BRANCHES);

    const hasLegacyClinic =
      Boolean(rawClinic) &&
      (rawClinic!.includes('42.891.304') ||
        rawClinic!.includes('00.000.000') ||
        rawClinic!.includes('Mureb & Associados'));

    const hasLegacyProfessional =
      Boolean(rawProfessionals) &&
      (rawProfessionals!.includes('Rodrigo Viana') ||
        rawProfessionals!.includes('prof_rodrigo') ||
        rawProfessionals!.includes('84.320/SP'));

    const hasLegacyBranches =
      Boolean(rawBranches) &&
      (rawBranches!.includes('branch_sp_jardins') ||
        rawBranches!.includes('branch_rj_ipanema') ||
        rawBranches!.includes('Bela Cintra'));

    const needsLegacyReset =
      hasLegacyClinic ||
      hasLegacyProfessional ||
      hasLegacyBranches ||
      !currentVersion;

    // Purga definitiva de registros demo/mock e identidade fixa quando conectado ao Supabase
    if (hasCloud && currentVersion !== MEDSYNC_DATA_VERSION) {
      OPERATIONAL_STORAGE_KEYS.forEach((key) => {
        stripSeededDemoItemsFromStorageKey(key);
      });
      // Remove eventual cache residual da clínica padrão gravado antes da autenticação multi-tenant
      TENANT_STRUCTURAL_KEYS.forEach((key) => {
        localStorage.removeItem(key);
      });
      localStorage.removeItem(STORAGE_KEYS.ACTIVE_BRANCH_ID);
      localStorage.removeItem(STORAGE_KEYS.ACTIVE_USER_ID);
      localStorage.setItem(STORAGE_KEYS.DATA_VERSION, MEDSYNC_DATA_VERSION);
      return;
    }

    if (hasCloud) {
      return;
    }

    if (!needsLegacyReset && currentVersion !== MEDSYNC_DATA_VERSION) {
      if (rawClinic) {
        try {
          const parsedClinic = JSON.parse(rawClinic) as Clinic;
          const updatedClinic: Clinic = {
            ...parsedClinic,
            n8nWebhookDisponibilidade:
              parsedClinic.n8nWebhookDisponibilidade || INITIAL_CLINIC.n8nWebhookDisponibilidade,
            n8nWebhookAgendamento:
              parsedClinic.n8nWebhookAgendamento || INITIAL_CLINIC.n8nWebhookAgendamento,
          };
          localStorage.setItem(STORAGE_KEYS.CLINIC, JSON.stringify(updatedClinic));
        } catch {
          localStorage.setItem(STORAGE_KEYS.CLINIC, JSON.stringify(INITIAL_CLINIC));
        }
      }

      const rawDomains = localStorage.getItem(STORAGE_KEYS.CLINIC_DOMAINS);
      if (rawDomains) {
        try {
          const parsedDomains = JSON.parse(rawDomains) as ClinicDomain[];
          const hasBooking = parsedDomains.some(
            d => d.domain === 'agenda.drnewtonmureb.com.br' || d.domainType === 'clinic_booking' || d.domainType === 'booking'
          );
          if (!hasBooking) {
            const bookingSeed = INITIAL_CLINIC_DOMAINS.find(d => d.id === 'dom_mureb_booking');
            if (bookingSeed) {
              parsedDomains.push(bookingSeed);
              localStorage.setItem(STORAGE_KEYS.CLINIC_DOMAINS, JSON.stringify(parsedDomains));
            }
          }
        } catch {
          localStorage.setItem(STORAGE_KEYS.CLINIC_DOMAINS, JSON.stringify(INITIAL_CLINIC_DOMAINS));
        }
      }

      const rawUsers = localStorage.getItem(STORAGE_KEYS.USERS);
      if (rawUsers) {
        try {
          const parsedUsers = JSON.parse(rawUsers) as UserProfile[];
          let changed = false;
          const migratedUsers = parsedUsers.map((u) => {
            const lowerEmail = (u.email || '').toLowerCase();
            if (
              u.id === 'usr_superadmin' &&
              (lowerEmail === 'admin@medsync.io' ||
                lowerEmail === 'admin@drnewtonmureb.com.br' ||
                lowerEmail === 'beaverstraining@gmail.com.br' ||
                u.organizationId)
            ) {
              changed = true;
              return {
                ...u,
                organizationId: '',
                fullName: 'Beaver Soluções em Tecnologia (Super Admin)',
                email: 'beaverstraining@gmail.com',
                role: 'super_admin' as const,
              };
            }
            if (u.id === 'usr_admin_clinic' && lowerEmail === 'gestao@drnewtonmureb.com.br') {
              changed = true;
              return {
                ...u,
                organizationId: u.organizationId || 'org_mureb_01',
                fullName: 'Dr. Newton Mureb (Admin Clínica)',
                email: 'admin@drnewtonmureb.com.br',
                role: 'clinic_admin' as const,
              };
            }
            return u;
          });
          if (changed) {
            localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(migratedUsers));
          }
        } catch {
          localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(INITIAL_USERS));
        }
      }

      localStorage.setItem(STORAGE_KEYS.DATA_VERSION, MEDSYNC_DATA_VERSION);
      return;
    }

    if (!needsLegacyReset) return;

    // Ambiente local offline/simulação sem Supabase
    localStorage.setItem(STORAGE_KEYS.ORGANIZATION, JSON.stringify(INITIAL_ORGANIZATION));
    localStorage.setItem(STORAGE_KEYS.CLINIC, JSON.stringify(INITIAL_CLINIC));
    localStorage.setItem(STORAGE_KEYS.BRANCHES, JSON.stringify(INITIAL_BRANCHES));
    localStorage.setItem(STORAGE_KEYS.ROOMS, JSON.stringify(INITIAL_ROOMS));
    localStorage.setItem(STORAGE_KEYS.SPECIALTIES, JSON.stringify(INITIAL_SPECIALTIES));
    localStorage.setItem(STORAGE_KEYS.PROFESSIONALS, JSON.stringify(INITIAL_PROFESSIONALS));
    localStorage.setItem(STORAGE_KEYS.SERVICES, JSON.stringify(INITIAL_SERVICES));
    localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(INITIAL_USERS));
    localStorage.setItem(STORAGE_KEYS.TEMPLATES, JSON.stringify(INITIAL_TEMPLATES));
    localStorage.setItem(STORAGE_KEYS.WEBSITE, JSON.stringify(INITIAL_WEBSITE));
    localStorage.setItem(STORAGE_KEYS.CLINIC_DOMAINS, JSON.stringify(INITIAL_CLINIC_DOMAINS));

    localStorage.setItem(STORAGE_KEYS.PATIENTS, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.APPOINTMENTS, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.WAITLIST, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.MEDICAL_RECORDS, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.PRESCRIPTIONS, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.CERTIFICATES, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.LAB_ORDERS, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.EXAM_RESULTS, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.MEDICAL_DOCUMENTS, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.MESSAGES, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.AUTOMATION_EXECUTIONS, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.FINANCIAL, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.AUDIT_LOGS, JSON.stringify([]));

    localStorage.setItem(
      STORAGE_KEYS.AUTOMATION_TRIGGERS,
      JSON.stringify(INITIAL_AUTOMATION_TRIGGERS)
    );

    const activeBranch = localStorage.getItem(STORAGE_KEYS.ACTIVE_BRANCH_ID);
    if (activeBranch === 'branch_sp_jardins' || activeBranch === 'branch_rj_ipanema') {
      localStorage.setItem(STORAGE_KEYS.ACTIVE_BRANCH_ID, 'all');
    }
    const activeUser = localStorage.getItem(STORAGE_KEYS.ACTIVE_USER_ID);
    if (activeUser === 'usr_physio_rodrigo') {
      localStorage.removeItem(STORAGE_KEYS.ACTIVE_USER_ID);
    }

    localStorage.setItem(STORAGE_KEYS.DATA_VERSION, MEDSYNC_DATA_VERSION);
  } catch (err) {
    console.warn('Erro ao migrar cache local NexClin:', err);
  }
}

function getStored<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  runDataMigrationIfNeeded();
  try {
    const data = localStorage.getItem(key);
    if (!data) {
      if (OPERATIONAL_STORAGE_KEYS.has(key)) {
        const emptyList = [] as unknown as T;
        localStorage.setItem(key, JSON.stringify(emptyList));
        return emptyList;
      }
      localStorage.setItem(key, JSON.stringify(fallback));
      return fallback;
    }
    const parsed = JSON.parse(data) as T;
    if (OPERATIONAL_STORAGE_KEYS.has(key) && Array.isArray(parsed) && getSupabase()) {
      return parsed.filter(
        (item: unknown) =>
          !(
            item &&
            typeof item === 'object' &&
            SEEDED_DEMO_IDS.has(String((item as Record<string, unknown>).id || ''))
          )
      ) as unknown as T;
    }
    return parsed;
  } catch (e) {
    console.error(`Error reading key ${key} from localStorage:`, e);
    return OPERATIONAL_STORAGE_KEYS.has(key) ? ([] as unknown as T) : fallback;
  }
}

function setStored<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  runDataMigrationIfNeeded();
  try {
    localStorage.setItem(key, JSON.stringify(value));
    window.dispatchEvent(new Event('medsync_storage_update'));
  } catch (e) {
    console.error(`Error writing key ${key} to localStorage:`, e);
  }
}

let lastPlanSyncError: string | null = null;

export function getLastPlanSyncError(): string | null {
  return lastPlanSyncError;
}

export interface FetchAppointmentsCloudOptions {
  organizationId?: string;
  branchId?: string;
  professionalId?: string;
  limit?: number;
}

export interface CloudAppointmentsSyncResult {
  appointments: Appointment[];
  source: 'supabase' | 'local_fallback';
  error?: string;
  count: number;
}

function mapDbPlanToPlan(row: Record<string, unknown>, localFallback?: Plan): Plan {
  const mapped = mapDbPlanRowToPlan(row);
  return {
    ...mapped,
    id: String(row.id || localFallback?.id || mapped.code),
    name: mapped.name || localFallback?.name || '',
    description: mapped.description || localFallback?.description || '',
    features: mapped.features || localFallback?.features,
  };
}

function buildPlanDbPayload(plan: Plan | SaasPlan) {
  const monthly = Number(plan.priceMonthly) || 0;
  const qCalc = calculatePlanCyclePricing(plan, 'quarterly');
  const yCalc = calculatePlanCyclePricing(plan, 'yearly');
  return {
    code: plan.code,
    name: plan.name,
    description: plan.description || '',
    price_monthly: monthly,
    price_quarterly: qCalc.finalPeriodAmount,
    price_yearly: yCalc.finalPeriodAmount,
    quarterly_discount_percent: qCalc.discountPercent,
    yearly_discount_percent: yCalc.discountPercent,
    display_order: Number(plan.displayOrder ?? (plan.code === 'trial' ? 1 : plan.code === 'basic' ? 2 : 3)),
    trial_days: Number(plan.trialDays) || 0,
    max_branches: Number(plan.maxBranches) || 1,
    max_users: Number(plan.maxUsers) || 1,
    max_patients: Number(plan.maxPatients) || 0,
    has_patient_sharing: Boolean(plan.hasPatientSharing),
    has_whatsapp_automation: Boolean(plan.hasWhatsAppAutomation ?? plan.hasWhatsappAutomation),
    has_custom_website: Boolean(plan.hasCustomWebsite),
    has_financial_module: Boolean(plan.hasFinancialModule),
    has_advanced_reports: Boolean(plan.hasAdvancedReports),
    is_popular: Boolean(plan.isPopular),
    features: Array.isArray(plan.features) ? plan.features : null,
    is_active: plan.isActive !== false,
    updated_at: new Date().toISOString(),
  };
}

function getLocalPlansOnly(): Plan[] {
  if (typeof window === 'undefined') return INITIAL_PLANS;
  let plans: Plan[] | null = null;
  try {
    const rawSaas = localStorage.getItem(STORAGE_KEYS.PLANS);
    if (rawSaas) {
      plans = JSON.parse(rawSaas) as Plan[];
    }
    if (!plans || !Array.isArray(plans) || plans.length === 0) {
      const rawLegacy = localStorage.getItem(STORAGE_KEYS.LEGACY_PLANS);
      if (rawLegacy) {
        plans = JSON.parse(rawLegacy) as Plan[];
      }
    }
  } catch (e) {
    console.warn('Erro ao ler planos do localStorage:', e);
  }

  if (!plans || !Array.isArray(plans) || plans.length === 0) {
    plans = INITIAL_PLANS;
    localStorage.setItem(STORAGE_KEYS.PLANS, JSON.stringify(plans));
    localStorage.setItem(STORAGE_KEYS.LEGACY_PLANS, JSON.stringify(plans));
  }

  return sortPlansByCommercialOrder(plans);
}

export async function syncPlansFromSupabase(): Promise<Plan[]> {
  const localPlans = getLocalPlansOnly();
  const supabase = getSupabase();
  if (!supabase) {
    lastPlanSyncError = 'Supabase não configurado (variáveis VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY ausentes).';
    return localPlans;
  }

  try {
    const { data, error } = await supabase
      .from('plans')
      .select('*')
      .order('display_order', { ascending: true })
      .order('price_monthly', { ascending: true });

    if (error) {
      lastPlanSyncError = `${error.message}${error.details ? ` (${error.details})` : ''}`;
      console.error('Erro ao buscar planos no Supabase:', error);
      return localPlans;
    }

    lastPlanSyncError = null;

    if (data && data.length > 0) {
      const mapped = sortPlansByCommercialOrder(
        data.map((row: Record<string, unknown>) => {
          const localMatch = localPlans.find(p => p.code === String(row.code || '') || p.id === String(row.id || ''));
          return mapDbPlanToPlan(row, localMatch);
        })
      );

      if (typeof window !== 'undefined') {
        const serialized = JSON.stringify(mapped);
        localStorage.setItem(STORAGE_KEYS.PLANS, serialized);
        localStorage.setItem(STORAGE_KEYS.LEGACY_PLANS, serialized);
      }

      return mapped;
    }

    return localPlans;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    lastPlanSyncError = message;
    console.error('Exceção ao sincronizar planos do Supabase:', err);
    return localPlans;
  }
}

export async function updatePlanInSupabase(plan: Plan): Promise<boolean> {
  const qCalc = calculatePlanCyclePricing(plan, 'quarterly');
  const yCalc = calculatePlanCyclePricing(plan, 'yearly');
  const normalizedPlan: Plan = {
    ...plan,
    priceMonthly: Number(plan.priceMonthly) || 0,
    priceQuarterly: qCalc.finalPeriodAmount,
    priceYearly: yCalc.finalPeriodAmount,
    quarterlyDiscountPercent: qCalc.discountPercent,
    yearlyDiscountPercent: yCalc.discountPercent,
    displayOrder: Number(plan.displayOrder ?? (plan.code === 'trial' ? 1 : plan.code === 'basic' ? 2 : 3)),
    trialDays: Number(plan.trialDays) || 0,
    maxBranches: Number(plan.maxBranches) || 1,
    maxUsers: Number(plan.maxUsers) || 1,
    maxPatients: Number(plan.maxPatients) || 0,
    hasWhatsAppAutomation: Boolean(plan.hasWhatsAppAutomation ?? plan.hasWhatsappAutomation),
    hasWhatsappAutomation: Boolean(plan.hasWhatsAppAutomation ?? plan.hasWhatsappAutomation),
    hasCustomWebsite: Boolean(plan.hasCustomWebsite),
    hasFinancialModule: Boolean(plan.hasFinancialModule),
    hasAdvancedReports: Boolean(plan.hasAdvancedReports),
    hasPatientSharing: Boolean(plan.hasPatientSharing),
    isPopular: Boolean(plan.isPopular),
    isActive: plan.isActive !== false,
  };

  // Persist locally immediately
  const list = getLocalPlansOnly();
  const index = list.findIndex(p => p.code === normalizedPlan.code || p.id === normalizedPlan.id);
  if (index >= 0) {
    list[index] = normalizedPlan;
  } else {
    list.push(normalizedPlan);
  }
  if (typeof window !== 'undefined') {
    const serialized = JSON.stringify(list);
    localStorage.setItem(STORAGE_KEYS.PLANS, serialized);
    localStorage.setItem(STORAGE_KEYS.LEGACY_PLANS, serialized);
  }

  const supabase = getSupabase();
  if (!supabase) {
    lastPlanSyncError = 'Supabase não configurado neste ambiente (verifique VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY).';
    return false;
  }

  try {
    const dbPayload = buildPlanDbPayload(normalizedPlan);
    const { data, error } = await supabase
      .from('plans')
      .upsert(dbPayload, { onConflict: 'code' })
      .select();

    if (error) {
      lastPlanSyncError = `${error.message}${error.details ? ` (${error.details})` : ''}${error.hint ? ` — ${error.hint}` : ''}`;
      console.error('Erro ao fazer upsert do plano no Supabase:', error);
      return false;
    }

    if (!data || data.length === 0) {
      lastPlanSyncError = 'Não foi possível confirmar a gravação do plano. Verifique suas permissões de administrador.';
      console.error(lastPlanSyncError);
      return false;
    }

    lastPlanSyncError = null;

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('medsync-plans-updated'));
      window.dispatchEvent(new CustomEvent('medsync-plans-updated', { detail: { plans: list, updatedPlan: normalizedPlan } }));
      window.dispatchEvent(new Event('medsync_storage_update'));
    }

    StorageService.addAuditLog({
      action: 'Atualizou Plano Comercial',
      entity: 'Planos SaaS',
      entityId: String(data[0].id || normalizedPlan.id),
      details: `Plano ${normalizedPlan.name}: R$ ${normalizedPlan.priceMonthly.toFixed(2)}/mês (R$ ${normalizedPlan.priceYearly.toFixed(2)}/ano)`,
    });

    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    lastPlanSyncError = message;
    console.error('Exceção ao atualizar plano no Supabase:', err);
    return false;
  }
}

export const DEFAULT_IMMEDIATE_CONFIRMATION_TEMPLATE =
  'Olá, {{nome_paciente}}! 👋\n\n✅ *Consulta confirmada!*\n\n🩺 *Atendimento:* {{servico}}\n👨‍⚕️ *Profissional:* {{nome_profissional}}\n📅 *Data:* {{data_consulta}}\n⏰ *Horário:* {{horario_consulta}}\n📍 *Local:* {{endereco_filial}}\n\nQualquer dúvida ou necessidade de remarcar, é só nos chamar por aqui! 💚';

export function renderWhatsAppTemplateLocal(
  templateContent: string,
  variables: Record<string, string | null | undefined>
): string {
  const normalizedVars: Record<string, string> = {};
  for (const [k, v] of Object.entries(variables)) {
    normalizedVars[k.trim().toLowerCase()] = String(v ?? '').trim();
  }
  const fullName = normalizedVars.nome_paciente || 'Paciente';
  if (!normalizedVars.primeiro_nome) {
    normalizedVars.primeiro_nome = fullName.split(/\s+/)[0] || fullName;
  }

  return String(templateContent || '').replace(
    /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}|\{\s*([a-zA-Z0-9_]+)\s*\}/g,
    (match, doubleKey?: string, singleKey?: string) => {
      const key = String(doubleKey || singleKey || '').toLowerCase();
      if (Object.prototype.hasOwnProperty.call(normalizedVars, key)) {
        return normalizedVars[key];
      }
      return match;
    }
  );
}

// Storage Service API
export const StorageService = {
  // Reset all data to factory demo state
  resetAll: () => {
    setStored(STORAGE_KEYS.PLANS, INITIAL_PLANS);
    setStored(STORAGE_KEYS.ORGANIZATION, INITIAL_ORGANIZATION);
    setStored(STORAGE_KEYS.CLINIC, INITIAL_CLINIC);
    setStored(STORAGE_KEYS.BRANCHES, INITIAL_BRANCHES);
    setStored(STORAGE_KEYS.ROOMS, INITIAL_ROOMS);
    setStored(STORAGE_KEYS.SPECIALTIES, INITIAL_SPECIALTIES);
    setStored(STORAGE_KEYS.PROFESSIONALS, INITIAL_PROFESSIONALS);
    setStored(STORAGE_KEYS.SERVICES, INITIAL_SERVICES);
    setStored(STORAGE_KEYS.USERS, INITIAL_USERS);
    setStored(STORAGE_KEYS.PATIENTS, []);
    setStored(STORAGE_KEYS.APPOINTMENTS, []);
    setStored(STORAGE_KEYS.WAITLIST, []);
    setStored(STORAGE_KEYS.MEDICAL_RECORDS, []);
    setStored(STORAGE_KEYS.PRESCRIPTIONS, []);
    setStored(STORAGE_KEYS.CERTIFICATES, []);
    setStored(STORAGE_KEYS.LAB_ORDERS, []);
    setStored(STORAGE_KEYS.EXAM_RESULTS, []);
    setStored(STORAGE_KEYS.MEDICAL_DOCUMENTS, []);
    setStored(STORAGE_KEYS.ANAMNESIS_RECORDS, []);
    setStored(STORAGE_KEYS.ANTHROPOMETRY_MEASUREMENTS, []);
    setStored(STORAGE_KEYS.TEMPLATES, INITIAL_TEMPLATES);
    setStored(STORAGE_KEYS.MESSAGES, []);
    setStored(STORAGE_KEYS.AUTOMATION_EXECUTIONS, []);
    setStored(STORAGE_KEYS.FINANCIAL, []);
    setStored(STORAGE_KEYS.WEBSITE, INITIAL_WEBSITE);
    setStored(STORAGE_KEYS.AUDIT_LOGS, []);
    window.dispatchEvent(new Event('medsync_storage_update'));
  },

  // SaaS Plans (Persisted in localStorage & Supabase with real-time events)
  syncPlansFromSupabase,
  updatePlanInSupabase,
  getLastPlanSyncError,

  getPlans: (): Plan[] => {
    return getLocalPlansOnly();
  },

  savePlan: (plan: Plan | SaasPlan): void => {
    void updatePlanInSupabase(plan as Plan);
  },

  updatePlans: (plans: Plan[] | SaasPlan[]): void => {
    if (typeof window !== 'undefined') {
      const serialized = JSON.stringify(plans);
      localStorage.setItem(STORAGE_KEYS.PLANS, serialized);
      localStorage.setItem(STORAGE_KEYS.LEGACY_PLANS, serialized);
    }

    const supabase = getSupabase();
    if (supabase) {
      const payloads = plans.map(p => buildPlanDbPayload(p));
      Promise.resolve(supabase.from('plans').upsert(payloads, { onConflict: 'code' }))
        .then(({ error }) => {
          if (error) {
            console.warn('Erro ao sincronizar lista de planos no Supabase:', error.message);
          }
        })
        .catch(err => console.warn('Erro ao sincronizar lista de planos no Supabase:', err));
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('medsync-plans-updated'));
      window.dispatchEvent(new CustomEvent('medsync-plans-updated', { detail: { plans } }));
      window.dispatchEvent(new Event('medsync_storage_update'));
    }
  },

  // Organization
  getOrganization: (): Organization =>
    getStored<Organization>(
      STORAGE_KEYS.ORGANIZATION,
      hasCloudBackend() ? NEUTRAL_ORGANIZATION : INITIAL_ORGANIZATION
    ),
  updateOrganization: (updates: Partial<Organization>): Organization => {
    const org = { ...StorageService.getOrganization(), ...updates };
    setStored(STORAGE_KEYS.ORGANIZATION, org);
    return org;
  },

  // Clinic (localStorage + Supabase public.clinics)
  getClinic: (): Clinic =>
    getStored<Clinic>(
      STORAGE_KEYS.CLINIC,
      hasCloudBackend() ? NEUTRAL_CLINIC : INITIAL_CLINIC
    ),
  updateClinic: (updates: Partial<Clinic>): Clinic => {
    const clinic = { ...StorageService.getClinic(), ...updates };
    setStored(STORAGE_KEYS.CLINIC, clinic);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('medsync_storage_update'));
    }
    return clinic;
  },
  updateClinicCacheDirect: (clinic: Clinic): void => {
    setStored(STORAGE_KEYS.CLINIC, clinic);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('medsync_storage_update'));
    }
  },
  fetchClinicFromCloud: async (params?: {
    clinicId?: string;
    organizationId?: string;
    customDomain?: string;
    slug?: string;
  }): Promise<{ clinic: Clinic; source: 'cloud' | 'local' }> => {
    const localClinic = StorageService.getClinic();
    const supabase = getSupabase();
    if (!supabase) {
      return { clinic: localClinic, source: 'local' };
    }

    const isUuid = (val?: string) =>
      Boolean(
        val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
      );

    const mapDbClinicRow = (clinicRow: Record<string, unknown>, fallbackOrgId?: string): Clinic => {
      const rowOrgId = String(clinicRow.organization_id || fallbackOrgId || '');
      const baseClinic =
        localClinic.organizationId && localClinic.organizationId === rowOrgId
          ? localClinic
          : NEUTRAL_CLINIC;

      return {
        ...baseClinic,
        id: String(clinicRow.id || baseClinic.id),
        organizationId: rowOrgId,
        legalName: clinicRow.legal_name ? String(clinicRow.legal_name) : '',
        tradeName: clinicRow.trade_name ? String(clinicRow.trade_name) : '',
        documentNumber: clinicRow.document_number ? String(clinicRow.document_number) : '',
        municipalRegistration:
          clinicRow.municipal_registration != null
            ? String(clinicRow.municipal_registration)
            : '',
        email: clinicRow.email ? String(clinicRow.email) : '',
        phone: clinicRow.phone ? String(clinicRow.phone) : '',
        whatsapp: clinicRow.whatsapp != null ? String(clinicRow.whatsapp) : '',
        logoUrl: clinicRow.logo_url ? String(clinicRow.logo_url) : '',
        primaryColor: clinicRow.primary_color
          ? String(clinicRow.primary_color)
          : NEUTRAL_CLINIC.primaryColor,
        institutionalBio:
          clinicRow.institutional_bio != null
            ? String(clinicRow.institutional_bio)
            : '',
        n8nWebhookDisponibilidade: clinicRow.n8n_webhook_disponibilidade
          ? String(clinicRow.n8n_webhook_disponibilidade)
          : baseClinic.n8nWebhookDisponibilidade || '',
        n8nWebhookAgendamento: clinicRow.n8n_webhook_agendamento
          ? String(clinicRow.n8n_webhook_agendamento)
          : baseClinic.n8nWebhookAgendamento || '',
        n8nWebhookMegaapiInbound: clinicRow.n8n_webhook_megaapi_inbound
          ? String(clinicRow.n8n_webhook_megaapi_inbound)
          : baseClinic.n8nWebhookMegaapiInbound || '',
        automationTriggers:
          clinicRow.automation_triggers && typeof clinicRow.automation_triggers === 'object'
            ? {
                ...(NEUTRAL_CLINIC.automationTriggers || {
                  immediateConfirmation: true,
                  confirmation48h: true,
                  reminder24h: true,
                  autoReplyConfirm: true,
                  postCare: true,
                }),
                ...(clinicRow.automation_triggers as Partial<Clinic['automationTriggers']>),
              }
            : baseClinic.automationTriggers || NEUTRAL_CLINIC.automationTriggers,
        megaapiInstanceUrl: clinicRow.megaapi_instance_url
          ? String(clinicRow.megaapi_instance_url)
          : baseClinic.megaapiInstanceUrl || '',
        megaapiInstanceKey: clinicRow.megaapi_instance_key
          ? String(clinicRow.megaapi_instance_key)
          : baseClinic.megaapiInstanceKey || '',
        megaapiToken: clinicRow.megaapi_token
          ? String(clinicRow.megaapi_token)
          : baseClinic.megaapiToken || '',
        autoSelectProfessional: Boolean(clinicRow.auto_select_professional),
        createdAt: clinicRow.created_at ? String(clinicRow.created_at) : '',
      };
    };

    try {
      let resolvedClinicId = isUuid(params?.clinicId) ? params?.clinicId : undefined;
      let resolvedOrgId = isUuid(params?.organizationId) ? params?.organizationId : undefined;

      const targetDomain = (params?.customDomain || '').trim().toLowerCase();
      if (!resolvedClinicId && targetDomain) {
        const bareDomain = targetDomain.replace(/^www\./, '');
        const domainCandidates = Array.from(
          new Set([targetDomain, bareDomain, `www.${bareDomain}`])
        );
        const { data: domRow } = await supabase
          .from('clinic_domains')
          .select('clinic_id, organization_id')
          .in('domain', domainCandidates)
          .limit(1)
          .maybeSingle();
        if (domRow?.clinic_id) resolvedClinicId = String(domRow.clinic_id);
        if (domRow?.organization_id) resolvedOrgId = String(domRow.organization_id);
      }

      if (!resolvedOrgId && params?.slug) {
        const { data: orgRow } = await supabase
          .from('organizations')
          .select('id')
          .eq('slug', params.slug.trim().toLowerCase())
          .limit(1)
          .maybeSingle();
        if (orgRow?.id) resolvedOrgId = String(orgRow.id);
      }

      let clinicRow: Record<string, unknown> | null = null;
      if (resolvedClinicId) {
        const { data } = await supabase
          .from('clinics')
          .select('*')
          .eq('id', resolvedClinicId)
          .limit(1)
          .maybeSingle();
        if (data) clinicRow = data as Record<string, unknown>;
      }

      if (!clinicRow && resolvedOrgId) {
        const { data } = await supabase
          .from('clinics')
          .select('*')
          .eq('organization_id', resolvedOrgId)
          .limit(1)
          .maybeSingle();
        if (data) clinicRow = data as Record<string, unknown>;
      }

      if (clinicRow) {
        const mapped = mapDbClinicRow(clinicRow, resolvedOrgId);
        setStored(STORAGE_KEYS.CLINIC, mapped);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('medsync_storage_update'));
        }
        return { clinic: mapped, source: 'cloud' };
      }

      // Visitantes anônimos (site institucional / agendamento) usam RPC pública segura sem credenciais privadas
      if (targetDomain || params?.slug || resolvedOrgId) {
        const { data: rpcPayload } = await supabase.rpc('medsync_get_public_clinic_identity', {
          p_domain: targetDomain || null,
          p_slug: params?.slug ? params.slug.trim().toLowerCase() : null,
          p_organization_id: resolvedOrgId || null,
        });

        const payload = rpcPayload as Record<string, unknown> | null;
        if (payload && payload.found === true && payload.clinic && typeof payload.clinic === 'object') {
          const pubClinicRow = payload.clinic as Record<string, unknown>;
          const mappedPubClinic = mapDbClinicRow(pubClinicRow, resolvedOrgId);
          setStored(STORAGE_KEYS.CLINIC, mappedPubClinic);

          if (payload.organization && typeof payload.organization === 'object') {
            const pubOrg = payload.organization as Record<string, unknown>;
            const currentOrg = StorageService.getOrganization();
            setStored(STORAGE_KEYS.ORGANIZATION, {
              ...currentOrg,
              id: String(pubOrg.id || mappedPubClinic.organizationId),
              name: String(pubOrg.name || mappedPubClinic.tradeName || ''),
              slug: String(pubOrg.slug || ''),
              status: (pubOrg.status as Organization['status']) || currentOrg.status || 'active',
            });
          }

          if (Array.isArray(payload.branches)) {
            const mappedBranches: Branch[] = (payload.branches as Array<Record<string, unknown>>).map((b) => ({
              id: String(b.id),
              organizationId: String(b.organization_id || mappedPubClinic.organizationId),
              clinicId: String(b.clinic_id || mappedPubClinic.id),
              name: String(b.name || 'Filial'),
              code: String(b.code || 'FILIAL'),
              isHeadquarters: Boolean(b.is_headquarters),
              documentNumber: String(b.document_number || ''),
              phone: String(b.phone || ''),
              whatsapp: String(b.whatsapp || b.phone || ''),
              email: String(b.email || ''),
              postalCode: String(b.postal_code || ''),
              street: String(b.street || ''),
              number: String(b.number || ''),
              complement: b.complement ? String(b.complement) : undefined,
              neighborhood: String(b.neighborhood || ''),
              city: String(b.city || ''),
              state: String(b.state || ''),
              openingHours:
                b.opening_hours && typeof b.opening_hours === 'object'
                  ? (b.opening_hours as Branch['openingHours'])
                  : { weekday: '08:00 - 18:00' },
              patientSharingMode: b.patient_sharing_mode === 'model_a' ? 'model_a' : 'model_b',
              isActive: b.is_active !== false,
            }));
            setStored(STORAGE_KEYS.BRANCHES, mappedBranches);
          }

          if (Array.isArray(payload.professionals)) {
            const mappedProfs: Professional[] = (payload.professionals as Array<Record<string, unknown>>).map((p) => ({
              id: String(p.id),
              organizationId: String(p.organization_id || mappedPubClinic.organizationId),
              fullName: String(p.full_name || ''),
              councilNumber: String(p.council_number || ''),
              specialtyId: String(p.specialty_id || ''),
              branchIds: [],
              phone: '',
              email: '',
              bio: String(p.bio || ''),
              color: String(p.color || '#0284c7'),
              avatarUrl: p.avatar_url ? String(p.avatar_url) : undefined,
              isActive: p.is_active !== false,
            }));
            setStored(STORAGE_KEYS.PROFESSIONALS, mappedProfs);
          }

          if (Array.isArray(payload.services)) {
            const mappedSrvs: Service[] = (payload.services as Array<Record<string, unknown>>).map((s) => ({
              id: String(s.id),
              organizationId: String(s.organization_id || mappedPubClinic.organizationId),
              name: String(s.name || ''),
              durationMinutes: Number(s.duration_minutes || 50),
              price: Number(s.price || 0),
              description: s.description ? String(s.description) : undefined,
              specialtyId: s.specialty_id ? String(s.specialty_id) : undefined,
              isActive: s.is_active !== false,
            }));
            setStored(STORAGE_KEYS.SERVICES, mappedSrvs);
          }

          if (typeof window !== 'undefined') {
            window.dispatchEvent(new Event('medsync_storage_update'));
          }
          return { clinic: mappedPubClinic, source: 'cloud' };
        }
      }

      return { clinic: localClinic, source: 'local' };
    } catch (err) {
      console.warn('Aviso ao carregar dados da clínica na nuvem:', err);
      return { clinic: localClinic, source: 'local' };
    }
  },
  saveClinicToCloud: async (
    updates: Partial<Clinic>
  ): Promise<{ success: boolean; clinic: Clinic; syncedCloud: boolean; error?: string }> => {
    const previousClinic = StorageService.getClinic();
    const merged: Clinic = { ...previousClinic, ...updates };

    const rawLogo = (merged.logoUrl || '').trim();
    if (/^data:image\/(?!svg\+xml)/i.test(rawLogo) || (/^data:/i.test(rawLogo) && rawLogo.length > 4000)) {
      return {
        success: false,
        clinic: previousClinic,
        syncedCloud: false,
        error:
          'Logotipo em Base64 não pode ser gravado diretamente no banco de dados. Envie o arquivo pelo seletor para armazenamento seguro no Supabase Storage.',
      };
    }

    const supabase = getSupabase();
    const cloudEnabled = hasCloudBackend() && Boolean(supabase);

    if (!cloudEnabled) {
      setStored(STORAGE_KEYS.CLINIC, merged);
      StorageService.addAuditLog({
        action: 'Atualizou Configurações da Clínica',
        entity: 'Clínica',
        entityId: merged.id,
        details: `Configurações atualizadas para ${merged.tradeName}`,
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('medsync_storage_update'));
      }
      return { success: true, clinic: merged, syncedCloud: false };
    }

    const isUuid = (val?: string) =>
      Boolean(
        val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
      );

    try {
      let targetClinicId = isUuid(merged.id) ? merged.id : undefined;
      let targetOrgId = isUuid(merged.organizationId) ? merged.organizationId : undefined;

      if (!targetOrgId) {
        const localOrg = StorageService.getOrganization();
        if (isUuid(localOrg.id)) {
          targetOrgId = localOrg.id;
        } else if (localOrg.slug) {
          const { data: orgRow } = await supabase!
            .from('organizations')
            .select('id')
            .eq('slug', localOrg.slug.trim().toLowerCase())
            .limit(1)
            .maybeSingle();
          if (orgRow?.id) targetOrgId = String(orgRow.id);
        }
      }

      if (!targetClinicId && targetOrgId) {
        const { data: clinicRow } = await supabase!
          .from('clinics')
          .select('id')
          .eq('organization_id', targetOrgId)
          .limit(1)
          .maybeSingle();
        if (clinicRow?.id) targetClinicId = String(clinicRow.id);
      }

      if (!targetClinicId) {
        return {
          success: false,
          clinic: previousClinic,
          syncedCloud: false,
          error: 'Registro da clínica não encontrado no Supabase para esta organização.',
        };
      }

      const nowIso = new Date().toISOString();
      const basePayload: Record<string, unknown> = {
        legal_name: merged.legalName,
        trade_name: merged.tradeName,
        document_number: merged.documentNumber,
        municipal_registration: merged.municipalRegistration || null,
        email: merged.email,
        phone: merged.phone,
        whatsapp: merged.whatsapp || null,
        logo_url: rawLogo || null,
        primary_color: merged.primaryColor || '#1E2024',
        institutional_bio: merged.institutionalBio || null,
        updated_at: nowIso,
      };

      const integrationWithoutKeyPayload: Record<string, unknown> = {
        ...basePayload,
        megaapi_instance_url: merged.megaapiInstanceUrl?.trim() || null,
        megaapi_token: merged.megaapiToken?.trim() || null,
        n8n_webhook_disponibilidade: merged.n8nWebhookDisponibilidade?.trim() || null,
        n8n_webhook_agendamento: merged.n8nWebhookAgendamento?.trim() || null,
      };

      const integrationWithKeyPayload: Record<string, unknown> = {
        ...integrationWithoutKeyPayload,
        megaapi_instance_key: merged.megaapiInstanceKey?.trim() || null,
      };

      const extendedPayload: Record<string, unknown> = {
        ...integrationWithKeyPayload,
        n8n_webhook_megaapi_inbound: merged.n8nWebhookMegaapiInbound?.trim() || null,
        automation_triggers: merged.automationTriggers || INITIAL_CLINIC.automationTriggers,
        auto_select_professional: Boolean(merged.autoSelectProfessional),
      };

      const tryUpdate = async (payloadToSave: Record<string, unknown>) =>
        supabase!
          .from('clinics')
          .update(payloadToSave)
          .eq('id', targetClinicId!)
          .select('*')
          .maybeSingle();

      let persistedRow: Record<string, unknown> | null = null;
      let warningMsg: string | undefined;

      const { data: updatedExtended, error: extErr } = await tryUpdate(extendedPayload);

      if (!extErr) {
        if (!updatedExtended) {
          return {
            success: false,
            clinic: previousClinic,
            syncedCloud: false,
            error:
              'Nenhuma linha foi atualizada no Supabase (verifique suas permissões RLS de edição da clínica).',
          };
        }
        persistedRow = updatedExtended as Record<string, unknown>;
      } else {
        const isSchemaColumnMissing =
          extErr.code === 'PGRST204' ||
          extErr.code === '42703' ||
          /column .* does not exist/i.test(extErr.message || '');

        if (!isSchemaColumnMissing) {
          return {
            success: false,
            clinic: previousClinic,
            syncedCloud: false,
            error:
              extErr.code === '42501'
                ? 'Sem permissão para atualizar os dados desta clínica (RLS).'
                : extErr.message,
          };
        }

        const { data: withKeyRow, error: withKeyErr } = await tryUpdate(integrationWithKeyPayload);
        if (!withKeyErr && withKeyRow) {
          persistedRow = withKeyRow as Record<string, unknown>;
          warningMsg = extErr.message;
        } else {
          const { data: partialRow, error: partialErr } = await tryUpdate(
            integrationWithoutKeyPayload
          );
          if (!partialErr && partialRow) {
            persistedRow = partialRow as Record<string, unknown>;
            warningMsg = extErr.message;
          } else {
            const { data: baseRow, error: baseErr } = await tryUpdate(basePayload);
            if (baseErr || !baseRow) {
              return {
                success: false,
                clinic: previousClinic,
                syncedCloud: false,
                error:
                  baseErr?.message ||
                  partialErr?.message ||
                  withKeyErr?.message ||
                  extErr.message,
              };
            }
            persistedRow = baseRow as Record<string, unknown>;
            warningMsg = extErr.message;
          }
        }
      }

      const syncedClinic: Clinic = {
        ...merged,
        id: String(persistedRow.id || targetClinicId),
        organizationId: String(
          persistedRow.organization_id || targetOrgId || merged.organizationId
        ),
        legalName: persistedRow.legal_name != null ? String(persistedRow.legal_name) : merged.legalName,
        tradeName: persistedRow.trade_name != null ? String(persistedRow.trade_name) : merged.tradeName,
        documentNumber:
          persistedRow.document_number != null
            ? String(persistedRow.document_number)
            : merged.documentNumber,
        municipalRegistration:
          persistedRow.municipal_registration != null
            ? String(persistedRow.municipal_registration)
            : '',
        email: persistedRow.email != null ? String(persistedRow.email) : merged.email,
        phone: persistedRow.phone != null ? String(persistedRow.phone) : merged.phone,
        whatsapp: persistedRow.whatsapp != null ? String(persistedRow.whatsapp) : '',
        logoUrl: persistedRow.logo_url != null ? String(persistedRow.logo_url) : '',
        primaryColor:
          persistedRow.primary_color != null
            ? String(persistedRow.primary_color)
            : merged.primaryColor,
        institutionalBio:
          persistedRow.institutional_bio != null
            ? String(persistedRow.institutional_bio)
            : '',
        autoSelectProfessional:
          persistedRow.auto_select_professional != null
            ? Boolean(persistedRow.auto_select_professional)
            : Boolean(merged.autoSelectProfessional),
      };

      setStored(STORAGE_KEYS.CLINIC, syncedClinic);

      // Mantém organização sincronizada caso o nome fantasia ou comercial tenha mudado
      const currentOrg = StorageService.getOrganization();
      if (currentOrg.id === syncedClinic.organizationId) {
        const nextWebsite = StorageService.getWebsite();
        if (nextWebsite.clinicId === syncedClinic.id) {
          setStored(STORAGE_KEYS.WEBSITE, {
            ...nextWebsite,
            title: nextWebsite.title || syncedClinic.tradeName || syncedClinic.legalName,
          });
        }
      }

      StorageService.addAuditLog({
        action: 'Atualizou Configurações da Clínica',
        entity: 'Clínica',
        entityId: syncedClinic.id,
        details: `Configurações atualizadas para ${syncedClinic.tradeName}`,
      });

      if (typeof window !== 'undefined') {
        const detail = {
          type: 'clinic_identity_updated',
          organizationId: syncedClinic.organizationId,
          clinicId: syncedClinic.id,
          logoUrl: syncedClinic.logoUrl,
          updatedAt: nowIso,
        };
        window.dispatchEvent(new CustomEvent('medsync-clinic-updated', { detail }));
        window.dispatchEvent(new Event('medsync_storage_update'));
        try {
          if (typeof BroadcastChannel !== 'undefined') {
            const channel = new BroadcastChannel('nexclin-tenant-sync');
            channel.postMessage(detail);
            channel.close();
          }
        } catch {
          // Ignora indisponibilidade de BroadcastChannel
        }
      }

      return {
        success: true,
        clinic: syncedClinic,
        syncedCloud: true,
        error: warningMsg,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('Erro ao sincronizar clínica na nuvem:', msg);
      return {
        success: false,
        clinic: previousClinic,
        syncedCloud: false,
        error: msg,
      };
    }
  },

  // Organization & Core Catalog Hydration
  updateOrganizationCache: (org: Organization): void => {
    const prevOrgId = getCachedOrganizationId()?.trim();
    if (prevOrgId && org.id && prevOrgId !== org.id) {
      purgeCrossTenantCachedData([STORAGE_KEYS.ORGANIZATION]);
    }
    setStored(STORAGE_KEYS.ORGANIZATION, org);
  },

  clearOperationalCaches: (): void => {
    if (typeof window === 'undefined') return;
    OPERATIONAL_STORAGE_KEYS.forEach((key) => {
      localStorage.removeItem(key);
    });
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_BRANCH_ID);
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_USER_ID);
    window.dispatchEvent(new Event('medsync_storage_update'));
  },

  clearAllTenantCaches: (): void => {
    if (typeof window === 'undefined') return;
    OPERATIONAL_STORAGE_KEYS.forEach((key) => {
      localStorage.removeItem(key);
    });
    TENANT_STRUCTURAL_KEYS.forEach((key) => {
      localStorage.removeItem(key);
    });
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_BRANCH_ID);
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_USER_ID);
    window.dispatchEvent(new Event('medsync_storage_update'));
  },

  hydrateClinicCoreCatalogFromCloud: async (organizationId: string): Promise<void> => {
    const supabase = getSupabase();
    if (!supabase || !isUuidString(organizationId)) {
      return;
    }

    const prevOrgId = getCachedOrganizationId()?.trim();
    if (isUuidString(prevOrgId) && prevOrgId !== organizationId.trim()) {
      purgeCrossTenantCachedData([STORAGE_KEYS.ORGANIZATION]);
    }

    try {
      const [
        clinicRes,
        branchesRes,
        professionalsRes,
        profBranchesRes,
        servicesRes,
        serviceProfsRes,
        roomsRes,
        specialtiesRes,
        specialtyBranchesRes,
        profSpecialtiesRes,
        serviceSpecialtiesRes,
        websiteRes,
        domainsRes,
      ] = await Promise.all([
        supabase.from('clinics').select('*').eq('organization_id', organizationId).limit(1).maybeSingle(),
        supabase.from('branches').select('*').eq('organization_id', organizationId).order('created_at', { ascending: true }),
        supabase.from('professionals').select('*').eq('organization_id', organizationId).order('full_name', { ascending: true }),
        supabase.from('professional_branches').select('professional_id, branch_id').eq('organization_id', organizationId),
        supabase.from('services').select('*').eq('organization_id', organizationId).order('name', { ascending: true }),
        supabase.from('service_professionals').select('service_id, professional_id').eq('organization_id', organizationId),
        supabase.from('rooms').select('*').eq('organization_id', organizationId).order('name', { ascending: true }),
        supabase
          .from('specialties')
          .select('*')
          .or(`organization_id.eq.${organizationId},is_global_catalog.eq.true`)
          .order('name', { ascending: true }),
        supabase.from('specialty_branches').select('specialty_id, branch_id').eq('organization_id', organizationId),
        supabase.from('professional_specialties').select('*').eq('organization_id', organizationId),
        supabase.from('service_specialties').select('service_id, specialty_id').eq('organization_id', organizationId),
        supabase.from('websites').select('*').eq('organization_id', organizationId).limit(1).maybeSingle(),
        supabase.from('clinic_domains').select('*').eq('organization_id', organizationId).order('is_subdomain', { ascending: false }).order('created_at', { ascending: true }),
      ]);

      let hydratedClinic: Clinic | null = null;
      if (!clinicRes.error && clinicRes.data) {
        const c = clinicRes.data as Record<string, unknown>;
        hydratedClinic = {
          ...NEUTRAL_CLINIC,
          id: String(c.id),
          organizationId: String(c.organization_id || organizationId),
          legalName: String(c.legal_name || c.trade_name || ''),
          tradeName: String(c.trade_name || c.legal_name || ''),
          documentNumber: c.document_number ? String(c.document_number) : '',
          municipalRegistration: c.municipal_registration ? String(c.municipal_registration) : '',
          email: c.email ? String(c.email) : '',
          phone: c.phone ? String(c.phone) : '',
          whatsapp: c.whatsapp ? String(c.whatsapp) : '',
          logoUrl: c.logo_url ? String(c.logo_url) : '',
          primaryColor: c.primary_color ? String(c.primary_color) : NEUTRAL_CLINIC.primaryColor,
          institutionalBio: c.institutional_bio ? String(c.institutional_bio) : '',
          n8nWebhookDisponibilidade: c.n8n_webhook_disponibilidade
            ? String(c.n8n_webhook_disponibilidade)
            : '',
          n8nWebhookAgendamento: c.n8n_webhook_agendamento
            ? String(c.n8n_webhook_agendamento)
            : '',
          n8nWebhookMegaapiInbound: c.n8n_webhook_megaapi_inbound
            ? String(c.n8n_webhook_megaapi_inbound)
            : '',
          automationTriggers:
            c.automation_triggers && typeof c.automation_triggers === 'object'
              ? {
                  ...NEUTRAL_CLINIC.automationTriggers!,
                  ...(c.automation_triggers as Partial<NonNullable<Clinic['automationTriggers']>>),
                }
              : NEUTRAL_CLINIC.automationTriggers,
          megaapiInstanceUrl: c.megaapi_instance_url ? String(c.megaapi_instance_url) : '',
          megaapiInstanceKey: c.megaapi_instance_key ? String(c.megaapi_instance_key) : '',
          megaapiToken: c.megaapi_token ? String(c.megaapi_token) : '',
          autoSelectProfessional: Boolean(c.auto_select_professional),
          createdAt: c.created_at ? String(c.created_at) : '',
        };
        setStored(STORAGE_KEYS.CLINIC, hydratedClinic);
      } else {
        setStored(STORAGE_KEYS.CLINIC, { ...NEUTRAL_CLINIC, organizationId });
      }

      if (!branchesRes.error && Array.isArray(branchesRes.data)) {
        const mappedBranches: Branch[] = (branchesRes.data as Array<Record<string, unknown>>).map((b) => ({
          id: String(b.id),
          organizationId: String(b.organization_id || organizationId),
          clinicId: String(b.clinic_id || hydratedClinic?.id || ''),
          name: String(b.name || 'Filial'),
          code: String(b.code || 'FILIAL'),
          isHeadquarters: Boolean(b.is_headquarters),
          documentNumber: String(b.document_number || ''),
          phone: String(b.phone || ''),
          whatsapp: String(b.whatsapp || b.phone || ''),
          email: String(b.email || ''),
          postalCode: String(b.postal_code || ''),
          street: String(b.street || ''),
          number: String(b.number || ''),
          complement: b.complement ? String(b.complement) : undefined,
          neighborhood: String(b.neighborhood || ''),
          city: String(b.city || ''),
          state: String(b.state || ''),
          openingHours:
            b.opening_hours && typeof b.opening_hours === 'object'
              ? (b.opening_hours as Branch['openingHours'])
              : { weekday: '08:00 - 18:00' },
          patientSharingMode: b.patient_sharing_mode === 'model_a' ? 'model_a' : 'model_b',
          isActive: b.is_active !== false,
        }));
        setStored(STORAGE_KEYS.BRANCHES, mappedBranches);
      }

      const branchMap = new Map<string, string[]>();
      if (!profBranchesRes.error && Array.isArray(profBranchesRes.data)) {
        (profBranchesRes.data as Array<Record<string, unknown>>).forEach((pb) => {
          const pid = String(pb.professional_id || '');
          const bid = String(pb.branch_id || '');
          if (!pid || !bid) return;
          const list = branchMap.get(pid) || [];
          list.push(bid);
          branchMap.set(pid, list);
        });
      }

      const specBranchMap = new Map<string, string[]>();
      if (!specialtyBranchesRes.error && Array.isArray(specialtyBranchesRes.data)) {
        for (const sb of specialtyBranchesRes.data as Array<Record<string, unknown>>) {
          const sId = String(sb.specialty_id || '');
          const bId = String(sb.branch_id || '');
          if (!sId || !bId) continue;
          const list = specBranchMap.get(sId) || [];
          if (!list.includes(bId)) list.push(bId);
          specBranchMap.set(sId, list);
        }
      }

      let rawSpecialtiesData = specialtiesRes.data as Array<Record<string, unknown>> | null;
      let rawSpecialtiesErr = specialtiesRes.error;
      if (rawSpecialtiesErr && rawSpecialtiesErr.message?.includes('is_global_catalog')) {
        const legacySpecsRes = await supabase
          .from('specialties')
          .select('*')
          .eq('organization_id', organizationId)
          .order('name', { ascending: true });
        rawSpecialtiesData = legacySpecsRes.data as Array<Record<string, unknown>> | null;
        rawSpecialtiesErr = legacySpecsRes.error;
      }

      let mappedSpecs: Specialty[] = [];
      if (!rawSpecialtiesErr && Array.isArray(rawSpecialtiesData)) {
        mappedSpecs = rawSpecialtiesData
          .map((s) => mapDbSpecialtyRow(s, specBranchMap))
          .filter((s) => Boolean(s.isGlobalCatalog) || s.organizationId === organizationId)
          .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
        setStored(STORAGE_KEYS.SPECIALTIES, mappedSpecs);
      }
      const specById = new Map(mappedSpecs.map((s) => [s.id, s]));

      const profSpecRowsMap = new Map<string, Array<Record<string, unknown>>>();
      if (!profSpecialtiesRes.error && Array.isArray(profSpecialtiesRes.data)) {
        for (const ps of profSpecialtiesRes.data as Array<Record<string, unknown>>) {
          const pid = String(ps.professional_id || '');
          if (!pid) continue;
          const cur = profSpecRowsMap.get(pid) || [];
          cur.push(ps);
          profSpecRowsMap.set(pid, cur);
        }
      }

      if (!professionalsRes.error && Array.isArray(professionalsRes.data)) {
        const defaultBranchIds = StorageService.getBranches().map((b) => b.id);
        const mappedProfs: Professional[] = (professionalsRes.data as Array<Record<string, unknown>>).map((p) => {
          const profId = String(p.id);
          const rawLinks = (profSpecRowsMap.get(profId) || []).sort(
            (a, b) => Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary))
          );
          const links: ProfessionalSpecialtyLink[] = rawLinks.map((row) => {
            const sId = String(row.specialty_id || '');
            const specObj = specById.get(sId);
            return {
              id: row.id ? String(row.id) : undefined,
              organizationId: String(row.organization_id || organizationId),
              professionalId: profId,
              specialtyId: sId,
              specialtyName: specObj?.name,
              isPrimary: Boolean(row.is_primary),
              branchScope: 'inherit',
              isSpecialtyActive: specObj?.isActive !== false,
              associatedAt: row.associated_at ? String(row.associated_at) : undefined,
              updatedAt: row.updated_at ? String(row.updated_at) : undefined,
              updatedBy: row.updated_by ? String(row.updated_by) : undefined,
            };
          });
          const legacyPrimaryId = p.specialty_id ? String(p.specialty_id) : '';
          const specialtyIds = links.length > 0
            ? Array.from(new Set(links.map((l) => l.specialtyId).filter(Boolean)))
            : legacyPrimaryId
            ? [legacyPrimaryId]
            : [];
          const primarySpecialtyId = specialtyIds[0] || '';
          const specialtyNames = specialtyIds
            .map((id) => specById.get(id)?.name || '')
            .filter(Boolean);

          return {
            id: profId,
            organizationId: String(p.organization_id || organizationId),
            userProfileId: p.user_profile_id ? String(p.user_profile_id) : undefined,
            fullName: String(p.full_name || ''),
            councilNumber: String(p.council_number || ''),
            specialtyId: primarySpecialtyId,
            specialtyName: specById.get(primarySpecialtyId)?.name || specialtyNames[0],
            specialtyIds,
            specialtyNames,
            professionalSpecialties: links,
            branchIds: branchMap.get(profId) || defaultBranchIds,
            phone: String(p.phone || ''),
            email: String(p.email || ''),
            bio: String(p.bio || ''),
            color: String(p.color || '#0284c7'),
            avatarUrl: p.avatar_url ? String(p.avatar_url) : undefined,
            isActive: p.is_active !== false,
            createdAt: p.created_at ? String(p.created_at) : undefined,
            updatedAt: p.updated_at ? String(p.updated_at) : undefined,
          };
        });
        setStored(STORAGE_KEYS.PROFESSIONALS, mappedProfs);
      }

      if (!servicesRes.error && Array.isArray(servicesRes.data)) {
        const srvProfMap = new Map<string, string[]>();
        if (!serviceProfsRes.error && Array.isArray(serviceProfsRes.data)) {
          for (const link of serviceProfsRes.data as Array<Record<string, unknown>>) {
            const sId = String(link.service_id || '');
            const pId = String(link.professional_id || '');
            if (sId && pId) {
              const cur = srvProfMap.get(sId) || [];
              if (!cur.includes(pId)) cur.push(pId);
              srvProfMap.set(sId, cur);
            }
          }
        }
        const srvSpecMap = new Map<string, string[]>();
        if (!serviceSpecialtiesRes.error && Array.isArray(serviceSpecialtiesRes.data)) {
          for (const link of serviceSpecialtiesRes.data as Array<Record<string, unknown>>) {
            const sId = String(link.service_id || '');
            const spId = String(link.specialty_id || '');
            if (sId && spId) {
              const cur = srvSpecMap.get(sId) || [];
              if (!cur.includes(spId)) cur.push(spId);
              srvSpecMap.set(sId, cur);
            }
          }
        }
        const mappedServices: Service[] = (servicesRes.data as Array<Record<string, unknown>>).map((s) => {
          const sId = String(s.id);
          const defProfId = s.default_professional_id ? String(s.default_professional_id) : undefined;
          const linkedProfs = srvProfMap.get(sId) || (defProfId ? [defProfId] : []);
          const legacySpecId = s.specialty_id ? String(s.specialty_id) : undefined;
          const linkedSpecs = srvSpecMap.get(sId) || (legacySpecId ? [legacySpecId] : []);
          return {
            id: sId,
            organizationId: String(s.organization_id || organizationId),
            name: String(s.name || ''),
            durationMinutes: Number(s.duration_minutes || 50),
            price: Number(s.price || 0),
            description: s.description ? String(s.description) : undefined,
            specialtyId: linkedSpecs[0] || legacySpecId,
            specialtyIds: linkedSpecs,
            specialtyNames: linkedSpecs.map((id) => specById.get(id)?.name || '').filter(Boolean),
            defaultProfessionalId: defProfId,
            professionalIds: linkedProfs,
            isActive: s.is_active !== false,
            createdAt: s.created_at ? String(s.created_at) : undefined,
            updatedAt: s.updated_at ? String(s.updated_at) : undefined,
          };
        });
        setStored(STORAGE_KEYS.SERVICES, mappedServices);
      }

      if (!roomsRes.error && Array.isArray(roomsRes.data)) {
        const mappedRooms: Room[] = (roomsRes.data as Array<Record<string, unknown>>).map((r) => ({
          id: String(r.id),
          organizationId: String(r.organization_id || organizationId),
          branchId: String(r.branch_id || ''),
          name: String(r.name || ''),
          description: String(r.description || ''),
          color: String(r.color || '#0284c7'),
          isActive: r.is_active !== false,
        }));
        setStored(STORAGE_KEYS.ROOMS, mappedRooms);
      }

      if (!domainsRes.error && Array.isArray(domainsRes.data)) {
        const mappedDomains = (domainsRes.data as Array<Record<string, unknown>>).map((row) =>
          mapDbClinicDomainRow({
            ...row,
            clinic_name: hydratedClinic?.tradeName || '',
          })
        );
        setStored(STORAGE_KEYS.CLINIC_DOMAINS, mappedDomains);
      }

      if (!websiteRes.error && websiteRes.data) {
        const w = websiteRes.data as Record<string, unknown>;
        const validPalettes: ColorPalette[] = ['azul-clinico', 'verde-saude', 'elegancia', 'minimalista', 'natural'];
        const rawPal = String(w.palette_name || 'azul-clinico') as ColorPalette;
        const nextSite: WebsiteConfig = {
          ...NEUTRAL_WEBSITE,
          id: String(w.id || ''),
          organizationId: String(w.organization_id || organizationId),
          clinicId: String(w.clinic_id || hydratedClinic?.id || ''),
          slug: String(w.slug || ''),
          subdomain: w.subdomain ? String(w.subdomain) : undefined,
          customDomain: w.custom_domain ? String(w.custom_domain) : '',
          primaryDomainMode: w.primary_domain_mode === 'custom_domain' ? 'custom_domain' : 'subdomain',
          title: String(w.title || hydratedClinic?.tradeName || 'Clínica Médica'),
          tagline: w.tagline ? String(w.tagline) : NEUTRAL_WEBSITE.tagline,
          paletteName: validPalettes.includes(rawPal) ? rawPal : 'azul-clinico',
          heroHeadline: w.hero_headline ? String(w.hero_headline) : NEUTRAL_WEBSITE.heroHeadline,
          heroSubheadline: w.hero_subheadline ? String(w.hero_subheadline) : NEUTRAL_WEBSITE.heroSubheadline,
          aboutText: w.about_text ? String(w.about_text) : hydratedClinic?.institutionalBio || '',
          medicalApproach: w.medical_approach ? String(w.medical_approach) : NEUTRAL_WEBSITE.medicalApproach,
          onlineBookingEnabled: w.online_booking_enabled !== false,
          contactPhone: w.contact_phone ? String(w.contact_phone) : hydratedClinic?.phone || '',
          contactWhatsapp: w.contact_whatsapp ? String(w.contact_whatsapp) : hydratedClinic?.whatsapp || '',
          contactEmail: w.contact_email ? String(w.contact_email) : hydratedClinic?.email || '',
          isPublished: w.is_published === true,
          draftConfig:
            w.draft_config && typeof w.draft_config === 'object' && Object.keys(w.draft_config as object).length > 0
              ? (w.draft_config as WebsiteConfig['draftConfig'])
              : undefined,
          publishedConfig:
            w.published_config && typeof w.published_config === 'object' && Object.keys(w.published_config as object).length > 0
              ? (w.published_config as WebsiteConfig['publishedConfig'])
              : undefined,
          seoConfig:
            w.seo_config && typeof w.seo_config === 'object' && Object.keys(w.seo_config as object).length > 0
              ? (w.seo_config as WebsiteConfig['seoConfig'])
              : undefined,
          themeConfig:
            w.theme_config && typeof w.theme_config === 'object' && Object.keys(w.theme_config as object).length > 0
              ? (w.theme_config as WebsiteConfig['themeConfig'])
              : undefined,
          publishedAt: w.published_at ? String(w.published_at) : undefined,
          unpublishedAt: w.unpublished_at ? String(w.unpublished_at) : undefined,
          draftVersion: typeof w.draft_version === 'number' ? w.draft_version : undefined,
          publishedVersion: typeof w.published_version === 'number' ? w.published_version : undefined,
          updatedAt: w.updated_at ? String(w.updated_at) : undefined,
        };
        setStored(STORAGE_KEYS.WEBSITE, nextSite);
      } else {
        setStored(STORAGE_KEYS.WEBSITE, {
          ...NEUTRAL_WEBSITE,
          organizationId,
          clinicId: hydratedClinic?.id || '',
          title: hydratedClinic?.tradeName || hydratedClinic?.legalName || 'Clínica Médica',
          aboutText: hydratedClinic?.institutionalBio || '',
          contactPhone: hydratedClinic?.phone || '',
          contactWhatsapp: hydratedClinic?.whatsapp || '',
          contactEmail: hydratedClinic?.email || '',
        } satisfies WebsiteConfig);
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('medsync-website-updated', { detail: StorageService.getWebsite() }));
        window.dispatchEvent(new Event('medsync_storage_update'));
      }
    } catch (err) {
      console.warn('Aviso ao hidratar catálogos da clínica:', err);
    }
  },

  // Branches (localStorage + Supabase public.branches)
  getBranches: (organizationId?: string): Branch[] =>
    filterByOrganizationScope(
      getStored<Branch[]>(STORAGE_KEYS.BRANCHES, hasCloudBackend() ? [] : INITIAL_BRANCHES),
      organizationId
    ),
  saveBranch: (branch: Branch): void => {
    const list = StorageService.getBranches();
    const index = list.findIndex(b => b.id === branch.id);
    if (index >= 0) {
      list[index] = branch;
    } else {
      list.push(branch);
    }
    setStored(STORAGE_KEYS.BRANCHES, list);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('medsync_storage_update'));
    }
  },
  replaceBranchesCache: (branches: Branch[]): void => {
    setStored(STORAGE_KEYS.BRANCHES, branches);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('medsync_storage_update'));
    }
  },
  saveBranchToCloud: async (
    branch: Branch
  ): Promise<{ success: boolean; branch: Branch; syncedCloud: boolean; error?: string }> => {
    const isUuid = (val?: string) =>
      Boolean(
        val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
      );

    const supabase = getSupabase();
    if (!supabase || !hasCloudBackend()) {
      StorageService.saveBranch(branch);
      return { success: true, branch, syncedCloud: false };
    }

    try {
      const localOrg = StorageService.getOrganization();
      const localClinic = StorageService.getClinic();

      let targetOrgId = isUuid(branch.organizationId)
        ? branch.organizationId
        : isUuid(localClinic.organizationId)
          ? localClinic.organizationId
          : isUuid(localOrg.id)
            ? localOrg.id
            : undefined;

      if (!targetOrgId && localOrg.slug) {
        const { data: orgRow } = await supabase
          .from('organizations')
          .select('id')
          .eq('slug', localOrg.slug.trim().toLowerCase())
          .limit(1)
          .maybeSingle();
        if (orgRow?.id) targetOrgId = String(orgRow.id);
      }

      if (!targetOrgId) {
        return {
          success: false,
          branch,
          syncedCloud: false,
          error: 'Organização ativa não identificada para salvar a unidade no Supabase.',
        };
      }

      let targetClinicId = isUuid(branch.clinicId)
        ? branch.clinicId
        : isUuid(localClinic.id)
          ? localClinic.id
          : undefined;

      if (!targetClinicId) {
        const { data: clinicRow } = await supabase
          .from('clinics')
          .select('id')
          .eq('organization_id', targetOrgId)
          .limit(1)
          .maybeSingle();
        if (clinicRow?.id) targetClinicId = String(clinicRow.id);
      }

      if (!targetClinicId) {
        return {
          success: false,
          branch,
          syncedCloud: false,
          error: 'Clínica vinculada não localizada no Supabase para registrar a unidade.',
        };
      }

      const payload: Record<string, unknown> = {
        organization_id: targetOrgId,
        clinic_id: targetClinicId,
        name: branch.name.trim(),
        code: (branch.code || branch.name.substring(0, 10).toUpperCase()).trim(),
        is_headquarters: Boolean(branch.isHeadquarters),
        document_number: branch.documentNumber?.trim() || null,
        phone: branch.phone?.trim() || localClinic.phone || '',
        whatsapp: branch.whatsapp?.trim() || null,
        email: branch.email?.trim() || null,
        postal_code: branch.postalCode?.trim() || null,
        street: branch.street?.trim() || null,
        number: branch.number?.trim() || null,
        complement: branch.complement?.trim() || null,
        neighborhood: branch.neighborhood?.trim() || null,
        city: branch.city.trim(),
        state: branch.state.trim().toUpperCase(),
        opening_hours: branch.openingHours || { weekday: '08:00 - 18:00' },
        patient_sharing_mode: branch.patientSharingMode === 'model_a' ? 'model_a' : 'model_b',
        is_active: branch.isActive !== false,
        updated_at: new Date().toISOString(),
      };

      const isExistingUuid = isUuid(branch.id);
      const query = isExistingUuid
        ? supabase.from('branches').update(payload).eq('id', branch.id).select('*').maybeSingle()
        : supabase.from('branches').insert(payload).select('*').maybeSingle();

      const { data, error } = await query;

      if (error || !data) {
        return {
          success: false,
          branch,
          syncedCloud: false,
          error:
            error?.code === '42501'
              ? 'Sem permissão para cadastrar ou alterar unidades (RLS).'
              : error?.message || 'Não foi possível salvar a unidade no Supabase.',
        };
      }

      const savedBranch: Branch = {
        id: String(data.id),
        organizationId: String(data.organization_id || targetOrgId),
        clinicId: String(data.clinic_id || targetClinicId),
        name: String(data.name || branch.name),
        code: String(data.code || branch.code || ''),
        isHeadquarters: Boolean(data.is_headquarters),
        documentNumber: String(data.document_number || ''),
        phone: String(data.phone || ''),
        whatsapp: String(data.whatsapp || data.phone || ''),
        email: String(data.email || ''),
        postalCode: String(data.postal_code || ''),
        street: String(data.street || ''),
        number: String(data.number || ''),
        complement: data.complement ? String(data.complement) : undefined,
        neighborhood: String(data.neighborhood || ''),
        city: String(data.city || ''),
        state: String(data.state || ''),
        openingHours:
          data.opening_hours && typeof data.opening_hours === 'object'
            ? (data.opening_hours as Branch['openingHours'])
            : { weekday: '08:00 - 18:00' },
        patientSharingMode: data.patient_sharing_mode === 'model_a' ? 'model_a' : 'model_b',
        isActive: data.is_active !== false,
      };

      const currentBranches = StorageService.getBranches().filter(
        (b) => b.id !== branch.id && b.id !== savedBranch.id
      );
      const nextBranches = [...currentBranches, savedBranch].sort(
        (a, b) => Number(b.isHeadquarters) - Number(a.isHeadquarters) || a.name.localeCompare(b.name)
      );
      setStored(STORAGE_KEYS.BRANCHES, nextBranches);

      StorageService.addAuditLog({
        action: isExistingUuid ? 'Atualizou Unidade / Filial' : 'Cadastrou Nova Unidade / Filial',
        entity: 'Filial',
        entityId: savedBranch.id,
        details: `${savedBranch.name} (${savedBranch.city}/${savedBranch.state})`,
      });

      if (typeof window !== 'undefined') {
        const detail = {
          type: 'clinic_identity_updated',
          organizationId: savedBranch.organizationId,
          clinicId: savedBranch.clinicId,
          updatedAt: new Date().toISOString(),
        };
        window.dispatchEvent(new CustomEvent('medsync-clinic-updated', { detail }));
        window.dispatchEvent(new Event('medsync_storage_update'));
        try {
          if (typeof BroadcastChannel !== 'undefined') {
            const channel = new BroadcastChannel('nexclin-tenant-sync');
            channel.postMessage(detail);
            channel.close();
          }
        } catch {
          // Ignora indisponibilidade de BroadcastChannel
        }
      }

      return { success: true, branch: savedBranch, syncedCloud: true };
    } catch (err) {
      return {
        success: false,
        branch,
        syncedCloud: false,
        error: err instanceof Error ? err.message : 'Erro ao salvar unidade no Supabase.',
      };
    }
  },

  // Rooms
  getRooms: (organizationId?: string): Room[] =>
    filterByOrganizationScope(
      getStored<Room[]>(STORAGE_KEYS.ROOMS, hasCloudBackend() ? [] : INITIAL_ROOMS),
      organizationId
    ),
  saveRoom: (room: Room): void => {
    const list = StorageService.getRooms();
    const index = list.findIndex(r => r.id === room.id);
    if (index >= 0) {
      list[index] = room;
    } else {
      list.push(room);
    }
    setStored(STORAGE_KEYS.ROOMS, list);
  },
  saveRoomToCloud: async (
    room: Room
  ): Promise<{ success: boolean; room: Room; syncedCloud: boolean; error?: string }> => {
    const isUuid = (val?: string) =>
      Boolean(
        val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
      );

    const supabase = getSupabase();
    if (!supabase || !isUuid(room.branchId)) {
      StorageService.saveRoom(room);
      return { success: true, room, syncedCloud: false };
    }

    try {
      let targetOrgId = isUuid(room.organizationId) ? room.organizationId : undefined;
      if (!targetOrgId) {
        const localOrg = StorageService.getOrganization();
        if (isUuid(localOrg.id)) {
          targetOrgId = localOrg.id;
        } else {
          const { data: branchRow } = await supabase
            .from('branches')
            .select('organization_id')
            .eq('id', room.branchId)
            .maybeSingle();
          if (branchRow?.organization_id) {
            targetOrgId = String(branchRow.organization_id);
          }
        }
      }

      if (!targetOrgId) {
        StorageService.saveRoom(room);
        return { success: true, room, syncedCloud: false };
      }

      const payload: Record<string, unknown> = {
        organization_id: targetOrgId,
        branch_id: room.branchId,
        name: room.name.trim(),
        description: room.description || '',
        color: room.color || '#0284c7',
        is_active: room.isActive !== false,
      };
      if (isUuid(room.id)) {
        payload.id = room.id;
      }

      const { data, error } = await supabase
        .from('rooms')
        .upsert(payload)
        .select('*')
        .single();

      if (error || !data) {
        StorageService.saveRoom(room);
        return {
          success: false,
          room,
          syncedCloud: false,
          error: error?.message || 'Não foi possível salvar a sala no Supabase.',
        };
      }

      const savedRoom: Room = {
        id: String(data.id),
        organizationId: String(data.organization_id),
        branchId: String(data.branch_id),
        name: String(data.name || room.name),
        description: String(data.description || ''),
        color: String(data.color || '#0284c7'),
        isActive: data.is_active !== false,
      };

      const filtered = StorageService.getRooms().filter(
        (r) => r.id !== room.id && r.id !== savedRoom.id
      );
      setStored(STORAGE_KEYS.ROOMS, [...filtered, savedRoom]);
      return { success: true, room: savedRoom, syncedCloud: true };
    } catch (err) {
      StorageService.saveRoom(room);
      return {
        success: false,
        room,
        syncedCloud: false,
        error: err instanceof Error ? err.message : 'Erro ao salvar sala no Supabase.',
      };
    }
  },

  // Users
  getUsers: (): UserProfile[] =>
    getStored<UserProfile[]>(STORAGE_KEYS.USERS, hasCloudBackend() ? [] : INITIAL_USERS),
  saveUser: (user: UserProfile): void => {
    const list = StorageService.getUsers();
    const index = list.findIndex(u => u.id === user.id);
    if (index >= 0) {
      list[index] = user;
    } else {
      list.push(user);
    }
    setStored(STORAGE_KEYS.USERS, list);
  },
  replaceUsersCache: (users: UserProfile[]): void => {
    setStored(STORAGE_KEYS.USERS, users);
  },

  // Role Permission Templates
  getRolePermissions: (): Record<UserRole, RolePermissionTemplate> =>
    getStored<Record<UserRole, RolePermissionTemplate>>(
      STORAGE_KEYS.ROLE_PERMISSIONS,
      DEFAULT_ROLE_PERMISSIONS
    ),
  saveRolePermissions: (templates: Record<UserRole, RolePermissionTemplate>): void => {
    setStored(STORAGE_KEYS.ROLE_PERMISSIONS, templates);
  },

  // Specialties (global reference catalog + private clinic specialties)
  getSpecialties: (organizationId?: string): Specialty[] => {
    const items = getStored<Specialty[]>(
      STORAGE_KEYS.SPECIALTIES,
      hasCloudBackend() ? [] : INITIAL_SPECIALTIES
    );
    const isVisibleToOrg = (item: Specialty, targetOrgId: string) =>
      (Boolean(item.isGlobalCatalog) && !item.organizationId) || item.organizationId === targetOrgId;

    if (organizationId !== undefined) {
      const trimmed = organizationId.trim();
      if (!trimmed) return [];
      if (trimmed === 'all') return items;
      return items.filter((item) => isVisibleToOrg(item, trimmed));
    }
    if (hasCloudBackend()) {
      const cachedOrgId = getCachedOrganizationId()?.trim();
      if (isUuidString(cachedOrgId)) {
        return items.filter((item) => isVisibleToOrg(item, cachedOrgId));
      }
      return [];
    }
    return items;
  },
  saveSpecialty: (specialty: Specialty): void => {
    const list = StorageService.getSpecialties();
    const index = list.findIndex(s => s.id === specialty.id);
    if (index >= 0) {
      list[index] = specialty;
    } else {
      list.push(specialty);
    }
    setStored(STORAGE_KEYS.SPECIALTIES, list);
  },
  replaceSpecialtiesCache: (specialties: Specialty[]): void => {
    setStored(STORAGE_KEYS.SPECIALTIES, specialties);
  },

  // Professionals
  getProfessionals: (organizationId?: string): Professional[] =>
    filterByOrganizationScope(
      getStored<Professional[]>(
        STORAGE_KEYS.PROFESSIONALS,
        hasCloudBackend() ? [] : INITIAL_PROFESSIONALS
      ),
      organizationId
    ),
  saveProfessional: (professional: Professional): void => {
    const list = StorageService.getProfessionals();
    const index = list.findIndex(p => p.id === professional.id);
    if (index >= 0) {
      list[index] = professional;
    } else {
      list.push(professional);
    }
    setStored(STORAGE_KEYS.PROFESSIONALS, list);
  },
  replaceProfessionalsCache: (professionals: Professional[]): void => {
    setStored(STORAGE_KEYS.PROFESSIONALS, professionals);
  },

  // Services
  getServices: (organizationId?: string): Service[] =>
    filterByOrganizationScope(
      getStored<Service[]>(STORAGE_KEYS.SERVICES, hasCloudBackend() ? [] : INITIAL_SERVICES),
      organizationId
    ),
  replaceServicesCache: (services: Service[]): void => {
    setStored(STORAGE_KEYS.SERVICES, services);
  },
  saveService: (service: Service): void => {
    const list = StorageService.getServices();
    const index = list.findIndex(s => s.id === service.id);
    if (index >= 0) {
      list[index] = service;
    } else {
      list.push(service);
    }
    setStored(STORAGE_KEYS.SERVICES, list);
  },
  removeServiceFromCache: (serviceId: string): void => {
    const list = StorageService.getServices().filter((s) => s.id !== serviceId);
    setStored(STORAGE_KEYS.SERVICES, list);
  },

  // Patients (with duplicate CPF prevention, active-only default, and Model A/B sharing logic)
  getPatients: (
    branchFilterId?: string,
    options?: { includeInactive?: boolean; organizationId?: string }
  ): Patient[] => {
    const includeInactive = options?.includeInactive === true;
    const list = sortPatientsAlphabetically(
      filterByOrganizationScope(
        getStored<Patient[]>(STORAGE_KEYS.PATIENTS, []),
        options?.organizationId
      ).filter((p) => (includeInactive ? true : p.isActive !== false))
    );
    if (!branchFilterId || branchFilterId === 'all') return list;

    return list.filter(p => {
      if (p.originBranchId === branchFilterId) return true;
      if (p.sharingMode === 'model_b_shared' && p.authorizedBranchIds?.includes(branchFilterId)) {
        return true;
      }
      return false;
    });
  },
  findPatientByCpf: (
    cpf: string,
    options?: { includeInactive?: boolean }
  ): Patient | undefined => {
    const normalizedCpf = cpf.replace(/\D/g, '');
    if (!normalizedCpf) return undefined;
    const includeInactive = options?.includeInactive === true;
    const list = getStored<Patient[]>(STORAGE_KEYS.PATIENTS, []).filter((p) =>
      includeInactive ? true : p.isActive !== false
    );
    return list.find((p) => p.documentCpf.replace(/\D/g, '') === normalizedCpf);
  },
  savePatient: (patient: Patient): { success: boolean; message?: string } => {
    const list = getStored<Patient[]>(STORAGE_KEYS.PATIENTS, []);
    
    const normalizedCpf = patient.documentCpf.replace(/\D/g, '');
    const duplicate = list.find(p => p.id !== patient.id && p.documentCpf.replace(/\D/g, '') === normalizedCpf);
    if (duplicate) {
      return { 
        success: false, 
        message: `Já existe um paciente cadastrado com este CPF (${duplicate.fullName} na filial ${duplicate.originBranchId}). Evite duplicidades.` 
      };
    }

    const index = list.findIndex(p => p.id === patient.id);
    if (index >= 0) {
      list[index] = patient;
    } else {
      list.unshift(patient);
    }
    setStored(STORAGE_KEYS.PATIENTS, list);
    
    StorageService.addAuditLog({
      action: index >= 0 ? 'Atualizou Paciente' : 'Cadastrou Novo Paciente',
      entity: 'Paciente',
      entityId: patient.id,
      details: `${patient.fullName} (${patient.documentCpf}) - Filial Origem: ${patient.originBranchId}`,
    });

    return { success: true };
  },
  upsertPatientByCpf: (patient: Patient): Patient => {
    const list = getStored<Patient[]>(STORAGE_KEYS.PATIENTS, []);
    const normalizedCpf = patient.documentCpf.replace(/\D/g, '');
    const existingIndex = list.findIndex(
      p => p.documentCpf.replace(/\D/g, '') === normalizedCpf
    );

    if (existingIndex >= 0) {
      const existing = list[existingIndex];
      if (existing.isActive === false) {
        return existing;
      }
      const merged: Patient = {
        ...existing,
        fullName: patient.fullName || existing.fullName,
        phone: patient.phone || existing.phone,
        whatsapp: patient.whatsapp || existing.whatsapp,
        email: patient.email || existing.email,
        administrativeNotes: patient.administrativeNotes || existing.administrativeNotes,
        isActive: existing.isActive,
      };
      list[existingIndex] = merged;
      setStored(STORAGE_KEYS.PATIENTS, list);
      return merged;
    }

    list.unshift(patient);
    setStored(STORAGE_KEYS.PATIENTS, list);
    StorageService.addAuditLog({
      action: 'Paciente Cadastrado via Agenda Online',
      entity: 'Paciente',
      entityId: patient.id,
      details: `${patient.fullName} (${patient.documentCpf}) - Origem: Agendamento Online`,
    });
    return patient;
  },

  // Appointments
  getAppointments: (branchFilterId?: string, organizationId?: string): Appointment[] => {
    const list = filterByOrganizationScope(
      getStored<Appointment[]>(STORAGE_KEYS.APPOINTMENTS, []),
      organizationId
    );
    if (!branchFilterId || branchFilterId === 'all') return list;
    return list.filter(a => a.branchId === branchFilterId);
  },
  saveAppointment: (appointment: Appointment): { success: boolean; message?: string } => {
    const list = getStored<Appointment[]>(STORAGE_KEYS.APPOINTMENTS, []);

    if (!appointment.isOverbook && appointment.status !== 'cancelled') {
      const conflict = list.find(a => 
        a.id !== appointment.id &&
        a.professionalId === appointment.professionalId &&
        a.branchId === appointment.branchId &&
        a.status !== 'cancelled' &&
        new Date(a.startTime).getTime() < new Date(appointment.endTime).getTime() &&
        new Date(a.endTime).getTime() > new Date(appointment.startTime).getTime()
      );
      if (conflict) {
        return {
          success: false,
          message: `Conflito de horário! O profissional já possui uma consulta com ${conflict.patientName} no mesmo intervalo. Marque como "Encaixe" se desejar forçar.`
        };
      }
    }

    const index = list.findIndex(a => a.id === appointment.id);
    if (index >= 0) {
      list[index] = appointment;
    } else {
      list.unshift(appointment);
    }
    setStored(STORAGE_KEYS.APPOINTMENTS, list);

    StorageService.addAuditLog({
      action: index >= 0 ? `Atualizou Consulta (${appointment.status})` : 'Novo Agendamento Criado',
      entity: 'Agendamento',
      entityId: appointment.id,
      details: `Paciente: ${appointment.patientName} com ${appointment.professionalName} em ${new Date(appointment.startTime).toLocaleString('pt-BR')}`,
    });

    return { success: true };
  },
  updateAppointmentStatus: (id: string, status: AppointmentStatus, cancellationReason?: string): void => {
    const list = StorageService.getAppointments();
    const apt = list.find(a => a.id === id);
    if (apt) {
      apt.status = status;
      if (status === 'cancelled' && cancellationReason) {
        apt.cancellationReason = cancellationReason;
      } else if (status === 'scheduled' || status === 'confirmed') {
        apt.cancellationReason = undefined;
      }
      setStored(STORAGE_KEYS.APPOINTMENTS, list);

      StorageService.addAuditLog({
        action: `Status alterado para: ${status}`,
        entity: 'Agendamento',
        entityId: id,
        details: `Paciente ${apt.patientName}. ${cancellationReason ? `Motivo: ${cancellationReason}` : ''}`,
      });
    }
  },

  // Waitlist
  getWaitlist: (branchFilterId?: string, organizationId?: string): WaitlistEntry[] => {
    const list = filterByOrganizationScope(
      getStored<WaitlistEntry[]>(STORAGE_KEYS.WAITLIST, []),
      organizationId
    );
    if (!branchFilterId || branchFilterId === 'all') return list;
    return list.filter(w => w.branchId === branchFilterId);
  },
  saveWaitlistEntry: (entry: WaitlistEntry): void => {
    const list = StorageService.getWaitlist();
    const index = list.findIndex(w => w.id === entry.id);
    if (index >= 0) {
      list[index] = entry;
    } else {
      list.unshift(entry);
    }
    setStored(STORAGE_KEYS.WAITLIST, list);
  },
  removeWaitlistEntry: (id: string): void => {
    const list = StorageService.getWaitlist().filter(w => w.id !== id);
    setStored(STORAGE_KEYS.WAITLIST, list);
  },

  // Medical Records (Electronic Health Record - CFM 1.638/2002 e 1.821/2007)
  getMedicalRecords: (patientId?: string): MedicalRecordEntry[] => {
    const list = getStored<MedicalRecordEntry[]>(STORAGE_KEYS.MEDICAL_RECORDS, []);
    if (!patientId) return list;
    return list.filter(r => r.patientId === patientId);
  },

  saveMedicalRecord: (record: MedicalRecordEntry): { success: boolean; message?: string } => {
    const list = getStored<MedicalRecordEntry[]>(STORAGE_KEYS.MEDICAL_RECORDS, []);
    const index = list.findIndex(r => r.id === record.id);
    
    if (index >= 0) {
      const existing = list[index];
      if (existing.status === 'signed' && existing.isSigned) {
        return {
          success: false,
          message: 'Conformidade CFM (Resolução nº 1.821/2007): Uma evolução médica assinada é imutável e não pode ser editada. Adicione um "Adendo / Errata" para correções.'
        };
      }
      list[index] = { ...record, updatedAt: new Date().toISOString() };
    } else {
      list.unshift(record);
    }
    
    setStored(STORAGE_KEYS.MEDICAL_RECORDS, list);

    const summaryPreview = (
      record.consultationType === 'free_text'
        ? record.evolutionNotes || record.chiefComplaint || ''
        : record.chiefComplaint || record.evolutionNotes || ''
    )
      .trim()
      .substring(0, 60);

    StorageService.addAuditLog({
      action: index >= 0 
        ? `Atualizou Evolução (${record.status === 'signed' ? 'Finalizada/Assinada' : 'Rascunho'})` 
        : `Novo Registro de Prontuário (${record.status === 'signed' ? 'Assinado' : 'Rascunho'})`,
      entity: 'Prontuário',
      entityId: record.id,
      details: `Profissional: ${record.professionalName} (${record.professionalCouncilNumber || 'CRM'}) - ${record.consultationType === 'free_text' ? 'Evolução Livre' : 'SOAP'}: ${summaryPreview || 'Sem resumo'}...`,
    });

    return { success: true };
  },

  addMedicalRecordAddendum: (recordId: string, addendum: MedicalRecordAddendum): { success: boolean; message?: string } => {
    const list = getStored<MedicalRecordEntry[]>(STORAGE_KEYS.MEDICAL_RECORDS, []);
    const index = list.findIndex(r => r.id === recordId);
    if (index === -1) {
      return { success: false, message: 'Registro clínico original não encontrado.' };
    }

    const record = list[index];
    if (!record.addendums) {
      record.addendums = [];
    }

    record.addendums.push(addendum);
    record.updatedAt = new Date().toISOString();
    list[index] = record;
    setStored(STORAGE_KEYS.MEDICAL_RECORDS, list);

    StorageService.addAuditLog({
      action: 'Adicionou Adendo / Errata ao Prontuário (CFM 1.821/2007)',
      entity: 'Prontuário',
      entityId: record.id,
      details: `Adendo por ${addendum.authorName} (${addendum.authorCouncilNumber}): ${addendum.note.substring(0, 60)}...`,
    });

    return { success: true };
  },

  // Prescrições e Receituários (Portaria ANVISA 344/98 e Receitas Simples)
  getPrescriptions: (patientId?: string): Prescription[] => {
    const list = getStored<Prescription[]>(STORAGE_KEYS.PRESCRIPTIONS, []);
    if (!patientId) return list;
    return list.filter(p => p.patientId === patientId);
  },
  savePrescription: (prescription: Prescription): void => {
    const list = getStored<Prescription[]>(STORAGE_KEYS.PRESCRIPTIONS, []);
    const index = list.findIndex(p => p.id === prescription.id);
    if (index >= 0) {
      list[index] = prescription;
    } else {
      list.unshift(prescription);
    }
    setStored(STORAGE_KEYS.PRESCRIPTIONS, list);

    StorageService.addAuditLog({
      action: `Emissão de Receita (${prescription.type === 'controle_especial' ? 'Controle Especial ANVISA 344/98' : 'Simples'})`,
      entity: 'Prescrição',
      entityId: prescription.id,
      details: `Paciente: ${prescription.patientName} - ${prescription.items.length} medicamento(s) prescritos por ${prescription.professionalName}`,
    });
  },

  // Atestados Médicos e Declarações (Resolução CFM nº 1.658/2002)
  getCertificates: (patientId?: string): MedicalCertificate[] => {
    const list = getStored<MedicalCertificate[]>(STORAGE_KEYS.CERTIFICATES, []);
    if (!patientId) return list;
    return list.filter(c => c.patientId === patientId);
  },
  saveCertificate: (certificate: MedicalCertificate): void => {
    const list = getStored<MedicalCertificate[]>(STORAGE_KEYS.CERTIFICATES, []);
    const index = list.findIndex(c => c.id === certificate.id);
    if (index >= 0) {
      list[index] = certificate;
    } else {
      list.unshift(certificate);
    }
    setStored(STORAGE_KEYS.CERTIFICATES, list);

    StorageService.addAuditLog({
      action: `Emissão de Atestado Médico (${certificate.type.toUpperCase()})`,
      entity: 'Atestado',
      entityId: certificate.id,
      details: `Paciente: ${certificate.patientName} - CID-10: ${certificate.showCidOnPrint ? certificate.cid10Code : 'Oculto a pedido do sigilo CFM'} - Médico: ${certificate.professionalName}`,
    });
  },

  // Pedidos de Exames (Lab Orders)
  getLabOrders: (patientId?: string): LabOrder[] => {
    const list = getStored<LabOrder[]>(STORAGE_KEYS.LAB_ORDERS, []);
    if (!patientId) return list;
    return list.filter(o => o.patientId === patientId);
  },
  saveLabOrder: (order: LabOrder): void => {
    const list = getStored<LabOrder[]>(STORAGE_KEYS.LAB_ORDERS, []);
    const index = list.findIndex(o => o.id === order.id);
    if (index >= 0) {
      list[index] = order;
    } else {
      list.unshift(order);
    }
    setStored(STORAGE_KEYS.LAB_ORDERS, list);

    StorageService.addAuditLog({
      action: 'Emissão de Solicitação de Exames',
      entity: 'Exames',
      entityId: order.id,
      details: `Paciente: ${order.patientName} - ${order.items.length} exames solicitados por ${order.professionalName}`,
    });
  },

  // Resultados de Exames (Exam Results)
  getExamResults: (patientId?: string): ExamResult[] => {
    const list = getStored<ExamResult[]>(STORAGE_KEYS.EXAM_RESULTS, []);
    if (!patientId) return list;
    return list.filter(r => r.patientId === patientId);
  },
  saveExamResult: (result: ExamResult): void => {
    const list = getStored<ExamResult[]>(STORAGE_KEYS.EXAM_RESULTS, []);
    const index = list.findIndex(r => r.id === result.id);
    if (index >= 0) {
      list[index] = result;
    } else {
      list.unshift(result);
    }
    setStored(STORAGE_KEYS.EXAM_RESULTS, list);

    StorageService.addAuditLog({
      action: 'Registro de Resultado de Exame',
      entity: 'Exames',
      entityId: result.id,
      details: `${result.examName} - Laboratório: ${result.laboratoryName} - Status: ${result.status}`,
    });
  },

  // Documentos Médicos Anexos (Laudos externos, PDFs, imagens clínicas)
  getMedicalDocuments: (patientId?: string): MedicalDocument[] => {
    const list = getStored<MedicalDocument[]>(STORAGE_KEYS.MEDICAL_DOCUMENTS, []);
    if (!patientId) return list;
    return list.filter(d => d.patientId === patientId);
  },
  saveMedicalDocument: (doc: MedicalDocument): void => {
    const list = getStored<MedicalDocument[]>(STORAGE_KEYS.MEDICAL_DOCUMENTS, []);
    const index = list.findIndex(d => d.id === doc.id);
    if (index >= 0) {
      list[index] = doc;
    } else {
      list.unshift(doc);
    }
    setStored(STORAGE_KEYS.MEDICAL_DOCUMENTS, list);

    StorageService.addAuditLog({
      action: 'Anexou Documento Médico ao Prontuário',
      entity: 'Documento Médico',
      entityId: doc.id,
      details: `${doc.title} (${doc.fileName})`,
    });
  },
  deleteMedicalDocument: (docId: string): void => {
    const list = getStored<MedicalDocument[]>(STORAGE_KEYS.MEDICAL_DOCUMENTS, []).filter(d => d.id !== docId);
    setStored(STORAGE_KEYS.MEDICAL_DOCUMENTS, list);
  },

  // Helpers de sincronização de cache com o Supabase (ClinicalCloudService)
  replacePatientsCache: (patients: Patient[]): void => {
    setStored(STORAGE_KEYS.PATIENTS, patients);
  },
  upsertPatientCacheById: (patient: Patient, replaceLegacyId?: string): void => {
    const list = getStored<Patient[]>(STORAGE_KEYS.PATIENTS, []);
    const filtered = list.filter(
      p => p.id !== patient.id && (!replaceLegacyId || p.id !== replaceLegacyId)
    );
    filtered.unshift(patient);
    setStored(STORAGE_KEYS.PATIENTS, filtered);
  },
  getAnamnesisRecords: (patientId?: string): PatientAnamnesisEntry[] => {
    const list = getStored<PatientAnamnesisEntry[]>(STORAGE_KEYS.ANAMNESIS_RECORDS, []);
    if (!patientId) return list;
    return list.filter((r) => r.patientId === patientId);
  },
  saveAnamnesisRecord: (entry: PatientAnamnesisEntry): void => {
    const list = getStored<PatientAnamnesisEntry[]>(STORAGE_KEYS.ANAMNESIS_RECORDS, []);
    const index = list.findIndex((r) => r.id === entry.id);
    if (index >= 0) {
      list[index] = entry;
    } else {
      list.unshift(entry);
    }
    setStored(STORAGE_KEYS.ANAMNESIS_RECORDS, list);
  },
  getAnthropometryMeasurements: (patientId?: string): AnthropometricMeasurement[] => {
    const list = getStored<AnthropometricMeasurement[]>(STORAGE_KEYS.ANTHROPOMETRY_MEASUREMENTS, []);
    if (!patientId) return list;
    return list.filter((m) => m.patientId === patientId);
  },
  saveAnthropometryMeasurement: (measurement: AnthropometricMeasurement): void => {
    const list = getStored<AnthropometricMeasurement[]>(STORAGE_KEYS.ANTHROPOMETRY_MEASUREMENTS, []);
    const index = list.findIndex((m) => m.id === measurement.id);
    if (index >= 0) {
      list[index] = measurement;
    } else {
      list.unshift(measurement);
    }
    setStored(STORAGE_KEYS.ANTHROPOMETRY_MEASUREMENTS, list);
  },

  replacePatientClinicalCache: (
    patientId: string,
    bundle: {
      records: MedicalRecordEntry[];
      prescriptions: Prescription[];
      certificates: MedicalCertificate[];
      labOrders: LabOrder[];
      examResults: ExamResult[];
      documents: MedicalDocument[];
      anamnesisRecords?: PatientAnamnesisEntry[];
      anthropometryMeasurements?: AnthropometricMeasurement[];
    }
  ): void => {
    const mergeForPatient = <T extends { patientId: string }>(key: string, incoming: T[]) => {
      const others = getStored<T[]>(key, []).filter(item => item.patientId !== patientId);
      setStored(key, [...incoming, ...others]);
    };

    mergeForPatient(STORAGE_KEYS.MEDICAL_RECORDS, bundle.records);
    mergeForPatient(STORAGE_KEYS.PRESCRIPTIONS, bundle.prescriptions);
    mergeForPatient(STORAGE_KEYS.CERTIFICATES, bundle.certificates);
    mergeForPatient(STORAGE_KEYS.LAB_ORDERS, bundle.labOrders);
    mergeForPatient(STORAGE_KEYS.EXAM_RESULTS, bundle.examResults);
    mergeForPatient(STORAGE_KEYS.MEDICAL_DOCUMENTS, bundle.documents);
    if (bundle.anamnesisRecords) {
      mergeForPatient(STORAGE_KEYS.ANAMNESIS_RECORDS, bundle.anamnesisRecords);
    }
    if (bundle.anthropometryMeasurements) {
      mergeForPatient(STORAGE_KEYS.ANTHROPOMETRY_MEASUREMENTS, bundle.anthropometryMeasurements);
    }
  },

  // Message Templates & Logs
  getTemplates: (): MessageTemplate[] => {
    const stored = getStored<MessageTemplate[]>(STORAGE_KEYS.TEMPLATES, INITIAL_TEMPLATES);
    if (!Array.isArray(stored) || stored.length === 0) {
      return INITIAL_TEMPLATES;
    }
    const existingIds = new Set(stored.map((t) => t.id));
    const existingCategories = new Set(stored.map((t) => t.category));
    const missingDefaults = INITIAL_TEMPLATES.filter(
      (def) => !existingIds.has(def.id) && !existingCategories.has(def.category)
    );
    if (missingDefaults.length > 0) {
      const merged = [...stored, ...missingDefaults];
      setStored(STORAGE_KEYS.TEMPLATES, merged);
      return merged;
    }
    return stored;
  },
  saveTemplate: (template: MessageTemplate): void => {
    const extractedVars = Array.from(
      new Set(
        Array.from(template.content.matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g)).map(
          (m) => m[1]
        )
      )
    );
    const normalized: MessageTemplate = {
      ...template,
      variables: extractedVars.length > 0 ? extractedVars : template.variables || [],
    };
    const list = StorageService.getTemplates();
    const index = list.findIndex((t) => t.id === normalized.id);
    if (index >= 0) {
      list[index] = normalized;
    } else {
      list.unshift(normalized);
    }
    setStored(STORAGE_KEYS.TEMPLATES, list);
  },
  fetchTemplatesFromCloud: async (tenantHints?: {
    organizationId?: string;
    slug?: string;
  }): Promise<{
    templates: MessageTemplate[];
    source: 'cloud' | 'local';
    organizationId?: string;
    error?: string;
  }> => {
    const localTemplates = StorageService.getTemplates();
    const supabase = getSupabase();
    if (!supabase) {
      return { templates: localTemplates, source: 'local' };
    }

    const isUuid = (val?: string) =>
      Boolean(
        val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
      );

    try {
      let supaOrgId: string | undefined = isUuid(tenantHints?.organizationId)
        ? tenantHints?.organizationId
        : undefined;

      if (!supaOrgId) {
        const localOrg = StorageService.getOrganization();
        const orgSlug = (tenantHints?.slug || localOrg.slug || '').trim().toLowerCase();
        if (orgSlug) {
          const { data: orgRow } = await supabase
            .from('organizations')
            .select('id')
            .eq('slug', orgSlug)
            .limit(1)
            .maybeSingle();

          if (orgRow?.id) {
            supaOrgId = String(orgRow.id);
          }
        }
      }

      if (!supaOrgId) {
        return { templates: localTemplates, source: 'local' };
      }

      const mapRow = (row: Record<string, unknown>): MessageTemplate => ({
        id: String(row.id),
        organizationId: String(row.organization_id || supaOrgId),
        name: String(row.name || 'Modelo sem título'),
        category: (row.category as MessageTemplate['category']) || 'custom',
        channel: (row.channel as MessageTemplate['channel']) || 'whatsapp',
        content: String(row.content || ''),
        variables: Array.isArray(row.variables)
          ? (row.variables as string[])
          : [
              'nome_paciente',
              'nome_clinica',
              'nome_profissional',
              'data_consulta',
              'horario_consulta',
              'endereco_filial',
            ],
        isActive: row.is_active !== false,
        createdAt: row.created_at ? String(row.created_at) : undefined,
        updatedAt: row.updated_at ? String(row.updated_at) : undefined,
      });

      const { data, error } = await supabase
        .from('message_templates')
        .select('*')
        .eq('organization_id', supaOrgId)
        .order('created_at', { ascending: true });

      if (error) {
        console.warn('Erro ao carregar public.message_templates:', error.message);
        return {
          templates: localTemplates,
          source: 'local',
          organizationId: supaOrgId,
          error: error.message,
        };
      }

      if (data && data.length > 0) {
        const mapped = data.map((row) => mapRow(row as Record<string, unknown>));
        setStored(STORAGE_KEYS.TEMPLATES, mapped);
        return { templates: mapped, source: 'cloud', organizationId: supaOrgId };
      }

      // First load for this tenant: seed defaults in public.message_templates so ERP and n8n stay synchronized
      const nowIso = new Date().toISOString();
      const seedPayload = localTemplates.map((tpl) => ({
        organization_id: supaOrgId,
        name: tpl.name.trim(),
        category: tpl.category || 'custom',
        channel: tpl.channel || 'whatsapp',
        content: tpl.content,
        variables: tpl.variables || [],
        is_active: tpl.isActive !== false,
        updated_at: nowIso,
      }));

      let seedRes = await supabase.from('message_templates').upsert(seedPayload).select('*');
      if (seedRes.error && /updated_at/i.test(seedRes.error.message)) {
        const seedWithoutUpdatedAt = seedPayload.map(({ updated_at: _u, ...rest }) => rest);
        seedRes = await supabase
          .from('message_templates')
          .upsert(seedWithoutUpdatedAt)
          .select('*');
      }

      if (!seedRes.error && seedRes.data && seedRes.data.length > 0) {
        const mappedSeed = seedRes.data.map((row) => mapRow(row as Record<string, unknown>));
        setStored(STORAGE_KEYS.TEMPLATES, mappedSeed);
        return { templates: mappedSeed, source: 'cloud', organizationId: supaOrgId };
      }

      return {
        templates: localTemplates,
        source: 'local',
        organizationId: supaOrgId,
        error: seedRes.error?.message,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Aviso ao buscar modelos na nuvem.';
      console.warn('Aviso ao buscar modelos de mensagens na nuvem:', msg);
      return { templates: localTemplates, source: 'local', error: msg };
    }
  },
  saveTemplateToCloud: async (
    template: MessageTemplate,
    tenantHints?: { organizationId?: string; slug?: string }
  ): Promise<{ template: MessageTemplate; syncedCloud: boolean; error?: string }> => {
    const nowIso = new Date().toISOString();
    const extractedVars = Array.from(
      new Set(
        Array.from(template.content.matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g)).map(
          (m) => m[1]
        )
      )
    );
    const prepared: MessageTemplate = {
      ...template,
      variables: extractedVars.length > 0 ? extractedVars : template.variables || [],
      updatedAt: nowIso,
    };

    StorageService.saveTemplate(prepared);
    StorageService.addAuditLog({
      action: 'Salvou Modelo de Mensagem',
      entity: 'Comunicação',
      entityId: prepared.id,
      details: `Modelo "${prepared.name}" (${prepared.category})`,
    });

    const supabase = getSupabase();
    if (!supabase) {
      return {
        template: prepared,
        syncedCloud: false,
        error: 'Cliente Supabase não configurado neste ambiente.',
      };
    }

    const isUuid = (val?: string) =>
      Boolean(
        val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
      );

    const generateUuid = (): string => {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
      }
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
      });
    };

    try {
      let supaOrgId: string | undefined = isUuid(tenantHints?.organizationId)
        ? tenantHints?.organizationId
        : isUuid(prepared.organizationId)
          ? prepared.organizationId
          : undefined;

      if (!supaOrgId) {
        const orgSlug = (tenantHints?.slug || StorageService.getOrganization().slug || '')
          .trim()
          .toLowerCase();

        if (orgSlug) {
          const { data: orgRow } = await supabase
            .from('organizations')
            .select('id')
            .eq('slug', orgSlug)
            .limit(1)
            .maybeSingle();
          if (orgRow?.id) {
            supaOrgId = String(orgRow.id);
          }
        }
      }

      if (!supaOrgId) {
        return {
          template: prepared,
          syncedCloud: false,
          error: 'Organização ativa não localizada no Supabase (public.organizations).',
        };
      }

      let targetUuid: string | undefined = isUuid(prepared.id) ? prepared.id : undefined;

      if (!targetUuid) {
        const { data: byName } = await supabase
          .from('message_templates')
          .select('id')
          .eq('organization_id', supaOrgId)
          .eq('name', prepared.name.trim())
          .limit(1)
          .maybeSingle();

        if (byName?.id) {
          targetUuid = String(byName.id);
        } else if (prepared.category && prepared.category !== 'custom') {
          const { data: byCategory } = await supabase
            .from('message_templates')
            .select('id')
            .eq('organization_id', supaOrgId)
            .eq('category', prepared.category)
            .limit(1)
            .maybeSingle();
          if (byCategory?.id) {
            targetUuid = String(byCategory.id);
          }
        }
      }

      if (!targetUuid) {
        targetUuid = generateUuid();
      }

      const upsertPayload = {
        id: targetUuid,
        organization_id: supaOrgId,
        name: prepared.name.trim(),
        category: prepared.category || 'custom',
        channel: prepared.channel || 'whatsapp',
        content: prepared.content,
        variables: prepared.variables,
        is_active: prepared.isActive !== false,
        updated_at: nowIso,
      };

      let { data: upsertedRow, error: upsertErr } = await supabase
        .from('message_templates')
        .upsert(upsertPayload, { onConflict: 'id' })
        .select('*')
        .maybeSingle();

      // Fallback if remote table doesn't have updated_at migrated yet
      if (upsertErr && /updated_at/i.test(upsertErr.message)) {
        const { updated_at: _omitted, ...legacyPayload } = upsertPayload;
        const retry = await supabase
          .from('message_templates')
          .upsert(legacyPayload, { onConflict: 'id' })
          .select('*')
          .maybeSingle();
        upsertedRow = retry.data;
        upsertErr = retry.error;
      }

      if (upsertErr) {
        console.warn('Erro no upsert em public.message_templates:', upsertErr.message);
        return { template: prepared, syncedCloud: false, error: upsertErr.message };
      }

      const synced: MessageTemplate = {
        ...prepared,
        id: upsertedRow?.id ? String(upsertedRow.id) : targetUuid,
        organizationId: upsertedRow?.organization_id
          ? String(upsertedRow.organization_id)
          : supaOrgId,
        createdAt: upsertedRow?.created_at ? String(upsertedRow.created_at) : prepared.createdAt,
        updatedAt: upsertedRow?.updated_at ? String(upsertedRow.updated_at) : nowIso,
      };

      const updatedList = StorageService.getTemplates().map((t) =>
        t.id === prepared.id || t.id === synced.id ? synced : t
      );
      setStored(STORAGE_KEYS.TEMPLATES, updatedList);

      return { template: synced, syncedCloud: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao salvar modelo na nuvem.';
      return { template: prepared, syncedCloud: false, error: msg };
    }
  },
  getMessages: (): MessageLog[] => getStored<MessageLog[]>(STORAGE_KEYS.MESSAGES, []),
  sendMessage: (msg: Omit<MessageLog, 'id' | 'sentAt'>): MessageLog => {
    const fullMsg: MessageLog = {
      ...msg,
      id: `msg_${Date.now()}`,
      sentAt: new Date().toISOString(),
    };
    const list = StorageService.getMessages();
    list.unshift(fullMsg);
    setStored(STORAGE_KEYS.MESSAGES, list);

    StorageService.addAuditLog({
      action: `Envio de Mensagem WhatsApp (${fullMsg.status})`,
      entity: 'Comunicação',
      entityId: fullMsg.id,
      details: `Destinatário: ${fullMsg.patientName} (${fullMsg.recipientPhone})`,
    });

    return fullMsg;
  },
  sendMessageToCloud: async (
    msg: Omit<MessageLog, 'id' | 'sentAt'>
  ): Promise<{ message: MessageLog; syncedCloud: boolean; error?: string }> => {
    const localMsg = StorageService.sendMessage(msg);
    const supabase = getSupabase();
    if (!supabase) {
      return { message: localMsg, syncedCloud: false };
    }

    const isUuid = (val?: string) =>
      Boolean(
        val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
      );

    try {
      const localOrg = StorageService.getOrganization();
      let supaOrgId = isUuid(msg.organizationId)
        ? msg.organizationId
        : isUuid(localOrg.id)
          ? localOrg.id
          : undefined;
      if (!supaOrgId && localOrg.slug) {
        const orgSlug = localOrg.slug.trim().toLowerCase();
        const { data: orgRow } = await supabase
          .from('organizations')
          .select('id')
          .eq('slug', orgSlug)
          .limit(1)
          .maybeSingle();
        if (orgRow?.id) {
          supaOrgId = String(orgRow.id);
        }
      }

      if (!supaOrgId) {
        return { message: localMsg, syncedCloud: false };
      }

      let supaBranchId: string | null = isUuid(msg.branchId) ? msg.branchId! : null;
      if (!supaBranchId) {
        const { data: brRow } = await supabase
          .from('branches')
          .select('id')
          .eq('organization_id', supaOrgId)
          .limit(1)
          .maybeSingle();
        if (brRow?.id) supaBranchId = String(brRow.id);
      }

      let supaPatientId: string | null = isUuid(msg.patientId) ? msg.patientId! : null;
      if (!supaPatientId && msg.patientId) {
        const localPatient = StorageService.getPatients().find((p) => p.id === msg.patientId);
        if (localPatient?.documentCpf) {
          const cleanCpf = localPatient.documentCpf.replace(/\D/g, '');
          const { data: patRow } = await supabase
            .from('patients')
            .select('id')
            .eq('organization_id', supaOrgId)
            .or(`document_cpf.eq.${localPatient.documentCpf},document_cpf.eq.${cleanCpf}`)
            .limit(1)
            .maybeSingle();
          if (patRow?.id) supaPatientId = String(patRow.id);
        }
      }

      const supaAppointmentId: string | null = isUuid(msg.appointmentId)
        ? msg.appointmentId!
        : null;

      const { data: insertedRow, error: insertErr } = await supabase
        .from('messages')
        .insert({
          organization_id: supaOrgId,
          branch_id: supaBranchId,
          patient_id: supaPatientId,
          appointment_id: supaAppointmentId,
          channel: msg.channel || 'whatsapp',
          recipient_phone: msg.recipientPhone,
          direction: msg.direction || 'outbound',
          content: msg.content,
          status: msg.status || 'sent',
          sent_at: localMsg.sentAt,
        })
        .select('id, sent_at')
        .maybeSingle();

      if (insertErr) {
        console.warn('Aviso ao salvar mensagem em public.messages:', insertErr.message);
        return { message: localMsg, syncedCloud: false, error: insertErr.message };
      }

      if (insertedRow?.id) {
        const syncedMsg: MessageLog = {
          ...localMsg,
          id: String(insertedRow.id),
          sentAt: insertedRow.sent_at ? String(insertedRow.sent_at) : localMsg.sentAt,
        };
        const currentList = StorageService.getMessages().map((item) =>
          item.id === localMsg.id ? syncedMsg : item
        );
        setStored(STORAGE_KEYS.MESSAGES, currentList);
        return { message: syncedMsg, syncedCloud: true };
      }

      return { message: localMsg, syncedCloud: true };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.warn('Aviso ao persistir mensagem no Supabase:', errMsg);
      return { message: localMsg, syncedCloud: false, error: errMsg };
    }
  },
  fetchMessagesFromCloud: async (organizationId?: string): Promise<MessageLog[]> => {
    const localList = filterByOrganizationScope(StorageService.getMessages(), organizationId);
    const supabase = getSupabase();
    if (!supabase) return localList;

    const isUuid = (val?: string) =>
      Boolean(
        val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
      );

    const targetOrgId = isUuid(organizationId)
      ? String(organizationId).trim()
      : isUuid(StorageService.getOrganization().id)
        ? StorageService.getOrganization().id
        : undefined;

    if (!targetOrgId) {
      return [];
    }

    try {
      const { data, error } = await supabase
        .from('messages')
        .select('*, patients(full_name)')
        .eq('organization_id', targetOrgId)
        .order('sent_at', { ascending: false })
        .limit(100);

      if (error || !data) {
        return localList;
      }

      const localPatients = StorageService.getPatients(undefined, { organizationId: targetOrgId });
      const cloudMapped: MessageLog[] = (data as Array<Record<string, unknown>>).map((row) => {
        const joinedPat = row.patients as { full_name?: string } | null | undefined;
        const patientId = row.patient_id ? String(row.patient_id) : undefined;
        const recipientPhone = String(row.recipient_phone || '');
        const cleanRecipient = recipientPhone.replace(/\D/g, '');
        const matchedLocalPatient =
          localPatients.find((p) => p.id === patientId) ||
          localPatients.find((p) => {
            const pDigits = (p.whatsapp || p.phone).replace(/\D/g, '');
            return pDigits && cleanRecipient.endsWith(pDigits.slice(-8));
          });

        const rawStatus = String(row.status || 'delivered');
        const status: MessageLog['status'] =
          rawStatus === 'sent' || rawStatus === 'delivered' || rawStatus === 'read' || rawStatus === 'failed'
            ? rawStatus
            : 'delivered';

        return {
          id: String(row.id),
          organizationId: String(row.organization_id || StorageService.getOrganization().id || ''),
          branchId: row.branch_id ? String(row.branch_id) : undefined,
          patientId,
          appointmentId: row.appointment_id ? String(row.appointment_id) : undefined,
          patientName: joinedPat?.full_name || matchedLocalPatient?.fullName || 'Paciente',
          recipientPhone,
          channel: (String(row.channel || 'whatsapp') as MessageLog['channel']),
          direction: (String(row.direction || 'outbound') as MessageLog['direction']),
          content: String(row.content || ''),
          status,
          sentAt: String(row.sent_at || row.created_at || new Date().toISOString()),
        };
      });

      const unsyncedLocal = localList.filter(
        (local) =>
          !isUuid(local.id) &&
          !cloudMapped.some(
            (cloud) =>
              cloud.content === local.content &&
              Math.abs(Date.parse(cloud.sentAt) - Date.parse(local.sentAt)) < 60000
          )
      );

      const merged = [...unsyncedLocal, ...cloudMapped].sort(
        (a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt)
      );
      setStored(STORAGE_KEYS.MESSAGES, merged);
      return merged;
    } catch {
      return localList;
    }
  },

  // =========================================================================
  // Gerenciador Inteligente de Automações WhatsApp (Gatilhos & Execuções)
  // =========================================================================

  getAutomationTriggers: (): WhatsAppAutomationTrigger[] => {
    runDataMigrationIfNeeded();
    const legacyClinic = getStored<Clinic>(STORAGE_KEYS.CLINIC, INITIAL_CLINIC);
    const legacyFlags = legacyClinic.automationTriggers;

    const mapLegacySeed = (def: WhatsAppAutomationTrigger): WhatsAppAutomationTrigger => {
      if (!legacyFlags) return def;
      let status = def.status;
      if (def.triggerCode === 'immediate_confirmation') {
        status = legacyFlags.immediateConfirmation ? 'active' : 'paused';
      } else if (def.triggerCode === 'confirmation_48h') {
        status = legacyFlags.confirmation48h ? 'active' : 'paused';
      } else if (def.triggerCode === 'reminder_24h') {
        status = legacyFlags.reminder24h ? 'active' : 'paused';
      } else if (def.triggerCode === 'auto_reply_confirm') {
        status = legacyFlags.autoReplyConfirm ? 'active' : 'paused';
      } else if (def.triggerCode === 'post_care') {
        status = legacyFlags.postCare ? 'active' : 'paused';
      }
      return { ...def, status };
    };

    let stored: WhatsAppAutomationTrigger[] = [];
    if (typeof window !== 'undefined') {
      const raw = localStorage.getItem(STORAGE_KEYS.AUTOMATION_TRIGGERS);
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) stored = parsed as WhatsAppAutomationTrigger[];
        } catch {
          stored = [];
        }
      }
    }

    if (stored.length === 0) {
      const seeded = INITIAL_AUTOMATION_TRIGGERS.map(mapLegacySeed);
      setStored(STORAGE_KEYS.AUTOMATION_TRIGGERS, seeded);
      return seeded;
    }

    // Ensure all 10 baseline triggerCodes exist at least once without creating duplicates
    const existingCodes = new Set(
      stored.map((t) => t.triggerCode).filter((c): c is string => Boolean(c))
    );
    const existingIds = new Set(stored.map((t) => t.id));
    const missingSeeds = INITIAL_AUTOMATION_TRIGGERS.filter(
      (def) =>
        !existingIds.has(def.id) && (!def.triggerCode || !existingCodes.has(def.triggerCode))
    ).map(mapLegacySeed);

    if (missingSeeds.length > 0) {
      const merged = [...stored, ...missingSeeds];
      setStored(STORAGE_KEYS.AUTOMATION_TRIGGERS, merged);
      return merged;
    }

    return stored;
  },

  saveAutomationTriggerLocal: (trigger: WhatsAppAutomationTrigger): WhatsAppAutomationTrigger => {
    const list = StorageService.getAutomationTriggers();
    const nowIso = new Date().toISOString();
    const prepared: WhatsAppAutomationTrigger = {
      ...trigger,
      updatedAt: nowIso,
      createdAt: trigger.createdAt || nowIso,
    };

    const idx = list.findIndex((t) => t.id === prepared.id);
    if (idx >= 0) {
      list[idx] = prepared;
    } else {
      list.unshift(prepared);
    }
    setStored(STORAGE_KEYS.AUTOMATION_TRIGGERS, list);

    // Keep legacy Clinic.automationTriggers flags synced for backward compatibility
    if (prepared.triggerCode) {
      const clinic = StorageService.getClinic();
      const currentFlags: AutomationTriggerSettings = clinic.automationTriggers || {
        immediateConfirmation: true,
        confirmation48h: true,
        reminder24h: true,
        autoReplyConfirm: true,
        postCare: true,
      };
      const isEnabled = prepared.status === 'active';
      const nextFlags: AutomationTriggerSettings = { ...currentFlags };
      let changed = false;
      if (prepared.triggerCode === 'immediate_confirmation') {
        nextFlags.immediateConfirmation = isEnabled;
        changed = true;
      } else if (prepared.triggerCode === 'confirmation_48h') {
        nextFlags.confirmation48h = isEnabled;
        changed = true;
      } else if (prepared.triggerCode === 'reminder_24h') {
        nextFlags.reminder24h = isEnabled;
        changed = true;
      } else if (prepared.triggerCode === 'auto_reply_confirm') {
        nextFlags.autoReplyConfirm = isEnabled;
        changed = true;
      } else if (prepared.triggerCode === 'post_care') {
        nextFlags.postCare = isEnabled;
        changed = true;
      }
      if (changed) {
        StorageService.updateClinic({ automationTriggers: nextFlags });
      }
    }

    return prepared;
  },

  fetchAutomationTriggersFromCloud: async (tenantHints?: {
    organizationId?: string;
    clinicId?: string;
    slug?: string;
  }): Promise<{
    triggers: WhatsAppAutomationTrigger[];
    source: 'cloud' | 'local';
    error?: string;
  }> => {
    const localTriggers = StorageService.getAutomationTriggers();
    const supabase = getSupabase();
    if (!supabase) {
      return { triggers: localTriggers, source: 'local' };
    }

    const isUuid = (val?: string | null) =>
      Boolean(
        val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
      );

    try {
      const localOrg = StorageService.getOrganization();
      let supaOrgId = isUuid(tenantHints?.organizationId)
        ? tenantHints?.organizationId
        : isUuid(localOrg.id)
          ? localOrg.id
          : undefined;

      if (!supaOrgId) {
        const orgSlug = (tenantHints?.slug || localOrg.slug || '').trim().toLowerCase();
        if (orgSlug) {
          const { data: orgRow } = await supabase
            .from('organizations')
            .select('id')
            .eq('slug', orgSlug)
            .limit(1)
            .maybeSingle();
          if (orgRow?.id) {
            supaOrgId = String(orgRow.id);
          }
        }
      }

      if (!supaOrgId) {
        return { triggers: localTriggers, source: 'local' };
      }

      const templates = StorageService.getTemplates();
      const mapRow = (row: Record<string, unknown>): WhatsAppAutomationTrigger => {
        const tplId = row.template_id ? String(row.template_id) : '';
        const tplCat = row.template_category
          ? (String(row.template_category) as MessageTemplate['category'])
          : undefined;
        const matchedTpl =
          templates.find((t) => t.id === tplId) ||
          (tplCat ? templates.find((t) => t.category === tplCat) : undefined);

        return {
          id: String(row.id),
          organizationId: String(row.organization_id || supaOrgId),
          clinicId: row.clinic_id ? String(row.clinic_id) : undefined,
          branchId: row.branch_id ? String(row.branch_id) : null,
          triggerCode: row.trigger_code ? String(row.trigger_code) : undefined,
          name: String(row.name || 'Gatilho sem nome'),
          description: String(row.description || ''),
          category: (row.category as WhatsAppAutomationTrigger['category']) || 'custom',
          eventType: (row.event_type as WhatsAppAutomationTrigger['eventType']) || 'custom',
          templateId: matchedTpl?.id || tplId,
          templateName: matchedTpl?.name,
          templateCategory: tplCat || matchedTpl?.category,
          status: (row.status as AutomationTriggerStatus) || 'active',
          totalSends: Number(row.total_sends || 1),
          intervalValue: Number(row.interval_value ?? 24),
          intervalUnit: (row.interval_unit as WhatsAppAutomationTrigger['intervalUnit']) || 'hours',
          maxDurationDays: Number(row.max_duration_days ?? 7),
          scheduleMode: (row.schedule_mode as WhatsAppAutomationTrigger['scheduleMode']) || 'relative',
          leadTimeValue: Number(row.lead_time_value ?? 0),
          leadTimeUnit: (row.lead_time_unit as WhatsAppAutomationTrigger['leadTimeUnit']) || 'hours',
          preferredSendTime: String(row.preferred_send_time || '09:00'),
          allowedDays: Array.isArray(row.allowed_days)
            ? (row.allowed_days as WhatsAppAutomationTrigger['allowedDays'])
            : ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
          windowStart: String(row.window_start || '08:00'),
          windowEnd: String(row.window_end || '20:00'),
          timezone: String(row.timezone || 'America/Sao_Paulo'),
          outsideWindowPolicy:
            (row.outside_window_policy as WhatsAppAutomationTrigger['outsideWindowPolicy']) ||
            'next_allowed_window',
          smartRules:
            row.smart_rules && typeof row.smart_rules === 'object'
              ? {
                  requireValidPhone: true,
                  skipCancelledAppointments: true,
                  stopOnAppointmentCancel: true,
                  stopOnAppointmentConfirm: false,
                  respectAppointmentStatus: true,
                  respectOriginBranch: true,
                  respectOrganizationIsolation: true,
                  minIntervalMinutesPerPatient: 120,
                  dailyLimitPerPatient: 3,
                  retryOnFailure: true,
                  maxRetries: 3,
                  preventDuplicates: true,
                  ...(row.smart_rules as Partial<WhatsAppAutomationTrigger['smartRules']>),
                }
              : INITIAL_AUTOMATION_TRIGGERS[0].smartRules,
          stepSchedule: Array.isArray(row.step_schedule)
            ? (row.step_schedule as WhatsAppAutomationTrigger['stepSchedule'])
            : [],
          createdAt: String(row.created_at || new Date().toISOString()),
          updatedAt: String(row.updated_at || new Date().toISOString()),
        };
      };

      const { data, error } = await supabase
        .from('whatsapp_automation_triggers')
        .select('*')
        .eq('organization_id', supaOrgId)
        .order('created_at', { ascending: true });

      if (error) {
        return { triggers: localTriggers, source: 'local', error: error.message };
      }

      if (data && data.length > 0) {
        const mapped = (data as Array<Record<string, unknown>>).map(mapRow);
        setStored(STORAGE_KEYS.AUTOMATION_TRIGGERS, mapped);
        return { triggers: mapped, source: 'cloud' };
      }

      // First cloud sync for this org: resolve template UUIDs + clinic UUID and seed initial triggers
      const { data: cloudTemplates } = await supabase
        .from('message_templates')
        .select('id, category, name')
        .eq('organization_id', supaOrgId);
      const { data: clinicRow } = await supabase
        .from('clinics')
        .select('id')
        .eq('organization_id', supaOrgId)
        .limit(1)
        .maybeSingle();

      const cloudTplList = (cloudTemplates || []) as Array<{
        id: string;
        category?: string;
        name?: string;
      }>;

      const seedRows = localTriggers.map((trig) => {
        const matchedCloudTpl =
          cloudTplList.find((ct) => ct.id === trig.templateId) ||
          cloudTplList.find((ct) => ct.category === trig.templateCategory) ||
          cloudTplList.find((ct) => ct.name === trig.templateName);

        return {
          organization_id: supaOrgId,
          clinic_id: clinicRow?.id || null,
          branch_id: isUuid(trig.branchId) ? trig.branchId : null,
          trigger_code: trig.triggerCode || null,
          name: trig.name,
          description: trig.description || null,
          category: trig.category,
          event_type: trig.eventType,
          template_id: matchedCloudTpl?.id || null,
          template_category: trig.templateCategory || null,
          status: trig.status,
          total_sends: trig.totalSends,
          interval_value: trig.intervalValue,
          interval_unit: trig.intervalUnit,
          max_duration_days: trig.maxDurationDays,
          schedule_mode: trig.scheduleMode,
          lead_time_value: trig.leadTimeValue,
          lead_time_unit: trig.leadTimeUnit,
          preferred_send_time: trig.preferredSendTime,
          allowed_days: trig.allowedDays,
          window_start: trig.windowStart,
          window_end: trig.windowEnd,
          timezone: trig.timezone || 'America/Sao_Paulo',
          outside_window_policy: trig.outsideWindowPolicy,
          smart_rules: trig.smartRules,
          step_schedule: trig.stepSchedule || [],
        };
      });

      const { data: insertedRows, error: seedErr } = await supabase
        .from('whatsapp_automation_triggers')
        .insert(seedRows)
        .select('*');

      if (!seedErr && insertedRows && insertedRows.length > 0) {
        const mappedSeed = (insertedRows as Array<Record<string, unknown>>).map(mapRow);
        setStored(STORAGE_KEYS.AUTOMATION_TRIGGERS, mappedSeed);
        return { triggers: mappedSeed, source: 'cloud' };
      }

      return {
        triggers: localTriggers,
        source: 'local',
        error: seedErr?.message,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { triggers: localTriggers, source: 'local', error: msg };
    }
  },

  saveAutomationTriggerToCloud: async (
    trigger: WhatsAppAutomationTrigger,
    tenantHints?: { organizationId?: string; clinicId?: string; slug?: string }
  ): Promise<{ trigger: WhatsAppAutomationTrigger; syncedCloud: boolean; error?: string }> => {
    const savedLocal = StorageService.saveAutomationTriggerLocal(trigger);
    StorageService.addAuditLog({
      action: 'Salvou Gatilho de Automação WhatsApp',
      entity: 'Comunicação',
      entityId: savedLocal.id,
      details: `Gatilho "${savedLocal.name}" (${savedLocal.status})`,
    });

    const supabase = getSupabase();
    if (!supabase) {
      return { trigger: savedLocal, syncedCloud: false };
    }

    const isUuid = (val?: string | null) =>
      Boolean(
        val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
      );

    const generateUuid = (): string => {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
      }
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
      });
    };

    try {
      const localOrg = StorageService.getOrganization();
      let supaOrgId = isUuid(tenantHints?.organizationId)
        ? tenantHints?.organizationId
        : isUuid(savedLocal.organizationId)
          ? savedLocal.organizationId
          : isUuid(localOrg.id)
            ? localOrg.id
            : undefined;

      if (!supaOrgId) {
        const orgSlug = (tenantHints?.slug || localOrg.slug || '').trim().toLowerCase();
        if (orgSlug) {
          const { data: orgRow } = await supabase
            .from('organizations')
            .select('id')
            .eq('slug', orgSlug)
            .limit(1)
            .maybeSingle();
          if (orgRow?.id) {
            supaOrgId = String(orgRow.id);
          }
        }
      }

      if (!supaOrgId) {
        return { trigger: savedLocal, syncedCloud: false };
      }

      let supaClinicId: string | null = isUuid(tenantHints?.clinicId)
        ? tenantHints!.clinicId!
        : isUuid(savedLocal.clinicId)
          ? savedLocal.clinicId!
          : null;
      if (!supaClinicId) {
        const { data: cRow } = await supabase
          .from('clinics')
          .select('id')
          .eq('organization_id', supaOrgId)
          .limit(1)
          .maybeSingle();
        if (cRow?.id) supaClinicId = String(cRow.id);
      }

      let supaTemplateId: string | null = isUuid(savedLocal.templateId)
        ? savedLocal.templateId
        : null;
      if (!supaTemplateId) {
        const { data: tRows } = await supabase
          .from('message_templates')
          .select('id, category, name')
          .eq('organization_id', supaOrgId);
        const listT = (tRows || []) as Array<{ id: string; category?: string; name?: string }>;
        const matchT =
          listT.find((t) => t.name === savedLocal.templateName) ||
          (savedLocal.templateCategory
            ? listT.find((t) => t.category === savedLocal.templateCategory)
            : undefined);
        if (matchT?.id) supaTemplateId = matchT.id;
      }

      let targetUuid = isUuid(savedLocal.id) ? savedLocal.id : undefined;
      if (!targetUuid && savedLocal.triggerCode) {
        const { data: existingByCode } = await supabase
          .from('whatsapp_automation_triggers')
          .select('id')
          .eq('organization_id', supaOrgId)
          .eq('trigger_code', savedLocal.triggerCode)
          .limit(1)
          .maybeSingle();
        if (existingByCode?.id) targetUuid = String(existingByCode.id);
      }
      if (!targetUuid) targetUuid = generateUuid();

      const upsertPayload = {
        id: targetUuid,
        organization_id: supaOrgId,
        clinic_id: supaClinicId,
        branch_id: isUuid(savedLocal.branchId) ? savedLocal.branchId : null,
        trigger_code: savedLocal.triggerCode || null,
        name: savedLocal.name.trim(),
        description: savedLocal.description || null,
        category: savedLocal.category,
        event_type: savedLocal.eventType,
        template_id: supaTemplateId,
        template_category: savedLocal.templateCategory || null,
        status: savedLocal.status,
        total_sends: savedLocal.totalSends,
        interval_value: savedLocal.intervalValue,
        interval_unit: savedLocal.intervalUnit,
        max_duration_days: savedLocal.maxDurationDays,
        schedule_mode: savedLocal.scheduleMode,
        lead_time_value: savedLocal.leadTimeValue,
        lead_time_unit: savedLocal.leadTimeUnit,
        preferred_send_time: savedLocal.preferredSendTime,
        allowed_days: savedLocal.allowedDays,
        window_start: savedLocal.windowStart,
        window_end: savedLocal.windowEnd,
        timezone: savedLocal.timezone || 'America/Sao_Paulo',
        outside_window_policy: savedLocal.outsideWindowPolicy,
        smart_rules: savedLocal.smartRules,
        step_schedule: savedLocal.stepSchedule || [],
        updated_at: savedLocal.updatedAt,
      };

      const { data: upsertedRow, error: upsertErr } = await supabase
        .from('whatsapp_automation_triggers')
        .upsert(upsertPayload, { onConflict: 'id' })
        .select('*')
        .maybeSingle();

      if (upsertErr) {
        return { trigger: savedLocal, syncedCloud: false, error: upsertErr.message };
      }

      const synced: WhatsAppAutomationTrigger = {
        ...savedLocal,
        id: upsertedRow?.id ? String(upsertedRow.id) : targetUuid,
        organizationId: upsertedRow?.organization_id
          ? String(upsertedRow.organization_id)
          : supaOrgId,
        clinicId: supaClinicId || savedLocal.clinicId,
      };

      const updatedList = StorageService.getAutomationTriggers().map((item) =>
        item.id === savedLocal.id || item.id === synced.id ? synced : item
      );
      setStored(STORAGE_KEYS.AUTOMATION_TRIGGERS, updatedList);
      return { trigger: synced, syncedCloud: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { trigger: savedLocal, syncedCloud: false, error: msg };
    }
  },

  toggleAutomationTriggerStatusInCloud: async (
    triggerId: string,
    nextStatus: AutomationTriggerStatus,
    tenantHints?: { organizationId?: string; clinicId?: string; slug?: string }
  ): Promise<{ trigger?: WhatsAppAutomationTrigger; syncedCloud: boolean; error?: string }> => {
    const existing = StorageService.getAutomationTriggers().find((t) => t.id === triggerId);
    if (!existing) return { syncedCloud: false, error: 'Gatilho não encontrado.' };
    const updated: WhatsAppAutomationTrigger = {
      ...existing,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    };
    return StorageService.saveAutomationTriggerToCloud(updated, tenantHints);
  },

  duplicateAutomationTriggerToCloud: async (
    triggerId: string,
    tenantHints?: { organizationId?: string; clinicId?: string; slug?: string }
  ): Promise<{ trigger?: WhatsAppAutomationTrigger; syncedCloud: boolean; error?: string }> => {
    const existing = StorageService.getAutomationTriggers().find((t) => t.id === triggerId);
    if (!existing) return { syncedCloud: false, error: 'Gatilho não encontrado.' };

    const newId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `trig_${Date.now()}`;
    const nowIso = new Date().toISOString();

    const cloned: WhatsAppAutomationTrigger = {
      ...existing,
      id: newId,
      triggerCode: undefined,
      name: `${existing.name} (Cópia)`,
      status: 'draft',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    return StorageService.saveAutomationTriggerToCloud(cloned, tenantHints);
  },

  deleteAutomationTriggerFromCloud: async (
    triggerId: string
  ): Promise<{ success: boolean; syncedCloud: boolean; error?: string }> => {
    const list = StorageService.getAutomationTriggers().filter((t) => t.id !== triggerId);
    setStored(STORAGE_KEYS.AUTOMATION_TRIGGERS, list);
    StorageService.addAuditLog({
      action: 'Excluiu Gatilho de Automação WhatsApp',
      entity: 'Comunicação',
      entityId: triggerId,
      details: `Gatilho removido (${triggerId})`,
    });

    const supabase = getSupabase();
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(triggerId);
    if (!supabase || !isUuid) {
      return { success: true, syncedCloud: false };
    }

    try {
      const { error } = await supabase
        .from('whatsapp_automation_triggers')
        .delete()
        .eq('id', triggerId);
      if (error) {
        return { success: true, syncedCloud: false, error: error.message };
      }
      return { success: true, syncedCloud: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: true, syncedCloud: false, error: msg };
    }
  },

  getAutomationExecutions: (): AutomationExecutionRecord[] => {
    runDataMigrationIfNeeded();
    return getStored<AutomationExecutionRecord[]>(
      STORAGE_KEYS.AUTOMATION_EXECUTIONS,
      []
    );
  },

  fetchAutomationExecutionsFromCloud: async (tenantHints?: {
    organizationId?: string;
    slug?: string;
  }): Promise<{
    executions: AutomationExecutionRecord[];
    source: 'cloud' | 'local';
    error?: string;
  }> => {
    const localExecutions = StorageService.getAutomationExecutions();
    const supabase = getSupabase();
    if (!supabase) {
      return { executions: localExecutions, source: 'local' };
    }

    const isUuid = (val?: string | null) =>
      Boolean(
        val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
      );

    try {
      const localOrg = StorageService.getOrganization();
      let supaOrgId = isUuid(tenantHints?.organizationId)
        ? tenantHints?.organizationId
        : isUuid(localOrg.id)
          ? localOrg.id
          : undefined;
      if (!supaOrgId) {
        const orgSlug = (tenantHints?.slug || localOrg.slug || '').trim().toLowerCase();
        if (orgSlug) {
          const { data: orgRow } = await supabase
            .from('organizations')
            .select('id')
            .eq('slug', orgSlug)
            .limit(1)
            .maybeSingle();
          if (orgRow?.id) {
            supaOrgId = String(orgRow.id);
          }
        }
      }

      if (!supaOrgId) {
        return { executions: localExecutions, source: 'local' };
      }

      const { data, error } = await supabase
        .from('whatsapp_automation_executions')
        .select('*')
        .eq('organization_id', supaOrgId)
        .order('scheduled_for', { ascending: false })
        .limit(200);

      if (error || !data) {
        return { executions: localExecutions, source: 'local', error: error?.message };
      }

      if (data.length === 0) {
        setStored(STORAGE_KEYS.AUTOMATION_EXECUTIONS, []);
        return { executions: [], source: 'cloud' };
      }

      const triggers = StorageService.getAutomationTriggers();
      const branches = StorageService.getBranches();

      const mapped: AutomationExecutionRecord[] = (data as Array<Record<string, unknown>>).map(
        (row) => {
          const trigId = String(row.trigger_id || '');
          const matchedTrig = triggers.find((t) => t.id === trigId);
          const brId = row.branch_id ? String(row.branch_id) : null;
          const matchedBr = brId ? branches.find((b) => b.id === brId) : undefined;

          return {
            id: String(row.id),
            organizationId: String(row.organization_id || supaOrgId),
            branchId: brId,
            branchName: matchedBr?.name,
            triggerId: trigId,
            triggerName: matchedTrig?.name || 'Automação WhatsApp',
            patientId: row.patient_id ? String(row.patient_id) : null,
            patientName: String(row.patient_name || 'Paciente'),
            patientPhone: String(row.patient_phone || ''),
            appointmentId: row.appointment_id ? String(row.appointment_id) : null,
            stepNumber: Number(row.step_number || 1),
            totalSteps: matchedTrig?.totalSends,
            scheduledFor: String(row.scheduled_for || new Date().toISOString()),
            executedAt: row.executed_at ? String(row.executed_at) : undefined,
            status: (row.status as AutomationExecutionRecord['status']) || 'pending',
            renderedMessage: row.rendered_message ? String(row.rendered_message) : undefined,
            externalMessageId: row.external_message_id
              ? String(row.external_message_id)
              : undefined,
            attemptCount: Number(row.attempt_count || 0),
            maxAttempts: Number(row.max_attempts || 3),
            errorMessage: row.error_message ? String(row.error_message) : undefined,
            eventType: row.event_type
              ? (String(row.event_type) as AutomationExecutionRecord['eventType'])
              : matchedTrig?.eventType,
            sourceEventRef: row.source_event_ref ? String(row.source_event_ref) : undefined,
            lastAttemptAt: row.last_attempt_at ? String(row.last_attempt_at) : undefined,
            nextAttemptAt: row.next_attempt_at ? String(row.next_attempt_at) : undefined,
            providerStatusCode:
              row.provider_status_code !== null && row.provider_status_code !== undefined
                ? Number(row.provider_status_code)
                : undefined,
            providerErrorCode: row.provider_error_code
              ? String(row.provider_error_code)
              : undefined,
            idempotencyKey: String(row.idempotency_key || row.id),
            createdAt: String(row.created_at || new Date().toISOString()),
            updatedAt: String(row.updated_at || new Date().toISOString()),
          };
        }
      );

      setStored(STORAGE_KEYS.AUTOMATION_EXECUTIONS, mapped);
      return { executions: mapped, source: 'cloud' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { executions: localExecutions, source: 'local', error: msg };
    }
  },

  retryAutomationExecutionInCloud: async (
    executionId: string
  ): Promise<{
    execution?: AutomationExecutionRecord;
    syncedCloud: boolean;
    error?: string;
  }> => {
    const list = StorageService.getAutomationExecutions();
    const target = list.find((e) => e.id === executionId);
    if (!target) {
      return { syncedCloud: false, error: 'Registro de envio não encontrado.' };
    }
    if (target.attemptCount >= target.maxAttempts) {
      return {
        execution: target,
        syncedCloud: false,
        error: `Limite máximo de ${target.maxAttempts} tentativas atingido para este envio.`,
      };
    }

    const nowIso = new Date().toISOString();
    // Preserves exact idempotencyKey so re-enqueueing NEVER creates duplicate dispatches
    const updated: AutomationExecutionRecord = {
      ...target,
      status: 'pending',
      scheduledFor: nowIso,
      errorMessage: undefined,
      updatedAt: nowIso,
    };

    const nextList = list.map((item) => (item.id === executionId ? updated : item));
    setStored(STORAGE_KEYS.AUTOMATION_EXECUTIONS, nextList);

    StorageService.addAuditLog({
      action: 'Reprocessou Envio de Automação WhatsApp',
      entity: 'Comunicação',
      entityId: updated.id,
      details: `Reprogramado envio para ${updated.patientName} (chave ${updated.idempotencyKey})`,
    });

    const supabase = getSupabase();
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(executionId);
    if (!supabase || !isUuid) {
      return { execution: updated, syncedCloud: false };
    }

    try {
      const { error } = await supabase
        .from('whatsapp_automation_executions')
        .update({
          status: 'pending',
          scheduled_for: nowIso,
          next_attempt_at: null,
          error_message: null,
          updated_at: nowIso,
        })
        .eq('id', executionId)
        .eq('idempotency_key', target.idempotencyKey);

      if (error) {
        return { execution: updated, syncedCloud: false, error: error.message };
      }
      return { execution: updated, syncedCloud: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { execution: updated, syncedCloud: false, error: msg };
    }
  },

  // Financial Transactions (Supabase public.financial_transactions + local cache sync)
  getFinancial: (branchFilterId?: string): FinancialTransaction[] => {
    const list = getStored<FinancialTransaction[]>(STORAGE_KEYS.FINANCIAL, []);
    if (!branchFilterId || branchFilterId === 'all') return list;
    return list.filter(f => f.branchId === branchFilterId);
  },
  saveFinancialTransaction: (tx: FinancialTransaction): void => {
    const list = getStored<FinancialTransaction[]>(STORAGE_KEYS.FINANCIAL, []);
    const index = list.findIndex(f => f.id === tx.id);
    if (index >= 0) {
      list[index] = tx;
    } else {
      list.unshift(tx);
    }
    setStored(STORAGE_KEYS.FINANCIAL, list);
  },
  removeFinancialTransactionFromCache: (id: string): void => {
    const list = getStored<FinancialTransaction[]>(STORAGE_KEYS.FINANCIAL, []).filter(
      (f) => f.id !== id
    );
    setStored(STORAGE_KEYS.FINANCIAL, list);
  },
  fetchFinancialFromCloud: async (
    branchFilterId?: string,
    organizationId?: string
  ): Promise<{ transactions: FinancialTransaction[]; error?: string }> => {
    const { FinancialCloudService } = await import('./financialCloudService');
    return FinancialCloudService.fetchFinancialFromCloud(branchFilterId, organizationId);
  },
  saveFinancialTransactionToCloud: async (
    tx: FinancialTransaction
  ): Promise<{ success: boolean; transaction?: FinancialTransaction; error?: string }> => {
    const { FinancialCloudService } = await import('./financialCloudService');
    return FinancialCloudService.saveFinancialTransactionToCloud(tx);
  },
  updateFinancialTransactionStatusInCloud: async (
    id: string,
    status: FinancialTransaction['status'],
    paymentDate?: string
  ): Promise<{ success: boolean; error?: string }> => {
    const { FinancialCloudService } = await import('./financialCloudService');
    if (status === 'paid') {
      const { getSaoPauloTodayYmd } = await import('./financialDateUtils');
      return FinancialCloudService.settleFinancialTransactionInCloud({
        id,
        paymentDate: paymentDate || getSaoPauloTodayYmd(),
      });
    }
    if (status === 'cancelled') {
      return FinancialCloudService.cancelFinancialTransactionInCloud({
        id,
        reason: 'Cancelamento administrativo',
      });
    }
    return { success: false, error: 'Status não suportado para atualização simplificada.' };
  },

  // Website Config (localStorage + Supabase public.websites persistence)
  getWebsite: (): WebsiteConfig =>
    getStored<WebsiteConfig>(
      STORAGE_KEYS.WEBSITE,
      hasCloudBackend() ? NEUTRAL_WEBSITE : INITIAL_WEBSITE
    ),
  updateWebsite: (updates: Partial<WebsiteConfig>): WebsiteConfig => {
    const site = { ...StorageService.getWebsite(), ...updates };
    setStored(STORAGE_KEYS.WEBSITE, site);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('medsync-website-updated', { detail: site }));
    }
    return site;
  },
  fetchWebsiteFromCloud: async (params?: {
    customDomain?: string;
    slug?: string;
    organizationId?: string;
    preferPublicHostname?: boolean;
  }): Promise<{ website: WebsiteConfig; clinic?: Clinic; source: 'cloud' | 'local' }> => {
    const localSite = StorageService.getWebsite();
    const localClinic = StorageService.getClinic();
    const supabase = getSupabase();
    if (!supabase) {
      return { website: localSite, clinic: localClinic, source: 'local' };
    }

    const isUuid = (val?: string) =>
      Boolean(
        val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
      );

    try {
      const targetDomain = (params?.customDomain || '').trim().toLowerCase();
      const targetSlug = (params?.slug || '').trim().toLowerCase();
      const targetOrgId = isUuid(params?.organizationId) ? params?.organizationId : undefined;

      // Em modo público por hostname, usa exclusivamente a RPC verificada por domínio/subdomínio
      if (params?.preferPublicHostname && targetDomain) {
        const hostRes = await resolveClinicWebsiteByHostname(targetDomain);
        if (hostRes.found && hostRes.website && hostRes.clinic) {
          if (hostRes.organization) {
            setStored(STORAGE_KEYS.ORGANIZATION, hostRes.organization);
          }
          setStored(STORAGE_KEYS.CLINIC, hostRes.clinic);
          if (hostRes.branches) setStored(STORAGE_KEYS.BRANCHES, hostRes.branches);
          if (hostRes.professionals) setStored(STORAGE_KEYS.PROFESSIONALS, hostRes.professionals);
          if (hostRes.services) setStored(STORAGE_KEYS.SERVICES, hostRes.services);
          setStored(STORAGE_KEYS.WEBSITE, hostRes.website);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('medsync-website-updated', { detail: hostRes.website }));
          }
          return { website: hostRes.website, clinic: hostRes.clinic, source: 'cloud' };
        }
      }

      let row: Record<string, unknown> | null = null;

      // 1. Lookup por organization_id (painel autenticado)
      if (targetOrgId) {
        const { data: orgSiteRow } = await supabase
          .from('websites')
          .select('*')
          .eq('organization_id', targetOrgId)
          .limit(1)
          .maybeSingle();
        if (orgSiteRow) {
          row = orgSiteRow as Record<string, unknown>;
        }
      }

      // 2. Lookup por domínio customizado ou subdomínio
      if (!row && targetDomain) {
        const subMatch = targetDomain.endsWith('.nexclin.com.br')
          ? targetDomain.slice(0, -'.nexclin.com.br'.length)
          : '';
        if (subMatch && !isReservedNexclinSubdomain(subMatch)) {
          const { data: subRow } = await supabase
            .from('websites')
            .select('*')
            .or(`subdomain.eq.${subMatch},slug.eq.${subMatch}`)
            .limit(1)
            .maybeSingle();
          if (subRow) row = subRow as Record<string, unknown>;
        }

        if (!row) {
          const bareDomain = targetDomain.replace(/^www\./, '');
          const domainCandidates = Array.from(
            new Set([targetDomain, bareDomain, `www.${bareDomain}`])
          );
          const { data: clinicDomRow } = await supabase
            .from('clinic_domains')
            .select('clinic_id, organization_id')
            .in('domain', domainCandidates)
            .eq('is_verified', true)
            .eq('is_active', true)
            .limit(1)
            .maybeSingle();

          if (clinicDomRow?.organization_id) {
            const { data: siteByOrg } = await supabase
              .from('websites')
              .select('*')
              .eq('organization_id', clinicDomRow.organization_id)
              .limit(1)
              .maybeSingle();
            if (siteByOrg) row = siteByOrg as Record<string, unknown>;
          }
        }
      }

      // 3. Lookup por slug / subdomain
      if (!row && targetSlug) {
        const { data: slugRow } = await supabase
          .from('websites')
          .select('*')
          .or(`subdomain.eq.${targetSlug},slug.eq.${targetSlug}`)
          .limit(1)
          .maybeSingle();
        if (slugRow) {
          row = slugRow as Record<string, unknown>;
        }
      }

      const clinicLookup = await StorageService.fetchClinicFromCloud({
        clinicId: row?.clinic_id ? String(row.clinic_id) : undefined,
        organizationId: row?.organization_id
          ? String(row.organization_id)
          : targetOrgId,
        customDomain: targetDomain,
        slug: targetSlug,
      });

      if (!row && (targetDomain || targetSlug || targetOrgId)) {
        const { data: rpcPayload } = await supabase.rpc('medsync_get_public_clinic_identity', {
          p_domain: targetDomain || null,
          p_slug: targetSlug || null,
          p_organization_id: targetOrgId || null,
        });
        const pubPayload = rpcPayload as Record<string, unknown> | null;
        if (pubPayload && pubPayload.found === true && pubPayload.website && typeof pubPayload.website === 'object') {
          row = pubPayload.website as Record<string, unknown>;
        }
      }

      if (row) {
        const rowOrg = String(row.organization_id || '');
        const scopedLocalSite =
          localSite.organizationId && localSite.organizationId === rowOrg
            ? localSite
            : NEUTRAL_WEBSITE;
        const validPalettes: ColorPalette[] = [
          'azul-clinico',
          'verde-saude',
          'elegancia',
          'minimalista',
          'natural',
        ];
        const rawPal = String(row.palette_name || scopedLocalSite.paletteName) as ColorPalette;
        const mapped: WebsiteConfig = {
          id: String(row.id || scopedLocalSite.id),
          organizationId: String(row.organization_id || scopedLocalSite.organizationId),
          clinicId: String(row.clinic_id || clinicLookup.clinic.id || scopedLocalSite.clinicId),
          slug: String(row.slug || scopedLocalSite.slug),
          subdomain: row.subdomain ? String(row.subdomain) : scopedLocalSite.subdomain,
          customDomain: row.custom_domain ? String(row.custom_domain) : '',
          primaryDomainMode:
            row.primary_domain_mode === 'custom_domain' ? 'custom_domain' : 'subdomain',
          title: row.title ? String(row.title) : clinicLookup.clinic.tradeName || scopedLocalSite.title,
          tagline:
            row.tagline != null && String(row.tagline).trim() !== ''
              ? String(row.tagline)
              : scopedLocalSite.tagline,
          paletteName: validPalettes.includes(rawPal) ? rawPal : scopedLocalSite.paletteName,
          heroHeadline:
            row.hero_headline != null && String(row.hero_headline).trim() !== ''
              ? String(row.hero_headline)
              : scopedLocalSite.heroHeadline,
          heroSubheadline:
            row.hero_subheadline != null && String(row.hero_subheadline).trim() !== ''
              ? String(row.hero_subheadline)
              : scopedLocalSite.heroSubheadline,
          aboutText:
            row.about_text != null && String(row.about_text).trim() !== ''
              ? String(row.about_text)
              : clinicLookup.clinic.institutionalBio || scopedLocalSite.aboutText,
          medicalApproach:
            row.medical_approach != null && String(row.medical_approach).trim() !== ''
              ? String(row.medical_approach)
              : scopedLocalSite.medicalApproach,
          onlineBookingEnabled:
            typeof row.online_booking_enabled === 'boolean'
              ? row.online_booking_enabled
              : scopedLocalSite.onlineBookingEnabled,
          contactPhone:
            row.contact_phone != null && String(row.contact_phone).trim() !== ''
              ? String(row.contact_phone)
              : clinicLookup.clinic.phone || scopedLocalSite.contactPhone,
          contactWhatsapp:
            row.contact_whatsapp != null && String(row.contact_whatsapp).trim() !== ''
              ? String(row.contact_whatsapp)
              : clinicLookup.clinic.whatsapp || scopedLocalSite.contactWhatsapp,
          contactEmail:
            row.contact_email != null && String(row.contact_email).trim() !== ''
              ? String(row.contact_email)
              : clinicLookup.clinic.email || scopedLocalSite.contactEmail,
          isPublished:
            typeof row.is_published === 'boolean' ? row.is_published : scopedLocalSite.isPublished,
          draftConfig:
            row.draft_config && typeof row.draft_config === 'object' && Object.keys(row.draft_config as object).length > 0
              ? (row.draft_config as WebsiteConfig['draftConfig'])
              : scopedLocalSite.draftConfig,
          publishedConfig:
            row.published_config && typeof row.published_config === 'object' && Object.keys(row.published_config as object).length > 0
              ? (row.published_config as WebsiteConfig['publishedConfig'])
              : scopedLocalSite.publishedConfig,
          seoConfig:
            row.seo_config && typeof row.seo_config === 'object' && Object.keys(row.seo_config as object).length > 0
              ? (row.seo_config as WebsiteConfig['seoConfig'])
              : scopedLocalSite.seoConfig,
          themeConfig:
            row.theme_config && typeof row.theme_config === 'object' && Object.keys(row.theme_config as object).length > 0
              ? (row.theme_config as WebsiteConfig['themeConfig'])
              : scopedLocalSite.themeConfig,
          publishedAt: row.published_at ? String(row.published_at) : undefined,
          unpublishedAt: row.unpublished_at ? String(row.unpublished_at) : undefined,
          draftVersion: typeof row.draft_version === 'number' ? row.draft_version : undefined,
          publishedVersion: typeof row.published_version === 'number' ? row.published_version : undefined,
          updatedAt: row.updated_at ? String(row.updated_at) : undefined,
        };
        setStored(STORAGE_KEYS.WEBSITE, mapped);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('medsync-website-updated', { detail: mapped }));
        }
        return { website: mapped, clinic: clinicLookup.clinic, source: 'cloud' };
      }

      return {
        website: {
          ...NEUTRAL_WEBSITE,
          organizationId: targetOrgId || clinicLookup.clinic.organizationId || localSite.organizationId,
          clinicId: clinicLookup.clinic.id || localSite.clinicId,
          slug: targetSlug || localSite.slug,
          subdomain: localSite.subdomain,
          title: clinicLookup.clinic.tradeName || clinicLookup.clinic.legalName || localSite.title,
          aboutText: clinicLookup.clinic.institutionalBio || localSite.aboutText,
          contactPhone: clinicLookup.clinic.phone || localSite.contactPhone,
          contactWhatsapp: clinicLookup.clinic.whatsapp || localSite.contactWhatsapp,
          contactEmail: clinicLookup.clinic.email || localSite.contactEmail,
        },
        clinic: clinicLookup.clinic,
        source: clinicLookup.source,
      };
    } catch (err) {
      console.warn('Aviso ao carregar configurações do site institucional:', err);
      return { website: localSite, clinic: localClinic, source: 'local' };
    }
  },
  saveWebsiteToCloud: async (
    updates: Partial<WebsiteConfig>,
    options?: { publishAction?: 'draft_saved' | 'published' | 'unpublished'; summary?: string }
  ): Promise<{ success: boolean; website: WebsiteConfig; syncedCloud: boolean; error?: string }> => {
    const merged = StorageService.updateWebsite(updates);

    const actionLabel =
      options?.publishAction === 'published'
        ? 'Publicou Site Institucional'
        : options?.publishAction === 'unpublished'
          ? 'Despublicou Site Institucional'
          : 'Salvou Rascunho do Site';

    StorageService.addAuditLog({
      action: actionLabel,
      entity: 'Site Institucional',
      entityId: merged.id,
      details: options?.summary || `Atualizou identidade visual (${merged.paletteName}) e conteúdo de ${merged.title}`,
    });

    const supabase = getSupabase();
    if (!supabase) {
      return { success: true, website: merged, syncedCloud: false };
    }

    const isUuid = (val?: string) =>
      Boolean(
        val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
      );

    try {
      const localOrg = StorageService.getOrganization();
      const rawSlug = merged.slug || localOrg.slug || merged.title || 'clinica';
      let resolvedSlug = normalizeWebsiteSubdomainSlug(rawSlug) || 'clinica';

      let orgId = isUuid(merged.organizationId)
        ? merged.organizationId
        : isUuid(localOrg.id)
          ? localOrg.id
          : undefined;

      if (!orgId && resolvedSlug) {
        const { data: orgBySlug } = await supabase
          .from('organizations')
          .select('id')
          .eq('slug', resolvedSlug)
          .limit(1)
          .maybeSingle();
        if (orgBySlug?.id) {
          orgId = String(orgBySlug.id);
        }
      }

      let clinicId = isUuid(merged.clinicId) ? merged.clinicId : undefined;
      if (!clinicId && orgId) {
        const { data: clinicRow } = await supabase
          .from('clinics')
          .select('id')
          .eq('organization_id', orgId)
          .limit(1)
          .maybeSingle();
        if (clinicRow?.id) clinicId = String(clinicRow.id);
      }

      if (!orgId || !clinicId) {
        return { success: true, website: merged, syncedCloud: false };
      }

      let resolvedSubdomain = normalizeWebsiteSubdomainSlug(
        merged.subdomain || merged.slug || localOrg.slug || ''
      );
      if (
        !resolvedSubdomain ||
        resolvedSubdomain.length < 3 ||
        isReservedNexclinSubdomain(resolvedSubdomain)
      ) {
        resolvedSubdomain = `clinica-${orgId.replace(/-/g, '').slice(0, 8)}`;
      }
      if (!merged.slug) {
        resolvedSlug = resolvedSubdomain;
      }

      const nowIso = new Date().toISOString();
      const dbPayload: Record<string, unknown> = {
        organization_id: orgId,
        clinic_id: clinicId,
        slug: resolvedSlug,
        subdomain: resolvedSubdomain,
        custom_domain: merged.customDomain || null,
        primary_domain_mode: merged.primaryDomainMode === 'custom_domain' ? 'custom_domain' : 'subdomain',
        title: merged.title,
        tagline: merged.tagline || null,
        palette_name: merged.paletteName,
        hero_headline: merged.heroHeadline || null,
        hero_subheadline: merged.heroSubheadline || null,
        about_text: merged.aboutText || null,
        medical_approach: merged.medicalApproach || null,
        online_booking_enabled: Boolean(merged.onlineBookingEnabled),
        contact_phone: merged.contactPhone || null,
        contact_whatsapp: merged.contactWhatsapp || null,
        contact_email: merged.contactEmail || null,
        is_published: Boolean(merged.isPublished),
        draft_config: merged.draftConfig || {},
        published_config: merged.publishedConfig || {},
        seo_config: merged.seoConfig || {},
        theme_config: merged.themeConfig || {},
        draft_version: merged.draftVersion || 1,
        published_version: merged.publishedVersion || 0,
        updated_at: nowIso,
      };

      if (merged.publishedAt) dbPayload.published_at = merged.publishedAt;
      if (merged.unpublishedAt) dbPayload.unpublished_at = merged.unpublishedAt;
      if (isUuid(merged.id)) {
        dbPayload.id = merged.id;
      }

      let savedRow: Record<string, unknown> | null = null;

      const { data: existingRow } = await supabase
        .from('websites')
        .select('id')
        .eq('organization_id', orgId)
        .limit(1)
        .maybeSingle();

      if (existingRow?.id) {
        const { data: updatedRow, error: updateErr } = await supabase
          .from('websites')
          .update(dbPayload)
          .eq('id', existingRow.id)
          .select('*')
          .maybeSingle();
        if (!updateErr && updatedRow) {
          savedRow = updatedRow as Record<string, unknown>;
        } else if (updateErr) {
          console.warn('Erro ao atualizar public.websites:', updateErr.message);
          return { success: false, website: merged, syncedCloud: false, error: updateErr.message };
        }
      } else {
        const { data: insertedRow, error: insertErr } = await supabase
          .from('websites')
          .insert(dbPayload)
          .select('*')
          .maybeSingle();
        if (!insertErr && insertedRow) {
          savedRow = insertedRow as Record<string, unknown>;
        } else if (insertErr) {
          console.warn('Erro ao inserir em public.websites:', insertErr.message);
          return { success: false, website: merged, syncedCloud: false, error: insertErr.message };
        }
      }

      if (savedRow?.id && options?.publishAction) {
        const snapshotToLog =
          options.publishAction === 'published'
            ? merged.publishedConfig || {}
            : merged.draftConfig || {};
        await supabase.from('website_publications').insert({
          organization_id: orgId,
          website_id: String(savedRow.id),
          action: options.publishAction,
          version:
            options.publishAction === 'published'
              ? merged.publishedVersion || 1
              : merged.draftVersion || 1,
          summary: options.summary || actionLabel,
          snapshot_json: snapshotToLog,
        });
      }

      if (savedRow) {
        const syncedWebsite: WebsiteConfig = {
          ...merged,
          id: String(savedRow.id || merged.id),
          organizationId: String(savedRow.organization_id || orgId),
          clinicId: String(savedRow.clinic_id || clinicId),
          slug: String(savedRow.slug || resolvedSlug),
          subdomain: savedRow.subdomain ? String(savedRow.subdomain) : resolvedSubdomain,
        };
        setStored(STORAGE_KEYS.WEBSITE, syncedWebsite);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('medsync-website-updated', { detail: syncedWebsite })
          );
        }
        return { success: true, website: syncedWebsite, syncedCloud: true };
      }

      return { success: true, website: merged, syncedCloud: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('Aviso ao sincronizar site institucional na nuvem:', msg);
      return { success: false, website: merged, syncedCloud: false, error: msg };
    }
  },

  // Audit Logs (Supabase public.audit_logs + cache)
  getAuditLogs: (): AuditLog[] => getStored<AuditLog[]>(STORAGE_KEYS.AUDIT_LOGS, []),
  addAuditLogToCloud: async (entry: {
    organizationId?: string;
    userId?: string;
    userName?: string;
    userRole?: string;
    action: string;
    entity: string;
    entityId?: string;
    details: string;
  }): Promise<void> => {
    const supabase = getSupabase();
    if (!supabase) return;

    const isUuid = (val?: string) =>
      Boolean(
        val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
      );

    try {
      const orgId = isUuid(entry.organizationId)
        ? entry.organizationId
        : isUuid(StorageService.getOrganization().id)
          ? StorageService.getOrganization().id
          : undefined;
      if (!orgId) return;

      const users = StorageService.getUsers();
      const activeUserId =
        typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEYS.ACTIVE_USER_ID) : null;
      const actor = users.find((u) => u.id === (entry.userId || activeUserId)) || users[0];

      await supabase.from('audit_logs').insert({
        organization_id: orgId,
        user_id: isUuid(actor?.userId || entry.userId) ? actor?.userId || entry.userId : null,
        user_role: entry.userRole || actor?.role || 'staff',
        action: entry.action,
        entity: entry.entity,
        entity_id: isUuid(entry.entityId) ? entry.entityId : null,
        details: {
          summary: entry.details,
          userName: entry.userName || actor?.fullName || 'Usuário',
        },
      });
    } catch {
      // Best-effort audit persistence
    }
  },
  fetchAuditLogsFromCloud: async (
    limit = 25,
    organizationId?: string
  ): Promise<{ logs: AuditLog[]; error?: string }> => {
    const supabase = getSupabase();
    if (!supabase) {
      return { logs: [], error: 'Supabase não configurado.' };
    }

    const isUuid = (val?: string) =>
      Boolean(
        val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
      );

    try {
      let query = supabase
        .from('audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);

      if (isUuid(organizationId)) {
        query = query.eq('organization_id', organizationId!);
      }

      const { data, error } = await query;
      if (error) {
        return { logs: [], error: error.message };
      }

      const logs: AuditLog[] = ((data || []) as Array<Record<string, unknown>>).map((row) => {
        const rawDetails = row.details;
        let detailsText = '';
        let userNameFromDetails = '';
        if (rawDetails && typeof rawDetails === 'object') {
          const obj = rawDetails as Record<string, unknown>;
          userNameFromDetails = obj.userName ? String(obj.userName) : '';
          detailsText = obj.summary
            ? String(obj.summary)
            : obj.message
              ? String(obj.message)
              : JSON.stringify(obj);
        } else if (rawDetails != null) {
          detailsText = String(rawDetails);
        }

        return {
          id: String(row.id),
          organizationId: String(row.organization_id || ''),
          userId: row.user_id ? String(row.user_id) : '',
          userName: userNameFromDetails || String(row.user_role || 'Sistema'),
          userRole: String(row.user_role || ''),
          action: String(row.action || ''),
          entity: String(row.entity || ''),
          entityId: row.entity_id ? String(row.entity_id) : undefined,
          details: detailsText || `${String(row.entity || '')} (${String(row.action || '')})`,
          timestamp: String(row.created_at || new Date().toISOString()),
        };
      });

      setStored(STORAGE_KEYS.AUDIT_LOGS, logs.slice(0, 100));
      return { logs };
    } catch (err) {
      return {
        logs: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },
  fetchSaasTenantOverviewFromCloud: async (): Promise<{
    tenants: Array<{
      organization: Organization;
      plan?: Plan;
      clinic?: Clinic;
      branchesCount: number;
      activeUsersCount: number;
      patientsCount: number;
    }>;
    error?: string;
  }> => {
    const supabase = getSupabase();
    if (!supabase) {
      return { tenants: [], error: 'Conexão com o Supabase não configurada.' };
    }

    try {
      const [orgsRes, plansRes, clinicsRes, branchesRes, usersRes, patientsRes] = await Promise.all([
        supabase.from('organizations').select('*').order('created_at', { ascending: false }),
        supabase.from('plans').select('*'),
        supabase.from('clinics').select('*'),
        supabase.from('branches').select('id, organization_id, is_active'),
        supabase.from('user_profiles').select('id, organization_id, is_active'),
        supabase.from('patients').select('id, organization_id, is_active'),
      ]);

      if (orgsRes.error) {
        return { tenants: [], error: orgsRes.error.message };
      }

      const planById = new Map<string, Plan>();
      ((plansRes.data || []) as Array<Record<string, unknown>>).forEach((row) => {
        const mapped = mapDbPlanToPlan(row);
        planById.set(mapped.id, mapped);
      });

      const clinicByOrg = new Map<string, Clinic>();
      ((clinicsRes.data || []) as Array<Record<string, unknown>>).forEach((row) => {
        const orgId = String(row.organization_id || '');
        if (!orgId) return;
        clinicByOrg.set(orgId, {
          ...INITIAL_CLINIC,
          id: String(row.id),
          organizationId: orgId,
          legalName: String(row.legal_name || ''),
          tradeName: String(row.trade_name || ''),
          documentNumber: String(row.document_number || ''),
          email: String(row.email || ''),
          phone: String(row.phone || ''),
          whatsapp: String(row.whatsapp || ''),
          primaryColor: String(row.primary_color || '#0284c7'),
          institutionalBio: String(row.institutional_bio || ''),
          createdAt: String(row.created_at || new Date().toISOString()),
        });
      });

      const countByOrg = (rows: Array<Record<string, unknown>> | null) => {
        const map = new Map<string, number>();
        (rows || []).forEach((r) => {
          if (r.is_active === false) return;
          const oid = String(r.organization_id || '');
          if (!oid) return;
          map.set(oid, (map.get(oid) || 0) + 1);
        });
        return map;
      };

      const branchesCountMap = countByOrg(
        branchesRes.data as Array<Record<string, unknown>> | null
      );
      const usersCountMap = countByOrg(
        usersRes.data as Array<Record<string, unknown>> | null
      );
      const patientsCountMap = countByOrg(
        patientsRes.data as Array<Record<string, unknown>> | null
      );

      const tenants = ((orgsRes.data || []) as Array<Record<string, unknown>>).map((row) => {
        const org = mapDbOrgRowToOrganization(row);
        const orgId = org.id;
        const planId = org.planId;
        return {
          organization: org,
          plan: planById.get(planId),
          clinic: clinicByOrg.get(orgId),
          branchesCount: branchesCountMap.get(orgId) || 0,
          activeUsersCount: usersCountMap.get(orgId) || 0,
          patientsCount: patientsCountMap.get(orgId) || 0,
        };
      });

      return { tenants };
    } catch (err) {
      return {
        tenants: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },
  addAuditLog: (entry: { action: string; entity: string; entityId?: string; details: string }): void => {
    const currentUsers = StorageService.getUsers();
    const activeUserId = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEYS.ACTIVE_USER_ID) : null;
    const currentUser =
      currentUsers.find(u => u.id === activeUserId) ||
      currentUsers[0];

    const log: AuditLog = {
      id: `aud_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      organizationId: StorageService.getOrganization().id || '',
      userId: currentUser?.id || '',
      userName: currentUser?.fullName || 'Usuário',
      userRole: currentUser?.role || 'staff',
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId,
      details: entry.details,
      timestamp: new Date().toISOString(),
    };

    const list = StorageService.getAuditLogs();
    list.unshift(log);
    setStored(STORAGE_KEYS.AUDIT_LOGS, list.slice(0, 100));
    void StorageService.addAuditLogToCloud({
      organizationId: log.organizationId,
      userId: log.userId,
      userName: log.userName,
      userRole: log.userRole,
      action: log.action,
      entity: log.entity,
      entityId: log.entityId,
      details: log.details,
    });
  },

  // Active Branch Preference
  getActiveBranchId: (): string => {
    if (typeof window === 'undefined') return 'all';
    runDataMigrationIfNeeded();
    return localStorage.getItem(STORAGE_KEYS.ACTIVE_BRANCH_ID) || 'all';
  },
  setActiveBranchId: (id: string): void => {
    if (typeof window === 'undefined') return;
    localStorage.setItem(STORAGE_KEYS.ACTIVE_BRANCH_ID, id);
    window.dispatchEvent(new Event('medsync_storage_update'));
  },

  // Active User / Role Switcher for Testing
  getActiveUserId: (): string => {
    if (typeof window === 'undefined') return 'usr_doctor_newton';
    runDataMigrationIfNeeded();
    return localStorage.getItem(STORAGE_KEYS.ACTIVE_USER_ID) || 'usr_doctor_newton';
  },
  setActiveUserId: (id: string): void => {
    if (typeof window === 'undefined') return;
    localStorage.setItem(STORAGE_KEYS.ACTIVE_USER_ID, id);
    window.dispatchEvent(new Event('medsync_storage_update'));
  },

  // Clinic Custom Domains (Multi-tenant Architecture)
  getClinicDomains: (): ClinicDomain[] =>
    getStored<ClinicDomain[]>(
      STORAGE_KEYS.CLINIC_DOMAINS,
      hasCloudBackend() ? [] : INITIAL_CLINIC_DOMAINS
    ),
  
  saveClinicDomain: (domain: ClinicDomain): { success: boolean; error?: string } => {
    const list = StorageService.getClinicDomains();
    const cleanDomain = domain.domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    
    // Validate uniqueness of domain name
    const existingDomainName = list.find(d => d.domain.toLowerCase() === cleanDomain && d.id !== domain.id);
    if (existingDomainName) {
      return { success: false, error: `O domínio "${cleanDomain}" já está em uso por outra clínica ou ambiente.` };
    }

    // Validate only one domain per (clinic_id, canonical domain_type), allowing multiple website/apex aliases
    const normalizeDomainCat = (t: ClinicDomain['domainType']) => {
      if (t === 'app' || t === 'clinic_app') return 'app';
      if (t === 'booking' || t === 'clinic_booking') return 'booking';
      return 'website';
    };
    const targetCat = normalizeDomainCat(domain.domainType);
    const existingType = list.find(
      d =>
        d.clinicId === domain.clinicId &&
        normalizeDomainCat(d.domainType) === targetCat &&
        d.id !== domain.id &&
        targetCat !== 'website'
    );
    if (existingType) {
      const catLabel =
        targetCat === 'app'
          ? 'Painel do Sistema'
          : targetCat === 'booking'
            ? 'Agenda Online (n8n)'
            : 'Site Institucional';
      return {
        success: false,
        error: `A clínica já possui um domínio configurado para o tipo ${catLabel}. Remova ou edite o existente.`,
      };
    }

    const domainToSave: ClinicDomain = {
      ...domain,
      domain: cleanDomain,
      updatedAt: new Date().toISOString()
    };

    const index = list.findIndex(d => d.id === domainToSave.id);
    if (index >= 0) {
      list[index] = domainToSave;
    } else {
      list.push(domainToSave);
    }

    setStored(STORAGE_KEYS.CLINIC_DOMAINS, list);
    return { success: true };
  },

  deleteClinicDomain: (id: string): void => {
    const list = StorageService.getClinicDomains().filter(d => d.id !== id);
    setStored(STORAGE_KEYS.CLINIC_DOMAINS, list);
  },

  toggleDomainActive: (id: string): void => {
    const list = StorageService.getClinicDomains();
    const index = list.findIndex(d => d.id === id);
    if (index >= 0) {
      list[index].isActive = !list[index].isActive;
      list[index].updatedAt = new Date().toISOString();
      setStored(STORAGE_KEYS.CLINIC_DOMAINS, list);
    }
  },

  verifyDomainDns: (id: string): { success: boolean; message: string } => {
    const list = StorageService.getClinicDomains();
    const index = list.findIndex(d => d.id === id);
    if (index >= 0) {
      list[index].dnsStatus = 'verified';
      list[index].isVerified = true;
      list[index].sslStatus = 'active';
      list[index].verifiedAt = new Date().toISOString();
      list[index].lastDnsCheckAt = new Date().toISOString();
      list[index].updatedAt = new Date().toISOString();
      setStored(STORAGE_KEYS.CLINIC_DOMAINS, list);
      return { success: true, message: `DNS e certificado SSL validados com sucesso para ${list[index].domain}!` };
    }
    return { success: false, message: 'Domínio não encontrado.' };
  },

  getDomainsByClinic: (clinicId: string): ClinicDomain[] => {
    return StorageService.getClinicDomains().filter(d => d.clinicId === clinicId);
  },

  findDomainByName: (domainName: string): ClinicDomain | undefined => {
    const normalized = domainName.toLowerCase().trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '').split(':')[0];
    const domains = StorageService.getClinicDomains().filter(d => d.isActive);
    
    // 1. Exact match
    const exact = domains.find(d => d.domain.toLowerCase() === normalized);
    if (exact) return exact;

    // 2. Try adding or removing www.
    if (normalized.startsWith('www.')) {
      const stripped = normalized.substring(4);
      const matchStripped = domains.find(d => d.domain.toLowerCase() === stripped);
      if (matchStripped) return matchStripped;
    } else {
      const withWww = `www.${normalized}`;
      const matchWithWww = domains.find(d => d.domain.toLowerCase() === withWww);
      if (matchWithWww) return matchWithWww;
    }

    return undefined;
  },

  // =========================================================================
  // Supabase Cloud Sync: Appointments & Waitlist (with localStorage fallback)
  // =========================================================================

  fetchAppointmentsFromCloudDetailed: async (
    dateFilter?: string,
    options?: FetchAppointmentsCloudOptions
  ): Promise<CloudAppointmentsSyncResult> => {
    const supabase = getSupabase();
    if (!supabase) {
      return {
        appointments: [],
        source: 'local_fallback',
        error: 'Conexão com o Supabase não configurada neste ambiente.',
        count: 0,
      };
    }

    const candidateOrgId = options?.organizationId ?? StorageService.getOrganization().id;
    if (!isUuidString(candidateOrgId)) {
      return {
        appointments: [],
        source: 'supabase',
        error: 'Organização ativa não identificada para carregar agendamentos.',
        count: 0,
      };
    }

    const orgId = candidateOrgId.trim();
    const scopedBranchId =
      options?.branchId && options.branchId !== 'all' && isUuidString(options.branchId)
        ? options.branchId.trim()
        : undefined;
    const scopedProfessionalId =
      options?.professionalId &&
      options.professionalId !== 'all' &&
      isUuidString(options.professionalId)
        ? options.professionalId.trim()
        : undefined;

    const extractJoin = (val: unknown): Record<string, unknown> | null => {
      if (!val) return null;
      if (Array.isArray(val)) return (val[0] as Record<string, unknown>) || null;
      if (typeof val === 'object') return val as Record<string, unknown>;
      return null;
    };

    try {
      let primaryQuery = supabase
        .from('appointments')
        .select(
          `
          *,
          patient:patients (id, full_name, phone, whatsapp, document_cpf, email, health_plan_type),
          professional:professionals (id, full_name, council_number),
          branch:branches (id, name),
          service:services (id, name)
        `
        )
        .eq('organization_id', orgId)
        .order('start_time', { ascending: true });

      if (scopedBranchId) primaryQuery = primaryQuery.eq('branch_id', scopedBranchId);
      if (scopedProfessionalId) primaryQuery = primaryQuery.eq('professional_id', scopedProfessionalId);
      if (dateFilter) {
        primaryQuery = primaryQuery
          .gte('start_time', `${dateFilter}T00:00:00`)
          .lte('start_time', `${dateFilter}T23:59:59.999`);
      }
      if (options?.limit && options.limit > 0) {
        primaryQuery = primaryQuery.limit(options.limit);
      }

      let { data: appointmentsData, error: appError } = await primaryQuery;

      if (appError) {
        console.warn('Primary appointments join failed, trying patient-only join:', appError.message);
        let fallbackPatientQuery = supabase
          .from('appointments')
          .select('*, patient:patients (*)')
          .eq('organization_id', orgId)
          .order('start_time', { ascending: true });

        if (scopedBranchId) fallbackPatientQuery = fallbackPatientQuery.eq('branch_id', scopedBranchId);
        if (scopedProfessionalId) {
          fallbackPatientQuery = fallbackPatientQuery.eq('professional_id', scopedProfessionalId);
        }
        if (dateFilter) {
          fallbackPatientQuery = fallbackPatientQuery
            .gte('start_time', `${dateFilter}T00:00:00`)
            .lte('start_time', `${dateFilter}T23:59:59.999`);
        }
        if (options?.limit && options.limit > 0) {
          fallbackPatientQuery = fallbackPatientQuery.limit(options.limit);
        }

        const res1 = await fallbackPatientQuery;
        appointmentsData = res1.data;
        appError = res1.error;
      }

      const patientsById = new Map<string, Record<string, unknown>>();
      if (appError) {
        console.warn('Patient join failed, trying flat appointments select(*):', appError.message);
        let flatQuery = supabase
          .from('appointments')
          .select('*')
          .eq('organization_id', orgId)
          .order('start_time', { ascending: true });

        if (scopedBranchId) flatQuery = flatQuery.eq('branch_id', scopedBranchId);
        if (scopedProfessionalId) flatQuery = flatQuery.eq('professional_id', scopedProfessionalId);
        if (dateFilter) {
          flatQuery = flatQuery
            .gte('start_time', `${dateFilter}T00:00:00`)
            .lte('start_time', `${dateFilter}T23:59:59.999`);
        }
        if (options?.limit && options.limit > 0) {
          flatQuery = flatQuery.limit(options.limit);
        }

        const res2 = await flatQuery;
        appointmentsData = res2.data;
        appError = res2.error;

        if (!appError && appointmentsData && appointmentsData.length > 0) {
          const { data: patientsRows } = await supabase
            .from('patients')
            .select('id, organization_id, full_name, phone, whatsapp, document_cpf, email, health_plan_type')
            .eq('organization_id', orgId);
          if (Array.isArray(patientsRows)) {
            for (const patRow of patientsRows as Array<Record<string, unknown>>) {
              if (patRow.id && String(patRow.organization_id || orgId) === orgId) {
                patientsById.set(String(patRow.id), patRow);
              }
            }
          }
        }
      }

      if (appError || !appointmentsData) {
        const errMsg = appError?.message || 'Erro desconhecido ao consultar public.appointments.';
        return {
          appointments: [],
          source: 'supabase',
          error: errMsg,
          count: 0,
        };
      }

      const branches = StorageService.getBranches(orgId);
      const defaultBranchId = branches[0]?.id || '';
      const defaultBranchName = branches[0]?.name || 'Unidade';

      const cachedPatients = getStored<Patient[]>(STORAGE_KEYS.PATIENTS, []).filter(
        (p) => p.organizationId === orgId
      );
      let patientsCacheDirty = false;

      const scopedRows = (appointmentsData as Array<Record<string, unknown>>).filter(
        (row) => String(row.organization_id || '') === orgId
      );

      const cloudAppointments: Appointment[] = scopedRows.map((row) => {
        const patientJoin =
          extractJoin(row.patient) ||
          extractJoin(row.patients) ||
          (row.patient_id ? patientsById.get(String(row.patient_id)) || null : null);
        const serviceJoin = extractJoin(row.service) || extractJoin(row.services);
        const profJoin = extractJoin(row.professional) || extractJoin(row.professionals);
        const branchJoin = extractJoin(row.branch) || extractJoin(row.branches);
        const roomJoin = extractJoin(row.room) || extractJoin(row.rooms);

        const resolvedPatientId = String(row.patient_id || patientJoin?.id || '');
        const resolvedPatientName = String(
          patientJoin?.full_name ||
            row.patient_name ||
            row.nome ||
            'Paciente'
        );
        const resolvedPatientPhone = String(
          patientJoin?.whatsapp ||
            patientJoin?.phone ||
            row.patient_phone ||
            row.whatsapp ||
            row.phone ||
            row.celular ||
            ''
        );

        if (patientJoin && patientJoin.id && patientJoin.full_name) {
          const patCpfClean = String(patientJoin.document_cpf || '').replace(/\D/g, '');
          const alreadyExists = cachedPatients.some(
            (p) =>
              p.id === String(patientJoin.id) ||
              (patCpfClean.length >= 11 &&
                p.documentCpf.replace(/\D/g, '') === patCpfClean)
          );
          if (!alreadyExists) {
            cachedPatients.unshift({
              id: String(patientJoin.id),
              organizationId: orgId,
              originBranchId: String(row.branch_id || defaultBranchId),
              fullName: String(patientJoin.full_name),
              documentCpf: String(patientJoin.document_cpf || ''),
              birthDate: '',
              gender: 'N',
              phone: String(patientJoin.phone || patientJoin.whatsapp || ''),
              whatsapp: String(patientJoin.whatsapp || patientJoin.phone || ''),
              email: String(patientJoin.email || ''),
              healthPlanType:
                patientJoin.health_plan_type === 'convenio' ? 'convenio' : 'particular',
              sharingMode: 'model_b_shared',
              authorizedBranchIds: [String(row.branch_id || defaultBranchId)],
              lgpdConsent: true,
              createdAt: String(row.created_at || new Date().toISOString()),
              isActive: true,
            });
            patientsCacheDirty = true;
          }
        }

        const rawNotes = row.notes ? String(row.notes) : '';
        const notesServiceMatch = rawNotes.match(/Tipo:\s*([^·\n]+)/i);
        const startTimeIso = String(row.start_time || row.created_at || new Date().toISOString());
        const endTimeIso = row.end_time
          ? String(row.end_time)
          : new Date(new Date(startTimeIso).getTime() + 50 * 60000).toISOString();

        return {
          id: String(row.id),
          organizationId: orgId,
          branchId: String(row.branch_id || defaultBranchId),
          branchName: String(
            branchJoin?.name || row.branch_name || row.unidade || defaultBranchName
          ),
          patientId: resolvedPatientId,
          patientName: resolvedPatientName,
          patientPhone: resolvedPatientPhone,
          professionalId: String(row.professional_id || profJoin?.id || ''),
          professionalName: String(
            row.professional_name_snapshot ||
              profJoin?.full_name ||
              row.professional_name ||
              row.especialista ||
              'Profissional Responsável'
          ),
          professionalNameSnapshot: row.professional_name_snapshot
            ? String(row.professional_name_snapshot)
            : undefined,
          serviceId: row.service_id ? String(row.service_id) : undefined,
          serviceName: String(
            row.service_name_snapshot ||
              serviceJoin?.name ||
              row.service_name ||
              row.tipo_atendimento ||
              (notesServiceMatch ? notesServiceMatch[1].trim() : 'Consulta Médica')
          ),
          serviceNameSnapshot: row.service_name_snapshot
            ? String(row.service_name_snapshot)
            : undefined,
          serviceDurationMinutesSnapshot:
            row.service_duration_minutes_snapshot != null
              ? Number(row.service_duration_minutes_snapshot)
              : undefined,
          servicePriceSnapshot:
            row.service_price_snapshot != null ? Number(row.service_price_snapshot) : undefined,
          roomId: row.room_id ? String(row.room_id) : undefined,
          roomName: String(
            roomJoin?.name ||
              row.room_name ||
              'Consultório 01'
          ),
          startTime: startTimeIso,
          endTime: endTimeIso,
          status: (row.status as AppointmentStatus) || 'scheduled',
          appointmentType:
            row.appointment_type === 'telemedicina' ? 'telemedicina' : 'presencial',
          notes: rawNotes || undefined,
          cancellationReason: row.cancellation_reason
            ? String(row.cancellation_reason)
            : undefined,
          isOverbook: Boolean(row.is_overbook),
          googleCalendarId: row.google_calendar_id ? String(row.google_calendar_id) : undefined,
          googleEventId: row.google_event_id ? String(row.google_event_id) : undefined,
          googleSyncStatus: row.google_sync_status
            ? (String(row.google_sync_status) as Appointment['googleSyncStatus'])
            : undefined,
          googleSyncError: row.google_sync_error ? String(row.google_sync_error) : undefined,
          googleSyncedAt: row.google_synced_at ? String(row.google_synced_at) : undefined,
          bookingOrigin: row.booking_origin ? String(row.booking_origin) : undefined,
          createdAt: String(row.created_at || new Date().toISOString()),
        };
      });

      if (patientsCacheDirty) {
        setStored(STORAGE_KEYS.PATIENTS, cachedPatients);
      }

      if (!dateFilter && !scopedBranchId && !scopedProfessionalId) {
        setStored(STORAGE_KEYS.APPOINTMENTS, cloudAppointments);
      }

      return {
        appointments: cloudAppointments,
        source: 'supabase',
        count: cloudAppointments.length,
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      return {
        appointments: [],
        source: 'supabase',
        error: errMsg,
        count: 0,
      };
    }
  },

  fetchAppointmentsFromCloud: async (
    dateFilter?: string,
    options?: FetchAppointmentsCloudOptions
  ): Promise<Appointment[]> => {
    const res = await StorageService.fetchAppointmentsFromCloudDetailed(dateFilter, options);
    return res.appointments;
  },

  updateAppointmentStatusInCloud: async (
    appointmentId: string,
    newStatus: AppointmentStatus,
    notes?: string
  ): Promise<{
    success: boolean;
    error?: string;
    googleWarning?: string;
    whatsappWarning?: string;
    whatsappNotice?: string;
  }> => {
    const supabase = getSupabase();
    if (!supabase) {
      return { success: false, error: 'Conexão com o Supabase não configurada neste ambiente.' };
    }

    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(appointmentId);
    if (!isUuid) {
      return { success: false, error: 'ID de agendamento inválido para atualização no banco.' };
    }

    try {
      const updatePayload: Record<string, unknown> = {
        status: newStatus,
        updated_at: new Date().toISOString(),
      };
      if (newStatus === 'cancelled' && notes) {
        updatePayload.cancellation_reason = notes;
      } else if (newStatus === 'scheduled' || newStatus === 'confirmed') {
        updatePayload.cancellation_reason = null;
        if (notes) updatePayload.notes = notes;
      } else if (notes) {
        updatePayload.notes = notes;
      }

      const { data: updatedRow, error } = await supabase
        .from('appointments')
        .update(updatePayload)
        .eq('id', appointmentId)
        .select('id, organization_id')
        .maybeSingle();

      if (error) {
        const msg = error.message || '';
        const friendly = msg.match(
          /(PATIENT_INACTIVE|APPOINTMENT_CONFLICT|PROFESSIONAL_BLOCKED|OUTSIDE_WORKING_HOURS|INCOMPATIBLE_PROFESSIONAL|INACTIVE_PROCEDURE|INVALID_INTERVAL):\s*(.+)/i
        );
        return {
          success: false,
          error: friendly
            ? friendly[2]
            : error.code === '42501'
              ? 'Sem permissão para alterar o status desta consulta (RLS).'
              : msg,
        };
      }

      StorageService.updateAppointmentStatus(
        appointmentId,
        newStatus,
        newStatus === 'cancelled' ? notes : undefined
      );

      let googleWarning: string | undefined;
      let whatsappWarning: string | undefined;
      let whatsappNotice: string | undefined;
      const orgId = updatedRow?.organization_id
        ? String(updatedRow.organization_id)
        : StorageService.getOrganization().id;

      if (orgId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orgId)) {
        try {
          const { GoogleCalendarService } = await import('./googleCalendarService');
          if (newStatus === 'cancelled') {
            const gCancel = await GoogleCalendarService.cancelAppointmentEvent(orgId, appointmentId);
            if (!gCancel.success && !gCancel.skipped && gCancel.error) {
              googleWarning = `Consulta cancelada no NexClin, mas houve falha ao remover evento no Google Agenda: ${gCancel.error}`;
            }
          } else if (newStatus === 'scheduled' || newStatus === 'confirmed') {
            const gSync = await GoogleCalendarService.syncAppointmentEvent(orgId, appointmentId);
            if (!gSync.success && !gSync.skipped && gSync.error) {
              googleWarning = `Status atualizado no NexClin, mas houve falha ao sincronizar no Google Agenda: ${gSync.error}`;
            }
          }
        } catch {
          // não bloqueia alteração de status no banco caso Edge Function não esteja publicada
        }

        if (newStatus === 'cancelled') {
          try {
            await supabase.functions.invoke('whatsapp-automation-scheduler', {
              body: {
                action: 'cancel_superseded',
                organizationId: orgId,
                appointmentId,
                reason: notes || 'Consulta cancelada na agenda.',
              },
            });
          } catch {
            // best-effort: o agendador também revalida o status antes de disparar
          }
        }

        const lifecycleEventType:
          | 'appointment_completed'
          | 'appointment_no_show'
          | 'appointment_cancelled'
          | null =
          newStatus === 'completed'
            ? 'appointment_completed'
            : newStatus === 'no_show'
              ? 'appointment_no_show'
              : newStatus === 'cancelled'
                ? 'appointment_cancelled'
                : null;

        const eventLabel =
          newStatus === 'completed'
            ? 'Atendimento concluído'
            : newStatus === 'no_show'
              ? 'Falta registrada'
              : 'Consulta cancelada';

        const eventNoun =
          newStatus === 'completed'
            ? 'orientação pós-atendimento'
            : newStatus === 'no_show'
              ? 'mensagem de falta'
              : 'aviso de cancelamento';

        if (lifecycleEventType && updatedRow?.id) {
          try {
            const { data: waData, error: waErr } = await supabase.functions.invoke(
              'whatsapp-automation-scheduler',
              {
                body: {
                  action: 'enqueue_appointment_event',
                  organizationId: orgId,
                  appointmentId,
                  eventType: lifecycleEventType,
                },
              }
            );
            if (waErr) {
              if (newStatus === 'completed') {
                whatsappWarning = `${eventLabel}, mas não foi possível acionar a automação pós-atendimento no WhatsApp (${waErr.message}).`;
              }
            } else if (waData && typeof waData === 'object') {
              const payload = waData as {
                success?: boolean;
                sent?: number;
                queued?: number;
                failed?: number;
                duplicatesIgnored?: number;
                skippedReason?: string;
                triggerResults?: Array<{
                  triggerName?: string;
                  outcome?: string;
                  scheduledFor?: string;
                  reason?: string;
                  errorCode?: string;
                }>;
              };
              const firstProblem = payload.triggerResults?.find(
                (r) => r.outcome === 'failed' || r.outcome === 'skipped'
              );
              const firstQueued = payload.triggerResults?.find((r) => r.outcome === 'queued');
              if ((payload.failed || 0) > 0) {
                whatsappWarning = `${eventLabel}, mas houve falha ao processar o envio (${eventNoun})${
                  firstProblem?.reason ? `: ${firstProblem.reason}` : ''
                }. Verifique o histórico na Central de WhatsApp.`;
              } else if ((payload.sent || 0) > 0) {
                whatsappNotice = `${eventLabel} e ${eventNoun} enviada pelo WhatsApp.`;
              } else if ((payload.queued || 0) > 0) {
                const whenText = firstQueued?.scheduledFor
                  ? new Date(firstQueued.scheduledFor).toLocaleString('pt-BR', {
                      timeZone: StorageService.getOrganization().timezone || 'America/Sao_Paulo',
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : '';
                whatsappNotice = `${eventLabel}. Mensagem (${eventNoun}) programada na fila do WhatsApp${
                  whenText ? ` para ${whenText}` : ''
                }.`;
              } else if (payload.skippedReason === 'INVALID_PHONE') {
                whatsappWarning =
                  `${eventLabel}, mas a ${eventNoun} não foi enviada: paciente sem número de WhatsApp válido.`;
              } else if (
                firstProblem?.errorCode === 'TEMPLATE_INACTIVE_OR_MISSING'
              ) {
                whatsappWarning =
                  `${eventLabel}, mas o modelo de mensagem (${eventNoun}) está inativo ou não vinculado ao gatilho.`;
              } else if (
                payload.skippedReason === 'WHATSAPP_NOT_CONFIGURED' ||
                payload.skippedReason === 'NO_ACTIVE_TRIGGERS'
              ) {
                // Clínicas sem WhatsApp configurado ou sem gatilho ativo não exibem erro alarmante
              } else if (payload.success === false && payload.skippedReason) {
                whatsappWarning = `${eventLabel}, mas a automação (${eventNoun}) não pôde ser enfileirada (${payload.skippedReason}).`;
              }
            }
          } catch {
            if (newStatus === 'completed') {
              whatsappWarning =
                'Atendimento concluído, mas o serviço de automação WhatsApp não respondeu. Verifique a publicação da Edge Function.';
            }
          }
        }
      }

      return {
        success: true,
        ...(googleWarning ? { googleWarning } : {}),
        ...(whatsappWarning ? { whatsappWarning } : {}),
        ...(whatsappNotice ? { whatsappNotice } : {}),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  },

  createAppointmentInCloud: async (input: {
    organizationId?: string;
    existingAppointmentId?: string;
    existingPatientId?: string;
    newPatient?: {
      fullName: string;
      documentCpf: string;
      phone: string;
      whatsapp?: string;
      email?: string;
    };
    branchId: string;
    professionalId: string;
    serviceId?: string;
    serviceName?: string;
    roomId?: string;
    roomName?: string;
    startTime: string;
    endTime: string;
    status: AppointmentStatus;
    appointmentType: 'presencial' | 'telemedicina';
    notes?: string;
    isOverbook?: boolean;
    dateYmd?: string;
    horaFormatada?: string;
    n8nInicio?: string;
    sendToN8n?: boolean;
  }): Promise<{
    success: boolean;
    appointment?: Appointment;
    message?: string;
    googleSyncWarning?: string;
    whatsappWarning?: string;
  }> => {
    const isUuid = (val?: string) =>
      Boolean(
        val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
      );

    const org = StorageService.getOrganization();
    const resolvedInputOrgId = isUuid(input.organizationId)
      ? input.organizationId
      : isUuid(org.id)
        ? org.id
        : undefined;

    if (!isUuid(input.existingAppointmentId)) {
      const localInactiveMatch = input.existingPatientId
        ? StorageService.getPatients(undefined, {
            includeInactive: true,
            organizationId: resolvedInputOrgId,
          }).find((p) => p.id === input.existingPatientId && p.isActive === false)
        : input.newPatient?.documentCpf
          ? StorageService.findPatientByCpf(input.newPatient.documentCpf, { includeInactive: true })
          : undefined;

      if (localInactiveMatch && localInactiveMatch.isActive === false) {
        return {
          success: false,
          message: `O paciente ${localInactiveMatch.fullName} está INATIVO e não pode receber novos agendamentos. Reative o cadastro na Gestão de Pacientes para continuar.`,
        };
      }
    }

    const supabase = getSupabase();
    if (!supabase) {
      return {
        success: false,
        message: 'Conexão com o Supabase não configurada. Não é possível salvar consultas fora do banco.',
      };
    }

    if (!resolvedInputOrgId) {
      return {
        success: false,
        message: 'Organização ativa não identificada para gravar o agendamento.',
      };
    }

    const clinic = StorageService.getClinic();
    const branches = StorageService.getBranches(resolvedInputOrgId);
    const professionals = StorageService.getProfessionals(resolvedInputOrgId);
    const services = StorageService.getServices(resolvedInputOrgId);
    const rooms = StorageService.getRooms(resolvedInputOrgId);

    const targetBranch = branches.find((b) => b.id === input.branchId) || (branches.length === 1 ? branches[0] : undefined);
    const targetProf = professionals.find((p) => p.id === input.professionalId);
    const targetService = services.find((s) => s.id === input.serviceId) || services[0];
    const targetRoom = rooms.find((r) => r.id === input.roomId) || rooms[0];

    let resolvedPatient: Patient | undefined;
    if (input.newPatient) {
      const nowIso = new Date().toISOString();
      resolvedPatient = {
        id: `pat_${Date.now()}`,
        organizationId: resolvedInputOrgId,
        originBranchId: targetBranch?.id || '',
        authorizedBranchIds: targetBranch?.id ? [targetBranch.id] : [],
        sharingMode: 'model_b_shared',
        fullName: input.newPatient.fullName.trim(),
        documentCpf: input.newPatient.documentCpf,
        birthDate: '',
        gender: 'N',
        phone: input.newPatient.phone,
        whatsapp: input.newPatient.whatsapp || input.newPatient.phone,
        email: input.newPatient.email || '',
        lgpdConsent: true,
        lgpdConsentDate: nowIso,
        administrativeNotes: 'Paciente cadastrado diretamente via Agenda Visual.',
        isActive: true,
        createdAt: nowIso,
      };
    } else if (input.existingPatientId) {
      resolvedPatient = StorageService.getPatients(undefined, {
        includeInactive: true,
        organizationId: resolvedInputOrgId,
      }).find((p) => p.id === input.existingPatientId);
      if (isUuid(input.existingPatientId)) {
        const { data: dbPat } = await supabase
          .from('patients')
          .select('*')
          .eq('organization_id', resolvedInputOrgId)
          .eq('id', input.existingPatientId)
          .maybeSingle();
        if (dbPat) {
          resolvedPatient = {
            id: String(dbPat.id),
            organizationId: String(dbPat.organization_id || resolvedInputOrgId),
            originBranchId: String(dbPat.origin_branch_id || ''),
            fullName: String(dbPat.full_name || ''),
            documentCpf: String(dbPat.document_cpf || ''),
            birthDate: String(dbPat.birth_date || ''),
            gender: String(dbPat.gender || 'N'),
            phone: String(dbPat.phone || ''),
            whatsapp: String(dbPat.whatsapp || dbPat.phone || ''),
            email: String(dbPat.email || ''),
            sharingMode: 'model_b_shared',
            createdAt: String(dbPat.created_at || new Date().toISOString()),
            isActive: dbPat.is_active !== false,
          };
        }
      }
    }

    if (!resolvedPatient) {
      return { success: false, message: 'Selecione ou cadastre um paciente válido para agendar.' };
    }

    if (!isUuid(input.existingAppointmentId) && resolvedPatient.isActive === false) {
      return {
        success: false,
        message: `O paciente ${resolvedPatient.fullName} está INATIVO e não pode receber novos agendamentos. Reative o cadastro na Gestão de Pacientes para continuar.`,
      };
    }

    const nowIso = new Date().toISOString();

    try {
      const supaOrgId = resolvedInputOrgId;

      // Resolver filial real no Supabase respeitando a escolha do formulário
      let supaBranchId = isUuid(input.branchId) ? input.branchId : undefined;
      if (!supaBranchId) {
        const { data: branchRow } = await supabase
          .from('branches')
          .select('id')
          .eq('organization_id', supaOrgId)
          .limit(1)
          .maybeSingle();
        supaBranchId = branchRow?.id ? String(branchRow.id) : undefined;
      }

      if (!supaBranchId) {
        return {
          success: false,
          message: 'Nenhuma filial cadastrada no Supabase para esta organização.',
        };
      }

      // Resolver profissional real no Supabase respeitando a escolha explícita do formulário
      const supaProfId = isUuid(input.professionalId) ? input.professionalId : undefined;
      if (!supaProfId) {
        return {
          success: false,
          message: 'Selecione o profissional responsável antes de salvar o agendamento.',
        };
      }

      let supaServiceId = isUuid(input.serviceId) ? input.serviceId : undefined;
      let resolvedServiceRow: {
        id: string;
        name: string;
        duration_minutes: number;
        price: number;
        is_active: boolean;
      } | null = null;

      if (supaServiceId) {
        const { data: srvData } = await supabase
          .from('services')
          .select('id, name, duration_minutes, price, is_active')
          .eq('id', supaServiceId)
          .maybeSingle();
        if (srvData) {
          resolvedServiceRow = {
            id: String(srvData.id),
            name: String(srvData.name || input.serviceName || 'Procedimento'),
            duration_minutes: Number(srvData.duration_minutes || 30),
            price: Number(srvData.price || 0),
            is_active: srvData.is_active !== false,
          };
          if (!isUuid(input.existingAppointmentId) && !resolvedServiceRow.is_active) {
            return {
              success: false,
              message: `O procedimento "${resolvedServiceRow.name}" está inativo e não pode ser selecionado para novos agendamentos.`,
            };
          }
        }
      }

      const supaRoomId = isUuid(input.roomId) ? input.roomId : undefined;

      // Validação completa no banco via RPC (compatibilidade, bloqueios, expediente e sobreposição)
      if (input.status !== 'cancelled') {
        const { data: rpcCheck, error: rpcErr } = await supabase.rpc(
          'medsync_check_professional_availability',
          {
            p_organization_id: supaOrgId,
            p_branch_id: supaBranchId,
            p_professional_id: supaProfId,
            p_service_id: supaServiceId || null,
            p_start_time: input.startTime,
            p_end_time: input.endTime,
            p_exclude_appointment_id: isUuid(input.existingAppointmentId)
              ? input.existingAppointmentId
              : null,
            p_is_overbook: Boolean(input.isOverbook),
          }
        );

        if (!rpcErr && rpcCheck && typeof rpcCheck === 'object') {
          const checkObj = rpcCheck as { available?: boolean; reason?: string };
          if (checkObj.available === false) {
            return {
              success: false,
              message:
                checkObj.reason ||
                'Horário indisponível para este profissional conforme regras da agenda.',
            };
          }
        } else if (rpcErr && rpcErr.code !== '42883') {
          return {
            success: false,
            message:
              rpcErr.message ||
              'Não foi possível validar a disponibilidade do profissional no servidor. Tente novamente.',
          };
        } else if (!input.isOverbook) {
          // Fallback direto apenas caso a RPC ainda não exista no ambiente (42883)
          let conflictQuery = supabase
            .from('appointments')
            .select('id, start_time, end_time')
            .eq('organization_id', supaOrgId)
            .eq('professional_id', supaProfId)
            .neq('status', 'cancelled')
            .lt('start_time', input.endTime)
            .gt('end_time', input.startTime);

          if (isUuid(input.existingAppointmentId)) {
            conflictQuery = conflictQuery.neq('id', input.existingAppointmentId!);
          }

          const { data: conflicts } = await conflictQuery.limit(1);
          if (conflicts && conflicts.length > 0) {
            return {
              success: false,
              message:
                'Conflito de horário: o profissional já possui outra consulta neste intervalo. Marque "Permitir Encaixe" se desejar sobrepor.',
            };
          }
        }
      }

      const cleanCpf = resolvedPatient.documentCpf.replace(/\D/g, '');
      let supaPatientId = isUuid(resolvedPatient.id) ? resolvedPatient.id : undefined;

      if (!supaPatientId && cleanCpf) {
        const { data: foundPat } = await supabase
          .from('patients')
          .select('id, is_active, full_name')
          .eq('organization_id', supaOrgId)
          .or(`document_cpf.eq.${resolvedPatient.documentCpf},document_cpf.eq.${cleanCpf}`)
          .limit(1)
          .maybeSingle();
        if (foundPat?.id) {
          if (foundPat.is_active === false && !isUuid(input.existingAppointmentId)) {
            return {
              success: false,
              message: `O paciente ${String(foundPat.full_name || resolvedPatient.fullName)} está INATIVO neste CPF e não pode receber novos agendamentos.`,
            };
          }
          supaPatientId = String(foundPat.id);
        }
      }

      if (!supaPatientId) {
        const { data: insertedPat, error: patErr } = await supabase
          .from('patients')
          .insert({
            organization_id: supaOrgId,
            origin_branch_id: supaBranchId,
            full_name: resolvedPatient.fullName,
            document_cpf: resolvedPatient.documentCpf,
            phone: resolvedPatient.phone,
            whatsapp: resolvedPatient.whatsapp || resolvedPatient.phone,
            email: resolvedPatient.email || null,
            lgpd_consent: true,
            lgpd_consent_date: nowIso,
            sharing_mode: 'model_b_shared',
          })
          .select('id')
          .single();

        if (patErr || !insertedPat?.id) {
          return {
            success: false,
            message:
              patErr?.code === '42501'
                ? 'Sem permissão para cadastrar paciente na agenda (RLS).'
                : patErr?.message || 'Erro ao salvar paciente no Supabase.',
          };
        }
        supaPatientId = String(insertedPat.id);
      }

      resolvedPatient = {
        ...resolvedPatient,
        id: supaPatientId,
        organizationId: supaOrgId,
        originBranchId: supaBranchId,
      };
      StorageService.upsertPatientCacheById(resolvedPatient);

      const snapshotDurationMinutes =
        resolvedServiceRow?.duration_minutes ??
        targetService?.durationMinutes ??
        Math.max(
          1,
          Math.round(
            (new Date(input.endTime).getTime() - new Date(input.startTime).getTime()) / 60000
          )
        );
      const snapshotServiceName =
        resolvedServiceRow?.name || input.serviceName || targetService?.name || 'Consulta Médica';
      const snapshotServicePrice =
        resolvedServiceRow?.price ?? targetService?.price ?? null;
      const snapshotProfName = targetProf?.fullName || 'Profissional Responsável';

      const formatDbAppointmentError = (err: { code?: string; message?: string } | null, fallback: string) => {
        const msg = err?.message || '';
        const friendly = msg.match(
          /(PATIENT_INACTIVE|APPOINTMENT_CONFLICT|PROFESSIONAL_BLOCKED|OUTSIDE_WORKING_HOURS|INCOMPATIBLE_PROFESSIONAL|INACTIVE_PROCEDURE|INVALID_INTERVAL):\s*(.+)/i
        );
        if (friendly) return friendly[2];
        if (err?.code === '42501') return fallback;
        return msg || fallback;
      };

      let savedAptId = input.existingAppointmentId || '';
      let resolvedSnapshotProfName = snapshotProfName;
      let resolvedSnapshotServiceName = snapshotServiceName;
      let resolvedSnapshotDuration = snapshotDurationMinutes;
      let resolvedSnapshotPrice = snapshotServicePrice;

      if (isUuid(input.existingAppointmentId)) {
        const { data: updatedApt, error: updErr } = await supabase
          .from('appointments')
          .update({
            branch_id: supaBranchId,
            patient_id: supaPatientId,
            professional_id: supaProfId,
            service_id: supaServiceId || null,
            room_id: supaRoomId || null,
            start_time: input.startTime,
            end_time: input.endTime,
            status: input.status,
            appointment_type: input.appointmentType,
            notes: input.notes || null,
            is_overbook: Boolean(input.isOverbook),
            updated_at: nowIso,
          })
          .eq('id', input.existingAppointmentId!)
          .select('id, service_name_snapshot, service_duration_minutes_snapshot, service_price_snapshot, professional_name_snapshot')
          .single();

        if (updErr || !updatedApt?.id) {
          return {
            success: false,
            message: formatDbAppointmentError(updErr, 'Erro ao atualizar agendamento no Supabase.'),
          };
        }
        savedAptId = String(updatedApt.id);
        if (updatedApt.professional_name_snapshot) {
          resolvedSnapshotProfName = String(updatedApt.professional_name_snapshot);
        }
        if (updatedApt.service_name_snapshot) {
          resolvedSnapshotServiceName = String(updatedApt.service_name_snapshot);
        }
        if (updatedApt.service_duration_minutes_snapshot != null) {
          resolvedSnapshotDuration = Number(updatedApt.service_duration_minutes_snapshot);
        }
        if (updatedApt.service_price_snapshot != null) {
          resolvedSnapshotPrice = Number(updatedApt.service_price_snapshot);
        }
      } else {
        const { data: insertedApt, error: insErr } = await supabase
          .from('appointments')
          .insert({
            organization_id: supaOrgId,
            branch_id: supaBranchId,
            patient_id: supaPatientId,
            professional_id: supaProfId,
            service_id: supaServiceId || null,
            room_id: supaRoomId || null,
            start_time: input.startTime,
            end_time: input.endTime,
            status: input.status,
            appointment_type: input.appointmentType,
            notes: input.notes || null,
            is_overbook: Boolean(input.isOverbook),
            service_name_snapshot: snapshotServiceName,
            service_duration_minutes_snapshot: snapshotDurationMinutes,
            service_price_snapshot: snapshotServicePrice,
            professional_name_snapshot: snapshotProfName,
          })
          .select('id')
          .single();

        if (insErr || !insertedApt?.id) {
          return {
            success: false,
            message: formatDbAppointmentError(insErr, 'Erro ao criar agendamento no Supabase.'),
          };
        }
        savedAptId = String(insertedApt.id);
      }

      const appointmentObj: Appointment = {
        id: savedAptId,
        organizationId: supaOrgId,
        branchId: supaBranchId,
        branchName: targetBranch?.name,
        patientId: supaPatientId,
        patientName: resolvedPatient.fullName,
        patientPhone: resolvedPatient.whatsapp || resolvedPatient.phone,
        professionalId: supaProfId,
        professionalName: resolvedSnapshotProfName,
        professionalNameSnapshot: resolvedSnapshotProfName,
        serviceId: supaServiceId,
        serviceName: resolvedSnapshotServiceName,
        serviceNameSnapshot: resolvedSnapshotServiceName,
        serviceDurationMinutesSnapshot: resolvedSnapshotDuration,
        servicePriceSnapshot: resolvedSnapshotPrice ?? undefined,
        roomId: supaRoomId,
        roomName: input.roomName || targetRoom?.name || 'Consultório 01',
        startTime: input.startTime,
        endTime: input.endTime,
        status: input.status,
        appointmentType: input.appointmentType,
        notes: input.notes,
        isOverbook: input.isOverbook,
        bookingOrigin: 'erp',
        createdAt: nowIso,
      };

      // Sincronizar criação, alteração/reagendamento ou cancelamento com Google Agenda da clínica/profissional
      let googleSyncWarning: string | undefined;
      try {
        const { GoogleCalendarService } = await import('./googleCalendarService');
        if (input.status === 'cancelled') {
          const gCancel = await GoogleCalendarService.cancelAppointmentEvent(supaOrgId, savedAptId);
          if (gCancel.success) {
            appointmentObj.googleSyncStatus = 'cancelled_external';
          } else if (!gCancel.skipped && gCancel.error) {
            appointmentObj.googleSyncStatus = 'sync_failed';
            appointmentObj.googleSyncError = gCancel.error;
            googleSyncWarning = `Agendamento salvo no NexClin, mas falhou ao cancelar evento no Google Agenda: ${gCancel.error}`;
          }
        } else {
          const gSync = await GoogleCalendarService.syncAppointmentEvent(supaOrgId, savedAptId);
          if (gSync.success && gSync.googleEventId) {
            appointmentObj.googleCalendarId = gSync.googleCalendarId;
            appointmentObj.googleEventId = gSync.googleEventId;
            appointmentObj.googleSyncStatus = 'synced';
            appointmentObj.googleSyncedAt = new Date().toISOString();
          } else if (!gSync.skipped && gSync.error) {
            appointmentObj.googleSyncStatus = 'sync_failed';
            appointmentObj.googleSyncError = gSync.error;
            googleSyncWarning = `Agendamento salvo no NexClin, mas falhou ao sincronizar com Google Agenda: ${gSync.error}`;
          }
        }
      } catch {
        // segue normalmente se a clínica ainda não configurou Google Agenda
      }

      StorageService.saveAppointment(appointmentObj);

      // Ao editar/reagendar uma consulta existente, cancelar lembretes pendentes de horários antigos
      if (isUuid(input.existingAppointmentId)) {
        try {
          const newStartMs = new Date(input.startTime).getTime();
          const keepSourceRef = Number.isNaN(newStartMs)
            ? undefined
            : `apt:${Math.floor(newStartMs / 1000)}`;
          await supabase.functions.invoke('whatsapp-automation-scheduler', {
            body: {
              action: 'cancel_superseded',
              organizationId: supaOrgId,
              appointmentId: savedAptId,
              ...(input.status !== 'cancelled' && keepSourceRef ? { keepSourceRef } : {}),
              reason:
                input.status === 'cancelled'
                  ? input.notes || 'Consulta cancelada na agenda.'
                  : 'Consulta reagendada; lembretes do horário anterior cancelados.',
            },
          });
        } catch {
          // best-effort: o agendador também revalida horários na execução
        }
      }

      // Disparo opcional para n8n / WhatsApp apenas após confirmação no Supabase + Google Agenda
      let whatsappWarning: string | undefined;
      if (input.sendToN8n && !input.existingAppointmentId) {
        const webhookUrl = (
          clinic.n8nWebhookAgendamento ||
          'https://n8n.srv1352561.hstgr.cloud/webhook/agendaclinica'
        ).trim();

        const cleanPhone = (resolvedPatient.whatsapp || resolvedPatient.phone).replace(/\D/g, '');
        const celularE164 =
          cleanPhone.startsWith('55') && cleanPhone.length >= 12
            ? `+${cleanPhone}`
            : `+55${cleanPhone}`;

        const orgTz = org.timezone || 'America/Sao_Paulo';
        const startDtForFmt = new Date(input.startTime);
        const dateYmd =
          input.dateYmd ||
          new Intl.DateTimeFormat('en-CA', {
            timeZone: orgTz,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(startDtForFmt);
        const formattedDateBr = startDtForFmt.toLocaleDateString('pt-BR', { timeZone: orgTz });
        const horaFmt =
          input.horaFormatada ||
          startDtForFmt.toLocaleTimeString('pt-BR', {
            hour: '2-digit',
            minute: '2-digit',
            timeZone: orgTz,
          });
        const branchLabel = targetBranch
          ? `${targetBranch.name}${targetBranch.city ? ` (${targetBranch.city}${targetBranch.state ? `/${targetBranch.state}` : ''})` : ''}`
          : 'nossa clínica';
        const branchAddress = targetBranch
          ? [
              [targetBranch.street, targetBranch.number].filter(Boolean).join(', '),
              targetBranch.neighborhood,
              targetBranch.city && targetBranch.state
                ? `${targetBranch.city}/${targetBranch.state}`
                : targetBranch.city || targetBranch.state,
            ]
              .filter(Boolean)
              .join(' - ') || branchLabel
          : branchLabel;

        // Carrega gatilho e modelo ativo de confirmação imediata da própria clínica (preservando emojis)
        let immediateConfirmationEnabled =
          clinic.automationTriggers?.immediateConfirmation !== false;
        let selectedTemplateId: string | null = null;
        let selectedTemplateContent: string | null = null;

        try {
          const { data: trigRow } = await supabase
            .from('whatsapp_automation_triggers')
            .select('id, status, template_id')
            .eq('organization_id', supaOrgId)
            .eq('trigger_code', 'immediate_confirmation')
            .limit(1)
            .maybeSingle();

          if (trigRow) {
            immediateConfirmationEnabled = String(trigRow.status || '') === 'active';
            if (trigRow.template_id) {
              const { data: linkedTpl } = await supabase
                .from('message_templates')
                .select('id, content, is_active')
                .eq('organization_id', supaOrgId)
                .eq('id', String(trigRow.template_id))
                .maybeSingle();
              if (linkedTpl && linkedTpl.is_active !== false && linkedTpl.content) {
                selectedTemplateId = String(linkedTpl.id);
                selectedTemplateContent = String(linkedTpl.content);
              }
            }
          }

          if (!selectedTemplateContent) {
            const { data: catTpl } = await supabase
              .from('message_templates')
              .select('id, content')
              .eq('organization_id', supaOrgId)
              .eq('category', 'immediate_confirmation')
              .eq('is_active', true)
              .order('updated_at', { ascending: false })
              .limit(1)
              .maybeSingle();
            if (catTpl?.content) {
              selectedTemplateId = String(catTpl.id);
              selectedTemplateContent = String(catTpl.content);
            }
          }
        } catch {
          // fallback para cache local isolado da própria clínica abaixo
        }

        if (!selectedTemplateContent) {
          const cachedOrgTemplates = filterByOrganizationScope(
            StorageService.getTemplates(),
            supaOrgId
          );
          const localImmediateTpl = cachedOrgTemplates.find(
            (t) => t.category === 'immediate_confirmation' && t.isActive !== false && t.content
          );
          if (localImmediateTpl) {
            selectedTemplateId = localImmediateTpl.id;
            selectedTemplateContent = localImmediateTpl.content;
          }
        }

        const confirmationText = renderWhatsAppTemplateLocal(
          selectedTemplateContent || DEFAULT_IMMEDIATE_CONFIRMATION_TEMPLATE,
          {
            nome_paciente: appointmentObj.patientName,
            nome_clinica: (clinic.tradeName || org.name || 'Nossa Clínica').split('-')[0].trim(),
            nome_filial: targetBranch?.name || branchLabel,
            nome_profissional: appointmentObj.professionalName,
            data_consulta: formattedDateBr,
            horario_consulta: horaFmt,
            endereco_filial: branchAddress,
            telefone_clinica: clinic.phone || targetBranch?.phone || '',
            servico: appointmentObj.serviceName || 'Consulta',
          }
        );

        try {
          await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              unidade: branchLabel,
              branch_id: supaBranchId,
              especialista: targetProf?.fullName || 'Profissional Responsável',
              professional_id: supaProfId,
              service_id: supaServiceId || null,
              tipo_atendimento: input.serviceName || targetService?.name || 'Primeira consulta',
              nome: resolvedPatient.fullName,
              cpf: cleanCpf,
              celular: celularE164,
              email: resolvedPatient.email || '',
              assunto: input.notes || '',
              data: dateYmd,
              horario: input.n8nInicio || input.startTime,
              hora_formatada: horaFmt,
              inicio: input.n8nInicio || input.startTime,
              tenant_slug: org.slug || '',
              organization_id: supaOrgId,
              clinic_cnpj: clinic.documentNumber || '',
              appointment_id: savedAptId,
              google_calendar_id: appointmentObj.googleCalendarId || null,
              google_event_id: appointmentObj.googleEventId || null,
              template_id: selectedTemplateId,
              rendered_message: confirmationText,
              already_persisted_in_supabase: true,
              already_synced_google: Boolean(appointmentObj.googleEventId),
            }),
          });
        } catch (n8nErr) {
          console.warn('Aviso ao enviar confirmação para webhook n8n:', n8nErr);
        }

        if (appointmentObj.patientPhone && immediateConfirmationEnabled) {
          const hasAllMegaCreds = Boolean(
            clinic.megaapiInstanceUrl?.trim() &&
              clinic.megaapiInstanceKey?.trim() &&
              clinic.megaapiToken?.trim()
          );

          if (hasAllMegaCreds) {
            try {
              const { sendWhatsAppMessage } = await import('./megaApiService');
              const sendRes = await sendWhatsAppMessage(
                appointmentObj.patientPhone,
                confirmationText,
                clinic,
                {
                  organizationId: supaOrgId,
                  branchId: appointmentObj.branchId,
                  patientId: appointmentObj.patientId,
                  patientName: appointmentObj.patientName,
                  appointmentId: appointmentObj.id,
                  recordAttemptOnFailure: true,
                }
              );
              if (!sendRes.success) {
                whatsappWarning = `Agendamento salvo, mas houve falha ao enviar a confirmação no WhatsApp (${sendRes.error || 'erro na API'}).`;
              }
            } catch (megaErr) {
              const errMsg = megaErr instanceof Error ? megaErr.message : String(megaErr);
              console.warn('Aviso ao disparar WhatsApp de confirmação:', megaErr);
              whatsappWarning = `Agendamento salvo, mas houve falha ao enviar a confirmação no WhatsApp (${errMsg}).`;
            }
          }
        }
      }

      return {
        success: true,
        appointment: appointmentObj,
        ...(googleSyncWarning ? { googleSyncWarning } : {}),
        ...(whatsappWarning ? { whatsappWarning } : {}),
      };
    } catch (supaErr) {
      return {
        success: false,
        message: supaErr instanceof Error ? supaErr.message : String(supaErr),
      };
    }
  },

  fetchWaitlistFromCloudDetailed: async (
    branchFilterId?: string,
    organizationId?: string
  ): Promise<{ waitlist: WaitlistEntry[]; error?: string }> => {
    const supabase = getSupabase();
    if (!supabase) {
      return {
        waitlist: [],
        error: 'Conexão com o Supabase não configurada neste ambiente.',
      };
    }

    const candidateOrgId = organizationId ?? StorageService.getOrganization().id;
    if (!isUuidString(candidateOrgId)) {
      return {
        waitlist: [],
        error: 'Organização ativa não identificada para carregar a lista de espera.',
      };
    }

    const orgId = candidateOrgId.trim();

    try {
      let query = supabase
        .from('waitlist')
        .select(
          `
          id,
          organization_id,
          branch_id,
          patient_id,
          professional_id,
          specialty_id,
          preferred_days,
          preferred_period,
          notes,
          status,
          created_at,
          patients (
            full_name,
            phone,
            whatsapp
          )
        `
        )
        .eq('organization_id', orgId)
        .eq('status', 'waiting')
        .order('created_at', { ascending: false });

      if (branchFilterId && branchFilterId !== 'all' && isUuidString(branchFilterId)) {
        query = query.eq('branch_id', branchFilterId);
      }

      const { data, error } = await query;

      if (error || !data) {
        return {
          waitlist: [],
          error:
            error?.code === '42501'
              ? 'Acesso bloqueado à lista de espera (RLS). Aplique a migration de RLS ou verifique permissões.'
              : error?.message || 'Erro ao carregar lista de espera do Supabase.',
        };
      }

      const cloudWaitlist: WaitlistEntry[] = (data as Array<Record<string, unknown>>)
        .filter((row) => String(row.organization_id || '') === orgId)
        .map((row) => {
          const pat = Array.isArray(row.patients)
            ? (row.patients[0] as Record<string, unknown> | undefined)
            : (row.patients as Record<string, unknown> | null);
          return {
            id: String(row.id),
            organizationId: orgId,
            branchId: String(row.branch_id),
            patientId: String(row.patient_id),
            patientName: String(pat?.full_name || 'Paciente'),
            patientPhone: String(pat?.whatsapp || pat?.phone || ''),
            professionalId: row.professional_id ? String(row.professional_id) : undefined,
            specialtyId: row.specialty_id ? String(row.specialty_id) : undefined,
            preferredDays: Array.isArray(row.preferred_days)
              ? (row.preferred_days as string[])
              : [],
            preferredPeriod:
              (row.preferred_period as WaitlistEntry['preferredPeriod']) || 'qualquer',
            notes: row.notes ? String(row.notes) : undefined,
            status: (row.status as WaitlistEntry['status']) || 'waiting',
            createdAt: String(row.created_at || new Date().toISOString()),
          };
        });

      if (!branchFilterId || branchFilterId === 'all') {
        setStored(STORAGE_KEYS.WAITLIST, cloudWaitlist);
      }

      return { waitlist: cloudWaitlist };
    } catch (err) {
      return {
        waitlist: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  fetchWaitlistFromCloud: async (
    branchFilterId?: string,
    organizationId?: string
  ): Promise<WaitlistEntry[]> => {
    const res = await StorageService.fetchWaitlistFromCloudDetailed(branchFilterId, organizationId);
    return res.waitlist;
  },

  createWaitlistInCloud: async (
    entry: WaitlistEntry
  ): Promise<{ success: boolean; entry?: WaitlistEntry; error?: string }> => {
    const supabase = getSupabase();
    if (!supabase) {
      return { success: false, error: 'Conexão com o Supabase não configurada.' };
    }

    const isUuid = (val?: string) =>
      Boolean(
        val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
      );

    try {
      const localOrg = StorageService.getOrganization();
      const orgId = isUuid(entry.organizationId)
        ? entry.organizationId
        : isUuid(localOrg.id)
          ? localOrg.id
          : undefined;

      if (!orgId) {
        return { success: false, error: 'Organização ativa não identificada no Supabase.' };
      }

      let branchId = isUuid(entry.branchId) ? entry.branchId : undefined;
      if (!branchId) {
        const { data: branchRow } = await supabase
          .from('branches')
          .select('id')
          .eq('organization_id', orgId)
          .limit(1)
          .maybeSingle();
        branchId = branchRow?.id ? String(branchRow.id) : undefined;
      }

      if (!branchId) {
        return { success: false, error: 'Filial não encontrada no Supabase.' };
      }

      let profId = isUuid(entry.professionalId) ? entry.professionalId : undefined;
      if (!profId && !entry.professionalId) {
        const { data: profRow } = await supabase
          .from('professionals')
          .select('id')
          .eq('organization_id', orgId)
          .limit(1)
          .maybeSingle();
        profId = profRow?.id ? String(profRow.id) : undefined;
      }

      let supaPatientId = isUuid(entry.patientId) ? entry.patientId : undefined;
      if (supaPatientId) {
        const { data: patStatusRow } = await supabase
          .from('patients')
          .select('id, is_active, full_name')
          .eq('id', supaPatientId)
          .maybeSingle();
        if (patStatusRow && patStatusRow.is_active === false) {
          return {
            success: false,
            error: `O paciente ${String(patStatusRow.full_name || entry.patientName)} está INATIVO e não pode ser incluído na lista de espera.`,
          };
        }
      } else {
        const localPatient = StorageService.getPatients(undefined, { includeInactive: true }).find(
          (p) => p.id === entry.patientId
        );
        if (localPatient) {
          if (localPatient.isActive === false) {
            return {
              success: false,
              error: `O paciente ${localPatient.fullName} está INATIVO e não pode ser incluído na lista de espera.`,
            };
          }
          const cleanCpf = localPatient.documentCpf.replace(/\D/g, '');
          const { data: patRow } = await supabase
            .from('patients')
            .select('id, is_active, full_name')
            .eq('organization_id', orgId)
            .or(`document_cpf.eq.${localPatient.documentCpf},document_cpf.eq.${cleanCpf}`)
            .limit(1)
            .maybeSingle();
          if (patRow?.id) {
            if (patRow.is_active === false) {
              return {
                success: false,
                error: `O paciente ${String(patRow.full_name || localPatient.fullName)} está INATIVO e não pode ser incluído na lista de espera.`,
              };
            }
            supaPatientId = String(patRow.id);
          }
        }
      }

      if (!supaPatientId) {
        return {
          success: false,
          error: 'Paciente não encontrado no banco de dados Supabase. Cadastre o paciente antes.',
        };
      }

      const { data: inserted, error } = await supabase
        .from('waitlist')
        .insert({
          organization_id: orgId,
          branch_id: branchId,
          patient_id: supaPatientId,
          professional_id: profId || null,
          preferred_days: entry.preferredDays,
          preferred_period: entry.preferredPeriod,
          notes: entry.notes || null,
          status: 'waiting',
        })
        .select('id, created_at')
        .single();

      if (error || !inserted?.id) {
        const msg = error?.message || '';
        return {
          success: false,
          error: msg.includes('PATIENT_INACTIVE:')
            ? msg.replace(/^.*PATIENT_INACTIVE:\s*/i, '')
            : error?.code === '42501'
              ? 'Sem permissão para adicionar paciente à lista de espera (RLS).'
              : msg || 'Erro ao gravar na lista de espera.',
        };
      }

      const finalEntry: WaitlistEntry = {
        ...entry,
        id: String(inserted.id),
        organizationId: orgId,
        branchId,
        patientId: supaPatientId,
        professionalId: profId,
        createdAt: String(inserted.created_at || entry.createdAt),
      };
      StorageService.saveWaitlistEntry(finalEntry);
      return { success: true, entry: finalEntry };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  removeWaitlistInCloud: async (id: string): Promise<{ success: boolean; error?: string }> => {
    const supabase = getSupabase();
    if (!supabase) {
      return { success: false, error: 'Conexão com o Supabase não configurada.' };
    }
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    if (!isUuid) {
      return { success: false, error: 'ID inválido para remoção na lista de espera.' };
    }

    try {
      const { error } = await supabase.from('waitlist').delete().eq('id', id);
      if (error) {
        return {
          success: false,
          error:
            error.code === '42501'
              ? 'Sem permissão para remover item da lista de espera (RLS).'
              : error.message,
        };
      }
      StorageService.removeWaitlistEntry(id);
      return { success: true };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
};


