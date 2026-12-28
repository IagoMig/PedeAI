import { Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import { db } from '../../db/index.js';
import { requirePermission, requireTenant } from '../auth/middleware.js';
import { extractMenuFromPdfBuffer, parseMenuText } from '../ai/pdf-menu-importer.js';

export const catalogRouter = Router();
catalogRouter.use(requireTenant);

const pdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 },
});

catalogRouter.get('/catalog', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const data = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const menuRes = await tx.query('SELECT * FROM public.menus WHERE tenant_id = $1 ORDER BY is_default DESC LIMIT 1', [tenantId]);
      const categories = (
        await tx.query('SELECT * FROM public.menu_categories WHERE tenant_id = $1 ORDER BY sort_order ASC, created_at ASC', [tenantId])
      ).rows;
      const products = (
        await tx.query(
          `SELECT p.*,
                  (SELECT COALESCE(json_agg(v ORDER BY v.sort_order), '[]'::json)
                     FROM public.product_variants v WHERE v.product_id = p.id) AS variants,
                  (SELECT COALESCE(array_agg(pmg.modifier_group_id), ARRAY[]::uuid[])
                     FROM public.product_modifier_groups pmg WHERE pmg.product_id = p.id) AS modifier_group_ids
             FROM public.products p
            WHERE p.tenant_id = $1
            ORDER BY p.sort_order ASC, p.created_at ASC`,
          [tenantId]
        )
      ).rows;
      const modifierGroups = (
        await tx.query(
          `SELECT mg.*,
                  (SELECT COALESCE(json_agg(m ORDER BY m.sort_order), '[]'::json)
                     FROM public.modifiers m WHERE m.group_id = mg.id) AS modifiers
             FROM public.modifier_groups mg
            WHERE mg.tenant_id = $1
            ORDER BY mg.sort_order ASC, mg.created_at ASC`,
          [tenantId]
        )
      ).rows;
      const stations = (
        await tx.query('SELECT * FROM public.kitchen_stations WHERE tenant_id = $1 ORDER BY sort_order ASC', [tenantId])
      ).rows;
      const importJobs = (
        await tx.query('SELECT * FROM public.import_jobs WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 15', [tenantId])
      ).rows;
      return {
        menu: menuRes.rows[0] ?? null,
        categories,
        products,
        modifierGroups,
        stations,
        importJobs,
      };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

catalogRouter.post('/catalog/categories', requirePermission('products.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().min(1).max(80),
        description: z.string().max(240).optional().nullable(),
        sortOrder: z.number().int().default(0),
        isVisible: z.boolean().default(true),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const cat = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const mRes = await tx.query<{ id: string }>(
        'SELECT id FROM public.menus WHERE tenant_id = $1 ORDER BY is_default DESC LIMIT 1',
        [tenantId]
      );
      let menuId = mRes.rows[0]?.id;
      if (!menuId) {
        menuId = (
          await tx.query<{ id: string }>(
            `INSERT INTO public.menus (tenant_id, name) VALUES ($1,'Cardápio Principal') RETURNING id`,
            [tenantId]
          )
        ).rows[0].id;
      }
      const r = await tx.query(
        `INSERT INTO public.menu_categories (tenant_id, menu_id, name, description, sort_order, is_visible)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [tenantId, menuId, body.name.trim(), body.description ?? null, body.sortOrder, body.isVisible]
      );
      return r.rows[0];
    });
    res.status(201).json({ category: cat });
  } catch (err) {
    next(err);
  }
});

catalogRouter.patch('/catalog/categories/:id', requirePermission('products.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().min(1).max(80).optional(),
        description: z.string().max(240).optional().nullable(),
        sortOrder: z.number().int().optional(),
        isVisible: z.boolean().optional(),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const cat = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const r = await tx.query(
        `UPDATE public.menu_categories
            SET name = COALESCE($1, name),
                description = COALESCE($2, description),
                sort_order = COALESCE($3, sort_order),
                is_visible = COALESCE($4, is_visible),
                updated_at = now()
          WHERE id = $5 AND tenant_id = $6 RETURNING *`,
        [body.name ?? null, body.description ?? null, body.sortOrder ?? null, body.isVisible ?? null, req.params.id, tenantId]
      );
      return r.rows[0];
    });
    res.json({ category: cat });
  } catch (err) {
    next(err);
  }
});

catalogRouter.delete('/catalog/categories/:id', requirePermission('products.manage'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query('DELETE FROM public.menu_categories WHERE id = $1 AND tenant_id = $2', [req.params.id, tenantId]);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

const productSchema = z.object({
  categoryId: z.string().uuid().optional().nullable(),
  kitchenStationId: z.string().uuid().optional().nullable(),
  name: z.string().min(1).max(120),
  description: z.string().max(500).optional().nullable(),
  imageUrl: z.string().max(400).optional().nullable(),
  priceCents: z.number().int().min(0),
  costCents: z.number().int().min(0).default(0),
  sku: z.string().max(60).optional().nullable(),
  barcode: z.string().max(60).optional().nullable(),
  availabilityStatus: z.enum(['active', 'inactive', 'sold_out', 'paused']).default('active'),
  prepTimeMinutes: z.number().int().min(1).max(180).default(20),
  isFeatured: z.boolean().default(false),
  isCombo: z.boolean().default(false),
  trackStock: z.boolean().default(false),
  initialStock: z.number().min(0).optional(),
  tags: z.array(z.string()).default([]),
  modifierGroupIds: z.array(z.string().uuid()).optional(),
  variants: z
    .array(
      z.object({
        name: z.string().min(1).max(80),
        priceCents: z.number().int().min(0),
        isDefault: z.boolean().default(false),
      })
    )
    .optional(),
});

catalogRouter.post('/catalog/products', requirePermission('products.manage'), async (req, res, next) => {
  try {
    const body = productSchema.parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const product = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const pRes = await tx.query<{ id: string }>(
        `INSERT INTO public.products (
           tenant_id, category_id, kitchen_station_id, name, description, image_url,
           price_cents, cost_cents, sku, barcode, availability_status, prep_time_minutes,
           is_featured, is_combo, track_stock, tags
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
         RETURNING *`,
        [
          tenantId,
          body.categoryId ?? null,
          body.kitchenStationId ?? null,
          body.name.trim(),
          body.description ?? null,
          body.imageUrl ?? null,
          body.priceCents,
          body.costCents,
          body.sku ?? null,
          body.barcode ?? null,
          body.availabilityStatus,
          body.prepTimeMinutes,
          body.isFeatured,
          body.isCombo,
          body.trackStock,
          body.tags,
        ]
      );
      const prod = pRes.rows[0];

      if (body.variants?.length) {
        for (let i = 0; i < body.variants.length; i++) {
          const v = body.variants[i];
          await tx.query(
            `INSERT INTO public.product_variants (tenant_id, product_id, name, price_cents, is_default, sort_order)
             VALUES ($1,$2,$3,$4,$5,$6)`,
            [tenantId, prod.id, v.name, v.priceCents, v.isDefault, i]
          );
        }
      }

      if (body.modifierGroupIds?.length) {
        for (let i = 0; i < body.modifierGroupIds.length; i++) {
          await tx.query(
            `INSERT INTO public.product_modifier_groups (tenant_id, product_id, modifier_group_id, sort_order)
             VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
            [tenantId, prod.id, body.modifierGroupIds[i], i]
          );
        }
      }

      if (body.trackStock) {
        await tx.query(
          `INSERT INTO public.inventory_items (tenant_id, product_id, quantity, min_quantity)
           VALUES ($1,$2,$3,5) ON CONFLICT (product_id) DO NOTHING`,
          [tenantId, prod.id, body.initialStock ?? 0]
        );
      }
      return prod;
    });

    res.status(201).json({ product });
  } catch (err) {
    next(err);
  }
});

