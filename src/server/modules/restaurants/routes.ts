import { Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { db } from '../../db/index.js';
import { requireAuth, requirePermission, requireTenant } from '../auth/middleware.js';
import { provisionRestaurantDefaults } from '../auth/routes.js';
import { RESERVED_SLUGS, ROLE_IDS } from '../../../shared/constants.js';
import { slugify } from '../../../shared/utils.js';
import { generateOpaqueToken, hashPassword, sha256Hex } from '../../lib/security.js';
import { getSystemAdapterCatalog, lookupNeighborhoodsByCity } from '../../integrations/adapters/index.js';

export const restaurantsRouter = Router();

const uploadDir = path.resolve(
  process.env.UPLOAD_DIR || (process.env.VERCEL ? '/tmp/pedeai-uploads' : './data/uploads')
);
fs.mkdirSync(uploadDir, { recursive: true });

const mediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = ['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype);
    cb(null, ok);
  },
});

// Criar restaurante (usado pelo fluxo de onboarding quando o usuário criou conta sem restaurante)
restaurantsRouter.post('/onboarding/restaurant', requireAuth, async (req, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().min(2).max(120),
        legalName: z.string().max(160).optional(),
        cnpj: z.string().max(30).optional(),
        phone: z.string().min(8).max(30),
        establishmentType: z.string().default('Restaurante'),
        addressLine: z.string().max(200).optional(),
        neighborhood: z.string().max(100).optional(),
        city: z.string().max(100).optional(),
        state: z.string().max(2).optional(),
        postalCode: z.string().max(15).optional(),
        slug: z.string().min(3).max(64).optional(),
        prepTimeMinutes: z.number().int().min(5).max(240).default(35),
      })
      .parse(req.body);

    const created = await db.withSystemTx(async (tx) => {
      const orgRes = await tx.query<{ id: string }>(
        'INSERT INTO public.organizations (name, owner_user_id) VALUES ($1,$2) RETURNING id',
        [body.legalName || body.name, req.auth!.userId]
      );
      let baseSlug = slugify(body.slug || body.name) || 'restaurante';
      if (RESERVED_SLUGS.has(baseSlug)) baseSlug = `${baseSlug}-loja`;
      let finalSlug = baseSlug;
      let i = 1;
      while ((await tx.query('SELECT id FROM public.restaurants WHERE slug = $1', [finalSlug])).rows.length > 0) {
        i += 1;
        finalSlug = `${baseSlug}-${i}`;
      }

      const rRes = await tx.query<{ id: string; slug: string; name: string }>(
        `INSERT INTO public.restaurants (
           organization_id, slug, name, legal_name, cnpj, phone, establishment_type,
           address_line, neighborhood, city, state, postal_code, prep_time_minutes
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         RETURNING id, slug, name`,
        [
          orgRes.rows[0].id,
          finalSlug,
          body.name.trim(),
          body.legalName || null,
          body.cnpj || null,
          body.phone.trim(),
          body.establishmentType,
          body.addressLine || null,
          body.neighborhood || null,
          body.city || null,
          body.state?.toUpperCase() || null,
          body.postalCode || null,
          body.prepTimeMinutes,
        ]
      );
      const rest = rRes.rows[0];
      await provisionRestaurantDefaults(tx, rest.id, req.auth!.userId, rest.name);
      await tx.query('UPDATE public.user_sessions SET active_tenant_id = $1 WHERE id = $2', [
        rest.id,
        req.auth!.sessionId,
      ]);
      return rest;
    });

    // Se informou a cidade no onboarding, puxar todos os bairros automaticamente
    let autoImportedNeighborhoods = 0;
    if (body.city && body.city.trim().length >= 2) {
      const lookup = await lookupNeighborhoodsByCity(body.city.trim(), body.state?.toUpperCase());
      if (lookup.neighborhoods.length > 0) {
        await db.withTenantTx({ userId: req.auth!.userId, tenantId: created.id }, async (tx) => {
          const r = await tx.query(
            `INSERT INTO public.delivery_zones (tenant_id, municipality, state, neighborhood, fee_cents, min_order_cents, estimated_minutes, source, is_active)
             SELECT $1, $2, $3, n, 700, 2500, $5, $6, true
             FROM unnest($4::text[]) AS t(n)
             ON CONFLICT (tenant_id, municipality, neighborhood) DO NOTHING
             RETURNING id`,
            [created.id, lookup.municipality, lookup.state, lookup.neighborhoods, body.prepTimeMinutes || 35, lookup.source]
          );
          autoImportedNeighborhoods = r.rows.length;
        });
      }
    }

    res.status(201).json({ restaurant: created, autoImportedNeighborhoods });
  } catch (err) {
    next(err);
  }
});

