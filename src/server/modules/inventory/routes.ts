import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { requirePermission, requireTenant } from '../auth/middleware.js';

export const inventoryRouter = Router();
inventoryRouter.use(requireTenant);

inventoryRouter.get('/inventory', requirePermission('products.manage'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const data = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const productStock = (
        await tx.query(
          `SELECT ii.*, p.name AS product_name, p.price_cents, p.cost_cents
             FROM public.inventory_items ii
             JOIN public.products p ON p.id = ii.product_id
            WHERE ii.tenant_id = $1 ORDER BY p.name ASC`,
          [tenantId]
        )
      ).rows;
      const ingredients = (
        await tx.query(
          `SELECT ing.*, s.name AS supplier_name
             FROM public.ingredients ing
             LEFT JOIN public.suppliers s ON s.id = ing.supplier_id
            WHERE ing.tenant_id = $1 ORDER BY ing.name ASC`,
          [tenantId]
        )
      ).rows;
      const suppliers = (
        await tx.query('SELECT * FROM public.suppliers WHERE tenant_id = $1 ORDER BY name ASC', [tenantId])
      ).rows;
      const recipes = (
        await tx.query(
          `SELECT r.*, p.name AS product_name, p.price_cents,
                  (SELECT COALESCE(json_agg(json_build_object(
                    'id', ri.id, 'ingredientId', ri.ingredient_id, 'ingredientName', i.name,
                    'unit', i.unit, 'quantity', ri.quantity, 'unitCostCents', i.unit_cost_cents,
                    'costCents', ROUND(ri.quantity * i.unit_cost_cents)::int
                  )), '[]'::json)
                     FROM public.recipe_items ri
                     JOIN public.ingredients i ON i.id = ri.ingredient_id
                    WHERE ri.recipe_id = r.id) AS items
             FROM public.recipes r
             JOIN public.products p ON p.id = r.product_id
            WHERE r.tenant_id = $1 ORDER BY p.name ASC`,
          [tenantId]
        )
      ).rows;
      const movements = (
        await tx.query(
          `SELECT im.*, p.name AS product_name, i.name AS ingredient_name
             FROM public.inventory_movements im
             LEFT JOIN public.products p ON p.id = im.product_id
             LEFT JOIN public.ingredients i ON i.id = im.ingredient_id
            WHERE im.tenant_id = $1 ORDER BY im.created_at DESC LIMIT 60`,
          [tenantId]
        )
      ).rows;
      const catalogProducts = (
        await tx.query(
          `SELECT id, name, price_cents FROM public.products WHERE tenant_id = $1 ORDER BY name ASC`,
          [tenantId]
        )
      ).rows;
      return { productStock, ingredients, suppliers, recipes, movements, catalogProducts };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

inventoryRouter.post('/inventory/suppliers', requirePermission('products.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().min(2).max(120),
        contactName: z.string().optional(),
        phone: z.string().optional(),
        email: z.string().optional(),
        document: z.string().optional(),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const supplier = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return (
        await tx.query(
          `INSERT INTO public.suppliers (tenant_id, name, contact_name, phone, email, document)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
          [tenantId, body.name, body.contactName ?? null, body.phone ?? null, body.email ?? null, body.document ?? null]
        )
      ).rows[0];
    });
    res.status(201).json({ supplier });
  } catch (err) {
    next(err);
  }
});

inventoryRouter.post('/inventory/ingredients', requirePermission('products.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().min(2).max(100),
        unit: z.enum(['un', 'g', 'kg', 'ml', 'l', 'pct', 'cx']).default('un'),
        unitCostCents: z.number().int().min(0),
        quantity: z.number().default(0),
        minQuantity: z.number().min(0).default(0),
        supplierId: z.string().uuid().optional().nullable(),
        expiryDate: z.string().optional().nullable(),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const ingredient = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return (
        await tx.query(
          `INSERT INTO public.ingredients (tenant_id, supplier_id, name, unit, unit_cost_cents, quantity, min_quantity, expiry_date)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
          [tenantId, body.supplierId ?? null, body.name.trim(), body.unit, body.unitCostCents, body.quantity, body.minQuantity, body.expiryDate ?? null]
        )
      ).rows[0];
    });
    res.status(201).json({ ingredient });
  } catch (err) {
    next(err);
  }
});

