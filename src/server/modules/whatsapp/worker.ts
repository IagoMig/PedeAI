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
 * WORKER PERSISTENTE DO WHATSAPP (BAILEYS) — PEDEAÍ
 *
 * IMPORTANTE (Arquitetura):
 * - Este worker DEVE ser executado em um ambiente de processo persistente (Railway, Render,
 *   Fly.io, VPS Linux/Windows ou Docker), NÃO em funções serverless da Vercel.
 * - Cada restaurante possui sua própria sessão isolada (`whatsapp_auth_state` filtrado por `tenant_id`).
 * - Aviso legal/técnico: Baileys utiliza o protocolo não oficial do WhatsApp Web e pode sofrer
 *   desconexões ou bloqueios conforme os termos do WhatsApp. A arquitetura separa o transporte
 *   do motor conversacional para permitir migração futura para a API Oficial da Meta.
 */

interface TenantSocketEntry {
  tenantId: string;
  socket: WASocket | null;
  reconnectAttempts: number;
  reconnectTimer: NodeJS.Timeout | null;
  connected: boolean;
  pairingPhone: string | null;
  pairingCodeRequested: boolean;
}

const activeSockets = new Map<string, TenantSocketEntry>();
const debouncer = new MessageDebouncer();
const baileysLogger = pino({ level: process.env.BAILEYS_LOG_LEVEL || 'silent' });
const debounceCache = new Map<string, { value: number; expiresAt: number }>();
let isSyncingSessions = false;
let isDrainingQueues = false;
let lastHeartbeatAt = 0;

function phoneToJid(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return `${digits}@s.whatsapp.net`;
}

function jidToPhone(jid: string): string {
  return jid.split('@')[0].split(':')[0].replace(/\D/g, '');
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
      ]
    );
  });
}

