import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { requirePermission, requireTenant } from '../auth/middleware.js';
import { verifyHmacSha256 } from '../../lib/security.js';
import { processWhatsAppIncomingMessage } from './ai-agent.js';
import { clearTenantAuthState } from './baileys-auth-store.js';
import { closeConversation, setConversationMode } from './engine/human-handoff.js';
import { loadRestaurantKnowledge } from './engine/restaurant-knowledge.js';
import { normalizeText } from './engine/text-utils.js';
import { enqueueOutboundMessage } from './message-queue.js';
import { getOrGenerateMenuPdf } from './pdf-menu-generator.js';
import {
  connectTenantInCloudAndWait,
  disconnectTenantInCloud,
  drainOutboundQueues,
  ensureEmbeddedWhatsAppRuntime,
  getCloudRuntimeInfo,
  holdCloudPulseCycle,
  syncDesiredTenantSessions,
} from './worker.js';

export const whatsappTenantRouter = Router();
export const whatsappWebhookRouter = Router();

// Webhook público da Meta WhatsApp Cloud API (arquitetura preparada para migração futura oficial)
whatsappWebhookRouter.get('/meta', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const expected = process.env.META_WHATSAPP_VERIFY_TOKEN;
  if (!expected) {
    res.status(503).send('Webhook verify token not configured');
    return;
  }
  if (mode === 'subscribe' && token === expected) {
    res.status(200).send(String(challenge ?? ''));
    return;
  }
  res.status(403).send('Forbidden');
});

