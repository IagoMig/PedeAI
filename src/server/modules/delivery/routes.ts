import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { requirePermission, requireTenant } from '../auth/middleware.js';
import { lookupNeighborhoodsByCity } from '../../integrations/adapters/index.js';
import {
  calculateKmDeliveryFee,
  extractDeliveryKmConfig,
  geocodeBrazilAddress,
} from './km-pricing.js';

export const deliveryRouter = Router();
deliveryRouter.use(requireTenant);

// Configuração de cálculo de entrega por KM (salva em restaurants.settings.deliveryKmConfig)
deliveryRouter.get('/delivery/km-config', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const row = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return (
        await tx.query<{
          settings: Record<string, unknown>;
          address_line: string | null;
          neighborhood: string | null;
          city: string | null;
          state: string | null;
          postal_code: string | null;
        }>(
          'SELECT settings, address_line, neighborhood, city, state, postal_code FROM public.restaurants WHERE id = $1 LIMIT 1',
          [tenantId]
        )
      ).rows[0];
    });
    res.json({
      config: (row?.settings as any)?.deliveryKmConfig ?? null,
      restaurantAddress: row
        ? [row.address_line, row.neighborhood, row.city, row.state].filter(Boolean).join(', ')
        : '',
      restaurantPostalCode: row?.postal_code ?? '',
    });
  } catch (err) {
    next(err);
  }
});

deliveryRouter.put('/delivery/km-config', requirePermission('settings.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        enabled: z.boolean(),
        originAddress: z.string().min(3).max(250),
        originPostalCode: z.string().max(15).optional().nullable(),
        originLat: z.number().optional().nullable(),
        originLng: z.number().optional().nullable(),
        maxRadiusKm: z.number().min(1).max(100).default(14),
        tiers: z
          .array(
            z.object({
              maxKm: z.number().min(1).max(100),
              feeCents: z.number().int().min(0),
            })
          )
          .min(1),
      })
      .parse(req.body);

    let lat = body.originLat ?? null;
    let lng = body.originLng ?? null;
    if (lat === null || lng === null) {
      const geo = await geocodeBrazilAddress({
        street: body.originAddress,
        postalCode: body.originPostalCode ?? undefined,
      });
      if (!geo) {
        res.status(400).json({
          error: 'Não foi possível localizar as coordenadas do endereço da loja. Informe o endereço completo com cidade/UF ou CEP.',
        });
        return;
      }
      lat = geo.lat;
      lng = geo.lng;
    }

    const sortedTiers = [...body.tiers].sort((a, b) => a.maxKm - b.maxKm);
    const savedConfig = {
      enabled: body.enabled,
      originAddress: body.originAddress.trim(),
      originPostalCode: body.originPostalCode?.trim() || undefined,
      originLat: lat,
      originLng: lng,
      maxRadiusKm: body.maxRadiusKm,
      tiers: sortedTiers,
    };

    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const cur = (
        await tx.query<{ settings: Record<string, unknown> }>(
          'SELECT settings FROM public.restaurants WHERE id = $1 LIMIT 1',
          [tenantId]
        )
      ).rows[0];
      const merged = { ...(cur?.settings || {}), deliveryKmConfig: savedConfig };
      await tx.query(
        'UPDATE public.restaurants SET settings = $1::jsonb, updated_at = now() WHERE id = $2',
        [JSON.stringify(merged), tenantId]
      );
    });

    res.json({ ok: true, config: savedConfig });
  } catch (err) {
    next(err);
  }
});

deliveryRouter.post('/delivery/km-simulate', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const body = z
      .object({
        postalCode: z.string().optional(),
        street: z.string().optional(),
        neighborhood: z.string().optional(),
        city: z.string().optional(),
        state: z.string().optional(),
      })
      .parse(req.body ?? {});
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const rest = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return (
        await tx.query<{ settings: Record<string, unknown>; city: string | null; state: string | null }>(
          'SELECT settings, city, state FROM public.restaurants WHERE id = $1 LIMIT 1',
          [tenantId]
        )
      ).rows[0];
    });
    const kmConfig = extractDeliveryKmConfig(rest?.settings);
    if (!kmConfig) {
      res.status(400).json({ error: 'Cálculo por KM não está ativado ainda.' });
      return;
    }
    const result = await calculateKmDeliveryFee(kmConfig, {
      ...body,
      city: body.city || rest?.city || undefined,
      state: body.state || rest?.state || 'SP',
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Consulta rápida dos bairros de uma cidade (sem gravar ainda, útil para preview no onboarding)
deliveryRouter.get('/delivery/lookup-city', async (req, res, next) => {
  try {
    const city = typeof req.query.city === 'string' ? req.query.city.trim() : '';
    const state = typeof req.query.state === 'string' ? req.query.state.trim().toUpperCase() : undefined;
    if (city.length < 2) {
      res.json({ neighborhoods: [], state: state || 'SP', count: 0 });
      return;
    }
    const lookup = await lookupNeighborhoodsByCity(city, state);
    res.json({ ...lookup, count: lookup.neighborhoods.length });
  } catch (err) {
    next(err);
  }
});

// Bairros e taxas
deliveryRouter.get('/delivery/zones', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const zones = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return (
        await tx.query('SELECT * FROM public.delivery_zones WHERE tenant_id = $1 ORDER BY municipality, neighborhood', [
          tenantId,
        ])
      ).rows;
    });
    res.json({ zones });
  } catch (err) {
    next(err);
  }
});