// Rotas protegidas por tenant ativo
restaurantsRouter.get('/restaurant', requireTenant, async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const data = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const rRes = await tx.query('SELECT * FROM public.restaurants WHERE id = $1 LIMIT 1', [tenantId]);
      const locRes = await tx.query(
        'SELECT * FROM public.restaurant_locations WHERE tenant_id = $1 ORDER BY is_primary DESC, created_at ASC',
        [tenantId]
      );
      return { restaurant: rRes.rows[0], locations: locRes.rows };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

restaurantsRouter.patch('/restaurant', requireTenant, requirePermission('settings.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().min(2).max(120).optional(),
        legalName: z.string().max(160).optional().nullable(),
        cnpj: z.string().max(30).optional().nullable(),
        phone: z.string().max(30).optional().nullable(),
        establishmentType: z.string().max(60).optional(),
        addressLine: z.string().max(200).optional().nullable(),
        neighborhood: z.string().max(100).optional().nullable(),
        city: z.string().max(100).optional().nullable(),
        state: z.string().max(2).optional().nullable(),
        postalCode: z.string().max(15).optional().nullable(),
        logoUrl: z.string().max(500).optional().nullable(),
        coverUrl: z.string().max(500).optional().nullable(),
        brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
        prepTimeMinutes: z.number().int().min(5).max(240).optional(),
        packagingFeeCents: z.number().int().min(0).max(100000).optional(),
        serviceFeeBps: z.number().int().min(0).max(2000).optional(),
        referenceCommissionBps: z.number().int().min(0).max(4000).optional(),
        eligibleSavingsChannels: z.array(z.string()).optional(),
        isActive: z.boolean().optional(),
        isOpenOverride: z.boolean().nullable().optional(),
        businessHours: z.record(z.unknown()).optional(),
        acceptedPayments: z.record(z.boolean()).optional(),
        fulfillmentModes: z.record(z.boolean()).optional(),
        onboardingState: z.record(z.unknown()).optional(),
        settings: z.record(z.unknown()).optional(),
      })
      .parse(req.body);

    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const updated = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const cur = (await tx.query<any>('SELECT * FROM public.restaurants WHERE id = $1', [tenantId])).rows[0];
      const mergedOnboarding = body.onboardingState
        ? { ...(cur.onboarding_state || {}), ...body.onboardingState }
        : cur.onboarding_state;
      const mergedSettings = body.settings ? { ...(cur.settings || {}), ...body.settings } : cur.settings;

      const r = await tx.query(
        `UPDATE public.restaurants
            SET name = COALESCE($1, name),
                legal_name = COALESCE($2, legal_name),
                cnpj = COALESCE($3, cnpj),
                phone = COALESCE($4, phone),
                establishment_type = COALESCE($5, establishment_type),
                address_line = COALESCE($6, address_line),
                neighborhood = COALESCE($7, neighborhood),
                city = COALESCE($8, city),
                state = COALESCE($9, state),
                postal_code = COALESCE($10, postal_code),
                brand_color = COALESCE($11, brand_color),
                prep_time_minutes = COALESCE($12, prep_time_minutes),
                packaging_fee_cents = COALESCE($13, packaging_fee_cents),
                service_fee_bps = COALESCE($14, service_fee_bps),
                reference_commission_bps = COALESCE($15, reference_commission_bps),
                eligible_savings_channels = COALESCE($16, eligible_savings_channels),
                is_active = COALESCE($17, is_active),
                is_open_override = CASE WHEN $18::boolean THEN $19 ELSE is_open_override END,
                business_hours = COALESCE($20::jsonb, business_hours),
                accepted_payments = COALESCE($21::jsonb, accepted_payments),
                fulfillment_modes = COALESCE($22::jsonb, fulfillment_modes),
                onboarding_state = $23::jsonb,
                settings = $24::jsonb,
                logo_url = CASE WHEN $26::boolean THEN $27 ELSE logo_url END,
                cover_url = CASE WHEN $28::boolean THEN $29 ELSE cover_url END,
                updated_at = now()
          WHERE id = $25
          RETURNING *`,
        [
          body.name ?? null,
          body.legalName !== undefined ? body.legalName : null,
          body.cnpj !== undefined ? body.cnpj : null,
          body.phone !== undefined ? body.phone : null,
          body.establishmentType ?? null,
          body.addressLine !== undefined ? body.addressLine : null,
          body.neighborhood !== undefined ? body.neighborhood : null,
          body.city !== undefined ? body.city : null,
          body.state !== undefined ? body.state?.toUpperCase() ?? null : null,
          body.postalCode !== undefined ? body.postalCode : null,
          body.brandColor ?? null,
          body.prepTimeMinutes ?? null,
          body.packagingFeeCents ?? null,
          body.serviceFeeBps ?? null,
          body.referenceCommissionBps ?? null,
          body.eligibleSavingsChannels ?? null,
          body.isActive ?? null,
          body.isOpenOverride !== undefined,
          body.isOpenOverride ?? null,
          body.businessHours ? JSON.stringify(body.businessHours) : null,
          body.acceptedPayments ? JSON.stringify(body.acceptedPayments) : null,
          body.fulfillmentModes ? JSON.stringify(body.fulfillmentModes) : null,
          JSON.stringify(mergedOnboarding),
          JSON.stringify(mergedSettings),
          tenantId,
          body.logoUrl !== undefined,
          body.logoUrl ?? null,
          body.coverUrl !== undefined,
          body.coverUrl ?? null,
        ]
      );
      return { updated: r.rows[0], prevCity: cur.city };
    });

    // Ao preencher ou alterar a cidade, puxar todos os bairros automaticamente para o delivery
    let autoImportedNeighborhoods = 0;
    const newCity = body.city?.trim();
    if (newCity && newCity.length >= 2 && newCity.toLowerCase() !== (updated.prevCity || '').trim().toLowerCase()) {
      const resolvedUf = String(body.state || (updated.updated as any)?.state || 'SP').toUpperCase();
      const lookup = await lookupNeighborhoodsByCity(newCity, resolvedUf);
      if (lookup.neighborhoods.length > 0) {
        await db.withTenantTx({ userId, tenantId }, async (tx) => {
          const ins = await tx.query(
            `INSERT INTO public.delivery_zones (tenant_id, municipality, state, neighborhood, fee_cents, min_order_cents, estimated_minutes, source, is_active)
             SELECT $1, $2, $3, n, 700, 2500, 40, $5, true
             FROM unnest($4::text[]) AS t(n)
             ON CONFLICT (tenant_id, municipality, neighborhood) DO NOTHING
             RETURNING id`,
            [tenantId, lookup.municipality, lookup.state, lookup.neighborhoods, lookup.source]
          );
          autoImportedNeighborhoods = ins.rows.length;
        });
      }
    }

    res.json({ restaurant: updated.updated, autoImportedNeighborhoods });
  } catch (err) {
    next(err);
  }
});

