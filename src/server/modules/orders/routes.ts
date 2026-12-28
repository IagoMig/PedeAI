import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { eventBus } from '../../lib/events.js';
import { requirePermission, requireTenant } from '../auth/middleware.js';
import {
  createPersistedOrder,
  enqueuePrintJobsForOrder,
  HttpError,
  reverseLoyaltyForCancelledOrder,
} from './order-engine.js';
import { enqueueOrderStatusNotification } from '../whatsapp/message-queue.js';

export const ordersRouter = Router();
ordersRouter.use(requireTenant);

// Stream SSE de tempo real isolado estritamente ao tenant da sessão
ordersRouter.get('/events/stream', requirePermission('orders.view'), (req, res) => {
  const tenantId = req.auth!.activeTenantId!;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`retry: 5000\nevent: connected\ndata: ${JSON.stringify({ tenantId, ts: new Date().toISOString() })}\n\n`);

  const keepAlive = setInterval(() => {
    try {
      res.write(': heartbeat\n\n');
    } catch {
      clearInterval(keepAlive);
    }
  }, 15000);

  const unsubscribe = eventBus.subscribe(tenantId, res);

  // Na Vercel Serverless (limite de 30s), encerra o stream graciosamente aos 22s para o EventSource reconectar sem timeout
  const vercelCloseTimer = process.env.VERCEL
    ? setTimeout(() => {
        clearInterval(keepAlive);
        unsubscribe();
        try {
          res.end();
        } catch {
          // ignore
        }
      }, 22000)
    : null;

  req.on('close', () => {
    clearInterval(keepAlive);
    if (vercelCloseTimer) clearTimeout(vercelCloseTimer);
    unsubscribe();
  });
});

ordersRouter.get('/orders', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const channel = typeof req.query.channel === 'string' ? req.query.channel : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : undefined;
    const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 80)));

    const rows = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const conds: string[] = ['o.tenant_id = $1'];
      const params: unknown[] = [tenantId];
      if (status && status !== 'all') {
        if (status === 'active') {
          conds.push(`o.status IN ('new','confirmed','preparing','ready','out_for_delivery')`);
        } else {
          params.push(status);
          conds.push(`o.status = $${params.length}`);
        }
      }
      if (channel && channel !== 'all') {
        params.push(channel);
        conds.push(`o.channel = $${params.length}`);
      }
      if (search) {
        params.push(`%${search}%`);
        conds.push(
          `(o.customer_name ILIKE $${params.length} OR o.customer_phone ILIKE $${params.length} OR o.order_number::text ILIKE $${params.length})`
        );
      }
      params.push(limit);
      const q = await tx.query(
        `SELECT o.*, c.name AS courier_name, t.name AS table_name,
                (SELECT json_agg(json_build_object(
                  'id', oi.id,
                  'productId', oi.product_id,
                  'productName', oi.product_name,
                  'productImageUrl', p.image_url,
                  'variantName', oi.variant_name,
                  'quantity', oi.quantity,
                  'unitPriceCents', oi.unit_price_cents,
                  'modifiersTotalCents', oi.modifiers_total_cents,
                  'lineTotalCents', oi.line_total_cents,
                  'notes', oi.notes,
                  'modifiers', (
                    SELECT COALESCE(json_agg(json_build_object(
                      'groupName', m.group_name,
                      'modifierName', m.modifier_name,
                      'priceCents', m.price_cents
                    )), '[]'::json)
                    FROM public.order_item_modifiers m
                    WHERE m.order_item_id = oi.id
                  )
                ) ORDER BY oi.created_at)
                 FROM public.order_items oi
                 LEFT JOIN public.products p ON p.id = oi.product_id
                WHERE oi.order_id = o.id) AS items
           FROM public.orders o
           LEFT JOIN public.couriers c ON c.id = o.courier_id
           LEFT JOIN public.tables t ON t.id = o.table_id
          WHERE ${conds.join(' AND ')}
          ORDER BY (CASE WHEN o.priority = 'high' THEN 0 ELSE 1 END), o.created_at DESC
          LIMIT $${params.length}`,
        params
      );
      return q.rows;
    });

    res.json({ orders: rows });
  } catch (err) {
    next(err);
  }
});

