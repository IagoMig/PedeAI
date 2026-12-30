import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { requireSuperAdmin } from '../auth/middleware.js';
import { getSystemAdapterCatalog } from '../../integrations/adapters/index.js';

export const superAdminRouter = Router();
superAdminRouter.use(requireSuperAdmin);

// 1. DASHBOARD EXECUTIVO GLOBAL DO SAAS PEDI (100% SQL REAL)
superAdminRouter.get('/dashboard', async (req, res, next) => {
  try {
    const adminId = req.auth!.userId;
    const data = await db.withPlatformAdminTx(adminId, async (tx) => {
      const kpiRow = (
        await tx.query<any>(
          `SELECT
             COUNT(r.id)::int AS total_restaurants,
             COUNT(r.id) FILTER (
               WHERE COALESCE(r.platform_status, 'active') = 'active'
                 AND COALESCE(s.status, 'trial') NOT IN ('cancelled', 'suspended')
             )::int AS active_restaurants,
             COUNT(r.id) FILTER (
               WHERE s.status = 'trial'
                 AND (s.trial_ends_at IS NULL OR s.trial_ends_at > now())
                 AND COALESCE(r.platform_status, 'active') = 'active'
             )::int AS trial_restaurants,
             COUNT(r.id) FILTER (
               WHERE s.status IN ('trial', 'expired')
                 AND s.trial_ends_at IS NOT NULL
                 AND s.trial_ends_at <= now()
             )::int AS expired_trials,
             COUNT(r.id) FILTER (
               WHERE s.status = 'active'
                 AND p.slug IN ('pro', 'pro-anual')
                 AND COALESCE(r.platform_status, 'active') = 'active'
             )::int AS pro_restaurants,
             COUNT(r.id) FILTER (
               WHERE s.status = 'past_due'
                  OR EXISTS (
                    SELECT 1 FROM public.subscription_invoices si
                     WHERE si.tenant_id = r.id AND si.status = 'overdue'
                  )
             )::int AS overdue_restaurants,
             COUNT(r.id) FILTER (
               WHERE COALESCE(r.platform_status, 'active') = 'suspended'
                  OR s.status = 'suspended'
             )::int AS suspended_restaurants,
             COUNT(r.id) FILTER (
               WHERE r.created_at >= date_trunc('month', now())
             )::int AS new_month,
             COUNT(r.id) FILTER (
               WHERE s.cancelled_at >= date_trunc('month', now())
             )::int AS cancellations_month,
             COALESCE(SUM(
               CASE
                 WHEN s.status = 'active'
                  AND COALESCE(r.platform_status, 'active') = 'active'
                  AND COALESCE(r.is_demo, false) = false
                  AND p.price_monthly_cents > 0
                 THEN
                   CASE
                     WHEN s.billing_cycle = 'yearly' OR p.billing_interval = 'yearly'
                       THEN ROUND(p.price_yearly_cents / 12.0)::int
                     ELSE p.price_monthly_cents
                   END
                 ELSE 0
               END
             ), 0)::int AS mrr_cents,
             COUNT(r.id) FILTER (WHERE COALESCE(r.is_demo, false) = false)::int AS non_demo_total,
             COUNT(r.id) FILTER (
               WHERE COALESCE(r.is_demo, false) = false
                 AND s.status = 'active'
                 AND p.price_monthly_cents > 0
             )::int AS non_demo_paid
           FROM public.restaurants r
           LEFT JOIN public.subscriptions s ON s.tenant_id = r.id
           LEFT JOIN public.plans p ON p.id = s.plan_id`
        )
      ).rows[0];

      const revRow = (
        await tx.query<any>(
          `SELECT
             COALESCE(SUM(amount_cents) FILTER (
               WHERE status = 'paid' AND COALESCE(paid_at, created_at) >= date_trunc('month', now())
             ), 0)::int AS received_month_cents,
             COALESCE(SUM(amount_cents) FILTER (
               WHERE status = 'paid' AND COALESCE(paid_at, created_at) >= date_trunc('year', now())
             ), 0)::int AS received_year_cents
           FROM public.subscription_invoices`
        )
      ).rows[0];

      // Séries mensais reais dos últimos 6 meses
      const signupsSeries = (
        await tx.query<any>(
          `WITH months AS (
             SELECT generate_series(
               date_trunc('month', now()) - interval '5 months',
               date_trunc('month', now()),
               interval '1 month'
             ) AS m
           )
           SELECT
             to_char(months.m, 'MM/YY') AS label,
             COUNT(r.id)::int AS value
           FROM months
           LEFT JOIN public.restaurants r
             ON date_trunc('month', r.created_at) = months.m
           GROUP BY months.m
           ORDER BY months.m ASC`
        )
      ).rows;

      const revenueSeries = (
        await tx.query<any>(
          `WITH months AS (
             SELECT generate_series(
               date_trunc('month', now()) - interval '5 months',
               date_trunc('month', now()),
               interval '1 month'
             ) AS m
           )
           SELECT
             to_char(months.m, 'MM/YY') AS label,
             COALESCE(SUM(si.amount_cents), 0)::int AS value
           FROM months
           LEFT JOIN public.subscription_invoices si
             ON si.status = 'paid'
            AND date_trunc('month', COALESCE(si.paid_at, si.created_at)) = months.m
           GROUP BY months.m
           ORDER BY months.m ASC`
        )
      ).rows;

      const conversionsSeries = (
        await tx.query<any>(
          `WITH months AS (
             SELECT generate_series(
               date_trunc('month', now()) - interval '5 months',
               date_trunc('month', now()),
               interval '1 month'
             ) AS m
           )
           SELECT
             to_char(months.m, 'MM/YY') AS label,
             COUNT(se.id)::int AS value
           FROM months
           LEFT JOIN public.subscription_events se
             ON se.event_type IN ('trial.converted_pro', 'subscription.activated')
            AND date_trunc('month', se.created_at) = months.m
           GROUP BY months.m
           ORDER BY months.m ASC`
        )
      ).rows;

      const cancellationsSeries = (
        await tx.query<any>(
          `WITH months AS (
             SELECT generate_series(
               date_trunc('month', now()) - interval '5 months',
               date_trunc('month', now()),
               interval '1 month'
             ) AS m
           )
           SELECT
             to_char(months.m, 'MM/YY') AS label,
             COUNT(s.id)::int AS value
           FROM months
           LEFT JOIN public.subscriptions s
             ON s.cancelled_at IS NOT NULL
            AND date_trunc('month', s.cancelled_at) = months.m
           GROUP BY months.m
           ORDER BY months.m ASC`
        )
      ).rows;

      const planDistribution = (
        await tx.query<any>(
          `SELECT
             COALESCE(p.slug, 'sem-plano') AS key,
             COALESCE(p.name, 'Sem plano') AS label,
             COUNT(r.id)::int AS value
           FROM public.restaurants r
           LEFT JOIN public.subscriptions s ON s.tenant_id = r.id
           LEFT JOIN public.plans p ON p.id = s.plan_id
           GROUP BY p.slug, p.name, p.sort_order
           ORDER BY COALESCE(p.sort_order, 99) ASC`
        )
      ).rows;

      const mrrCents = Number(kpiRow.mrr_cents || 0);
      const nonDemoTotal = Number(kpiRow.non_demo_total || 0);
      const nonDemoPaid = Number(kpiRow.non_demo_paid || 0);
      const conversionRate =
        nonDemoTotal > 0 ? Math.round((nonDemoPaid / nonDemoTotal) * 1000) / 10 : 0;

      return {
        metrics: {
          totalRestaurants: Number(kpiRow.total_restaurants || 0),
          activeRestaurants: Number(kpiRow.active_restaurants || 0),
          trialRestaurants: Number(kpiRow.trial_restaurants || 0),
          expiredTrials: Number(kpiRow.expired_trials || 0),
          proRestaurants: Number(kpiRow.pro_restaurants || 0),
          overdueRestaurants: Number(kpiRow.overdue_restaurants || 0),
          suspendedRestaurants: Number(kpiRow.suspended_restaurants || 0),
          newRestaurantsMonth: Number(kpiRow.new_month || 0),
          cancellationsMonth: Number(kpiRow.cancellations_month || 0),
          mrrCents,
          arrCents: mrrCents * 12,
          revenueReceivedMonthCents: Number(revRow.received_month_cents || 0),
          revenueReceivedYearCents: Number(revRow.received_year_cents || 0),
          trialConversionRatePercent: conversionRate,
        },
        charts: {
          signupsSeries,
          revenueSeries,
          conversionsSeries,
          cancellationsSeries,
          planDistribution,
        },
      };
    });

    res.json(data);
  } catch (err) {
    next(err);
  }
});

