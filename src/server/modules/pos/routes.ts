import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { requirePermission, requireTenant } from '../auth/middleware.js';
import { createPersistedOrder, HttpError } from '../orders/order-engine.js';

export const posRouter = Router();
posRouter.use(requireTenant);

posRouter.get('/cash/status', requirePermission('cash.manage'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const data = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const registers = (await tx.query('SELECT * FROM public.cash_registers WHERE tenant_id = $1', [tenantId])).rows;
      const openSession = (
        await tx.query(
          `SELECT cs.*, u.full_name AS operator_name
             FROM public.cash_sessions cs
             LEFT JOIN public.users u ON u.id = cs.operator_user_id
            WHERE cs.tenant_id = $1 AND cs.status = 'open'
            ORDER BY cs.opened_at DESC LIMIT 1`,
          [tenantId]
        )
      ).rows[0] ?? null;
      const movements = openSession
        ? (
            await tx.query(
              `SELECT * FROM public.cash_movements WHERE cash_session_id = $1 AND tenant_id = $2 ORDER BY created_at DESC`,
              [openSession.id, tenantId]
            )
          ).rows
        : [];
      const history = (
        await tx.query(
          `SELECT cs.*, u.full_name AS operator_name
             FROM public.cash_sessions cs
             LEFT JOIN public.users u ON u.id = cs.operator_user_id
            WHERE cs.tenant_id = $1
            ORDER BY cs.opened_at DESC LIMIT 20`,
          [tenantId]
        )
      ).rows;
      return { registers, openSession, movements, history };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

posRouter.post('/cash/open', requirePermission('cash.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        registerId: z.string().uuid().optional(),
        openingFloatCents: z.number().int().min(0),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const session = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      let regId = body.registerId;
      if (!regId) {
        const reg = (await tx.query<{ id: string }>('SELECT id FROM public.cash_registers WHERE tenant_id = $1 LIMIT 1', [tenantId])).rows[0];
        regId = reg?.id;
        if (!regId) {
          regId = (
            await tx.query<{ id: string }>(
              `INSERT INTO public.cash_registers (tenant_id, name) VALUES ($1,'Caixa Principal') RETURNING id`,
              [tenantId]
            )
          ).rows[0].id;
        }
      }
      const already = await tx.query(
        `SELECT id FROM public.cash_sessions WHERE tenant_id = $1 AND register_id = $2 AND status = 'open'`,
        [tenantId, regId]
      );
      if (already.rows[0]) throw new HttpError(409, 'Já existe uma sessão de caixa aberta.');

      return (
        await tx.query(
          `INSERT INTO public.cash_sessions (tenant_id, register_id, operator_user_id, opening_float_cents, expected_cash_cents, status)
           VALUES ($1,$2,$3,$4,$4,'open') RETURNING *`,
          [tenantId, regId, userId, body.openingFloatCents]
        )
      ).rows[0];
    });
    res.status(201).json({ session });
  } catch (err) {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    next(err);
  }
});

