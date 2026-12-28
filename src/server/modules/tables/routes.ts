import { Router } from 'express';
import { z } from 'zod';
import QRCode from 'qrcode';
import { db } from '../../db/index.js';
import { requirePermission, requireTenant } from '../auth/middleware.js';
import { generateOpaqueToken } from '../../lib/security.js';
import { eventBus } from '../../lib/events.js';
import { createPersistedOrder, HttpError } from '../orders/order-engine.js';

export const tablesRouter = Router();
tablesRouter.use(requireTenant);

tablesRouter.get('/tables/overview', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const data = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const areas = (await tx.query('SELECT * FROM public.dining_areas WHERE tenant_id = $1 ORDER BY sort_order ASC', [tenantId])).rows;
      const tables = (
        await tx.query(
          `SELECT t.*,
                  (SELECT ts.id FROM public.table_sessions ts WHERE ts.table_id = t.id AND ts.status <> 'closed' ORDER BY ts.opened_at DESC LIMIT 1) AS active_session_id,
                  (SELECT ts.opened_by FROM public.table_sessions ts WHERE ts.table_id = t.id AND ts.status <> 'closed' ORDER BY ts.opened_at DESC LIMIT 1) AS opened_by_user_id,
                  (SELECT u.full_name FROM public.table_sessions ts JOIN public.users u ON u.id = ts.opened_by WHERE ts.table_id = t.id AND ts.status <> 'closed' ORDER BY ts.opened_at DESC LIMIT 1) AS opened_by_name,
                  (SELECT tb.id FROM public.table_sessions ts JOIN public.tabs tb ON tb.table_session_id = ts.id WHERE ts.table_id = t.id AND ts.status <> 'closed' AND tb.status <> 'closed' ORDER BY tb.opened_at DESC LIMIT 1) AS active_tab_id,
                  (SELECT COALESCE(SUM(tb.total_cents - tb.paid_cents), 0)::int
                     FROM public.table_sessions ts
                     JOIN public.tabs tb ON tb.table_session_id = ts.id
                    WHERE ts.table_id = t.id AND ts.status <> 'closed' AND tb.status <> 'closed') AS open_balance_cents
             FROM public.tables t
            WHERE t.tenant_id = $1
            ORDER BY t.sort_order ASC, t.code ASC`,
          [tenantId]
        )
      ).rows;
      const openTabs = (
        await tx.query(
          `SELECT tb.*, t.name AS table_name,
                  (SELECT COALESCE(json_agg(ti ORDER BY ti.created_at), '[]'::json)
                     FROM public.tab_items ti WHERE ti.tab_id = tb.id AND ti.removed_at IS NULL) AS items
             FROM public.tabs tb
             LEFT JOIN public.table_sessions ts ON ts.id = tb.table_session_id
             LEFT JOIN public.tables t ON t.id = ts.table_id
            WHERE tb.tenant_id = $1 AND tb.status <> 'closed'
            ORDER BY tb.opened_at DESC`,
          [tenantId]
        )
      ).rows;
      return { areas, tables, openTabs };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

tablesRouter.post('/tables/areas', requirePermission('settings.manage'), async (req, res, next) => {
  try {
    const { name } = z.object({ name: z.string().min(2).max(80) }).parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const area = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return (
        await tx.query('INSERT INTO public.dining_areas (tenant_id, name) VALUES ($1,$2) RETURNING *', [
          tenantId,
          name.trim(),
        ])
      ).rows[0];
    });
    res.status(201).json({ area });
  } catch (err) {
    next(err);
  }
});

