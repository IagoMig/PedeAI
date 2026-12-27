import type { DbClient } from '../../../db/index.js';

export async function triggerHumanHandoff(
  tx: DbClient,
  params: {
    tenantId: string;
    conversationId: string;
    customerName: string;
    customerPhone: string;
    reason: string;
  }
): Promise<void> {
  await tx.query(
    `UPDATE public.conversations
        SET mode = 'human',
            status = 'handoff_requested',
            last_message_at = now()
      WHERE id = $1 AND tenant_id = $2`,
    [params.conversationId, params.tenantId]
  );

  await tx.query(
    `INSERT INTO public.handoffs (tenant_id, conversation_id, reason, status)
     VALUES ($1, $2, $3, 'open')`,
    [params.tenantId, params.conversationId, params.reason]
  );

  await tx.query(
    `INSERT INTO public.notifications (tenant_id, type, title, body, severity, link_url)
     VALUES ($1, 'whatsapp.handoff', 'Atendimento humano solicitado', $2, 'warning', '/app/whatsapp')`,
    [
      params.tenantId,
      `${params.customerName || params.customerPhone} (${params.customerPhone}): ${params.reason}`,
    ]
  );
}

export async function setConversationMode(
  tx: DbClient,
  params: {
    tenantId: string;
    conversationId: string;
    mode: 'bot' | 'human';
    userId: string;
  }
): Promise<void> {
  await tx.query(
    `UPDATE public.conversations
        SET mode = $1,
            status = 'open',
            assigned_user_id = CASE WHEN $1 = 'human' THEN $2::uuid ELSE NULL END,
            last_message_at = now()
      WHERE id = $3 AND tenant_id = $4`,
    [params.mode, params.userId, params.conversationId, params.tenantId]
  );

  if (params.mode === 'human') {
    await tx.query(
      `UPDATE public.handoffs
          SET status = 'accepted', assigned_to = $1
        WHERE tenant_id = $2 AND conversation_id = $3 AND status = 'open'`,
      [params.userId, params.tenantId, params.conversationId]
    );
  } else {
    await tx.query(
      `UPDATE public.handoffs
          SET status = 'resolved', resolved_at = now()
        WHERE tenant_id = $1 AND conversation_id = $2 AND status IN ('open', 'accepted')`,
      [params.tenantId, params.conversationId]
    );
  }

  await tx.query(
    `INSERT INTO public.messages (tenant_id, conversation_id, sender_type, body)
     VALUES ($1, $2, 'system', $3)`,
    [
      params.tenantId,
      params.conversationId,
      params.mode === 'human'
        ? 'Um atendente humano assumiu a conversa.'
        : 'Conversa devolvida ao atendente virtual.',
    ]
  );
}

export async function closeConversation(
  tx: DbClient,
  params: {
    tenantId: string;
    conversationId: string;
    userId: string;
  }
): Promise<void> {
  await tx.query(
    `UPDATE public.conversations
        SET status = 'closed',
            mode = 'bot',
            closed_at = now(),
            last_message_at = now()
      WHERE id = $1 AND tenant_id = $2`,
    [params.conversationId, params.tenantId]
  );

  await tx.query(
    `UPDATE public.handoffs
        SET status = 'resolved', resolved_at = now()
      WHERE tenant_id = $1 AND conversation_id = $2 AND status IN ('open', 'accepted')`,
    [params.tenantId, params.conversationId]
  );

  await tx.query(
    `INSERT INTO public.messages (tenant_id, conversation_id, sender_type, body)
     VALUES ($1, $2, 'system', 'Atendimento encerrado pelo operador.')`,
    [params.tenantId, params.conversationId]
  );
}