ordersRouter.get('/orders/:id', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const data = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const orderRes = await tx.query(
        `SELECT o.*, c.name AS courier_name, t.name AS table_name
           FROM public.orders o
           LEFT JOIN public.couriers c ON c.id = o.courier_id
           LEFT JOIN public.tables t ON t.id = o.table_id
          WHERE o.id = $1 AND o.tenant_id = $2 LIMIT 1`,
        [req.params.id, tenantId]
      );
      if (!orderRes.rows[0]) return null;
      const itemsRes = await tx.query(
        `SELECT oi.*, p.image_url AS product_image_url,
                (SELECT json_agg(json_build_object(
                  'groupName', m.group_name, 'modifierName', m.modifier_name, 'priceCents', m.price_cents
                )) FROM public.order_item_modifiers m WHERE m.order_item_id = oi.id) AS modifiers
           FROM public.order_items oi
           LEFT JOIN public.products p ON p.id = oi.product_id
          WHERE oi.order_id = $1 AND oi.tenant_id = $2
          ORDER BY oi.created_at ASC`,
        [req.params.id, tenantId]
      );
      const eventsRes = await tx.query(
        `SELECT oe.*, u.full_name AS actor_name
           FROM public.order_events oe
           LEFT JOIN public.users u ON u.id = oe.actor_user_id
          WHERE oe.order_id = $1 AND oe.tenant_id = $2
          ORDER BY oe.created_at DESC`,
        [req.params.id, tenantId]
      );
      const printRes = await tx.query(
        `SELECT id, status, ticket_type, is_reprint, attempts, last_error, created_at, printed_at
           FROM public.print_jobs
          WHERE order_id = $1 AND tenant_id = $2
          ORDER BY created_at DESC`,
        [req.params.id, tenantId]
      );
      return { order: orderRes.rows[0], items: itemsRes.rows, events: eventsRes.rows, printJobs: printRes.rows };
    });
    if (!data) {
      res.status(404).json({ error: 'Pedido não encontrado.' });
      return;
    }
    res.json(data);
  } catch (err) {
    next(err);
  }
});

const manualOrderSchema = z.object({
  customerName: z.string().min(1).max(120),
  customerPhone: z.string().max(30).optional().nullable(),
  channel: z.enum(['phone', 'counter', 'pos', 'whatsapp_human', 'table', 'manual', 'marketplace']).default('manual'),
  fulfillmentType: z.enum(['delivery', 'pickup', 'dine_in', 'counter']).default('counter'),
  neighborhood: z.string().optional().nullable(),
  deliveryAddress: z.record(z.unknown()).optional().nullable(),
  paymentMethod: z.enum(['pix', 'cash', 'debit_card', 'credit_card', 'online', 'on_delivery']).default('pix'),
  changeForCents: z.number().int().min(0).optional().nullable(),
  couponCode: z.string().optional().nullable(),
  manualDiscountCents: z.number().int().min(0).optional(),
  notes: z.string().max(500).optional().nullable(),
  scheduledFor: z.string().optional().nullable(),
  tableId: z.string().uuid().optional().nullable(),
  idempotencyKey: z.string().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        variantId: z.string().uuid().optional().nullable(),
        quantity: z.number().int().min(1).max(99),
        modifierIds: z.array(z.string().uuid()).optional(),
        notes: z.string().max(300).optional(),
      })
    )
    .min(1),
});