// 2. LISTAGEM E FILTRO COMPLETO DE RESTAURANTES
superAdminRouter.get('/restaurants', async (req, res, next) => {
  try {
    const adminId = req.auth!.userId;
    const filter = String(req.query.filter || 'all');
    const search = String(req.query.search || '').trim();

    const rows = await db.withPlatformAdminTx(adminId, async (tx) => {
      const result = await tx.query<any>(
        `SELECT
           r.id,
           r.slug,
           r.name,
           r.city,
           r.state,
           r.phone,
           r.is_active AS store_is_open,
           r.is_demo,
           COALESCE(r.platform_status, 'active') AS platform_status,
           r.suspended_at,
           r.suspension_reason,
           r.created_at,
           u.id AS owner_id,
           u.full_name AS owner_name,
           u.email AS owner_email,
           u.last_login_at AS owner_last_login_at,
           s.id AS subscription_id,
           COALESCE(s.status, 'trial') AS subscription_status,
           s.billing_cycle,
           s.provider AS billing_provider,
           s.trial_started_at,
           s.trial_ends_at,
           s.temporary_access_until,
           s.current_period_end AS next_billing_at,
           s.cancelled_at,
           p.id AS plan_id,
           p.slug AS plan_slug,
           p.name AS plan_name,
           p.price_monthly_cents,
           p.price_yearly_cents,
           CASE
             WHEN s.trial_ends_at IS NOT NULL
               THEN CEIL(EXTRACT(EPOCH FROM (s.trial_ends_at - now())) / 86400.0)::int
             ELSE NULL
           END AS trial_days_remaining,
           (
             SELECT si.status
               FROM public.subscription_invoices si
              WHERE si.tenant_id = r.id
              ORDER BY si.created_at DESC
              LIMIT 1
           ) AS latest_payment_status,
           (
             SELECT COUNT(*)::int
               FROM public.subscription_invoices si
              WHERE si.tenant_id = r.id AND si.status = 'overdue'
           ) AS overdue_invoices_count,
           (SELECT COUNT(*)::int FROM public.orders o WHERE o.tenant_id = r.id) AS orders_count
         FROM public.restaurants r
         JOIN public.organizations org ON org.id = r.organization_id
         JOIN public.users u ON u.id = org.owner_user_id
         LEFT JOIN public.subscriptions s ON s.tenant_id = r.id
         LEFT JOIN public.plans p ON p.id = s.plan_id
         WHERE (
           $1 = ''
           OR r.name ILIKE '%' || $1 || '%'
           OR r.slug ILIKE '%' || $1 || '%'
           OR u.email ILIKE '%' || $1 || '%'
           OR u.full_name ILIKE '%' || $1 || '%'
         )
         ORDER BY r.created_at DESC`,
        [search]
      );

      return result.rows.filter((r) => {
        if (filter === 'active') {
          return r.platform_status === 'active' && !['cancelled', 'suspended'].includes(r.subscription_status);
        }
        if (filter === 'trial') {
          return r.subscription_status === 'trial';
        }
        if (filter === 'expired_trial') {
          return (
            (r.subscription_status === 'trial' || r.subscription_status === 'expired') &&
            typeof r.trial_days_remaining === 'number' &&
            r.trial_days_remaining <= 0
          );
        }
        if (filter === 'pro') {
          return r.subscription_status === 'active' && ['pro', 'pro-anual'].includes(r.plan_slug);
        }
        if (filter === 'overdue') {
          return r.subscription_status === 'past_due' || Number(r.overdue_invoices_count) > 0;
        }
        if (filter === 'suspended') {
          return r.platform_status === 'suspended' || r.subscription_status === 'suspended';
        }
        if (filter === 'cancelled') {
          return r.subscription_status === 'cancelled';
        }
        return true;
      });
    });

    res.json({ restaurants: rows });
  } catch (err) {
    next(err);
  }
});

