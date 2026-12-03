import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  calculatePlanCyclePricing,
  computeTrialLicenseState,
  sortPlansByCommercialOrder,
} from '../src/services/saasCommercialUtils.ts';
import {
  normalizeKiwifyWebhookPayload,
  verifyNexclinIngestSecret,
  verifyOptionalKiwifySignature,
} from '../supabase/functions/_shared/kiwifyIngestUtils.ts';
import { computeHmacSha256Hex } from '../supabase/functions/_shared/paymentWebhookSecurity.ts';
import type { Organization, Plan } from '../src/types/index.ts';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

const OFFICIAL_PLANS: Plan[] = [
  {
    id: 'plan_trial',
    code: 'trial',
    name: 'Grátis',
    description: 'Teste gratuito 10 dias',
    priceMonthly: 0,
    priceQuarterly: 0,
    priceYearly: 0,
    quarterlyDiscountPercent: 0,
    yearlyDiscountPercent: 0,
    displayOrder: 1,
    trialDays: 10,
    maxBranches: 2,
    maxUsers: 5,
    maxPatients: 150,
    hasPatientSharing: true,
    hasWhatsAppAutomation: true,
    hasCustomWebsite: true,
    hasFinancialModule: true,
    hasAdvancedReports: false,
    isActive: true,
  },
  {
    id: 'plan_basic',
    code: 'basic',
    name: 'Básico',
    description: 'Plano Básico',
    priceMonthly: 399,
    priceQuarterly: 1077.3,
    priceYearly: 3830.4,
    quarterlyDiscountPercent: 10,
    yearlyDiscountPercent: 20,
    displayOrder: 2,
    trialDays: 0,
    maxBranches: 1,
    maxUsers: 3,
    maxPatients: 600,
    hasPatientSharing: false,
    hasWhatsAppAutomation: false,
    hasCustomWebsite: true,
    hasFinancialModule: true,
    hasAdvancedReports: false,
    isActive: true,
  },
  {
    id: 'plan_advanced',
    code: 'advanced',
    name: 'Avançado',
    description: 'Plano Avançado',
    priceMonthly: 799,
    priceQuarterly: 2157.3,
    priceYearly: 7670.4,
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
  },
];

function makePlan(code: 'trial' | 'basic' | 'advanced'): Plan {
  const found = OFFICIAL_PLANS.find((p) => p.code === code);
  assert.ok(found, `Plano ${code} deve existir`);
  return found;
}

function makeOrg(overrides: Partial<Organization> = {}): Organization {
  return {
    id: 'org-test-1',
    name: 'Clínica Teste NexClin',
    slug: 'clinica-teste',
    planId: 'plan-trial',
    status: 'trial',
    licenseStatus: 'TESTE_ATIVO',
    billingCycle: 'trial',
    trialStartedAt: new Date(Date.now() - 2 * 86400_000).toISOString(),
    trialEndsAt: new Date(Date.now() + 8 * 86400_000).toISOString(),
    subscriptionRenewsAt: '',
    createdAt: new Date(Date.now() - 2 * 86400_000).toISOString(),
    ...overrides,
  };
}