deliveryRouter.post('/delivery/zones/import', requirePermission('settings.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        municipality: z.string().min(2).max(100),
        state: z.string().max(2).optional(),
        defaultFeeCents: z.number().int().min(0).default(700),
        defaultMinOrderCents: z.number().int().min(0).default(2500),
        defaultEstimatedMinutes: z.number().int().min(10).max(180).default(40),
        replaceExisting: z.boolean().default(false),
      })
      .parse(req.body);
    const lookup = await lookupNeighborhoodsByCity(body.municipality, body.state);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const imported = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      if (body.replaceExisting && lookup.neighborhoods.length > 0) {
        await tx.query('DELETE FROM public.delivery_zones WHERE tenant_id = $1', [tenantId]);
      }
      if (lookup.neighborhoods.length === 0) {
        return { added: 0, totalFound: 0, source: lookup.source };
      }
      const r = await tx.query(
        `INSERT INTO public.delivery_zones (tenant_id, municipality, state, neighborhood, fee_cents, min_order_cents, estimated_minutes, source, is_active)
         SELECT $1, $2, $3, n, $5, $6, $7, $8, true
         FROM unnest($4::text[]) AS t(n)
         ON CONFLICT (tenant_id, municipality, neighborhood) DO NOTHING
         RETURNING id`,
        [
          tenantId,
          lookup.municipality,
          lookup.state,
          lookup.neighborhoods,
          body.defaultFeeCents,
          body.defaultMinOrderCents,
          body.defaultEstimatedMinutes,
          lookup.source,
        ]
      );
      return { added: r.rows.length, totalFound: lookup.neighborhoods.length, source: lookup.source };
    });
    res.status(201).json(imported);
  } catch (err) {
    next(err);
  }
});

deliveryRouter.post('/delivery/zones', requirePermission('settings.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        municipality: z.string().min(2).max(100),
        state: z.string().min(2).max(2).default('SP'),
        neighborhood: z.string().min(2).max(100),
        feeCents: z.number().int().min(0),
        minOrderCents: z.number().int().min(0).default(0),
        estimatedMinutes: z.number().int().min(5).max(180).default(40),
        isActive: z.boolean().default(true),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const zone = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return (
        await tx.query(
          `INSERT INTO public.delivery_zones (tenant_id, municipality, state, neighborhood, fee_cents, min_order_cents, estimated_minutes, source, is_active)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'manual',$8)
           ON CONFLICT (tenant_id, municipality, neighborhood) DO UPDATE
             SET fee_cents = EXCLUDED.fee_cents,
                 min_order_cents = EXCLUDED.min_order_cents,
                 estimated_minutes = EXCLUDED.estimated_minutes,
                 is_active = EXCLUDED.is_active,
                 updated_at = now()
           RETURNING *`,
          [tenantId, body.municipality.trim(), body.state.toUpperCase(), body.neighborhood.trim(), body.feeCents, body.minOrderCents, body.estimatedMinutes, body.isActive]
        )
      ).rows[0];
    });
    res.status(201).json({ zone });
  } catch (err) {
    next(err);
  }
});

deliveryRouter.patch('/delivery/zones/:id', requirePermission('settings.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        feeCents: z.number().int().min(0).optional(),
        minOrderCents: z.number().int().min(0).optional(),
        estimatedMinutes: z.number().int().min(5).max(180).optional(),
        isActive: z.boolean().optional(),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const zone = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return (
        await tx.query(
          `UPDATE public.delivery_zones
              SET fee_cents = COALESCE($1, fee_cents),
                  min_order_cents = COALESCE($2, min_order_cents),
                  estimated_minutes = COALESCE($3, estimated_minutes),
                  is_active = COALESCE($4, is_active),
                  updated_at = now()
            WHERE id = $5 AND tenant_id = $6 RETURNING *`,
          [body.feeCents ?? null, body.minOrderCents ?? null, body.estimatedMinutes ?? null, body.isActive ?? null, req.params.id, tenantId]
        )
      ).rows[0];
    });
    res.json({ zone });
  } catch (err) {
    next(err);
  }
});