// 3. DOSSIÊ DETALHADO DE UM RESTAURANTE
superAdminRouter.get('/restaurants/:id', async (req, res, next) => {
  try {
    const adminId = req.auth!.userId;
    const tenantId = req.params.id;

    const dossier = await db.withPlatformAdminTx(adminId, async (tx) => {
      const restaurant = (
        await tx.query<any>(
          `SELECT r.*,
                  COALESCE(r.platform_status, 'active') AS platform_status,
                  org.name AS organization_name,
                  u.id AS owner_id,
                  u.full_name AS owner_name,
                  u.email AS owner_email,
                  u.phone AS owner_phone,
                  u.last_login_at AS owner_last_login_at,
                  u.status AS owner_user_status
             FROM public.restaurants r
             JOIN public.organizations org ON org.id = r.organization_id
             JOIN public.users u ON u.id = org.owner_user_id
            WHERE r.id = $1
            LIMIT 1`,
          [tenantId]
        )
      ).rows[0];

      if (!restaurant) return null;

      const subscription = (
        await tx.query<any>(
          `SELECT s.*,
                  p.slug AS plan_slug,
                  p.name AS plan_name,
                  p.price_monthly_cents,
                  p.price_yearly_cents,
                  p.billing_interval,
                  p.features AS plan_features,
                  p.includes_ai,
                  CASE
                    WHEN s.trial_ends_at IS NOT NULL
                      THEN CEIL(EXTRACT(EPOCH FROM (s.trial_ends_at - now())) / 86400.0)::int
                    ELSE NULL
                  END AS trial_days_remaining
             FROM public.subscriptions s
             JOIN public.plans p ON p.id = s.plan_id
            WHERE s.tenant_id = $1
            LIMIT 1`,
          [tenantId]
        )
      ).rows[0] ?? null;

      const subscriptionHistory = (
        await tx.query<any>(
          `SELECT se.*,
                  u.full_name AS actor_name,
                  u.email AS actor_email,
                  pp.name AS previous_plan_name,
                  np.name AS new_plan_name
             FROM public.subscription_events se
             LEFT JOIN public.users u ON u.id = se.actor_user_id
             LEFT JOIN public.plans pp ON pp.id = se.previous_plan_id
             LEFT JOIN public.plans np ON np.id = se.new_plan_id
            WHERE se.tenant_id = $1
            ORDER BY se.created_at DESC
            LIMIT 40`,
          [tenantId]
        )
      ).rows;

      const payments = (
        await tx.query<any>(
          `SELECT *
             FROM public.subscription_invoices
            WHERE tenant_id = $1
            ORDER BY created_at DESC
            LIMIT 50`,
          [tenantId]
        )
      ).rows;

      const members = (
        await tx.query<any>(
          `SELECT tm.id, tm.status, tm.created_at,
                  u.id AS user_id, u.full_name, u.email, u.last_login_at,
                  ro.name AS role_name, ro.slug AS role_slug
             FROM public.tenant_memberships tm
             JOIN public.users u ON u.id = tm.user_id
             JOIN public.roles ro ON ro.id = tm.role_id
            WHERE tm.tenant_id = $1
            ORDER BY tm.created_at ASC`,
          [tenantId]
        )
      ).rows;

      const usageRow = (
        await tx.query<any>(
          `SELECT
             (SELECT COUNT(*)::int FROM public.orders WHERE tenant_id = $1) AS orders_count,
             (SELECT COALESCE(SUM(total_cents), 0)::int FROM public.orders WHERE tenant_id = $1 AND status <> 'cancelled') AS gmv_cents,
             (SELECT MAX(created_at) FROM public.orders WHERE tenant_id = $1) AS last_order_at,
             (SELECT COUNT(*)::int FROM public.products WHERE tenant_id = $1) AS products_count,
             (SELECT COUNT(*)::int FROM public.customers WHERE tenant_id = $1) AS customers_count,
             (SELECT COUNT(*)::int FROM public.coupons WHERE tenant_id = $1) AS coupons_count,
             (SELECT COUNT(*)::int FROM public.tables WHERE tenant_id = $1) AS tables_count,
             (SELECT status FROM public.whatsapp_channels WHERE tenant_id = $1 LIMIT 1) AS whatsapp_status,
             (SELECT COUNT(*)::int FROM public.print_bridges WHERE tenant_id = $1) AS print_bridges_count,
             (SELECT MAX(u2.last_login_at)
                FROM public.tenant_memberships tm2
                JOIN public.users u2 ON u2.id = tm2.user_id
               WHERE tm2.tenant_id = $1) AS last_panel_access_at`,
          [tenantId]
        )
      ).rows[0];

      const auditLogs = (
        await tx.query<any>(
          `SELECT al.*, u.full_name AS actor_name, u.email AS actor_email
             FROM public.audit_logs al
             LEFT JOIN public.users u ON u.id = al.actor_user_id
            WHERE al.tenant_id = $1 OR al.entity_id = $1::text
            ORDER BY al.created_at DESC
            LIMIT 40`,
          [tenantId]
        )
      ).rows;

      return {
        restaurant,
        subscription,
        subscriptionHistory,
        payments,
        members,
        usage: usageRow,
        auditLogs,
      };
    });

    if (!dossier) {
      res.status(404).json({ error: 'Restaurante não encontrado.' });
      return;
    }

    res.json(dossier);
  } catch (err) {
    next(err);
  }
});

// 4. CONTROLE COMPLETO DE TESTES GRÁTIS (LIBERAR, ESTENDER, ENCERRAR, CONVERTER PARA PRO)
const trialActionSchema = z.object({
  operation: z.enum(['grant', 'extend', 'end_early', 'convert_pro']),
  durationDays: z.number().int().min(1).max(730).optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  billingCycle: z.enum(['monthly', 'yearly']).default('monthly'),
  reason: z.string().min(3).max(400).default('Operação administrativa no controle de trial'),
});