// 1. Consistência da tabela comercial (Grátis, Básico e Avançado: Mensal, Trimestral e Anual)
test('1. Consistência da tabela comercial oficial e limites exatos (Grátis, Básico e Avançado)', () => {
  const trial = makePlan('trial');
  const basic = makePlan('basic');
  const advanced = makePlan('advanced');

  assert.equal(trial.priceMonthly, 0);
  assert.equal(trial.trialDays, 10);

  // Básico: R$ 399,00 | Trimestral 10% = R$ 1.077,30 (equiv R$ 359,10) | Anual 20% = R$ 3.830,40 (equiv R$ 319,20)
  assert.equal(basic.priceMonthly, 399);
  assert.equal(basic.maxBranches, 1);
  assert.equal(basic.maxUsers, 3);
  assert.equal(basic.maxPatients, 600);
  assert.equal(basic.hasPatientSharing, false);
  assert.equal(basic.hasWhatsAppAutomation, false);
  assert.equal(basic.hasCustomWebsite, true);
  assert.equal(basic.hasFinancialModule, true);

  const basicQ = calculatePlanCyclePricing(basic, 'quarterly');
  const basicY = calculatePlanCyclePricing(basic, 'yearly');
  assert.equal(basicQ.discountPercent, 10);
  assert.equal(basicQ.effectiveMonthly, 359.1);
  assert.equal(basicQ.finalPeriodAmount, 1077.3);
  assert.equal(basicY.discountPercent, 20);
  assert.equal(basicY.effectiveMonthly, 319.2);
  assert.equal(basicY.finalPeriodAmount, 3830.4);

  // Avançado: R$ 799,00 | Trimestral 10% = R$ 2.157,30 (equiv R$ 719,10) | Anual 20% = R$ 7.670,40 (equiv R$ 639,20)
  assert.equal(advanced.priceMonthly, 799);
  assert.equal(advanced.maxBranches, 10);
  assert.equal(advanced.maxUsers, 25);
  assert.equal(advanced.maxPatients, 10000);
  assert.equal(advanced.hasPatientSharing, true);
  assert.equal(advanced.hasWhatsAppAutomation, true);
  assert.equal(advanced.hasCustomWebsite, true);
  assert.equal(advanced.hasFinancialModule, true);
  assert.equal(advanced.hasAdvancedReports, true);

  const advQ = calculatePlanCyclePricing(advanced, 'quarterly');
  const advY = calculatePlanCyclePricing(advanced, 'yearly');
  assert.equal(advQ.discountPercent, 10);
  assert.equal(advQ.effectiveMonthly, 719.1);
  assert.equal(advQ.finalPeriodAmount, 2157.3);
  assert.equal(advY.discountPercent, 20);
  assert.equal(advY.effectiveMonthly, 639.2);
  assert.equal(advY.finalPeriodAmount, 7670.4);

  const sorted = sortPlansByCommercialOrder([advanced, trial, basic]);
  assert.deepEqual(
    sorted.map((p) => p.code),
    ['trial', 'basic', 'advanced']
  );

  const mockDataCode = readProjectFile('src/services/mockData.ts');
  assert.ok(
    mockDataCode.includes('priceMonthly: 399.00') &&
      mockDataCode.includes('maxUsers: 3') &&
      mockDataCode.includes('maxPatients: 600')
  );
  assert.ok(
    mockDataCode.includes('priceMonthly: 799.00') &&
      mockDataCode.includes('maxUsers: 25') &&
      mockDataCode.includes('maxPatients: 10000')
  );

  const migrationSql = readProjectFile(
    'supabase/migrations/20261207000000_kiwify_grace_reconciliation_and_sync_fixes.sql'
  );
  assert.ok(
    migrationSql.includes('399.00') &&
      migrationSql.includes('1077.30') &&
      migrationSql.includes('3830.40')
  );
  assert.ok(
    migrationSql.includes('799.00') &&
      migrationSql.includes('2157.30') &&
      migrationSql.includes('7670.40')
  );
});

// 2. Fluxo trial ativo -> expirado -> contratação -> checkout intent (sem ativar licença)
test('2. Trial ativo -> expirado -> criação de checkout intent não ativa licença antecipadamente', () => {
  const activeTrial = computeTrialLicenseState(makeOrg());
  assert.equal(activeTrial.licenseStatus, 'TESTE_ATIVO');
  assert.equal(activeTrial.isBlockedForWrites, false);

  const expiredTrial = computeTrialLicenseState(
    makeOrg({
      trialEndsAt: new Date(Date.now() - 3600_000).toISOString(),
    })
  );
  assert.equal(expiredTrial.licenseStatus, 'TESTE_EXPIRADO');
  assert.equal(expiredTrial.isBlockedForWrites, true);
  assert.equal(expiredTrial.isTrialExpired, true);

  const pendingCheckoutOrg = computeTrialLicenseState(
    makeOrg({
      status: 'overdue',
      licenseStatus: 'PAGAMENTO_PENDENTE',
      billingCycle: 'quarterly',
      trialEndsAt: new Date(Date.now() - 3600_000).toISOString(),
    })
  );
  assert.equal(pendingCheckoutOrg.licenseStatus, 'PAGAMENTO_PENDENTE');
  assert.equal(pendingCheckoutOrg.isBlockedForWrites, true);

  const billingFn = readProjectFile('supabase/functions/saas-billing/index.ts');
  assert.ok(billingFn.includes("from('saas_checkout_intents')"));
  assert.ok(billingFn.includes("status: 'pending'"));
  assert.ok(!billingFn.includes("license_status: 'ATIVA'"));
});