ordersRouter.post('/orders', requirePermission('orders.create'), async (req, res, next) => {
  try {
    const body = manualOrderSchema.parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    if (body.manualDiscountCents && body.manualDiscountCents > 0) {
      const canDiscount =
        req.auth!.activeRoleSlug === 'owner' ||
        req.auth!.activeRoleSlug === 'admin' ||
        req.auth!.permissions.includes('orders.discount');
      if (!canDiscount) {
        res.status(403).json({ error: 'Sem permissão para aplicar desconto manual.' });
        return;
      }
    }

    const result = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return createPersistedOrder(tx, {
        tenantId,
        ...body,
        createdBy: userId,
      });
    });

    res.status(result.deduplicated ? 200 : 201).json(result);
  } catch (err) {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    next(err);
  }
});

ordersRouter.patch('/orders/:id/status', requirePermission('orders.status'), async (req, res, next) => {
  try {
    const { status } = z
      .object({
        status: z.enum([
          'new',
          'confirmed',
          'preparing',
          'ready',
          'out_for_delivery',
          'delivered',
          'picked_up',
        ]),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const updated = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const completed = status === 'delivered' || status === 'picked_up';
      const r = await tx.query<{
        id: string;
        order_number: number;
        status: string;
        customer_phone: string | null;
        fulfillment_type: string;
        table_id: string | null;
        table_session_id: string | null;
      }>(
        `UPDATE public.orders
            SET status = $1,
                completed_at = CASE WHEN $2 THEN now() ELSE completed_at END,
                updated_at = now()
          WHERE id = $3 AND tenant_id = $4 AND status <> 'cancelled'
          RETURNING id, order_number, status, customer_phone, fulfillment_type, table_id, table_session_id`,
        [status, completed, req.params.id, tenantId]
      );
      if (!r.rows[0]) return null;

      await enqueueOrderStatusNotification(tx, {
        tenantId,
        orderId: r.rows[0].id,
        orderNumber: r.rows[0].order_number,
        status,
        customerPhone: r.rows[0].customer_phone,
        fulfillmentType: r.rows[0].fulfillment_type,
      });

      await tx.query(
        `INSERT INTO public.order_events (tenant_id, order_id, event_type, actor_user_id, payload)
         VALUES ($1,$2,'order.status_changed',$3,$4)`,
        [tenantId, req.params.id, userId, JSON.stringify({ status })]
      );

      if (status === 'ready') {
        await tx.query(
          `UPDATE public.kitchen_tickets SET status = 'ready', ready_at = COALESCE(ready_at, now()), updated_at = now()
            WHERE order_id = $1 AND tenant_id = $2`,
          [req.params.id, tenantId]
        );
        if (r.rows[0].table_id || r.rows[0].table_session_id) {
          const tblMeta = (
            await tx.query<{ table_name: string | null; opened_by: string | null }>(
              `SELECT tbl.name AS table_name, ts.opened_by
                 FROM public.tables tbl
                 LEFT JOIN public.table_sessions ts
                   ON ts.id = COALESCE($2::uuid, (SELECT id FROM public.table_sessions WHERE table_id = tbl.id AND status <> 'closed' ORDER BY opened_at DESC LIMIT 1))
                WHERE tbl.id = $1
                LIMIT 1`,
              [r.rows[0].table_id, r.rows[0].table_session_id]
            )
          ).rows[0];
          const tableName = tblMeta?.table_name || 'Mesa';
          const targetUserId = tblMeta?.opened_by ?? null;
          const title = `Pedido #${r.rows[0].order_number} pronto — ${tableName}`;
          const body = `Retire na cozinha e leve para ${tableName}.`;
          await tx.query(
            `INSERT INTO public.notifications (tenant_id, type, title, body, severity, link_url, target_user_id)
             VALUES ($1,'table.order_ready',$2,$3,'success','/app/salao',$4)`,
            [tenantId, title, body, targetUserId]
          );
          eventBus.publish(tenantId, 'table.order_ready', {
            orderId: r.rows[0].id,
            orderNumber: r.rows[0].order_number,
            tableId: r.rows[0].table_id,
            tableName,
            targetUserId,
            title,
            body,
          });
        } else {
          await tx.query(
            `INSERT INTO public.notifications (tenant_id, type, title, body, severity, link_url)
             VALUES ($1,'order.ready',$2,'Pedido pronto para retirada ou despacho.','success','/app/pedidos')`,
            [tenantId, `Pedido #${r.rows[0].order_number} pronto`]
          );
        }
      } else if (status === 'preparing') {
        await tx.query(
          `UPDATE public.kitchen_tickets SET status = 'preparing', started_at = COALESCE(started_at, now()), updated_at = now()
            WHERE order_id = $1 AND tenant_id = $2 AND status = 'new'`,
          [req.params.id, tenantId]
        );
      }

      eventBus.publish(tenantId, 'order.status_changed', {
        orderId: r.rows[0].id,
        orderNumber: r.rows[0].order_number,
        status,
      });
      return r.rows[0];
    });

    if (!updated) {
      res.status(404).json({ error: 'Pedido não encontrado ou já cancelado.' });
      return;
    }
    res.json({ order: updated });
  } catch (err) {
    next(err);
  }
});

