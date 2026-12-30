import crypto from 'node:crypto';
import http from 'node:http';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  type WASocket,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import pino from 'pino';
import QRCode from 'qrcode';
import { db } from '../../db/index.js';
import { logger } from '../../lib/logger.js';
import { clearTenantAuthState, usePostgresAuthState } from './baileys-auth-store.js';
import { runConversationEngine } from './engine/conversation-engine.js';
import { MessageDebouncer } from './engine/message-debouncer.js';
import {
  claimPendingOutboundMessages,
  markQueueItemFailed,
  markQueueItemSent,
} from './message-queue.js';
import { getOrGenerateMenuPdf } from './pdf-menu-generator.js';

/**
 * MOTOR EM NUVEM DO WHATSAPP (DUAL-ENGINE: VERCEL DAEMON 24/7 + FLUID COMPUTE) — PEDI
 *
 * Opera 100% na nuvem sem depender de nenhum computador local ligado:
 * 1. Modo `daemon` (container 24/7 na Vercel Daemons / Docker): mantém WebSockets contínuos,
 *    responde healthcheck HTTP em `:8080/healthz` e faz shutdown limpo no `SIGTERM`.
 * 2. Modo `fluid` / `standalone` (embutido no backend Express / Fluid Compute da Vercel):
 *    assume automaticamente o lease no PostgreSQL sempre que nenhum daemon dedicado estiver
 *    segurando a sessão, gerando QR Code e Código de 8 dígitos direto da nuvem em segundos.
 * 3. Coordenação distribuída por `lease_owner` e `lease_expires_at` no PostgreSQL garante
 *    que duas instâncias nunca disputem a mesma sessão do WhatsApp (`connectionReplaced`).
 */

export type WhatsAppRuntimeMode = 'daemon' | 'fluid' | 'standalone';

interface TenantSocketEntry {
  tenantId: string;
  socket: WASocket | null;
  reconnectAttempts: number;
  reconnectTimer: NodeJS.Timeout | null;
  connected: boolean;
  starting: boolean;
  stopping: boolean;
  pairingPhone: string | null;
  pairingCodeRequested: boolean;
  flushAuth: (() => Promise<void>) | null;
}

const RUNTIME_MODE: WhatsAppRuntimeMode =
  process.env.WHATSAPP_RUNTIME_MODE === 'daemon'
    ? 'daemon'
    : process.env.VERCEL
      ? 'fluid'
      : 'standalone';

const NODE_ID = `${RUNTIME_MODE}:${process.env.VERCEL_REGION || 'cloud'}:${crypto
  .randomUUID()
  .slice(0, 12)}`;

const LEASE_TTL_SECONDS = 35;

const activeSockets = new Map<string, TenantSocketEntry>();
const debouncer = new MessageDebouncer();
const baileysLogger = pino({ level: process.env.BAILEYS_LOG_LEVEL || 'silent' });
const debounceCache = new Map<string, { value: number; expiresAt: number }>();

let embeddedStarted = false;
let shuttingDown = false;
let isSyncingSessions = false;
let isDrainingQueues = false;
let lastNodeHeartbeatAt = 0;
let syncIntervalTimer: NodeJS.Timeout | null = null;
let queueIntervalTimer: NodeJS.Timeout | null = null;
let healthServer: http.Server | null = null;

function phoneToJid(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return `${digits}@s.whatsapp.net`;
}