catalogRouter.patch('/catalog/products/:id', requirePermission('products.manage'), async (req, res, next) => {
  try {
    const body = productSchema.partial().parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const product = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const pRes = await tx.query(
        `UPDATE public.products
            SET category_id = CASE WHEN $1::boolean THEN $2 ELSE category_id END,
                kitchen_station_id = CASE WHEN $3::boolean THEN $4 ELSE kitchen_station_id END,
                name = COALESCE($5, name),
                description = COALESCE($6, description),
                image_url = CASE WHEN $7::boolean THEN $8 ELSE image_url END,
                price_cents = COALESCE($9, price_cents),
                cost_cents = COALESCE($10, cost_cents),
                availability_status = COALESCE($11, availability_status),
                prep_time_minutes = COALESCE($12, prep_time_minutes),
                is_featured = COALESCE($13, is_featured),
                track_stock = COALESCE($14, track_stock),
                updated_at = now()
          WHERE id = $15 AND tenant_id = $16
          RETURNING *`,
        [
          body.categoryId !== undefined,
          body.categoryId ?? null,
          body.kitchenStationId !== undefined,
          body.kitchenStationId ?? null,
          body.name ?? null,
          body.description ?? null,
          body.imageUrl !== undefined,
          body.imageUrl ?? null,
          body.priceCents ?? null,
          body.costCents ?? null,
          body.availabilityStatus ?? null,
          body.prepTimeMinutes ?? null,
          body.isFeatured ?? null,
          body.trackStock ?? null,
          req.params.id,
          tenantId,
        ]
      );
      if (body.modifierGroupIds !== undefined) {
        await tx.query('DELETE FROM public.product_modifier_groups WHERE product_id = $1 AND tenant_id = $2', [
          req.params.id,
          tenantId,
        ]);
        for (let i = 0; i < body.modifierGroupIds.length; i++) {
          await tx.query(
            `INSERT INTO public.product_modifier_groups (tenant_id, product_id, modifier_group_id, sort_order)
             VALUES ($1,$2,$3,$4)`,
            [tenantId, req.params.id, body.modifierGroupIds[i], i]
          );
        }
      }
      return pRes.rows[0];
    });
    res.json({ product });
  } catch (err) {
    next(err);
  }
});

