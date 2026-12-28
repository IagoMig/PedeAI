import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { requirePermission, requireTenant } from '../auth/middleware.js';
import { generateOpaqueToken, generateShortCode, sha256Hex } from '../../lib/security.js';

export const printingTenantRouter = Router();
export const printBridgePublicRouter = Router();

// --- Rotas públicas do aplicativo Windows PedeAí Print Bridge (autenticadas via pairing_code ou bridge token) ---
printBridgePublicRouter.post('/pair', async (req, res, next) => {
  try {
    const body = z
      .object({
        pairingCode: z.string().min(4).max(16),
        hostOs: z.string().optional(),
        version: z.string().optional(),
        name: z.string().optional(),
      })
      .parse(req.body);

    const paired = await db.withSystemTx(async (tx) => {
      const bRes = await tx.query<{ id: string; tenant_id: string; name: string }>(
        `SELECT id, tenant_id, name FROM public.print_bridges
          WHERE upper(pairing_code) = upper($1)
            AND pairing_expires_at > now()
          LIMIT 1`,
        [body.pairingCode.trim()]
      );
      const bridge = bRes.rows[0];
      if (!bridge) return null;
      const rawToken = `pb_${generateOpaqueToken(32)}`;
      await tx.query(
        `UPDATE public.print_bridges
            SET token_hash = $1,
                pairing_code = NULL,
                pairing_expires_at = NULL,
                status = 'online',
                host_os = COALESCE($2, host_os),
                version = COALESCE($3, version),
                name = COALESCE($4, name),
                last_heartbeat_at = now(),
                updated_at = now()
          WHERE id = $5`,
        [sha256Hex(rawToken), body.hostOs ?? 'Windows', body.version ?? '1.0.0', body.name ?? null, bridge.id]
      );
      return { bridgeId: bridge.id, tenantId: bridge.tenant_id, token: rawToken, name: bridge.name };
    });

    if (!paired) {
      res.status(401).json({ error: 'Código de pareamento inválido ou expirado.' });
      return;
    }
    res.json(paired);
  } catch (err) {
    next(err);
  }
});

async function resolveBridgeByToken(authHeader?: string) {
  if (!authHeader?.startsWith('Bearer ')) return null;
  const raw = authHeader.slice(7).trim();
  if (!raw) return null;
  const hash = sha256Hex(raw);
  return db.withSystemTx(async (tx) => {
    const r = await tx.query<{ id: string; tenant_id: string; name: string }>(
      'SELECT id, tenant_id, name FROM public.print_bridges WHERE token_hash = $1 LIMIT 1',
      [hash]
    );
    return r.rows[0] ?? null;
  });
}

printBridgePublicRouter.post('/heartbeat', async (req, res, next) => {
  try {
    const bridge = await resolveBridgeByToken(req.headers.authorization);
    if (!bridge) {
      res.status(401).json({ error: 'Token de Print Bridge inválido.' });
      return;
    }
    await db.withSystemTx(async (tx) => {
      await tx.query(
        `UPDATE public.print_bridges SET status = 'online', last_heartbeat_at = now(), updated_at = now() WHERE id = $1`,
        [bridge.id]
      );
    });
    res.json({ ok: true, bridgeId: bridge.id, serverTime: new Date().toISOString() });
  } catch (err) {
    next(err);
  }
});

printBridgePublicRouter.get('/jobs', async (req, res, next) => {
  try {
    const bridge = await resolveBridgeByToken(req.headers.authorization);
    if (!bridge) {
      res.status(401).json({ error: 'Token de Print Bridge inválido.' });
      return;
    }
    const jobs = await db.withSystemTx(async (tx) => {
      const pending = await tx.query(
        `SELECT pj.*, p.name AS printer_name, p.connection_type, p.address AS printer_address
           FROM public.print_jobs pj
           LEFT JOIN public.printers p ON p.id = pj.printer_id
          WHERE pj.tenant_id = $1
            AND pj.status IN ('pending', 'failed')
            AND pj.attempts < 5
          ORDER BY pj.created_at ASC
          LIMIT 20`,
        [bridge.tenant_id]
      );
      for (const j of pending.rows) {
        await tx.query(
          `UPDATE public.print_jobs
              SET status = 'claimed', bridge_id = $1, claimed_at = now(), attempts = attempts + 1
            WHERE id = $2`,
          [bridge.id, j.id]
        );
      }
      return pending.rows;
    });
    res.json({ jobs });
  } catch (err) {
    next(err);
  }
});