whatsappWebhookRouter.post('/meta', async (req, res, next) => {
  try {
    const appSecret = process.env.META_APP_SECRET;
    if (!appSecret) {
      res.status(503).json({ error: 'Webhook Meta não configurado (META_APP_SECRET ausente).' });
      return;
    }
    const sigHeader = String(req.headers['x-hub-signature-256'] ?? '');
    const rawBody = (req as typeof req & { rawBody?: Buffer }).rawBody ?? Buffer.from('');

    if (!verifyHmacSha256(rawBody, appSecret, sigHeader)) {
      res.status(401).json({ error: 'Assinatura HMAC inválida.' });
      return;
    }

    const entry = req.body?.entry?.[0];
    const change = entry?.changes?.[0]?.value;
    const phoneNumberId = change?.metadata?.phone_number_id;
    const msg = change?.messages?.[0];
    if (!phoneNumberId || !msg) {
      res.status(200).json({ ok: true, ignored: true });
      return;
    }

    const from = String(msg.from ?? '');
    const text = String(msg.text?.body ?? '');
    const externalId = String(msg.id ?? `${from}:${Date.now()}`);

    await db.withSystemTx(async (tx) => {
      const chRes = await tx.query<{ tenant_id: string }>(
        'SELECT tenant_id FROM public.whatsapp_channels WHERE phone_number_id = $1 LIMIT 1',
        [phoneNumberId]
      );
      const tenantId = chRes.rows[0]?.tenant_id;
      if (!tenantId) return;

      const dup = await tx.query(
        `INSERT INTO public.webhook_events (tenant_id, direction, provider, event_type, idempotency_key, signature_valid, payload, status)
         VALUES ($1,'inbound','meta_whatsapp','message.received',$2,$3,$4,'processed')
         ON CONFLICT (idempotency_key) DO NOTHING
         RETURNING id`,
        [tenantId, `meta:${externalId}`, Boolean(appSecret), JSON.stringify(req.body)]
      );
      if (!dup.rows[0]) return;

      const convRes = await tx.query<{ id: string }>(
        `INSERT INTO public.conversations (tenant_id, customer_phone, customer_name, channel, mode, status)
         VALUES ($1,$2,$3,'whatsapp','bot','open')
         ON CONFLICT (tenant_id, customer_phone, channel) DO UPDATE SET last_message_at = now()
         RETURNING id`,
        [tenantId, from, change?.contacts?.[0]?.profile?.name || from]
      );
      await processWhatsAppIncomingMessage(tx, {
        tenantId,
        conversationId: convRes.rows[0].id,
        customerPhone: from,
        customerName: change?.contacts?.[0]?.profile?.name || from,
        messageText: text,
        channel: 'whatsapp',
        externalMessageId: externalId,
      });
      await tx.query('UPDATE public.whatsapp_channels SET last_event_at = now() WHERE tenant_id = $1', [tenantId]);
    });

    res.status(200).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Rotas autenticadas do painel do restaurante
whatsappTenantRouter.use(requireTenant);

whatsappTenantRouter.get('/whatsapp/status', requirePermission('orders.view'), async (req, res, next) => {
  try {
    ensureEmbeddedWhatsAppRuntime();
    if (process.env.NODE_ENV !== 'test') {
      void syncDesiredTenantSessions();
    }
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const runtimeInfo = await getCloudRuntimeInfo();
    const planMeta = await db.withSystemTx(async (tx) => {
      return (
        await tx.query<{ plan_name: string; plan_slug: string; includes_ai: boolean }>(
          `SELECT p.name AS plan_name, p.slug AS plan_slug, p.includes_ai
             FROM public.subscriptions s
             JOIN public.plans p ON p.id = s.plan_id
            WHERE s.tenant_id = $1 LIMIT 1`,
          [tenantId]
        )
      ).rows[0] ?? { plan_name: 'Plano Free', plan_slug: 'free', includes_ai: false };
    });

    const data = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const channel = (
        await tx.query<Record<string, unknown>>(
          'SELECT * FROM public.whatsapp_channels WHERE tenant_id = $1 LIMIT 1',
          [tenantId]
        )
      ).rows[0] ?? null;

      const knowledge = await loadRestaurantKnowledge(tx, tenantId);

      const conversations = (
        await tx.query(
          `SELECT c.*,
                  bs.state AS bot_state,
                  bs.draft_cart,
                  (SELECT body FROM public.messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_message
             FROM public.conversations c
             LEFT JOIN public.bot_sessions bs ON bs.conversation_id = c.id
            WHERE c.tenant_id = $1
            ORDER BY c.last_message_at DESC
            LIMIT 60`,
          [tenantId]
        )
      ).rows;

      const statsRow = (
        await tx.query<{
          open_conversations: string;
          human_handoffs: string;
          whatsapp_orders_today: string;
          dlq_count: string;
        }>(
          `SELECT
             (SELECT count(*)::text FROM public.conversations WHERE tenant_id = $1 AND status <> 'closed' AND is_simulation = false) AS open_conversations,
             (SELECT count(*)::text FROM public.conversations WHERE tenant_id = $1 AND mode = 'human' AND status <> 'closed') AS human_handoffs,
             (SELECT count(*)::text FROM public.orders WHERE tenant_id = $1 AND channel IN ('whatsapp_ai', 'whatsapp_human') AND created_at >= CURRENT_DATE) AS whatsapp_orders_today,
             (SELECT count(*)::text FROM public.chatbot_message_queue WHERE tenant_id = $1 AND status = 'dlq') AS dlq_count`,
          [tenantId]
        )
      ).rows[0];

      return {
        channel,
        workerOnline: runtimeInfo.workerOnline,
        runtimeMode: runtimeInfo.runtimeMode,
        settings: knowledge?.settings ?? null,
        restaurantSummary: knowledge
          ? {
              name: knowledge.name,
              deliveryZonesCount: knowledge.deliveryZones.length,
              activeProductsCount: knowledge.activeProducts.length,
              acceptedPayments: knowledge.acceptedPayments,
              fulfillmentModes: knowledge.fulfillmentModes,
            }
          : null,
        conversations,
        stats: {
          openConversations: Number(statsRow?.open_conversations ?? 0),
          humanHandoffs: Number(statsRow?.human_handoffs ?? 0),
          whatsappOrdersToday: Number(statsRow?.whatsapp_orders_today ?? 0),
          dlqCount: Number(statsRow?.dlq_count ?? 0),
        },
        planName: planMeta.plan_name,
        planSlug: planMeta.plan_slug,
        planAllowsWhatsApp: Boolean(planMeta.includes_ai),
      };
    });

    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Solicitar conexão do WhatsApp 100% em Nuvem (QR Code ou Código de 8 dígitos por telefone, sem máquina local)
whatsappTenantRouter.post('/whatsapp/connection/connect', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const parsed = z
      .object({
        pairingPhone: z.string().max(30).optional().nullable(),
        resetSession: z.boolean().optional(),
      })
      .parse(req.body ?? {});
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    let normalizedPairingPhone: string | null = null;
    if (parsed.pairingPhone && parsed.pairingPhone.trim()) {
      const digits = parsed.pairingPhone.replace(/\D/g, '');
      if (digits.length < 10 || digits.length > 15) {
        res.status(400).json({
          error: 'Informe um número de WhatsApp válido com DDD (ex: 12999998888 ou 5512999998888).',
        });
        return;
      }
      normalizedPairingPhone =
        digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
    }

    if (parsed.resetSession) {
      await disconnectTenantInCloud(tenantId, true);
    }

    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query(
        `INSERT INTO public.whatsapp_channels (tenant_id, provider, status, connection_state, desired_state, pairing_phone, pairing_code, qr_code_raw, qr_code_data_url, last_error)
         VALUES ($1, 'baileys', 'awaiting_credentials', 'connecting', 'connected', $2, NULL, NULL, NULL, NULL)
         ON CONFLICT (tenant_id) DO UPDATE
           SET provider = 'baileys',
               desired_state = 'connected',
               connection_state = CASE
                 WHEN public.whatsapp_channels.connection_state = 'connected' AND NOT $3::boolean THEN 'connected'
                 ELSE 'connecting'
               END,
               pairing_phone = $2,
               pairing_code = NULL,
               qr_code_raw = NULL,
               qr_code_data_url = NULL,
               last_error = NULL,
               updated_at = now()`,
        [tenantId, normalizedPairingPhone, Boolean(parsed.resetSession)]
      );
    });

    const cloudResult = await connectTenantInCloudAndWait(
      tenantId,
      normalizedPairingPhone,
      13_500
    );

    res.json({
      ok: true,
      mode: normalizedPairingPhone ? 'pairing_code' : 'qr_code',
      ...cloudResult,
      message:
        cloudResult.connectionState === 'connected'
          ? 'WhatsApp conectado na nuvem com sucesso!'
          : normalizedPairingPhone
            ? cloudResult.pairingCode
              ? 'Código de 8 dígitos gerado na nuvem. Digite-o no seu WhatsApp.'
              : 'Gerando código de 8 dígitos na nuvem...'
            : cloudResult.qrCodeDataUrl
              ? 'QR Code gerado na nuvem. Escaneie no WhatsApp do restaurante.'
              : 'Iniciando conexão na nuvem...',
    });
  } catch (err) {
    next(err);
  }
});