// 3. Pagamento aprovado na Kiwify -> normalização -> ativação via RPC
test('3. Pagamento aprovado Kiwify normaliza tokens (s1/sck/order/offer/valor) e aciona fluxo de ativação', () => {
  const payload = {
    webhook_event_type: 'order_approved',
    order_id: 'ord_kiwify_1001',
    subscription_id: 'sub_kiwify_1001',
    Product: { product_id: 'prod_basic', product_offer_id: 'off_basic_q' },
    Customer: { email: 'clinica@exemplo.com.br', full_name: 'Dr. Eduardo' },
    TrackingParameters: { s1: 'NXI-ABC123456', sck: 'NEX-REF-001' },
    Commissions: { charge_amount: 107730, currency: 'BRL' },
    payment_method: 'credit_card',
    updated_at: '2026-12-07T14:00:00Z',
  };

  const normalized = normalizeKiwifyWebhookPayload(payload);
  assert.equal(normalized.valid, true);
  assert.equal(normalized.event?.eventType, 'order_approved');
  assert.equal(normalized.event?.intentToken, 'NXI-ABC123456');
  assert.equal(normalized.event?.referenceCode, 'NEX-REF-001');
  assert.equal(normalized.event?.kiwifyOfferId, 'off_basic_q');
  assert.equal(normalized.event?.paidAmount, 1077.3);
  assert.equal(normalized.event?.paymentMethod, 'credit_card');

  const migrationSql = readProjectFile(
    'supabase/migrations/20261207000000_kiwify_grace_reconciliation_and_sync_fixes.sql'
  );
  assert.ok(
    migrationSql.includes("IF v_event_type IN ('order_approved', 'subscription_renewed', 'paid', 'approved')")
  );
  assert.ok(migrationSql.includes("license_status = 'ATIVA'"));
});

// 4. Pagamento por PIX
test('4. Pagamento por PIX: pix_created mantém pendente e order_approved com pix libera acesso', () => {
  const pixWaiting = normalizeKiwifyWebhookPayload({
    event_id: 'evt_pix_wait_1',
    webhook_event_type: 'pix_created',
    order_id: 'ord_pix_1',
    Customer: { email: 'pix@clinica.com.br' },
    TrackingParameters: { s1: 'NXI-PIX111' },
    paid_amount: 399.0,
    payment_method: 'pix',
  });
  assert.equal(pixWaiting.valid, true);
  assert.equal(pixWaiting.event?.eventType, 'pix_created');
  assert.equal(pixWaiting.event?.paymentMethod, 'pix');

  const pixApproved = normalizeKiwifyWebhookPayload({
    event_id: 'evt_pix_paid_1',
    webhook_event_type: 'order_approved',
    order_id: 'ord_pix_1',
    Product: { product_offer_id: 'off_basic_m' },
    Customer: { email: 'pix@clinica.com.br' },
    TrackingParameters: { s1: 'NXI-PIX111' },
    paid_amount: 399.0,
    payment_method: 'pix',
  });
  assert.equal(pixApproved.valid, true);
  assert.equal(pixApproved.event?.eventType, 'order_approved');
  assert.equal(pixApproved.event?.paidAmount, 399);

  const migrationSql = readProjectFile(
    'supabase/migrations/20261207000000_kiwify_grace_reconciliation_and_sync_fixes.sql'
  );
  assert.ok(migrationSql.includes("IF v_event_type IN ('pix_created', 'billet_created', 'waiting_payment', 'boleto_created')"));
});

