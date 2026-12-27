import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { requirePermission, requireTenant } from '../auth/middleware.js';
import { createSaasSubscriptionCheckout, getSystemAdapterCatalog } from '../../integrations/adapters/index.js';

export const subscriptionsRouter = Router();
subscriptionsRouter.use(requireTenant);

function detectActiveBillingProvider(): 'stripe' | 'mercadopago' | 'asaas' | null {
  if (process.env.STRIPE_SECRET_KEY?.trim()) return 'stripe';
  if (process.env.MERCADOPAGO_ACCESS_TOKEN?.trim()) return 'mercadopago';
  if (process.env.ASAAS_API_KEY?.trim()) return 'asaas';
  return null;
}

subscriptionsRouter.get('/subscription', requirePermission('settings.manage'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const activeProvider = detectActiveBillingProvider();
    const paymentAdapter = getSystemAdapterCatalog().find((a) => a.key === 'payment_gateway') ?? null;

    const data = await db.withSystemTx(async (tx) => {
      const subscription = (
        await tx.query<any>(
          `SELECT s.*,
                  p.name AS plan_name,
                  p.slug AS plan_slug,
                  p.description AS plan_description,
                  p.price_monthly_cents,
                  p.price_yearly_cents,
                  p.billing_interval,
                  p.features,
                  p.includes_ai,
                  p.includes_marketing,
                  p.includes_integrations,
                  p.max_locations,
                  p.max_staff,
                  p.is_recommended,
                  p.trial_days,
                  p.badge_label,
                  GREATEST(0, CEIL(EXTRACT(EPOCH FROM (COALESCE(s.trial_ends_at, s.current_period_end) - now())) / 86400.0))::int AS days_remaining
             FROM public.subscriptions s
             JOIN public.plans p ON p.id = s.plan_id
            WHERE s.tenant_id = $1 LIMIT 1`,
          [tenantId]
        )
      ).rows[0] ?? null;

      const plans = (
        await tx.query('SELECT * FROM public.plans WHERE is_public = true ORDER BY sort_order ASC')
      ).rows;

      const invoices = (
        await tx.query(
          'SELECT * FROM public.subscription_invoices WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 24',
          [tenantId]
        )
      ).rows;

      const flags = (
        await tx.query(
          `SELECT key, enabled, scope, description FROM public.feature_flags
            WHERE scope = 'global' OR (scope = 'tenant' AND scope_id = $1)`,
          [tenantId]
        )
      ).rows;

      return {
        subscription,
        plans,
        invoices,
        flags,
        billingProviderConnected: Boolean(activeProvider),
        activeBillingProvider: activeProvider,
        paymentAdapter,
      };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

subscriptionsRouter.post('/subscription/change-plan', requirePermission('settings.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        planSlug: z.string(),
        billingCycle: z.enum(['monthly', 'yearly']).optional(),
        paymentMethod: z.enum(['credit_card']).default('credit_card'),
      })
      .parse(req.body);

    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const userEmail = req.auth!.email;
    const originUrl = `${req.protocol}://${req.get('host') || 'localhost:3000'}`;

    const planInfo = await db.withSystemTx(async (tx) => {
      const plan = (await tx.query<any>('SELECT * FROM public.plans WHERE slug = $1 LIMIT 1', [body.planSlug])).rows[0];
      const rest = (await tx.query<any>('SELECT id, name FROM public.restaurants WHERE id = $1 LIMIT 1', [tenantId])).rows[0];
      return { plan, rest };
    });

    if (!planInfo.plan) {
      res.status(404).json({ error: 'Plano não encontrado.' });
      return;
    }

    const plan = planInfo.plan;
    const isFreePlan = plan.slug === 'free' || (plan.price_monthly_cents === 0 && plan.price_yearly_cents === 0);
    const effectiveCycle: 'monthly' | 'yearly' =
      plan.slug === 'pro-anual' || plan.billing_interval === 'yearly'
        ? 'yearly'
        : body.billingCycle ?? 'monthly';

    // Cálculo estritamente no backend em centavos inteiros:
    // Mensal recorrente: 8990 (R$ 89,90/mês) | Anual antecipado: 83880 (R$ 838,80/ano = 12 x R$ 69,90)
    const amountCents = isFreePlan
      ? 0
      : effectiveCycle === 'yearly'
        ? Number(plan.price_yearly_cents)
        : Number(plan.price_monthly_cents);

    if (isFreePlan) {
      const freeResult = await db.withSystemTx(async (tx) => {
        const sub = (
          await tx.query<any>(
            `INSERT INTO public.subscriptions (
               tenant_id, plan_id, status, billing_cycle, provider, payment_method,
               trial_ends_at, current_period_start, current_period_end
             )
             VALUES ($1, $2, 'trial', 'monthly', 'free_trial', 'credit_card', now() + interval '2 months', now(), now() + interval '2 months')
             ON CONFLICT (tenant_id) DO UPDATE
               SET plan_id = EXCLUDED.plan_id,
                   status = 'trial',
                   billing_cycle = 'monthly',
                   trial_ends_at = COALESCE(public.subscriptions.trial_ends_at, now() + interval '2 months'),
                   current_period_end = COALESCE(public.subscriptions.trial_ends_at, now() + interval '2 months'),
                   provider_checkout_url = NULL,
                   updated_at = now()
             RETURNING *`,
            [tenantId, plan.id]
          )
        ).rows[0];

        await tx.query(
          `INSERT INTO public.audit_logs (tenant_id, actor_user_id, actor_role, action, entity_type, entity_id, metadata)
           VALUES ($1, $2, $3, 'subscription.select_free', 'subscription', $4, $5)`,
          [tenantId, userId, req.auth!.activeRoleSlug, sub.id, JSON.stringify({ planSlug: plan.slug, trialMonths: 2 })]
        );

        return {
          subscription: sub,
          checkoutUrl: null,
          sandboxNotice: false,
          freeTrialActivated: true,
          honestNotice: 'Período gratuito de 2 meses ativo. Nenhuma cobrança foi realizada.',
        };
      });

      res.json(freeResult);
      return;
    }

    const checkout = await createSaasSubscriptionCheckout({
      tenantId,
      restaurantName: planInfo.rest?.name || 'Restaurante PedeAí',
      customerEmail: userEmail,
      planSlug: plan.slug,
      planName: plan.name,
      billingCycle: effectiveCycle,
      amountCents,
      originUrl,
    });

    if (checkout.adapterStatus !== 'connected_live') {
      // Em ambiente local de testes sem gateway configurado, libera o Plano Pro ativo para teste
      const testResult = await db.withSystemTx(async (tx) => {
        const sub = (
          await tx.query<any>(
            `INSERT INTO public.subscriptions (
               tenant_id, plan_id, status, billing_cycle, provider, payment_method
             )
             VALUES ($1, $2, 'active', $3, 'sandbox_local', $4)
             ON CONFLICT (tenant_id) DO UPDATE
               SET plan_id = EXCLUDED.plan_id,
                   billing_cycle = EXCLUDED.billing_cycle,
                   status = 'active',
                   provider = 'sandbox_local',
                   payment_method = EXCLUDED.payment_method,
                   updated_at = now()
             RETURNING *`,
            [tenantId, plan.id, effectiveCycle, body.paymentMethod]
          )
        ).rows[0];
        return {
          subscription: sub,
          amountCents,
          billingCycle: effectiveCycle,
          paymentMethod: body.paymentMethod,
          provider: 'sandbox_local',
          checkoutUrl: null,
          sandboxNotice: true,
          honestNotice: `${plan.name} liberado para teste local (sem cobrança real).`,
        };
      });
      res.json(testResult);
      return;
    }

    const result = await db.withSystemTx(async (tx) => {
      const sub = (
        await tx.query<any>(
          `INSERT INTO public.subscriptions (
             tenant_id, plan_id, status, billing_cycle, provider, provider_subscription_id,
             payment_method, provider_checkout_url
           )
           VALUES ($1, $2, 'pending', $3, $4, $5, $6, $7)
           ON CONFLICT (tenant_id) DO UPDATE
             SET plan_id = EXCLUDED.plan_id,
                 billing_cycle = EXCLUDED.billing_cycle,
                 status = 'pending',
                 provider = EXCLUDED.provider,
                 provider_subscription_id = COALESCE(EXCLUDED.provider_subscription_id, public.subscriptions.provider_subscription_id),
                 payment_method = EXCLUDED.payment_method,
                 provider_checkout_url = EXCLUDED.provider_checkout_url,
                 updated_at = now()
           RETURNING *`,
          [
            tenantId,
            plan.id,
            effectiveCycle,
            checkout.providerName,
            checkout.providerReferenceId,
            body.paymentMethod,
            checkout.checkoutUrl,
          ]
        )
      ).rows[0];

      const invoiceDescription =
        effectiveCycle === 'yearly'
          ? `${plan.name} — Cartão de crédito · Cobrança anual antecipada (R$ 838,80/ano · equiv. R$ 69,90/mês)`
          : `${plan.name} — Cartão de crédito · Cobrança recorrente mensal (R$ 89,90/mês)`;

      await tx.query(
        `INSERT INTO public.subscription_invoices (
           tenant_id, subscription_id, amount_cents, status, provider, provider_invoice_id,
           due_date, description, billing_cycle, payment_method, checkout_url
         )
         VALUES ($1, $2, $3, $4, $5, $6, current_date + 3, $7, $8, $9, $10)`,
        [
          tenantId,
          sub.id,
          amountCents,
          checkout.invoiceStatus,
          checkout.providerName,
          checkout.providerReferenceId,
          invoiceDescription,
          effectiveCycle,
          body.paymentMethod,
          checkout.checkoutUrl,
        ]
      );

      await tx.query(
        `INSERT INTO public.audit_logs (tenant_id, actor_user_id, actor_role, action, entity_type, entity_id, metadata)
         VALUES ($1, $2, $3, 'subscription.checkout_requested', 'subscription', $4, $5)`,
        [
          tenantId,
          userId,
          req.auth!.activeRoleSlug,
          sub.id,
          JSON.stringify({
            planSlug: plan.slug,
            billingCycle: effectiveCycle,
            amountCents,
            paymentMethod: body.paymentMethod,
            provider: checkout.providerName,
            invoiceStatus: checkout.invoiceStatus,
          }),
        ]
      );

      return {
        subscription: sub,
        amountCents,
        billingCycle: effectiveCycle,
        paymentMethod: body.paymentMethod,
        provider: checkout.providerName,
        checkoutUrl: checkout.checkoutUrl,
        sandboxNotice: checkout.adapterStatus !== 'connected_live',
        honestNotice: checkout.honestNotice,
      };
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Abrir ticket de suporte para a plataforma PedeAí
subscriptionsRouter.post('/support/tickets', async (req, res, next) => {
  try {
    const body = z
      .object({
        subject: z.string().min(4).max(120),
        description: z.string().min(10).max(2000),
        priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const ticket = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return (
        await tx.query(
          `INSERT INTO public.support_tickets (tenant_id, created_by, subject, description, priority)
           VALUES ($1,$2,$3,$4,$5) RETURNING *`,
          [tenantId, userId, body.subject, body.description, body.priority]
        )
      ).rows[0];
    });
    res.status(201).json({ ticket });
  } catch (err) {
    next(err);
  }
});
