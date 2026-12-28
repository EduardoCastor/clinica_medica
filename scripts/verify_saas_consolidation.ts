import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ONBOARDING_STEPS,
  calculatePlanCyclePricing,
  computeTrialLicenseState,
  deriveQuarterlyDiscount,
  deriveYearlyDiscount,
  normalizeOnboardingProgress,
  resolveCanonicalLicenseStatus,
  sortPlansByCommercialOrder,
} from '../src/services/saasCommercialUtils';
import {
  PRODUCTION_DOMAINS,
  isClinicLoginPath,
  isResetPasswordPath,
  resolveTenantFromInputs,
} from '../src/services/domainResolver';
import { INITIAL_PLANS } from '../src/services/mockData';
import { validatePublicSupabaseKey } from '../src/services/supabaseClient';
import {
  computeHmacSha256Hex,
  extractWebhookEventFields,
  isPaymentWebhookIntegrationReady,
  validateInvoiceSettlementCandidate,
  verifyWebhookHmacSignature,
} from '../supabase/functions/_shared/paymentWebhookSecurity';
import { Organization, Plan } from '../src/types';
import { isNewtonMurebTenant, NEWTON_MUREB_ORG_UUID } from '../src/components/ClinicBrandLogo';
import { NEUTRAL_CLINIC, NEUTRAL_ORGANIZATION } from '../src/services/storage';
import { getPasswordResetRedirectUrl } from '../src/config/appConfig';
import {
  EXPIRED_RECOVERY_LINK_MESSAGE,
  PASSWORD_MISMATCH_MESSAGE,
  PASSWORD_UPDATE_SUCCESS_MESSAGE,
  extractRecoveryUrlSignals,
  isSessionAuthorizedForRecovery,
  translatePasswordResetError,
  validatePasswordPolicy,
} from '../src/services/passwordRecoveryUtils';
import {
  CLINIC_BRANDING_BUCKET,
  MAX_CLINIC_LOGO_BYTES,
  appendCacheBuster,
  extractClinicBrandingStoragePath,
  isPathScopedToOrganization,
  isValidExternalLogoUrl,
  validateClinicLogoFile,
} from '../src/services/clinicBrandingService';
import {
  CLINIC_WEBSITES_BUCKET,
  applyTemplateToWebsiteConfig,
  buildStarterWebsiteTemplate,
  deriveDomainLifecycleStatus,
  extractNexclinSubdomainFromHost,
  getClinicWebsitePublicUrl,
  isReservedNexclinSubdomain,
  isValidWebsiteSubdomainSlug,
  normalizeWebsiteSubdomainSlug,
  resolveEffectiveTemplateConfig,
} from '../src/services/websiteTemplateService';
import { Clinic, WebsiteConfig } from '../src/types';
import { MENU_DEFINITIONS, DEFAULT_ROLE_PERMISSIONS } from '../src/services/rbacConfig';
import {
  calculateEndTimeFromStart,
  getCompatibleProfessionalsForService,
  resolveProfessionalSelectionOnServiceChange,
  evaluateLocalSlotAvailability,
  buildAvailableSlotSuggestions,
  parseBrlPriceInput,
  formatDurationLabel,
  translateSchedulingErrorMessage,
} from '../src/services/servicesCloudService';
import {
  extractAvailableAnthropometryMetrics,
  extractMultiMetricSeries,
  groupSeriesByUnit,
} from '../src/services/pepClinicalUtils';

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.signature`;
}

async function runTests() {
  const root = process.cwd();
  const migrationBasePath = path.join(
    root,
    'supabase/migrations/20261127000000_saas_commercial_trials_licenses_billing.sql'
  );
  const hardeningMigrationPath = path.join(
    root,
    'supabase/migrations/20261127010000_saas_commercial_audit_hardening.sql'
  );
  assert.equal(fs.existsSync(migrationBasePath), true, 'Original migration 20261127000000 must be preserved');
  assert.equal(fs.existsSync(hardeningMigrationPath), true, 'Hardening migration 20261127010000 must exist');

  const hardeningSql = fs.readFileSync(hardeningMigrationPath, 'utf8');
  const webhookEdgeCode = fs.readFileSync(
    path.join(root, 'supabase/functions/saas-payment-webhook/index.ts'),
    'utf8'
  );
  const trialSignupEdgeCode = fs.readFileSync(
    path.join(root, 'supabase/functions/saas-trial-signup/index.ts'),
    'utf8'
  );
  const billingEdgeCode = fs.readFileSync(
    path.join(root, 'supabase/functions/saas-billing/index.ts'),
    'utf8'
  );
  const platformAdminEdgeCode = fs.readFileSync(
    path.join(root, 'supabase/functions/saas-platform-admin/index.ts'),
    'utf8'
  );

  // 1. Secret Key Protection Tests (Browser key guard)
  {
    const secretPrefixRes = validatePublicSupabaseKey('sb_secret_1234567890abcdef');
    assert.equal(secretPrefixRes.valid, false);
    assert.equal(secretPrefixRes.isSecretKey, true);

    const serviceRoleJwt = makeJwt({ role: 'service_role', iss: 'supabase' });
    const serviceRoleRes = validatePublicSupabaseKey(serviceRoleJwt);
    assert.equal(serviceRoleRes.valid, false);
    assert.equal(serviceRoleRes.isSecretKey, true);

    const supabaseAdminJwt = makeJwt({ role: 'supabase_admin', iss: 'supabase' });
    const adminJwtRes = validatePublicSupabaseKey(supabaseAdminJwt);
    assert.equal(adminJwtRes.valid, false);
    assert.equal(adminJwtRes.isSecretKey, true);

    const anonJwt = makeJwt({ role: 'anon', iss: 'supabase' });
    const anonRes = validatePublicSupabaseKey(anonJwt);
    assert.equal(anonRes.valid, true);
    assert.equal(anonRes.isSecretKey, false);

    const publishableRes = validatePublicSupabaseKey('sb_publishable_valid_key_example');
    assert.equal(publishableRes.valid, true);
    assert.equal(publishableRes.isSecretKey, false);
  }

  // 2. Centralized Pricing Consistency & Server DB Pricing RPC Check
  {
    const paidPlan: Plan = {
      id: 'plan_advanced',
      code: 'advanced',
      name: 'Avançado',
      description: 'Multiunidade',
      priceMonthly: 500,
      priceYearly: 0,
      quarterlyDiscountPercent: 10,
      yearlyDiscountPercent: 20,
      displayOrder: 3,
      trialDays: 0,
      maxBranches: 10,
      maxUsers: 25,
      maxPatients: 10000,
      hasPatientSharing: true,
      hasWhatsAppAutomation: true,
      hasCustomWebsite: true,
      hasFinancialModule: true,
      hasAdvancedReports: true,
      isActive: true,
    };

    const monthly = calculatePlanCyclePricing(paidPlan, 'monthly');
    assert.equal(monthly.finalPeriodAmount, 500);
    assert.equal(monthly.effectiveMonthly, 500);
    assert.equal(monthly.discountPercent, 0);

    const quarterly = calculatePlanCyclePricing(paidPlan, 'quarterly');
    assert.equal(quarterly.fullPeriodAmount, 1500);
    assert.equal(quarterly.discountPercent, 10);
    assert.equal(quarterly.finalPeriodAmount, 1350);
    assert.equal(quarterly.effectiveMonthly, 450);

    const yearly = calculatePlanCyclePricing(paidPlan, 'yearly');
    assert.equal(yearly.fullPeriodAmount, 6000);
    assert.equal(yearly.discountPercent, 20);
    assert.equal(yearly.finalPeriodAmount, 4800);
    assert.equal(yearly.effectiveMonthly, 400);

    const ordered = sortPlansByCommercialOrder([
      { ...paidPlan, id: '3', code: 'advanced', displayOrder: 3 },
      { ...paidPlan, id: '1', code: 'trial', priceMonthly: 0, displayOrder: 1 },
      { ...paidPlan, id: '2', code: 'basic', priceMonthly: 200, displayOrder: 2 },
    ]);
    assert.deepEqual(
      ordered.map((p) => p.code),
      ['trial', 'basic', 'advanced']
    );

    assert.equal(
      billingEdgeCode.includes("'medsync_compute_plan_pricing'"),
      true,
      'saas-billing must compute checkout amount via SQL medsync_compute_plan_pricing'
    );
    assert.equal(
      platformAdminEdgeCode.includes("'medsync_compute_plan_pricing'"),
      true,
      'saas-platform-admin must compute manual invoice pricing via SQL medsync_compute_plan_pricing'
    );
  }

  // 3. Super Admin DB Verification, Zero Clinical Access & SQL Grants
  {
    assert.equal(
      platformAdminEdgeCode.includes("callerProfile.role_code !== 'super_admin'"),
      true,
      'saas-platform-admin must verify super_admin role in user_profiles DB'
    );
    assert.equal(
      /user\.user_metadata|authUser\.user_metadata|app_metadata/.test(platformAdminEdgeCode),
      false,
      'saas-platform-admin must not trust auth user_metadata or app_metadata for admin role'
    );
    assert.equal(
      hardeningSql.includes(
        'REVOKE ALL ON FUNCTION public.medsync_is_saas_platform_admin() FROM PUBLIC, anon;'
      ),
      true,
      'medsync_is_saas_platform_admin must revoke EXECUTE from PUBLIC and anon'
    );
    assert.equal(
      hardeningSql.includes('CREATE POLICY "Plans super admin read" ON public.plans'),
      true,
      'public.plans must isolate super admin read policy to authenticated callers'
    );

    const forbiddenClinicalTables = [
      "from('medical_records')",
      "from('patient_anamnesis_records')",
      "from('prescriptions')",
      "from('medical_certificates')",
      "from('lab_orders')",
      "from('exam_results')",
      "from('medical_documents')",
    ];
    for (const tbl of forbiddenClinicalTables) {
      assert.equal(
        platformAdminEdgeCode.includes(tbl),
        false,
        `saas-platform-admin must NEVER query clinical table: ${tbl}`
      );
    }

    const saasDashboardCode = fs.readFileSync(
      path.join(root, 'src/modules/saas-admin/SaasAdminDashboard.tsx'),
      'utf8'
    );
    for (const tbl of forbiddenClinicalTables) {
      assert.equal(
        saasDashboardCode.includes(tbl),
        false,
        `SaasAdminDashboard must NEVER query clinical table: ${tbl}`
      );
    }
  }

  // 4. Cross-Tenant Isolation & Privileged Function Hardening in SQL
  {
    assert.equal(
      hardeningSql.includes('public.medsync_can_access_org(target_org_id)'),
      true,
      'medsync_org_has_active_write_access must validate caller membership via medsync_can_access_org'
    );
    assert.equal(
      hardeningSql.includes(
        'REVOKE ALL ON FUNCTION public.medsync_org_has_active_write_access(UUID) FROM PUBLIC, anon;'
      ),
      true,
      'medsync_org_has_active_write_access must revoke EXECUTE from PUBLIC and anon'
    );
    assert.equal(
      hardeningSql.includes(
        'REVOKE ALL ON FUNCTION public.medsync_sync_expired_trials() FROM PUBLIC, anon, authenticated;'
      ),
      true,
      'medsync_sync_expired_trials must be restricted exclusively to service_role'
    );
    assert.equal(
      hardeningSql.includes(
        'REVOKE ALL ON FUNCTION public.medsync_provision_trial_organization(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;'
      ),
      true,
      'medsync_provision_trial_organization must be restricted exclusively to service_role'
    );
    assert.equal(
      hardeningSql.includes(
        'REVOKE ALL ON FUNCTION public.medsync_process_payment_webhook_event(TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, TEXT, JSONB) FROM PUBLIC, anon, authenticated;'
      ),
      true,
      'medsync_process_payment_webhook_event must be restricted exclusively to service_role'
    );
    assert.equal(
      /CREATE OR REPLACE FUNCTION public\.medsync_compute_plan_pricing[\s\S]*?LANGUAGE plpgsql\s+IMMUTABLE\s+SET search_path = public/i.test(
        hardeningSql
      ),
      true,
      'medsync_compute_plan_pricing must not use SECURITY DEFINER and must pin search_path'
    );
    assert.equal(
      /CREATE OR REPLACE FUNCTION public\.medsync_prevent_saas_audit_mutation[\s\S]*?LANGUAGE plpgsql\s+SET search_path = public/i.test(
        hardeningSql
      ),
      true,
      'medsync_prevent_saas_audit_mutation must not use SECURITY DEFINER and must pin search_path'
    );
  }

  // 5. Legacy Organizations Preservation (no unsafe ELSE 'TESTE_ATIVO')
  {
    assert.equal(
      hardeningSql.includes("WHEN lower(trim(COALESCE(o.status, ''))) IN ('cancelled', 'canceled') THEN 'CANCELADA'"),
      true,
      'Legacy cancelled organizations must map to CANCELADA'
    );
    assert.equal(
      hardeningSql.includes("WHEN lower(trim(COALESCE(o.status, ''))) = 'expired' THEN 'TESTE_EXPIRADO'"),
      true,
      'Legacy expired organizations must map to TESTE_EXPIRADO'
    );
    assert.equal(
      hardeningSql.includes("ELSE 'SUSPENSA'"),
      true,
      'Unrecognized legacy statuses must fail-closed to SUSPENSA (never TESTE_ATIVO)'
    );
  }

  // 6. 10-Day Trial Lifecycle, Write Blocking, SELECT Preservation & Addendums Coverage
  {
    const now = new Date('2026-11-27T12:00:00.000Z');
    const baseOrg: Organization = {
      id: 'org-1',
      name: 'Clínica Exemplo',
      slug: 'clinica-exemplo',
      planId: 'plan_trial',
      status: 'trial',
      licenseStatus: 'TESTE_ATIVO',
      billingCycle: 'trial',
      trialEndsAt: '2026-12-07T12:00:00.000Z',
      subscriptionRenewsAt: '',
      createdAt: '2026-11-27T12:00:00.000Z',
    };

    const activeTrial = computeTrialLicenseState(baseOrg, now);
    assert.equal(activeTrial.licenseStatus, 'TESTE_ATIVO');
    assert.equal(activeTrial.isTrialActive, true);
    assert.equal(activeTrial.isBlockedForWrites, false);
    assert.equal(activeTrial.daysRemaining, 10);

    const expiredTrial = computeTrialLicenseState(
      { ...baseOrg, trialEndsAt: '2026-11-26T12:00:00.000Z' },
      now
    );
    assert.equal(expiredTrial.licenseStatus, 'TESTE_EXPIRADO');
    assert.equal(expiredTrial.isTrialExpired, true);
    assert.equal(expiredTrial.isBlockedForWrites, true);
    assert.equal(expiredTrial.daysRemaining, 0);

    const pendingAfterExpiry = computeTrialLicenseState(
      {
        ...baseOrg,
        status: 'overdue',
        licenseStatus: 'PAGAMENTO_PENDENTE',
        trialEndsAt: '2026-11-20T12:00:00.000Z',
        subscriptionRenewsAt: '',
      },
      now
    );
    assert.equal(pendingAfterExpiry.isBlockedForWrites, true);

    assert.equal(
      resolveCanonicalLicenseStatus({
        status: 'suspended',
        trialEndsAt: '',
        subscriptionRenewsAt: '',
      }),
      'SUSPENSA'
    );

    // SQL RLS write guards + SELECT intact + medical_record_addendums INSERT/UPDATE/DELETE
    assert.equal(
      hardeningSql.includes("AND column_name = 'organization_id'"),
      true,
      'Dynamic RLS loop must verify organization_id column existence before applying policy'
    );
    assert.equal(
      hardeningSql.includes('AS RESTRICTIVE FOR INSERT') &&
        hardeningSql.includes('AS RESTRICTIVE FOR UPDATE') &&
        hardeningSql.includes('AS RESTRICTIVE FOR DELETE'),
      true,
      'Operational tables must enforce AS RESTRICTIVE write guards for INSERT/UPDATE/DELETE'
    );
    assert.equal(
      /AS RESTRICTIVE\s+FOR SELECT/i.test(hardeningSql),
      false,
      'Hardening migration must NOT add AS RESTRICTIVE FOR SELECT (read access preserved)'
    );
    assert.equal(
      hardeningSql.includes('CREATE POLICY "License write guard insert" ON public.medical_record_addendums') &&
        hardeningSql.includes('CREATE POLICY "License write guard update" ON public.medical_record_addendums') &&
        hardeningSql.includes('CREATE POLICY "License write guard delete" ON public.medical_record_addendums'),
      true,
      'medical_record_addendums must enforce INSERT, UPDATE and DELETE write guards via medical_records'
    );
    assert.equal(
      hardeningSql.includes('CREATE POLICY "License write guard insert" ON public.prescription_items') &&
        hardeningSql.includes('CREATE POLICY "License write guard insert" ON public.lab_order_items'),
      true,
      'Child clinical tables (prescription_items, lab_order_items) must enforce parent-org write guards'
    );
    assert.equal(
      hardeningSql.includes("IF NOT public.medsync_org_has_active_write_access(p_org_id)"),
      true,
      'medsync_assert_call_panel_actor RPC must enforce active write license'
    );
    assert.equal(
      hardeningSql.includes("IF v_org_id IS NULL OR NOT public.medsync_org_has_active_write_access(v_org_id)"),
      true,
      'medsync_public_book_appointment RPC must enforce active write license'
    );
  }

  // 7. Payment Webhook Security Runtime Tests (fail-closed, no raw secret, HMAC, amount/currency/order_id/idempotency)
  {
    const notConfigured = isPaymentWebhookIntegrationReady({
      webhookSecret: '',
      signatureFormatConfirmed: 'false',
    });
    assert.equal(notConfigured.ready, false);

    const unconfirmedFormat = isPaymentWebhookIntegrationReady({
      webhookSecret: 'super-secret-value',
      signatureFormatConfirmed: 'false',
    });
    assert.equal(unconfirmedFormat.ready, false);

    const readyCheck = isPaymentWebhookIntegrationReady({
      webhookSecret: 'super-secret-value',
      signatureFormatConfirmed: 'true',
    });
    assert.equal(readyCheck.ready, true);

    const sampleSecret = 'whsec_test_audit_999111';
    const sampleBody = JSON.stringify({
      event_id: 'evt_123',
      webhook_event_type: 'order_approved',
      order_id: 'ord_987',
      reference_code: 'MED-ORG12345-1000',
      paid_amount: 589.0,
      currency: 'BRL',
    });

    // Reject raw secret passed directly as signature
    const rawSecretAttempt = await verifyWebhookHmacSignature({
      rawBody: sampleBody,
      providedSignature: sampleSecret,
      secret: sampleSecret,
    });
    assert.equal(rawSecretAttempt.valid, false);

    // Reject forged/random hex signature
    const wrongSigAttempt = await verifyWebhookHmacSignature({
      rawBody: sampleBody,
      providedSignature: 'a'.repeat(64),
      secret: sampleSecret,
    });
    assert.equal(wrongSigAttempt.valid, false);

    // Accept valid HMAC-SHA256 hex signature
    const validHmac = await computeHmacSha256Hex(sampleSecret, sampleBody);
    const validSigResult = await verifyWebhookHmacSignature({
      rawBody: sampleBody,
      providedSignature: validHmac,
      secret: sampleSecret,
    });
    assert.equal(validSigResult.valid, true);

    // Reject tampered body against valid HMAC
    const tamperedSigResult = await verifyWebhookHmacSignature({
      rawBody: sampleBody.replace('589', '1'),
      providedSignature: validHmac,
      secret: sampleSecret,
    });
    assert.equal(tamperedSigResult.valid, false);

    // Reject missing event_id (no Date.now() fallback allowed)
    const missingEventId = extractWebhookEventFields({
      webhook_event_type: 'order_approved',
      order_id: 'ord_1',
      reference_code: 'MED-1',
    });
    assert.equal(missingEventId.valid, false);

    // Reject amount mismatch, currency mismatch, missing order_id, already paid invoice
    const parsedEvent = extractWebhookEventFields(JSON.parse(sampleBody) as Record<string, unknown>);
    assert.equal(parsedEvent.valid, true);
    assert.ok(parsedEvent.event);

    const baseInvoice = {
      id: 'inv-1',
      organization_id: 'org-1',
      plan_id: 'plan-1',
      billing_cycle: 'monthly',
      final_amount: 589.0,
      currency: 'BRL',
      status: 'pending',
    };

    assert.equal(validateInvoiceSettlementCandidate(parsedEvent.event, baseInvoice).valid, true);
    assert.equal(
      validateInvoiceSettlementCandidate({ ...parsedEvent.event, paidAmount: 100.0 }, baseInvoice).code,
      'AMOUNT_MISMATCH'
    );
    assert.equal(
      validateInvoiceSettlementCandidate({ ...parsedEvent.event, currency: 'USD' }, baseInvoice).code,
      'CURRENCY_MISMATCH'
    );
    assert.equal(
      validateInvoiceSettlementCandidate({ ...parsedEvent.event, externalOrderId: '' }, baseInvoice).code,
      'MISSING_ORDER_ID'
    );
    assert.equal(
      validateInvoiceSettlementCandidate(parsedEvent.event, { ...baseInvoice, status: 'paid' }).code,
      'INVOICE_NOT_PAYABLE_STATUS'
    );

    assert.equal(
      webhookEdgeCode.includes("url.searchParams.get('signature')"),
      false,
      'saas-payment-webhook must not accept signature in querystring'
    );
    assert.equal(
      webhookEdgeCode.includes("'medsync_process_payment_webhook_event'"),
      true,
      'saas-payment-webhook must delegate to atomic transactional SQL RPC'
    );
    assert.equal(
      hardeningSql.includes('FOR UPDATE') &&
        hardeningSql.includes('saas_payment_webhook_events') &&
        hardeningSql.includes("pg_advisory_xact_lock(hashtext('webhook_evt:'"),
      true,
      'Webhook SQL RPC must enforce row locks, advisory lock and event idempotency'
    );
  }

  // 8. Trial Anti-Abuse, 10-Day Rule & No Silent Paid-Plan Fallback
  {
    assert.equal(
      hardeningSql.includes("RAISE EXCEPTION 'TRIAL_PLAN_UNAVAILABLE"),
      true,
      'medsync_provision_trial_organization must fail explicitly when trial plan is missing/inactive'
    );
    assert.equal(
      hardeningSql.includes("ORDER BY price_monthly ASC"),
      false,
      'medsync_provision_trial_organization must NOT fallback silently to a paid plan'
    );
    assert.equal(
      hardeningSql.includes("pg_advisory_xact_lock(hashtext('medsync_trial_doc_' || v_doc_digits))"),
      true,
      'medsync_provision_trial_organization must lock document_digits against concurrent signups'
    );
    assert.equal(
      hardeningSql.includes("now() + interval '10 days'"),
      true,
      '10-day calendar trial rule must be computed on PostgreSQL server'
    );
    assert.equal(
      trialSignupEdgeCode.includes("TRIAL_PLAN_UNAVAILABLE") &&
        trialSignupEdgeCode.includes('deleteUser(authUserId)'),
      true,
      'saas-trial-signup must rollback auth user and return HTTP 503 on TRIAL_PLAN_UNAVAILABLE'
    );
  }

  // 9. 7-Step Onboarding Wizard & No Hardcoded Commercial Fallback on UI
  {
    assert.equal(ONBOARDING_STEPS.length, 7);
    const norm = normalizeOnboardingProgress({
      completedSteps: ['clinic', 'branches_rooms'],
      skipped: false,
      currentStep: 3,
    });
    assert.deepEqual(norm.completedSteps, ['clinic', 'branches_rooms']);
    assert.equal(norm.currentStep, 3);

    const landingCode = fs.readFileSync(
      path.join(root, 'src/modules/landing/LandingPage.tsx'),
      'utf8'
    );
    assert.equal(landingCode.includes('INITIAL_PLANS'), false, 'LandingPage must not use INITIAL_PLANS');
    assert.equal(landingCode.includes('medsync_saas_plans'), false, 'LandingPage must not read localStorage plans');
    assert.equal(landingCode.includes('window.alert'), false, 'LandingPage must not call window.alert');
    assert.equal(/\balert\s*\(/.test(landingCode), false, 'LandingPage must not call alert()');

    const checkoutModalCode = fs.readFileSync(
      path.join(root, 'src/components/ClinicSubscriptionModal.tsx'),
      'utf8'
    );
    assert.equal(
      checkoutModalCode.includes('INITIAL_PLANS'),
      false,
      'Checkout modal must not fallback to INITIAL_PLANS'
    );
  }

  // 10. Official 3-Plan Reorganization, Pricing Persistence & Idempotent Delete/Archive Protection
  {
    const plansMigrationPath = path.join(
      root,
      'supabase/migrations/20261127020000_saas_plans_reorg_delete_guard.sql'
    );
    assert.equal(fs.existsSync(plansMigrationPath), true, 'Migration 20261127020000 must exist');
    const plansMigrationSql = fs.readFileSync(plansMigrationPath, 'utf8');

    // Teste 1: Official 3 plans baseline (Grátis, Básico, Avançado)
    assert.deepEqual(
      sortPlansByCommercialOrder(INITIAL_PLANS).map((p) => p.code),
      ['trial', 'basic', 'advanced']
    );

    const trialPlan = INITIAL_PLANS.find((p) => p.code === 'trial')!;
    const basicPlan = INITIAL_PLANS.find((p) => p.code === 'basic')!;
    const advancedPlan = INITIAL_PLANS.find((p) => p.code === 'advanced')!;

    assert.equal(trialPlan.name, 'Grátis');
    assert.equal(trialPlan.priceMonthly, 0);
    assert.equal(trialPlan.trialDays, 10);
    assert.equal(calculatePlanCyclePricing(trialPlan, 'quarterly').isApplicable, false);
    assert.equal(calculatePlanCyclePricing(trialPlan, 'yearly').isApplicable, false);
    assert.equal(deriveQuarterlyDiscount(trialPlan), 0);
    assert.equal(deriveYearlyDiscount(trialPlan), 0);

    assert.equal(basicPlan.name, 'Básico');
    assert.equal(basicPlan.priceMonthly, 399);
    const basicQuarterly = calculatePlanCyclePricing(basicPlan, 'quarterly');
    const basicYearly = calculatePlanCyclePricing(basicPlan, 'yearly');
    assert.equal(basicQuarterly.isApplicable, true);
    assert.equal(basicQuarterly.discountPercent, 10);
    assert.equal(basicQuarterly.finalPeriodAmount, 1077.3);
    assert.equal(basicYearly.isApplicable, true);
    assert.equal(basicYearly.discountPercent, 20);
    assert.equal(basicYearly.finalPeriodAmount, 3830.4);

    assert.equal(advancedPlan.name, 'Avançado');
    assert.equal(advancedPlan.priceMonthly, 799);
    const advQuarterly = calculatePlanCyclePricing(advancedPlan, 'quarterly');
    const advYearly = calculatePlanCyclePricing(advancedPlan, 'yearly');
    assert.equal(advQuarterly.isApplicable, true);
    assert.equal(advQuarterly.discountPercent, 10);
    assert.equal(advQuarterly.finalPeriodAmount, 2157.3);
    assert.equal(advYearly.isApplicable, true);
    assert.equal(advYearly.discountPercent, 20);
    assert.equal(advYearly.finalPeriodAmount, 7670.4);

    assert.equal(
      plansMigrationSql.includes('trg_plans_prevent_referenced_delete') &&
        plansMigrationSql.includes('medsync_prevent_referenced_plan_delete'),
      true,
      'Migration 20261127020000 must enforce SQL delete protection trigger on public.plans'
    );
    assert.equal(
      plansMigrationSql.includes('archived_at') && plansMigrationSql.includes('archived_reason'),
      true,
      'Migration 20261127020000 must support non-destructive plan archiving'
    );

    // Teste 2 & Teste 3: Edge Function + Cloud Service + Admin Modals/Dashboard persistence & delete/archive
    const saasCloudCode = fs.readFileSync(path.join(root, 'src/services/saasCloudService.ts'), 'utf8');
    const saasModalsCode = fs.readFileSync(
      path.join(root, 'src/modules/saas-admin/SaasAdminModals.tsx'),
      'utf8'
    );
    const saasDashboardCode = fs.readFileSync(
      path.join(root, 'src/modules/saas-admin/SaasAdminDashboard.tsx'),
      'utf8'
    );

    assert.equal(
      platformAdminEdgeCode.includes("action === 'upsert_plan'") &&
        platformAdminEdgeCode.includes("action === 'delete_plan'") &&
        platformAdminEdgeCode.includes("action === 'archive_plan'"),
      true,
      'saas-platform-admin must expose upsert_plan, delete_plan, and archive_plan'
    );
    assert.equal(
      platformAdminEdgeCode.includes('blocked_system_plan') &&
        platformAdminEdgeCode.includes('blocked_in_use') &&
        platformAdminEdgeCode.includes("status: 'not_found'"),
      true,
      'delete_plan must handle missing rows idempotently and block system/referenced plans'
    );
    assert.equal(
      saasCloudCode.includes("action: 'delete_plan'") &&
        saasCloudCode.includes("action: 'archive_plan'") &&
        saasCloudCode.includes('id: plan.id ? plan.id : undefined'),
      true,
      'SaasAdminCloudService must pass plan id on upsert and expose deletePlan/archivePlan'
    );
    assert.equal(
      saasModalsCode.includes('PlanDeleteConfirmModal') &&
        saasModalsCode.includes('PlanEditorModal') &&
        saasModalsCode.includes('onRefreshList'),
      true,
      'SaasAdminModals must provide PlanEditorModal with DB refresh and PlanDeleteConfirmModal'
    );
    assert.equal(
      saasDashboardCode.includes('await loadSaasData()') &&
        saasDashboardCode.includes('PlanDeleteConfirmModal'),
      true,
      'SaasAdminDashboard must await Supabase reload before confirming actions and wire PlanDeleteConfirmModal'
    );
  }

  // 11. Teste 4: Institutional Landing Clinic Access Buttons & Domain/Route Navigation Isolation
  {
    assert.equal(isClinicLoginPath('/login'), true);
    assert.equal(isClinicLoginPath('/'), false);

    // Production Landing Root -> SAAS_LANDING
    const prodLanding = resolveTenantFromInputs({
      realHostname: PRODUCTION_DOMAINS.SAAS_LANDING,
      pathname: '/',
      simulationAllowed: false,
      simulatedDomain: null,
    });
    assert.equal(prodLanding.mode, 'SAAS_LANDING');

    // Production Landing /login -> CLINIC_APP (ClinicLoginScreen)
    const prodLogin = resolveTenantFromInputs({
      realHostname: PRODUCTION_DOMAINS.SAAS_LANDING,
      pathname: '/login',
      simulationAllowed: false,
      simulatedDomain: null,
    });
    assert.equal(prodLogin.mode, 'CLINIC_APP');

    // Production SAAS_ADMIN strict isolation even on /login
    const prodAdminLogin = resolveTenantFromInputs({
      realHostname: PRODUCTION_DOMAINS.SAAS_ADMIN,
      pathname: '/login',
      simulationAllowed: false,
      simulatedDomain: null,
    });
    assert.equal(prodAdminLogin.mode, 'SAAS_ADMIN');

    // Preview/Simulation environment: switching from SAAS_LANDING to CLINIC_APP
    const simClinic = resolveTenantFromInputs({
      realHostname: 'preview.vercel.app',
      pathname: '/',
      simulationAllowed: true,
      simulatedDomain: PRODUCTION_DOMAINS.CLINIC_APP,
    });
    assert.equal(simClinic.mode, 'CLINIC_APP');

    const landingCode = fs.readFileSync(
      path.join(root, 'src/modules/landing/LandingPage.tsx'),
      'utf8'
    );
    const accessClinicMatches = landingCode.match(/onAccessClinic/g) || [];
    assert.equal(
      accessClinicMatches.length >= 5,
      true,
      'LandingPage must wire onAccessClinic across desktop header, mobile header, hero CTA, footer, and trial success CTA'
    );
    assert.equal(
      landingCode.includes('onAccessSuperAdmin') &&
        (landingCode.includes('APP_BRAND.adminName') ||
          landingCode.includes('NexClin Administração')),
      true,
      'LandingPage must preserve separate Super Admin entry point'
    );
  }

  // 12. Super Admin Identity Separation & Clinic Preservation (Testes A, B, C, D)
  {
    const separationMigrationPath = path.join(
      root,
      'supabase/migrations/20261128000000_saas_super_admin_identity_separation.sql'
    );
    assert.equal(fs.existsSync(separationMigrationPath), true, 'Migration 20261128000000 must exist');
    const sepSql = fs.readFileSync(separationMigrationPath, 'utf8');

    // Teste A: Separação de SQL / Banco de dados e sem senhas fixas
    assert.equal(
      sepSql.includes('CREATE TABLE IF NOT EXISTS public.saas_platform_admins'),
      true,
      'Migration 20261128000000 must create public.saas_platform_admins'
    );
    assert.equal(
      sepSql.includes('ALTER COLUMN organization_id DROP NOT NULL'),
      true,
      'Platform super_admin must support organization_id IS NULL'
    );
    assert.equal(
      sepSql.includes('chk_user_profiles_org_required_for_clinic_roles'),
      true,
      'Clinic roles must still require non-null organization_id via CHECK constraint'
    );
    assert.equal(
      sepSql.includes('medsync_is_saas_platform_admin()') &&
        sepSql.includes('FROM public.saas_platform_admins spa') &&
        sepSql.includes("up.role_code = 'super_admin'"),
      true,
      'medsync_is_saas_platform_admin must require active user_profiles super_admin AND saas_platform_admins'
    );
    assert.equal(
      sepSql.includes('medsync_finalize_platform_super_admin_transfer') &&
        sepSql.includes('REVOKE ALL ON FUNCTION public.medsync_finalize_platform_super_admin_transfer(UUID, TEXT, TEXT, TIMESTAMPTZ, UUID) FROM PUBLIC, anon, authenticated;'),
      true,
      'medsync_finalize_platform_super_admin_transfer must be locked exclusively to service_role'
    );
    assert.equal(
      sepSql.includes('UPDATE public.user_profiles') &&
        sepSql.includes("role_code = 'clinic_admin'") &&
        sepSql.includes("v_legacy_email CONSTANT TEXT := 'admin@drnewtonmureb.com.br'") &&
        sepSql.includes("INSERT INTO public.user_profiles"),
      true,
      'Migration must ensure admin@drnewtonmureb.com.br becomes clinic_admin while preserving clinic organization_id'
    );
    assert.equal(
      /password\s*[:=]\s*['"][^'"]+['"]/i.test(sepSql),
      false,
      'Migration SQL must never contain hardcoded passwords'
    );

    // Teste B: Edge Functions isolation & zero overwrite
    const adminTeamEdgeCode = fs.readFileSync(
      path.join(root, 'supabase/functions/admin-team-management/index.ts'),
      'utf8'
    );
    assert.equal(
      platformAdminEdgeCode.includes("PLATFORM_SUPER_ADMIN_EMAIL = 'beaverstraining@gmail.com'") &&
        platformAdminEdgeCode.includes("from('saas_platform_admins')") &&
        platformAdminEdgeCode.includes("action === 'claim_verified_platform_super_admin'") &&
        platformAdminEdgeCode.includes("action === 'invite_new_super_admin'") &&
        platformAdminEdgeCode.includes("action === 'finalize_super_admin_transfer'"),
      true,
      'saas-platform-admin must enforce saas_platform_admins gate and expose safe transfer/claim actions'
    );
    assert.equal(
      platformAdminEdgeCode.includes('inviteUserByEmail') &&
        platformAdminEdgeCode.includes('email_confirmed_at'),
      true,
      'saas-platform-admin must activate new Super Admin via verified Supabase Auth invite + email confirmation'
    );
    assert.equal(
      adminTeamEdgeCode.includes("action === 'update_super_admin_email'") &&
        adminTeamEdgeCode.includes('Operação desativada por segurança') &&
        adminTeamEdgeCode.includes("roleCode === 'super_admin'"),
      true,
      'admin-team-management must permanently block update_super_admin_email and block clinic creation of super_admin'
    );

    // Teste C & Teste D: Frontend access boundaries & Clínica Dr. Newton Mureb preservation
    const authContextCode = fs.readFileSync(path.join(root, 'src/contexts/AuthContext.tsx'), 'utf8');
    const appCode = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
    const saasLoginCode = fs.readFileSync(
      path.join(root, 'src/modules/saas-admin/SaasAdminLoginScreen.tsx'),
      'utf8'
    );
    const saasDashboardCode = fs.readFileSync(
      path.join(root, 'src/modules/saas-admin/SaasAdminDashboard.tsx'),
      'utf8'
    );
    const mockDataCode = fs.readFileSync(path.join(root, 'src/services/mockData.ts'), 'utf8');
    const saasCloudCode = fs.readFileSync(path.join(root, 'src/services/saasCloudService.ts'), 'utf8');

    assert.equal(
      authContextCode.includes("AUTHORIZED_PLATFORM_SUPER_ADMIN_EMAIL = 'beaverstraining@gmail.com'") &&
        authContextCode.includes('isPlatformSuperAdmin') &&
        authContextCode.includes('attemptPlatformSuperAdminClaim'),
      true,
      'AuthContext must strictly validate isPlatformSuperAdmin separately from clinic roles'
    );
    assert.equal(
      appCode.includes('!isPlatformSuperAdmin') &&
        appCode.includes("currentRole === 'super_admin' && !currentUser.organizationId"),
      true,
      'App.tsx must isolate SAAS_ADMIN and CLINIC_APP session gates'
    );
    assert.equal(
      saasLoginCode.includes('FirstAccessBootstrapPanel'),
      false,
      'SaasAdminLoginScreen must not mount clinic FirstAccessBootstrapPanel'
    );
    assert.equal(
      saasLoginCode.includes('AUTHORIZED_PLATFORM_SUPER_ADMIN_EMAIL') &&
        saasLoginCode.includes('saasAdminRedirectTo'),
      true,
      'SaasAdminLoginScreen must use beaverstraining@gmail.com and configure SaaS Admin reset redirect'
    );
    assert.equal(
      saasDashboardCode.includes('updateSuperAdminEmailInCloud') ||
        saasDashboardCode.includes('<TeamManagement'),
      false,
      'SaasAdminDashboard must not expose clinic TeamManagement or email-overwrite flow'
    );
    assert.equal(
      saasDashboardCode.includes('getSuperAdminTransferStatus') &&
        saasDashboardCode.includes('inviteNewSuperAdmin'),
      true,
      'SaasAdminDashboard must manage identity separation via transfer status and official invite'
    );
    assert.equal(
      mockDataCode.includes("email: 'beaverstraining@gmail.com'") &&
        mockDataCode.includes("email: 'admin@drnewtonmureb.com.br'"),
      true,
      'INITIAL_USERS must separate beaverstraining@gmail.com (super_admin) from admin@drnewtonmureb.com.br (clinic_admin)'
    );

    // 13. Super Admin Email Correction Verification (Testes A, B, C, D)
    const emailFixMigrationPath = path.join(
      root,
      'supabase/migrations/20261128010000_fix_super_admin_email_beaverstraining.sql'
    );
    assert.equal(
      fs.existsSync(emailFixMigrationPath),
      true,
      'Corrective migration 20261128010000 must exist without modifying historical migrations'
    );
    const emailFixSql = fs.readFileSync(emailFixMigrationPath, 'utf8');

    assert.equal(
      emailFixSql.includes("v_correct_email CONSTANT TEXT := 'beaverstraining@gmail.com'") &&
        emailFixSql.includes("v_target_email CONSTANT TEXT := 'beaverstraining@gmail.com'") &&
        emailFixSql.includes('medsync_is_saas_platform_admin()') &&
        emailFixSql.includes('medsync_finalize_platform_super_admin_transfer'),
      true,
      'Corrective migration must update bootstrap/transfer functions to beaverstraining@gmail.com and enforce strict DB auth checks'
    );
    assert.equal(
      /UPDATE\s+auth\.users|DELETE\s+FROM\s+auth\.users/i.test(emailFixSql),
      false,
      'Corrective migration must NEVER update or delete auth.users directly via SQL'
    );
    assert.equal(
      /password\s*[:=]\s*['"][^'"]+['"]/i.test(emailFixSql),
      false,
      'Corrective migration SQL must never contain hardcoded passwords'
    );

    const activeTypoTargets = [
      { name: 'AuthContext.tsx', content: authContextCode },
      { name: 'SaasAdminLoginScreen.tsx', content: saasLoginCode },
      { name: 'SaasAdminDashboard.tsx', content: saasDashboardCode },
      { name: 'saasCloudService.ts', content: saasCloudCode },
      { name: 'mockData.ts', content: mockDataCode },
      { name: 'saas-platform-admin/index.ts', content: platformAdminEdgeCode },
    ];
    for (const target of activeTypoTargets) {
      assert.equal(
        target.content.includes('beaverstraining@gmail.com.br'),
        false,
        `${target.name} must not reference the incorrect email beaverstraining@gmail.com.br`
      );
    }
  }

  // 14. Trial Digest Fix Verification
  {
    const digestFixMigrationPath = path.join(
      root,
      'supabase/migrations/20261128020000_fix_trial_digest_function.sql'
    );
    assert.equal(
      fs.existsSync(digestFixMigrationPath),
      true,
      'Corrective migration 20261128020000 for digest must exist'
    );
    const digestSql = fs.readFileSync(digestFixMigrationPath, 'utf8');

    assert.equal(
      digestSql.includes('digest(convert_to(v_clean_email, \'UTF8\'), \'sha256\')') &&
        digestSql.includes('SET search_path = public, extensions') &&
        digestSql.includes('CREATE EXTENSION IF NOT EXISTS pgcrypto'),
      true,
      'Corrective migration 20261128020000 must use convert_to with UTF8 for digest and include extensions schema in search_path'
    );
  }

  // 15. Multi-Tenant Central Login, Clinic Selection & Visual Identity Isolation (Scenarios A-H)
  {
    const multiTenantMigrationPath = path.join(
      root,
      'supabase/migrations/20261130000000_multi_tenant_central_login_and_identity_isolation.sql'
    );
    assert.equal(
      fs.existsSync(multiTenantMigrationPath),
      true,
      'Migration 20261130000000_multi_tenant_central_login_and_identity_isolation.sql must exist'
    );
    const mtSql = fs.readFileSync(multiTenantMigrationPath, 'utf8');

    const landingCode = fs.readFileSync(path.join(root, 'src/modules/landing/LandingPage.tsx'), 'utf8');
    const clinicLoginCode = fs.readFileSync(path.join(root, 'src/modules/clinic/ClinicLoginScreen.tsx'), 'utf8');
    const authContextCode = fs.readFileSync(path.join(root, 'src/contexts/AuthContext.tsx'), 'utf8');
    const teamCloudCode = fs.readFileSync(path.join(root, 'src/services/teamCloudService.ts'), 'utf8');
    const storageCode = fs.readFileSync(path.join(root, 'src/services/storage.ts'), 'utf8');
    const domainResolverCode = fs.readFileSync(path.join(root, 'src/services/domainResolver.ts'), 'utf8');
    const sidebarCode = fs.readFileSync(path.join(root, 'src/components/Sidebar.tsx'), 'utf8');
    const navbarCode = fs.readFileSync(path.join(root, 'src/components/Navbar.tsx'), 'utf8');
    const docPrintCode = fs.readFileSync(
      path.join(root, 'src/components/medical-documents/DocumentPrintModal.tsx'),
      'utf8'
    );
    const websitePreviewCode = fs.readFileSync(
      path.join(root, 'src/modules/website-builder/ClinicWebsitePreview.tsx'),
      'utf8'
    );
    const websiteEditorCode = fs.readFileSync(
      path.join(root, 'src/modules/website-builder/WebsiteEditor.tsx'),
      'utf8'
    );
    const patientPortalCode = fs.readFileSync(
      path.join(root, 'src/modules/patient-portal/PatientPortal.tsx'),
      'utf8'
    );
    const clinicSettingsCode = fs.readFileSync(
      path.join(root, 'src/modules/clinic/ClinicSettings.tsx'),
      'utf8'
    );
    const adminTeamEdgeCode = fs.readFileSync(
      path.join(root, 'supabase/functions/admin-team-management/index.ts'),
      'utf8'
    );
    const nexClinLogoPath = path.join(root, 'src/components/NexClinBrandLogo.tsx');
    const legacyMedSyncLogoPath = path.join(root, 'src/components/MedSyncBrandLogo.tsx');
    assert.equal(fs.existsSync(nexClinLogoPath), true, 'NexClinBrandLogo.tsx must exist');
    assert.equal(fs.existsSync(legacyMedSyncLogoPath), false, 'Obsolete MedSyncBrandLogo.tsx must be removed');

    // Cenário A: Página institucional NexClin 100% neutra
    assert.equal(
      landingCode.includes('NexClinBrandLogo') &&
        !landingCode.includes('ClinicBrandLogo') &&
        !landingCode.includes('CLINIC_OFFICIAL_DATA') &&
        !/Newton Mureb|Cabo Frio|55\.937\.470|444985|roseneco1@gmail\.com/i.test(landingCode),
      true,
      'Cenário A: LandingPage deve exibir exclusivamente identidade NexClin sem dados da Clínica Dr. Newton Mureb'
    );

    // Cenário B: Login central (/login) 100% NexClin
    assert.equal(
      clinicLoginCode.includes('NexClinBrandLogo') &&
        !clinicLoginCode.includes('ClinicBrandLogo') &&
        !clinicLoginCode.includes('CLINIC_OFFICIAL_DATA') &&
        !clinicLoginCode.includes('#D4AF37') &&
        !/Newton Mureb|Cabo Frio|55\.937\.470|444985|roseneco1@gmail\.com|org_mureb_01/i.test(clinicLoginCode),
      true,
      'Cenário B: ClinicLoginScreen (/login) deve ser 100% NexClin neutro e sem tema dourado/marmorizado ou dados Mureb'
    );

    // Cenário C: Preservação integral da Clínica Dr. Newton Mureb e helper isNewtonMurebTenant
    assert.equal(isNewtonMurebTenant(null, null), false, 'Null tenant must NOT resolve as Newton Mureb');
    assert.equal(
      isNewtonMurebTenant(
        { id: NEWTON_MUREB_ORG_UUID, slug: 'dr-newton-mureb', name: 'Clínica Dr. Newton Mureb' },
        null
      ),
      true,
      'Newton Mureb org UUID/slug must resolve as isNewtonMurebTenant = true'
    );
    assert.equal(
      isNewtonMurebTenant(
        { id: '22222222-2222-2222-2222-222222222222', slug: 'clinica-alfa', name: 'Clínica Alfa' },
        { organizationId: '22222222-2222-2222-2222-222222222222', tradeName: 'Clínica Alfa', legalName: 'Clínica Alfa Ltda' }
      ),
      false,
      'Other clinics must resolve as isNewtonMurebTenant = false'
    );
    assert.equal(
      fs.existsSync(path.join(root, 'supabase/migrations/20261124000000_rbac_teams_auth_permissions.sql')) &&
        fs.existsSync(
          path.join(root, 'supabase/migrations/20261124010000_first_access_bootstrap_and_rls_refinements.sql')
        ),
      true,
      'Cenário C: Historical Newton Mureb migrations 20261124000000 and 20261124010000 must be preserved'
    );

    // Cenário D: Nova clínica em Trial nasce limpa e isolada
    assert.equal(
      NEUTRAL_ORGANIZATION.id === '' &&
        !NEUTRAL_CLINIC.logoUrl &&
        NEUTRAL_CLINIC.tradeName === '' &&
        NEUTRAL_CLINIC.documentNumber === '',
      true,
      'Cenário D: NEUTRAL_ORGANIZATION e NEUTRAL_CLINIC devem nascer sem logotipo, CNPJ ou nome de outra clínica'
    );
    assert.equal(
      storageCode.includes('clearAllTenantCaches') &&
        !storageCode.includes('slug.eq.dr-newton-mureb') &&
        storageCode.includes('NEUTRAL_CLINIC'),
      true,
      'Cenário D: storage.ts deve expor clearAllTenantCaches e NEUTRAL_CLINIC sem recorrer ao fallback dr-newton-mureb'
    );
    assert.equal(
      hardeningSql.includes('INSERT INTO public.clinics') &&
        !/Dr\.\s*Newton\s*Mureb/i.test(trialSignupEdgeCode),
      true,
      'Cenário D: Trial signup e provisionamento não devem injetar dados ou branding da Clínica Dr. Newton Mureb'
    );

    // Cenário E: Usuário vinculado a 2 ou mais clínicas + troca de clínica
    assert.equal(
      mtSql.includes('CREATE TABLE IF NOT EXISTS public.user_active_organizations') &&
        mtSql.includes('uq_user_profiles_user_org') &&
        mtSql.includes('medsync_list_my_organizations()') &&
        mtSql.includes('medsync_set_active_organization(p_organization_id UUID)') &&
        /medsync_get_my_session_context\(\s*p_organization_id\s+UUID\s+DEFAULT\s+NULL\s*\)/.test(mtSql),
      true,
      'Cenário E: SQL 20261130000000 deve suportar múltiplos vínculos por usuário e seleção/troca de clínica ativa'
    );
    assert.equal(
      clinicLoginCode.includes('Selecione a clínica que deseja acessar') &&
        navbarCode.includes('authorizedOrganizations.length > 1') &&
        authContextCode.includes('selectOrganization') &&
        authContextCode.includes('clearAllTenantCaches()'),
      true,
      'Cenário E: Login e Navbar devem exibir seletor de clínica autorizada e limpar caches ao trocar'
    );

    // Cenário F: Usuário autenticado com 0 vínculos
    assert.equal(
      authContextCode.includes('NO_CLINIC_LINKED_MESSAGE') &&
        authContextCode.includes(
          'Seu usuário ainda não está vinculado a uma clínica. Entre em contato com o administrador da sua organização.'
        ) &&
        authContextCode.includes('noClinicLinked'),
      true,
      'Cenário F: Usuário sem vínculo deve ser bloqueado com a mensagem PT-BR oficial e sem fallback'
    );
    assert.equal(
      teamCloudCode.includes('noClinicLinked') &&
        !teamCloudCode.includes("eq('slug', 'dr-newton-mureb')") &&
        !domainResolverCode.includes("org_mureb_01"),
      true,
      'Cenário F: teamCloudService e domainResolver não devem nunca recorrer a org_mureb_01 ou primeira clínica aleatória'
    );

    // Cenário G: Proteção anti-spoofing, schema RBAC real e isolamento Super Admin
    assert.equal(
      mtSql.includes('ORG_ACCESS_DENIED') &&
        mtSql.includes('medsync_can_access_org(target_org_id UUID)') &&
        mtSql.includes('can_view') &&
        mtSql.includes('can_create') &&
        mtSql.includes('can_edit') &&
        mtSql.includes('can_admin') &&
        !mtSql.includes('access_level') &&
        !mtSql.includes('all_branches_access'),
      true,
      'Cenário G: Migration 20261130000000 deve alinhar colunas booleanas reais do RBAC e validar medsync_can_access_org'
    );
    assert.equal(
      adminTeamEdgeCode.includes('can_admin') &&
        !adminTeamEdgeCode.includes('access_level') &&
        billingEdgeCode.includes('user_active_organizations'),
      true,
      'Cenário G: Edge Functions admin-team-management e saas-billing devem validar permissões reais e vínculo multi-org'
    );
    assert.equal(
      teamCloudCode.includes('ORG_ACCESS_DENIED') &&
        authContextCode.includes('organizationAccessDenied') &&
        authContextCode.includes('clearAllTenantCaches()'),
      true,
      'Cenário G: teamCloudService e AuthContext devem rejeitar organizationId adulterado e limpar caches locais'
    );

    // Cenário H: Regressão dos módulos internos e documentos sem vazamento Mureb
    assert.equal(
      sidebarCode.includes('isNewtonMurebTenant(organization, clinic)') &&
        docPrintCode.includes('isNewtonMurebTenant(organization, clinic)') &&
        websitePreviewCode.includes('isNewtonMurebTenant('),
      true,
      'Cenário H: Sidebar, DocumentPrintModal e ClinicWebsitePreview devem isolar branding Newton Mureb estritamente atrás de isNewtonMurebTenant'
    );
    assert.equal(
      !websiteEditorCode.includes("'dr-newton-mureb'") &&
        !patientPortalCode.includes("'org_mureb_01'") &&
        !patientPortalCode.includes('CLINIC_OFFICIAL_DATA') &&
        !clinicSettingsCode.includes("'org_mureb_01'") &&
        !clinicSettingsCode.includes('55.937.470/0001-78'),
      true,
      'Cenário H: WebsiteEditor, PatientPortal e ClinicSettings não podem conter fallbacks fixos da Clínica Dr. Newton Mureb'
    );
  }

  // 16. Projeto NexClin — Rebranding Completo, Domínios Oficiais & Auth Recovery
  {
    const appConfigCode = fs.readFileSync(path.join(root, 'src/config/appConfig.ts'), 'utf8');
    const resetScreenCode = fs.readFileSync(
      path.join(root, 'src/components/ResetPasswordScreen.tsx'),
      'utf8'
    );
    const indexHtmlCode = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const metadataCode = fs.readFileSync(path.join(root, 'metadata.json'), 'utf8');
    const authContextCode = fs.readFileSync(path.join(root, 'src/contexts/AuthContext.tsx'), 'utf8');
    const appCode = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
    const landingCode = fs.readFileSync(path.join(root, 'src/modules/landing/LandingPage.tsx'), 'utf8');
    const domainResolverCode = fs.readFileSync(path.join(root, 'src/services/domainResolver.ts'), 'utf8');
    const saasLoginCode = fs.readFileSync(
      path.join(root, 'src/modules/saas-admin/SaasAdminLoginScreen.tsx'),
      'utf8'
    );
    const saasDashboardCode = fs.readFileSync(
      path.join(root, 'src/modules/saas-admin/SaasAdminDashboard.tsx'),
      'utf8'
    );
    const adminTeamEdgeCode = fs.readFileSync(
      path.join(root, 'supabase/functions/admin-team-management/index.ts'),
      'utf8'
    );
    const platformAdminEdgeCode = fs.readFileSync(
      path.join(root, 'supabase/functions/saas-platform-admin/index.ts'),
      'utf8'
    );
    const cssCode = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');

    // Identidade oficial NexClin e Slogan
    assert.equal(
      appConfigCode.includes("name: (metaEnv?.VITE_APP_NAME || '').trim() || 'NexClin'") &&
        appConfigCode.includes("adminName: 'NexClin Administração'") &&
        appConfigCode.includes('A nova maneira de fazer gestão de Clínicas Médicas.') &&
        appConfigCode.includes('https://nexclin.com.br') &&
        appConfigCode.includes('https://app.nexclin.com.br') &&
        appConfigCode.includes('admin.nexclin.com.br'),
      true,
      'appConfig.ts deve definir marca NexClin, slogan oficial e domínios nexclin.com.br / app.nexclin.com.br / admin.nexclin.com.br'
    );

    const viteConfigCode = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
    assert.equal(
      indexHtmlCode.includes('<title>NexClin — A nova maneira de fazer gestão de Clínicas Médicas</title>') &&
        indexHtmlCode.includes('NEXCLIN_SEO_SLOT') &&
        viteConfigCode.includes('https://www.nexclin.com.br/') &&
        metadataCode.includes('NexClin') &&
        metadataCode.includes('A nova maneira de fazer gestão de Clínicas Médicas.'),
      true,
      'index.html, vite.config.ts e metadata.json devem conter título, slogan e canonical oficial https://www.nexclin.com.br/ isolado para o site institucional'
    );

    // Roteamento multi-tenant para domínios NexClin + preservação Newton Mureb
    const nexClinLanding = resolveTenantFromInputs({
      realHostname: 'nexclin.com.br',
      pathname: '/',
      simulationAllowed: false,
      simulatedDomain: null,
    });
    assert.equal(nexClinLanding.mode, 'SAAS_LANDING', 'nexclin.com.br / deve abrir Landing NexClin');

    const nexClinAppLogin = resolveTenantFromInputs({
      realHostname: 'app.nexclin.com.br',
      pathname: '/login',
      simulationAllowed: false,
      simulatedDomain: null,
    });
    assert.equal(nexClinAppLogin.mode, 'CLINIC_APP', 'app.nexclin.com.br/login deve abrir login neutro NexClin');

    const nexClinAdmin = resolveTenantFromInputs({
      realHostname: 'admin.nexclin.com.br',
      pathname: '/',
      simulationAllowed: false,
      simulatedDomain: null,
    });
    assert.equal(nexClinAdmin.mode, 'SAAS_ADMIN', 'admin.nexclin.com.br deve isolar NexClin Administração');

    assert.equal(
      isResetPasswordPath('/reset-password') && isResetPasswordPath('/redefinir-senha'),
      true,
      'isResetPasswordPath deve reconhecer /reset-password e /redefinir-senha'
    );

    // Fluxo de recuperação de senha + redirects seguros
    assert.equal(
      authContextCode.includes('PASSWORD_RECOVERY') &&
        authContextCode.includes('updatePassword') &&
        authContextCode.includes('supabase.auth.getSession()') &&
        authContextCode.includes('getEmailConfirmRedirectUrl') &&
        authContextCode.includes('getPasswordResetRedirectUrl') &&
        appCode.includes('<ResetPasswordScreen') &&
        resetScreenCode.includes('verifyRecoverySession'),
      true,
      'Fluxo completo de PASSWORD_RECOVERY, /reset-password e updatePassword deve estar integrado'
    );

    // Edge Functions com redirectTo seguro e allowlist de domínios NexClin
    assert.equal(
      adminTeamEdgeCode.includes('resolveSafeAuthRedirectUrl') &&
        adminTeamEdgeCode.includes('https://app.nexclin.com.br') &&
        platformAdminEdgeCode.includes('resolveSafeRedirectUrl') &&
        platformAdminEdgeCode.includes('https://admin.nexclin.com.br'),
      true,
      'Edge Functions devem validar redirectTo com allowlist oficial NexClin'
    );

    // Remoção de domínios legados e brand MedSync comercial na UI
    const rebrandCleanFiles = [
      { name: 'App.tsx', code: appCode },
      { name: 'LandingPage.tsx', code: landingCode },
      { name: 'SaasAdminLoginScreen.tsx', code: saasLoginCode },
      { name: 'SaasAdminDashboard.tsx', code: saasDashboardCode },
      { name: 'AuthContext.tsx', code: authContextCode },
      { name: 'domainResolver.ts', code: domainResolverCode },
    ];
    for (const item of rebrandCleanFiles) {
      assert.equal(
        /medsync\.beaverstraining\.com\.br|painelclinica\.beaverstraining\.com\.br|cname\.medsync\.io/i.test(
          item.code
        ),
        false,
        `${item.name} não pode conter domínios antigos da plataforma`
      );
    }

    // Preservação estrita dos identificadores técnicos internos (CSS impressão, RPCs SQL, localStorage)
    assert.equal(
      cssCode.includes('.medsync-break-avoid') &&
        cssCode.includes('#medsync-print-portal') &&
        domainResolverCode.includes('medsync_domain_simulation_changed'),
      true,
      'Identificadores técnicos internos de impressão e eventos devem permanecer intactos'
    );
  }

  // 17. NexClin — Página Dedicada de Redefinição de Senha (/reset-password)
  {
    const resetScreenCode = fs.readFileSync(
      path.join(root, 'src/components/ResetPasswordScreen.tsx'),
      'utf8'
    );
    const authContextCode = fs.readFileSync(path.join(root, 'src/contexts/AuthContext.tsx'), 'utf8');
    const clinicLoginCode = fs.readFileSync(
      path.join(root, 'src/modules/clinic/ClinicLoginScreen.tsx'),
      'utf8'
    );
    const supabaseClientCode = fs.readFileSync(
      path.join(root, 'src/services/supabaseClient.ts'),
      'utf8'
    );

    // 17.1 Redirect oficial de produção para /reset-password
    assert.equal(
      getPasswordResetRedirectUrl(),
      'https://app.nexclin.com.br/reset-password',
      'Redirect oficial de redefinição de senha deve ser https://app.nexclin.com.br/reset-password'
    );

    const resetRouteContext = resolveTenantFromInputs({
      realHostname: 'app.nexclin.com.br',
      pathname: '/reset-password',
      simulationAllowed: false,
      simulatedDomain: null,
    });
    assert.equal(
      resetRouteContext.mode,
      'CLINIC_APP',
      'app.nexclin.com.br/reset-password deve resolver para CLINIC_APP sem cair na landing'
    );

    // 17.2 Política de senha forte
    assert.equal(validatePasswordPolicy('Ab1', 'Ab1').isValid, false, 'Senha < 8 deve falhar');
    assert.equal(validatePasswordPolicy('12345678', '12345678').isValid, false, 'Senha sem letra deve falhar');
    assert.equal(validatePasswordPolicy('abcdefgh', 'abcdefgh').isValid, false, 'Senha sem número deve falhar');
    const mismatchRes = validatePasswordPolicy('NexClin2026', 'OutraSenha1');
    assert.equal(mismatchRes.isValid, false);
    assert.equal(mismatchRes.errorMessage, PASSWORD_MISMATCH_MESSAGE);
    assert.equal(validatePasswordPolicy('NexClin2026', 'NexClin2026').isValid, true);

    // 17.3 Sinais de URL e autorização estrita da sessão de recuperação
    const expiredSignals = extractRecoveryUrlSignals({
      hash: '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
    });
    assert.equal(expiredSignals.hasError, true);
    assert.equal(expiredSignals.errorCode, 'otp_expired');

    const validRecoveryUrlSignals = extractRecoveryUrlSignals({
      hash: '#access_token=abc.def.ghi&refresh_token=xyz&type=recovery',
    });
    assert.equal(validRecoveryUrlSignals.hasError, false);
    assert.equal(validRecoveryUrlSignals.isRecoveryTypeHint, true);
    assert.equal(validRecoveryUrlSignals.hasAccessTokenHint, true);

    const directSignals = extractRecoveryUrlSignals({ search: '', hash: '' });
    assert.equal(
      isSessionAuthorizedForRecovery({
        sessionAccessToken: null,
        hasRecoveryEvent: false,
        urlSignals: directSignals,
      }).valid,
      false,
      'Acesso direto a /reset-password sem sessão deve ser bloqueado'
    );

    const normalPasswordJwt = makeJwt({
      sub: 'user-1',
      amr: [{ method: 'password', timestamp: 1730000000 }],
    });
    assert.equal(
      isSessionAuthorizedForRecovery({
        sessionAccessToken: normalPasswordJwt,
        hasRecoveryEvent: false,
        urlSignals: directSignals,
      }).valid,
      false,
      'Sessão comum de login sem evento/AMR de recovery não deve liberar /reset-password'
    );

    const recoveryJwt = makeJwt({
      sub: 'user-1',
      amr: [{ method: 'recovery', timestamp: 1730000000 }],
    });
    assert.equal(
      isSessionAuthorizedForRecovery({
        sessionAccessToken: recoveryJwt,
        hasRecoveryEvent: false,
        urlSignals: directSignals,
      }).valid,
      true,
      'Sessão com AMR recovery deve permanecer válida após reload da página'
    );

    assert.equal(
      isSessionAuthorizedForRecovery({
        sessionAccessToken: recoveryJwt,
        hasRecoveryEvent: true,
        urlSignals: expiredSignals,
      }).valid,
      false,
      'Erro de link expirado na URL deve rejeitar mesmo se houver estado anterior'
    );

    // 17.4 Tradução amigável de erros sem expor detalhes técnicos
    assert.equal(
      translatePasswordResetError('New password should be different from the old password.'),
      'A nova senha deve ser diferente da senha anterior.'
    );
    assert.equal(
      translatePasswordResetError('Auth session missing!'),
      EXPIRED_RECOVERY_LINK_MESSAGE
    );

    // 17.5 UI obrigatória, neutralidade NexClin e segurança de fluxo
    assert.equal(
      EXPIRED_RECOVERY_LINK_MESSAGE,
      'Este link de recuperação de senha expirou ou não é mais válido. Solicite um novo link para continuar.'
    );
    assert.equal(
      resetScreenCode.includes('Redefinir sua senha') &&
        resetScreenCode.includes('Informe sua nova senha para recuperar o acesso à sua conta.') &&
        resetScreenCode.includes('EXPIRED_RECOVERY_LINK_MESSAGE') &&
        resetScreenCode.includes('Solicitar novo link') &&
        resetScreenCode.includes('PASSWORD_UPDATE_SUCCESS_MESSAGE') &&
        resetScreenCode.includes('Salvar nova senha') &&
        resetScreenCode.includes('Voltar ao login') &&
        resetScreenCode.includes('EyeOff') &&
        resetScreenCode.includes('NexClinBrandLogo'),
      true,
      'ResetPasswordScreen deve conter todos os textos, botões, checklist e toggle de visualização exigidos'
    );
    assert.equal(
      /Newton Mureb|ClinicBrandLogo|CLINIC_OFFICIAL_DATA|localStorage|sessionStorage/i.test(
        resetScreenCode
      ),
      false,
      'ResetPasswordScreen não pode conter branding Mureb nem gravar dados em localStorage/sessionStorage'
    );
    assert.equal(
      authContextCode.includes('isRecoveryFlowActive()') &&
        authContextCode.includes('supabase.auth.signOut') &&
        !authContextCode.includes('exchangeCodeForSession') &&
        supabaseClientCode.includes('detectSessionInUrl: true') &&
        !supabaseClientCode.includes("flowType: 'pkce'"),
      true,
      'Fluxo de recuperação deve manter implícito coerente (detectSessionInUrl: true) sem misturar PKCE e encerrar sessão após update'
    );
    assert.equal(
      clinicLoginCode.includes("get('reset') === '1'") &&
        clinicLoginCode.includes('clearResetQueryParam'),
      true,
      'ClinicLoginScreen deve abrir modo de recuperação quando acionado via /login?reset=1'
    );
  }

  // 18. Persistência e Sincronização Global da Identidade Visual, Logotipo, Storage & Filiais
  {
    const brandingMigrationPath = path.join(
      root,
      'supabase/migrations/20261201000000_clinic_branding_storage_and_identity_sync.sql'
    );
    assert.equal(
      fs.existsSync(brandingMigrationPath),
      true,
      'Migration 20261201000000_clinic_branding_storage_and_identity_sync.sql must exist'
    );
    const brandingSql = fs.readFileSync(brandingMigrationPath, 'utf8');

    // 18.1 Bucket & RLS + RPC pública segura
    assert.equal(
      brandingSql.includes(`'${CLINIC_BRANDING_BUCKET}'`) &&
        brandingSql.includes('5242880') &&
        brandingSql.includes("'image/png', 'image/jpeg', 'image/webp'") &&
        brandingSql.includes('NexClin public clinic-branding select') &&
        brandingSql.includes('NexClin tenant clinic-branding insert') &&
        brandingSql.includes('NexClin tenant clinic-branding update') &&
        brandingSql.includes('NexClin tenant clinic-branding delete') &&
        brandingSql.includes('medsync_get_public_clinic_identity'),
      true,
      'Migration 20261201000000 deve provisionar bucket clinic-branding, políticas Storage isoladas por organização e RPC pública sem segredos'
    );
    assert.equal(
      brandingSql.includes('Websites tenant or published read') &&
        brandingSql.includes('Websites tenant write access') &&
        brandingSql.includes('"Branches write access"') &&
        brandingSql.includes('Clinics tenant read') &&
        brandingSql.includes('Clinics tenant write'),
      true,
      'Migration 20261201000000 deve garantir RLS de websites, branches e clinics para o tenant autenticado'
    );
    assert.equal(
      /megaapi_token|megaapi_instance_key|megaapi_instance_url/i.test(
        brandingSql.slice(brandingSql.indexOf('medsync_get_public_clinic_identity'))
      ),
      false,
      'RPC pública medsync_get_public_clinic_identity não pode retornar credenciais megaapi'
    );

    // 18.2 Validação unitária do serviço clinicBrandingService
    assert.equal(
      validateClinicLogoFile({ name: 'logo.png', type: 'image/png', size: 120_000 }).valid,
      true
    );
    assert.equal(
      validateClinicLogoFile({ name: 'logo.jpg', type: 'image/jpeg', size: 250_000 }).valid,
      true
    );
    assert.equal(
      validateClinicLogoFile({ name: 'logo.webp', type: 'image/webp', size: 300_000 }).valid,
      true
    );
    assert.equal(
      validateClinicLogoFile({ name: 'malicious.svg', type: 'image/svg+xml', size: 1024 }).valid,
      false,
      'SVG/script não deve ser permitido no upload de logotipo'
    );
    assert.equal(
      validateClinicLogoFile({ name: 'huge.png', type: 'image/png', size: MAX_CLINIC_LOGO_BYTES + 1 }).valid,
      false,
      'Logotipo acima de 5 MB deve ser bloqueado'
    );
    assert.equal(isValidExternalLogoUrl('data:image/png;base64,AAAA'), false);
    assert.equal(isValidExternalLogoUrl('https://cdn.example.com/logo.png'), true);

    const busted = appendCacheBuster('https://xyz.supabase.co/storage/v1/object/public/clinic-branding/org/logo.png', 1733000000);
    assert.equal(busted.includes('v=1733000000'), true, 'appendCacheBuster deve anexar ?v= para invalidar cache');

    const extractedPath = extractClinicBrandingStoragePath(
      'https://xyz.supabase.co/storage/v1/object/public/clinic-branding/22222222-2222-2222-2222-222222222222/logo_123.png?v=123'
    );
    assert.equal(
      extractedPath,
      '22222222-2222-2222-2222-222222222222/logo_123.png',
      'extractClinicBrandingStoragePath deve extrair o path relativo limpo sem query string'
    );
    assert.equal(
      isPathScopedToOrganization(extractedPath, '22222222-2222-2222-2222-222222222222'),
      true
    );
    assert.equal(
      isPathScopedToOrganization(extractedPath, NEWTON_MUREB_ORG_UUID),
      false,
      'isPathScopedToOrganization deve bloquear remoção de arquivos de outra clínica'
    );

    // 18.3 Verificação estrutural de persistência real, remoção segura e sincronização global
    const clinicBrandingCode = fs.readFileSync(
      path.join(root, 'src/services/clinicBrandingService.ts'),
      'utf8'
    );
    const storageCode = fs.readFileSync(path.join(root, 'src/services/storage.ts'), 'utf8');
    const tenantContextCode = fs.readFileSync(path.join(root, 'src/contexts/TenantContext.tsx'), 'utf8');
    const clinicBrandLogoCode = fs.readFileSync(
      path.join(root, 'src/components/ClinicBrandLogo.tsx'),
      'utf8'
    );
    const clinicSettingsCode = fs.readFileSync(
      path.join(root, 'src/modules/clinic/ClinicSettings.tsx'),
      'utf8'
    );
    const navbarCode = fs.readFileSync(path.join(root, 'src/components/Navbar.tsx'), 'utf8');
    const sidebarCode = fs.readFileSync(path.join(root, 'src/components/Sidebar.tsx'), 'utf8');
    const appCode = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
    const docPrintCode = fs.readFileSync(
      path.join(root, 'src/components/medical-documents/DocumentPrintModal.tsx'),
      'utf8'
    );
    const websitePreviewCode = fs.readFileSync(
      path.join(root, 'src/modules/website-builder/ClinicWebsitePreview.tsx'),
      'utf8'
    );
    const patientPortalCode = fs.readFileSync(
      path.join(root, 'src/modules/patient-portal/PatientPortal.tsx'),
      'utf8'
    );
    const callDisplayCode = fs.readFileSync(
      path.join(root, 'src/modules/call-panel/PublicAttendanceDisplayPage.tsx'),
      'utf8'
    );

    // Upload seguro remove antigo somente após saveClinicToCloud ter sucesso
    const savePos = clinicBrandingCode.indexOf('const saveRes = await StorageService.saveClinicToCloud');
    const removePrevPos = clinicBrandingCode.indexOf('const previousPath = extractClinicBrandingStoragePath');
    assert.equal(savePos > 0 && removePrevPos > savePos, true, 'Logo antigo só deve ser removido após persistência confirmada no DB');

    assert.equal(
      storageCode.includes('Logotipo em Base64 não pode ser gravado diretamente no banco de dados') &&
        storageCode.includes('saveBranchToCloud') &&
        storageCode.includes('medsync_get_public_clinic_identity') &&
        storageCode.includes("new BroadcastChannel('nexclin-tenant-sync')"),
      true,
      'storage.ts deve rejeitar base64 binário no DB, persistir branches em public.branches e sincronizar via BroadcastChannel'
    );

    assert.equal(
      clinicSettingsCode.includes('uploadClinicLogoToStorage') &&
        clinicSettingsCode.includes('removeClinicLogo') &&
        clinicSettingsCode.includes('saveBranchToCloud') &&
        clinicSettingsCode.includes('openEditBranchModal') &&
        !clinicSettingsCode.includes('readAsDataURL'),
      true,
      'ClinicSettings deve usar Supabase Storage (sem FileReader.readAsDataURL), exibir erros reais e persistir criação/edição de filiais'
    );

    assert.equal(
      tenantContextCode.includes('refreshClinicFromCloud') &&
        tenantContextCode.includes('BroadcastChannel') &&
        tenantContextCode.includes("table: 'clinics'") &&
        tenantContextCode.includes("table: 'branches'"),
      true,
      'TenantContext deve sincronizar alterações de clinics e branches via Realtime, storage e BroadcastChannel'
    );

    assert.equal(
      clinicBrandLogoCode.includes('useOptionalTenant') &&
        clinicBrandLogoCode.includes('setImgFailed(true)') &&
        navbarCode.includes('clinic={clinic}') &&
        sidebarCode.includes('clinic={clinic}') &&
        sidebarCode.includes('isCollapsed') &&
        appCode.includes('nexclin_sidebar_collapsed'),
      true,
      'Navbar, Sidebar (retrátil com persistência local) e ClinicBrandLogo devem consumir e reagir ao tenant ativo'
    );

    assert.equal(
      docPrintCode.includes('window.print()') &&
        docPrintCode.includes('isPreparingPrint') &&
        docPrintCode.includes("img.addEventListener('load'") &&
        websitePreviewCode.includes("table: 'branches'") &&
        patientPortalCode.includes('hydrateStandalone') &&
        callDisplayCode.includes('<ClinicBrandLogo'),
      true,
      'Impressão de documentos deve aguardar carregamento de imagens e Website, Portal e Painel de Chamada devem sincronizar marca e catálogo'
    );
  }

  // 19. Arquitetura Multi-Tenant dos Sites Institucionais, Subdomínios e Domínios Personalizados
  {
    const multiTenantWebSqlPath = path.join(
      root,
      'supabase/migrations/20261202000000_multi_tenant_websites_domains_storage.sql'
    );
    const domainEdgePath = path.join(
      root,
      'supabase/functions/clinic-website-domains/index.ts'
    );
    assert.equal(fs.existsSync(multiTenantWebSqlPath), true, 'Migration 20261202000000 deve existir');
    assert.equal(fs.existsSync(domainEdgePath), true, 'Edge Function clinic-website-domains deve existir');

    const multiWebSql = fs.readFileSync(multiTenantWebSqlPath, 'utf8');
    const domainEdgeCode = fs.readFileSync(domainEdgePath, 'utf8');
    const domainResolverCode = fs.readFileSync(path.join(root, 'src/services/domainResolver.ts'), 'utf8');
    const tenantContextCode = fs.readFileSync(path.join(root, 'src/contexts/TenantContext.tsx'), 'utf8');
    const appCode = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
    const websitePreviewCode = fs.readFileSync(
      path.join(root, 'src/modules/website-builder/ClinicWebsitePreview.tsx'),
      'utf8'
    );
    const websiteEditorCode = fs.readFileSync(
      path.join(root, 'src/modules/website-builder/WebsiteEditor.tsx'),
      'utf8'
    );
    const patientPortalCode = fs.readFileSync(
      path.join(root, 'src/modules/patient-portal/PatientPortal.tsx'),
      'utf8'
    );
    const domainsMgmtCode = fs.readFileSync(
      path.join(root, 'src/modules/saas-admin/DomainsManagement.tsx'),
      'utf8'
    );

    // 19.1 Cenário A: Preservação integral da Clínica Dr. Newton Mureb (legado protegido)
    const murebOrg: Organization = {
      id: NEWTON_MUREB_ORG_UUID,
      name: 'Clínica Dr. Newton Mureb',
      slug: 'dr-newton-mureb',
      planId: 'plan_advanced',
      status: 'active',
      trialEndsAt: '',
      subscriptionRenewsAt: '',
      createdAt: '',
    };
    const murebClinic: Clinic = {
      id: 'clinic_mureb',
      organizationId: NEWTON_MUREB_ORG_UUID,
      legalName: 'NEWTON MUREB CLINICA MEDICA LTDA',
      tradeName: 'Clínica Dr. Newton Mureb',
      documentNumber: '55.937.470/0001-78',
      email: 'contato@drnewtonmureb.com.br',
      phone: '(22) 2645-0000',
      whatsapp: '(22) 99999-0000',
      primaryColor: '#b44d00',
      institutionalBio: 'Mais de 40 anos de experiência médica em Cabo Frio.',
      createdAt: '',
    };
    const murebTemplate = buildStarterWebsiteTemplate(murebClinic, murebOrg);
    assert.equal(murebTemplate.theme.paletteName, 'elegancia', 'Mureb deve preservar paleta elegancia');
    assert.equal(
      murebTemplate.hero.headline.includes('Endocrinologia') &&
        murebTemplate.hero.eyebrow.includes('Cabo Frio') &&
        murebTemplate.footer.documentNumber === '55.937.470/0001-78',
      true,
      'Template da Clínica Dr. Newton Mureb deve preservar integralmente seus dados oficiais'
    );

    // 19.2 Cenário B: Clínica B independente sem herança ou vazamento Mureb
    const clinicBOrgId = '33333333-3333-3333-3333-333333333333';
    const clinicBOrg: Organization = {
      id: clinicBOrgId,
      name: 'Clínica Saúde Plena',
      slug: 'clinica-saude-plena',
      planId: 'plan_trial',
      status: 'trial',
      trialEndsAt: '',
      subscriptionRenewsAt: '',
      createdAt: '',
    };
    const clinicB: Clinic = {
      id: 'clinic_b',
      organizationId: clinicBOrgId,
      legalName: 'Saúde Plena Serviços Médicos Ltda',
      tradeName: 'Clínica Saúde Plena',
      documentNumber: '12.345.678/0001-99',
      email: 'contato@saudeplena.com.br',
      phone: '(11) 3000-1111',
      whatsapp: '(11) 98888-7777',
      primaryColor: '#0284c7',
      institutionalBio: 'Atendimento clínico multidisciplinar com excelência.',
      createdAt: '',
    };
    const clinicBTemplate = buildStarterWebsiteTemplate(clinicB, clinicBOrg);
    const clinicBJson = JSON.stringify(clinicBTemplate);
    assert.equal(clinicBTemplate.theme.paletteName, 'azul-clinico');
    assert.equal(
      /Newton Mureb|Cabo Frio|55\.937\.470|444985|drnewtonmureb/i.test(clinicBJson),
      false,
      'Clínica B não pode herdar nenhum dado, CRM, CNPJ ou domínio da Clínica Dr. Newton Mureb'
    );

    // 19.3 Cenário C: Subdomínios *.nexclin.com.br e bloqueio de reservados
    assert.equal(extractNexclinSubdomainFromHost('clinica-alpha.nexclin.com.br'), 'clinica-alpha');
    assert.equal(extractNexclinSubdomainFromHost('app.nexclin.com.br'), 'app');
    assert.equal(isReservedNexclinSubdomain('app'), true);
    assert.equal(isReservedNexclinSubdomain('admin'), true);
    assert.equal(isReservedNexclinSubdomain('suporte'), true);
    assert.equal(isReservedNexclinSubdomain('www'), true);
    assert.equal(isValidWebsiteSubdomainSlug('app'), false);
    assert.equal(isValidWebsiteSubdomainSlug('clinica-alpha'), true);
    assert.equal(normalizeWebsiteSubdomainSlug('Clínica São Lucas!'), 'clinica-sao-lucas');

    for (const reserved of ['api', 'suporte', 'staging', 'billing', 'webhook']) {
      const reservedRes = resolveTenantFromInputs({
        realHostname: `${reserved}.nexclin.com.br`,
        pathname: '/',
        simulationAllowed: false,
        simulatedDomain: null,
      });
      assert.equal(reservedRes.mode, 'SITE_UNAVAILABLE', `Subdomínio reservado ${reserved} deve bloquear`);
      assert.equal(reservedRes.unknownReason, 'RESERVED_HOST');
    }

    const validSubdomainRes = resolveTenantFromInputs({
      realHostname: 'clinica-saude-plena.nexclin.com.br',
      pathname: '/',
      simulationAllowed: false,
      simulatedDomain: null,
      cloudHostResolution: {
        found: true,
        hostname: 'clinica-saude-plena.nexclin.com.br',
        isSubdomain: true,
        organization: clinicBOrg,
        clinic: clinicB,
      },
    });
    assert.equal(validSubdomainRes.mode, 'CLINIC_WEBSITE');
    assert.equal(validSubdomainRes.organizationId, clinicBOrgId);
    assert.equal(validSubdomainRes.subdomainSlug, 'clinica-saude-plena');

    // 19.4 Cenário D & E: Domínio inexistente, não verificado, desativado ou site não publicado -> SITE_UNAVAILABLE (nunca SAAS_LANDING!)
    const unknownHostRes = resolveTenantFromInputs({
      realHostname: 'dominio-nao-cadastrado.com.br',
      pathname: '/',
      simulationAllowed: false,
      simulatedDomain: null,
    });
    assert.equal(
      unknownHostRes.mode,
      'SITE_UNAVAILABLE',
      'Domínio desconhecido em produção NUNCA pode redirecionar para SAAS_LANDING'
    );
    assert.equal(unknownHostRes.unknownReason, 'DOMAIN_NOT_FOUND');

    const unverifiedHostRes = resolveTenantFromInputs({
      realHostname: 'www.clinicapendente.com.br',
      pathname: '/',
      simulationAllowed: false,
      simulatedDomain: null,
      matchedDomain: {
        id: 'dom_pending',
        organizationId: clinicBOrgId,
        clinicId: clinicB.id,
        domain: 'www.clinicapendente.com.br',
        domainType: 'custom_website',
        isVerified: false,
        isActive: true,
        verificationToken: 'tok',
        dnsStatus: 'pending',
        sslStatus: 'pending',
        lifecycleStatus: 'AWAITING_DNS',
        expectedCname: 'cname.vercel-dns.com',
        createdAt: '',
      },
    });
    assert.equal(unverifiedHostRes.mode, 'SITE_UNAVAILABLE');
    assert.equal(unverifiedHostRes.unknownReason, 'DOMAIN_NOT_VERIFIED');

    const disabledHostRes = resolveTenantFromInputs({
      realHostname: 'www.clinicapausada.com.br',
      pathname: '/',
      simulationAllowed: false,
      simulatedDomain: null,
      matchedDomain: {
        id: 'dom_disabled',
        organizationId: clinicBOrgId,
        clinicId: clinicB.id,
        domain: 'www.clinicapausada.com.br',
        domainType: 'custom_website',
        isVerified: true,
        isActive: false,
        verificationToken: 'tok',
        dnsStatus: 'verified',
        sslStatus: 'active',
        lifecycleStatus: 'DISABLED',
        expectedCname: 'cname.vercel-dns.com',
        createdAt: '',
      },
    });
    assert.equal(disabledHostRes.mode, 'SITE_UNAVAILABLE');
    assert.equal(disabledHostRes.unknownReason, 'DOMAIN_DISABLED');

    const cloudUnpublishedRes = resolveTenantFromInputs({
      realHostname: 'clinica-rascunho.nexclin.com.br',
      pathname: '/',
      simulationAllowed: false,
      simulatedDomain: null,
      cloudHostResolution: {
        found: false,
        reason: 'SITE_UNPUBLISHED',
        hostname: 'clinica-rascunho.nexclin.com.br',
      },
    });
    assert.equal(cloudUnpublishedRes.mode, 'SITE_UNAVAILABLE');
    assert.equal(cloudUnpublishedRes.unknownReason, 'SITE_UNPUBLISHED');

    // Estados do ciclo de vida do domínio próprio (8 estados obrigatórios)
    assert.equal(deriveDomainLifecycleStatus(null), 'NOT_CONFIGURED');
    assert.equal(
      deriveDomainLifecycleStatus({ domain: 'www.x.com.br', isActive: false }),
      'DISABLED'
    );
    assert.equal(
      deriveDomainLifecycleStatus({
        domain: 'www.x.com.br',
        isActive: true,
        isVerified: true,
        sslStatus: 'pending',
      }),
      'AWAITING_SSL'
    );
    assert.equal(
      deriveDomainLifecycleStatus({
        domain: 'www.x.com.br',
        isActive: true,
        isVerified: true,
        sslStatus: 'active',
      }),
      'ACTIVE'
    );

    // 19.5 Cenário F: Separação estrita Rascunho vs Publicado + SEO & Storage isolado
    const baseWebsiteB: WebsiteConfig = {
      id: 'web_b',
      organizationId: clinicBOrgId,
      clinicId: clinicB.id,
      slug: 'clinica-saude-plena',
      subdomain: 'clinica-saude-plena',
      primaryDomainMode: 'subdomain',
      title: clinicB.tradeName,
      tagline: '',
      paletteName: 'azul-clinico',
      heroHeadline: 'Título Publicado Inicial',
      heroSubheadline: 'Subtítulo Publicado',
      aboutText: 'Sobre Publicado',
      medicalApproach: 'Ética',
      onlineBookingEnabled: true,
      contactPhone: clinicB.phone,
      contactWhatsapp: clinicB.whatsapp,
      contactEmail: clinicB.email,
      isPublished: true,
      publishedConfig: {
        ...clinicBTemplate,
        hero: { ...clinicBTemplate.hero, headline: 'Headline Oficial No Ar' },
      },
      draftConfig: clinicBTemplate,
    };

    const editedDraftTemplate = {
      ...clinicBTemplate,
      hero: { ...clinicBTemplate.hero, headline: 'Headline Secreta Em Rascunho' },
    };
    const afterDraftSave = applyTemplateToWebsiteConfig(baseWebsiteB, editedDraftTemplate, 'draft');
    const publicResolved = resolveEffectiveTemplateConfig({
      website: afterDraftSave,
      clinic: clinicB,
      organization: clinicBOrg,
      mode: 'published',
    });
    const draftResolved = resolveEffectiveTemplateConfig({
      website: afterDraftSave,
      clinic: clinicB,
      organization: clinicBOrg,
      mode: 'draft',
    });
    assert.equal(
      publicResolved.hero.headline,
      'Headline Oficial No Ar',
      'Salvar rascunho NUNCA deve alterar o site publicado em produção'
    );
    assert.equal(draftResolved.hero.headline, 'Headline Secreta Em Rascunho');

    const afterPublish = applyTemplateToWebsiteConfig(afterDraftSave, editedDraftTemplate, 'publish');
    const publishedNow = resolveEffectiveTemplateConfig({
      website: afterPublish,
      clinic: clinicB,
      organization: clinicBOrg,
      mode: 'published',
    });
    assert.equal(publishedNow.hero.headline, 'Headline Secreta Em Rascunho');

    assert.equal(
      getClinicWebsitePublicUrl({
        subdomain: 'clinica-saude-plena',
        slug: 'clinica-saude-plena',
        primaryDomainMode: 'subdomain',
      }),
      'https://clinica-saude-plena.nexclin.com.br'
    );

    // Segurança SQL, ordem DDL segura (pre-existente sem expected_cname/updated_at), Edge Function DoH/TLS real & Storage
    const addExpectedCnameIdx = multiWebSql.indexOf('ADD COLUMN IF NOT EXISTS expected_cname');
    const alterExpectedCnameDefaultIdx = multiWebSql.indexOf('ALTER COLUMN expected_cname SET DEFAULT');
    const addUpdatedAtClinicDomainsIdx = multiWebSql.indexOf('ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),\n  ADD COLUMN IF NOT EXISTS lifecycle_status');
    const triggerClinicDomainsIdx = multiWebSql.indexOf('CREATE TRIGGER trg_clinic_domains_updated_at');
    const updateClinicDomainsIdx = multiWebSql.indexOf('UPDATE public.clinic_domains cd');
    const websitesSubdomainBackfillIdx = multiWebSql.indexOf('v_candidate := left(v_base_slug, 58);');
    const websitesSubdomainUniqueIdx = multiWebSql.indexOf('CREATE UNIQUE INDEX IF NOT EXISTS uq_websites_subdomain_lower');

    const requiredClinicDomainsColumns = [
      'organization_id',
      'clinic_id',
      'domain',
      'domain_type',
      'is_verified',
      'is_active',
      'verification_token',
      'dns_status',
      'ssl_status',
      'expected_cname',
      'verified_at',
      'last_dns_check_at',
      'created_at',
      'updated_at',
      'lifecycle_status',
      'is_primary',
      'is_subdomain',
      'txt_record_host',
      'verification_token_hash',
      'dns_records_snapshot',
      'ssl_checked_at',
      'last_error',
      'created_by',
    ];

    for (const col of requiredClinicDomainsColumns) {
      const colAddIdx = multiWebSql.indexOf(`ADD COLUMN IF NOT EXISTS ${col} `);
      assert.equal(
        colAddIdx > 0 && colAddIdx < triggerClinicDomainsIdx && colAddIdx < updateClinicDomainsIdx,
        true,
        `Coluna ${col} de public.clinic_domains deve ter ADD COLUMN IF NOT EXISTS antes de triggers e UPDATEs`
      );
    }

    assert.equal(
      addExpectedCnameIdx > 0 &&
        alterExpectedCnameDefaultIdx > addExpectedCnameIdx &&
        addUpdatedAtClinicDomainsIdx > 0 &&
        addUpdatedAtClinicDomainsIdx < triggerClinicDomainsIdx &&
        websitesSubdomainBackfillIdx > 0 &&
        websitesSubdomainUniqueIdx > websitesSubdomainBackfillIdx,
      true,
      'Migration 20261202000000 deve garantir ADD COLUMN IF NOT EXISTS antes de ALTER COLUMN DEFAULT, triggers, UPDATEs e índices únicos'
    );

    assert.equal(
      multiWebSql.includes(`'${CLINIC_WEBSITES_BUCKET}'`) &&
        multiWebSql.includes('medsync_resolve_public_website_by_hostname') &&
        multiWebSql.includes('trg_clinics_ensure_starter_website') &&
        multiWebSql.includes('website_publications') &&
        multiWebSql.includes('clinic_domain_events') &&
        multiWebSql.includes('pg_catalog.sha256(') &&
        !multiWebSql.includes('extensions.digest(') &&
        !multiWebSql.includes('extensions.gen_random_bytes(') &&
        multiWebSql.includes('uq_clinic_domains_domain') &&
        multiWebSql.includes("WHEN is_verified = true AND ssl_status = 'active' THEN 'ACTIVE'") &&
        multiWebSql.includes("WHEN (storage.foldername(name))[2] ~*"),
      true,
      'Migration 20261202000000 deve prover bucket clinic-websites, pg_catalog.sha256 seguro, unicidade de domain, proteção de domínios não verificados e RLS de Storage segura'
    );
    assert.equal(
      domainEdgeCode.includes('dns.google/resolve') &&
        domainEdgeCode.includes('cloudflare-dns.com/dns-query') &&
        domainEdgeCode.includes('probeHttpsTls') &&
        domainEdgeCode.includes('check_subdomain_availability') &&
        domainEdgeCode.includes('RESERVED_SUBDOMAINS') &&
        domainEdgeCode.includes('authorizeCallerForOrganization'),
      true,
      'Edge Function clinic-website-domains deve executar DoH, probe TLS e RBAC multi-tenant reais'
    );
    assert.equal(
      tenantContextCode.includes('isResolvingDomain') &&
        appCode.includes('UnknownClinicDomainPage') &&
        websitePreviewCode.includes('SITE_UNPUBLISHED') &&
        websitePreviewCode.includes('MedicalClinic') &&
        websiteEditorCode.includes('Publicar no Ar') &&
        !patientPortalCode.includes('PRODUCTION_DOMAINS.CLINIC_WEBSITE') &&
        !domainsMgmtCode.includes('NEWTON MUREB CLINICA MEDICA LTDA') &&
        domainResolverCode.includes('SITE_UNAVAILABLE'),
      true,
      'Camadas frontend devem integrar isResolvingDomain, UnknownClinicDomainPage, SEO JSON-LD, editor completo e zero fallback para Newton Mureb'
    );
  }

  // 20. Procedimentos & Serviços, Agendamento Inteligente, Snapshots, RBAC Unificado e Gráficos Multi-Métrica
  {
    const procMigrationSql = fs.readFileSync(
      path.join(root, 'supabase/migrations/20261204000000_procedures_scheduling_and_unified_pep_rbac.sql'),
      'utf8'
    );
    const sidebarCode = fs.readFileSync(path.join(root, 'src/components/Sidebar.tsx'), 'utf8');
    const appCode = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
    const servicesModuleCode = fs.readFileSync(
      path.join(root, 'src/modules/services/ServicesModule.tsx'),
      'utf8'
    );
    const servicesCloudCode = fs.readFileSync(
      path.join(root, 'src/services/servicesCloudService.ts'),
      'utf8'
    );
    const appointmentFormCode = fs.readFileSync(
      path.join(root, 'src/modules/appointments/AppointmentFormModal.tsx'),
      'utf8'
    );
    const callPanelCode = fs.readFileSync(
      path.join(root, 'src/modules/call-panel/CallPanelModule.tsx'),
      'utf8'
    );
    const publicDisplayCode = fs.readFileSync(
      path.join(root, 'src/modules/call-panel/PublicAttendanceDisplayPage.tsx'),
      'utf8'
    );
    const patientDetailsCode = fs.readFileSync(
      path.join(root, 'src/modules/patients/PatientDetailsModal.tsx'),
      'utf8'
    );
    const patientFormCode = fs.readFileSync(
      path.join(root, 'src/modules/patients/PatientFormModal.tsx'),
      'utf8'
    );
    const medicalRecordsModuleCode = fs.readFileSync(
      path.join(root, 'src/modules/medical-records/MedicalRecordsModule.tsx'),
      'utf8'
    );
    const anthropometryTabCode = fs.readFileSync(
      path.join(root, 'src/modules/medical-records/AnthropometryBioimpedanceTab.tsx'),
      'utf8'
    );

    // 20.1 Menu "Procedimentos e Serviços" & RBAC
    const servicesMenuDef = MENU_DEFINITIONS.find((m) => m.key === 'services');
    assert.ok(servicesMenuDef, 'MENU_DEFINITIONS deve conter o item services');
    assert.equal(servicesMenuDef?.label, 'Procedimentos e Serviços');
    assert.ok(
      DEFAULT_ROLE_PERMISSIONS.clinic_admin.services?.canAdmin === true &&
        DEFAULT_ROLE_PERMISSIONS.branch_admin.services?.canCreate === true &&
        DEFAULT_ROLE_PERMISSIONS.receptionist.services?.canView === true &&
        DEFAULT_ROLE_PERMISSIONS.patient.services?.canView === false,
      'Permissões RBAC de services devem contemplar perfis clínicos/administrativos e negar paciente'
    );
    assert.equal(
      sidebarCode.includes("id: 'services'") &&
        sidebarCode.includes('Procedimentos e Serviços') &&
        appCode.includes("activeClinicTab === 'services'") &&
        appCode.includes('ServicesModule'),
      true,
      'Sidebar e App.tsx devem rotear o menu Procedimentos e Serviços para ServicesModule'
    );
    assert.equal(
      servicesModuleCode.includes('deleteServiceInCloud') &&
        servicesCloudCode.includes('checkServiceUsageInCloud') &&
        servicesCloudCode.includes('PROCEDURE_IN_USE'),
      true,
      'ServicesModule e ServicesCloudService devem suportar CRUD completo e bloquear exclusão física de procedimento utilizado'
    );

    // 20.2 Cálculo de horário final, vínculo de profissionais e conflitos de agenda
    const calc45 = calculateEndTimeFromStart('2026-12-07', '09:30', 45);
    assert.equal(calc45.valid, true);
    assert.equal(calc45.endHm, '10:15');
    assert.equal(formatDurationLabel(90), '1h30 (90 min)');
    assert.equal(parseBrlPriceInput('1.250,50').value, 1250.5);

    const mockProfs = [
      {
        id: 'prof-1',
        organizationId: 'org-1',
        fullName: 'Dra. Ana Silva',
        specialtyId: 'spec-1',
        specialtyName: 'Clínica Médica',
        councilNumber: 'CRM 12345/SP',
        phone: '11999990001',
        email: 'ana@clinica.com',
        bio: '',
        color: '#0284c7',
        isActive: true,
        branchIds: ['br-1'],
      },
      {
        id: 'prof-2',
        organizationId: 'org-1',
        fullName: 'Dr. Bruno Costa',
        specialtyId: 'spec-2',
        specialtyName: 'Nutrologia',
        councilNumber: 'CRM 67890/SP',
        phone: '11999990002',
        email: 'bruno@clinica.com',
        bio: '',
        color: '#0d9488',
        isActive: true,
        branchIds: ['br-1'],
      },
    ];
    const singleProfService = {
      id: 'svc-1',
      organizationId: 'org-1',
      name: 'Bioimpedância Tetrapolar',
      durationMinutes: 40,
      price: 250,
      isActive: true,
      professionalIds: ['prof-2'],
    };
    const multiProfService = {
      id: 'svc-2',
      organizationId: 'org-1',
      name: 'Consulta Clínica',
      durationMinutes: 30,
      price: 380,
      isActive: true,
      professionalIds: ['prof-1', 'prof-2'],
    };
    assert.equal(getCompatibleProfessionalsForService(singleProfService, mockProfs).length, 1);
    const singleSel = resolveProfessionalSelectionOnServiceChange(
      singleProfService,
      mockProfs,
      'prof-1'
    );
    assert.equal(
      singleSel.selectedProfessionalId,
      'prof-2',
      'Com exatamente 1 profissional habilitado, deve pré-selecionar automaticamente'
    );
    assert.equal(singleSel.isAutoSelectedSingle, true);

    const multiKeepSel = resolveProfessionalSelectionOnServiceChange(
      multiProfService,
      mockProfs,
      'prof-1'
    );
    assert.equal(
      multiKeepSel.selectedProfessionalId,
      'prof-1',
      'Com múltiplos profissionais habilitados, deve preservar escolha compatível'
    );
    assert.equal(multiKeepSel.isAutoSelectedSingle, false);

    const multiResetSel = resolveProfessionalSelectionOnServiceChange(
      multiProfService,
      mockProfs,
      'prof-999'
    );
    assert.equal(
      multiResetSel.selectedProfessionalId,
      'prof-1',
      'Com profissional incompatível, deve redirecionar para profissional compatível'
    );

    const mondayRules = [
      {
        id: 'rule-1',
        organizationId: 'org-1',
        professionalId: 'prof-1',
        dayOfWeek: 1, // Segunda
        startTime: '08:00',
        endTime: '18:00',
        breakStartTime: '12:00',
        breakEndTime: '13:00',
        isActive: true,
      },
    ];
    const blocks = [
      {
        id: 'blk-1',
        organizationId: 'org-1',
        professionalId: 'prof-1',
        blockType: 'absence' as const,
        title: 'Reunião clínica',
        startTime: new Date(2026, 11, 7, 15, 0, 0).toISOString(),
        endTime: new Date(2026, 11, 7, 16, 0, 0).toISOString(),
        isActive: true,
      },
    ];
    const appts = [
      {
        id: 'apt-active',
        organizationId: 'org-1',
        branchId: 'br-1',
        patientId: 'pat-1',
        patientName: 'Maria',
        patientPhone: '11999991111',
        professionalId: 'prof-1',
        professionalName: 'Dra. Ana Silva',
        serviceId: 'svc-2',
        appointmentType: 'presencial' as const,
        startTime: new Date(2026, 11, 7, 9, 0, 0).toISOString(),
        endTime: new Date(2026, 11, 7, 9, 30, 0).toISOString(),
        status: 'scheduled' as const,
        createdAt: '2026-12-01T10:00:00Z',
      },
      {
        id: 'apt-cancelled',
        organizationId: 'org-1',
        branchId: 'br-1',
        patientId: 'pat-2',
        patientName: 'João',
        patientPhone: '11999992222',
        professionalId: 'prof-1',
        professionalName: 'Dra. Ana Silva',
        serviceId: 'svc-2',
        appointmentType: 'presencial' as const,
        startTime: new Date(2026, 11, 7, 10, 0, 0).toISOString(),
        endTime: new Date(2026, 11, 7, 10, 30, 0).toISOString(),
        status: 'cancelled' as const,
        createdAt: '2026-12-01T10:00:00Z',
      },
    ];

    // Conflito com consulta ativa
    const slotConflict = calculateEndTimeFromStart('2026-12-07', '09:15', 30);
    const conflictRes = evaluateLocalSlotAvailability({
      startIso: slotConflict.startIso,
      endIso: slotConflict.endIso,
      professionalId: 'prof-1',
      service: multiProfService,
      appointments: appts,
      availabilityRules: mondayRules,
      timeBlocks: blocks,
    });
    assert.equal(conflictRes.available, false);
    assert.equal(conflictRes.code, 'APPOINTMENT_CONFLICT');

    // Horário cancelado NÃO deve bloquear novo agendamento
    const slotFreed = calculateEndTimeFromStart('2026-12-07', '10:00', 30);
    const freedRes = evaluateLocalSlotAvailability({
      startIso: slotFreed.startIso,
      endIso: slotFreed.endIso,
      professionalId: 'prof-1',
      service: multiProfService,
      appointments: appts,
      availabilityRules: mondayRules,
      timeBlocks: blocks,
    });
    assert.equal(freedRes.available, true);

    // Intervalo de almoço deve bloquear
    const slotBreak = calculateEndTimeFromStart('2026-12-07', '12:00', 30);
    const breakRes = evaluateLocalSlotAvailability({
      startIso: slotBreak.startIso,
      endIso: slotBreak.endIso,
      professionalId: 'prof-1',
      service: multiProfService,
      appointments: appts,
      availabilityRules: mondayRules,
      timeBlocks: blocks,
    });
    assert.equal(breakRes.available, false);
    assert.equal(breakRes.code, 'OUTSIDE_WORKING_HOURS');

    // Bloqueio pontual deve bloquear
    const slotBlocked = calculateEndTimeFromStart('2026-12-07', '15:15', 30);
    const blockRes = evaluateLocalSlotAvailability({
      startIso: slotBlocked.startIso,
      endIso: slotBlocked.endIso,
      professionalId: 'prof-1',
      service: multiProfService,
      appointments: appts,
      availabilityRules: mondayRules,
      timeBlocks: blocks,
    });
    assert.equal(blockRes.available, false);
    assert.equal(blockRes.code, 'PROFESSIONAL_BLOCKED');

    const slotSuggestions = buildAvailableSlotSuggestions({
      dateYmd: '2026-12-07',
      durationMinutes: 30,
      professionalId: 'prof-1',
      service: multiProfService,
      appointments: appts,
      availabilityRules: mondayRules,
      timeBlocks: blocks,
    });
    const suggestionHours = slotSuggestions.map((s) => s.hora);
    assert.equal(suggestionHours.includes('10:00'), true);
    assert.equal(suggestionHours.includes('09:00'), false);
    assert.equal(suggestionHours.includes('12:00'), false);
    assert.equal(suggestionHours.includes('15:00'), false);

    assert.equal(
      translateSchedulingErrorMessage('SLOT_CONFLICT: conflito de horário').includes('conflito'),
      true
    );

    // 20.3 Regra crítica: zero exibição de Valor/R$ na tela de Agendamento e Painel de Chamadas intacto
    assert.equal(
      appointmentFormCode.includes('formatBrlCurrency') ||
        appointmentFormCode.includes('R$') ||
        appointmentFormCode.includes('service.price'),
      false,
      'AppointmentFormModal NÃO deve exibir valor/preço do procedimento'
    );
    assert.equal(
      appointmentFormCode.includes('durationMinutes} min') &&
        appointmentFormCode.includes('Término Previsto'),
      true,
      'AppointmentFormModal deve exibir apenas Nome (XX min) e calcular Término Previsto'
    );
    assert.equal(
      !callPanelCode.includes('servicePrice') &&
        !callPanelCode.includes('service_price') &&
        !publicDisplayCode.includes('servicePrice') &&
        !publicDisplayCode.includes('service_price'),
      true,
      'Painel de Chamadas e Tela Pública não devem exibir preços de procedimentos'
    );

    // 20.4 Migration SQL 20261204000000 — triggers, snapshots, bloqueio transacional e RLS unificada
    assert.equal(
      procMigrationSql.includes('CREATE TABLE IF NOT EXISTS public.service_professionals') &&
        procMigrationSql.includes('CREATE TABLE IF NOT EXISTS public.professional_availability_rules') &&
        procMigrationSql.includes('CREATE TABLE IF NOT EXISTS public.professional_time_blocks') &&
        procMigrationSql.includes('trg_services_prevent_used_delete') &&
        procMigrationSql.includes('service_name_snapshot') &&
        procMigrationSql.includes('service_duration_minutes_snapshot') &&
        procMigrationSql.includes('service_price_snapshot') &&
        procMigrationSql.includes('trg_appointments_snapshot_and_guard') &&
        procMigrationSql.includes('pg_advisory_xact_lock') &&
        procMigrationSql.includes('trg_attendance_calls_procedure_snapshot') &&
        procMigrationSql.includes('medsync_check_professional_availability'),
      true,
      'Migration 20261204000000 deve criar tabelas N:N/regras/bloqueios, snapshots imutáveis e locks transacionais'
    );
    assert.equal(
      procMigrationSql.includes("medsync_has_menu_permission('patients', 'view')") &&
        procMigrationSql.includes("medsync_has_menu_permission('patients', 'edit')") &&
        procMigrationSql.includes("source_type <> 'soap_evolution'") &&
        procMigrationSql.includes("is_signed = false") &&
        procMigrationSql.includes("status = 'draft'"),
      true,
      'Migration 20261204000000 deve unificar RLS de Anamnese e Antropometria para patients+medical_records mantendo imutabilidade de assinados e SOAP'
    );

    // 20.5 Ficha do Paciente ampliada, abas semânticas e permissões unificadas
    assert.equal(
      patientDetailsCode.includes('max-w-6xl') &&
        patientFormCode.includes('max-w-5xl') &&
        patientDetailsCode.includes('StructuredAnamnesisTab') &&
        patientDetailsCode.includes('AnthropometryBioimpedanceTab') &&
        patientDetailsCode.includes("setActiveTab('anamnesis')") &&
        patientDetailsCode.includes("setActiveTab('anthropometry')") &&
        patientDetailsCode.includes("setActiveTab('bioimpedance')") &&
        patientDetailsCode.includes('fetchPatientAnamnesisAndAnthropometryFromCloud') &&
        medicalRecordsModuleCode.includes("canEditInMenu('patients')"),
      true,
      'PatientDetailsModal, PatientFormModal e MedicalRecordsModule devem integrar Anamnese/Antropometria/Bioimpedância com largura ampliada e RBAC unificado'
    );

    // 20.6 Gráficos Dinâmicos Multi-Métrica de Antropometria & Bioimpedância (sem dados fictícios/zero-fill)
    const sampleMeasurements = [
      {
        id: 'm1',
        organizationId: 'org-1',
        branchId: 'br-1',
        patientId: 'pat-1',
        professionalId: 'prof-1',
        professionalName: 'Dra. Ana',
        measuredAt: '2026-10-01T10:00:00Z',
        weightKg: 80.5,
        abdominalCircumferenceCm: 98.0,
        rightArmCircumferenceCm: null,
        leftArmCircumferenceCm: null,
        rightLegCircumferenceCm: null,
        leftLegCircumferenceCm: null,
        thoracicCircumferenceCm: null,
        hipCircumferenceCm: null,
        sourceType: 'manual' as const,
        createdAt: '2026-10-01T10:00:00Z',
      },
      {
        id: 'm2',
        organizationId: 'org-1',
        branchId: 'br-1',
        patientId: 'pat-1',
        professionalId: 'prof-1',
        professionalName: 'Dra. Ana',
        measuredAt: '2026-11-15T10:00:00Z',
        weightKg: 76.0,
        abdominalCircumferenceCm: null,
        rightArmCircumferenceCm: null,
        leftArmCircumferenceCm: null,
        rightLegCircumferenceCm: null,
        leftLegCircumferenceCm: null,
        thoracicCircumferenceCm: null,
        hipCircumferenceCm: 102.5,
        sourceType: 'bioimpedance' as const,
        createdAt: '2026-11-15T10:00:00Z',
      },
    ];
    const discovered = extractAvailableAnthropometryMetrics(sampleMeasurements, { heightCm: 170 });
    const discoveredKeys = discovered.map((d) => d.key);
    assert.deepEqual(
      discoveredKeys,
      ['weightKg', 'bmi', 'abdominalCircumferenceCm', 'hipCircumferenceCm'],
      'Deve descobrir exclusivamente métricas com registros positivos reais no paciente'
    );

    const multiSeries = extractMultiMetricSeries(
      sampleMeasurements,
      { heightCm: 170 },
      ['weightKg', 'bmi', 'abdominalCircumferenceCm', 'hipCircumferenceCm'],
      'all'
    );
    const abdSeries = multiSeries.find((s) => s.definition.key === 'abdominalCircumferenceCm');
    assert.equal(
      abdSeries?.points.length,
      1,
      'Métrica não aferida em uma data (null) NUNCA deve ser preenchida com 0 ou ponto sintético'
    );
    const groupedCharts = groupSeriesByUnit(multiSeries);
    assert.deepEqual(
      groupedCharts.map((g) => g.unit),
      ['kg', 'kg/m²', 'cm'],
      'Gráficos multi-métrica devem agrupar escalas incompatíveis por unidade (kg, kg/m², cm)'
    );
    assert.equal(
      anthropometryTabCode.includes('extractAvailableAnthropometryMetrics') &&
        anthropometryTabCode.includes('groupSeriesByUnit') &&
        anthropometryTabCode.includes('UnitSeriesSvgChart'),
      true,
      'AnthropometryBioimpedanceTab deve renderizar gráficos dinâmicos multi-métrica com legenda e tooltip'
    );
  }

  console.log('ALL_SAAS_CONSOLIDATION_TESTS_PASSED');
}

runTests().catch((err) => {
  console.error('TEST_FAILURE:', err);
  process.exit(1);
});
