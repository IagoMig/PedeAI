import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { requireTenant } from '../auth/middleware.js';

export const notificationsRouter = Router();
notificationsRouter.use(requireTenant);

notificationsRouter.get('/notifications', async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const data = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const items = (
        await tx.query(
          `SELECT * FROM public.notifications
            WHERE tenant_id = $1 AND (target_user_id IS NULL OR target_user_id = $2)
            ORDER BY created_at DESC
            LIMIT 40`,
          [tenantId, userId]
        )
      ).rows;
      const unreadCount = Number(
        (
          await tx.query<{ c: string }>(
            `SELECT count(*)::text AS c FROM public.notifications
              WHERE tenant_id = $1 AND is_read = false AND (target_user_id IS NULL OR target_user_id = $2)`,
            [tenantId, userId]
          )
        ).rows[0].c
      );
      const preferences = (
        await tx.query('SELECT * FROM public.notification_preferences WHERE tenant_id = $1 AND user_id = $2', [tenantId, userId])
      ).rows;
      return { notifications: items, unreadCount, preferences };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

notificationsRouter.post('/notifications/read-all', async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query(
        `UPDATE public.notifications SET is_read = true
          WHERE tenant_id = $1 AND is_read = false AND (target_user_id IS NULL OR target_user_id = $2)`,
        [tenantId, userId]
      );
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.put('/notifications/preferences', async (req, res, next) => {
  try {
    const body = z
      .object({
        eventType: z.string(),
        panelEnabled: z.boolean(),
        soundEnabled: z.boolean(),
        emailEnabled: z.boolean(),
        whatsappEnabled: z.boolean(),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query(
        `INSERT INTO public.notification_preferences (tenant_id, user_id, event_type, panel_enabled, sound_enabled, email_enabled, whatsapp_enabled)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (tenant_id, user_id, event_type) DO UPDATE
           SET panel_enabled = EXCLUDED.panel_enabled,
               sound_enabled = EXCLUDED.sound_enabled,
               email_enabled = EXCLUDED.email_enabled,
               whatsapp_enabled = EXCLUDED.whatsapp_enabled`,
        [tenantId, userId, body.eventType, body.panelEnabled, body.soundEnabled, body.emailEnabled, body.whatsappEnabled]
      );
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
