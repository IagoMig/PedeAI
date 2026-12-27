import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { requirePermission, requireTenant } from '../auth/middleware.js';
import { sanitizeCsvCell } from '../../../shared/utils.js';

export const crmRouter = Router();
crmRouter.use(requireTenant);

crmRouter.get('/customers', requirePermission('customers.manage'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const segment = typeof req.query.segment === 'string' ? req.query.segment : 'all';

    const data = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const conds = ['c.tenant_id = $1'];
      const params: unknown[] = [tenantId];
      if (search) {
        params.push(`%${search}%`);
        conds.push(`(c.name ILIKE $${params.length} OR c.phone ILIKE $${params.length} OR COALESCE(c.email,'') ILIKE $${params.length})`);
      }
      if (segment === 'new') conds.push('c.order_count <= 1');
      else if (segment === 'recurrent') conds.push('c.order_count >= 2 AND c.order_count < 5');
      else if (segment === 'frequent') conds.push('c.order_count >= 5');
      else if (segment === 'inactive') conds.push(`(c.last_order_at IS NULL OR c.last_order_at < now() - interval '30 days')`);

      const customers = (
        await tx.query(
          `SELECT c.*,
                  la.points_balance, la.cashback_balance_cents, la.tier
             FROM public.customers c
             LEFT JOIN public.loyalty_accounts la ON la.customer_id = c.id
            WHERE ${conds.join(' AND ')}
            ORDER BY c.last_order_at DESC NULLS LAST, c.created_at DESC
            LIMIT 200`,
          params
        )
      ).rows;

      const privacyRequests = (
        await tx.query(
          `SELECT pr.*, c.name AS customer_name
             FROM public.privacy_requests pr
             LEFT JOIN public.customers c ON c.id = pr.customer_id
            WHERE pr.tenant_id = $1 ORDER BY pr.created_at DESC LIMIT 30`,
          [tenantId]
        )
      ).rows;

      const feedback = (
        await tx.query(
          `SELECT cf.*, c.name AS customer_name, o.order_number
             FROM public.customer_feedback cf
             LEFT JOIN public.customers c ON c.id = cf.customer_id
             LEFT JOIN public.orders o ON o.id = cf.order_id
            WHERE cf.tenant_id = $1 ORDER BY cf.created_at DESC LIMIT 30`,
          [tenantId]
        )
      ).rows;

      return { customers, privacyRequests, feedback };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

crmRouter.patch('/customers/:id', requirePermission('customers.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().min(2).optional(),
        email: z.string().email().optional().nullable(),
        tags: z.array(z.string()).optional(),
        preferences: z.string().max(400).optional().nullable(),
        notes: z.string().max(400).optional().nullable(),
        marketingOptIn: z.boolean().optional(),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const customer = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const r = await tx.query(
        `UPDATE public.customers
            SET name = COALESCE($1, name),
                email = COALESCE($2, email),
                tags = COALESCE($3, tags),
                preferences = COALESCE($4, preferences),
                notes = COALESCE($5, notes),
                marketing_opt_in = COALESCE($6, marketing_opt_in),
                updated_at = now()
          WHERE id = $7 AND tenant_id = $8 RETURNING *`,
        [body.name ?? null, body.email ?? null, body.tags ?? null, body.preferences ?? null, body.notes ?? null, body.marketingOptIn ?? null, req.params.id, tenantId]
      );
      if (body.marketingOptIn !== undefined) {
        await tx.query(
          `INSERT INTO public.consent_records (tenant_id, customer_id, purpose, granted, source)
           VALUES ($1,$2,'marketing_whatsapp',$3,'crm_panel')`,
          [tenantId, req.params.id, body.marketingOptIn]
        );
      }
      return r.rows[0];
    });
    res.json({ customer });
  } catch (err) {
    next(err);
  }
});