// Checklist inteligente de onboarding (calculada a partir do estado real do banco!)
restaurantsRouter.get('/onboarding/checklist', requireTenant, async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const checklist = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const rest = (await tx.query<any>('SELECT * FROM public.restaurants WHERE id = $1', [tenantId])).rows[0];
      const productsCount = Number(
        (await tx.query<{ c: string }>('SELECT count(*)::text AS c FROM public.products WHERE tenant_id = $1', [tenantId])).rows[0].c
      );
      const importsCount = Number(
        (await tx.query<{ c: string }>('SELECT count(*)::text AS c FROM public.import_jobs WHERE tenant_id = $1', [tenantId])).rows[0].c
      );
      const zonesCount = Number(
        (await tx.query<{ c: string }>('SELECT count(*)::text AS c FROM public.delivery_zones WHERE tenant_id = $1 AND is_active = true', [tenantId])).rows[0].c
      );
      const printersCount = Number(
        (await tx.query<{ c: string }>('SELECT count(*)::text AS c FROM public.printers WHERE tenant_id = $1', [tenantId])).rows[0].c
      );
      const ordersCount = Number(
        (await tx.query<{ c: string }>('SELECT count(*)::text AS c FROM public.orders WHERE tenant_id = $1', [tenantId])).rows[0].c
      );
      const wa = (await tx.query<any>('SELECT status FROM public.whatsapp_channels WHERE tenant_id = $1', [tenantId])).rows[0];
      const saved = rest?.onboarding_state?.steps || {};

      const steps = [
        { key: 'create_restaurant', label: 'Criar restaurante', done: true, path: '/onboarding' },
        { key: 'import_menu', label: 'Importar cardápio (PDF ou manual)', done: importsCount > 0 || productsCount > 0 || Boolean(saved.import_menu), path: '/app/cardapio?tab=importar' },
        { key: 'review_products', label: 'Revisar produtos', done: productsCount > 0 || Boolean(saved.review_products), path: '/app/cardapio' },
        { key: 'configure_delivery', label: 'Configurar entrega e bairros', done: zonesCount > 0 || Boolean(saved.configure_delivery), path: '/app/delivery' },
        { key: 'configure_payments', label: 'Configurar pagamentos', done: Boolean(saved.configure_payments) || Boolean(rest?.accepted_payments), path: '/app/configuracoes?tab=pagamentos' },
        { key: 'connect_whatsapp', label: 'Conectar WhatsApp', done: wa?.status === 'connected_live' || Boolean(saved.connect_whatsapp), path: '/app/whatsapp' },
        { key: 'configure_printing', label: 'Configurar impressão', done: printersCount > 0 || Boolean(saved.configure_printing), path: '/app/impressao' },
        { key: 'test_store', label: 'Testar loja online', done: ordersCount > 0 || Boolean(saved.test_store), path: `/${rest.slug}` },
        { key: 'activate_restaurant', label: 'Ativar restaurante', done: Boolean(rest?.is_active), path: '/app/configuracoes?tab=loja' },
      ];
      return { steps, completed: steps.filter((s) => s.done).length, total: steps.length };
    });
    res.json(checklist);
  } catch (err) {
    next(err);
  }
});