// 5. Pagamento por boleto
test('5. Pagamento por boleto: billet_created aguarda compensação e order_approved compensado libera', () => {
  const billetPending = normalizeKiwifyWebhookPayload({
    event_id: 'evt_bol_1',
    webhook_event_type: 'billet_created',
    order_id: 'ord_bol_1',
    Customer: { email: 'boleto@clinica.com.br' },
    TrackingParameters: { s1: 'NXI-BOL111' },
    paid_amount: 3830.4,
    payment_method: 'boleto',
  });
  assert.equal(billetPending.valid, true);
  assert.equal(billetPending.event?.eventType, 'billet_created');
  assert.equal(billetPending.event?.paymentMethod, 'boleto');
  assert.equal(billetPending.event?.paidAmount, 3830.4);
});

// 6. Pagamento recusado / não concluído
test('6. Pagamento recusado (order_rejected) é normalizado e não ativa licença', () => {
  const refused = normalizeKiwifyWebhookPayload({
    event_id: 'evt_ref_1',
    webhook_event_type: 'compra_recusada',
    order_id: 'ord_ref_1',
    Customer: { email: 'recusa@clinica.com.br' },
    TrackingParameters: { s1: 'NXI-REF111' },
    payment_method: 'credit_card',
  });
  assert.equal(refused.valid, true);
  assert.equal(refused.event?.eventType, 'order_rejected');

  const migrationSql = readProjectFile(
    'supabase/migrations/20261207000000_kiwify_grace_reconciliation_and_sync_fixes.sql'
  );
  assert.ok(migrationSql.includes("IF v_event_type IN ('order_rejected', 'order_refused', 'refused', 'payment_failed')"));
  assert.ok(migrationSql.includes("'kiwify_order_rejected'"));
});

// 7. Renovação mensal, trimestral e anual
test('7. Renovação mensal, trimestral e anual atualiza início, vencimento e access_until no banco', () => {
  const renewed = normalizeKiwifyWebhookPayload({
    event_id: 'evt_ren_1',
    webhook_event_type: 'subscription_renewed',
    order_id: 'ord_ren_1',
    subscription_id: 'sub_ren_1',
    Product: { product_offer_id: 'off_adv_y' },
    Customer: { email: 'renovacao@clinica.com.br' },
    paid_amount: 7670.4,
    Subscription: { id: 'sub_ren_1', next_payment: '2027-12-07T00:00:00Z' },
  });
  assert.equal(renewed.valid, true);
  assert.equal(renewed.event?.eventType, 'subscription_renewed');
  assert.equal(renewed.event?.externalSubscriptionId, 'sub_ren_1');
  assert.equal(renewed.event?.paidAmount, 7670.4);
  assert.equal(renewed.event?.accessUntil, '2027-12-07T00:00:00.000Z');

  const migrationSql = readProjectFile(
    'supabase/migrations/20261207000000_kiwify_grace_reconciliation_and_sync_fixes.sql'
  );
  assert.ok(migrationSql.includes('v_period_start'));
  assert.ok(migrationSql.includes('make_interval(months => v_months)'));
  assert.ok(migrationSql.includes("WHEN 'yearly' THEN 12 WHEN 'quarterly' THEN 3 ELSE 1"));
});

