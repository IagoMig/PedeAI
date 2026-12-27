import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { requirePlatformAdmin } from '../auth/middleware.js';
import { getSystemAdapterCatalog } from '../../integrations/adapters/index.js';

export const platformAdminRouter = Router();
platformAdminRouter.use(requirePlatformAdmin);

platformAdminRouter.get('/overview', async (req, res, next) => {
  try {
    const userId = req.auth!.userId;
    const data = await db.withPlatformAdminTx(userId, async (tx) => {
      const tenants = (
        await tx.query(
          `SELECT r.id, r.slug, r.name, r.city, r.state, r.is_active, r.is_demo, r.created_at,
                  s.status AS subscription_status, p.name AS plan_name, p.price_monthly_cents,
                  (SELECT count(*)::int FROM public.restaurant_locations rl WHERE rl.tenant_id = r.id) AS locations_count,
                  (SELECT count(*)::int FROM public.orders o WHERE o.tenant_id = r.id) AS orders_count,
                  (SELECT count(*)::int FROM public.support_tickets st WHERE st.tenant_id = r.id AND st.status IN ('open','in_progress')) AS open_tickets_count,
                  (SELECT count(*)::int FROM public.products pr WHERE pr.tenant_id = r.id) AS products_count
             FROM public.restaurants r
             LEFT JOIN public.subscriptions s ON s.tenant_id = r.id
             LEFT JOIN public.plans p ON p.id = s.plan_id
            ORDER BY r.created_at DESC`
        )
      ).rows;
      const plans = (await tx.query('SELECT * FROM public.plans ORDER BY sort_order ASC')).rows;
      const featureFlags = (await tx.query('SELECT * FROM public.feature_flags ORDER BY key ASC, scope ASC')).rows;
      const tickets = (
        await tx.query(
          `SELECT st.*, r.name AS restaurant_name, r.slug AS restaurant_slug
             FROM public.support_tickets st
             JOIN public.restaurants r ON r.id = st.tenant_id
            ORDER BY st.created_at DESC LIMIT 50`
        )
      ).rows;
      const incidents = (
        await tx.query('SELECT * FROM public.platform_incidents ORDER BY started_at DESC LIMIT 20')
      ).rows;
      const leads = (
        await tx.query('SELECT * FROM public.commercial_leads ORDER BY created_at DESC LIMIT 30')
      ).rows;
      const webhooks = (
        await tx.query('SELECT id, tenant_id, direction, provider, event_type, status, attempts, last_error, created_at FROM public.webhook_events ORDER BY created_at DESC LIMIT 40')
      ).rows;
      const auditLogs = (
        await tx.query(
          `SELECT al.*, u.full_name AS actor_name
             FROM public.audit_logs al
             LEFT JOIN public.users u ON u.id = al.actor_user_id
            ORDER BY al.created_at DESC LIMIT 50`
        )
      ).rows;
      return {
        tenants,
        plans,
        featureFlags,
        tickets,
        incidents,
        leads,
        webhooks,
        auditLogs,
        adapters: getSystemAdapterCatalog(),
      };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Acesso administrativo de suporte RESTRITO, AUDITADO e JUSTIFICADO (sem impersonation livre!)
platformAdminRouter.post('/tenants/:tenantId/support-inspect', async (req, res, next) => {
  try {
    const { justification } = z.object({ justification: z.string().min(10).max(400) }).parse(req.body);
    const adminId = req.auth!.userId;
    const tenantId = req.params.tenantId;

    const diagnostics = await db.withPlatformAdminTx(adminId, async (tx) => {
      const rest = (
        await tx.query(
          `SELECT id, slug, name, is_active, city, state, created_at, onboarding_state
             FROM public.restaurants WHERE id = $1 LIMIT 1`,
          [tenantId]
        )
      ).rows[0];
      if (!rest) return null;

      await tx.query(
        `INSERT INTO public.audit_logs (tenant_id, actor_user_id, actor_role, action, entity_type, entity_id, justification)
         VALUES ($1,$2,'platform_admin','platform.support_inspect','restaurant',$1,$3)`,
        [tenantId, adminId, justification.trim()]
      );

      const summary = {
        productsCount: Number((await tx.query<{ c: string }>('SELECT count(*)::text AS c FROM public.products WHERE tenant_id = $1', [tenantId])).rows[0].c),
        ordersCount: Number((await tx.query<{ c: string }>('SELECT count(*)::text AS c FROM public.orders WHERE tenant_id = $1', [tenantId])).rows[0].c),
        printJobsPending: Number((await tx.query<{ c: string }>("SELECT count(*)::text AS c FROM public.print_jobs WHERE tenant_id = $1 AND status IN ('pending','failed')", [tenantId])).rows[0].c),
        whatsappStatus: (await tx.query<{ status: string }>('SELECT status FROM public.whatsapp_channels WHERE tenant_id = $1', [tenantId])).rows[0]?.status ?? 'unknown',
      };
      return { restaurant: rest, summary, auditLogged: true };
    });

    if (!diagnostics) {
      res.status(404).json({ error: 'Tenant não encontrado.' });
      return;
    }
    res.json(diagnostics);
  } catch (err) {
    next(err);
  }
});

platformAdminRouter.patch('/plans/:id', async (req, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().min(2).optional(),
        priceMonthlyCents: z.number().int().min(0).optional(),
        priceYearlyCents: z.number().int().min(0).optional(),
        maxLocations: z.number().int().min(1).optional(),
        maxStaff: z.number().int().min(1).optional(),
      })
      .parse(req.body);
    const adminId = req.auth!.userId;
    const plan = await db.withPlatformAdminTx(adminId, async (tx) => {
      return (
        await tx.query(
          `UPDATE public.plans
              SET name = COALESCE($1, name),
                  price_monthly_cents = COALESCE($2, price_monthly_cents),
                  price_yearly_cents = COALESCE($3, price_yearly_cents),
                  max_locations = COALESCE($4, max_locations),
                  max_staff = COALESCE($5, max_staff),
                  updated_at = now()
            WHERE id = $6 RETURNING *`,
          [body.name ?? null, body.priceMonthlyCents ?? null, body.priceYearlyCents ?? null, body.maxLocations ?? null, body.maxStaff ?? null, req.params.id]
        )
      ).rows[0];
    });
    res.json({ plan });
  } catch (err) {
    next(err);
  }
});

platformAdminRouter.post('/feature-flags', async (req, res, next) => {
  try {
    const body = z
      .object({
        key: z.string().min(2).max(60),
        scope: z.enum(['global', 'plan', 'tenant', 'environment']),
        scopeId: z.string().default('all'),
        enabled: z.boolean(),
        description: z.string().optional(),
      })
      .parse(req.body);
    const adminId = req.auth!.userId;
    const flag = await db.withPlatformAdminTx(adminId, async (tx) => {
      return (
        await tx.query(
          `INSERT INTO public.feature_flags (key, scope, scope_id, environment, enabled, description)
           VALUES ($1,$2,$3,'all',$4,$5)
           ON CONFLICT (key, scope, scope_id, environment) DO UPDATE
             SET enabled = EXCLUDED.enabled, updated_at = now()
           RETURNING *`,
          [body.key, body.scope, body.scopeId, body.enabled, body.description ?? null]
        )
      ).rows[0];
    });
    res.status(201).json({ flag });
  } catch (err) {
    next(err);
  }
});

platformAdminRouter.patch('/tickets/:id', async (req, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(['open', 'in_progress', 'waiting_tenant', 'resolved', 'closed']),
        resolution: z.string().max(1000).optional(),
      })
      .parse(req.body);
    const adminId = req.auth!.userId;
    const ticket = await db.withPlatformAdminTx(adminId, async (tx) => {
      return (
        await tx.query(
          `UPDATE public.support_tickets
              SET status = $1,
                  resolution = COALESCE($2, resolution),
                  assigned_to = COALESCE(assigned_to, $3),
                  updated_at = now()
            WHERE id = $4 RETURNING *`,
          [body.status, body.resolution ?? null, adminId, req.params.id]
        )
      ).rows[0];
    });
    res.json({ ticket });
  } catch (err) {
    next(err);
  }
});

platformAdminRouter.post('/incidents', async (req, res, next) => {
  try {
    const body = z
      .object({
        title: z.string().min(4).max(160),
        severity: z.enum(['minor', 'major', 'critical']),
        serviceName: z.string().min(2).max(60),
        summary: z.string().min(5).max(800),
      })
      .parse(req.body);
    const adminId = req.auth!.userId;
    const incident = await db.withPlatformAdminTx(adminId, async (tx) => {
      return (
        await tx.query(
          `INSERT INTO public.platform_incidents (title, severity, service_name, summary)
           VALUES ($1,$2,$3,$4) RETURNING *`,
          [body.title, body.severity, body.serviceName, body.summary]
        )
      ).rows[0];
    });
    res.status(201).json({ incident });
  } catch (err) {
    next(err);
  }
});