whatsappTenantRouter.get('/whatsapp/cloud-pulse', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const pulse = await holdCloudPulseCycle(tenantId, 24_000);
    res.json({ ok: true, ...pulse });
  } catch (err) {
    next(err);
  }
});

whatsappTenantRouter.post('/whatsapp/connection/disconnect', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const { clearSession } = z.object({ clearSession: z.boolean().optional() }).parse(req.body ?? {});
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query(
        `UPDATE public.whatsapp_channels
            SET desired_state = 'disconnected',
                connection_state = 'disconnected',
                status = 'awaiting_credentials',
                qr_code_raw = NULL,
                qr_code_data_url = NULL,
                pairing_phone = NULL,
                pairing_code = NULL,
                lease_owner = NULL,
                lease_mode = NULL,
                lease_expires_at = NULL,
                updated_at = now()
          WHERE tenant_id = $1`,
        [tenantId]
      );
    });
    await disconnectTenantInCloud(tenantId, Boolean(clearSession));
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Configurações do Chatbot
const settingsSchema = z.object({
  enabled: z.boolean().optional(),
  botName: z.string().min(1).max(60).optional(),
  personality: z.enum(['friendly', 'objective', 'casual', 'formal', 'family']).optional(),
  useEmojis: z.boolean().optional(),
  greetingMessage: z.string().max(600).nullable().optional(),
  closingMessage: z.string().max(600).nullable().optional(),
  fallbackMessage: z.string().max(600).nullable().optional(),
  outOfHoursMessage: z.string().max(600).nullable().optional(),
  pickupInstructions: z.string().max(600).nullable().optional(),
  pixInstructions: z.string().max(600).nullable().optional(),
  customRules: z.string().max(1500).nullable().optional(),
  faqs: z
    .array(
      z.object({
        question: z.string().min(2).max(200),
        keywords: z.array(z.string().min(1).max(50)).default([]),
        answer: z.string().min(2).max(800),
      })
    )
    .optional(),
  maxFallbackAttempts: z.number().int().min(1).max(10).optional(),
  autoSendMenuPdf: z.boolean().optional(),
  notifyOrderStatus: z.boolean().optional(),
  notifyStatuses: z.array(z.string()).optional(),
  debounceWindowMs: z.number().int().min(0).max(15000).optional(),
  allowFreeNotes: z.boolean().optional(),
  suggestUpsell: z.boolean().optional(),
  serviceHours: z
    .record(
      z.string(),
      z.object({
        open: z.string().regex(/^\d{2}:\d{2}$/),
        close: z.string().regex(/^\d{2}:\d{2}$/),
        enabled: z.boolean(),
      })
    )
    .nullable()
    .optional(),
});