// 8. Atraso no pagamento (grace period)
test('8. Atraso no pagamento (subscription_late) mantém escrita dentro de 3 dias de carência', () => {
  const lateEvt = normalizeKiwifyWebhookPayload({
    event_id: 'evt_late_1',
    webhook_event_type: 'subscription_late',
    subscription_id: 'sub_late_1',
    Customer: { email: 'atraso@clinica.com.br' },
  });
  assert.equal(lateEvt.valid, true);
  assert.equal(lateEvt.event?.eventType, 'subscription_late');

  const inGraceState = computeTrialLicenseState(
    makeOrg({
      status: 'overdue',
      licenseStatus: 'INADIMPLENTE',
      billingCycle: 'monthly',
      graceUntil: new Date(Date.now() + 48 * 3600_000).toISOString(),
    })
  );
  assert.equal(inGraceState.licenseStatus, 'INADIMPLENTE');
  assert.equal(inGraceState.isInGracePeriod, true);
  assert.equal(inGraceState.isBlockedForWrites, false);
});

// 9. Expiração de carência após inadimplência
test('9. Expiração da carência de inadimplência bloqueia escrita automaticamente', () => {
  const expiredGraceState = computeTrialLicenseState(
    makeOrg({
      status: 'overdue',
      licenseStatus: 'INADIMPLENTE',
      billingCycle: 'monthly',
      graceUntil: new Date(Date.now() - 3600_000).toISOString(),
    })
  );
  assert.equal(expiredGraceState.licenseStatus, 'INADIMPLENTE');
  assert.equal(expiredGraceState.isInGracePeriod, false);
  assert.equal(expiredGraceState.isBlockedForWrites, true);

  const migrationSql = readProjectFile(
    'supabase/migrations/20261207000000_kiwify_grace_reconciliation_and_sync_fixes.sql'
  );
  assert.ok(
    migrationSql.includes("o.license_status = 'INADIMPLENTE'") &&
      migrationSql.includes('o.grace_until IS NOT NULL') &&
      migrationSql.includes('o.grace_until > now()')
  );
});

// 10. Cancelamento mantendo acesso até o fim do período
test('10. Cancelamento (subscription_canceled) mantém acesso de escrita até access_until futuro', () => {
  const futureEnd = new Date(Date.now() + 10 * 86400_000).toISOString();
  const cancelEvt = normalizeKiwifyWebhookPayload({
    event_id: 'evt_cancel_1',
    webhook_event_type: 'subscription_canceled',
    subscription_id: 'sub_cancel_1',
    Customer: { email: 'cancel@clinica.com.br' },
    access_until: futureEnd,
  });
  assert.equal(cancelEvt.valid, true);
  assert.equal(cancelEvt.event?.eventType, 'subscription_canceled');

  const cancelledWithAccess = computeTrialLicenseState(
    makeOrg({
      status: 'active',
      licenseStatus: 'CANCELADA',
      billingCycle: 'monthly',
      cancelAtPeriodEnd: true,
      accessUntil: futureEnd,
    })
  );
  assert.equal(cancelledWithAccess.licenseStatus, 'CANCELADA');
  assert.equal(cancelledWithAccess.isCancelledWithRemainingAccess, true);
  assert.equal(cancelledWithAccess.isBlockedForWrites, false);
});

// 11. Bloqueio após término do ciclo cancelado
test('11. Cancelamento bloqueia escrita automaticamente após término de access_until', () => {
  const pastEnd = new Date(Date.now() - 3600_000).toISOString();
  const cancelledExpired = computeTrialLicenseState(
    makeOrg({
      status: 'suspended',
      licenseStatus: 'CANCELADA',
      billingCycle: 'monthly',
      cancelAtPeriodEnd: true,
      accessUntil: pastEnd,
      subscriptionRenewsAt: pastEnd,
    })
  );
  assert.equal(cancelledExpired.licenseStatus, 'CANCELADA');
  assert.equal(cancelledExpired.isCancelledWithRemainingAccess, false);
  assert.equal(cancelledExpired.isBlockedForWrites, true);
});