printBridgePublicRouter.post('/jobs/:id/ack', async (req, res, next) => {
  try {
    const bridge = await resolveBridgeByToken(req.headers.authorization);
    if (!bridge) {
      res.status(401).json({ error: 'Token de Print Bridge inválido.' });
      return;
    }
    const body = z
      .object({
        status: z.enum(['printed', 'failed']),
        error: z.string().max(400).optional(),
      })
      .parse(req.body);
    await db.withSystemTx(async (tx) => {
      await tx.query(
        `UPDATE public.print_jobs
            SET status = $1,
                last_error = $2,
                printed_at = CASE WHEN $1 = 'printed' THEN now() ELSE printed_at END
          WHERE id = $3 AND tenant_id = $4`,
        [body.status, body.error ?? null, req.params.id, bridge.tenant_id]
      );
      await tx.query(
        `INSERT INTO public.print_events (tenant_id, print_job_id, event_type, detail)
         VALUES ($1,$2,$3,$4)`,
        [bridge.tenant_id, req.params.id, `job.${body.status}`, body.error ?? 'Confirmado pelo PedeAí Print Bridge']
      );
      if (body.status === 'failed') {
        await tx.query(
          `INSERT INTO public.notifications (tenant_id, type, title, body, severity, link_url)
           VALUES ($1,'printer.offline','Falha na impressão',$2,'warning','/app/impressao')`,
          [bridge.tenant_id, body.error ?? 'O pedido permanece salvo no painel. Verifique a impressora.']
        );
      }
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// --- Rotas autenticadas do painel do restaurante ---
printingTenantRouter.use(requireTenant);

printingTenantRouter.get('/printing', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const data = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const bridges = (
        await tx.query(
          `SELECT id, name, pairing_code, pairing_expires_at, status, host_os, version, last_heartbeat_at, created_at
             FROM public.print_bridges WHERE tenant_id = $1 ORDER BY created_at DESC`,
          [tenantId]
        )
      ).rows;
      const printers = (
        await tx.query('SELECT * FROM public.printers WHERE tenant_id = $1 ORDER BY is_default DESC, created_at ASC', [
          tenantId,
        ])
      ).rows;
      const jobs = (
        await tx.query(
          `SELECT pj.*, p.name AS printer_name
             FROM public.print_jobs pj
             LEFT JOIN public.printers p ON p.id = pj.printer_id
            WHERE pj.tenant_id = $1
            ORDER BY pj.created_at DESC LIMIT 40`,
          [tenantId]
        )
      ).rows;
      return { bridges, printers, jobs };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

printingTenantRouter.post('/printing/bridges/pairing-code', requirePermission('integrations.manage'), async (req, res, next) => {
  try {
    const { name } = z.object({ name: z.string().min(2).max(80).default('PC Caixa Windows') }).parse(req.body ?? {});
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const code = generateShortCode(6);

    const bridge = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const r = await tx.query(
        `INSERT INTO public.print_bridges (tenant_id, name, pairing_code, pairing_expires_at, status)
         VALUES ($1,$2,$3, now() + interval '30 minutes', 'awaiting_pairing')
         RETURNING id, name, pairing_code, pairing_expires_at, status`,
        [tenantId, name, code]
      );
      return r.rows[0];
    });
    res.status(201).json({ bridge });
  } catch (err) {
    next(err);
  }
});

printingTenantRouter.post('/printing/printers', requirePermission('integrations.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().min(2).max(80),
        connectionType: z.enum(['usb', 'network', 'spooler', 'preview']).default('usb'),
        address: z.string().max(160).optional().nullable(),
        paperWidthMm: z.union([z.literal(58), z.literal(80)]).default(80),
        sectors: z.array(z.string()).min(1).default(['cozinha', 'expedicao', 'balcao']),
        isDefault: z.boolean().default(false),
        bridgeId: z.string().uuid().optional().nullable(),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const printer = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      if (body.isDefault) {
        await tx.query('UPDATE public.printers SET is_default = false WHERE tenant_id = $1', [tenantId]);
      }
      const r = await tx.query(
        `INSERT INTO public.printers (tenant_id, bridge_id, name, connection_type, address, paper_width_mm, sectors, is_default)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [tenantId, body.bridgeId ?? null, body.name, body.connectionType, body.address ?? null, body.paperWidthMm, body.sectors, body.isDefault]
      );
      return r.rows[0];
    });
    res.status(201).json({ printer });
  } catch (err) {
    next(err);
  }
});

printingTenantRouter.post('/printing/test', requirePermission('integrations.manage'), async (req, res, next) => {
  try {
    const body = z
      .object({
        printerId: z.string().uuid().optional().nullable(),
        paperWidthMm: z.union([z.literal(58), z.literal(80)]).default(80),
      })
      .parse(req.body ?? {});
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const job = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const rest = (await tx.query<{ name: string }>('SELECT name FROM public.restaurants WHERE id = $1', [tenantId])).rows[0];
      const key = `test:${tenantId}:${Date.now()}`;
      const payload = {
        orderNumber: 0,
        customerName: 'TESTE DE IMPRESSÃO',
        restaurantName: rest?.name || 'PedeAí',
        items: [{ name: 'Comanda térmica funcionando corretamente', quantity: 1, lineTotalCents: 0 }],
        totalCents: 0,
        nonFiscalNotice: 'TESTE — NÃO É DOCUMENTO FISCAL',
        printedAt: new Date().toISOString(),
      };
      const r = await tx.query(
        `INSERT INTO public.print_jobs (tenant_id, printer_id, idempotency_key, ticket_type, sector, paper_width_mm, payload, status, requested_by)
         VALUES ($1,$2,$3,'test','expedicao',$4,$5,'pending',$6) RETURNING *`,
        [tenantId, body.printerId ?? null, key, body.paperWidthMm, JSON.stringify(payload), userId]
      );
      return r.rows[0];
    });
    res.status(201).json({ job });
  } catch (err) {
    next(err);
  }
});

printingTenantRouter.post('/printing/jobs/:id/mark-printed', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query(
        `UPDATE public.print_jobs
            SET status = 'printed', printed_at = now()
          WHERE id = $1 AND tenant_id = $2`,
        [req.params.id, tenantId]
      );
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