superAdminRouter.post('/restaurants/:id/trial', async (req, res, next) => {
  try {
    const body = trialActionSchema.parse(req.body);
    const adminId = req.auth!.userId;
    const tenantId = req.params.id;

    const result = await db.withPlatformAdminTx(adminId, async (tx) => {
      const rest = (
        await tx.query<any>('SELECT id, name FROM public.restaurants WHERE id = $1 LIMIT 1', [tenantId])
      ).rows[0];
      if (!rest) return { error: 'Restaurante não encontrado.' as const, status: 404 };

      const prevSub = (
        await tx.query<any>('SELECT * FROM public.subscriptions WHERE tenant_id = $1 LIMIT 1', [tenantId])
      ).rows[0] ?? null;

      const freePlan = (
        await tx.query<any>("SELECT * FROM public.plans WHERE slug = 'free' LIMIT 1")
      ).rows[0];
      const proPlan = (
        await tx.query<any>('SELECT * FROM public.plans WHERE slug = $1 LIMIT 1', [
          body.billingCycle === 'yearly' ? 'pro-anual' : 'pro',
        ])
      ).rows[0];

      const defaultDaysRes = await tx.query<{ value: unknown }>(
        "SELECT value FROM public.platform_settings WHERE key = 'default_trial_days' LIMIT 1"
      );
      const defaultDays = Number(defaultDaysRes.rows[0]?.value ?? 60) || 60;

      let updatedSub: any = null;
      let eventType = '';
      let auditAction = '';

      if (body.operation === 'grant') {
        const startAt = body.startDate ? new Date(body.startDate) : new Date();
        const days = body.durationDays ?? defaultDays;
        const endAt = body.endDate
          ? new Date(body.endDate)
          : new Date(startAt.getTime() + days * 86_400_000);

        // Regra comercial Pedi: Trial libera todas as funcionalidades exceto WhatsApp (plano 'free')
        const targetPlanId = freePlan?.id ?? prevSub?.plan_id;
        updatedSub = (
          await tx.query<any>(
            `INSERT INTO public.subscriptions (
               tenant_id, plan_id, status, billing_cycle, provider,
               trial_started_at, trial_ends_at, current_period_start, current_period_end,
               cancelled_at, admin_notes
             )
             VALUES ($1, $2, 'trial', 'monthly', 'free_trial', $3, $4, $3, $4, NULL, $5)
             ON CONFLICT (tenant_id) DO UPDATE
               SET plan_id = EXCLUDED.plan_id,
                   status = 'trial',
                   provider = 'free_trial',
                   trial_started_at = EXCLUDED.trial_started_at,
                   trial_ends_at = EXCLUDED.trial_ends_at,
                   current_period_start = EXCLUDED.current_period_start,
                   current_period_end = EXCLUDED.current_period_end,
                   cancelled_at = NULL,
                   admin_notes = EXCLUDED.admin_notes,
                   updated_at = now()
             RETURNING *`,
            [tenantId, targetPlanId, startAt.toISOString(), endAt.toISOString(), body.reason]
          )
        ).rows[0];

        // Garantir que o restaurante esteja ativo ao receber trial
        await tx.query(
          `UPDATE public.restaurants
              SET platform_status = 'active', suspended_at = NULL, suspension_reason = NULL, updated_at = now()
            WHERE id = $1`,
          [tenantId]
        );
        eventType = 'trial.granted';
        auditAction = 'super_admin.trial_granted';
      } else if (body.operation === 'extend') {
        const baseEnd =
          prevSub?.trial_ends_at && new Date(prevSub.trial_ends_at).getTime() > Date.now()
            ? new Date(prevSub.trial_ends_at)
            : new Date();
        const addDays = body.durationDays ?? 15;
        const nextEnd = body.endDate
          ? new Date(body.endDate)
          : new Date(baseEnd.getTime() + addDays * 86_400_000);

        updatedSub = (
          await tx.query<any>(
            `UPDATE public.subscriptions
                SET status = 'trial',
                    trial_started_at = COALESCE(trial_started_at, now()),
                    trial_ends_at = $1,
                    current_period_end = $1,
                    admin_notes = $2,
                    updated_at = now()
              WHERE tenant_id = $3
              RETURNING *`,
            [nextEnd.toISOString(), body.reason, tenantId]
          )
        ).rows[0];
        eventType = 'trial.extended';
        auditAction = 'super_admin.trial_extended';
      } else if (body.operation === 'end_early') {
        updatedSub = (
          await tx.query<any>(
            `UPDATE public.subscriptions
                SET status = 'expired',
                    trial_ends_at = now(),
                    current_period_end = now(),
                    admin_notes = $1,
                    updated_at = now()
              WHERE tenant_id = $2
              RETURNING *`,
            [body.reason, tenantId]
          )
        ).rows[0];
        eventType = 'trial.ended_early';
        auditAction = 'super_admin.trial_ended_early';
      } else if (body.operation === 'convert_pro') {
        if (!proPlan) {
          return { error: 'Plano Pro não encontrado no catálogo.' as const, status: 400 };
        }
        const periodDays = body.billingCycle === 'yearly' ? 365 : 30;
        const periodEnd = new Date(Date.now() + periodDays * 86_400_000);
        updatedSub = (
          await tx.query<any>(
            `INSERT INTO public.subscriptions (
               tenant_id, plan_id, status, billing_cycle, provider,
               trial_ends_at, current_period_start, current_period_end, cancelled_at, admin_notes
             )
             VALUES ($1, $2, 'active', $3, 'manual_super_admin', NULL, now(), $4, NULL, $5)
             ON CONFLICT (tenant_id) DO UPDATE
               SET plan_id = EXCLUDED.plan_id,
                   status = 'active',
                   billing_cycle = EXCLUDED.billing_cycle,
                   provider = 'manual_super_admin',
                   trial_ends_at = NULL,
                   current_period_start = now(),
                   current_period_end = EXCLUDED.current_period_end,
                   cancelled_at = NULL,
                   admin_notes = EXCLUDED.admin_notes,
                   updated_at = now()
             RETURNING *`,
            [tenantId, proPlan.id, body.billingCycle, periodEnd.toISOString(), body.reason]
          )
        ).rows[0];
        eventType = 'trial.converted_pro';
        auditAction = 'super_admin.trial_converted_pro';
      }

      await tx.query(
        `INSERT INTO public.subscription_events (
           tenant_id, subscription_id, actor_user_id, event_type,
           previous_plan_id, new_plan_id, previous_status, new_status,
           trial_starts_at, trial_ends_at, notes, metadata
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          tenantId,
          updatedSub?.id ?? null,
          adminId,
          eventType,
          prevSub?.plan_id ?? null,
          updatedSub?.plan_id ?? null,
          prevSub?.status ?? null,
          updatedSub?.status ?? null,
          updatedSub?.trial_started_at ?? null,
          updatedSub?.trial_ends_at ?? null,
          body.reason,
          JSON.stringify({ operation: body.operation, durationDays: body.durationDays }),
        ]
      );

      await tx.query(
        `INSERT INTO public.audit_logs (
           tenant_id, actor_user_id, actor_role, action, entity_type, entity_id, justification, before_state, after_state
         ) VALUES ($1,$2,'super_admin',$3,'subscription',$4,$5,$6,$7)`,
        [
          tenantId,
          adminId,
          auditAction,
          updatedSub?.id ?? tenantId,
          body.reason,
          prevSub ? JSON.stringify({ status: prevSub.status, trial_ends_at: prevSub.trial_ends_at }) : null,
          updatedSub ? JSON.stringify({ status: updatedSub.status, trial_ends_at: updatedSub.trial_ends_at }) : null,
        ]
      );

      return { subscription: updatedSub };
    });

    if ('error' in result) {
      res.status(result.status ?? 400).json({ error: result.error });
      return;
    }

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// 5. AÇÕES ADMINISTRATIVAS DIRETAS SOBRE RESTAURANTES E ASSINATURAS (COM AUDITORIA OBRIGATÓRIA)
const adminActionSchema = z.object({
  action: z.enum([
    'suspend_restaurant',
    'reactivate_restaurant',
    'activate_subscription',
    'cancel_subscription',
    'change_plan',
    'grant_temporary_access',
    'set_expiration',
  ]),
  planSlug: z.string().optional(),
  billingCycle: z.enum(['monthly', 'yearly']).optional(),
  expiresAt: z.string().optional(),
  reason: z.string().min(4, 'Informe uma justificativa administrativa (mín. 4 caracteres).').max(500),
});

superAdminRouter.post('/restaurants/:id/actions', async (req, res, next) => {
  try {
    const body = adminActionSchema.parse(req.body);
    const adminId = req.auth!.userId;
    const tenantId = req.params.id;

    const result = await db.withPlatformAdminTx(adminId, async (tx) => {
      const rest = (
        await tx.query<any>('SELECT * FROM public.restaurants WHERE id = $1 LIMIT 1', [tenantId])
      ).rows[0];
      if (!rest) return { error: 'Restaurante não encontrado.' as const, status: 404 };

      const prevSub = (
        await tx.query<any>('SELECT * FROM public.subscriptions WHERE tenant_id = $1 LIMIT 1', [tenantId])
      ).rows[0] ?? null;

      let updatedRest = rest;
      let updatedSub = prevSub;

      if (body.action === 'suspend_restaurant') {
        updatedRest = (
          await tx.query<any>(
            `UPDATE public.restaurants
                SET platform_status = 'suspended',
                    is_active = false,
                    suspended_at = now(),
                    suspension_reason = $1,
                    updated_at = now()
              WHERE id = $2
              RETURNING *`,
            [body.reason, tenantId]
          )
        ).rows[0];
        if (prevSub) {
          updatedSub = (
            await tx.query<any>(
              `UPDATE public.subscriptions
                  SET status = 'suspended', admin_notes = $1, updated_at = now()
                WHERE tenant_id = $2 RETURNING *`,
              [body.reason, tenantId]
            )
          ).rows[0];
        }
      } else if (body.action === 'reactivate_restaurant') {
        updatedRest = (
          await tx.query<any>(
            `UPDATE public.restaurants
                SET platform_status = 'active',
                    suspended_at = NULL,
                    suspension_reason = NULL,
                    updated_at = now()
              WHERE id = $1
              RETURNING *`,
            [tenantId]
          )
        ).rows[0];
        if (prevSub && prevSub.status === 'suspended') {
          const restoreStatus =
            prevSub.trial_ends_at && new Date(prevSub.trial_ends_at).getTime() > Date.now()
              ? 'trial'
              : 'active';
          updatedSub = (
            await tx.query<any>(
              `UPDATE public.subscriptions
                  SET status = $1, admin_notes = $2, updated_at = now()
                WHERE tenant_id = $3 RETURNING *`,
              [restoreStatus, body.reason, tenantId]
            )
          ).rows[0];
        }
      } else if (body.action === 'activate_subscription' || body.action === 'change_plan') {
        const slug = body.planSlug || 'pro';
        const targetPlan = (
          await tx.query<any>('SELECT * FROM public.plans WHERE slug = $1 LIMIT 1', [slug])
        ).rows[0];
        if (!targetPlan) return { error: 'Plano informado não existe.' as const, status: 400 };

        const cycle =
          body.billingCycle || (targetPlan.billing_interval === 'yearly' ? 'yearly' : 'monthly');
        const nextEnd = body.expiresAt
          ? new Date(body.expiresAt)
          : new Date(Date.now() + (cycle === 'yearly' ? 365 : 30) * 86_400_000);
        const nextStatus = slug === 'free' ? 'trial' : 'active';

        updatedSub = (
          await tx.query<any>(
            `INSERT INTO public.subscriptions (
               tenant_id, plan_id, status, billing_cycle, provider,
               current_period_start, current_period_end,
               trial_ends_at, cancelled_at, admin_notes
             )
             VALUES ($1,$2,$3,$4,'manual_super_admin',now(),$5,$6,NULL,$7)
             ON CONFLICT (tenant_id) DO UPDATE
               SET plan_id = EXCLUDED.plan_id,
                   status = EXCLUDED.status,
                   billing_cycle = EXCLUDED.billing_cycle,
                   current_period_start = now(),
                   current_period_end = EXCLUDED.current_period_end,
                   trial_ends_at = EXCLUDED.trial_ends_at,
                   cancelled_at = NULL,
                   admin_notes = EXCLUDED.admin_notes,
                   updated_at = now()
             RETURNING *`,
            [
              tenantId,
              targetPlan.id,
              nextStatus,
              cycle,
              nextEnd.toISOString(),
              nextStatus === 'trial' ? nextEnd.toISOString() : null,
              body.reason,
            ]
          )
        ).rows[0];
      } else if (body.action === 'cancel_subscription') {
        updatedSub = (
          await tx.query<any>(
            `UPDATE public.subscriptions
                SET status = 'cancelled',
                    cancelled_at = now(),
                    admin_notes = $1,
                    updated_at = now()
              WHERE tenant_id = $2
              RETURNING *`,
            [body.reason, tenantId]
          )
        ).rows[0];
      } else if (body.action === 'grant_temporary_access') {
        const until = body.expiresAt
          ? new Date(body.expiresAt)
          : new Date(Date.now() + 7 * 86_400_000);
        await tx.query(
          `UPDATE public.restaurants
              SET platform_status = 'active', suspended_at = NULL, updated_at = now()
            WHERE id = $1`,
          [tenantId]
        );
        updatedSub = (
          await tx.query<any>(
            `UPDATE public.subscriptions
                SET status = 'active',
                    temporary_access_until = $1,
                    current_period_end = GREATEST(current_period_end, $1),
                    admin_notes = $2,
                    updated_at = now()
              WHERE tenant_id = $3
              RETURNING *`,
            [until.toISOString(), body.reason, tenantId]
          )
        ).rows[0];
      } else if (body.action === 'set_expiration') {
        if (!body.expiresAt) {
          return { error: 'Informe a data de expiração.' as const, status: 400 };
        }
        const exp = new Date(body.expiresAt).toISOString();
        updatedSub = (
          await tx.query<any>(
            `UPDATE public.subscriptions
                SET current_period_end = $1,
                    trial_ends_at = CASE WHEN status = 'trial' THEN $1::timestamptz ELSE trial_ends_at END,
                    admin_notes = $2,
                    updated_at = now()
              WHERE tenant_id = $3
              RETURNING *`,
            [exp, body.reason, tenantId]
          )
        ).rows[0];
      }

      await tx.query(
        `INSERT INTO public.subscription_events (
           tenant_id, subscription_id, actor_user_id, event_type,
           previous_plan_id, new_plan_id, previous_status, new_status,
           trial_ends_at, notes, metadata
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          tenantId,
          updatedSub?.id ?? null,
          adminId,
          `admin.${body.action}`,
          prevSub?.plan_id ?? null,
          updatedSub?.plan_id ?? null,
          prevSub?.status ?? rest.platform_status,
          updatedSub?.status ?? updatedRest.platform_status,
          updatedSub?.trial_ends_at ?? null,
          body.reason,
          JSON.stringify({ planSlug: body.planSlug, expiresAt: body.expiresAt }),
        ]
      );

      await tx.query(
        `INSERT INTO public.audit_logs (
           tenant_id, actor_user_id, actor_role, action, entity_type, entity_id,
           justification, before_state, after_state
         ) VALUES ($1::uuid,$2,'super_admin',$3,'restaurant',$1::text,$4,$5,$6)`,
        [
          tenantId,
          adminId,
          `super_admin.${body.action}`,
          body.reason,
          JSON.stringify({
            platform_status: rest.platform_status,
            subscription_status: prevSub?.status ?? null,
            plan_id: prevSub?.plan_id ?? null,
          }),
          JSON.stringify({
            platform_status: updatedRest.platform_status,
            subscription_status: updatedSub?.status ?? null,
            plan_id: updatedSub?.plan_id ?? null,
          }),
        ]
      );

      return { restaurant: updatedRest, subscription: updatedSub };
    });

    if ('error' in result) {
      res.status(result.status ?? 400).json({ error: result.error });
      return;
    }

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// 6. GERENCIAMENTO COMERCIAL DE PLANOS
superAdminRouter.get('/plans', async (req, res, next) => {
  try {
    const adminId = req.auth!.userId;
    const plans = await db.withPlatformAdminTx(adminId, async (tx) => {
      return (
        await tx.query<any>(
          `SELECT p.*,
                  COUNT(s.id)::int AS total_subscribers,
                  COUNT(s.id) FILTER (WHERE s.status = 'active')::int AS active_subscribers,
                  COUNT(s.id) FILTER (WHERE s.status = 'trial')::int AS trial_subscribers
             FROM public.plans p
             LEFT JOIN public.subscriptions s ON s.plan_id = p.id
            GROUP BY p.id
            ORDER BY p.sort_order ASC, p.created_at ASC`
        )
      ).rows;
    });
    res.json({ plans });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.patch('/plans/:id', async (req, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().min(2).max(80).optional(),
        description: z.string().min(4).max(500).optional(),
        priceMonthlyCents: z.number().int().min(0).optional(),
        priceYearlyCents: z.number().int().min(0).optional(),
        trialDays: z.number().int().min(0).max(730).optional(),
        isPublic: z.boolean().optional(),
        isRecommended: z.boolean().optional(),
        includesAi: z.boolean().optional(),
        badgeLabel: z.string().max(60).nullable().optional(),
        features: z.record(z.boolean()).optional(),
      })
      .parse(req.body);

    const adminId = req.auth!.userId;
    const planId = req.params.id;

    const updated = await db.withPlatformAdminTx(adminId, async (tx) => {
      const before = (await tx.query<any>('SELECT * FROM public.plans WHERE id = $1 LIMIT 1', [planId])).rows[0];
      if (!before) return null;

      const mergedFeatures = body.features
        ? { ...(before.features || {}), ...body.features }
        : before.features;

      const after = (
        await tx.query<any>(
          `UPDATE public.plans
              SET name = COALESCE($1, name),
                  description = COALESCE($2, description),
                  price_monthly_cents = COALESCE($3, price_monthly_cents),
                  price_yearly_cents = COALESCE($4, price_yearly_cents),
                  trial_days = COALESCE($5, trial_days),
                  is_public = COALESCE($6, is_public),
                  is_recommended = COALESCE($7, is_recommended),
                  includes_ai = COALESCE($8, includes_ai),
                  badge_label = CASE WHEN $9::boolean THEN $10 ELSE badge_label END,
                  features = $11::jsonb,
                  updated_at = now()
            WHERE id = $12
            RETURNING *`,
          [
            body.name ?? null,
            body.description ?? null,
            body.priceMonthlyCents ?? null,
            body.priceYearlyCents ?? null,
            body.trialDays ?? null,
            body.isPublic ?? null,
            body.isRecommended ?? null,
            body.includesAi ?? null,
            body.badgeLabel !== undefined,
            body.badgeLabel ?? null,
            JSON.stringify(mergedFeatures || {}),
            planId,
          ]
        )
      ).rows[0];

      await tx.query(
        `INSERT INTO public.audit_logs (
           tenant_id, actor_user_id, actor_role, action, entity_type, entity_id,
           justification, before_state, after_state
         ) VALUES (NULL,$1,'super_admin','super_admin.plan_updated','plan',$2,'Atualização comercial de plano pelo Super Admin',$3,$4)`,
        [
          adminId,
          planId,
          JSON.stringify({
            price_monthly_cents: before.price_monthly_cents,
            price_yearly_cents: before.price_yearly_cents,
            trial_days: before.trial_days,
            is_public: before.is_public,
            includes_ai: before.includes_ai,
          }),
          JSON.stringify({
            price_monthly_cents: after.price_monthly_cents,
            price_yearly_cents: after.price_yearly_cents,
            trial_days: after.trial_days,
            is_public: after.is_public,
            includes_ai: after.includes_ai,
          }),
        ]
      );

      return after;
    });

    if (!updated) {
      res.status(404).json({ error: 'Plano não encontrado.' });
      return;
    }
    res.json({ plan: updated });
  } catch (err) {
    next(err);
  }
});

// 7. PAGAMENTOS E ASSINATURAS SAAS
superAdminRouter.get('/payments', async (req, res, next) => {
  try {
    const adminId = req.auth!.userId;
    const status = String(req.query.status || 'all');
    const period = String(req.query.period || 'all');
    const tenantId = String(req.query.tenantId || '');
    const search = String(req.query.search || '').trim();

    const data = await db.withPlatformAdminTx(adminId, async (tx) => {
      const summary = (
        await tx.query<any>(
          `SELECT
             COALESCE(SUM(amount_cents) FILTER (
               WHERE status = 'paid' AND COALESCE(paid_at, created_at) >= date_trunc('month', now())
             ), 0)::int AS paid_month_cents,
             COALESCE(SUM(amount_cents) FILTER (
               WHERE status = 'paid' AND COALESCE(paid_at, created_at) >= date_trunc('year', now())
             ), 0)::int AS paid_year_cents,
             COALESCE(SUM(amount_cents) FILTER (WHERE status IN ('pending', 'processing')), 0)::int AS pending_cents,
             COALESCE(SUM(amount_cents) FILTER (WHERE status = 'overdue'), 0)::int AS overdue_cents,
             COUNT(*) FILTER (WHERE status = 'overdue')::int AS overdue_count
           FROM public.subscription_invoices`
        )
      ).rows[0];

      const payments = (
        await tx.query<any>(
          `SELECT
             si.*,
             r.name AS restaurant_name,
             r.slug AS restaurant_slug,
             u.full_name AS owner_name,
             u.email AS owner_email,
             p.name AS plan_name,
             p.slug AS plan_slug,
             s.current_period_end AS next_billing_at,
             s.status AS subscription_status
           FROM public.subscription_invoices si
           JOIN public.restaurants r ON r.id = si.tenant_id
           JOIN public.organizations org ON org.id = r.organization_id
           JOIN public.users u ON u.id = org.owner_user_id
           LEFT JOIN public.subscriptions s ON s.id = si.subscription_id
           LEFT JOIN public.plans p ON p.id = s.plan_id
           WHERE ($1 = 'all' OR si.status = $1)
             AND ($2 = '' OR si.tenant_id::text = $2)
             AND (
               $3 = ''
               OR r.name ILIKE '%' || $3 || '%'
               OR u.email ILIKE '%' || $3 || '%'
               OR COALESCE(si.provider_invoice_id, '') ILIKE '%' || $3 || '%'
             )
             AND (
               $4 = 'all'
               OR ($4 = 'month' AND si.created_at >= date_trunc('month', now()))
               OR ($4 = 'quarter' AND si.created_at >= now() - interval '90 days')
               OR ($4 = 'year' AND si.created_at >= date_trunc('year', now()))
             )
           ORDER BY si.created_at DESC
           LIMIT 200`,
          [status, tenantId, search, period]
        )
      ).rows;

      return { summary, payments };
    });

    res.json(data);
  } catch (err) {
    next(err);
  }
});

superAdminRouter.patch('/payments/:id/status', async (req, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(['paid', 'pending', 'overdue', 'cancelled', 'refunded', 'processing']),
        reason: z.string().min(4).max(400),
      })
      .parse(req.body);
    const adminId = req.auth!.userId;
    const invoiceId = req.params.id;

    const updated = await db.withPlatformAdminTx(adminId, async (tx) => {
      const before = (
        await tx.query<any>('SELECT * FROM public.subscription_invoices WHERE id = $1 LIMIT 1', [invoiceId])
      ).rows[0];
      if (!before) return null;

      const after = (
        await tx.query<any>(
          `UPDATE public.subscription_invoices
              SET status = $1::text,
                  paid_at = CASE WHEN $1::text = 'paid' THEN COALESCE(paid_at, now()) ELSE paid_at END,
                  refunded_at = CASE WHEN $1::text = 'refunded' THEN now() ELSE refunded_at END
            WHERE id = $2
            RETURNING *`,
          [body.status, invoiceId]
        )
      ).rows[0];

      if (body.status === 'paid' && before.subscription_id) {
        await tx.query(
          `UPDATE public.subscriptions
              SET status = 'active', updated_at = now()
            WHERE id = $1 AND status IN ('pending', 'past_due')`,
          [before.subscription_id]
        );
      } else if (body.status === 'overdue' && before.subscription_id) {
        await tx.query(
          `UPDATE public.subscriptions
              SET status = 'past_due', updated_at = now()
            WHERE id = $1 AND status = 'active'`,
          [before.subscription_id]
        );
      }

      await tx.query(
        `INSERT INTO public.audit_logs (
           tenant_id, actor_user_id, actor_role, action, entity_type, entity_id,
           justification, before_state, after_state
         ) VALUES ($1,$2,'super_admin','super_admin.payment_status_changed','subscription_invoice',$3,$4,$5,$6)`,
        [
          before.tenant_id,
          adminId,
          invoiceId,
          body.reason,
          JSON.stringify({ status: before.status, amount_cents: before.amount_cents }),
          JSON.stringify({ status: after.status, amount_cents: after.amount_cents }),
        ]
      );

      return after;
    });

    if (!updated) {
      res.status(404).json({ error: 'Cobrança não encontrada.' });
      return;
    }
    res.json({ payment: updated });
  } catch (err) {
    next(err);
  }
});