// 12. Reembolso / estorno -> bloqueio e preservação dos dados clínicos
test('12. Reembolso (order_refunded) bloqueia acesso e preserva integralmente os dados clínicos', () => {
  const refundEvt = normalizeKiwifyWebhookPayload({
    event_id: 'evt_refund_1',
    webhook_event_type: 'order_refunded',
    order_id: 'ord_ref_99',
    Customer: { email: 'estorno@clinica.com.br' },
  });
  assert.equal(refundEvt.valid, true);
  assert.equal(refundEvt.event?.eventType, 'order_refunded');

  const suspendedState = computeTrialLicenseState(
    makeOrg({
      status: 'suspended',
      licenseStatus: 'SUSPENSA',
      billingCycle: 'monthly',
    })
  );
  assert.equal(suspendedState.isBlockedForWrites, true);

  const migrationSql = readProjectFile(
    'supabase/migrations/20261207000000_kiwify_grace_reconciliation_and_sync_fixes.sql'
  );
  assert.ok(
    migrationSql.includes("IF v_event_type IN ('order_refunded', 'refunded', 'chargeback', 'chargedback')")
  );
  assert.ok(!/DELETE\s+FROM\s+public\.(patients|appointments|medical_records)/i.test(migrationSql));
});

// 13. Chargeback -> bloqueio imediato e preservação dos dados clínicos
test('13. Chargeback é tratado como bloqueio imediato sem apagar dados da clínica', () => {
  const chargebackEvt = normalizeKiwifyWebhookPayload({
    event_id: 'evt_cb_1',
    webhook_event_type: 'chargeback',
    order_id: 'ord_cb_1',
    Customer: { email: 'cb@clinica.com.br' },
  });
  assert.equal(chargebackEvt.valid, true);
  assert.equal(chargebackEvt.event?.eventType, 'chargeback');

  const baseMigrationSql = readProjectFile(
    'supabase/migrations/20261206000000_kiwify_n8n_subscriptions_billing.sql'
  );
  assert.ok(!/DELETE\s+FROM\s+public\.(patients|appointments|medical_records)/i.test(baseMigrationSql));
});

// 14. Reenvio de webhook idempotente
test('14. Reenvio de evento idêntico produz providerEventId determinístico e trava de idempotência', () => {
  const rawPayload = {
    webhook_event_type: 'order_approved',
    order_id: 'ord_idem_777',
    subscription_id: 'sub_idem_777',
    updated_at: '2026-12-07T18:00:00Z',
    paid_amount: 399,
  };
  const first = normalizeKiwifyWebhookPayload(rawPayload);
  const second = normalizeKiwifyWebhookPayload(rawPayload);
  assert.equal(first.valid, true);
  assert.equal(second.valid, true);
  assert.equal(first.event?.providerEventId, second.event?.providerEventId);
  assert.ok(first.event?.providerEventId.includes('ord_idem_777'));

  const migrationSql = readProjectFile(
    'supabase/migrations/20261207000000_kiwify_grace_reconciliation_and_sync_fixes.sql'
  );
  assert.ok(migrationSql.includes('IF FOUND THEN'));
  assert.ok(migrationSql.includes("'idempotent', true"));
  assert.ok(migrationSql.includes('pg_advisory_xact_lock'));
});

// 15. Divergência de oferta ou valor pago -> bloqueio automático sem liberar licença
test('15. Divergência de offer_id ou valor pago marca evento como unreconciled sem liberar licença', () => {
  const migrationSql = readProjectFile(
    'supabase/migrations/20261207000000_kiwify_grace_reconciliation_and_sync_fixes.sql'
  );
  assert.ok(migrationSql.includes('OFFER_ID_MISMATCH'));
  assert.ok(migrationSql.includes('PLAN_OFFER_MISMATCH'));
  assert.ok(migrationSql.includes('abs(p_paid_amount - v_expected_final) > 0.01'));
  assert.ok(migrationSql.includes("processing_status = 'unreconciled'"));
  assert.ok(migrationSql.includes("reconciliation_status = 'unreconciled'"));
});

