// Supabase Edge Function: saas-billing
// Operações autenticadas da própria clínica: status da licença/trial, onboarding (7 etapas) e checkout/fatura.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.8';

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function roundMoney(v: number): number {
  return Math.round((Math.max(0, Number(v) || 0) + Number.EPSILON) * 100) / 100;
}

function buildTrackedKiwifyCheckoutUrl(params: {
  baseUrl: string;
  intentToken: string;
  referenceCode: string;
  customerEmail?: string | null;
}): string | null {
  const cleanBase = params.baseUrl.trim();
  if (!cleanBase) return null;
  try {
    const parsed = new URL(cleanBase);
    if (parsed.protocol !== 'https:') {
      return null;
    }
    parsed.searchParams.set('s1', params.intentToken);
    parsed.searchParams.set('sck', params.referenceCode);
    parsed.searchParams.set('src', 'nexclin');
    if (params.customerEmail && params.customerEmail.trim()) {
      parsed.searchParams.set('email', params.customerEmail.trim().toLowerCase());
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Método não permitido.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: 'Configuração do servidor incompleta.' }, 500);
  }

  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Autenticação obrigatória.' }, 401);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const {
    data: { user: authUser },
    error: authErr,
  } = await userClient.auth.getUser();

  if (authErr || !authUser) {
    return jsonResponse({ error: 'Sessão inválida ou expirada.' }, 401);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Corpo JSON inválido.' }, 400);
  }

  const requestedOrgId = body.organizationId ? String(body.organizationId).trim() : null;

  const { data: callerProfiles, error: profileErr } = await adminClient
    .from('user_profiles')
    .select('id, user_id, organization_id, full_name, email, role_code, is_active')
    .eq('user_id', authUser.id)
    .eq('is_active', true);

  if (profileErr || !callerProfiles || callerProfiles.length === 0) {
    return jsonResponse({ error: 'Perfil de usuário inativo ou não encontrado.' }, 403);
  }

  const clinicProfiles = callerProfiles.filter((p) => Boolean(p.organization_id));
  let callerProfile = requestedOrgId
    ? clinicProfiles.find((p) => String(p.organization_id) === requestedOrgId)
    : undefined;

  if (!callerProfile && !requestedOrgId) {
    const { data: activeSelection } = await adminClient
      .from('user_active_organizations')
      .select('organization_id')
      .eq('user_id', authUser.id)
      .maybeSingle();

    if (activeSelection?.organization_id) {
      callerProfile = clinicProfiles.find(
        (p) => String(p.organization_id) === String(activeSelection.organization_id)
      );
    }

    if (!callerProfile && clinicProfiles.length === 1) {
      callerProfile = clinicProfiles[0];
    }
  }

  if (!callerProfile || !callerProfile.is_active || !callerProfile.organization_id) {
    return jsonResponse(
      { error: 'Nenhuma clínica autorizada selecionada para esta conta.' },
      403
    );
  }

  const action = String(body.action || '');
  const orgId = String(callerProfile.organization_id);

  // Sincroniza eventuais trials vencidos no servidor antes de responder
  await adminClient.rpc('medsync_sync_expired_trials');

  if (action === 'get_org_billing_status') {
    await adminClient
      .from('organizations')
      .update({ last_accessed_at: new Date().toISOString() })
      .eq('id', orgId);

    const [orgRes, subRes, invRes, intentsRes, mappingsRes] = await Promise.all([
      adminClient.from('organizations').select('*').eq('id', orgId).single(),
      adminClient.from('saas_subscriptions').select('*').eq('organization_id', orgId).maybeSingle(),
      adminClient
        .from('saas_invoices')
        .select('*')
        .eq('organization_id', orgId)
        .order('created_at', { ascending: false })
        .limit(20),
      adminClient
        .from('saas_checkout_intents')
        .select('*')
        .eq('organization_id', orgId)
        .order('created_at', { ascending: false })
        .limit(10),
      adminClient
        .from('saas_kiwify_plan_mappings')
        .select('plan_id, billing_cycle, is_active, expected_amount, kiwify_checkout_url'),
    ]);

    if (orgRes.error) {
      return jsonResponse({ error: orgRes.error.message }, 500);
    }

    let planData: Record<string, unknown> | null = null;
    if (orgRes.data?.plan_id) {
      const { data: planRow } = await adminClient
        .from('plans')
        .select('*')
        .eq('id', orgRes.data.plan_id)
        .maybeSingle();
      planData = planRow || null;
    }

    const activeKiwifyOfferStatus = (mappingsRes.data || []).map((m) => ({
      planId: String(m.plan_id),
      billingCycle: String(m.billing_cycle),
      isActive: Boolean(m.is_active),
      expectedAmount: roundMoney(Number(m.expected_amount || 0)),
      hasCheckoutUrl: Boolean(m.is_active && m.kiwify_checkout_url && String(m.kiwify_checkout_url).startsWith('https://')),
    }));

    return jsonResponse({
      success: true,
      organization: orgRes.data,
      plan: planData,
      subscription: subRes.data || null,
      invoices: invRes.data || [],
      checkoutIntents: intentsRes.data || [],
      kiwifyOfferAvailability: activeKiwifyOfferStatus,
    });
  }

  if (action === 'update_onboarding_progress') {
    if (!['clinic_admin', 'super_admin', 'branch_admin'].includes(String(callerProfile.role_code))) {
      return jsonResponse({ error: 'Permissão insuficiente para atualizar o assistente inicial.' }, 403);
    }

    const completedSteps = Array.isArray(body.completedSteps)
      ? body.completedSteps.map((s) => String(s))
      : [];
    const skipped = Boolean(body.skipped);
    const currentStep = Math.max(1, Math.min(7, Number(body.currentStep || 1)));
    const onboardingCompleted =
      Boolean(body.onboardingCompleted ?? body.completed) || completedSteps.length >= 7;

    const progressPayload = {
      completedSteps,
      skipped,
      currentStep,
      updatedAt: new Date().toISOString(),
    };

    const { data: updatedOrg, error: updateErr } = await adminClient
      .from('organizations')
      .update({
        onboarding_progress: progressPayload,
        onboarding_completed: onboardingCompleted,
        updated_at: new Date().toISOString(),
      })
      .eq('id', orgId)
      .select()
      .single();

    if (updateErr) {
      return jsonResponse({ error: updateErr.message }, 500);
    }

    return jsonResponse({
      success: true,
      organization: updatedOrg,
    });
  }

  if (action === 'create_checkout_session') {
    if (!['clinic_admin', 'super_admin'].includes(String(callerProfile.role_code))) {
      return jsonResponse(
        { error: 'Apenas o administrador da clínica pode iniciar a contratação de planos.' },
        403
      );
    }

    const planCode = String(body.planCode || '').trim().toLowerCase();
    const billingCycle = String(body.billingCycle || 'monthly').trim().toLowerCase();
    const rawPaymentMethod = String(body.paymentMethod || 'credit_card').trim().toLowerCase();
    const preferredPaymentMethod = ['credit_card', 'pix', 'boleto'].includes(rawPaymentMethod)
      ? rawPaymentMethod
      : 'credit_card';

    if (!planCode || planCode === 'trial') {
      return jsonResponse({ error: 'Selecione um plano pago válido para contratação.' }, 400);
    }
    if (!['monthly', 'quarterly', 'yearly'].includes(billingCycle)) {
      return jsonResponse({ error: 'Ciclo de cobrança inválido.' }, 400);
    }

    const { data: planRow, error: planErr } = await adminClient
      .from('plans')
      .select('*')
      .eq('code', planCode)
      .eq('is_active', true)
      .maybeSingle();

    if (planErr || !planRow || Number(planRow.price_monthly || 0) <= 0) {
      return jsonResponse({ error: 'Plano selecionado não encontrado ou indisponível.' }, 404);
    }

    // Cálculo estrito no servidor via função SQL canônica (nunca confia em preço enviado pelo navegador)
    const unitMonthly = roundMoney(Number(planRow.price_monthly || 0));
    const qDiscount = Math.max(0, Math.min(95, Number(planRow.quarterly_discount_percent ?? 10)));
    const yDiscount = Math.max(0, Math.min(95, Number(planRow.yearly_discount_percent ?? 20)));

    const { data: sqlPricingRows, error: pricingErr } = await adminClient.rpc(
      'medsync_compute_plan_pricing',
      {
        p_price_monthly: unitMonthly,
        p_quarterly_discount: qDiscount,
        p_yearly_discount: yDiscount,
        p_cycle: billingCycle,
      }
    );

    if (pricingErr || !Array.isArray(sqlPricingRows) || sqlPricingRows.length === 0) {
      return jsonResponse({ error: 'Falha ao calcular valor oficial do plano no servidor.' }, 500);
    }

    const sqlPricing = sqlPricingRows[0] as Record<string, unknown>;
    const grossAmount = roundMoney(Number(sqlPricing.gross_amount ?? unitMonthly));
    const discountPercent = roundMoney(Number(sqlPricing.discount_percent ?? 0));
    const finalAmount = roundMoney(Number(sqlPricing.final_amount ?? unitMonthly));

    if (finalAmount <= 0) {
      return jsonResponse({ error: 'Valor calculado para o plano pago é inválido.' }, 400);
    }

    // Busca mapeamento oficial Kiwify por (plan_id, billing_cycle)
    const { data: mappingRow } = await adminClient
      .from('saas_kiwify_plan_mappings')
      .select('*')
      .eq('plan_id', planRow.id)
      .eq('billing_cycle', billingCycle)
      .maybeSingle();

    const intentToken = `NXI-${orgId.slice(0, 8).toUpperCase()}-${crypto.randomUUID().slice(0, 12).toUpperCase()}`;
    const referenceCode = `NEX-${orgId.slice(0, 8).toUpperCase()}-${Date.now()}`;
    const dueDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    const intentExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    const mappingCheckoutBase =
      mappingRow?.is_active && mappingRow?.kiwify_checkout_url
        ? String(mappingRow.kiwify_checkout_url).trim()
        : '';
    const envFallbackBase = (Deno.env.get('KIWIFY_CHECKOUT_BASE_URL') || '').trim();
    const resolvedBaseUrl = mappingCheckoutBase || envFallbackBase;

    const checkoutUrl = resolvedBaseUrl
      ? buildTrackedKiwifyCheckoutUrl({
          baseUrl: resolvedBaseUrl,
          intentToken,
          referenceCode,
          customerEmail: callerProfile.email ? String(callerProfile.email) : authUser.email,
        })
      : null;

    const { data: subRow } = await adminClient
      .from('saas_subscriptions')
      .select('id')
      .eq('organization_id', orgId)
      .maybeSingle();

    // 1. Registrar intenção de checkout rastreável (saas_checkout_intents)
    const { data: intentRow, error: intentErr } = await adminClient
      .from('saas_checkout_intents')
      .insert({
        organization_id: orgId,
        requested_by_profile_id: callerProfile.id,
        requested_by_email: String(callerProfile.email || authUser.email || '').toLowerCase(),
        plan_id: planRow.id,
        billing_cycle: billingCycle,
        intent_token: intentToken,
        reference_code: referenceCode,
        expected_gross_amount: grossAmount,
        expected_discount_percent: discountPercent,
        expected_amount: finalAmount,
        currency: 'BRL',
        kiwify_product_id: mappingRow?.kiwify_product_id || null,
        kiwify_offer_id: mappingRow?.kiwify_offer_id || null,
        checkout_url: checkoutUrl,
        status: 'pending',
        expires_at: intentExpiresAt,
        metadata: {
          plan_code: planCode,
          plan_name: planRow.name,
          preferred_payment_method: preferredPaymentMethod,
          mapping_active: Boolean(mappingRow?.is_active),
        },
      })
      .select()
      .single();

    if (intentErr || !intentRow) {
      return jsonResponse(
        { error: intentErr?.message || 'Falha ao registrar intenção de contratação no servidor.' },
        500
      );
    }

    // 2. Registrar fatura pendente vinculada ao intent (jamais ativa a licença antes do webhook)
    const { data: invoice, error: invErr } = await adminClient
      .from('saas_invoices')
      .insert({
        organization_id: orgId,
        subscription_id: subRow?.id || null,
        checkout_intent_id: intentRow.id,
        plan_id: planRow.id,
        billing_cycle: billingCycle,
        reference_code: referenceCode,
        gross_amount: grossAmount,
        discount_percent: discountPercent,
        final_amount: finalAmount,
        currency: 'BRL',
        status: 'pending',
        payment_method: preferredPaymentMethod,
        payment_provider: checkoutUrl ? 'kiwify' : 'pending_gateway',
        kiwify_product_id: mappingRow?.kiwify_product_id || null,
        kiwify_offer_id: mappingRow?.kiwify_offer_id || null,
        external_checkout_url: checkoutUrl,
        due_date: dueDate,
        metadata: {
          plan_code: planCode,
          plan_name: planRow.name,
          intent_token: intentToken,
          preferred_payment_method: preferredPaymentMethod,
          requested_by_profile_id: callerProfile.id,
          requested_by_email: callerProfile.email,
        },
      })
      .select()
      .single();

    if (invErr || !invoice) {
      return jsonResponse({ error: invErr?.message || 'Erro ao registrar cobrança pendente.' }, 500);
    }

    await adminClient
      .from('saas_checkout_intents')
      .update({ invoice_id: invoice.id, updated_at: new Date().toISOString() })
      .eq('id', intentRow.id);

    // Se a organização já estava expirada/inadimplente, sinaliza PAGAMENTO_PENDENTE sem liberar escrita prematura
    const { data: currentOrg } = await adminClient
      .from('organizations')
      .select('license_status')
      .eq('id', orgId)
      .single();

    if (currentOrg?.license_status === 'TESTE_EXPIRADO' || currentOrg?.license_status === 'INADIMPLENTE') {
      await adminClient
        .from('organizations')
        .update({
          license_status: 'PAGAMENTO_PENDENTE',
          plan_id: planRow.id,
          billing_cycle: billingCycle,
          status_reason: `Checkout iniciado (${referenceCode} · ${intentToken}). Aguardando confirmação automática via Kiwify.`,
          updated_at: new Date().toISOString(),
        })
        .eq('id', orgId);

      await adminClient
        .from('saas_subscriptions')
        .update({
          plan_id: planRow.id,
          billing_cycle: billingCycle,
          license_status: 'PAGAMENTO_PENDENTE',
          unit_monthly_price: unitMonthly,
          discount_percent: discountPercent,
          final_cycle_amount: finalAmount,
          payment_provider: checkoutUrl ? 'kiwify' : 'pending_gateway',
          kiwify_product_id: mappingRow?.kiwify_product_id || null,
          kiwify_offer_id: mappingRow?.kiwify_offer_id || null,
          updated_by: callerProfile.id,
          updated_at: new Date().toISOString(),
        })
        .eq('organization_id', orgId);
    }

    await adminClient.from('saas_audit_logs').insert({
      actor_user_id: authUser.id,
      actor_profile_id: callerProfile.id,
      actor_email: callerProfile.email,
      actor_role: callerProfile.role_code,
      target_organization_id: orgId,
      action: 'checkout_initiated',
      entity: 'saas_checkout_intents',
      entity_id: intentRow.id,
      reason: `Solicitação de assinatura ${planRow.name} (${billingCycle}) · ${preferredPaymentMethod}.`,
      new_state: {
        intent_token: intentToken,
        reference_code: referenceCode,
        invoice_id: invoice.id,
        plan_code: planCode,
        billing_cycle: billingCycle,
        payment_method: preferredPaymentMethod,
        final_amount: finalAmount,
        gateway_configured: Boolean(checkoutUrl),
        status: 'pending',
      },
    });

    return jsonResponse({
      success: true,
      invoice,
      intent: { ...intentRow, invoice_id: invoice.id },
      mappingConfigured: Boolean(mappingRow?.is_active && mappingRow?.kiwify_checkout_url),
      gatewayConfigured: Boolean(checkoutUrl),
      checkoutUrl,
      pricing: {
        grossAmount,
        discountPercent,
        finalAmount,
      },
      message: checkoutUrl
        ? 'Intenção registrada e link oficial da Kiwify gerado. Sua licença será liberada automaticamente após confirmação do pagamento.'
        : 'Intenção e fatura pendente registradas. O link de checkout Kiwify para este plano/ciclo ainda não foi ativado no painel Super Admin.',
    });
  }

  return jsonResponse({ error: `Ação desconhecida: ${action}` }, 400);
});