function jidToPhone(jid: string): string {
  return jid.split('@')[0].split(':')[0].replace(/\D/g, '');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function pulseWorkerNodeHeartbeat(): Promise<void> {
  lastNodeHeartbeatAt = Date.now();
  try {
    await db.withSystemTx(async (tx) => {
      await tx.query(
        `INSERT INTO public.whatsapp_worker_nodes (node_id, runtime_mode, region, active_sessions, last_heartbeat_at)
         VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (node_id) DO UPDATE
           SET active_sessions = EXCLUDED.active_sessions,
               last_heartbeat_at = now()`,
        [NODE_ID, RUNTIME_MODE, process.env.VERCEL_REGION || 'local', activeSockets.size]
      );
      // Limpeza oportunista de nós inativos há mais de 5 minutos
      await tx.query(
        `DELETE FROM public.whatsapp_worker_nodes WHERE last_heartbeat_at < now() - interval '5 minutes'`
      );
    });
  } catch (err) {
    logger.warn('Failed pulsing WhatsApp worker node heartbeat', { err: String(err) });
  }
}

export async function hasActiveDedicatedDaemon(): Promise<boolean> {
  if (RUNTIME_MODE === 'daemon') return true;
  try {
    return await db.withSystemTx(async (tx) => {
      const r = await tx.query<{ ok: number }>(
        `SELECT 1 AS ok
           FROM public.whatsapp_worker_nodes
          WHERE runtime_mode = 'daemon'
            AND last_heartbeat_at > now() - interval '30 seconds'
          LIMIT 1`
      );
      return Boolean(r.rows[0]);
    });
  } catch {
    return false;
  }
}

async function tryClaimOrRenewLease(tenantId: string): Promise<boolean> {
  if (shuttingDown) return false;
  try {
    return await db.withSystemTx(async (tx) => {
      const r = await tx.query<{ tenant_id: string }>(
        `UPDATE public.whatsapp_channels
            SET lease_owner = $2,
                lease_mode = $3,
                lease_expires_at = now() + ($4 || ' seconds')::interval,
                worker_heartbeat_at = now()
          WHERE tenant_id = $1
            AND desired_state = 'connected'
            AND (
              lease_owner IS NULL
              OR lease_owner = $2
              OR lease_expires_at IS NULL
              OR lease_expires_at < now()
            )
          RETURNING tenant_id`,
        [tenantId, NODE_ID, RUNTIME_MODE, String(LEASE_TTL_SECONDS)]
      );
      return Boolean(r.rows[0]);
    });
  } catch {
    return false;
  }
}

async function doesNodeOwnLease(tenantId: string): Promise<boolean> {
  try {
    return await db.withSystemTx(async (tx) => {
      const r = await tx.query<{ lease_owner: string | null; desired_state: string }>(
        `SELECT lease_owner, desired_state
           FROM public.whatsapp_channels
          WHERE tenant_id = $1
          LIMIT 1`,
        [tenantId]
      );
      const row = r.rows[0];
      return Boolean(row && row.desired_state === 'connected' && row.lease_owner === NODE_ID);
    });
  } catch {
    return false;
  }
}

async function releaseLease(tenantId: string): Promise<void> {
  try {
    await db.withSystemTx(async (tx) => {
      await tx.query(
        `UPDATE public.whatsapp_channels
            SET lease_owner = NULL,
                lease_mode = NULL,
                lease_expires_at = NULL
          WHERE tenant_id = $1 AND lease_owner = $2`,
        [tenantId, NODE_ID]
      );
    });
  } catch {
    // ignore
  }
}

async function updateChannelState(
  tenantId: string,
  fields: {
    connection_state?: string;
    status?: string;
    qr_code_raw?: string | null;
    qr_code_data_url?: string | null;
    qr_expires_at?: Date | null;
    pairing_code?: string | null;
    pairing_phone?: string | null;
    connected_jid?: string | null;
    display_phone?: string | null;
    last_error?: string | null;
  }
) {
  await db.withSystemTx(async (tx) => {
    await tx.query(
      `UPDATE public.whatsapp_channels
          SET connection_state = COALESCE($2, connection_state),
              status = COALESCE($3, status),
              qr_code_raw = CASE WHEN $4::boolean THEN $5 ELSE qr_code_raw END,
              qr_code_data_url = CASE WHEN $4::boolean THEN $6 ELSE qr_code_data_url END,
              qr_expires_at = CASE WHEN $4::boolean THEN $7 ELSE qr_expires_at END,
              connected_jid = COALESCE($8, connected_jid),
              display_phone = COALESCE($9, display_phone),
              last_error = $10,
              pairing_code = CASE WHEN $11::boolean THEN $12 ELSE pairing_code END,
              pairing_phone = CASE WHEN $13::boolean THEN $14 ELSE pairing_phone END,
              worker_heartbeat_at = now(),
              lease_owner = CASE WHEN lease_owner = $15 THEN $15 ELSE lease_owner END,
              lease_expires_at = CASE
                WHEN lease_owner = $15 THEN now() + interval '35 seconds'
                ELSE lease_expires_at
              END,
              updated_at = now()
        WHERE tenant_id = $1`,
      [
        tenantId,
        fields.connection_state ?? null,
        fields.status ?? null,
        fields.qr_code_raw !== undefined,
        fields.qr_code_raw ?? null,
        fields.qr_code_data_url ?? null,
        fields.qr_expires_at ?? null,
        fields.connected_jid ?? null,
        fields.display_phone ?? null,
        fields.last_error ?? null,
        fields.pairing_code !== undefined,
        fields.pairing_code ?? null,
        fields.pairing_phone !== undefined,
        fields.pairing_phone ?? null,
        NODE_ID,
      ]
    );
  });
}

async function startTenantSocket(
  tenantId: string,
  pairingPhone: string | null = null
): Promise<boolean> {
  if (shuttingDown) return false;
  const existing = activeSockets.get(tenantId);
  if (existing?.socket || existing?.starting) return true;

  const claimed = await tryClaimOrRenewLease(tenantId);
  if (!claimed) return false;

  const entry: TenantSocketEntry = existing ?? {
    tenantId,
    socket: null,
    reconnectAttempts: 0,
    reconnectTimer: null,
    connected: false,
    starting: true,
    stopping: false,
    pairingPhone,
    pairingCodeRequested: false,
    flushAuth: null,
  };
  entry.starting = true;
  entry.stopping = false;
  entry.pairingPhone = pairingPhone;
  entry.pairingCodeRequested = false;
  activeSockets.set(tenantId, entry);

  try {
    await updateChannelState(tenantId, {
      connection_state: 'connecting',
      last_error: null,
    });

    const { state, saveCreds, flushNow } = await usePostgresAuthState(db, tenantId);
    entry.flushAuth = flushNow;

    let version: [number, number, number] | undefined;
    try {
      const latest = await fetchLatestBaileysVersion();
      version = latest.version;
    } catch {
      version = undefined;
    }

    const sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: state,
      logger: baileysLogger,
      printQRInTerminal: false,
      markOnlineOnConnect: false,
      syncFullHistory: false,
      browser: ['Ubuntu', 'Chrome', '20.0.04'],
    });

    entry.socket = sock;
    entry.starting = false;

    sock.ev.on('creds.update', () => {
      saveCreds().catch((err) =>
        logger.error('Failed saving Baileys creds', { tenantId, err: String(err) })
      );
    });

    sock.ev.on('connection.update', async (update) => {
      if (entry.stopping || shuttingDown) return;
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        if (entry.pairingPhone && !state.creds.registered) {
          if (!entry.pairingCodeRequested) {
            entry.pairingCodeRequested = true;
            try {
              const rawCode = await sock.requestPairingCode(entry.pairingPhone);
              const formatted =
                rawCode.length === 8
                  ? `${rawCode.slice(0, 4)}-${rawCode.slice(4)}`
                  : rawCode;
              await updateChannelState(tenantId, {
                connection_state: 'qr_ready',
                status: 'awaiting_credentials',
                qr_code_raw: null,
                qr_code_data_url: null,
                qr_expires_at: new Date(Date.now() + 180_000),
                pairing_code: formatted,
                last_error: null,
              });
              logger.info('WhatsApp Pairing Code ready in cloud', {
                tenantId,
                nodeId: NODE_ID,
              });
            } catch (err) {
              entry.pairingCodeRequested = false;
              logger.error('Failed requesting WhatsApp pairing code', {
                tenantId,
                err: String(err),
              });
              await updateChannelState(tenantId, {
                connection_state: 'error',
                last_error:
                  'Não foi possível gerar o código de 8 dígitos para este número. Confira o DDD ou conecte via QR Code.',
              });
            }
          }
        } else {
          const dataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 1 });
          await updateChannelState(tenantId, {
            connection_state: 'qr_ready',
            status: 'awaiting_credentials',
            qr_code_raw: qr,
            qr_code_data_url: dataUrl,
            qr_expires_at: new Date(Date.now() + 55_000),
            pairing_code: null,
            last_error: null,
          });
          logger.info('WhatsApp QR Code ready in cloud', { tenantId, nodeId: NODE_ID });
        }
      }

      if (connection === 'open') {
        entry.connected = true;
        entry.reconnectAttempts = 0;
        entry.pairingPhone = null;
        entry.pairingCodeRequested = false;
        if (entry.flushAuth) {
          await entry.flushAuth().catch(() => undefined);
        }
        const jid = sock.user?.id || '';
        const phone = jidToPhone(jid);
        await updateChannelState(tenantId, {
          connection_state: 'connected',
          status: 'connected_live',
          qr_code_raw: null,
          qr_code_data_url: null,
          qr_expires_at: null,
          pairing_code: null,
          pairing_phone: null,
          connected_jid: jid,
          display_phone: phone,
          last_error: null,
        });
        logger.info('WhatsApp connected in cloud for tenant', {
          tenantId,
          phone,
          nodeId: NODE_ID,
        });
      }

      if (connection === 'close') {
        entry.connected = false;
        entry.socket = null;
        if (entry.flushAuth) {
          await entry.flushAuth().catch(() => undefined);
        }
        if (entry.stopping || shuttingDown) return;

        const statusCode = (lastDisconnect?.error as Boom | undefined)?.output?.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;
        const restartRequired = statusCode === DisconnectReason.restartRequired;
        const connectionReplaced = statusCode === DisconnectReason.connectionReplaced;

        if (loggedOut) {
          logger.warn('WhatsApp logged out for tenant, clearing session', { tenantId });
          await clearTenantAuthState(db, tenantId);
          await db.withSystemTx(async (tx) => {
            await tx.query(
              `UPDATE public.whatsapp_channels
                  SET desired_state = 'disconnected',
                      connection_state = 'disconnected',
                      status = 'awaiting_credentials',
                      qr_code_raw = NULL,
                      qr_code_data_url = NULL,
                      pairing_code = NULL,
                      pairing_phone = NULL,
                      lease_owner = NULL,
                      lease_mode = NULL,
                      lease_expires_at = NULL,
                      last_error = 'Sessão desconectada no celular. Clique em Conectar WhatsApp para parear novamente.'
                WHERE tenant_id = $1`,
              [tenantId]
            );
          });
          activeSockets.delete(tenantId);
          return;
        }

        // Após ler o QR Code ou digitar os 8 dígitos, o WhatsApp emite 515 (restartRequired)
        // para abrir o canal autenticado definitivo: reconectamos imediatamente sem exibir erro!
        if (restartRequired) {
          entry.reconnectAttempts = 0;
          entry.reconnectTimer = setTimeout(() => {
            entry.reconnectTimer = null;
            void startTenantSocket(tenantId, null);
          }, 150);
          return;
        }

        // Verificar se este nó ainda é o dono legítimo do lease antes de reconectar
        const stillOwns = await doesNodeOwnLease(tenantId);
        if (!stillOwns || connectionReplaced) {
          if (connectionReplaced) {
            await releaseLease(tenantId);
          }
          activeSockets.delete(tenantId);
          return;
        }

        entry.reconnectAttempts += 1;
        const delayMs = Math.min(45_000, Math.pow(2, entry.reconnectAttempts) * 1200);
        await updateChannelState(tenantId, {
          connection_state: 'reconnecting',
          last_error: `Reconectando sessão automaticamente na nuvem em ${Math.round(
            delayMs / 1000
          )}s...`,
        });
        entry.reconnectTimer = setTimeout(() => {
          entry.reconnectTimer = null;
          void startTenantSocket(tenantId, entry.pairingPhone);
        }, delayMs);
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;

      for (const msg of messages) {
        if (!msg.message || msg.key.fromMe) continue;
        const remoteJid = msg.key.remoteJid || '';
        if (
          !remoteJid ||
          remoteJid.endsWith('@g.us') ||
          remoteJid.endsWith('@newsletter') ||
          remoteJid === 'status@broadcast'
        ) {
          continue;
        }

        if (msg.message.audioMessage) {
          const restRow = await db.withSystemTx(async (tx) => {
            return (
              await tx.query<{ name: string; slug: string }>(
                `SELECT name, slug FROM public.restaurants WHERE id = $1 LIMIT 1`,
                [tenantId]
              )
            ).rows[0];
          });
          const appBase = (
            process.env.PUBLIC_APP_URL || 'https://pede-ai-phi.vercel.app'
          ).replace(/\/$/, '');
          const storeLink = restRow?.slug ? `${appBase}/${restRow.slug}` : appBase;
          await sock.sendMessage(remoteJid, {
            text: `Não conseguimos ouvir áudios por aqui. Por favor, escreva seu pedido por texto.\n\nSe preferir, você também pode pedir direto pelo nosso cardápio online:\n${storeLink}`,
          });
          continue;
        }

        const text =
          msg.message.conversation ||
          msg.message.extendedTextMessage?.text ||
          msg.message.imageMessage?.caption ||
          '';
        if (!text.trim()) continue;

        const phone = jidToPhone(remoteJid);
        const pushName = msg.pushName || phone;
        const externalId = msg.key.id || `${phone}:${Date.now()}`;

        const cachedDebounce = debounceCache.get(tenantId);
        let debounceMs = 700;
        if (cachedDebounce && cachedDebounce.expiresAt > Date.now()) {
          debounceMs = cachedDebounce.value;
        } else {
          debounceMs = await db.withSystemTx(async (tx) => {
            const r = await tx.query<{ debounce_window_ms: number }>(
              `SELECT debounce_window_ms FROM public.chatbot_settings WHERE tenant_id = $1 LIMIT 1`,
              [tenantId]
            );
            return r.rows[0]?.debounce_window_ms ?? 700;
          });
          debounceCache.set(tenantId, { value: debounceMs, expiresAt: Date.now() + 30_000 });
        }

        debouncer.enqueue(
          {
            tenantId,
            customerPhone: phone,
            customerName: pushName,
            text: text.trim(),
            externalMessageId: externalId,
          },
          debounceMs,
          async (combined) => {
            await handleCombinedInboundMessage(tenantId, remoteJid, combined, sock);
          }
        );
      }
    });

    return true;
  } catch (err) {
    entry.starting = false;
    activeSockets.delete(tenantId);
    await releaseLease(tenantId);
    logger.error('Error starting Baileys socket in cloud', { tenantId, err: String(err) });
    await updateChannelState(tenantId, {
      connection_state: 'error',
      status: 'error',
      last_error: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}

async function handleCombinedInboundMessage(
  tenantId: string,
  remoteJid: string,
  combined: { customerPhone: string; customerName: string; text: string; externalMessageId?: string },
  sock: WASocket
): Promise<void> {
  try {
    const out = await db.withSystemTx(async (tx) => {
      const convRes = await tx.query<{ id: string }>(
        `INSERT INTO public.conversations (tenant_id, customer_phone, customer_name, channel, mode, status, remote_jid)
         VALUES ($1, $2, $3, 'whatsapp', 'bot', 'open', $4)
         ON CONFLICT (tenant_id, customer_phone, channel) DO UPDATE
           SET customer_name = COALESCE(NULLIF(EXCLUDED.customer_name, ''), public.conversations.customer_name),
               remote_jid = COALESCE(EXCLUDED.remote_jid, public.conversations.remote_jid),
               mode = CASE WHEN public.conversations.status = 'closed' THEN 'bot' ELSE public.conversations.mode END,
               status = 'open',
               last_message_at = now()
         RETURNING id`,
        [tenantId, combined.customerPhone, combined.customerName, remoteJid]
      );
      const conversationId = convRes.rows[0].id;

      const engineResult = await runConversationEngine(tx, {
        tenantId,
        conversationId,
        customerPhone: combined.customerPhone,
        customerName: combined.customerName,
        messageText: combined.text,
        channel: 'whatsapp',
        externalMessageId: combined.externalMessageId ?? null,
      });

      await tx.query(
        `UPDATE public.whatsapp_channels SET last_event_at = now(), worker_heartbeat_at = now() WHERE tenant_id = $1`,
        [tenantId]
      );

      let pdfData: { buffer: Buffer; filename: string; caption?: string } | null = null;
      const pdfAttachment = engineResult.attachments.find((a) => a.type === 'pdf_menu');
      if (pdfAttachment) {
        const generated = await getOrGenerateMenuPdf(tx, tenantId);
        pdfData = {
          buffer: generated.buffer,
          filename: generated.filename,
          caption: pdfAttachment.caption,
        };
      }

      return { engineResult, pdfData };
    });

    if (out.engineResult.deduplicated) return;

    for (const reply of out.engineResult.replies) {
      await sock.sendMessage(remoteJid, { text: reply });
    }

    if (out.pdfData) {
      await sock.sendMessage(remoteJid, {
        document: out.pdfData.buffer,
        mimetype: 'application/pdf',
        fileName: out.pdfData.filename,
        caption: out.pdfData.caption,
      });
    }
  } catch (err) {
    logger.error('Failed processing inbound WhatsApp message', {
      tenantId,
      phone: combined.customerPhone,
      err: String(err),
    });
  }
}

async function stopTenantSocket(
  tenantId: string,
  opts: { preserveChannelState?: boolean } = {}
): Promise<void> {
  const entry = activeSockets.get(tenantId);
  if (entry) {
    entry.stopping = true;
    if (entry.reconnectTimer) {
      clearTimeout(entry.reconnectTimer);
      entry.reconnectTimer = null;
    }
    if (entry.flushAuth) {
      await entry.flushAuth().catch(() => undefined);
    }
    if (entry.socket) {
      try {
        entry.socket.end(undefined);
      } catch {
        // ignore
      }
      entry.socket = null;
    }
    entry.connected = false;
    activeSockets.delete(tenantId);
  }

  await releaseLease(tenantId);

  if (!opts.preserveChannelState) {
    await updateChannelState(tenantId, {
      connection_state: 'disconnected',
      status: 'awaiting_credentials',
      qr_code_raw: null,
      qr_code_data_url: null,
      pairing_code: null,
      pairing_phone: null,
    });
  }
}

export async function syncDesiredTenantSessions(): Promise<void> {
  if (isSyncingSessions || shuttingDown) return;
  isSyncingSessions = true;
  try {
    if (Date.now() - lastNodeHeartbeatAt >= 10_000) {
      await pulseWorkerNodeHeartbeat();
    }

    const dedicatedDaemonActive =
      RUNTIME_MODE !== 'daemon' ? await hasActiveDedicatedDaemon() : true;

    const rows = await db.withSystemTx(async (tx) => {
      return (
        await tx.query<{
          tenant_id: string;
          desired_state: string;
          connection_state: string;
          provider: string;
          pairing_phone: string | null;
          lease_owner: string | null;
          lease_expires_at: string | null;
        }>(
          `SELECT tenant_id, desired_state, connection_state, provider, pairing_phone, lease_owner, lease_expires_at
             FROM public.whatsapp_channels
            WHERE provider = 'baileys'`
        )
      ).rows;
    });

    const desiredConnected = new Set<string>();
    for (const r of rows) {
      if (r.desired_state === 'connected') {
        desiredConnected.add(r.tenant_id);
        const cur = activeSockets.get(r.tenant_id);

        if (cur) {
          // Se estamos no modo fluid, a sessão já está conectada (não no meio de scan de QR)
          // e um Daemon dedicado 24/7 entrou online, entregamos o lease suavemente ao Daemon
          if (
            RUNTIME_MODE !== 'daemon' &&
            dedicatedDaemonActive &&
            cur.connected &&
            r.connection_state === 'connected'
          ) {
            await stopTenantSocket(r.tenant_id, { preserveChannelState: true });
            continue;
          }

          // Renovar nosso lease no PostgreSQL
          const renewed = await tryClaimOrRenewLease(r.tenant_id);
          if (!renewed) {
            await stopTenantSocket(r.tenant_id, { preserveChannelState: true });
            continue;
          }

          // Usuário alternou entre QR Code e Código de 8 dígitos antes de conectar
          if (!cur.connected && !cur.starting && (cur.pairingPhone ?? null) !== (r.pairing_phone ?? null)) {
            await stopTenantSocket(r.tenant_id, { preserveChannelState: true });
            void startTenantSocket(r.tenant_id, r.pairing_phone ?? null);
          }
        } else {
          const leaseExpired =
            !r.lease_owner ||
            !r.lease_expires_at ||
            new Date(r.lease_expires_at).getTime() < Date.now();

          if (!leaseExpired) continue;

          // Se um daemon dedicado está ativo, instâncias fluid deixam o daemon assumir primeiro
          if (RUNTIME_MODE !== 'daemon' && dedicatedDaemonActive) {
            continue;
          }

          void startTenantSocket(r.tenant_id, r.pairing_phone ?? null);
        }
      } else if (activeSockets.has(r.tenant_id)) {
        await stopTenantSocket(r.tenant_id, { preserveChannelState: false });
      }
    }

    for (const tenantId of Array.from(activeSockets.keys())) {
      if (!desiredConnected.has(tenantId)) {
        await stopTenantSocket(tenantId, { preserveChannelState: false });
      }
    }
  } finally {
    isSyncingSessions = false;
  }
}

export async function drainOutboundQueues(): Promise<void> {
  if (isDrainingQueues || shuttingDown) return;
  isDrainingQueues = true;
  try {
    for (const [tenantId, entry] of activeSockets.entries()) {
      if (!entry.connected || !entry.socket) continue;

      const jobs = await db.withSystemTx((tx) => claimPendingOutboundMessages(tx, tenantId, 10));
      for (const job of jobs) {
        try {
          const jid = job.payload.remoteJid || phoneToJid(job.recipient_phone);
          if (job.message_type === 'document' && job.payload.attachmentType === 'pdf_menu') {
            const pdf = await db.withSystemTx((tx) => getOrGenerateMenuPdf(tx, tenantId));
            await entry.socket.sendMessage(jid, {
              document: pdf.buffer,
              mimetype: 'application/pdf',
              fileName: pdf.filename,
              caption: job.payload.caption,
            });
          } else if (job.payload.text) {
            await entry.socket.sendMessage(jid, { text: job.payload.text });
          }
          await db.withSystemTx((tx) => markQueueItemSent(tx, job.id));
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          await db.withSystemTx((tx) =>
            markQueueItemFailed(tx, job.id, job.attempts, job.max_attempts, msg)
          );
        }
      }
    }
  } finally {
    isDrainingQueues = false;
  }
}

/**
 * Inicia o coordenador em nuvem embutido no servidor Express / Vercel Fluid Compute
 * (sem exigir segundo terminal nem computador local ligado).
 */
export function ensureEmbeddedWhatsAppRuntime(): void {
  if (embeddedStarted || process.env.NODE_ENV === 'test' || RUNTIME_MODE === 'daemon') {
    return;
  }
  embeddedStarted = true;

  void pulseWorkerNodeHeartbeat();
  void syncDesiredTenantSessions();

  syncIntervalTimer = setInterval(() => {
    syncDesiredTenantSessions().catch((err) =>
      logger.warn('Embedded cloud WhatsApp sync error', { err: String(err) })
    );
  }, 4_000);
  syncIntervalTimer.unref?.();

  queueIntervalTimer = setInterval(() => {
    drainOutboundQueues().catch((err) =>
      logger.warn('Embedded cloud WhatsApp queue error', { err: String(err) })
    );
  }, 2_000);
  queueIntervalTimer.unref?.();
}

/**
 * Chamado por `POST /whatsapp/connection/connect`:
 * Garante que a sessão inicie imediatamente na nuvem (via Daemon se ativo, ou via Fluid Compute
 * na própria instância se o Daemon não assumir em 3s) e aguarda o QR Code / Código de 8 dígitos
 * ficar pronto para retornar direto ao navegador de qualquer computador/celular.
 */
export async function connectTenantInCloudAndWait(
  tenantId: string,
  pairingPhone: string | null,
  timeoutMs = 13_500
): Promise<{
  connectionState: string;
  qrCodeDataUrl: string | null;
  pairingCode: string | null;
  displayPhone: string | null;
  lastError: string | null;
}> {
  if (process.env.NODE_ENV !== 'test') {
    ensureEmbeddedWhatsAppRuntime();
  }

  const startedAt = Date.now();
  const daemonOnline = await hasActiveDedicatedDaemon();

  // Se já temos um socket antigo não conectado nesta instância com outro método de pareamento, reiniciar limpo
  const existing = activeSockets.get(tenantId);
  if (existing && !existing.connected) {
    await stopTenantSocket(tenantId, { preserveChannelState: true });
  }

  if (process.env.NODE_ENV !== 'test' && !daemonOnline) {
    void startTenantSocket(tenantId, pairingPhone);
  }

  let fallbackTriggered = !daemonOnline;

  while (Date.now() - startedAt < timeoutMs) {
    const ch = await db.withSystemTx(async (tx) => {
      return (
        await tx.query<{
          connection_state: string;
          qr_code_data_url: string | null;
          pairing_code: string | null;
          display_phone: string | null;
          last_error: string | null;
          lease_owner: string | null;
          lease_expires_at: string | null;
        }>(
          `SELECT connection_state, qr_code_data_url, pairing_code, display_phone, last_error, lease_owner, lease_expires_at
             FROM public.whatsapp_channels
            WHERE tenant_id = $1
            LIMIT 1`,
          [tenantId]
        )
      ).rows[0];
    });

    if (!ch) break;

    if (
      ch.connection_state === 'connected' ||
      (ch.connection_state === 'qr_ready' && (ch.qr_code_data_url || ch.pairing_code)) ||
      (ch.connection_state === 'error' && ch.last_error)
    ) {
      return {
        connectionState: ch.connection_state,
        qrCodeDataUrl: ch.qr_code_data_url,
        pairingCode: ch.pairing_code,
        displayPhone: ch.display_phone,
        lastError: ch.last_error,
      };
    }

    // Se havia daemon registrado mas ele não assumiu o lease em 3.2s, assumimos na hora via Fluid Compute!
    if (
      process.env.NODE_ENV !== 'test' &&
      !fallbackTriggered &&
      Date.now() - startedAt >= 3_200
    ) {
      fallbackTriggered = true;
      const leaseExpired =
        !ch.lease_owner ||
        !ch.lease_expires_at ||
        new Date(ch.lease_expires_at).getTime() < Date.now();
      if (leaseExpired) {
        void startTenantSocket(tenantId, pairingPhone);
      }
    }

    if (process.env.NODE_ENV === 'test') {
      break;
    }

    await sleep(350);
  }

  const finalRow = await db.withSystemTx(async (tx) => {
    return (
      await tx.query<{
        connection_state: string;
        qr_code_data_url: string | null;
        pairing_code: string | null;
        display_phone: string | null;
        last_error: string | null;
      }>(
        `SELECT connection_state, qr_code_data_url, pairing_code, display_phone, last_error
           FROM public.whatsapp_channels
          WHERE tenant_id = $1
          LIMIT 1`,
        [tenantId]
      )
    ).rows[0];
  });

  return {
    connectionState: finalRow?.connection_state ?? 'connecting',
    qrCodeDataUrl: finalRow?.qr_code_data_url ?? null,
    pairingCode: finalRow?.pairing_code ?? null,
    displayPhone: finalRow?.display_phone ?? null,
    lastError: finalRow?.last_error ?? null,
  };
}

export async function disconnectTenantInCloud(
  tenantId: string,
  clearSession: boolean
): Promise<void> {
  await stopTenantSocket(tenantId, { preserveChannelState: false });
  if (clearSession) {
    await clearTenantAuthState(db, tenantId);
  }
}

/**
 * Mantém a instância Fluid Compute aquecida e com WebSocket ativo enquanto não houver
 * um container Daemon dedicado segurando o lease (retorna imediatamente se o Daemon estiver ativo).
 */
export async function holdCloudPulseCycle(
  tenantId: string,
  maxHoldMs = 25_000
): Promise<{ runtimeMode: 'daemon' | 'cloud_fluid'; heldMs: number; connectionState: string }> {
  if (process.env.NODE_ENV === 'test') {
    return { runtimeMode: 'cloud_fluid', heldMs: 0, connectionState: 'disconnected' };
  }

  ensureEmbeddedWhatsAppRuntime();
  const started = Date.now();

  if (await hasActiveDedicatedDaemon()) {
    const row = await db.withSystemTx(async (tx) => {
      return (
        await tx.query<{ connection_state: string }>(
          `SELECT connection_state FROM public.whatsapp_channels WHERE tenant_id = $1 LIMIT 1`,
          [tenantId]
        )
      ).rows[0];
    });
    return {
      runtimeMode: 'daemon',
      heldMs: Date.now() - started,
      connectionState: row?.connection_state ?? 'disconnected',
    };
  }

  await syncDesiredTenantSessions();
  await drainOutboundQueues();

  while (Date.now() - started < maxHoldMs) {
    const row = await db.withSystemTx(async (tx) => {
      return (
        await tx.query<{ desired_state: string; connection_state: string }>(
          `SELECT desired_state, connection_state FROM public.whatsapp_channels WHERE tenant_id = $1 LIMIT 1`,
          [tenantId]
        )
      ).rows[0];
    });

    if (!row || row.desired_state !== 'connected') {
      return {
        runtimeMode: 'cloud_fluid',
        heldMs: Date.now() - started,
        connectionState: row?.connection_state ?? 'disconnected',
      };
    }

    if (activeSockets.has(tenantId)) {
      await tryClaimOrRenewLease(tenantId);
      await drainOutboundQueues();
    } else {
      await syncDesiredTenantSessions();
    }

    await sleep(2_500);
  }

  const endRow = await db.withSystemTx(async (tx) => {
    return (
      await tx.query<{ connection_state: string }>(
        `SELECT connection_state FROM public.whatsapp_channels WHERE tenant_id = $1 LIMIT 1`,
        [tenantId]
      )
    ).rows[0];
  });

  return {
    runtimeMode: 'cloud_fluid',
    heldMs: Date.now() - started,
    connectionState: endRow?.connection_state ?? 'connecting',
  };
}

export async function getCloudRuntimeInfo(): Promise<{
  workerOnline: boolean;
  runtimeMode: 'daemon' | 'cloud_fluid';
}> {
  const daemonActive = await hasActiveDedicatedDaemon();
  return {
    workerOnline: true,
    runtimeMode: daemonActive ? 'daemon' : 'cloud_fluid',
  };
}

function startDaemonHealthServer(): void {
  const port = Number(process.env.PORT || 8080);
  healthServer = http.createServer((req, res) => {
    if (req.url === '/healthz' || req.url === '/') {
      res.writeHead(shuttingDown ? 503 : 200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: shuttingDown ? 'shutting_down' : 'ok',
          nodeId: NODE_ID,
          mode: RUNTIME_MODE,
          activeSessions: activeSockets.size,
          uptimeSec: Math.round(process.uptime()),
        })
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });
  healthServer.listen(port, '0.0.0.0', () => {
    logger.info('WhatsApp Cloud Daemon liveness server listening', { port, nodeId: NODE_ID });
  });
}

async function gracefulShutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('Graceful shutdown initiated for WhatsApp Cloud Worker', {
    signal,
    nodeId: NODE_ID,
    activeSessions: activeSockets.size,
  });

  if (syncIntervalTimer) clearInterval(syncIntervalTimer);
  if (queueIntervalTimer) clearInterval(queueIntervalTimer);

  const tenantIds = Array.from(activeSockets.keys());
  await Promise.allSettled(
    tenantIds.map((tid) => stopTenantSocket(tid, { preserveChannelState: true }))
  );

  try {
    await db.withSystemTx(async (tx) => {
      await tx.query(`DELETE FROM public.whatsapp_worker_nodes WHERE node_id = $1`, [NODE_ID]);
    });
  } catch {
    // ignore
  }

  if (healthServer) {
    await new Promise<void>((resolve) => healthServer!.close(() => resolve()));
  }

  await db.close().catch(() => undefined);
  process.exit(0);
}

export async function startWhatsAppWorker(): Promise<void> {
  await db.init();
  logger.info('PedeAí Cloud WhatsApp Worker started', {
    engine: db.getEngineName(),
    mode: RUNTIME_MODE,
    nodeId: NODE_ID,
  });

  if (RUNTIME_MODE === 'daemon') {
    startDaemonHealthServer();
  }

  await pulseWorkerNodeHeartbeat();
  await syncDesiredTenantSessions();

  syncIntervalTimer = setInterval(() => {
    syncDesiredTenantSessions().catch((err) =>
      logger.error('Worker session sync error', { err: String(err) })
    );
  }, 2_500);

  queueIntervalTimer = setInterval(() => {
    drainOutboundQueues().catch((err) =>
      logger.error('Worker outbound queue error', { err: String(err) })
    );
  }, 1_500);
}

const isDirectEntry =
  (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('whatsapp/worker.ts')) ||
  process.argv[1]?.replace(/\\/g, '/').endsWith('whatsapp/worker.js');

if (isDirectEntry) {
  process.on('SIGTERM', () => {
    void gracefulShutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    void gracefulShutdown('SIGINT');
  });
  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled rejection in WhatsApp worker', { err: String(reason) });
  });
  process.on('uncaughtException', (err) => {
    logger.error('Uncaught exception in WhatsApp worker', { err: err.message });
  });

  startWhatsAppWorker().catch((err) => {
    logger.error('Fatal error in WhatsApp worker', { err: String(err) });
    process.exit(1);
  });
}