// Merge auditado de clientes duplicados
crmRouter.post('/customers/merge', requirePermission('customers.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        primaryId: z.string().uuid(),
        duplicateId: z.string().uuid(),
        reason: z.string().min(3).max(200),
      })
      .parse(req.body);
    if (body.primaryId === body.duplicateId) {
      res.status(400).json({ error: 'Selecione dois clientes diferentes.' });
      return;
    }
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const dup = (
        await tx.query<{ name: string; phone: string; order_count: number; total_spent_cents: number }>(
          'SELECT name, phone, order_count, total_spent_cents FROM public.customers WHERE id = $1 AND tenant_id = $2',
          [body.duplicateId, tenantId]
        )
      ).rows[0];
      if (!dup) return;

      await tx.query('UPDATE public.orders SET customer_id = $1 WHERE customer_id = $2 AND tenant_id = $3', [
        body.primaryId,
        body.duplicateId,
        tenantId,
      ]);
      await tx.query('UPDATE public.customer_addresses SET customer_id = $1 WHERE customer_id = $2 AND tenant_id = $3', [
        body.primaryId,
        body.duplicateId,
        tenantId,
      ]);
      await tx.query(
        `UPDATE public.customers
            SET order_count = order_count + $1,
                total_spent_cents = total_spent_cents + $2,
                updated_at = now()
          WHERE id = $3 AND tenant_id = $4`,
        [dup.order_count, dup.total_spent_cents, body.primaryId, tenantId]
      );
      await tx.query(
        `INSERT INTO public.customer_merges (tenant_id, primary_customer_id, merged_customer_phone, merged_customer_name, merged_by, reason)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [tenantId, body.primaryId, dup.phone, dup.name, userId, body.reason]
      );
      await tx.query('DELETE FROM public.customers WHERE id = $1 AND tenant_id = $2', [body.duplicateId, tenantId]);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Solicitação LGPD (exportação, correção, exclusão/anonimização, opt-out)
crmRouter.post('/customers/:id/privacy-request', requirePermission('customers.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        requestType: z.enum(['export', 'correction', 'deletion', 'opt_out']),
        notes: z.string().max(400).optional(),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const result = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      if (body.requestType === 'opt_out') {
        await tx.query('UPDATE public.customers SET marketing_opt_in = false WHERE id = $1 AND tenant_id = $2', [
          req.params.id,
          tenantId,
        ]);
        await tx.query(
          `INSERT INTO public.consent_records (tenant_id, customer_id, purpose, granted, source)
           VALUES ($1,$2,'marketing_whatsapp',false,'lgpd_request')`,
          [tenantId, req.params.id]
        );
      } else if (body.requestType === 'deletion') {
        await tx.query(
          `UPDATE public.customers
              SET name = 'Cliente Anonimizado (LGPD)',
                  email = NULL,
                  phone = 'anon-' || substr(id::text, 1, 8),
                  preferences = NULL,
                  notes = NULL,
                  marketing_opt_in = false,
                  anonymized_at = now()
            WHERE id = $1 AND tenant_id = $2`,
          [req.params.id, tenantId]
        );
      }
      const r = await tx.query(
        `INSERT INTO public.privacy_requests (tenant_id, customer_id, request_type, status, notes, handled_by, completed_at)
         VALUES ($1,$2,$3,'completed',$4,$5,now()) RETURNING *`,
        [tenantId, req.params.id, body.requestType, body.notes ?? null, userId]
      );
      return r.rows[0];
    });
    res.status(201).json({ privacyRequest: result });
  } catch (err) {
    next(err);
  }
});

// Exportação autorizada CSV (proteção contra CSV Formula Injection)
crmRouter.get('/customers/export.csv', requirePermission('reports.export'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const rows = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return (
        await tx.query<any>(
          `SELECT name, phone, email, order_count, total_spent_cents, marketing_opt_in, last_order_at
             FROM public.customers WHERE tenant_id = $1 ORDER BY name ASC`,
          [tenantId]
        )
      ).rows;
    });
    const header = ['Nome', 'Telefone', 'E-mail', 'Pedidos', 'Total Gasto (R$)', 'Opt-in Marketing', 'Último Pedido'].join(',');
    const lines = rows.map((r) =>
      [
        sanitizeCsvCell(r.name),
        sanitizeCsvCell(r.phone),
        sanitizeCsvCell(r.email ?? ''),
        sanitizeCsvCell(r.order_count),
        sanitizeCsvCell((r.total_spent_cents / 100).toFixed(2)),
        sanitizeCsvCell(r.marketing_opt_in ? 'Sim' : 'Não'),
        sanitizeCsvCell(r.last_order_at ?? ''),
      ].join(',')
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="clientes-pedeai.csv"');
    res.send([header, ...lines].join('\n'));
  } catch (err) {
    next(err);
  }
});