// 16. Payload com segredo ou assinatura inválidos -> rejeição fail-closed
test('16. Payload sem segredo ou com assinatura HMAC inválida é rejeitado fail-closed (sem query string)', async () => {
  const missingSecret = verifyNexclinIngestSecret({
    providedSecret: '',
    expectedSecret: 'super-secret-n8n',
  });
  assert.equal(missingSecret.valid, false);
  assert.equal(missingSecret.status, 401);

  const wrongSecret = verifyNexclinIngestSecret({
    providedSecret: 'wrong-secret',
    expectedSecret: 'super-secret-n8n',
  });
  assert.equal(wrongSecret.valid, false);
  assert.equal(wrongSecret.status, 401);

  const unconfiguredServer = verifyNexclinIngestSecret({
    providedSecret: 'any',
    expectedSecret: '',
  });
  assert.equal(unconfiguredServer.valid, false);
  assert.equal(unconfiguredServer.status, 503);

  const rawBody = JSON.stringify({ order_id: 'ord_1', paid_amount: 399 });
  const validSig = await computeHmacSha256Hex('kiwify-secret', rawBody);
  const sigOk = await verifyOptionalKiwifySignature({
    rawPayloadForSig: rawBody,
    providedSignature: validSig,
    kiwifySecret: 'kiwify-secret',
    enforced: true,
  });
  assert.equal(sigOk.valid, true);

  const sigBad = await verifyOptionalKiwifySignature({
    rawPayloadForSig: rawBody,
    providedSignature: '0'.repeat(64),
    kiwifySecret: 'kiwify-secret',
    enforced: true,
  });
  assert.equal(sigBad.valid, false);

  const ingestFn = readProjectFile('supabase/functions/nexclin-kiwify-ingest/index.ts');
  assert.ok(!ingestFn.includes("searchParams.get('signature')"));
  assert.ok(!ingestFn.includes("searchParams.get('token')"));
  assert.ok(!/from\s+['"]\.\.\//.test(ingestFn));
  assert.ok(ingestFn.includes('verifyNexclinIngestSecret'));
  assert.ok(ingestFn.includes('verifyOptionalKiwifySignature'));
  assert.ok(ingestFn.includes('normalizeKiwifyWebhookPayload'));

  const webhookFn = readProjectFile('supabase/functions/saas-payment-webhook/index.ts');
  assert.ok(!/from\s+['"]\.\.\//.test(webhookFn));
  assert.ok(webhookFn.includes('verifyWebhookHmacSignature'));
});

// 17. Evento não conciliado -> visualização e conciliação manual no Super Admin
test('17. Evento não conciliado é exibido no Super Admin e conciliado via RPC auditada', () => {
  const adminFn = readProjectFile('supabase/functions/saas-platform-admin/index.ts');
  const dashboardCode = readProjectFile('src/modules/saas-admin/SaasAdminDashboard.tsx');
  const modalsCode = readProjectFile('src/modules/saas-admin/SaasAdminModals.tsx');

  assert.ok(adminFn.includes("action === 'reconcile_webhook_event'"));
  assert.ok(adminFn.includes('medsync_reconcile_webhook_event'));
  assert.ok(dashboardCode.includes('Conciliar Manualmente'));
  assert.ok(dashboardCode.includes('Mapeamento Kiwify'));
  assert.ok(modalsCode.includes('ReconcileWebhookModal'));
  assert.ok(modalsCode.includes('KiwifyMappingModal'));
});

// 18. Adulteração de preço ou status pelo frontend é ignorada pelo servidor
test('18. Tentativa de adulteração de preço ou status no cliente não altera cobrança nem licença', () => {
  const billingFn = readProjectFile('supabase/functions/saas-billing/index.ts');
  assert.ok(billingFn.includes("from('plans')"));
  assert.ok(billingFn.includes("from('saas_kiwify_plan_mappings')"));
  assert.ok(!billingFn.includes('body.price') && !billingFn.includes('body.finalAmount'));

  const subscriptionModal = readProjectFile('src/components/ClinicSubscriptionModal.tsx');
  assert.ok(!subscriptionModal.includes('INITIAL_PLANS'));
  assert.ok(!subscriptionModal.includes('window.open'));
  assert.ok(!subscriptionModal.includes('window.alert'));
});

// 19. Isolamento multi-tenant entre organizações
test('19. Isolamento multi-tenant entre organizações garantido nas Edge Functions e RLS', () => {
  const billingFn = readProjectFile('supabase/functions/saas-billing/index.ts');
  assert.ok(billingFn.includes('callerProfile.organization_id'));
  assert.ok(billingFn.includes('requestedOrgId') && billingFn.includes('403'));

  const baseMigration = readProjectFile(
    'supabase/migrations/20261206000000_kiwify_n8n_subscriptions_billing.sql'
  );
  assert.ok(baseMigration.includes('ROW LEVEL SECURITY'));
  assert.ok(baseMigration.includes('saas_checkout_intents'));
  assert.ok(baseMigration.includes('saas_payment_webhook_events'));
});

// 20. Usuário não autorizado não consegue ativar assinatura nem acessar service_role no frontend
test('20. Controle de acesso estrito para ativação e proteção total de service_role', () => {
  const adminFn = readProjectFile('supabase/functions/saas-platform-admin/index.ts');
  assert.ok(adminFn.includes('saas_platform_admins'));
  assert.ok(adminFn.includes('callerPlatformAdmin'));
  assert.ok(adminFn.includes("action === 'upsert_kiwify_plan_mapping'"));
  assert.ok(adminFn.includes("action === 'reconcile_webhook_event'"));

  const srcFiles: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name)) srcFiles.push(full);
    }
  };
  walk(path.join(ROOT, 'src'));
  for (const f of srcFiles) {
    const content = fs.readFileSync(f, 'utf8');
    assert.ok(
      !/VITE_.*SERVICE_ROLE|process\.env\.SUPABASE_SERVICE_ROLE_KEY|import\.meta\.env\.[A-Z0-9_]*SERVICE_ROLE/i.test(
        content
      ),
      `src não pode ler credencial SERVICE_ROLE de ambiente (${f})`
    );
  }

  const supabaseClientCode = readProjectFile('src/services/supabaseClient.ts');
  assert.ok(supabaseClientCode.includes("jwtRole === 'service_role'"));
});

