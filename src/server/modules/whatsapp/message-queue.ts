import type { DbClient } from '../../db/index.js';
import { buildOrderStatusMessage } from './engine/response-generator.js';

export interface OutboundQueueRow {
  id: string;
  tenant_id: string;
  conversation_id: string | null;
  message_type: 'text' | 'document';
  recipient_phone: string;
  payload: {
    text?: string;
    attachmentType?: 'pdf_menu';
    filename?: string;
    caption?: string;
    remoteJid?: string;
  };
  attempts: number;
  max_attempts: number;
}

export async function enqueueOutboundMessage(
  tx: DbClient,
  params: {
    tenantId: string;
    conversationId?: string | null;
    recipientPhone: string;
    messageType: 'text' | 'document';
    payload: OutboundQueueRow['payload'];
    idempotencyKey?: string;
  }
): Promise<string | null> {
  const cleanPhone = params.recipientPhone.replace(/\D/g, '');
  if (!cleanPhone) return null;

  const res = await tx.query<{ id: string }>(
    `INSERT INTO public.chatbot_message_queue (
       tenant_id, conversation_id, direction, message_type, recipient_phone, idempotency_key, payload, status
     ) VALUES ($1, $2, 'outbound', $3, $4, $5, $6::jsonb, 'queued')
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING id`,
    [
      params.tenantId,
      params.conversationId ?? null,
      params.messageType,
      cleanPhone,
      params.idempotencyKey ?? null,
      JSON.stringify(params.payload),
    ]
  );

  return res.rows[0]?.id ?? null;
}

export async function enqueueOrderStatusNotification(
  tx: DbClient,
  params: {
    tenantId: string;
    orderId: string;
    orderNumber: number;
    status: string;
    customerPhone: string | null;
    fulfillmentType: string;
  }
): Promise<boolean> {
  if (!params.customerPhone) return false;
  const cleanPhone = params.customerPhone.replace(/\D/g, '');
  if (cleanPhone.length < 8) return false;

  const settingsRes = await tx.query<{
    notify_order_status: boolean;
    notify_statuses: string[];
    use_emojis: boolean;
  }>(
    `SELECT notify_order_status, notify_statuses, use_emojis
       FROM public.chatbot_settings
      WHERE tenant_id = $1
      LIMIT 1`,
    [params.tenantId]
  );

  const settings = settingsRes.rows[0];
  if (settings && !settings.notify_order_status) return false;
  if (settings?.notify_statuses && !settings.notify_statuses.includes(params.status)) {
    return false;
  }

  const restRes = await tx.query<{ name: string }>(
    `SELECT name FROM public.restaurants WHERE id = $1 LIMIT 1`,
    [params.tenantId]
  );
  const restName = restRes.rows[0]?.name || 'Restaurante';

  const convRes = await tx.query<{ id: string; remote_jid: string | null }>(
    `SELECT id, remote_jid FROM public.conversations
      WHERE tenant_id = $1 AND customer_phone = $2 AND channel = 'whatsapp'
      ORDER BY last_message_at DESC
      LIMIT 1`,
    [params.tenantId, cleanPhone]
  );
  const conversationId = convRes.rows[0]?.id ?? null;
  const remoteJid = convRes.rows[0]?.remote_jid ?? undefined;

  const text = buildOrderStatusMessage(
    params.status,
    params.orderNumber,
    restName,
    params.fulfillmentType,
    settings?.use_emojis ?? true
  );

  const queuedId = await enqueueOutboundMessage(tx, {
    tenantId: params.tenantId,
    conversationId,
    recipientPhone: cleanPhone,
    messageType: 'text',
    payload: { text, remoteJid },
    idempotencyKey: `order-status:${params.orderId}:${params.status}`,
  });

  if (queuedId && conversationId) {
    await tx.query(
      `INSERT INTO public.messages (tenant_id, conversation_id, sender_type, body, metadata)
       VALUES ($1, $2, 'bot', $3, $4::jsonb)`,
      [
        params.tenantId,
        conversationId,
        text,
        JSON.stringify({ kind: 'order_status_update', orderId: params.orderId, status: params.status }),
      ]
    );
  }

  return Boolean(queuedId);
}

export async function claimPendingOutboundMessages(
  tx: DbClient,
  tenantId: string,
  limit = 10
): Promise<OutboundQueueRow[]> {
  const res = await tx.query<OutboundQueueRow>(
    `UPDATE public.chatbot_message_queue
        SET status = 'processing',
            attempts = attempts + 1
      WHERE id IN (
        SELECT id
          FROM public.chatbot_message_queue
         WHERE tenant_id = $1
           AND direction = 'outbound'
           AND status IN ('queued', 'retrying')
           AND next_attempt_at <= now()
         ORDER BY created_at ASC
         LIMIT $2
      )
      RETURNING id, tenant_id, conversation_id, message_type, recipient_phone, payload, attempts, max_attempts`,
    [tenantId, limit]
  );
  return res.rows;
}

export async function markQueueItemSent(tx: DbClient, id: string): Promise<void> {
  await tx.query(
    `UPDATE public.chatbot_message_queue
        SET status = 'sent', processed_at = now(), last_error = NULL
      WHERE id = $1`,
    [id]
  );
}

export async function markQueueItemFailed(
  tx: DbClient,
  id: string,
  attempts: number,
  maxAttempts: number,
  errorMessage: string
): Promise<void> {
  const isDlq = attempts >= maxAttempts;
  const backoffSec = Math.min(600, Math.pow(2, attempts) * 5);
  await tx.query(
    `UPDATE public.chatbot_message_queue
        SET status = $1,
            last_error = $2,
            next_attempt_at = now() + ($3 || ' seconds')::interval
      WHERE id = $4`,
    [isDlq ? 'dlq' : 'retrying', errorMessage.slice(0, 500), String(backoffSec), id]
  );
}