// 8. AUDITORIA ADMINISTRATIVA IMUTÁVEL
superAdminRouter.get('/audit-logs', async (req, res, next) => {
  try {
    const adminId = req.auth!.userId;
    const search = String(req.query.search || '').trim();
    const actionFilter = String(req.query.action || 'all');

    const logs = await db.withPlatformAdminTx(adminId, async (tx) => {
      return (
        await tx.query<any>(
          `SELECT al.*,
                  u.full_name AS actor_name,
                  u.email AS actor_email,
                  r.name AS restaurant_name,
                  r.slug AS restaurant_slug
             FROM public.audit_logs al
             LEFT JOIN public.users u ON u.id = al.actor_user_id
             LEFT JOIN public.restaurants r ON r.id = al.tenant_id
            WHERE ($1 = 'all' OR al.action ILIKE $1 || '%')
              AND (
                $2 = ''
                OR al.action ILIKE '%' || $2 || '%'
                OR COALESCE(al.justification, '') ILIKE '%' || $2 || '%'
                OR COALESCE(r.name, '') ILIKE '%' || $2 || '%'
                OR COALESCE(u.email, '') ILIKE '%' || $2 || '%'
              )
            ORDER BY al.created_at DESC
            LIMIT 150`,
          [actionFilter, search]
        )
      ).rows;
    });

    res.json({ auditLogs: logs });
  } catch (err) {
    next(err);
  }
});

