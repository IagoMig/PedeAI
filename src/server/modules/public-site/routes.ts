import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { eventBus } from '../../lib/events.js';
import { calculateOrderTotals, createPersistedOrder, HttpError } from '../orders/order-engine.js';
import { calculateKmDeliveryFee, extractDeliveryKmConfig } from '../delivery/km-pricing.js';
import { isStoreOpenNow, normalizePhone } from '../../../shared/utils.js';

export const publicSiteRouter = Router();

// Entrega pública de mídia persistida no PostgreSQL (banners, logos e fotos de produtos)
publicSiteRouter.get('/media/:assetId', async (req, res, next) => {
  try {
    const assetId = String(req.params.assetId || '').trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(assetId)) {
      res.status(404).end();
      return;
    }
    const asset = await db.withSystemTx(async (tx) => {
      return (
        await tx.query<{ mime_type: string; data_base64: string | null }>(
          `SELECT mime_type, data_base64 FROM public.file_assets WHERE id = $1 LIMIT 1`,
          [assetId]
        )
      ).rows[0];
    });
    if (!asset || !asset.data_base64) {
      res.status(404).end();
      return;
    }
    const buf = Buffer.from(asset.data_base64, 'base64');
    res.setHeader('Content-Type', asset.mime_type || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Content-Length', String(buf.length));
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

// Planos públicos para o website institucional
publicSiteRouter.get('/plans', async (_req, res, next) => {
  try {
    const plans = await db.withSystemTx(async (tx) => {
      return (
        await tx.query(
          'SELECT * FROM public.plans WHERE is_public = true ORDER BY sort_order ASC'
        )
      ).rows;
    });
    res.json({ plans });
  } catch (err) {
    next(err);
  }
});

// Contato comercial (leads reais gravados no banco)
publicSiteRouter.post('/leads', async (req, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().min(2).max(120),
        email: z.string().email().max(160),
        phone: z.string().max(30).optional(),
        restaurantName: z.string().max(120).optional(),
        city: z.string().max(100).optional(),
        message: z.string().max(1000).optional(),
      })
      .parse(req.body);
    const lead = await db.withSystemTx(async (tx) => {
      return (
        await tx.query(
          `INSERT INTO public.commercial_leads (name, email, phone, restaurant_name, city, message)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, created_at`,
          [body.name, body.email, body.phone ?? null, body.restaurantName ?? null, body.city ?? null, body.message ?? null]
        )
      ).rows[0];
    });
    res.status(201).json({ ok: true, leadId: lead.id });
  } catch (err) {
    next(err);
  }
});

async function resolvePublicRestaurantBySlug(slug: string) {
  return db.withSystemTx(async (tx) => {
    const r = await tx.query<{ id: string; slug: string; is_active: boolean }>(
      'SELECT id, slug, is_active FROM public.restaurants WHERE slug = $1 LIMIT 1',
      [slug.toLowerCase().trim()]
    );
    return r.rows[0] ?? null;
  });
}