ordersRouter.post('/orders/:id/cancel', requirePermission('orders.cancel'), async (req, res, next) => {
  try {
    const { reason } = z.object({ reason: z.string().min(3).max(300) }).parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const cancelled = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const r = await tx.query<{
        id: string;
        order_number: number;
        customer_phone: string | null;
        fulfillment_type: string;
      }>(
        `UPDATE public.orders
            SET status = 'cancelled', cancel_reason = $1, updated_at = now()
          WHERE id = $2 AND tenant_id = $3 AND status <> 'cancelled'
          RETURNING id, order_number, customer_phone, fulfillment_type`,
        [reason.trim(), req.params.id, tenantId]
      );
      if (!r.rows[0]) return null;

      await enqueueOrderStatusNotification(tx, {
        tenantId,
        orderId: r.rows[0].id,
        orderNumber: r.rows[0].order_number,
        status: 'cancelled',
        customerPhone: r.rows[0].customer_phone,
        fulfillmentType: r.rows[0].fulfillment_type,
      });

      await reverseLoyaltyForCancelledOrder(tx, tenantId, req.params.id);

      await tx.query(
        `INSERT INTO public.order_events (tenant_id, order_id, event_type, actor_user_id, payload)
         VALUES ($1,$2,'order.cancelled',$3,$4)`,
        [tenantId, req.params.id, userId, JSON.stringify({ reason: reason.trim() })]
      );
      await tx.query(
        `INSERT INTO public.audit_logs (tenant_id, actor_user_id, actor_role, action, entity_type, entity_id, justification)
         VALUES ($1,$2,$3,'order.cancel','order',$4,$5)`,
        [tenantId, userId, req.auth!.activeRoleSlug, req.params.id, reason.trim()]
      );
      await tx.query(
        `INSERT INTO public.notifications (tenant_id, type, title, body, severity, link_url)
         VALUES ($1,'order.cancelled',$2,$3,'warning','/app/pedidos')`,
        [tenantId, `Pedido #${r.rows[0].order_number} cancelado`, reason.trim()]
      );

      eventBus.publish(tenantId, 'order.cancelled', {
        orderId: r.rows[0].id,
        orderNumber: r.rows[0].order_number,
        reason: reason.trim(),
      });
      return r.rows[0];
    });

    if (!cancelled) {
      res.status(404).json({ error: 'Pedido não encontrado ou já cancelado.' });
      return;
    }
    res.json({ ok: true, order: cancelled });
  } catch (err) {
    next(err);
  }
});

ordersRouter.patch('/orders/:id/priority', requirePermission('orders.status'), async (req, res, next) => {
  try {
    const { priority } = z.object({ priority: z.enum(['normal', 'high']) }).parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query(
        'UPDATE public.orders SET priority = $1, updated_at = now() WHERE id = $2 AND tenant_id = $3',
        [priority, req.params.id, tenantId]
      );
      await tx.query(
        'UPDATE public.kitchen_tickets SET priority = $1, updated_at = now() WHERE order_id = $2 AND tenant_id = $3',
        [priority, req.params.id, tenantId]
      );
    });
    res.json({ ok: true, priority });
  } catch (err) {
    next(err);
  }
});