whatsappTenantRouter.get('/whatsapp/settings', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const knowledge = await db.withTenantTx({ userId, tenantId }, (tx) =>
      loadRestaurantKnowledge(tx, tenantId)
    );
    res.json({ settings: knowledge?.settings ?? null });
  } catch (err) {
    next(err);
  }
});

whatsappTenantRouter.put('/whatsapp/settings', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const body = settingsSchema.parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const updated = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query(
        `INSERT INTO public.chatbot_settings (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING`,
        [tenantId]
      );
      await tx.query(
        `UPDATE public.chatbot_settings
            SET enabled = COALESCE($2, enabled),
                bot_name = COALESCE($3, bot_name),
                personality = COALESCE($4, personality),
                use_emojis = COALESCE($5, use_emojis),
                greeting_message = CASE WHEN $6::boolean THEN $7 ELSE greeting_message END,
                closing_message = CASE WHEN $8::boolean THEN $9 ELSE closing_message END,
                fallback_message = CASE WHEN $10::boolean THEN $11 ELSE fallback_message END,
                out_of_hours_message = CASE WHEN $12::boolean THEN $13 ELSE out_of_hours_message END,
                pickup_instructions = CASE WHEN $14::boolean THEN $15 ELSE pickup_instructions END,
                pix_instructions = CASE WHEN $16::boolean THEN $17 ELSE pix_instructions END,
                custom_rules = CASE WHEN $18::boolean THEN $19 ELSE custom_rules END,
                faqs = COALESCE($20::jsonb, faqs),
                max_fallback_attempts = COALESCE($21, max_fallback_attempts),
                auto_send_menu_pdf = COALESCE($22, auto_send_menu_pdf),
                notify_order_status = COALESCE($23, notify_order_status),
                notify_statuses = COALESCE($24::text[], notify_statuses),
                debounce_window_ms = COALESCE($25, debounce_window_ms),
                allow_free_notes = COALESCE($26, allow_free_notes),
                suggest_upsell = COALESCE($27, suggest_upsell),
                service_hours = CASE WHEN $28::boolean THEN $29::jsonb ELSE service_hours END,
                updated_at = now()
          WHERE tenant_id = $1`,
        [
          tenantId,
          body.enabled ?? null,
          body.botName ?? null,
          body.personality ?? null,
          body.useEmojis ?? null,
          body.greetingMessage !== undefined,
          body.greetingMessage ?? null,
          body.closingMessage !== undefined,
          body.closingMessage ?? null,
          body.fallbackMessage !== undefined,
          body.fallbackMessage ?? null,
          body.outOfHoursMessage !== undefined,
          body.outOfHoursMessage ?? null,
          body.pickupInstructions !== undefined,
          body.pickupInstructions ?? null,
          body.pixInstructions !== undefined,
          body.pixInstructions ?? null,
          body.customRules !== undefined,
          body.customRules ?? null,
          body.faqs !== undefined ? JSON.stringify(body.faqs) : null,
          body.maxFallbackAttempts ?? null,
          body.autoSendMenuPdf ?? null,
          body.notifyOrderStatus ?? null,
          body.notifyStatuses ?? null,
          body.debounceWindowMs ?? null,
          body.allowFreeNotes ?? null,
          body.suggestUpsell ?? null,
          body.serviceHours !== undefined,
          body.serviceHours !== undefined && body.serviceHours !== null
            ? JSON.stringify(body.serviceHours)
            : null,
        ]
      );
      const k = await loadRestaurantKnowledge(tx, tenantId);
      return k?.settings ?? null;
    });

    res.json({ ok: true, settings: updated });
  } catch (err) {
    next(err);
  }
});