async function startTenantSocket(tenantId: string, pairingPhone: string | null = null): Promise<void> {
  const existing = activeSockets.get(tenantId);
  if (existing?.socket) return;

  const entry: TenantSocketEntry = existing ?? {
    tenantId,
    socket: null,
    reconnectAttempts: 0,
    reconnectTimer: null,
    connected: false,
    pairingPhone,
    pairingCodeRequested: false,
  };
  entry.pairingPhone = pairingPhone;
  entry.pairingCodeRequested = false;
  activeSockets.set(tenantId, entry);

  try {
    await updateChannelState(tenantId, {
      connection_state: 'connecting',
      last_error: null,
    });

    const { state, saveCreds } = await usePostgresAuthState(db, tenantId);
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
      version,
      auth: state,
      logger: baileysLogger,
      printQRInTerminal: false,
      markOnlineOnConnect: false,
      syncFullHistory: false,
      browser: ['Ubuntu', 'Chrome', '20.0.04'],
    });

    entry.socket = sock;

    sock.ev.on('creds.update', () => {
      saveCreds().catch((err) => logger.error('Failed saving Baileys creds', { tenantId, err: String(err) }));
    });

    sock.ev.on('connection.update', async (update) => {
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
              logger.info('WhatsApp Pairing Code ready for tenant', {
                tenantId,
                pairingPhone: entry.pairingPhone,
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
                  'Não foi possível gerar o código de 8 dígitos para este número. Confira o DDI+DDD ou conecte via QR Code.',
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
          logger.info('WhatsApp QR Code ready for tenant', { tenantId });
        }
      }

      if (connection === 'open') {
        entry.connected = true;
        entry.reconnectAttempts = 0;
        entry.pairingPhone = null;
        entry.pairingCodeRequested = false;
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
        logger.info('WhatsApp connected for tenant', { tenantId, phone });
      }

      if (connection === 'close') {
        entry.connected = false;
        entry.socket = null;
        const statusCode = (lastDisconnect?.error as Boom | undefined)?.output?.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;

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
                      last_error = 'Sessão desconectada no aparelho. Gere um novo QR Code para reconectar.'
                WHERE tenant_id = $1`,
              [tenantId]
            );
          });
          activeSockets.delete(tenantId);
          return;
        }

        // Reconexão automática com backoff exponencial
        entry.reconnectAttempts += 1;
        const delayMs = Math.min(60_000, Math.pow(2, entry.reconnectAttempts) * 1500);
        await updateChannelState(tenantId, {
          connection_state: 'reconnecting',
          last_error: `Conexão interrompida (código ${statusCode ?? 'desconhecido'}). Reconectando em ${Math.round(delayMs / 1000)}s.`,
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

        // Responder claramente quando o cliente enviar áudio (não ouvimos áudios) + enviar link do app
        if (msg.message.audioMessage) {
          const restRow = await db.withSystemTx(async (tx) => {
            return (
              await tx.query<{ name: string; slug: string }>(
                `SELECT name, slug FROM public.restaurants WHERE id = $1 LIMIT 1`,
                [tenantId]
              )
            ).rows[0];
          });
          const appBase = (process.env.PUBLIC_APP_URL || 'https://pede-ai-phi.vercel.app').replace(/\/$/, '');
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

        // Usar janela de debounce em cache (30s) para resposta imediata sem round-trip extra ao banco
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
  } catch (err) {
    logger.error('Error starting Baileys socket', { tenantId, err: String(err) });
    await updateChannelState(tenantId, {
      connection_state: 'error',
      status: 'error',
      last_error: err instanceof Error ? err.message : String(err),
    });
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
        `UPDATE public.whatsapp_channels SET last_event_at = now() WHERE tenant_id = $1`,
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

async function stopTenantSocket(tenantId: string): Promise<void> {
  const entry = activeSockets.get(tenantId);
  if (!entry) return;
  if (entry.reconnectTimer) {
    clearTimeout(entry.reconnectTimer);
    entry.reconnectTimer = null;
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
  await updateChannelState(tenantId, {
    connection_state: 'disconnected',
    status: 'awaiting_credentials',
    qr_code_raw: null,
    qr_code_data_url: null,
  });
}

async function syncDesiredTenantSessions(): Promise<void> {
  if (isSyncingSessions) return;
  isSyncingSessions = true;
  try {
    const rows = await db.withSystemTx(async (tx) => {
      return (
        await tx.query<{
          tenant_id: string;
          desired_state: string;
          provider: string;
          pairing_phone: string | null;
        }>(
          `SELECT tenant_id, desired_state, provider, pairing_phone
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
        if (!cur) {
          void startTenantSocket(r.tenant_id, r.pairing_phone ?? null);
        } else if (!cur.connected && (cur.pairingPhone ?? null) !== (r.pairing_phone ?? null)) {
          // Usuário trocou o método de pareamento (QR <-> Código 8 dígitos) antes de conectar
          await stopTenantSocket(r.tenant_id);
          void startTenantSocket(r.tenant_id, r.pairing_phone ?? null);
        }
      } else if (activeSockets.has(r.tenant_id)) {
        await stopTenantSocket(r.tenant_id);
      }
    }

    for (const tenantId of activeSockets.keys()) {
      if (!desiredConnected.has(tenantId)) {
        await stopTenantSocket(tenantId);
      }
    }
  } finally {
    isSyncingSessions = false;
  }
}

async function drainOutboundQueues(): Promise<void> {
  if (isDrainingQueues) return;
  isDrainingQueues = true;
  try {
    const shouldHeartbeat = Date.now() - lastHeartbeatAt >= 20_000;
    if (shouldHeartbeat) lastHeartbeatAt = Date.now();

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

      if (shouldHeartbeat) {
        await db.withSystemTx(async (tx) => {
          await tx.query(
            `UPDATE public.whatsapp_channels SET worker_heartbeat_at = now() WHERE tenant_id = $1`,
            [tenantId]
          );
        });
      }
    }
  } finally {
    isDrainingQueues = false;
  }
}

export async function startWhatsAppWorker(): Promise<void> {
  await db.init();
  logger.info('PedeAí Persistent WhatsApp Worker started', {
    engine: db.getEngineName(),
  });

  await syncDesiredTenantSessions();

  setInterval(() => {
    syncDesiredTenantSessions().catch((err) =>
      logger.error('Worker session sync error', { err: String(err) })
    );
  }, 5_000);

  setInterval(() => {
    drainOutboundQueues().catch((err) =>
      logger.error('Worker outbound queue error', { err: String(err) })
    );
  }, 2_000);
}

// Executar diretamente quando chamado via CLI (`npm run whatsapp:worker`)
const isDirectEntry =
  process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('whatsapp/worker.ts') ||
  process.argv[1]?.replace(/\\/g, '/').endsWith('whatsapp/worker.js');

if (isDirectEntry) {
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