// Dashboard inicial do restaurante: APENAS os 4 blocos obrigatórios!
restaurantsRouter.get('/dashboard', requireTenant, requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const data = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const rest = (
        await tx.query<any>(
          `SELECT id, slug, name, logo_url, establishment_type, city, state,
                  is_active, is_open_override, business_hours, prep_time_minutes,
                  reference_commission_bps, eligible_savings_channels
             FROM public.restaurants WHERE id = $1`,
          [tenantId]
        )
      ).rows[0];

      // 1. Pedidos em andamento (com resumo de itens e foto do primeiro item)
      const activeOrders = (
        await tx.query(
          `SELECT o.id, o.order_number, o.customer_name, o.channel, o.fulfillment_type,
                  o.status, o.priority, o.total_cents, o.created_at,
                  (SELECT COALESCE(SUM(oi.quantity), 0)::int FROM public.order_items oi WHERE oi.order_id = o.id) AS items_count,
                  (SELECT string_agg(oi.quantity::text || 'x ' || oi.product_name, ', ' ORDER BY oi.created_at)
                     FROM public.order_items oi WHERE oi.order_id = o.id) AS items_summary,
                  (SELECT p.image_url
                     FROM public.order_items oi
                     LEFT JOIN public.products p ON p.id = oi.product_id
                    WHERE oi.order_id = o.id
                    ORDER BY oi.created_at ASC LIMIT 1) AS lead_image_url
             FROM public.orders o
            WHERE o.tenant_id = $1
              AND o.status IN ('new','confirmed','preparing','ready','out_for_delivery')
            ORDER BY (CASE WHEN o.priority = 'high' THEN 0 ELSE 1 END), o.created_at ASC
            LIMIT 12`,
          [tenantId]
        )
      ).rows;

      // 2. Situação operacional
      const wa = (await tx.query<any>('SELECT status FROM public.whatsapp_channels WHERE tenant_id = $1', [tenantId])).rows[0];
      const bridgeOnline = Number(
        (await tx.query<{ c: string }>(
          `SELECT count(*)::text AS c FROM public.print_bridges
            WHERE tenant_id = $1 AND status = 'online' AND last_heartbeat_at > now() - interval '2 minutes'`,
          [tenantId]
        )).rows[0].c
      );
      const openCash = Number(
        (await tx.query<{ c: string }>(
          `SELECT count(*)::text AS c FROM public.cash_sessions WHERE tenant_id = $1 AND status = 'open'`,
          [tenantId]
        )).rows[0].c
      );
      const kitchenOpen = Number(
        (await tx.query<{ c: string }>(
          `SELECT count(*)::text AS c FROM public.kitchen_tickets
            WHERE tenant_id = $1 AND status IN ('new','preparing')`,
          [tenantId]
        )).rows[0].c
      );

      // 3. Resumo financeiro enxuto (hoje)
      const todayRes = (
        await tx.query<{ orders_count: string; gross_cents: string }>(
          `SELECT count(*)::text AS orders_count,
                  COALESCE(SUM(total_cents), 0)::text AS gross_cents
             FROM public.orders
            WHERE tenant_id = $1
              AND status <> 'cancelled'
              AND created_at >= date_trunc('day', now())`,
          [tenantId]
        )
      ).rows[0];
      const todayOrders = Number(todayRes.orders_count);
      const todayGrossCents = Number(todayRes.gross_cents);

      // 4. Economia estimada com comissões (mês atual)
      const eligibleChannels = rest.eligible_savings_channels || ['online_store', 'whatsapp_ai', 'whatsapp_human', 'qr_code'];
      const monthEligRes = (
        await tx.query<{ vol: string }>(
          `SELECT COALESCE(SUM(total_cents), 0)::text AS vol
             FROM public.orders
            WHERE tenant_id = $1
              AND status <> 'cancelled'
              AND channel = ANY($2::text[])
              AND created_at >= date_trunc('month', now())`,
          [tenantId, eligibleChannels]
        )
      ).rows[0];
      const eligibleVolumeCents = Number(monthEligRes.vol);
      const estimatedSavingsCents = Math.floor(
        (eligibleVolumeCents * Number(rest.reference_commission_bps)) / 10000
      );

      // Série analítica de 7 dias (faturamento e volume de pedidos reais em centavos inteiros)
      const dailySeries = (
        await tx.query<{ day_key: string; day_label: string; orders_count: number; gross_cents: number }>(
          `SELECT to_char(gs.day, 'YYYY-MM-DD') AS day_key,
                  to_char(gs.day, 'DD/MM') AS day_label,
                  COALESCE(COUNT(o.id), 0)::int AS orders_count,
                  COALESCE(SUM(o.total_cents), 0)::int AS gross_cents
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

      const channelBreakdown = (
        await tx.query<{ channel: string; orders_count: number; gross_cents: number }>(
          `SELECT channel,
                  count(*)::int AS orders_count,
                  COALESCE(SUM(total_cents), 0)::int AS gross_cents
             FROM public.orders
            WHERE tenant_id = $1
              AND status <> 'cancelled'
              AND created_at >= date_trunc('month', now())
            GROUP BY channel
            ORDER BY gross_cents DESC`,
          [tenantId]
        )
      ).rows;

      return {
        restaurant: rest,
        activeOrders,
        operational: {
          storeActive: Boolean(rest.is_active),
          whatsappStatus: wa?.status ?? 'sandbox_local',
          printBridgeOnline: bridgeOnline > 0,
          cashSessionOpen: openCash > 0,
          kitchenQueueCount: kitchenOpen,
        },
        financialToday: {
          ordersCount: todayOrders,
          grossCents: todayGrossCents,
          averageTicketCents: todayOrders > 0 ? Math.floor(todayGrossCents / todayOrders) : 0,
        },
        savingsMonth: {
          eligibleVolumeCents,
          referenceCommissionBps: Number(rest.reference_commission_bps),
          estimatedSavingsCents,
        },
        analytics: {
          dailySeries,
          channelBreakdown,
        },
      };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Upload seguro de imagem (logo/capa/produto) isolado por diretório do tenant
restaurantsRouter.post(
  '/uploads/image',
  requireTenant,
  requirePermission('products.manage'),
  mediaUpload.single('file'),
  async (req, res, next) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Envie uma imagem válida (PNG, JPG ou WEBP até 5MB).' });
        return;
      }
      const tenantId = req.auth!.activeTenantId!;
      const userId = req.auth!.userId;
      const ext =
        req.file.mimetype === 'image/png' ? '.png' : req.file.mimetype === 'image/webp' ? '.webp' : '.jpg';
      const filename = `${crypto.randomBytes(12).toString('hex')}${ext}`;
      const dataBase64 = req.file.buffer.toString('base64');

      // Grava também em disco local quando fora da Vercel (fallback para PDF local etc.)
      if (!process.env.VERCEL) {
        try {
          const tenantDir = path.join(uploadDir, tenantId);
          fs.mkdirSync(tenantDir, { recursive: true });
          fs.writeFileSync(path.join(tenantDir, filename), req.file.buffer);
        } catch {
          // ignore filesystem fallback errors
        }
      }

      const assetId = await db.withTenantTx({ userId, tenantId }, async (tx) => {
        const ins = await tx.query<{ id: string }>(
          `INSERT INTO public.file_assets (tenant_id, storage_path, original_name, mime_type, size_bytes, uploaded_by, data_base64)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           RETURNING id`,
          [
            tenantId,
            `/uploads/${tenantId}/${filename}`,
            req.file!.originalname,
            req.file!.mimetype,
            req.file!.size,
            userId,
            dataBase64,
          ]
        );
        return ins.rows[0].id;
      });

      const publicUrl = `/api/v1/public/media/${assetId}`;
      res.status(201).json({ url: publicUrl, assetId });
    } catch (err) {
      next(err);
    }
  }
);

// Unidades (locations)
restaurantsRouter.post('/locations', requireTenant, requirePermission('settings.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().min(2).max(120),
        phone: z.string().max(30).optional(),
        addressLine: z.string().max(200).optional(),
        city: z.string().max(100).optional(),
        state: z.string().max(2).optional(),
        postalCode: z.string().max(15).optional(),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const loc = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const r = await tx.query(
        `INSERT INTO public.restaurant_locations (tenant_id, name, phone, address_line, city, state, postal_code)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [tenantId, body.name, body.phone ?? null, body.addressLine ?? null, body.city ?? null, body.state?.toUpperCase() ?? null, body.postalCode ?? null]
      );
      return r.rows[0];
    });
    res.status(201).json({ location: loc });
  } catch (err) {
    next(err);
  }
});