tablesRouter.post('/tables', requirePermission('settings.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        areaId: z.string().uuid().optional().nullable(),
        code: z.string().min(1).max(20),
        name: z.string().min(1).max(60),
        capacity: z.number().int().min(1).max(40).default(4),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const qrToken = generateOpaqueToken(16);
    const table = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return (
        await tx.query(
          `INSERT INTO public.tables (tenant_id, area_id, code, name, capacity, qr_token)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
          [tenantId, body.areaId ?? null, body.code.trim(), body.name.trim(), body.capacity, qrToken]
        )
      ).rows[0];
    });
    res.status(201).json({ table });
  } catch (err) {
    next(err);
  }
});

tablesRouter.get('/tables/:id/qrcode', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const row = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return (
        await tx.query<{ name: string; qr_token: string }>(
          'SELECT name, qr_token FROM public.tables WHERE id = $1 AND tenant_id = $2 LIMIT 1',
          [req.params.id, tenantId]
        )
      ).rows[0];
    });
    if (!row) {
      res.status(404).json({ error: 'Mesa não encontrada.' });
      return;
    }
    const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const targetUrl = `${baseUrl}/mesa/${row.qr_token}`;
    const svg = await QRCode.toString(targetUrl, { type: 'svg', margin: 1, color: { dark: '#252525', light: '#FFFFFF' } });
    res.json({ name: row.name, qrToken: row.qr_token, url: targetUrl, svg });
  } catch (err) {
    next(err);
  }
});

tablesRouter.post('/tables/:id/open', requirePermission('orders.create'), async (req, res, next) => {
  try {
    const { guestCount, label } = z
      .object({ guestCount: z.number().int().min(1).default(2), label: z.string().optional() })
      .parse(req.body ?? {});
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const result = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const tbl = (
        await tx.query<{ id: string; code: string; name: string; status: string }>(
          'SELECT id, code, name, status FROM public.tables WHERE id = $1 AND tenant_id = $2 FOR UPDATE',
          [req.params.id, tenantId]
        )
      ).rows[0];
      if (!tbl) throw new HttpError(404, 'Mesa não encontrada.');

      const existingOpen = (
        await tx.query<{ id: string; opened_by: string | null }>(
          `SELECT id, opened_by FROM public.table_sessions WHERE table_id = $1 AND tenant_id = $2 AND status <> 'closed' LIMIT 1`,
          [tbl.id, tenantId]
        )
      ).rows[0];
      if (existingOpen) {
        throw new HttpError(409, 'Esta mesa já está aberta por outro atendimento.');
      }

      const sess = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.table_sessions (tenant_id, table_id, opened_by, guest_count, status)
           VALUES ($1,$2,$3,$4,'open') RETURNING id`,
          [tenantId, tbl.id, userId, guestCount]
        )
      ).rows[0];
      const tab = (
        await tx.query(
          `INSERT INTO public.tabs (tenant_id, table_session_id, code, label, tab_type)
           VALUES ($1,$2,$3,$4,'table') RETURNING *`,
          [tenantId, sess.id, tbl.code, label || `Mesa ${tbl.name}`]
        )
      ).rows[0];
      await tx.query(`UPDATE public.tables SET status = 'occupied', updated_at = now() WHERE id = $1`, [tbl.id]);
      eventBus.publish(tenantId, 'table.updated', { tableId: tbl.id, status: 'occupied', openedBy: userId });
      return { sessionId: sess.id, tab };
    });
    res.status(201).json(result);
  } catch (err) {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// Lançar rodada / pedido de mesa (Garçom)
tablesRouter.post('/tables/:id/orders', requirePermission('orders.create'), async (req, res, next) => {
  try {
    const body = z
      .object({
        tabId: z.string().uuid().optional(),
        notes: z.string().optional(),
        items: z
          .array(z.object({ productId: z.string().uuid(), quantity: z.number().int().min(1), notes: z.string().optional() }))
          .min(1),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const result = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const tbl = (await tx.query<any>('SELECT * FROM public.tables WHERE id = $1 AND tenant_id = $2', [req.params.id, tenantId])).rows[0];
      if (!tbl) throw new HttpError(404, 'Mesa não encontrada.');
      let sess = (
        await tx.query<{ id: string }>(
          `SELECT id FROM public.table_sessions WHERE table_id = $1 AND tenant_id = $2 AND status <> 'closed' ORDER BY opened_at DESC LIMIT 1`,
          [tbl.id, tenantId]
        )
      ).rows[0];
      if (!sess) {
        sess = (
          await tx.query<{ id: string }>(
            `INSERT INTO public.table_sessions (tenant_id, table_id, opened_by, status) VALUES ($1,$2,$3,'open') RETURNING id`,
            [tenantId, tbl.id, userId]
          )
        ).rows[0];
        await tx.query(`UPDATE public.tables SET status = 'occupied' WHERE id = $1`, [tbl.id]);
      }
      let tabId = body.tabId;
      if (!tabId) {
        const tb = (
          await tx.query<{ id: string }>(
            `SELECT id FROM public.tabs WHERE table_session_id = $1 AND tenant_id = $2 AND status <> 'closed' LIMIT 1`,
            [sess.id, tenantId]
          )
        ).rows[0];
        tabId = tb?.id;
        if (!tabId) {
          tabId = (
            await tx.query<{ id: string }>(
              `INSERT INTO public.tabs (tenant_id, table_session_id, code, label, tab_type) VALUES ($1,$2,$3,$4,'table') RETURNING id`,
              [tenantId, sess.id, tbl.code, `Mesa ${tbl.name}`]
            )
          ).rows[0].id;
        }
      }
      const roundRes = await tx.query<{ c: string }>(
        'SELECT count(*)::text AS c FROM public.orders WHERE table_session_id = $1 AND tenant_id = $2',
        [sess.id, tenantId]
      );
      return createPersistedOrder(tx, {
        tenantId,
        items: body.items,
        fulfillmentType: 'dine_in',
        channel: 'table',
        customerName: tbl.name,
        paymentMethod: 'on_delivery',
        tableId: tbl.id,
        tableSessionId: sess.id,
        tabId,
        roundNumber: Number(roundRes.rows[0].c) + 1,
        notes: body.notes ?? null,
        createdBy: userId,
      });
    });
    res.status(201).json(result);
  } catch (err) {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// Transferir ou juntar mesa
tablesRouter.post('/tables/:id/transfer', requirePermission('orders.create'), async (req, res, next) => {
  try {
    const { targetTableId } = z.object({ targetTableId: z.string().uuid() }).parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const target = await tx.query(
        `SELECT id FROM public.tables WHERE id = $1 AND tenant_id = $2 LIMIT 1`,
        [targetTableId, tenantId]
      );
      if (!target.rows[0]) {
        throw new HttpError(404, 'Mesa de destino não encontrada neste restaurante.');
      }
      await tx.query(
        `UPDATE public.table_sessions SET table_id = $1 WHERE table_id = $2 AND tenant_id = $3 AND status <> 'closed'`,
        [targetTableId, req.params.id, tenantId]
      );
      await tx.query(
        `UPDATE public.orders SET table_id = $1 WHERE table_id = $2 AND tenant_id = $3 AND status NOT IN ('delivered','picked_up','cancelled')`,
        [targetTableId, req.params.id, tenantId]
      );
      await tx.query(`UPDATE public.tables SET status = 'free', updated_at = now() WHERE id = $1 AND tenant_id = $2`, [
        req.params.id,
        tenantId,
      ]);
      await tx.query(`UPDATE public.tables SET status = 'occupied', updated_at = now() WHERE id = $1 AND tenant_id = $2`, [
        targetTableId,
        tenantId,
      ]);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Remover item de comanda com autorização e auditoria
tablesRouter.post('/tabs/:tabId/items/:itemId/remove', requirePermission('orders.cancel'), async (req, res, next) => {
  try {
    const { reason } = z.object({ reason: z.string().min(3).max(200) }).parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query(
        `UPDATE public.tab_items SET removed_at = now(), removed_by = $1, removal_reason = $2
          WHERE id = $3 AND tab_id = $4 AND tenant_id = $5`,
        [userId, reason, req.params.itemId, req.params.tabId, tenantId]
      );
      await tx.query(
        `UPDATE public.tabs SET total_cents = (
           SELECT COALESCE(SUM(line_total_cents), 0) FROM public.tab_items WHERE tab_id = $1 AND removed_at IS NULL
         ) WHERE id = $1 AND tenant_id = $2`,
        [req.params.tabId, tenantId]
      );
      await tx.query(
        `INSERT INTO public.audit_logs (tenant_id, actor_user_id, actor_role, action, entity_type, entity_id, justification)
         VALUES ($1,$2,$3,'tab.item_removed','tab_item',$4,$5)`,
        [tenantId, userId, req.auth!.activeRoleSlug, req.params.itemId, reason]
      );
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Pagamento parcial / fechamento de comanda com divisão de conta
tablesRouter.post('/tabs/:tabId/pay', requirePermission('orders.create'), async (req, res, next) => {
  try {
    const body = z
      .object({
        method: z.enum(['cash', 'pix', 'debit_card', 'credit_card']),
        amountCents: z.number().int().positive(),
        splitPeople: z.number().int().min(1).max(30).optional(),
        closeIfPaid: z.boolean().default(true),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const result = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const tbRes = await tx.query<{ id: string; table_session_id: string | null; total_cents: number; paid_cents: number }>(
        'SELECT id, table_session_id, total_cents, paid_cents FROM public.tabs WHERE id = $1 AND tenant_id = $2 LIMIT 1',
        [req.params.tabId, tenantId]
      );
      const tab = tbRes.rows[0];
      if (!tab) throw new HttpError(404, 'Comanda não encontrada.');

      await tx.query(
        `INSERT INTO public.payments (tenant_id, tab_id, method, amount_cents, status, provider, created_by)
         VALUES ($1,$2,$3,$4,'confirmed','manual',$5)`,
        [tenantId, tab.id, body.method, body.amountCents, userId]
      );

      const newPaid = tab.paid_cents + body.amountCents;
      const fullyPaid = newPaid >= tab.total_cents;
      await tx.query(
        `UPDATE public.tabs
            SET paid_cents = $1,
                status = CASE WHEN $2 AND $3 THEN 'closed' ELSE status END,
                closed_at = CASE WHEN $2 AND $3 THEN now() ELSE closed_at END
          WHERE id = $4 AND tenant_id = $5`,
        [newPaid, fullyPaid, body.closeIfPaid, tab.id, tenantId]
      );

      if (fullyPaid && body.closeIfPaid && tab.table_session_id) {
        const tsRes = await tx.query<{ table_id: string }>(
          `UPDATE public.table_sessions SET status = 'closed', closed_by = $1, closed_at = now()
            WHERE id = $2 AND tenant_id = $3 RETURNING table_id`,
          [userId, tab.table_session_id, tenantId]
        );
        if (tsRes.rows[0]) {
          await tx.query(`UPDATE public.tables SET status = 'free', updated_at = now() WHERE id = $1`, [
            tsRes.rows[0].table_id,
          ]);
        }
      }

      return {
        totalCents: tab.total_cents,
        paidCents: newPaid,
        remainingCents: Math.max(0, tab.total_cents - newPaid),
        closed: fullyPaid && body.closeIfPaid,
        perPersonCents: body.splitPeople ? Math.ceil(tab.total_cents / body.splitPeople) : undefined,
      };
    });
    res.json(result);
  } catch (err) {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// Reservas e Lista de Espera
tablesRouter.get('/reservations', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const data = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const reservations = (
        await tx.query(
          `SELECT r.*, t.name AS table_name, a.name AS area_name
             FROM public.reservations r
             LEFT JOIN public.tables t ON t.id = r.table_id
             LEFT JOIN public.dining_areas a ON a.id = r.area_id
            WHERE r.tenant_id = $1
            ORDER BY r.reservation_date DESC, r.reservation_time ASC`,
          [tenantId]
        )
      ).rows;
      const waitlist = (
        await tx.query(
          `SELECT * FROM public.waitlist WHERE tenant_id = $1 ORDER BY position ASC, created_at ASC`,
          [tenantId]
        )
      ).rows;
      return { reservations, waitlist };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

tablesRouter.post('/reservations', requirePermission('orders.create'), async (req, res, next) => {
  try {
    const body = z
      .object({
        customerName: z.string().min(2),
        customerPhone: z.string().min(8),
        partySize: z.number().int().min(1).max(30),
        reservationDate: z.string(),
        reservationTime: z.string(),
        shift: z.string().default('jantar'),
        tableId: z.string().uuid().optional().nullable(),
        notes: z.string().optional(),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const reservation = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return (
        await tx.query(
          `INSERT INTO public.reservations (tenant_id, customer_name, customer_phone, party_size, reservation_date, reservation_time, shift, table_id, notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
          [tenantId, body.customerName, body.customerPhone, body.partySize, body.reservationDate, body.reservationTime, body.shift, body.tableId ?? null, body.notes ?? null]
        )
      ).rows[0];
    });
    res.status(201).json({ reservation });
  } catch (err) {
    next(err);
  }
});

tablesRouter.post('/waitlist', requirePermission('orders.create'), async (req, res, next) => {
  try {
    const body = z
      .object({
        customerName: z.string().min(2),
        customerPhone: z.string().min(8),
        partySize: z.number().int().min(1).max(20),
        estimatedWaitMinutes: z.number().int().min(5).max(240).default(20),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const entry = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const posRes = await tx.query<{ next_pos: number }>(
        `SELECT COALESCE(MAX(position), 0) + 1 AS next_pos FROM public.waitlist WHERE tenant_id = $1 AND status IN ('waiting','notified')`,
        [tenantId]
      );
      return (
        await tx.query(
          `INSERT INTO public.waitlist (tenant_id, customer_name, customer_phone, party_size, position, estimated_wait_minutes)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
          [tenantId, body.customerName, body.customerPhone, body.partySize, Number(posRes.rows[0].next_pos), body.estimatedWaitMinutes]
        )
      ).rows[0];
    });
    res.status(201).json({ entry });
  } catch (err) {
    next(err);
  }
});