// Sinônimos dinâmicos de produtos
whatsappTenantRouter.get('/whatsapp/synonyms', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const rows = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return (
        await tx.query(
          `SELECT cs.*, p.name AS product_name
             FROM public.chatbot_synonyms cs
             JOIN public.products p ON p.id = cs.product_id
            WHERE cs.tenant_id = $1
            ORDER BY cs.status ASC, p.name ASC, cs.synonym ASC`,
          [tenantId]
        )
      ).rows;
    });
    res.json({ synonyms: rows });
  } catch (err) {
    next(err);
  }
});

whatsappTenantRouter.post('/whatsapp/synonyms', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const body = z
      .object({
        productId: z.string().uuid(),
        synonym: z.string().min(2).max(80),
        source: z.enum(['merchant', 'agent_learned', 'auto_suggested']).default('merchant'),
      })
      .parse(req.body);

    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const normSyn = normalizeText(body.synonym);
    const status = body.source === 'merchant' ? 'approved' : 'pending_review';

    const row = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      return (
        await tx.query(
          `INSERT INTO public.chatbot_synonyms (tenant_id, product_id, synonym, normalized_synonym, source, status, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (tenant_id, product_id, normalized_synonym) DO UPDATE
             SET synonym = EXCLUDED.synonym,
                 status = EXCLUDED.status,
                 updated_at = now()
           RETURNING *`,
          [tenantId, body.productId, body.synonym.trim(), normSyn, body.source, status, userId]
        )
      ).rows[0];
    });
    res.status(201).json({ synonym: row });
  } catch (err) {
    next(err);
  }
});

whatsappTenantRouter.patch('/whatsapp/synonyms/:id', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const { status } = z.object({ status: z.enum(['approved', 'pending_review', 'rejected']) }).parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query(
        `UPDATE public.chatbot_synonyms SET status = $1, updated_at = now() WHERE id = $2 AND tenant_id = $3`,
        [status, req.params.id, tenantId]
      );
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

whatsappTenantRouter.delete('/whatsapp/synonyms/:id', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      await tx.query(`DELETE FROM public.chatbot_synonyms WHERE id = $1 AND tenant_id = $2`, [
        req.params.id,
        tenantId,
      ]);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Download / Preview do Cardápio Oficial em PDF gerado automaticamente
whatsappTenantRouter.get('/whatsapp/menu-pdf', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const force = req.query.refresh === '1';
    const pdf = await db.withTenantTx({ userId, tenantId }, (tx) =>
      getOrGenerateMenuPdf(tx, tenantId, force)
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${pdf.filename}"`);
    res.send(pdf.buffer);
  } catch (err) {
    next(err);
  }
});

// Conversas, mensagens, estado, carrinho e atendimento humano
whatsappTenantRouter.get('/whatsapp/conversations/:id/messages', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    const data = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const conv = (
        await tx.query(
          `SELECT c.*, bs.state AS bot_state, bs.draft_cart, bs.memory
             FROM public.conversations c
             LEFT JOIN public.bot_sessions bs ON bs.conversation_id = c.id
            WHERE c.id = $1 AND c.tenant_id = $2
            LIMIT 1`,
          [req.params.id, tenantId]
        )
      ).rows[0] ?? null;

      const messages = (
        await tx.query(
          `SELECT * FROM public.messages
            WHERE tenant_id = $1 AND conversation_id = $2
            ORDER BY created_at ASC`,
          [tenantId, req.params.id]
        )
      ).rows;
      return { conversation: conv, messages };
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

whatsappTenantRouter.post('/whatsapp/conversations/:id/mode', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const { mode } = z.object({ mode: z.enum(['bot', 'human']) }).parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, (tx) =>
      setConversationMode(tx, { tenantId, conversationId: req.params.id, mode, userId })
    );
    res.json({ ok: true, mode });
  } catch (err) {
    next(err);
  }
});