ordersRouter.patch('/orders/:id/edit', requirePermission('orders.create'), async (req, res, next) => {
  try {
    const body = z
      .object({
        notes: z.string().max(500).optional(),
        paymentMethod: z.string().optional(),
        reason: z.string().min(3).max(200),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query(
        `UPDATE public.orders
            SET notes = COALESCE($1, notes),
                payment_method = COALESCE($2, payment_method),
                updated_at = now()
          WHERE id = $3 AND tenant_id = $4`,
        [body.notes ?? null, body.paymentMethod ?? null, req.params.id, tenantId]
      );
      await tx.query(
        `INSERT INTO public.order_events (tenant_id, order_id, event_type, actor_user_id, payload)
         VALUES ($1,$2,'order.edited',$3,$4)`,
        [tenantId, req.params.id, userId, JSON.stringify({ reason: body.reason, notes: body.notes, paymentMethod: body.paymentMethod })]
      );
      await tx.query(
        `INSERT INTO public.audit_logs (tenant_id, actor_user_id, actor_role, action, entity_type, entity_id, justification)
         VALUES ($1,$2,$3,'order.edit','order',$4,$5)`,
        [tenantId, userId, req.auth!.activeRoleSlug, req.params.id, body.reason]
      );
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

ordersRouter.post('/orders/:id/reprint', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const oRes = await tx.query<any>(
        'SELECT * FROM public.orders WHERE id = $1 AND tenant_id = $2 LIMIT 1',
        [req.params.id, tenantId]
      );
      const o = oRes.rows[0];
      if (!o) throw new HttpError(404, 'Pedido não encontrado.');
      const itemsRes = await tx.query<any>(
        'SELECT * FROM public.order_items WHERE order_id = $1 AND tenant_id = $2',
        [o.id, tenantId]
      );
      await enqueuePrintJobsForOrder(tx, {
        tenantId,
        orderId: o.id,
        orderNumber: o.order_number,
        channel: o.channel,
        fulfillmentType: o.fulfillment_type,
        customerName: o.customer_name,
        customerPhone: o.customer_phone,
        neighborhood: o.neighborhood,
        deliveryAddress: o.delivery_address,
        items: itemsRes.rows.map((i) => ({
          productId: i.product_id,
          productName: i.product_name,
          variantId: i.variant_id,
          variantName: i.variant_name,
          kitchenStationId: i.kitchen_station_id,
          quantity: i.quantity,
          unitPriceCents: i.unit_price_cents,
          modifiersTotalCents: i.modifiers_total_cents,
          lineTotalCents: i.line_total_cents,
          notes: i.notes,
          modifiers: [],
          categoryId: null,
        })),
        subtotalCents: o.subtotal_cents,
        discountCents: o.discount_cents,
        deliveryFeeCents: o.delivery_fee_cents,
        packagingFeeCents: o.packaging_fee_cents,
        serviceFeeCents: o.service_fee_cents,
        totalCents: o.total_cents,
        paymentMethod: o.payment_method,
        notes: o.notes,
        isReprint: true,
        requestedBy: userId,
      });
      await tx.query(
        `INSERT INTO public.audit_logs (tenant_id, actor_user_id, actor_role, action, entity_type, entity_id, justification)
         VALUES ($1,$2,$3,'order.reprint','order',$4,'Reimpressão manual pelo painel')`,
        [tenantId, userId, req.auth!.activeRoleSlug, o.id]
      );
    });
    res.json({ ok: true, message: 'Comanda enviada para reimpressão com registro de auditoria.' });
  } catch (err) {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    next(err);
  }
});