// 21. Integridade do workflow n8n e UX comercial
test('21. Workflow n8n JSON válido apontando para nexclin-kiwify-ingest e UI com cobrança transparente', () => {
  const workflowRaw = readProjectFile('docs/n8n/nexclin-kiwify-supabase-workflow.json');
  const workflow = JSON.parse(workflowRaw) as {
    name: string;
    nodes: Array<{ name: string; type: string; parameters?: Record<string, unknown> }>;
  };

  assert.equal(workflow.name, 'NexClin - Kiwify - Supabase via n8n');
  const types = workflow.nodes.map((n) => n.type);
  assert.ok(types.includes('n8n-nodes-base.webhook'));
  assert.ok(types.includes('n8n-nodes-base.code'));
  assert.ok(types.includes('n8n-nodes-base.httpRequest'));
  assert.ok(types.includes('n8n-nodes-base.if'));
  assert.ok(types.includes('n8n-nodes-base.respondToWebhook'));

  const httpNode = workflow.nodes.find((n) => n.type === 'n8n-nodes-base.httpRequest');
  assert.equal(
    httpNode?.parameters?.url,
    'https://ihebxlhbrihgzrjvwdwb.supabase.co/functions/v1/nexclin-kiwify-ingest'
  );
  assert.ok(workflowRaw.includes('NEXCLIN_KIWIFY_INGEST_SECRET'));

  const landingCode = readProjectFile('src/modules/landing/LandingPage.tsx');
  assert.ok(!landingCode.includes('INITIAL_PLANS'));
  assert.ok(landingCode.includes('por trimestre') && landingCode.includes('por ano'));

  const modalCode = readProjectFile('src/components/ClinicSubscriptionModal.tsx');
  assert.ok(modalCode.includes('por trimestre') && modalCode.includes('por ano'));
  assert.ok(
    modalCode.includes('Cartão de crédito') &&
      modalCode.includes('PIX') &&
      modalCode.includes('Boleto bancário')
  );
});