deliveryRouter.delete('/delivery/zones/:id', requirePermission('settings.manage'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query('DELETE FROM public.delivery_zones WHERE id = $1 AND tenant_id = $2', [
        req.params.id,
        tenantId,
      ]);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Entregadores e Despacho
deliveryRouter.get('/delivery/couriers', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const data = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const couriers = (
        await tx.query(
          `SELECT c.*,
                  (SELECT count(*)::int FROM public.courier_assignments ca WHERE ca.courier_id = c.id AND ca.status = 'delivered') AS total_deliveries,
                  (SELECT COALESCE(SUM(ca.fee_cents), 0)::int FROM public.courier_assignments ca WHERE ca.courier_id = c.id AND ca.status = 'delivered') AS total_payout_cents
             FROM public.couriers c
            WHERE c.tenant_id = $1
            ORDER BY c.name ASC`,
          [tenantId]
        )
      ).rows;
      const queue = (
        await tx.query(
          `SELECT o.id, o.order_number, o.customer_name, o.neighborhood, o.delivery_address,
                  o.status, o.total_cents, o.delivery_fee_cents, o.courier_id, c.name AS courier_name,
                  o.tracking_token, o.created_at
             FROM public.orders o
             LEFT JOIN public.couriers c ON c.id = o.courier_id
            WHERE o.tenant_id = $1
              AND o.fulfillment_type = 'delivery'
              AND o.status IN ('confirmed','preparing','ready','out_for_delivery')
            ORDER BY o.created_at ASC`,
          [tenantId]
        )
      ).rows;
      return { couriers, dispatchQueue: queue };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

deliveryRouter.post('/delivery/couriers', requirePermission('settings.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().min(2).max(100),
        phone: z.string().min(8).max(30),
        vehicleType: z.enum(['moto', 'bike', 'car', 'on_foot', 'partner']).default('moto'),
        payoutType: z.enum(['per_delivery', 'commission_bps', 'fixed_shift']).default('per_delivery'),
        payoutValue: z.number().int().min(0).default(700),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const courier = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return (
        await tx.query(
          `INSERT INTO public.couriers (tenant_id, name, phone, vehicle_type, payout_type, payout_value)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
          [tenantId, body.name.trim(), body.phone.trim(), body.vehicleType, body.payoutType, body.payoutValue]
        )
      ).rows[0];
    });
    res.status(201).json({ courier });
  } catch (err) {
    next(err);
  }
});

deliveryRouter.post('/delivery/assign', requirePermission('orders.status'), async (req, res, next) => {
  try {
    const body = z
      .object({
        orderId: z.string().uuid(),
        courierId: z.string().uuid(),
        status: z.enum(['assigned', 'picked_up', 'in_route', 'delivered', 'failed']).default('assigned'),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const cRes = await tx.query<{ name: string; payout_type: string; payout_value: number }>(
        'SELECT name, payout_type, payout_value FROM public.couriers WHERE id = $1 AND tenant_id = $2 LIMIT 1',
        [body.courierId, tenantId]
      );
      const courier = cRes.rows[0];
      if (!courier) return;

      const feeCents = courier.payout_type === 'per_delivery' ? courier.payout_value : 0;
      await tx.query(
        'UPDATE public.orders SET courier_id = $1, status = $2, updated_at = now() WHERE id = $3 AND tenant_id = $4',
        [
          body.courierId,
          body.status === 'delivered' ? 'delivered' : body.status === 'in_route' || body.status === 'picked_up' ? 'out_for_delivery' : 'ready',
          body.orderId,
          tenantId,
        ]
      );
      await tx.query(
        `INSERT INTO public.courier_assignments (tenant_id, order_id, courier_id, status, fee_cents, picked_up_at, delivered_at)
         VALUES ($1,$2,$3,$4,$5,
           CASE WHEN $4 IN ('picked_up','in_route','delivered') THEN now() ELSE NULL END,
           CASE WHEN $4 = 'delivered' THEN now() ELSE NULL END)`,
        [tenantId, body.orderId, body.courierId, body.status, feeCents]
      );
      await tx.query(
        `INSERT INTO public.delivery_events (tenant_id, order_id, status, note)
         VALUES ($1,$2,$3,$4)`,
        [tenantId, body.orderId, body.status, `Entregador: ${courier.name}`]
      );
      await tx.query(
        `INSERT INTO public.notifications (tenant_id, type, title, body, severity, link_url)
         VALUES ($1,'courier.assigned','Entregador atribuído',$2,'info','/app/delivery')`,
        [tenantId, `${courier.name} — status: ${body.status}`]
      );
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