posRouter.post('/cash/movement', requirePermission('cash.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        cashSessionId: z.string().uuid(),
        movementType: z.enum(['suprimento', 'sangria']),
        amountCents: z.number().int().positive(),
        reason: z.string().min(2).max(200),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const result = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const mov = (
        await tx.query(
          `INSERT INTO public.cash_movements (tenant_id, cash_session_id, movement_type, payment_method, amount_cents, reason, created_by)
           VALUES ($1,$2,$3,'cash',$4,$5,$6) RETURNING *`,
          [tenantId, body.cashSessionId, body.movementType, body.amountCents, body.reason.trim(), userId]
        )
      ).rows[0];
      const delta = body.movementType === 'suprimento' ? body.amountCents : -body.amountCents;
      const sess = (
        await tx.query(
          `UPDATE public.cash_sessions SET expected_cash_cents = expected_cash_cents + $1
            WHERE id = $2 AND tenant_id = $3 AND status = 'open' RETURNING *`,
          [delta, body.cashSessionId, tenantId]
        )
      ).rows[0];
      return { movement: mov, session: sess };
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

posRouter.post('/cash/close', requirePermission('cash.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        cashSessionId: z.string().uuid(),
        countedCashCents: z.number().int().min(0),
        notes: z.string().max(400).optional(),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const session = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const sRes = await tx.query<{ expected_cash_cents: number }>(
        `SELECT expected_cash_cents FROM public.cash_sessions WHERE id = $1 AND tenant_id = $2 AND status = 'open'`,
        [body.cashSessionId, tenantId]
      );
      if (!sRes.rows[0]) throw new HttpError(404, 'Sessão de caixa aberta não encontrada.');
      const diff = body.countedCashCents - sRes.rows[0].expected_cash_cents;
      return (
        await tx.query(
          `UPDATE public.cash_sessions
              SET status = 'closed',
                  counted_cash_cents = $1,
                  difference_cents = $2,
                  notes = $3,
                  closed_at = now()
            WHERE id = $4 AND tenant_id = $5 RETURNING *`,
          [body.countedCashCents, diff, body.notes ?? null, body.cashSessionId, tenantId]
        )
      ).rows[0];
    });
    res.json({ session });
  } catch (err) {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// Venda rápida PDV com múltiplos pagamentos (pagamento dividido) e troco
posRouter.post('/pos/sale', requirePermission('orders.create'), async (req, res, next) => {
  try {
    const body = z
      .object({
        customerName: z.string().default('Consumidor Balcão'),
        customerPhone: z.string().optional().nullable(),
        fulfillmentType: z.enum(['counter', 'pickup', 'dine_in', 'delivery']).default('counter'),
        neighborhood: z.string().optional().nullable(),
        couponCode: z.string().optional().nullable(),
        manualDiscountCents: z.number().int().min(0).default(0),
        notes: z.string().optional().nullable(),
        items: z
          .array(
            z.object({
              productId: z.string().uuid(),
              variantId: z.string().uuid().optional().nullable(),
              quantity: z.number().int().min(1),
              modifierIds: z.array(z.string().uuid()).optional(),
              notes: z.string().optional(),
            })
          )
          .min(1),
        tenders: z
          .array(
            z.object({
              method: z.enum(['cash', 'pix', 'debit_card', 'credit_card']),
              amountCents: z.number().int().positive(),
              receivedCents: z.number().int().positive().optional(),
            })
          )
          .min(1),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    if (body.manualDiscountCents > 0) {
      const canDiscount =
        req.auth!.activeRoleSlug === 'owner' ||
        req.auth!.activeRoleSlug === 'admin' ||
        req.auth!.permissions.includes('orders.discount');
      if (!canDiscount) {
        res.status(403).json({ error: 'Sem permissão para aplicar desconto manual no PDV.' });
        return;
      }
    }

    const result = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const openSess = (
        await tx.query<{ id: string }>(
          `SELECT id FROM public.cash_sessions WHERE tenant_id = $1 AND status = 'open' ORDER BY opened_at DESC LIMIT 1`,
          [tenantId]
        )
      ).rows[0];

      const primaryMethod = body.tenders[0].method;
      const created = await createPersistedOrder(tx, {
        tenantId,
        items: body.items,
        fulfillmentType: body.fulfillmentType,
        channel: 'pos',
        customerName: body.customerName,
        customerPhone: body.customerPhone ?? null,
        neighborhood: body.neighborhood ?? null,
        couponCode: body.couponCode ?? null,
        manualDiscountCents: body.manualDiscountCents,
        paymentMethod: primaryMethod,
        notes: body.notes ?? null,
        createdBy: userId,
        cashSessionId: openSess?.id ?? null,
      });

      const tendersTotal = body.tenders.reduce((sum, t) => sum + t.amountCents, 0);
      if (tendersTotal < created.order.total_cents) {
        throw new HttpError(
          400,
          `Soma dos pagamentos (${tendersTotal}) é menor que o total oficial do pedido (${created.order.total_cents}).`
        );
      }

      const tendersSummary: Array<{ method: string; amountCents: number; changeCents: number }> = [];
      for (const t of body.tenders) {
        const changeCents = t.method === 'cash' && t.receivedCents ? Math.max(0, t.receivedCents - t.amountCents) : 0;
        await tx.query(
          `INSERT INTO public.payments (tenant_id, order_id, cash_session_id, method, amount_cents, received_cents, change_cents, status, provider, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'confirmed','manual',$8)`,
          [tenantId, created.order.id, openSess?.id ?? null, t.method, t.amountCents, t.receivedCents ?? t.amountCents, changeCents, userId]
        );
        if (openSess && t.method === 'cash') {
          await tx.query(
            `INSERT INTO public.cash_movements (tenant_id, cash_session_id, movement_type, payment_method, amount_cents, reason, reference_order_id, created_by)
             VALUES ($1,$2,'sale_in','cash',$3,$4,$5,$6)`,
            [tenantId, openSess.id, t.amountCents, `Venda PDV #${created.order.order_number}`, created.order.id, userId]
          );
          await tx.query(
            `UPDATE public.cash_sessions SET expected_cash_cents = expected_cash_cents + $1 WHERE id = $2`,
            [t.amountCents, openSess.id]
          );
        }
        tendersSummary.push({ method: t.method, amountCents: t.amountCents, changeCents });
      }
      return { ...created, tenders: tendersSummary };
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