// Equipe e RBAC
restaurantsRouter.get('/team', requireTenant, requirePermission('team.manage'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const data = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const members = (
        await tx.query(
          `SELECT tm.id, tm.user_id, tm.display_name, tm.status, tm.created_at,
                  u.email, u.full_name, u.last_login_at,
                  r.id AS role_id, r.slug AS role_slug, r.name AS role_name
             FROM public.tenant_memberships tm
             JOIN public.users u ON u.id = tm.user_id
             JOIN public.roles r ON r.id = tm.role_id
            WHERE tm.tenant_id = $1
            ORDER BY tm.created_at ASC`,
          [tenantId]
        )
      ).rows;
      const roles = (
        await tx.query(
          `SELECT r.id, r.slug, r.name, r.description,
                  COALESCE(array_agg(rp.permission_key) FILTER (WHERE rp.permission_key IS NOT NULL), ARRAY[]::text[]) AS permissions
             FROM public.roles r
             LEFT JOIN public.role_permissions rp ON rp.role_id = r.id
            WHERE r.tenant_id IS NULL OR r.tenant_id = $1
            GROUP BY r.id
            ORDER BY r.name ASC`,
          [tenantId]
        )
      ).rows;
      return { members, roles };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

restaurantsRouter.post('/team/invite', requireTenant, requirePermission('team.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        fullName: z.string().min(2).max(120),
        email: z.string().email(),
        roleId: z.string().uuid(),
        temporaryPassword: z.string().min(8).optional(),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const actorId = req.auth!.userId;

    const invited = await db.withSystemTx(async (tx) => {
      // Validar que roleId pertence ao escopo global ou ao tenant ativo
      const roleRes = await tx.query<{ id: string; slug: string }>(
        `SELECT id, slug FROM public.roles
          WHERE id = $1 AND (tenant_id IS NULL OR tenant_id = $2) LIMIT 1`,
        [body.roleId, tenantId]
      );
      const role = roleRes.rows[0];
      if (!role) {
        return { error: 'Papel inválido para este restaurante.' as const, status: 400 };
      }
      if ((role.slug === 'owner' || role.slug === 'admin') && req.auth!.activeRoleSlug !== 'owner') {
        return { error: 'Apenas o proprietário pode atribuir papel de proprietário ou administrador.' as const, status: 403 };
      }
      if (role.slug === 'owner') {
        return { error: 'Não é permitido atribuir novo proprietário por convite.' as const, status: 403 };
      }

      const email = body.email.toLowerCase().trim();
      const uRes = await tx.query<{ id: string }>('SELECT id FROM public.users WHERE email = $1', [email]);
      let targetUserId = uRes.rows[0]?.id;
      const inviteToken = generateOpaqueToken(18);
      if (!targetUserId) {
        const tempPass = body.temporaryPassword || generateOpaqueToken(12);
        const ins = await tx.query<{ id: string }>(
          'INSERT INTO public.users (email, password_hash, full_name) VALUES ($1,$2,$3) RETURNING id',
          [email, hashPassword(tempPass), body.fullName.trim()]
        );
        targetUserId = ins.rows[0].id;
        await tx.query(
          `INSERT INTO public.email_tokens (user_id, token_hash, purpose, expires_at)
           VALUES ($1,$2,'staff_invite', now() + interval '7 days')`,
          [targetUserId, sha256Hex(inviteToken)]
        );
      } else {
        // Nunca sobrescreve silenciosamente membership existente (especialmente owner!)
        const existingMemb = await tx.query(
          `SELECT id FROM public.tenant_memberships WHERE tenant_id = $1 AND user_id = $2 LIMIT 1`,
          [tenantId, targetUserId]
        );
        if (existingMemb.rows[0]) {
          return { error: 'Este usuário já faz parte da equipe deste restaurante.' as const, status: 409 };
        }
      }

      const memb = await tx.query(
        `INSERT INTO public.tenant_memberships (tenant_id, user_id, role_id, display_name, status)
         VALUES ($1,$2,$3,$4,$5)
         RETURNING *`,
        [tenantId, targetUserId, body.roleId, body.fullName.trim(), uRes.rows[0] ? 'invited' : 'active']
      );

      await tx.query(
        `INSERT INTO public.notifications (tenant_id, type, title, body, severity, link_url)
         VALUES ($1,'staff.invite',$2,$3,'info','/app/equipe')`,
        [tenantId, `Novo membro na equipe`, `${body.fullName} (${email}) foi adicionado.`]
      );
      await tx.query(
        `INSERT INTO public.audit_logs (tenant_id, actor_user_id, actor_role, action, entity_type, entity_id, metadata)
         VALUES ($1,$2,$3,'team.invite','membership',$4,$5)`,
        [tenantId, actorId, req.auth!.activeRoleSlug, memb.rows[0].id, JSON.stringify({ email, roleId: body.roleId })]
      );
      return memb.rows[0];
    });
    if (invited && 'error' in invited) {
      res.status(Number(invited.status) || 400).json({ error: invited.error });
      return;
    }
    res.status(201).json({ member: invited });
  } catch (err) {
    next(err);
  }
});

restaurantsRouter.patch('/team/:membershipId', requireTenant, requirePermission('team.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        roleId: z.string().uuid().optional(),
        status: z.enum(['active', 'suspended', 'removed']).optional(),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query(
        `UPDATE public.tenant_memberships
            SET role_id = COALESCE($1, role_id),
                status = COALESCE($2, status),
                updated_at = now()
          WHERE id = $3 AND tenant_id = $4 AND role_id <> $5`,
        [body.roleId ?? null, body.status ?? null, req.params.membershipId, tenantId, ROLE_IDS.owner]
      );
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Integrações e adaptadores honestos
restaurantsRouter.get('/integrations', requireTenant, requirePermission('integrations.manage'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const saved = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const integ = (await tx.query('SELECT * FROM public.integrations WHERE tenant_id = $1', [tenantId])).rows;
      const hooks = (await tx.query('SELECT id, url, events, is_active, created_at FROM public.webhook_endpoints WHERE tenant_id = $1', [tenantId])).rows;
      const events = (
        await tx.query(
          'SELECT id, direction, provider, event_type, signature_valid, status, attempts, last_error, created_at FROM public.webhook_events WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 40',
          [tenantId]
        )
      ).rows;
      return { configured: integ, webhooks: hooks, webhookEvents: events };
    });
    res.json({ adapters: getSystemAdapterCatalog(), ...saved });
  } catch (err) {
    next(err);
  }
});

restaurantsRouter.post('/webhooks', requireTenant, requirePermission('integrations.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        url: z.string().url(),
        events: z.array(z.string()).min(1),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const rawSecret = `whsec_${generateOpaqueToken(24)}`;
    const hook = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const r = await tx.query(
        `INSERT INTO public.webhook_endpoints (tenant_id, url, secret_hash, events)
         VALUES ($1,$2,$3,$4) RETURNING id, url, events, is_active, created_at`,
        [tenantId, body.url, sha256Hex(rawSecret), body.events]
      );
      return r.rows[0];
    });
    res.status(201).json({ webhook: hook, signingSecretOnce: rawSecret });
  } catch (err) {
    next(err);
  }
});

// Auditoria do restaurante
restaurantsRouter.get('/audit-logs', requireTenant, requirePermission('settings.manage'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const rows = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return (
        await tx.query(
          `SELECT al.*, u.full_name AS actor_name
             FROM public.audit_logs al
             LEFT JOIN public.users u ON u.id = al.actor_user_id
            WHERE al.tenant_id = $1
            ORDER BY al.created_at DESC
            LIMIT 100`,
          [tenantId]
        )
      ).rows;
    });
    res.json({ logs: rows });
  } catch (err) {
    next(err);
  }
});