// Carregar loja pública pelo slug (sem login obrigatório!)
publicSiteRouter.get('/stores/:slug', async (req, res, next) => {
  try {
    const found = await resolvePublicRestaurantBySlug(req.params.slug);
    if (!found) {
      res.status(404).json({ error: 'Restaurante não encontrado.' });
      return;
    }

    const data = await db.withPublicStoreTx(found.id, async (tx) => {
      const rest = (
        await tx.query<any>(
          `SELECT id, slug, name, phone, establishment_type, address_line, neighborhood,
                  city, state, logo_url, cover_url, brand_color, is_active, is_open_override,
                  is_demo, prep_time_minutes, packaging_fee_cents, service_fee_bps,
                  business_hours, accepted_payments, fulfillment_modes
             FROM public.restaurants WHERE id = $1 LIMIT 1`,
          [found.id]
        )
      ).rows[0];

      const categories = (
        await tx.query(
          `SELECT id, name, description, sort_order
             FROM public.menu_categories
            WHERE tenant_id = $1 AND is_visible = true
            ORDER BY sort_order ASC, created_at ASC`,
          [found.id]
        )
      ).rows;

      const products = (
        await tx.query(
          `SELECT p.id, p.category_id, p.name, p.description, p.image_url, p.price_cents,
                  p.availability_status, p.is_featured, p.is_combo, p.tags,
                  (SELECT COALESCE(json_agg(json_build_object(
                    'id', v.id, 'name', v.name, 'price_cents', v.price_cents, 'is_default', v.is_default
                  ) ORDER BY v.sort_order), '[]'::json)
                     FROM public.product_variants v WHERE v.product_id = p.id AND v.is_active = true) AS variants,
                  (SELECT COALESCE(json_agg(json_build_object(
                    'id', mg.id, 'name', mg.name, 'is_required', mg.is_required,
                    'min_select', mg.min_select, 'max_select', mg.max_select,
                    'allow_multiple', mg.allow_multiple,
                    'modifiers', (SELECT COALESCE(json_agg(json_build_object(
                      'id', m.id, 'name', m.name, 'price_cents', m.price_cents
                    ) ORDER BY m.sort_order), '[]'::json)
                      FROM public.modifiers m WHERE m.group_id = mg.id AND m.is_active = true)
                  ) ORDER BY pmg.sort_order), '[]'::json)
                     FROM public.product_modifier_groups pmg
                     JOIN public.modifier_groups mg ON mg.id = pmg.modifier_group_id
                    WHERE pmg.product_id = p.id) AS modifier_groups
             FROM public.products p
            WHERE p.tenant_id = $1
              AND p.availability_status IN ('active', 'sold_out')
              AND 'online_store' = ANY(p.available_channels)
            ORDER BY p.is_featured DESC, p.sort_order ASC, p.created_at ASC`,
          [found.id]
        )
      ).rows;

      const deliveryZones = (
        await tx.query(
          `SELECT id, neighborhood, municipality, state, fee_cents, min_order_cents, estimated_minutes
             FROM public.delivery_zones
            WHERE tenant_id = $1 AND is_active = true
            ORDER BY neighborhood ASC`,
          [found.id]
        )
      ).rows;

      const kmCfg = extractDeliveryKmConfig(rest.settings);
      return {
        restaurant: {
          ...rest,
          isOpenNow: isStoreOpenNow(rest.business_hours, rest.is_open_override),
          deliveryKmConfig: kmCfg
            ? { enabled: true, maxRadiusKm: kmCfg.maxRadiusKm, tiers: kmCfg.tiers }
            : { enabled: false, maxRadiusKm: 0, tiers: [] },
        },
        categories,
        products,
        deliveryZones,
      };
    });

    res.setHeader('Cache-Control', 'public, max-age=10, s-maxage=20, stale-while-revalidate=60');
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Estimar taxa de entrega por KM no cardápio público (CEP / Rua / Bairro)
publicSiteRouter.post('/stores/:slug/estimate-km-delivery', async (req, res, next) => {
  try {
    const found = await resolvePublicRestaurantBySlug(req.params.slug);
    if (!found) {
      res.status(404).json({ error: 'Restaurante não encontrado.' });
      return;
    }
    const body = z
      .object({
        postalCode: z.string().optional().nullable(),
        street: z.string().optional().nullable(),
        number: z.string().optional().nullable(),
        neighborhood: z.string().optional().nullable(),
      })
      .parse(req.body ?? {});

    const rest = await db.withPublicStoreTx(found.id, async (tx) => {
      return (
        await tx.query<{ settings: Record<string, unknown> | null; city: string | null; state: string | null }>(
          'SELECT settings, city, state FROM public.restaurants WHERE id = $1 LIMIT 1',
          [found.id]
        )
      ).rows[0];
    });
    const kmCfg = extractDeliveryKmConfig(rest?.settings);
    if (!kmCfg) {
      res.json({ enabled: false, deliverable: false });
      return;
    }
    const result = await calculateKmDeliveryFee(kmCfg, {
      postalCode: body.postalCode,
      street: body.street,
      number: body.number,
      neighborhood: body.neighborhood,
      city: rest?.city,
      state: rest?.state || 'SP',
    });
    res.json({ enabled: true, ...result });
  } catch (err) {
    next(err);
  }
});

const cartCalcSchema = z.object({
  items: z.array(
    z.object({
      productId: z.string().uuid(),
      variantId: z.string().uuid().optional().nullable(),
      quantity: z.number().int().min(1).max(99),
      modifierIds: z.array(z.string().uuid()).optional(),
      notes: z.string().max(300).optional(),
    })
  ),
  fulfillmentType: z.enum(['delivery', 'pickup', 'dine_in']).default('delivery'),
  neighborhood: z.string().optional().nullable(),
  deliveryAddress: z
    .object({
      postalCode: z.string().optional().nullable(),
      street: z.string().optional().nullable(),
      number: z.string().optional().nullable(),
      neighborhood: z.string().optional().nullable(),
    })
    .optional()
    .nullable(),
  couponCode: z.string().optional().nullable(),
  customerPhone: z.string().optional().nullable(),
});

// Cálculo oficial do carrinho no backend (frontend nunca decide preços!)
publicSiteRouter.post('/stores/:slug/cart/calculate', async (req, res, next) => {
  try {
    const found = await resolvePublicRestaurantBySlug(req.params.slug);
    if (!found) {
      res.status(404).json({ error: 'Restaurante não encontrado.' });
      return;
    }
    const body = cartCalcSchema.parse(req.body);
    const calc = await db.withPublicStoreTx(found.id, async (tx) => {
      return calculateOrderTotals(tx, {
        tenantId: found.id,
        items: body.items,
        fulfillmentType: body.fulfillmentType,
        channel: body.fulfillmentType === 'dine_in' ? 'qr_code' : 'online_store',
        neighborhood: body.neighborhood,
        deliveryAddress: body.deliveryAddress,
        couponCode: body.couponCode,
        customerPhone: body.customerPhone,
      });
    });
    res.json(calc);
  } catch (err) {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    next(err);
  }
});

const checkoutSchema = cartCalcSchema.extend({
  customerName: z.string().min(2).max(120),
  customerPhone: z.string().min(8).max(30),
  customerEmail: z.string().email().optional().nullable(),
  deliveryAddress: z
    .object({
      street: z.string().min(2),
      number: z.string().min(1),
      complement: z.string().optional(),
      referencePoint: z.string().optional(),
      postalCode: z.string().optional(),
    })
    .optional()
    .nullable(),
  paymentMethod: z.enum(['pix', 'cash', 'debit_card', 'credit_card', 'online', 'on_delivery']),
  changeForCents: z.number().int().min(0).optional().nullable(),
  scheduledFor: z.string().optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
  idempotencyKey: z.string().min(8).max(120).optional(),
  marketingOptIn: z.boolean().optional(),
  channel: z.enum(['online_store', 'whatsapp_human']).optional(),
});

// Checkout público sem cadastro obrigatório — ignora qualquer preço vindo do frontend
publicSiteRouter.post('/stores/:slug/orders', async (req, res, next) => {
  try {
    const found = await resolvePublicRestaurantBySlug(req.params.slug);
    if (!found) {
      res.status(404).json({ error: 'Restaurante não encontrado.' });
      return;
    }
    const body = checkoutSchema.parse(req.body);
    const result = await db.withPublicStoreTx(found.id, async (tx) => {
      return createPersistedOrder(tx, {
        tenantId: found.id,
        items: body.items,
        fulfillmentType: body.fulfillmentType,
        channel: body.channel ?? 'online_store',
        neighborhood: body.neighborhood,
        couponCode: body.couponCode,
        customerName: body.customerName,
        customerPhone: body.customerPhone,
        customerEmail: body.customerEmail,
        deliveryAddress: body.deliveryAddress ?? null,
        paymentMethod: body.paymentMethod,
        changeForCents: body.changeForCents ?? null,
        scheduledFor: body.scheduledFor ?? null,
        notes: body.notes ?? null,
        idempotencyKey: body.idempotencyKey,
        marketingOptIn: body.marketingOptIn,
      });
    });

    res.status(result.deduplicated ? 200 : 201).json({
      order: result.order,
      trackingUrl: `/${found.slug}/pedido/${result.order.tracking_token}`,
      deduplicated: result.deduplicated,
      paymentNotice:
        body.paymentMethod === 'online'
          ? 'Pagamento online em modo sandbox local (aguardando credenciais do provedor).'
          : undefined,
    });
  } catch (err) {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    next(err);
  }
});

// Acompanhamento público do pedido por token seguro
publicSiteRouter.get('/stores/:slug/orders/track/:trackingToken', async (req, res, next) => {
  try {
    const found = await resolvePublicRestaurantBySlug(req.params.slug);
    if (!found) {
      res.status(404).json({ error: 'Restaurante não encontrado.' });
      return;
    }
    const data = await db.withPublicStoreTx(found.id, async (tx) => {
      const oRes = await tx.query<any>(
        `SELECT o.id, o.order_number, o.status, o.fulfillment_type, o.customer_name,
                o.neighborhood, o.subtotal_cents, o.discount_cents, o.delivery_fee_cents,
                o.packaging_fee_cents, o.service_fee_cents, o.total_cents, o.payment_method,
                o.payment_status, o.scheduled_for, o.created_at, o.updated_at,
                r.name AS restaurant_name, r.prep_time_minutes, c.name AS courier_name
           FROM public.orders o
           JOIN public.restaurants r ON r.id = o.tenant_id
           LEFT JOIN public.couriers c ON c.id = o.courier_id
          WHERE o.tenant_id = $1 AND o.tracking_token = $2
          LIMIT 1`,
        [found.id, req.params.trackingToken]
      );
      const order = oRes.rows[0];
      if (!order) return null;
      const items = (
        await tx.query(
          `SELECT product_name, variant_name, quantity, line_total_cents, notes
             FROM public.order_items WHERE order_id = $1 AND tenant_id = $2`,
          [order.id, found.id]
        )
      ).rows;
      const events = (
        await tx.query(
          `SELECT status, note, created_at FROM public.delivery_events
            WHERE order_id = $1 AND tenant_id = $2 ORDER BY created_at DESC`,
          [order.id, found.id]
        )
      ).rows;
      return { order, items, deliveryEvents: events };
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

// Repetir último pedido (consulta opcional por telefone)
publicSiteRouter.get('/stores/:slug/repeat-order', async (req, res, next) => {
  try {
    const phone = typeof req.query.phone === 'string' ? normalizePhone(req.query.phone) : '';
    if (phone.length < 8) {
      res.status(400).json({ error: 'Informe um telefone válido.' });
      return;
    }
    const found = await resolvePublicRestaurantBySlug(req.params.slug);
    if (!found) {
      res.status(404).json({ error: 'Restaurante não encontrado.' });
      return;
    }
    const last = await db.withPublicStoreTx(found.id, async (tx) => {
      const oRes = await tx.query<{ id: string; order_number: number; created_at: string }>(
        `SELECT id, order_number, created_at FROM public.orders
          WHERE tenant_id = $1 AND customer_phone = $2 AND status <> 'cancelled'
          ORDER BY created_at DESC LIMIT 1`,
        [found.id, phone]
      );
      if (!oRes.rows[0]) return null;
      const items = (
        await tx.query(
          `SELECT product_id, variant_id, product_name, quantity, unit_price_cents
             FROM public.order_items WHERE order_id = $1 AND tenant_id = $2 AND product_id IS NOT NULL`,
          [oRes.rows[0].id, found.id]
        )
      ).rows;
      return { order: oRes.rows[0], items };
    });
    res.json({ lastOrder: last });
  } catch (err) {
    next(err);
  }
});

// Pedido de mesa via QR Code criptográfico (impede alterar mesa/tenant pela URL)
publicSiteRouter.get('/table/:qrToken', async (req, res, next) => {
  try {
    const meta = await db.withSystemTx(async (tx) => {
      const r = await tx.query<{ id: string; tenant_id: string; name: string; code: string; status: string }>(
        'SELECT id, tenant_id, name, code, status FROM public.tables WHERE qr_token = $1 LIMIT 1',
        [req.params.qrToken]
      );
      return r.rows[0] ?? null;
    });
    if (!meta) {
      res.status(404).json({ error: 'QR Code de mesa inválido ou desativado.' });
      return;
    }

    const data = await db.withPublicStoreTx(meta.tenant_id, async (tx) => {
      const rest = (
        await tx.query('SELECT id, slug, name, brand_color, service_fee_bps FROM public.restaurants WHERE id = $1', [
          meta.tenant_id,
        ])
      ).rows[0];
      const categories = (
        await tx.query(
          `SELECT id, name, sort_order FROM public.menu_categories
            WHERE tenant_id = $1 AND is_visible = true ORDER BY sort_order ASC`,
          [meta.tenant_id]
        )
      ).rows;
      const products = (
        await tx.query(
          `SELECT id, category_id, name, description, image_url, price_cents, availability_status
             FROM public.products
            WHERE tenant_id = $1 AND availability_status = 'active' AND 'qr_code' = ANY(available_channels)
            ORDER BY sort_order ASC`,
          [meta.tenant_id]
        )
      ).rows;
      const sessionRes = await tx.query<{ id: string }>(
        `SELECT id FROM public.table_sessions WHERE tenant_id = $1 AND table_id = $2 AND status <> 'closed' ORDER BY opened_at DESC LIMIT 1`,
        [meta.tenant_id, meta.id]
      );
      const orders = sessionRes.rows[0]
        ? (
            await tx.query(
              `SELECT id, order_number, round_number, status, total_cents, created_at
                 FROM public.orders WHERE table_session_id = $1 AND tenant_id = $2 ORDER BY created_at DESC`,
              [sessionRes.rows[0].id, meta.tenant_id]
            )
          ).rows
        : [];
      return { table: meta, restaurant: rest, categories, products, orders };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

publicSiteRouter.post('/table/:qrToken/orders', async (req, res, next) => {
  try {
    const body = z
      .object({
        customerName: z.string().min(1).max(80).default('Mesa'),
        notes: z.string().max(400).optional(),
        items: z
          .array(
            z.object({
              productId: z.string().uuid(),
              quantity: z.number().int().min(1).max(99),
              notes: z.string().max(240).optional(),
            })
          )
          .min(1),
      })
      .parse(req.body);

    const meta = await db.withSystemTx(async (tx) => {
      const r = await tx.query<{ id: string; tenant_id: string; name: string; code: string }>(
        'SELECT id, tenant_id, name, code FROM public.tables WHERE qr_token = $1 LIMIT 1',
        [req.params.qrToken]
      );
      return r.rows[0] ?? null;
    });
    if (!meta) {
      res.status(404).json({ error: 'QR Code de mesa inválido.' });
      return;
    }

    const result = await db.withPublicStoreTx(meta.tenant_id, async (tx) => {
      // Abrir sessão de mesa e comanda automaticamente se não existir
      let sessRes = await tx.query<{ id: string }>(
        `SELECT id FROM public.table_sessions WHERE tenant_id = $1 AND table_id = $2 AND status <> 'closed' ORDER BY opened_at DESC LIMIT 1`,
        [meta.tenant_id, meta.id]
      );
      let tableSessionId = sessRes.rows[0]?.id;
      if (!tableSessionId) {
        tableSessionId = (
          await tx.query<{ id: string }>(
            `INSERT INTO public.table_sessions (tenant_id, table_id, status) VALUES ($1,$2,'open') RETURNING id`,
            [meta.tenant_id, meta.id]
          )
        ).rows[0].id;
        await tx.query(`UPDATE public.tables SET status = 'occupied', updated_at = now() WHERE id = $1`, [meta.id]);
      }

      let tabRes = await tx.query<{ id: string }>(
        `SELECT id FROM public.tabs WHERE tenant_id = $1 AND table_session_id = $2 AND status <> 'closed' ORDER BY opened_at ASC LIMIT 1`,
        [meta.tenant_id, tableSessionId]
      );
      let tabId = tabRes.rows[0]?.id;
      if (!tabId) {
        tabId = (
          await tx.query<{ id: string }>(
            `INSERT INTO public.tabs (tenant_id, table_session_id, code, label, tab_type)
             VALUES ($1,$2,$3,$4,'table') RETURNING id`,
            [meta.tenant_id, tableSessionId, meta.code, `Mesa ${meta.name}`]
          )
        ).rows[0].id;
      }

      const roundRes = await tx.query<{ cnt: string }>(
        'SELECT count(*)::text AS cnt FROM public.orders WHERE table_session_id = $1 AND tenant_id = $2',
        [tableSessionId, meta.tenant_id]
      );
      const roundNumber = Number(roundRes.rows[0].cnt) + 1;

      return createPersistedOrder(tx, {
        tenantId: meta.tenant_id,
        items: body.items,
        fulfillmentType: 'dine_in',
        channel: 'qr_code',
        customerName: `${body.customerName} (${meta.name})`,
        paymentMethod: 'on_delivery',
        notes: body.notes ?? null,
        tableId: meta.id,
        tableSessionId,
        tabId,
        roundNumber,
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

publicSiteRouter.post('/table/:qrToken/request', async (req, res, next) => {
  try {
    const { type } = z.object({ type: z.enum(['waiter', 'bill']) }).parse(req.body);
    const meta = await db.withSystemTx(async (tx) => {
      const r = await tx.query<{ id: string; tenant_id: string; name: string }>(
        'SELECT id, tenant_id, name FROM public.tables WHERE qr_token = $1 LIMIT 1',
        [req.params.qrToken]
      );
      return r.rows[0] ?? null;
    });
    if (!meta) {
      res.status(404).json({ error: 'Mesa não encontrada.' });
      return;
    }
    await db.withPublicStoreTx(meta.tenant_id, async (tx) => {
      if (type === 'bill') {
        await tx.query(`UPDATE public.tables SET status = 'awaiting_payment', updated_at = now() WHERE id = $1`, [
          meta.id,
        ]);
      }
      // Identificar o garçom que abriu a mesa para direcionar a notificação e o modal apenas a ele
      const sessRow = (
        await tx.query<{ opened_by: string | null }>(
          `SELECT opened_by FROM public.table_sessions WHERE table_id = $1 AND tenant_id = $2 AND status <> 'closed' ORDER BY opened_at DESC LIMIT 1`,
          [meta.id, meta.tenant_id]
        )
      ).rows[0];
      const targetUserId = sessRow?.opened_by ?? null;

      const title = type === 'bill' ? `Conta solicitada — ${meta.name}` : `Chamado de garçom — ${meta.name}`;
      const body =
        type === 'bill'
          ? `O cliente da ${meta.name} pediu a conta.`
          : `A ${meta.name} está chamando o garçom.`;
      await tx.query(
        `INSERT INTO public.notifications (tenant_id, type, title, body, severity, link_url, target_user_id)
         VALUES ($1,$2,$3,$4,'warning','/app/salao',$5)`,
        [meta.tenant_id, type === 'bill' ? 'table.bill' : 'table.call_waiter', title, body, targetUserId]
      );
      eventBus.publish(meta.tenant_id, 'table.call_waiter', {
        tableId: meta.id,
        tableName: meta.name,
        type,
        title,
        body,
        targetUserId,
      });
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