whatsappTenantRouter.post('/whatsapp/conversations/:id/close', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, (tx) =>
      closeConversation(tx, { tenantId, conversationId: req.params.id, userId })
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

whatsappTenantRouter.post('/whatsapp/conversations/:id/reply', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const { body } = z.object({ body: z.string().min(1).max(1200) }).parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const conv = (
        await tx.query<{ customer_phone: string; channel: string; remote_jid: string | null }>(
          `SELECT customer_phone, channel, remote_jid FROM public.conversations WHERE id = $1 AND tenant_id = $2 LIMIT 1`,
          [req.params.id, tenantId]
        )
      ).rows[0];
      if (!conv) return;

      await tx.query(
        `INSERT INTO public.messages (tenant_id, conversation_id, sender_type, body)
         VALUES ($1,$2,'human',$3)`,
        [tenantId, req.params.id, body.trim()]
      );
      await tx.query(
        `UPDATE public.conversations SET last_message_at = now(), mode = 'human', assigned_user_id = $3
          WHERE id = $1 AND tenant_id = $2`,
        [req.params.id, tenantId, userId]
      );

      // Enfileira envio real para o WhatsApp na nuvem quando a conversa é do WhatsApp real
      if (conv.channel === 'whatsapp') {
        await enqueueOutboundMessage(tx, {
          tenantId,
          conversationId: req.params.id,
          recipientPhone: conv.customer_phone,
          messageType: 'text',
          payload: { text: body.trim(), remoteJid: conv.remote_jid ?? undefined },
          idempotencyKey: `human-reply:${req.params.id}:${Date.now()}`,
        });
      }
    });
    if (process.env.NODE_ENV !== 'test') {
      void drainOutboundQueues();
    }
    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Simulador seguro dentro do painel (usa cardápio, preços e regras reais; não envia à cozinha nem gera cobrança)
whatsappTenantRouter.post('/whatsapp/simulator/message', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const body = z
      .object({
        customerPhone: z.string().min(8).default('11999990001'),
        customerName: z.string().min(2).default('Cliente Simulador'),
        messageText: z.string().min(1).max(1200),
        dryRunSimulation: z.boolean().default(true),
      })
      .parse(req.body);
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;

    const result = await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const convRes = await tx.query<{ id: string }>(
        `INSERT INTO public.conversations (tenant_id, customer_phone, customer_name, channel, mode, status, is_simulation)
         VALUES ($1,$2,$3,'whatsapp_sandbox','bot','open',true)
         ON CONFLICT (tenant_id, customer_phone, channel) DO UPDATE
           SET last_message_at = now(), is_simulation = true
         RETURNING id`,
        [tenantId, body.customerPhone.replace(/\D/g, ''), body.customerName.trim()]
      );
      const conversationId = convRes.rows[0].id;
      const agentOut = await processWhatsAppIncomingMessage(tx, {
        tenantId,
        conversationId,
        customerPhone: body.customerPhone,
        customerName: body.customerName,
        messageText: body.messageText,
        channel: 'whatsapp_sandbox',
        dryRunSimulation: body.dryRunSimulation,
      });

      const sess = (
        await tx.query<{ state: string; draft_cart: unknown }>(
          'SELECT state, draft_cart FROM public.bot_sessions WHERE conversation_id = $1 AND tenant_id = $2 LIMIT 1',
          [conversationId, tenantId]
        )
      ).rows[0];

      const messages = (
        await tx.query(
          'SELECT * FROM public.messages WHERE tenant_id = $1 AND conversation_id = $2 ORDER BY created_at ASC',
          [tenantId, conversationId]
        )
      ).rows;

      return {
        conversationId,
        messages,
        botState: sess?.state ?? agentOut.stateAfter,
        draftCart: sess?.draft_cart ?? null,
        ...agentOut,
      };
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

whatsappTenantRouter.post('/whatsapp/simulator/reset', requirePermission('orders.view'), async (req, res, next) => {
  try {
    const { customerPhone } = z
      .object({ customerPhone: z.string().min(8).default('11999990001') })
      .parse(req.body ?? {});
    const tenantId = req.auth!.activeTenantId!;
    const userId = req.auth!.userId;
    await db.withTenantTx({ userId, tenantId }, async (tx) => {
      const conv = (
        await tx.query<{ id: string }>(
          `SELECT id FROM public.conversations
            WHERE tenant_id = $1 AND customer_phone = $2 AND channel = 'whatsapp_sandbox'
            LIMIT 1`,
          [tenantId, customerPhone.replace(/\D/g, '')]
        )
      ).rows[0];
      if (conv) {
        await tx.query('DELETE FROM public.messages WHERE conversation_id = $1 AND tenant_id = $2', [
          conv.id,
          tenantId,
        ]);
        await tx.query('DELETE FROM public.bot_sessions WHERE conversation_id = $1 AND tenant_id = $2', [
          conv.id,
          tenantId,
        ]);
        await tx.query(
          `UPDATE public.conversations SET mode = 'bot', status = 'open', last_message_at = now() WHERE id = $1 AND tenant_id = $2`,
          [conv.id, tenantId]
        );
      }
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
