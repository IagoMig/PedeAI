import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { requirePermission, requireTenant } from '../auth/middleware.js';

export const financeRouter = Router();
financeRouter.use(requireTenant);

// Financeiro completo — distingue explicitamente faturamento bruto, receita líquida, despesas e resultado estimado
financeRouter.get('/finance/overview', requirePermission('finance.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const period = typeof req.query.period === 'string' ? req.query.period : 'month';

    const intervalSql =
      period === 'today'
        ? "date_trunc('day', now())"
        : period === 'week'
          ? "now() - interval '7 days'"
          : period === 'year'
            ? "date_trunc('year', now())"
            : "date_trunc('month', now())";

    const data = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const ordersAgg = (
        await tx.query<any>(
          `SELECT
             count(*) FILTER (WHERE status <> 'cancelled')::int AS valid_orders,
             count(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_orders,
             COALESCE(SUM(subtotal_cents) FILTER (WHERE status <> 'cancelled'), 0)::int AS gross_subtotal_cents,
             COALESCE(SUM(delivery_fee_cents) FILTER (WHERE status <> 'cancelled'), 0)::int AS delivery_fees_cents,
             COALESCE(SUM(discount_cents) FILTER (WHERE status <> 'cancelled'), 0)::int AS discounts_cents,
             COALESCE(SUM(total_cents) FILTER (WHERE status <> 'cancelled'), 0)::int AS net_revenue_cents,
             COALESCE(SUM(total_cents) FILTER (WHERE status = 'cancelled'), 0)::int AS cancelled_cents
           FROM public.orders
          WHERE tenant_id = $1 AND created_at >= ${intervalSql}`,
          [tenantId]
        )
      ).rows[0];

      const expensesAgg = (
        await tx.query<any>(
          `SELECT
             COALESCE(SUM(amount_cents) FILTER (WHERE status = 'paid'), 0)::int AS paid_expenses_cents,
             COALESCE(SUM(amount_cents) FILTER (WHERE status IN ('pending','overdue')), 0)::int AS pending_expenses_cents,
             COALESCE(SUM(amount_cents) FILTER (WHERE status <> 'cancelled'), 0)::int AS total_expenses_cents
           FROM public.expenses
          WHERE tenant_id = $1 AND due_date >= (${intervalSql})::date`,
          [tenantId]
        )
      ).rows[0];

      const byChannel = (
        await tx.query(
          `SELECT channel, count(*)::int AS orders_count, COALESCE(SUM(total_cents), 0)::int AS total_cents
             FROM public.orders
            WHERE tenant_id = $1 AND status <> 'cancelled' AND created_at >= ${intervalSql}
            GROUP BY channel ORDER BY total_cents DESC`,
          [tenantId]
        )
      ).rows;

      const byPayment = (
        await tx.query(
          `SELECT payment_method, count(*)::int AS orders_count, COALESCE(SUM(total_cents), 0)::int AS total_cents
             FROM public.orders
            WHERE tenant_id = $1 AND status <> 'cancelled' AND created_at >= ${intervalSql}
            GROUP BY payment_method ORDER BY total_cents DESC`,
          [tenantId]
        )
      ).rows;

      const expenses = (
        await tx.query(
          'SELECT * FROM public.expenses WHERE tenant_id = $1 ORDER BY due_date DESC, created_at DESC LIMIT 60',
          [tenantId]
        )
      ).rows;

      const reconciliations = (
        await tx.query(
          'SELECT * FROM public.reconciliation_records WHERE tenant_id = $1 ORDER BY reference_date DESC LIMIT 20',
          [tenantId]
        )
      ).rows;

      const topProducts = (
        await tx.query(
          `SELECT oi.product_name, SUM(oi.quantity)::int AS qty, SUM(oi.line_total_cents)::int AS revenue_cents
             FROM public.order_items oi
             JOIN public.orders o ON o.id = oi.order_id
            WHERE oi.tenant_id = $1 AND o.status <> 'cancelled' AND o.created_at >= ${intervalSql}
            GROUP BY oi.product_name
            ORDER BY revenue_cents DESC LIMIT 10`,
          [tenantId]
        )
      ).rows;

      const dailySeries = (
        await tx.query(
          `SELECT to_char(gs.day, 'DD/MM') AS label,
                  COALESCE(COUNT(o.id), 0)::int AS orders_count,
                  COALESCE(SUM(o.total_cents), 0)::int AS revenue_cents
             FROM generate_series(
               date_trunc('day', now()) - interval '6 days',
               date_trunc('day', now()),
               interval '1 day'
             ) AS gs(day)
             LEFT JOIN public.orders o
               ON o.tenant_id = $1
              AND o.status <> 'cancelled'
              AND date_trunc('day', o.created_at) = gs.day
            GROUP BY gs.day
            ORDER BY gs.day ASC`,
          [tenantId]
        )
      ).rows;

      const grossRevenueCents = ordersAgg.gross_subtotal_cents + ordersAgg.delivery_fees_cents;
      const netRevenueCents = ordersAgg.net_revenue_cents;
      const estimatedOperatingResultCents = netRevenueCents - expensesAgg.total_expenses_cents;

      return {
        period,
        summary: {
          validOrders: ordersAgg.valid_orders,
          cancelledOrders: ordersAgg.cancelled_orders,
          averageTicketCents: ordersAgg.valid_orders > 0 ? Math.floor(netRevenueCents / ordersAgg.valid_orders) : 0,
          grossRevenueCents,
          discountsCents: ordersAgg.discounts_cents,
          deliveryFeesCents: ordersAgg.delivery_fees_cents,
          cancelledCents: ordersAgg.cancelled_cents,
          netRevenueCents,
          paidExpensesCents: expensesAgg.paid_expenses_cents,
          pendingExpensesCents: expensesAgg.pending_expenses_cents,
          totalExpensesCents: expensesAgg.total_expenses_cents,
          estimatedOperatingResultCents,
        },
        dailySeries,
        byChannel,
        byPayment,
        topProducts,
        expenses,
        reconciliations,
      };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

financeRouter.post('/finance/expenses', requirePermission('finance.view'), async (req, res, next) => {
  try {
    const body = z
      .object({
        category: z.string().min(2).max(60),
        description: z.string().min(2).max(160),
        amountCents: z.number().int().positive(),
        dueDate: z.string(),
        recurrence: z.enum(['none', 'weekly', 'monthly', 'yearly']).default('none'),
        status: z.enum(['pending', 'paid']).default('pending'),
        paymentMethod: z.string().optional(),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const expense = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return (
        await tx.query(
          `INSERT INTO public.expenses (tenant_id, category, description, amount_cents, due_date, recurrence, status, paid_at, payment_method, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7, CASE WHEN $7 = 'paid' THEN now() ELSE NULL END, $8, $9) RETURNING *`,
          [tenantId, body.category, body.description, body.amountCents, body.dueDate, body.recurrence, body.status, body.paymentMethod ?? null, userId]
        )
      ).rows[0];
    });
    res.status(201).json({ expense });
  } catch (err) {
    next(err);
  }
});

financeRouter.patch('/finance/expenses/:id/pay', requirePermission('finance.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query(
        `UPDATE public.expenses SET status = 'paid', paid_at = now(), updated_at = now()
          WHERE id = $1 AND tenant_id = $2`,
        [req.params.id, tenantId]
      );
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ÁREA ESTRATÉGICA: MINHA ECONOMIA
financeRouter.get('/minha-economia', requirePermission('finance.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const period = typeof req.query.period === 'string' ? req.query.period : 'month';
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : null;
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : null;

    const data = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const rest = (
        await tx.query<{ reference_commission_bps: number; eligible_savings_channels: string[]; name: string }>(
          'SELECT reference_commission_bps, eligible_savings_channels, name FROM public.restaurants WHERE id = $1',
          [tenantId]
        )
      ).rows[0];

      const rateBps = Number(rest.reference_commission_bps ?? 1200);
      const eligibleChannels = rest.eligible_savings_channels ?? ['online_store', 'whatsapp_ai', 'whatsapp_human', 'qr_code'];

      let dateFilter = `created_at >= date_trunc('month', now())`;
      const params: unknown[] = [tenantId, eligibleChannels];
      if (period === 'today') dateFilter = `created_at >= date_trunc('day', now())`;
      else if (period === 'week') dateFilter = `created_at >= now() - interval '7 days'`;
      else if (period === 'year') dateFilter = `created_at >= date_trunc('year', now())`;
      else if (period === 'all') dateFilter = 'TRUE';
      else if (period === 'custom' && startDate && endDate) {
        params.push(startDate, endDate);
        dateFilter = `created_at::date >= $3::date AND created_at::date <= $4::date`;
      }

      const agg = (
        await tx.query<{ orders_count: string; eligible_volume_cents: string }>(
          `SELECT count(*)::text AS orders_count,
                  COALESCE(SUM(total_cents), 0)::text AS eligible_volume_cents
             FROM public.orders
            WHERE tenant_id = $1
              AND status <> 'cancelled'
              AND channel = ANY($2::text[])
              AND ${dateFilter}`,
          params
        )
      ).rows[0];

      const eligibleVolumeCents = Number(agg.eligible_volume_cents);
      const estimatedSavingsCents = Math.floor((eligibleVolumeCents * rateBps) / 10000);

      const history = (
        await tx.query<{ month_key: string; volume_cents: string; orders_count: string }>(
          `SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month_key,
                  COALESCE(SUM(total_cents), 0)::text AS volume_cents,
                  count(*)::text AS orders_count
             FROM public.orders
            WHERE tenant_id = $1
              AND status <> 'cancelled'
              AND channel = ANY($2::text[])
            GROUP BY 1
            ORDER BY 1 DESC
            LIMIT 12`,
          [tenantId, eligibleChannels]
        )
      ).rows.map((r) => ({
        month: r.month_key,
        ordersCount: Number(r.orders_count),
        volumeCents: Number(r.volume_cents),
        estimatedSavingsCents: Math.floor((Number(r.volume_cents) * rateBps) / 10000),
      }));

      return {
        period,
        referenceCommissionBps: rateBps,
        referenceCommissionPercent: rateBps / 100,
        eligibleChannels,
        eligibleOrdersCount: Number(agg.orders_count),
        eligibleVolumeCents,
        estimatedSavingsCents,
        history,
        methodology:
          'Este valor é uma estimativa calculada multiplicando o volume de pedidos concluídos/ativos nos canais diretos elegíveis pela taxa de comissão de referência configurada pelo próprio restaurante. Não representa economia efetiva comprovada.',
      };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

financeRouter.patch('/minha-economia/config', requirePermission('finance.view'), async (req, res, next) => {
  try {
    const body = z
      .object({
        referenceCommissionPercent: z.number().min(0).max(40),
        eligibleChannels: z.array(z.string()).min(1).optional(),
      })
      .parse(req.body);
    const bps = Math.round(body.referenceCommissionPercent * 100);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query(
        `UPDATE public.restaurants
            SET reference_commission_bps = $1,
                eligible_savings_channels = COALESCE($2, eligible_savings_channels),
                updated_at = now()
          WHERE id = $3`,
        [bps, body.eligibleChannels ?? null, tenantId]
      );
    });
    res.json({ ok: true, referenceCommissionBps: bps });
  } catch (err) {
    next(err);
  }
});