// 9. CONFIGURAÇÕES GLOBAIS E SAÚDE DA PLATAFORMA (SEM EXPOR SEGREDOS)
superAdminRouter.get('/settings', async (req, res, next) => {
  try {
    const adminId = req.auth!.userId;
    const t0 = Date.now();

    const data = await db.withPlatformAdminTx(adminId, async (tx) => {
      const settingsRows = (
        await tx.query<any>('SELECT key, value, description, updated_at FROM public.platform_settings ORDER BY key ASC')
      ).rows;

      const settingsMap: Record<string, any> = {};
      for (const row of settingsRows) {
        settingsMap[row.key] = row.value;
      }

      const webhookStats = (
        await tx.query<any>(
          `SELECT
             COUNT(*)::int AS total_events,
             COUNT(*) FILTER (WHERE status = 'failed')::int AS failed_events,
             MAX(created_at) AS last_event_at
           FROM public.webhook_events`
        )
      ).rows[0];

      const whatsappStats = (
        await tx.query<any>(
          `SELECT
             COUNT(*)::int AS total_channels,
             COUNT(*) FILTER (WHERE status IN ('connected', 'connected_live'))::int AS connected_channels
           FROM public.whatsapp_channels`
        )
      ).rows[0];

      const printStats = (
        await tx.query<any>(
          `SELECT
             COUNT(*)::int AS total_bridges,
             COUNT(*) FILTER (WHERE status = 'online')::int AS online_bridges,
             (SELECT COUNT(*)::int FROM public.print_jobs WHERE status = 'pending') AS pending_jobs
           FROM public.print_bridges`
        )
      ).rows[0];

      const featureFlags = (
        await tx.query<any>('SELECT * FROM public.feature_flags ORDER BY key ASC, scope ASC')
      ).rows;

      const dbLatencyMs = Date.now() - t0;
      const adapters = getSystemAdapterCatalog();

      const activeBillingProvider = process.env.ASAAS_API_KEY?.trim()
        ? 'Asaas (Live)'
        : process.env.STRIPE_SECRET_KEY?.trim()
          ? 'Stripe (Live)'
          : process.env.MERCADOPAGO_ACCESS_TOKEN?.trim()
            ? 'Mercado Pago (Live)'
            : 'Aguardando credenciais (Asaas / Stripe / Mercado Pago)';

      return {
        settings: settingsMap,
        settingsRows,
        featureFlags,
        serviceHealth: {
          database: {
            engine: db.getEngineName() === 'pg' ? 'Supabase / PostgreSQL Externo' : 'PostgreSQL 17 Embarcado (PGlite)',
            status: 'operational',
            latencyMs: dbLatencyMs,
            rlsEnforced: true,
          },
          payments: {
            providerLabel: activeBillingProvider,
            status: Boolean(
              process.env.ASAAS_API_KEY || process.env.STRIPE_SECRET_KEY || process.env.MERCADOPAGO_ACCESS_TOKEN
            )
              ? 'connected_live'
              : 'awaiting_credentials',
            asaasWebhookConfigured: Boolean(process.env.ASAAS_WEBHOOK_TOKEN),
          },
          webhooks: {
            totalEvents: Number(webhookStats.total_events || 0),
            failedEvents: Number(webhookStats.failed_events || 0),
            lastEventAt: webhookStats.last_event_at || null,
          },
          whatsappWorker: {
            totalChannels: Number(whatsappStats.total_channels || 0),
            connectedChannels: Number(whatsappStats.connected_channels || 0),
          },
          printing: {
            totalBridges: Number(printStats.total_bridges || 0),
            onlineBridges: Number(printStats.online_bridges || 0),
            pendingJobs: Number(printStats.pending_jobs || 0),
          },
        },
        adapters,
      };
    });

    res.json(data);
  } catch (err) {
    next(err);
  }
});

