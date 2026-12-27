import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { requirePermission, requireTenant } from '../auth/middleware.js';

export const marketingRouter = Router();
marketingRouter.use(requireTenant);

marketingRouter.get('/marketing/overview', requirePermission('coupons.manage'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const data = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const coupons = (await tx.query('SELECT * FROM public.coupons WHERE tenant_id = $1 ORDER BY created_at DESC', [tenantId])).rows;
      const promotions = (await tx.query('SELECT * FROM public.promotions WHERE tenant_id = $1 ORDER BY created_at DESC', [tenantId])).rows;
      const campaigns = (await tx.query('SELECT * FROM public.campaigns WHERE tenant_id = $1 ORDER BY created_at DESC', [tenantId])).rows;
      const loyalty = (
        await tx.query(
          `SELECT la.*, c.name AS customer_name, c.phone AS customer_phone
             FROM public.loyalty_accounts la
             JOIN public.customers c ON c.id = la.customer_id
            WHERE la.tenant_id = $1 ORDER BY la.points_balance DESC LIMIT 50`,
          [tenantId]
        )
      ).rows;
      return { coupons, promotions, campaigns, loyalty };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

marketingRouter.post('/marketing/coupons', requirePermission('coupons.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        code: z.string().min(3).max(30),
        description: z.string().max(200).optional(),
        discountType: z.enum(['percent', 'fixed', 'free_delivery', 'free_item', 'combo']),
        discountValue: z.number().int().min(0),
        maxDiscountCents: z.number().int().min(0).optional().nullable(),
        minOrderCents: z.number().int().min(0).default(0),
        globalLimit: z.number().int().positive().optional().nullable(),
        perCustomerLimit: z.number().int().positive().optional().nullable(),
        firstOrderOnly: z.boolean().default(false),
        isPublic: z.boolean().default(true),
        startsAt: z.string().optional().nullable(),
        endsAt: z.string().optional().nullable(),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const coupon = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return (
        await tx.query(
          `INSERT INTO public.coupons (
             tenant_id, code, description, discount_type, discount_value, max_discount_cents,
             min_order_cents, global_limit, per_customer_limit, first_order_only, is_public, starts_at, ends_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
          [
            tenantId,
            body.code.trim().toUpperCase(),
            body.description ?? null,
            body.discountType,
            body.discountValue,
            body.maxDiscountCents ?? null,
            body.minOrderCents,
            body.globalLimit ?? null,
            body.perCustomerLimit ?? null,
            body.firstOrderOnly,
            body.isPublic,
            body.startsAt ?? null,
            body.endsAt ?? null,
          ]
        )
      ).rows[0];
    });
    res.status(201).json({ coupon });
  } catch (err) {
    next(err);
  }
});

marketingRouter.patch('/marketing/coupons/:id', requirePermission('coupons.manage'), async (req, res, next) => {
  try {
    const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query('UPDATE public.coupons SET is_active = $1, updated_at = now() WHERE id = $2 AND tenant_id = $3', [
        isActive,
        req.params.id,
        tenantId,
      ]);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

marketingRouter.post('/marketing/promotions', requirePermission('coupons.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().min(2).max(100),
        promoType: z.enum(['product_discount', 'category_discount', 'combo', 'buy_x_get_y', 'happy_hour']),
        discountBps: z.number().int().min(0).max(9000).default(1000),
        targetProductId: z.string().uuid().optional().nullable(),
        targetCategoryId: z.string().uuid().optional().nullable(),
        validTimeStart: z.string().optional().nullable(),
        validTimeEnd: z.string().optional().nullable(),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const promotion = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return (
        await tx.query(
          `INSERT INTO public.promotions (tenant_id, name, promo_type, discount_bps, target_product_id, target_category_id, valid_time_start, valid_time_end)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
          [tenantId, body.name, body.promoType, body.discountBps, body.targetProductId ?? null, body.targetCategoryId ?? null, body.validTimeStart ?? null, body.validTimeEnd ?? null]
        )
      ).rows[0];
    });
    res.status(201).json({ promotion });
  } catch (err) {
    next(err);
  }
});

// Campanhas consentidas (respeitam marketing_opt_in = true)
marketingRouter.post('/marketing/campaigns', requirePermission('coupons.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().min(2).max(100),
        campaignType: z.enum(['whatsapp', 'email', 'promotional', 'reactivation', 'inactive', 'first_order', 'loyalty', 'birthday']),
        messageTemplate: z.string().min(5).max(800),
        couponId: z.string().uuid().optional().nullable(),
        scheduledFor: z.string().optional().nullable(),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const campaign = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const eligible = await tx.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM public.customers
          WHERE tenant_id = $1 AND marketing_opt_in = true AND anonymized_at IS NULL`,
        [tenantId]
      );
      const r = await tx.query(
        `INSERT INTO public.campaigns (tenant_id, name, campaign_type, message_template, coupon_id, status, scheduled_for)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [
          tenantId,
          body.name,
          body.campaignType,
          body.messageTemplate,
          body.couponId ?? null,
          body.scheduledFor ? 'scheduled' : 'draft',
          body.scheduledFor ?? null,
        ]
      );
      return { ...r.rows[0], eligibleOptInCustomers: Number(eligible.rows[0].count) };
    });
    res.status(201).json({ campaign });
  } catch (err) {
    next(err);
  }
});