catalogRouter.delete('/catalog/products/:id', requirePermission('products.manage'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query('DELETE FROM public.products WHERE id = $1 AND tenant_id = $2', [req.params.id, tenantId]);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Grupos de adicionais
catalogRouter.post('/catalog/modifier-groups', requirePermission('products.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().min(1).max(80),
        isRequired: z.boolean().default(false),
        minSelect: z.number().int().min(0).default(0),
        maxSelect: z.number().int().min(1).default(5),
        allowMultiple: z.boolean().default(true),
        productIds: z.array(z.string().uuid()).optional(),
        categoryIds: z.array(z.string().uuid()).optional(),
        modifiers: z
          .array(
            z.object({
              name: z.string().min(1).max(80),
              priceCents: z.number().int().min(0).default(0),
            })
          )
          .min(1),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const group = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const gRes = await tx.query<{ id: string }>(
        `INSERT INTO public.modifier_groups (tenant_id, name, is_required, min_select, max_select, allow_multiple)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [tenantId, body.name.trim(), body.isRequired, body.minSelect, body.maxSelect, body.allowMultiple]
      );
      const grp = gRes.rows[0];
      for (let i = 0; i < body.modifiers.length; i++) {
        await tx.query(
          `INSERT INTO public.modifiers (tenant_id, group_id, name, price_cents, sort_order)
           VALUES ($1,$2,$3,$4,$5)`,
          [tenantId, grp.id, body.modifiers[i].name.trim(), body.modifiers[i].priceCents, i]
        );
      }

      const targetProductIds = new Set<string>(body.productIds ?? []);
      if (body.categoryIds && body.categoryIds.length > 0) {
        const catProds = await tx.query<{ id: string }>(
          `SELECT id FROM public.products WHERE tenant_id = $1 AND category_id = ANY($2::uuid[])`,
          [tenantId, body.categoryIds]
        );
        catProds.rows.forEach((p) => targetProductIds.add(p.id));
      }

      for (const pid of targetProductIds) {
        await tx.query(
          `INSERT INTO public.product_modifier_groups (tenant_id, product_id, modifier_group_id)
           VALUES ($1,$2,$3)
           ON CONFLICT DO NOTHING`,
          [tenantId, pid, grp.id]
        );
      }

      return grp;
    });
    res.status(201).json({ group });
  } catch (err) {
    next(err);
  }
});

catalogRouter.delete('/catalog/modifier-groups/:id', requirePermission('products.manage'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query('DELETE FROM public.modifier_groups WHERE id = $1 AND tenant_id = $2', [
        req.params.id,
        tenantId,
      ]);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Importação inteligente de cardápio por PDF (ou texto colado) com etapa obrigatória de revisão
catalogRouter.post(
  '/catalog/import/pdf',
  requirePermission('products.manage'),
  pdfUpload.single('file'),
  async (req, res, next) => {
    try {
      const tenantId = req.auth!.activeTenantId!;
      const userId = req.auth!.userId;
      let extracted;
      let filename = 'cardapio-texto.txt';

      if (req.file) {
        filename = req.file.originalname;
        extracted = await extractMenuFromPdfBuffer(req.file.buffer);
      } else if (typeof req.body?.rawText === 'string' && req.body.rawText.trim().length > 0) {
        extracted = parseMenuText(req.body.rawText);
      } else {
        res.status(400).json({ error: 'Envie um arquivo PDF ou cole o texto do cardápio.' });
        return;
      }

      const job = await db.withTenantTx({ userId, tenantId }, async (tx) => {
        let fileAssetId: string | null = null;
        if (req.file) {
          const pdfBase64 = req.file.buffer.toString('base64');
          const assetRes = await tx.query<{ id: string }>(
            `INSERT INTO public.file_assets (tenant_id, bucket, storage_path, original_name, mime_type, size_bytes, uploaded_by, data_base64)
             VALUES ($1, 'menu-pdf', $2, $3, 'application/pdf', $4, $5, $6)
             RETURNING id`,
            [
              tenantId,
              `/menu-pdfs/${tenantId}/${Date.now()}-${filename}`,
              filename,
              req.file.size,
              userId,
              pdfBase64,
            ]
          );
          fileAssetId = assetRes.rows[0]?.id ?? null;
        }

        const r = await tx.query(
          `INSERT INTO public.import_jobs (tenant_id, file_asset_id, source_filename, provider_mode, raw_text_preview, extracted_payload, status, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,'awaiting_review',$7)
           RETURNING *`,
          [tenantId, fileAssetId, filename, extracted.providerMode, extracted.rawTextPreview, JSON.stringify(extracted), userId]
        );
        return r.rows[0];
      });
      res.status(201).json({ job });
    } catch (err) {
      next(err);
    }
  }
);

catalogRouter.post('/catalog/import/:jobId/publish', requirePermission('products.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        items: z
          .array(
            z.object({
              categoryName: z.string().min(1).max(80),
              name: z.string().min(1).max(120),
              description: z.string().max(400).default(''),
              priceCents: z.number().int().min(0),
              isCombo: z.boolean().default(false),
              variants: z
                .array(
                  z.object({
                    name: z.string().min(1).max(60),
                    priceCents: z.number().int().min(0),
                  })
                )
                .optional(),
              approved: z.boolean().default(true),
            })
          )
          .min(1),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const published = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      let menuId = (
        await tx.query<{ id: string }>(
          'SELECT id FROM public.menus WHERE tenant_id = $1 ORDER BY is_default DESC LIMIT 1',
          [tenantId]
        )
      ).rows[0]?.id;

      if (!menuId) {
        menuId = (
          await tx.query<{ id: string }>(
            `INSERT INTO public.menus (tenant_id, name, is_active, is_default)
             VALUES ($1, 'Cardápio Principal', true, true) RETURNING id`,
            [tenantId]
          )
        ).rows[0].id;
      }

      const catCache = new Map<string, string>();
      const existingCats = await tx.query<{ id: string; name: string }>(
        'SELECT id, name FROM public.menu_categories WHERE tenant_id = $1',
        [tenantId]
      );
      for (const c of existingCats.rows) {
        catCache.set(c.name.toLowerCase(), c.id);
      }

      let count = 0;
      let createdCategoriesCount = 0;
      let createdVariantsCount = 0;

      for (const item of body.items) {
        if (!item.approved) continue;
        const key = item.categoryName.trim().toLowerCase();
        let catId = catCache.get(key);
        if (!catId && menuId) {
          const newCat = await tx.query<{ id: string }>(
            `INSERT INTO public.menu_categories (tenant_id, menu_id, name, sort_order)
             VALUES ($1,$2,$3,$4) RETURNING id`,
            [tenantId, menuId, item.categoryName.trim(), catCache.size]
          );
          catId = newCat.rows[0].id;
          catCache.set(key, catId);
          createdCategoriesCount += 1;
        }
        const prodRes = await tx.query<{ id: string }>(
          `INSERT INTO public.products (tenant_id, category_id, name, description, price_cents, is_combo, availability_status)
           VALUES ($1,$2,$3,$4,$5,$6,'active')
           RETURNING id`,
          [tenantId, catId ?? null, item.name.trim(), item.description || null, item.priceCents, item.isCombo]
        );
        const productId = prodRes.rows[0].id;

        if (item.variants && item.variants.length > 0) {
          for (let vIdx = 0; vIdx < item.variants.length; vIdx++) {
            const v = item.variants[vIdx];
            await tx.query(
              `INSERT INTO public.product_variants (tenant_id, product_id, name, price_cents, is_default, is_active, sort_order)
               VALUES ($1,$2,$3,$4,$5,true,$6)`,
              [tenantId, productId, v.name.trim(), v.priceCents, vIdx === 0, vIdx]
            );
            createdVariantsCount += 1;
          }
        }
        count += 1;
      }

      await tx.query(
        `UPDATE public.import_jobs SET status = 'published', published_at = now(), updated_at = now()
          WHERE id = $1 AND tenant_id = $2`,
        [req.params.jobId, tenantId]
      );
      return { publishedCount: count, createdCategoriesCount, createdVariantsCount };
    });

    res.json(published);
  } catch (err) {
    next(err);
  }
});
