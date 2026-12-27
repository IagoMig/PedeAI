import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { eventBus } from '../../lib/events.js';
import { requirePermission, requireTenant } from '../auth/middleware.js';
import { enqueueOrderStatusNotification } from '../whatsapp/message-queue.js';

export const kitchenRouter = Router();
kitchenRouter.use(requireTenant);

kitchenRouter.get('/kds/board', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const stationId = typeof req.query.stationId === 'string' && req.query.stationId !== 'all' ? req.query.stationId : null;

    const data = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const stations = (
        await tx.query('SELECT * FROM public.kitchen_stations WHERE tenant_id = $1 ORDER BY sort_order ASC', [tenantId])
      ).rows;

      const params: unknown[] = [tenantId];
      let filter = '';
      if (stationId) {
        params.push(stationId);
        filter = ` AND kt.station_id = $${params.length}`;
      }

      const tickets = (
        await tx.query(
          `SELECT kt.*, o.order_number, o.channel, o.fulfillment_type, o.customer_name, o.notes AS order_notes, o.created_at AS order_created_at
             FROM public.kitchen_tickets kt
             JOIN public.orders o ON o.id = kt.order_id
            WHERE kt.tenant_id = $1
              AND kt.status IN ('new','preparing','ready')
              AND o.status <> 'cancelled'${filter}
            ORDER BY (CASE WHEN kt.priority = 'high' THEN 0 ELSE 1 END), kt.created_at ASC`,
          params
        )
      ).rows;
      return { stations, tickets };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

kitchenRouter.patch('/kds/tickets/:id/status', requirePermission('orders.status'), async (req, res, next) => {
  try {
    const { status } = z.object({ status: z.enum(['new', 'preparing', 'ready', 'dispatched']) }).parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const ticket = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const r = await tx.query<{ id: string; order_id: string; status: string }>(
        `UPDATE public.kitchen_tickets
            SET status = $1,
                started_at = CASE WHEN $1 = 'preparing' THEN COALESCE(started_at, now()) ELSE started_at END,
                ready_at = CASE WHEN $1 = 'ready' THEN COALESCE(ready_at, now()) ELSE ready_at END,
                dispatched_at = CASE WHEN $1 = 'dispatched' THEN now() ELSE dispatched_at END,
                reopened_count = CASE WHEN $1 = 'new' THEN reopened_count + 1 ELSE reopened_count END,
                updated_at = now()
          WHERE id = $2 AND tenant_id = $3
          RETURNING id, order_id, status`,
        [status, req.params.id, tenantId]
      );
      const t = r.rows[0];
      if (!t) return null;

      if (status === 'preparing') {
        const upd = await tx.query<{ order_number: number; customer_phone: string | null; fulfillment_type: string }>(
          `UPDATE public.orders SET status = 'preparing', updated_at = now()
            WHERE id = $1 AND status IN ('new','confirmed')
            RETURNING order_number, customer_phone, fulfillment_type`,
          [t.order_id]
        );
        if (upd.rows[0]) {
          await enqueueOrderStatusNotification(tx, {
            tenantId,
            orderId: t.order_id,
            orderNumber: upd.rows[0].order_number,
            status: 'preparing',
            customerPhone: upd.rows[0].customer_phone,
            fulfillmentType: upd.rows[0].fulfillment_type,
          });
        }
      } else if (status === 'ready') {
        const upd = await tx.query<{ order_number: number; customer_phone: string | null; fulfillment_type: string }>(
          `UPDATE public.orders SET status = 'ready', updated_at = now()
            WHERE id = $1 AND status IN ('new','confirmed','preparing')
            RETURNING order_number, customer_phone, fulfillment_type`,
          [t.order_id]
        );
        if (upd.rows[0]) {
          await enqueueOrderStatusNotification(tx, {
            tenantId,
            orderId: t.order_id,
            orderNumber: upd.rows[0].order_number,
            status: 'ready',
            customerPhone: upd.rows[0].customer_phone,
            fulfillmentType: upd.rows[0].fulfillment_type,
          });
        }
      }
      eventBus.publish(tenantId, 'kds.updated', { ticketId: t.id, orderId: t.order_id, status });
      return t;
    });
    res.json({ ticket });
  } catch (err) {
    next(err);
  }
});