inventoryRouter.delete('/inventory/ingredients/:id', requirePermission('products.manage'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query(
        'DELETE FROM public.ingredients WHERE id = $1 AND tenant_id = $2',
        [req.params.id, tenantId]
      );
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

inventoryRouter.post('/inventory/movements', requirePermission('products.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        itemType: z.enum(['product', 'ingredient']),
        itemId: z.string().uuid(),
        movementType: z.enum(['in', 'out', 'adjustment', 'loss', 'inventory_count', 'purchase']),
        quantity: z.number().positive(),
        reason: z.string().min(2).max(200),
        unitCostCents: z.number().int().min(0).optional(),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const isNegative = ['out', 'loss'].includes(body.movementType);
    const delta = isNegative ? -body.quantity : body.quantity;

    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      if (body.itemType === 'ingredient') {
        await tx.query(
          `UPDATE public.ingredients
              SET quantity = quantity + $1,
                  unit_cost_cents = COALESCE($2, unit_cost_cents),
                  updated_at = now()
            WHERE id = $3 AND tenant_id = $4`,
          [delta, body.unitCostCents ?? null, body.itemId, tenantId]
        );
        await tx.query(
          `INSERT INTO public.inventory_movements (tenant_id, item_type, ingredient_id, movement_type, quantity_delta, unit_cost_cents, reason, created_by)
           VALUES ($1,'ingredient',$2,$3,$4,$5,$6,$7)`,
          [tenantId, body.itemId, body.movementType, delta, body.unitCostCents ?? null, body.reason, userId]
        );
      } else {
        await tx.query(
          `UPDATE public.inventory_items SET quantity = quantity + $1, updated_at = now()
            WHERE product_id = $2 AND tenant_id = $3`,
          [delta, body.itemId, tenantId]
        );
        await tx.query(
          `INSERT INTO public.inventory_movements (tenant_id, item_type, product_id, movement_type, quantity_delta, reason, created_by)
           VALUES ($1,'product',$2,$3,$4,$5,$6)`,
          [tenantId, body.itemId, body.movementType, delta, body.reason, userId]
        );
      }
    });
    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

inventoryRouter.post('/inventory/recipes', requirePermission('products.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        productId: z.string().uuid(),
        notes: z.string().max(400).optional(),
        items: z
          .array(
            z.object({
              ingredientId: z.string().uuid(),
              quantity: z.number().positive(),
            })
          )
          .min(1),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const recipe = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const rRes = await tx.query<{ id: string }>(
        `INSERT INTO public.recipes (tenant_id, product_id, notes)
         VALUES ($1,$2,$3)
         ON CONFLICT (product_id) DO UPDATE SET notes = EXCLUDED.notes, updated_at = now()
         RETURNING id`,
        [tenantId, body.productId, body.notes ?? null]
      );
      const recipeId = rRes.rows[0].id;
      await tx.query('DELETE FROM public.recipe_items WHERE recipe_id = $1 AND tenant_id = $2', [recipeId, tenantId]);

      let totalCostCents = 0;
      for (const item of body.items) {
        const ing = (
          await tx.query<{ unit_cost_cents: number }>(
            'SELECT unit_cost_cents FROM public.ingredients WHERE id = $1 AND tenant_id = $2',
            [item.ingredientId, tenantId]
          )
        ).rows[0];
        if (!ing) continue;
        totalCostCents += Math.round(ing.unit_cost_cents * item.quantity);
        await tx.query(
          `INSERT INTO public.recipe_items (tenant_id, recipe_id, ingredient_id, quantity)
           VALUES ($1,$2,$3,$4)`,
          [tenantId, recipeId, item.ingredientId, item.quantity]
        );
      }

      // Atualizar custo estimado (CMV) do produto automaticamente
      await tx.query('UPDATE public.products SET cost_cents = $1, updated_at = now() WHERE id = $2 AND tenant_id = $3', [
        totalCostCents,
        body.productId,
        tenantId,
      ]);
      return { recipeId, estimatedCostCents: totalCostCents };
    });
    res.status(201).json(recipe);
  } catch (err) {
    next(err);
  }
});

inventoryRouter.delete('/inventory/recipes/:recipeId/items/:itemId', requirePermission('products.manage'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query(
        'DELETE FROM public.recipe_items WHERE id = $1 AND recipe_id = $2 AND tenant_id = $3',
        [req.params.itemId, req.params.recipeId, tenantId]
      );
      const rec = (
        await tx.query<{ product_id: string }>(
          'SELECT product_id FROM public.recipes WHERE id = $1 AND tenant_id = $2 LIMIT 1',
          [req.params.recipeId, tenantId]
        )
      ).rows[0];
      if (rec) {
        const cmvRes = await tx.query<{ total: string }>(
          `SELECT COALESCE(SUM(ROUND(ri.quantity * i.unit_cost_cents)), 0)::text AS total
             FROM public.recipe_items ri
             JOIN public.ingredients i ON i.id = ri.ingredient_id
            WHERE ri.recipe_id = $1 AND ri.tenant_id = $2`,
          [req.params.recipeId, tenantId]
        );
        await tx.query(
          'UPDATE public.products SET cost_cents = $1, updated_at = now() WHERE id = $2 AND tenant_id = $3',
          [Number(cmvRes.rows[0]?.total ?? 0), rec.product_id, tenantId]
        );
      }
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

inventoryRouter.delete('/inventory/recipes/:recipeId', requirePermission('products.manage'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query('DELETE FROM public.recipes WHERE id = $1 AND tenant_id = $2', [
        req.params.recipeId,
        tenantId,
      ]);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