superAdminRouter.patch('/settings', async (req, res, next) => {
  try {
    const body = z
      .object({
        default_trial_days: z.number().int().min(1).max(365).optional(),
        trial_auto_grant_on_signup: z.boolean().optional(),
        trial_excludes_whatsapp: z.boolean().optional(),
        overdue_grace_days: z.number().int().min(0).max(90).optional(),
        auto_suspend_overdue_days: z.number().int().min(1).max(180).optional(),
        billing_gateway_preferred: z.enum(['asaas', 'stripe', 'mercadopago']).optional(),
        platform_notifications: z
          .object({
            notify_new_restaurant: z.boolean(),
            notify_trial_expiring_days: z.number().int().min(1).max(30),
            notify_overdue_invoice: z.boolean(),
          })
          .optional(),
      })
      .parse(req.body);

    const adminId = req.auth!.userId;

    await db.withPlatformAdminTx(adminId, async (tx) => {
      for (const [key, val] of Object.entries(body)) {
        if (val === undefined) continue;
        await tx.query(
          `INSERT INTO public.platform_settings (key, value, updated_by, updated_at)
           VALUES ($1, $2::jsonb, $3, now())
           ON CONFLICT (key) DO UPDATE
             SET value = EXCLUDED.value,
                 updated_by = EXCLUDED.updated_by,
                 updated_at = now()`,
          [key, JSON.stringify(val), adminId]
        );
      }

      // Sincronizar trial_days do plano Free quando default_trial_days mudar
      if (typeof body.default_trial_days === 'number') {
        await tx.query(
          `UPDATE public.plans SET trial_days = $1, updated_at = now() WHERE slug = 'free'`,
          [body.default_trial_days]
        );
      }

      await tx.query(
        `INSERT INTO public.audit_logs (
           tenant_id, actor_user_id, actor_role, action, entity_type, entity_id,
           justification, after_state
         ) VALUES (NULL,$1,'super_admin','super_admin.settings_updated','platform_settings','global','Atualização de configurações globais da plataforma',$2)`,
        [adminId, JSON.stringify(body)]
      );
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
