import { Router } from 'express';
import crypto from 'node:crypto';
import { db } from '../../db/index.js';

export const billingWebhooksRouter = Router();

function safeCompareToken(expected: string, provided: string): boolean {
  try {
    const a = Buffer.from(expected);
    const b = Buffer.from(provided);
    if (a.length === 0 || a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Webhook idempotente e autenticado para eventos de cobrança Asaas
 * Atualiza faturas e assinaturas SaaS de forma segura sem simular pagamentos falsos.
 */
billingWebhooksRouter.post('/asaas', async (req, res, next) => {
  try {
    const configuredSecret = process.env.ASAAS_WEBHOOK_TOKEN?.trim();
    if (!configuredSecret) {
      res.status(503).json({
        error: 'Webhook Asaas aguardando configuração de ASAAS_WEBHOOK_TOKEN no ambiente.',
      });
      return;
    }

    const headerToken = String(req.headers['asaas-access-token'] || '').trim();
    if (!safeCompareToken(configuredSecret, headerToken)) {
      res.status(401).json({ error: 'Token de autenticação do webhook inválido.' });
      return;
    }

    const payload = req.body || {};
    const eventId = String(payload.id || '').trim();
    const eventType = String(payload.event || '').trim();
    const payment = payload.payment || {};
    const providerInvoiceId = String(payment.id || payment.subscription || '').trim();
    const extRef = String(payment.externalReference || '');
    const tenantIdCandidate = extRef.split(':')[0] || '';
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantIdCandidate);

    if (!eventId || !eventType) {
      res.status(400).json({ error: 'Payload Asaas ausente de id ou event.' });
      return;
    }

    const outcome = await db.withSystemTx(async (tx) => {
      // Idempotência estrita via tabela webhook_events
      const dup = await tx.query(
        `SELECT id FROM public.webhook_events WHERE provider = 'asaas' AND external_event_id = $1 LIMIT 1`,
        [eventId]
      );
      if (dup.rows.length > 0) {
        return { deduplicated: true };
      }

      await tx.query(
        `INSERT INTO public.webhook_events (
           tenant_id, direction, provider, event_type, external_event_id, payload, status, attempts
         ) VALUES ($1, 'inbound', 'asaas', $2, $3, $4::jsonb, 'processed', 1)`,
        [isUuid ? tenantIdCandidate : null, eventType, eventId, JSON.stringify(payload)]
      );

      let mappedStatus: string | null = null;
      if (eventType === 'PAYMENT_CONFIRMED' || eventType === 'PAYMENT_RECEIVED') {
        mappedStatus = 'paid';
      } else if (eventType === 'PAYMENT_OVERDUE') {
        mappedStatus = 'overdue';
      } else if (eventType === 'PAYMENT_REFUNDED' || eventType === 'PAYMENT_CHARGEBACK_REQUESTED') {
        mappedStatus = 'refunded';
      } else if (eventType === 'PAYMENT_DELETED') {
        mappedStatus = 'cancelled';
      } else if (eventType === 'PAYMENT_AWAITING_RISK_ANALYSIS') {
        mappedStatus = 'processing';
      } else if (eventType === 'PAYMENT_CREATED') {
        mappedStatus = 'pending';
      }

      if (mappedStatus && providerInvoiceId) {
        const invRes = await tx.query<any>(
          `UPDATE public.subscription_invoices
              SET status = $1,
                  paid_at = CASE WHEN $1 = 'paid' THEN COALESCE(paid_at, now()) ELSE paid_at END,
                  refunded_at = CASE WHEN $1 = 'refunded' THEN now() ELSE refunded_at END,
                  gateway_payload = $2::jsonb
            WHERE provider_invoice_id = $3
            RETURNING *`,
          [mappedStatus, JSON.stringify(payload), providerInvoiceId]
        );

        const invoice = invRes.rows[0];
        const targetSubId = invoice?.subscription_id;

        if (targetSubId) {
          if (mappedStatus === 'paid') {
            await tx.query(
              `UPDATE public.subscriptions
                  SET status = 'active',
                      current_period_start = now(),
                      current_period_end = CASE
                        WHEN billing_cycle = 'yearly' THEN now() + interval '1 year'
                        ELSE now() + interval '1 month'
                      END,
                      updated_at = now()
                WHERE id = $1`,
              [targetSubId]
            );
          } else if (mappedStatus === 'overdue') {
            await tx.query(
              `UPDATE public.subscriptions SET status = 'past_due', updated_at = now() WHERE id = $1`,
              [targetSubId]
            );
          }
        }
      }

      return { deduplicated: false, mappedStatus };
    });

    res.json({ received: true, ...outcome });
  } catch (err) {
    next(err);
  }
});
