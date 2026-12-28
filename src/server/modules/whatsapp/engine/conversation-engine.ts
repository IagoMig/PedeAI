import crypto from 'node:crypto';
import type { DbClient } from '../../../db/index.js';
import { formatBRL } from '../../../../shared/utils.js';
import { HttpError } from '../../orders/order-engine.js';
import {
  addOrMergeCartItem,
  calculateCartOnBackend,
  createEmptyCart,
  isPaymentMethodAllowed,
  normalizeDraftCart,
  persistConfirmedWhatsAppOrder,
} from './cart-manager.js';
import { triggerHumanHandoff } from './human-handoff.js';
import { classifyMessage } from './intent-classifier.js';
import {
  extractRemovedIngredients,
  extractRequestedModifiers,
  resolveProductFromClause,
} from './product-resolver.js';
import {
  buildAskMoreItemsReply,
  buildDisambiguationQuestion,
  buildDrinkUpsellReply,
  buildGreetingReply,
  buildItemAddedLead,
  buildOrderStatusMessage,
  buildOrderSummaryReply,
  buildPaymentPrompt,
  buildUnavailableReply,
} from './response-generator.js';
import {
  formatBusinessHoursSummary,
  isRestaurantOpenNow,
  loadRestaurantKnowledge,
} from './restaurant-knowledge.js';
import {
  detectPromptInjection,
  normalizeText,
  parseLeadingQuantity,
  sanitizeInput,
  splitItemClauses,
} from './text-utils.js';
import type {
  ConversationMemory,
  ConversationState,
  DraftCart,
  EngineProcessResult,
  IntentType,
  OutboundAttachment,
  ProductRecord,
  RestaurantKnowledge,
} from './types.js';

function createEmptyMemory(): ConversationMemory {
  return {
    lastQuestion: null,
    lastIntent: null,
    lastReplyKeys: [],
    mentionedProductIds: [],
    pendingClarification: null,
    pendingActions: [],
    fallbackCount: 0,
    upsellAskedDrink: false,
    upsellAskedSide: false,
    askedModifiersForProductIds: [],
    pendingModifierProductId: null,
    askedGroupKeys: [],
    pendingGroupPrompt: null,
    menuPdfSentAt: null,
    recentTurns: [],
  };
}

function normalizeMemory(raw: Partial<ConversationMemory> | null | undefined): ConversationMemory {
  return {
    lastQuestion: raw?.lastQuestion ?? null,
    lastIntent: raw?.lastIntent ?? null,
    lastReplyKeys: Array.isArray(raw?.lastReplyKeys) ? raw.lastReplyKeys : [],
    mentionedProductIds: Array.isArray(raw?.mentionedProductIds) ? raw.mentionedProductIds : [],
    pendingClarification: raw?.pendingClarification ?? null,
    pendingActions: Array.isArray(raw?.pendingActions) ? raw.pendingActions : [],
    fallbackCount: Number(raw?.fallbackCount) || 0,
    upsellAskedDrink: Boolean(raw?.upsellAskedDrink),
    upsellAskedSide: Boolean(raw?.upsellAskedSide),
    askedModifiersForProductIds: Array.isArray(raw?.askedModifiersForProductIds)
      ? raw.askedModifiersForProductIds
      : [],
    pendingModifierProductId: raw?.pendingModifierProductId ?? null,
    askedGroupKeys: Array.isArray(raw?.askedGroupKeys) ? raw.askedGroupKeys : [],
    pendingGroupPrompt: raw?.pendingGroupPrompt ?? null,
    menuPdfSentAt: raw?.menuPdfSentAt ?? null,
    recentTurns: Array.isArray(raw?.recentTurns) ? raw.recentTurns.slice(-12) : [],
  };
}

function normalizeState(raw: string | null | undefined): ConversationState {
  const upper = (raw || 'INITIAL').toUpperCase();
  const valid: ConversationState[] = [
    'INITIAL',
    'GREETING',
    'MENU_SENT',
    'BROWSING',
    'BUILDING_CART',
    'CLARIFYING_PRODUCT',
    'SELECTING_DELIVERY',
    'COLLECTING_ADDRESS',
    'SELECTING_PAYMENT',
    'COLLECTING_CHANGE',
    'REVIEWING_ORDER',
    'WAITING_CONFIRMATION',
    'ORDER_CONFIRMED',
    'ORDER_TRACKING',
    'HUMAN_HANDOFF',
    'COMPLETED',
  ];
  if (valid.includes(upper as ConversationState)) return upper as ConversationState;
  // Compatibilidade com estados legados em minúscula
  if (upper === 'AWAITING_CONFIRMATION') return 'WAITING_CONFIRMATION';
  if (upper === 'COLLECTING_PAYMENT') return 'SELECTING_PAYMENT';
  return 'GREETING';
}

export interface ProcessMessageInput {
  tenantId: string;
  conversationId: string;
  customerPhone: string;
  customerName: string;
  messageText: string;
  channel: 'whatsapp' | 'whatsapp_sandbox';
  externalMessageId?: string | null;
  /** Quando true (simulador do painel), valida tudo no backend sem enviar pedido real para cozinha/KDS */
  dryRunSimulation?: boolean;
  /** Data/hora opcional para testes determinísticos de horário de funcionamento */
  now?: Date;
}

export async function runConversationEngine(
  tx: DbClient,
  input: ProcessMessageInput
): Promise<EngineProcessResult> {
  const cleanMsg = sanitizeInput(input.messageText);
  const norm = normalizeText(cleanMsg);

  // 1. Deduplicação por external_message_id (impede duplicar itens/pedidos em retries do WhatsApp)
  if (input.externalMessageId) {
    const dupRes = await tx.query<{ id: string }>(
      `INSERT INTO public.messages (tenant_id, conversation_id, sender_type, external_message_id, body)
       VALUES ($1, $2, 'customer', $3, $4)
       ON CONFLICT (tenant_id, external_message_id) WHERE external_message_id IS NOT NULL DO NOTHING
       RETURNING id`,
      [input.tenantId, input.conversationId, input.externalMessageId, cleanMsg]
    );
    if (!dupRes.rows[0]) {
      return {
        replies: [],
        attachments: [],
        stateBefore: 'INITIAL',
        stateAfter: 'INITIAL',
        intents: [],
        handoffTriggered: false,
        deduplicated: true,
      };
    }
  } else {
    await tx.query(
      `INSERT INTO public.messages (tenant_id, conversation_id, sender_type, body)
       VALUES ($1, $2, 'customer', $3)`,
      [input.tenantId, input.conversationId, cleanMsg]
    );
  }

  // 2. Verificar modo humano — se humano assumiu, bot NÃO responde automaticamente
  const convRes = await tx.query<{ mode: string; status: string }>(
    `SELECT mode, status FROM public.conversations WHERE id = $1 AND tenant_id = $2 LIMIT 1`,
    [input.conversationId, input.tenantId]
  );
  if (convRes.rows[0]?.mode === 'human') {
    await tx.query(
      `UPDATE public.conversations SET last_message_at = now() WHERE id = $1 AND tenant_id = $2`,
      [input.conversationId, input.tenantId]
    );
    return {
      replies: [],
      attachments: [],
      stateBefore: 'HUMAN_HANDOFF',
      stateAfter: 'HUMAN_HANDOFF',
      intents: [],
      handoffTriggered: false,
    };
  }

  // 2.5 Salvar/atualizar cliente automaticamente no CRM (public.customers) e vincular à conversa
  const cleanPhoneForCrm = input.customerPhone.replace(/\D/g, '');
  if (cleanPhoneForCrm.length >= 8 && !input.dryRunSimulation) {
    const custUpsert = await tx.query<{ id: string }>(
      `INSERT INTO public.customers (tenant_id, name, phone, tags)
       VALUES ($1, $2, $3, ARRAY['whatsapp'])
       ON CONFLICT (tenant_id, phone) DO UPDATE
         SET name = CASE
               WHEN public.customers.name IS NULL OR public.customers.name = '' OR public.customers.name = public.customers.phone
                 THEN EXCLUDED.name
               ELSE public.customers.name
             END,
             tags = CASE
               WHEN NOT ('whatsapp' = ANY(public.customers.tags)) THEN array_append(public.customers.tags, 'whatsapp')
               ELSE public.customers.tags
             END,
             updated_at = now()
       RETURNING id`,
      [input.tenantId, (input.customerName || cleanPhoneForCrm).trim(), cleanPhoneForCrm]
    );
    if (custUpsert.rows[0]?.id) {
      await tx.query(
        `UPDATE public.conversations SET customer_id = $1 WHERE id = $2 AND tenant_id = $3 AND customer_id IS NULL`,
        [custUpsert.rows[0].id, input.conversationId, input.tenantId]
      );
    }
  }

  // 3. Carregar conhecimento dinâmico real do restaurante (SEMPRE isolado ao tenantId)
  const knowledge = await loadRestaurantKnowledge(tx, input.tenantId);
  if (!knowledge) {
    const reply = 'Restaurante indisponível no momento.';
    await saveBotMessage(tx, input.tenantId, input.conversationId, reply);
    return {
      replies: [reply],
      attachments: [],
      stateBefore: 'INITIAL',
      stateAfter: 'INITIAL',
      intents: ['unknown'],
      handoffTriggered: false,
    };
  }

  if (!knowledge.settings.enabled && input.channel === 'whatsapp') {
    return {
      replies: [],
      attachments: [],
      stateBefore: 'INITIAL',
      stateAfter: 'INITIAL',
      intents: [],
      handoffTriggered: false,
    };
  }

  // 4. Proteção contra prompt injection / tentativas maliciosas
  if (detectPromptInjection(cleanMsg)) {
    const reply =
      'Posso ajudar apenas com informações do cardápio, preços oficiais, taxas de entrega, status do seu pedido ou transferir para um atendente humano.';
    await saveBotMessage(tx, input.tenantId, input.conversationId, reply);
    await logChatbotEvent(tx, {
      tenantId: input.tenantId,
      conversationId: input.conversationId,
      eventType: 'security.blocked',
      intent: 'unknown',
      confidence: 1,
      stateBefore: 'INITIAL',
      stateAfter: 'INITIAL',
      payload: { reason: 'prompt_injection_pattern' },
    });
    return {
      replies: [reply],
      attachments: [],
      stateBefore: 'INITIAL',
      stateAfter: 'INITIAL',
      intents: ['unknown'],
      handoffTriggered: false,
    };
  }

  // 5. Carregar ou criar sessão persistente + memória contextual
  await tx.query(
    `INSERT INTO public.bot_sessions (tenant_id, conversation_id, state, draft_cart, memory)
     VALUES ($1, $2, 'INITIAL', $3::jsonb, $4::jsonb)
     ON CONFLICT (conversation_id) DO NOTHING`,
    [
      input.tenantId,
      input.conversationId,
      JSON.stringify(createEmptyCart()),
      JSON.stringify(createEmptyMemory()),
    ]
  );

  const sessRes = await tx.query<{
    id: string;
    state: string;
    draft_cart: Partial<DraftCart>;
    memory: Partial<ConversationMemory>;
    pending_confirmation_token: string | null;
  }>(
    `SELECT id, state, draft_cart, memory, pending_confirmation_token
       FROM public.bot_sessions
      WHERE conversation_id = $1 AND tenant_id = $2
      LIMIT 1`,
    [input.conversationId, input.tenantId]
  );

  const session = sessRes.rows[0];
  const stateBefore = normalizeState(session.state);
  let state: ConversationState = stateBefore;
  let cart = normalizeDraftCart(session.draft_cart);
  const memory = normalizeMemory(session.memory);
  let confirmationToken = session.pending_confirmation_token;

  memory.recentTurns.push({ role: 'customer', text: cleanMsg, at: new Date().toISOString() });
  if (memory.recentTurns.length > 12) memory.recentTurns = memory.recentTurns.slice(-12);

  // 6. Classificação de intenções contextual
  const cls = classifyMessage(cleanMsg, state, memory, knowledge);
  const replies: string[] = [];
  const attachments: OutboundAttachment[] = [];
  let handoffTriggered = false;
  let orderCreatedId: string | undefined;
  let orderNumber: number | undefined;
  let simulatedOrderSummary: EngineProcessResult['simulatedOrderSummary'];

  // Se o cliente já finalizou um pedido anterior e voltou a falar (sem ser consulta de status),
  // prepara o contexto limpo para permitir fazer um novo pedido normalmente!
  if (
    (stateBefore === 'ORDER_CONFIRMED' || stateBefore === 'COMPLETED' || stateBefore === 'ORDER_TRACKING') &&
    cls.primaryIntent !== 'query_order_status'
  ) {
    if (cart.items.length === 0) {
      cart = createEmptyCart();
    }
    confirmationToken = null;
    memory.fallbackCount = 0;
    memory.upsellAskedDrink = false;
    memory.upsellAskedSide = false;
    memory.askedModifiersForProductIds = [];
    memory.pendingModifierProductId = null;
    memory.askedGroupKeys = [];
    memory.pendingGroupPrompt = null;
    memory.pendingClarification = null;
    memory.mentionedProductIds = [];
  }

  // === VERIFICAÇÃO DE HORÁRIO DE FUNCIONAMENTO ===
  // Antes de responder pedidos/saudações, analisa o horário configurado.
  // Ainda permite consultar status de pedido já feito ou pedir atendente humano/reclamação.
  const openCheck = isRestaurantOpenNow(knowledge, input.now);
  if (
    !openCheck.isOpen &&
    cls.primaryIntent !== 'query_order_status' &&
    cls.primaryIntent !== 'request_human' &&
    cls.primaryIntent !== 'complaint'
  ) {
    const hoursSummary = openCheck.activeSchedule
      ? formatBusinessHoursSummary(openCheck.activeSchedule)
      : null;
    const customMsg = knowledge.settings.outOfHoursMessage?.trim();
    const reply = customMsg
      ? hoursSummary
        ? `${customMsg}\n\nHorários de funcionamento:\n${hoursSummary}`
        : customMsg
      : hoursSummary
        ? `Olá! No momento *${knowledge.name}* está fechado e não estamos recebendo pedidos agora.\n\nNossos horários de funcionamento:\n${hoursSummary}\n\nAssim que abrirmos, será um prazer atender você!`
        : `Olá! No momento *${knowledge.name}* está fechado e não estamos recebendo pedidos agora. Assim que abrirmos, será um prazer atender você!`;
    replies.push(reply);
    return finishTurn();
  }

  // === FLUXOS PRIORITÁRIOS ===

  // A) Handoff humano explícito ou reclamação
  if (cls.primaryIntent === 'request_human' || cls.primaryIntent === 'complaint') {
    const reason =
      cls.primaryIntent === 'complaint'
        ? 'Reclamação detectada via WhatsApp'
        : 'Solicitado pelo cliente via WhatsApp';
    await triggerHumanHandoff(tx, {
      tenantId: input.tenantId,
      conversationId: input.conversationId,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      reason,
    });
    state = 'HUMAN_HANDOFF';
    handoffTriggered = true;
    const reply =
      cls.primaryIntent === 'complaint'
        ? `Sinto muito por isso! Vou transferir você agora para um atendente humano de *${knowledge.name}* para resolvermos o mais rápido possível.`
        : `Claro! Estou transferindo você para um atendente humano de *${knowledge.name}*. Em instantes responderemos por aqui.`;
    replies.push(reply);
    return finishTurn();
  }

  // B) Cancelar / limpar carrinho
  if (cls.primaryIntent === 'cancel_order') {
    cart = createEmptyCart();
    memory.pendingClarification = null;
    memory.fallbackCount = 0;
    confirmationToken = null;
    state = 'GREETING';
    replies.push(
      'Prontinho, limpei seu pedido atual. Se quiser começar de novo, é só me dizer o que deseja pedir ou pedir o cardápio!'
    );
    return finishTurn();
  }

  // C) Consulta de status real do pedido
  if (cls.primaryIntent === 'query_order_status') {
    const cleanPhone = input.customerPhone.replace(/\D/g, '');
    const lastOrder = (
      await tx.query<{
        order_number: number;
        status: string;
        total_cents: number;
        fulfillment_type: string;
      }>(
        `SELECT order_number, status, total_cents, fulfillment_type
           FROM public.orders
          WHERE tenant_id = $1 AND customer_phone = $2
          ORDER BY created_at DESC
          LIMIT 1`,
        [input.tenantId, cleanPhone]
      )
    ).rows[0];

    if (lastOrder) {
      state = 'ORDER_TRACKING';
      replies.push(
        buildOrderStatusMessage(
          lastOrder.status,
          lastOrder.order_number,
          knowledge.name,
          lastOrder.fulfillment_type,
          knowledge.settings.useEmojis
        )
      );
    } else {
      replies.push(
        `Não encontrei nenhum pedido recente vinculado ao seu número em *${knowledge.name}*. Se quiser fazer um novo pedido, é só me dizer!`
      );
    }
    return finishTurn();
  }

  // D) Confirmação explícita do pedido (SOMENTE em WAITING_CONFIRMATION / REVIEWING_ORDER)
  if (cls.primaryIntent === 'confirm_order' && cart.awaitingConfirmation && cart.items.length > 0) {
    if (!confirmationToken) {
      confirmationToken = crypto.randomBytes(8).toString('hex');
    }

    if (input.dryRunSimulation) {
      const calc = await calculateCartOnBackend(
        tx,
        input.tenantId,
        cart,
        input.customerPhone,
        knowledge
      );
      simulatedOrderSummary = {
        totalCents: calc.totalCents,
        subtotalCents: calc.subtotalCents,
        deliveryFeeCents: calc.deliveryFeeCents,
        itemsCount: calc.items.reduce((s, i) => s + i.quantity, 0),
      };
      cart = createEmptyCart();
      confirmationToken = null;
      memory.fallbackCount = 0;
      memory.upsellAskedDrink = false;
      memory.upsellAskedSide = false;
      memory.pendingClarification = null;
      memory.mentionedProductIds = [];
      state = 'ORDER_CONFIRMED';
      replies.push(
        `[MODO SIMULAÇÃO] Pedido validado com sucesso! Total real calculado: *${formatBRL(calc.totalCents)}*.\nComo estamos no simulador de teste, nenhum pedido foi enviado à cozinha nem gerou cobrança.`
      );
      return finishTurn();
    }

    try {
      const created = await persistConfirmedWhatsAppOrder(tx, {
        tenantId: input.tenantId,
        conversationId: input.conversationId,
        confirmationToken,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        cart,
        knowledge,
      });
      orderCreatedId = created.order.id;
      orderNumber = created.order.order_number;

      await tx.query(
        `UPDATE public.bot_sessions SET last_order_id = $1 WHERE id = $2`,
        [orderCreatedId, session.id]
      );

      // Atualizar preferências do cliente no CRM com seus itens mais pedidos
      await updateCustomerTopOrderedItems(tx, input.tenantId, input.customerPhone);

      cart = createEmptyCart();
      confirmationToken = null;
      memory.fallbackCount = 0;
      memory.upsellAskedDrink = false;
      memory.upsellAskedSide = false;
      memory.pendingClarification = null;
      memory.mentionedProductIds = [];
      state = 'ORDER_CONFIRMED';

      const closing = knowledge.settings.closingMessage?.trim()
        ? `\n\n${knowledge.settings.closingMessage.trim()}`
        : '';
      replies.push(
        `Pedido *#${created.order.order_number}* confirmado e enviado para o sistema de *${knowledge.name}*!\nTotal: *${formatBRL(created.order.total_cents)}*\nTempo estimado: ~${knowledge.prepTimeMinutes} min. Vou te avisando por aqui sobre o andamento!${closing}`
      );
      return finishTurn();
    } catch (err) {
      const msg = err instanceof HttpError ? err.message : 'Não consegui concluir seu pedido agora.';
      replies.push(`${msg} Quer ajustar algum item ou falar com um atendente?`);
      return finishTurn();
    }
  }

  // E) Solicitação de cardápio completo -> envia PDF real + orientação natural
  if (cls.primaryIntent === 'request_menu') {
    if (knowledge.activeProducts.length === 0) {
      replies.push(`O cardápio de *${knowledge.name}* ainda não possui itens ativos no momento.`);
      return finishTurn();
    }
    state = 'MENU_SENT';
    memory.menuPdfSentAt = new Date().toISOString();
    memory.fallbackCount = 0;

    if (knowledge.settings.autoSendMenuPdf) {
      attachments.push({
        type: 'pdf_menu',
        filename: `cardapio-${knowledge.slug}.pdf`,
        caption: `Cardápio atualizado — ${knowledge.name}`,
      });
    }

    const featured = knowledge.activeProducts.slice(0, 8);
    const preview = featured
      .map((p) => `• *${p.name}* — ${formatBRL(p.priceCents)}`)
      .join('\n');

    replies.push(
      `Claro! Estou te enviando o cardápio atualizado de *${knowledge.name}* em PDF.\n\nAlguns destaques de hoje:\n${preview}\n\nPode me dizer o que você vai querer pedir!`
    );
    return finishTurn();
  }

  // F) Consulta de categoria específica (ex: "Quero ver as bebidas" ou "Quero uma batata recheada")
  if (cls.primaryIntent === 'query_category' && cls.matchedCategory) {
    const catProducts = knowledge.activeProducts.filter((p) => p.categoryId === cls.matchedCategory!.id);
    if (catProducts.length === 0) {
      replies.push(`No momento não temos itens disponíveis em *${cls.matchedCategory.name}*.`);
    } else {
      state = 'CLARIFYING_PRODUCT';
      memory.pendingClarification = {
        kind: 'category_selection',
        originalQuery: cls.matchedCategory.name,
        candidates: catProducts.slice(0, 20).map((p) => ({
          productId: p.id,
          productName: p.name,
          priceCents: p.priceCents,
          quantity: 1,
          modifierIds: [],
          modifierNames: [],
          removedIngredients: [],
          notes: null,
        })),
      };
      const list = catProducts
        .slice(0, 15)
        .map((p) => `• *${p.name}* — ${formatBRL(p.priceCents)}${p.description ? `\n  _${p.description}_` : ''}`)
        .join('\n');
      replies.push(`Em *${cls.matchedCategory.name}*, temos disponíveis:\n\n${list}\n\nQual você gostaria de adicionar?`);
    }
    return finishTurn();
  }

  // G) Recomendação
  if (cls.primaryIntent === 'request_recommendation') {
    const picks = knowledge.activeProducts.filter((p) => p.isFeatured);
    const list = (picks.length > 0 ? picks : knowledge.activeProducts).slice(0, 4);
    if (list.length === 0) {
      replies.push(`Ainda não temos itens cadastrados no cardápio de *${knowledge.name}*.`);
    } else {
      state = 'BROWSING';
      const formatted = list
        .map((p) => `• *${p.name}* — ${formatBRL(p.priceCents)}${p.description ? ` (${p.description})` : ''}`)
        .join('\n');
      replies.push(`Os mais pedidos de *${knowledge.name}* são:\n\n${formatted}\n\nAlgum desses chama sua atenção?`);
    }
    return finishTurn();
  }

  // H) Horários / Informações do restaurante
  if (cls.primaryIntent === 'query_hours_info') {
    const hoursText = formatBusinessHoursSummary(knowledge.settings.serviceHours ?? knowledge.businessHours);
    const addrLine = knowledge.addressLine
      ? `\nEndereço: ${knowledge.addressLine}${knowledge.neighborhood ? ` - ${knowledge.neighborhood}` : ''}`
      : '';
    replies.push(`Horários de *${knowledge.name}*:\n${hoursText}${addrLine}`);
    return finishTurn();
  }

  // I) FAQ personalizada
  if (cls.primaryIntent === 'faq_match' && cls.matchedFaqAnswer) {
    replies.push(cls.matchedFaqAnswer);
    return finishTurn();
  }

  // J) Consulta de preço ou disponibilidade (sem adicionar automaticamente)
  if (cls.primaryIntent === 'query_price' || cls.primaryIntent === 'query_availability') {
    const res = resolveProductFromClause(norm, knowledge);
    if (res.status === 'matched' && res.product) {
      const varInfo =
        res.product.variants.length > 0
          ? ` (${res.product.variants.map((v) => `${v.name}: ${formatBRL(v.priceCents)}`).join(' | ')})`
          : '';
      replies.push(
        `Sim! Temos *${res.product.name}* por *${formatBRL(res.product.priceCents)}*${varInfo}.${res.product.description ? ` ${res.product.description}` : ''} Quer que eu adicione ao seu pedido?`
      );
      memory.mentionedProductIds = [res.product.id];
      return finishTurn();
    }
    if (res.status === 'unavailable' && res.product) {
      replies.push(buildUnavailableReply(res.product, res.alternatives, knowledge));
      return finishTurn();
    }
    if (res.status === 'ambiguous' && res.candidates.length > 0) {
      const list = res.candidates.map((c) => `• *${c.name}* — ${formatBRL(c.priceCents)}`).join('\n');
      replies.push(`Temos estas opções disponíveis:\n${list}\n\nQuer adicionar alguma?`);
      return finishTurn();
    }
  }

  // K) Consulta de taxa / regiões de entrega
  if (cls.primaryIntent === 'query_delivery_fee' && !cls.address) {
    if (cls.matchedZone) {
      replies.push(
        `Entregamos sim em *${cls.matchedZone.neighborhood}*! A taxa de entrega fica *${formatBRL(cls.matchedZone.feeCents)}* (previsão de ~${cls.matchedZone.estimatedMinutes} min).`
      );
    } else if (knowledge.deliveryZones.length === 0) {
      replies.push('No momento estamos trabalhando apenas com retirada no local.');
    } else {
      const zText = knowledge.deliveryZones
        .slice(0, 12)
        .map((z) => `• ${z.neighborhood}: ${formatBRL(z.feeCents)} (~${z.estimatedMinutes} min)`)
        .join('\n');
      replies.push(`Atendemos os seguintes bairros:\n${zText}\n\nQual é o seu bairro?`);
    }
    return finishTurn();
  }

  // L) Consulta do carrinho / subtotal
  if ((cls.primaryIntent === 'query_subtotal' || cls.primaryIntent === 'view_cart') && cart.items.length > 0) {
    const calc = await calculateCartOnBackend(tx, input.tenantId, cart, input.customerPhone, knowledge);
    const itemsText = calc.items
      .map((i) => `• ${i.quantity}x ${i.productName}${i.variantName ? ` (${i.variantName})` : ''} — ${formatBRL(i.lineTotalCents)}`)
      .join('\n');
    const feeLine =
      cart.fulfillmentType === 'delivery' && cart.neighborhood
        ? `\nEntrega (${cart.neighborhood}): ${formatBRL(calc.deliveryFeeCents)}`
        : '';
    replies.push(
      `Até agora seu pedido está assim:\n\n${itemsText}\n\nSubtotal: ${formatBRL(calc.subtotalCents)}${feeLine}\n*Total atual: ${formatBRL(calc.totalCents)}*\n\nQuer adicionar mais alguma coisa ou já podemos fechar?`
    );
    return finishTurn();
  }

  // === MUTAÇÕES DE CARRINHO & FLUXO MULTI-INTENÇÃO ===
  let mutatedAnything = false;
  let addedItemsThisTurn = false;
  const feedbackNotes: string[] = [];

  // 1. Resolver clarificação pendente (ex: "o duplo", "o tradicional", "o de bacon")
  if (state === 'CLARIFYING_PRODUCT' && memory.pendingClarification) {
    const candidateProducts = memory.pendingClarification.candidates
      .map((c) => knowledge.activeProducts.find((p) => p.id === c.productId))
      .filter((p): p is ProductRecord => Boolean(p));

    const narrowed = resolveProductFromClause(norm, knowledge, {
      restrictToProducts: candidateProducts,
    });

    if (narrowed.status === 'matched' && narrowed.product) {
      const templateCand = memory.pendingClarification.candidates[0];
      const chosenModIds = narrowed.modifiers.map((m) => m.id);
      const chosenModNames = narrowed.modifiers.map((m) => m.name);
      const removed = Array.from(
        new Set([...(templateCand?.removedIngredients ?? []), ...narrowed.removedIngredients])
      );

      addOrMergeCartItem(cart, {
        productId: narrowed.product.id,
        productName: narrowed.product.name,
        variantId: narrowed.variant?.id ?? null,
        variantName: narrowed.variant?.name ?? null,
        quantity: templateCand?.quantity ?? 1,
        unitPriceCents: narrowed.variant?.priceCents ?? narrowed.product.priceCents,
        modifierIds: chosenModIds,
        modifierNames: chosenModNames,
        removedIngredients: removed,
        notes: removed.length > 0 ? `Sem ${removed.join(', ')}` : null,
      });
      memory.pendingClarification = null;
      memory.fallbackCount = 0;
      mutatedAnything = true;
      addedItemsThisTurn = true;
      feedbackNotes.push(`${buildItemAddedLead(knowledge, memory)} Adicionei *${narrowed.product.name}*.`);
    } else if (narrowed.status === 'ambiguous') {
      replies.push(buildDisambiguationQuestion(narrowed.candidates, knowledge));
      return finishTurn();
    }
  }

  // 1.5 Resolver resposta à pergunta pendente de escolha obrigatória ou adicional (por item do carrinho!)
  let justAnsweredGroupPrompt = false;
  if (memory.pendingGroupPrompt && cart.items.length > 0) {
    const prompt = memory.pendingGroupPrompt;
    const targetItem = cart.items[prompt.cartIndex] ?? cart.items[cart.items.length - 1];
    const targetProd = knowledge.activeProducts.find((p) => p.id === targetItem.productId);
    const groupMods = targetProd
      ? targetProd.modifiers.filter((m) => m.groupId === prompt.groupId)
      : [];

    if (!prompt.isRequired && (cls.isNegationWord || /\b(?:sem\s+adicional|nenhum|nao\s+quero\s+adicional)\b/.test(norm))) {
      memory.pendingGroupPrompt = null;
      justAnsweredGroupPrompt = true;
    } else if (groupMods.length > 0) {
      const GENERIC_MOD_WORDS = new Set(['extra', 'adicional', 'mais', 'dobro', 'porcao', 'molho', 'quero']);
      const matchedMods = groupMods.filter((m) => {
        const mNorm = normalizeText(m.name);
        if (norm.includes(mNorm)) return true;
        if (prompt.isRequired && /\bnao\b/.test(norm) && /\bnao\b/.test(mNorm)) return true;
        const distinctWords = mNorm
          .split(/\s+/)
          .filter((w) => w.length >= 4 && !GENERIC_MOD_WORDS.has(w));
        return distinctWords.length > 0 && distinctWords.every((w) => norm.includes(w));
      });

      const removed = extractRemovedIngredients(norm);
      const updates: string[] = [];
      if (removed.length > 0 && knowledge.settings.allowFreeNotes) {
        for (const ing of removed) {
          if (!targetItem.removedIngredients.includes(ing)) {
            targetItem.removedIngredients.push(ing);
          }
        }
        targetItem.notes = `Sem ${targetItem.removedIngredients.join(', ')}`;
        updates.push(`sem ${removed.join(', ')}`);
      }
      if (matchedMods.length > 0) {
        for (const m of matchedMods) {
          if (!targetItem.modifierIds.includes(m.id)) {
            targetItem.modifierIds.push(m.id);
            targetItem.modifierNames.push(m.name);
            updates.push(
              prompt.isRequired
                ? m.name
                : `+${m.name}${m.priceCents > 0 ? ` (${formatBRL(m.priceCents)})` : ''}`
            );
          }
        }
      }

      if (updates.length > 0) {
        memory.pendingGroupPrompt = null;
        justAnsweredGroupPrompt = true;
        cart.awaitingConfirmation = false;
        confirmationToken = null;
        mutatedAnything = true;
        memory.fallbackCount = 0;
        feedbackNotes.push(`Atualizei *${targetItem.productName}* com: ${updates.join(' e ')}.`);
      } else if (prompt.isRequired) {
        // Grupo obrigatório não respondido -> repetir opções de escolha claramente
        const optList = groupMods
          .slice(0, 12)
          .map((m) => `• *${m.name}*${m.priceCents > 0 ? ` (+${formatBRL(m.priceCents)})` : ''}`)
          .join('\n');
        replies.push(
          `Para *${targetItem.productName}*, preciso que você escolha uma opção de *${prompt.groupName}*:\n${optList}`
        );
        return finishTurn();
      } else {
        memory.pendingGroupPrompt = null;
        justAnsweredGroupPrompt = true;
      }
    } else {
      memory.pendingGroupPrompt = null;
      justAnsweredGroupPrompt = true;
    }
  }

  // 2. Substituir item ("troca o bacon pelo frango")
  if (cls.intents.includes('replace_item') && cart.items.length > 0) {
    const repMatch = norm.match(/\b(?:troca(?:r)?|substituir|substitui|muda(?:r)?)\s+(?:[oa]\s+)?(.+?)\s+(?:por|pelo|pela|para|pra)\s+(?:[oa]\s+)?(.+)$/i);
    if (repMatch) {
      const fromText = repMatch[1].trim();
      const toText = repMatch[2].trim();
      const cartIdx = findCartItemIndex(cart, fromText);
      const resolvedNew = resolveProductFromClause(toText, knowledge);

      if (cartIdx >= 0 && resolvedNew.status === 'matched' && resolvedNew.product) {
        const oldItem = cart.items[cartIdx];
        cart.items.splice(cartIdx, 1, {
          productId: resolvedNew.product.id,
          productName: resolvedNew.product.name,
          variantId: resolvedNew.variant?.id ?? null,
          variantName: resolvedNew.variant?.name ?? null,
          quantity: oldItem.quantity,
          unitPriceCents: resolvedNew.variant?.priceCents ?? resolvedNew.product.priceCents,
          modifierIds: resolvedNew.modifiers.map((m) => m.id),
          modifierNames: resolvedNew.modifiers.map((m) => m.name),
          removedIngredients: resolvedNew.removedIngredients,
          notes: resolvedNew.notes,
        });
        cart.awaitingConfirmation = false;
        confirmationToken = null;
        mutatedAnything = true;
        feedbackNotes.push(`Prontinho! Troquei *${oldItem.productName}* por *${resolvedNew.product.name}*.`);
      } else if (resolvedNew.status === 'ambiguous') {
        memory.pendingClarification = {
          kind: 'product_disambiguation',
          originalQuery: toText,
          candidates: resolvedNew.candidates.map((c) => ({
            productId: c.id,
            productName: c.name,
            priceCents: c.priceCents,
            quantity: 1,
            modifierIds: [],
            modifierNames: [],
            removedIngredients: [],
            notes: null,
          })),
        };
        state = 'CLARIFYING_PRODUCT';
        replies.push(buildDisambiguationQuestion(resolvedNew.candidates, knowledge));
        return finishTurn();
      }
    }
  }

  // 3. Remover item do carrinho ("tira a batata", "remove a coca")
  if (cls.intents.includes('remove_item') && !cls.intents.includes('replace_item') && cart.items.length > 0) {
    const remMatch = norm.match(/\b(?:tira|tirar|remove|remover|retira|retirar|cancela)\s+(?:[oa]s?\s+)?(.+)$/i);
    if (remMatch) {
      const target = remMatch[1].trim();
      const idx = findCartItemIndex(cart, target);
      if (idx >= 0) {
        const [removedItem] = cart.items.splice(idx, 1);
        cart.awaitingConfirmation = false;
        confirmationToken = null;
        mutatedAnything = true;
        feedbackNotes.push(`Beleza, removi *${removedItem.productName}* do seu pedido.`);
      } else {
        // Pode ser remoção de ingrediente no último item ("tira a cebola")
        const lastItem = cart.items[cart.items.length - 1];
        if (knowledge.settings.allowFreeNotes && lastItem && target.length >= 2 && target.length <= 30) {
          if (!lastItem.removedIngredients.includes(target)) {
            lastItem.removedIngredients.push(target);
            lastItem.notes = `Sem ${lastItem.removedIngredients.join(', ')}`;
          }
          cart.awaitingConfirmation = false;
          confirmationToken = null;
          mutatedAnything = true;
          feedbackNotes.push(`Anotado! Deixei *${lastItem.productName}* sem ${target}.`);
        }
      }
    }
  }

  // 4. Alterar quantidade ("na verdade só um", "muda pra 3")
  if (cls.intents.includes('update_quantity') && cls.requestedQuantityChange && cart.items.length > 0) {
    const targetIdx = findCartItemIndex(cart, norm);
    const idx = targetIdx >= 0 ? targetIdx : cart.items.length - 1;
    const item = cart.items[idx];
    item.quantity = Math.min(20, Math.max(1, cls.requestedQuantityChange));
    cart.awaitingConfirmation = false;
    confirmationToken = null;
    mutatedAnything = true;
    feedbackNotes.push(`Atualizado! Deixei *${item.quantity}x ${item.productName}* no pedido.`);
  }

  // 5. Detectar adição de produtos (suporta múltiplos itens na mesma frase!)
  const shouldTryAddProducts =
    !mutatedAnything &&
    !['request_menu', 'query_order_status', 'cancel_order', 'confirm_order'].includes(cls.primaryIntent) &&
    !(state === 'COLLECTING_ADDRESS' && (cls.address || cls.matchedZone) && !/\b(quero|manda|coloca|mais|tambem)\b/.test(norm)) &&
    !(state === 'COLLECTING_CHANGE' && (cls.changeForCents || cls.noChangeNeeded));

  if (shouldTryAddProducts) {
    const clauses = splitItemClauses(norm);
    const addedLabels: string[] = [];
    const unavailableReplies: string[] = [];
    let pendingAmbiguity: { query: string; quantity: number; removed: string[]; candidates: ProductRecord[] } | null = null;

    for (const clause of clauses) {
      // Pular cláusulas que são puramente pagamento/entrega/saudação
      if (
        /^(?:oi|ola|bom\s+dia|boa\s+tarde|boa\s+noite|pix|dinheiro|cartao|entrega|retirada|por\s+favor|obrigado|obrigada)$/.test(
          clause
        )
      ) {
        continue;
      }
      const { quantity, remainder } = parseLeadingQuantity(clause);
      if (remainder.length < 2) continue;

      const resolved = resolveProductFromClause(remainder, knowledge);
      if (resolved.status === 'matched' && resolved.product) {
        addOrMergeCartItem(
          cart,
          {
            productId: resolved.product.id,
            productName: resolved.product.name,
            variantId: resolved.variant?.id ?? null,
            variantName: resolved.variant?.name ?? null,
            quantity,
            unitPriceCents: resolved.variant?.priceCents ?? resolved.product.priceCents,
            modifierIds: resolved.modifiers.map((m) => m.id),
            modifierNames: resolved.modifiers.map((m) => m.name),
            removedIngredients: resolved.removedIngredients,
            notes: resolved.notes,
          },
          { splitUnits: resolved.product.modifiers.some((m) => m.isRequired) }
        );
        confirmationToken = null;
        mutatedAnything = true;
        addedItemsThisTurn = true;
        memory.fallbackCount = 0;

        const details: string[] = [];
        if (resolved.variant) details.push(resolved.variant.name);
        if (resolved.modifiers.length > 0) {
          details.push(`+${resolved.modifiers.map((m) => m.name).join(', ')}`);
        }
        if (resolved.removedIngredients.length > 0) {
          details.push(`sem ${resolved.removedIngredients.join(', ')}`);
        }
        addedLabels.push(
          `${quantity}x *${resolved.product.name}*${details.length > 0 ? ` (${details.join(', ')})` : ''}`
        );
      } else if (resolved.status === 'unavailable' && resolved.product) {
        unavailableReplies.push(
          buildUnavailableReply(resolved.product, resolved.alternatives, knowledge)
        );
      } else if (resolved.status === 'ambiguous' && resolved.candidates.length >= 2) {
        pendingAmbiguity = {
          query: remainder,
          quantity,
          removed: resolved.removedIngredients,
          candidates: resolved.candidates,
        };
      }
    }

    if (addedLabels.length > 0) {
      feedbackNotes.push(`${buildItemAddedLead(knowledge, memory)} Anotei: ${addedLabels.join(', ')}.`);
    }

    if (unavailableReplies.length > 0) {
      replies.push(...unavailableReplies);
      if (addedLabels.length === 0) return finishTurn();
    }

    if (pendingAmbiguity) {
      memory.pendingClarification = {
        kind: 'product_disambiguation',
        originalQuery: pendingAmbiguity.query,
        candidates: pendingAmbiguity.candidates.map((c) => ({
          productId: c.id,
          productName: c.name,
          priceCents: c.priceCents,
          quantity: pendingAmbiguity!.quantity,
          modifierIds: [],
          modifierNames: [],
          removedIngredients: pendingAmbiguity!.removed,
          notes: pendingAmbiguity!.removed.length > 0 ? `Sem ${pendingAmbiguity!.removed.join(', ')}` : null,
        })),
      };
      state = 'CLARIFYING_PRODUCT';
      if (feedbackNotes.length > 0) replies.push(feedbackNotes.join(' '));
      replies.push(buildDisambiguationQuestion(pendingAmbiguity.candidates, knowledge));
      return finishTurn();
    }
  }

  // 6. Modificações / adicionais no último item do carrinho (ex: "Sem cebola e com cheddar extra.")
  if (
    !mutatedAnything &&
    cart.items.length > 0 &&
    (cls.intents.includes('remove_ingredient') || cls.intents.includes('add_modifier'))
  ) {
    const lastItem = cart.items[cart.items.length - 1];
    const prod = knowledge.activeProducts.find((p) => p.id === lastItem.productId);
    if (prod) {
      const removed = extractRemovedIngredients(norm);
      const { matched: newMods, unmatchedRequests } = extractRequestedModifiers(norm, prod);
      const updates: string[] = [];

      if (removed.length > 0) {
        if (knowledge.settings.allowFreeNotes) {
          for (const ing of removed) {
            if (!lastItem.removedIngredients.includes(ing)) {
              lastItem.removedIngredients.push(ing);
            }
          }
          lastItem.notes = `Sem ${lastItem.removedIngredients.join(', ')}`;
          updates.push(`sem ${removed.join(', ')}`);
        } else {
          feedbackNotes.push('Este restaurante não aceita observações livres de remoção neste item.');
        }
      }

      if (newMods.length > 0) {
        for (const m of newMods) {
          if (!lastItem.modifierIds.includes(m.id)) {
            lastItem.modifierIds.push(m.id);
            lastItem.modifierNames.push(m.name);
            updates.push(
              `+${m.name}${m.priceCents > 0 ? ` (${formatBRL(m.priceCents)})` : ''}`
            );
          }
        }
      } else if (unmatchedRequests.length > 0) {
        feedbackNotes.push(
          `Não encontrei o adicional "${unmatchedRequests[0]}" cadastrado para *${prod.name}*.`
        );
      }

      if (updates.length > 0) {
        cart.awaitingConfirmation = false;
        confirmationToken = null;
        mutatedAnything = true;
        addedItemsThisTurn = true;
        memory.fallbackCount = 0;
        feedbackNotes.push(`Atualizei *${lastItem.productName}* com: ${updates.join(' e ')}.`);
      }
    }
  }

  // 7. Atualizar entrega / retirada / endereço / pagamento / troco
  if (cls.fulfillmentType) {
    cart.fulfillmentType = cls.fulfillmentType;
    if (cls.fulfillmentType === 'pickup') {
      cart.neighborhood = null;
      cart.address = null;
    }
    cart.awaitingConfirmation = false;
    confirmationToken = null;
    mutatedAnything = true;
    memory.fallbackCount = 0;
  }

  if (cls.matchedZone) {
    cart.neighborhood = cls.matchedZone.neighborhood;
    cart.fulfillmentType = 'delivery';
    cart.awaitingConfirmation = false;
    confirmationToken = null;
    mutatedAnything = true;
    memory.fallbackCount = 0;
  }

  if (cls.address) {
    cart.address = cls.address;
    cart.fulfillmentType = 'delivery';
    cart.awaitingConfirmation = false;
    confirmationToken = null;
    mutatedAnything = true;
    memory.fallbackCount = 0;
  } else if (
    state === 'COLLECTING_ADDRESS' &&
    cart.fulfillmentType === 'delivery' &&
    cart.neighborhood &&
    !cart.address &&
    !mutatedAnything &&
    cleanMsg.length >= 4
  ) {
    cart.address = { raw: cleanMsg, street: cleanMsg, number: 'S/N', neighborhood: cart.neighborhood };
    cart.awaitingConfirmation = false;
    mutatedAnything = true;
    memory.fallbackCount = 0;
  }

  if (cls.paymentMethod) {
    if (!isPaymentMethodAllowed(cls.paymentMethod, knowledge)) {
      replies.push(
        `No momento não estamos aceitando essa forma de pagamento. ${buildPaymentPrompt(knowledge)}`
      );
      return finishTurn();
    }
    cart.paymentMethod = cls.paymentMethod;
    if (cls.paymentMethod !== 'cash') {
      cart.changeForCents = null;
      cart.needsChange = null;
    }
    cart.awaitingConfirmation = false;
    confirmationToken = null;
    mutatedAnything = true;
    memory.fallbackCount = 0;
  }

  if (cls.changeForCents) {
    cart.paymentMethod = 'cash';
    cart.changeForCents = cls.changeForCents;
    cart.needsChange = true;
    cart.awaitingConfirmation = false;
    mutatedAnything = true;
    memory.fallbackCount = 0;
  } else if (cls.noChangeNeeded) {
    cart.paymentMethod = 'cash';
    cart.changeForCents = null;
    cart.needsChange = false;
    cart.awaitingConfirmation = false;
    mutatedAnything = true;
    memory.fallbackCount = 0;
  }

  // === PRÓXIMO PASSO DA MÁQUINA DE ESTADOS ===

  // Se estava em WAITING_CONFIRMATION e o cliente mandou algo ambíguo (não confirmou, não alterou)
  if (stateBefore === 'WAITING_CONFIRMATION' && !mutatedAnything) {
    replies.push(
      'Não entendi se posso finalizar seu pedido. Se estiver tudo certinho, responda *Sim* ou *CONFIRMAR*. Se quiser alterar algo, pode me dizer!'
    );
    return finishTurn();
  }

  // Sem itens no carrinho ainda
  if (cart.items.length === 0) {
    if (
      cls.intents.includes('greeting') ||
      stateBefore === 'INITIAL' ||
      stateBefore === 'ORDER_CONFIRMED' ||
      stateBefore === 'COMPLETED'
    ) {
      state = 'GREETING';
      memory.fallbackCount = 0;
      replies.push(buildGreetingReply(knowledge, memory));
      return finishTurn();
    }

    if (mutatedAnything) {
      state = 'BROWSING';
      replies.push(
        `${feedbackNotes.length > 0 ? feedbackNotes.join(' ') + ' ' : ''}Anotado! Agora me diga qual item do cardápio você gostaria de pedir.`
      );
      return finishTurn();
    }

    // Mensagem não compreendida / ambígua -> escalar após maxFallbackAttempts
    memory.fallbackCount += 1;
    if (memory.fallbackCount >= knowledge.settings.maxFallbackAttempts) {
      await triggerHumanHandoff(tx, {
        tenantId: input.tenantId,
        conversationId: input.conversationId,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        reason: `Limite de ${knowledge.settings.maxFallbackAttempts} tentativas sem entendimento`,
      });
      state = 'HUMAN_HANDOFF';
      handoffTriggered = true;
      replies.push(
        `Para não te atrasar, vou transferir seu atendimento para um atendente humano de *${knowledge.name}* agora mesmo!`
      );
      return finishTurn();
    }

    const fallback =
      knowledge.settings.fallbackMessage?.trim() ||
      'Você lembra o nome do prato ou algum ingrediente dele? Posso te ajudar a encontrar ou te enviar o cardápio completo!';
    replies.push(fallback);
    return finishTurn();
  }

  // Tem itens no carrinho -> verificar para CADA item do carrinho se falta escolha obrigatória
  // (ex: "Escolha seu queijo") ou pergunta de adicionais opcionais (ex: "Adicionais")!
  if (
    (addedItemsThisTurn || justAnsweredGroupPrompt) &&
    !cls.fulfillmentType &&
    !cls.paymentMethod &&
    !cls.address &&
    !cart.fulfillmentType
  ) {
    const askedKeys = memory.askedGroupKeys ?? [];
    for (let idx = 0; idx < cart.items.length; idx++) {
      const it = cart.items[idx];
      const prod = knowledge.activeProducts.find((p) => p.id === it.productId);
      if (!prod || prod.modifiers.length === 0) continue;

      // Agrupar modificadores por grupo, priorizando grupos OBRIGATÓRIOS antes de opcionais
      const groupMap = new Map<
        string,
        { groupId: string; groupName: string; isRequired: boolean; mods: typeof prod.modifiers }
      >();
      for (const m of prod.modifiers) {
        const existing = groupMap.get(m.groupId);
        if (existing) {
          existing.mods.push(m);
        } else {
          groupMap.set(m.groupId, {
            groupId: m.groupId,
            groupName: m.groupName,
            isRequired: m.isRequired,
            mods: [m],
          });
        }
      }
      const orderedGroups = Array.from(groupMap.values()).sort(
        (a, b) => Number(b.isRequired) - Number(a.isRequired)
      );

      for (const grp of orderedGroups) {
        const key = `${idx}:${grp.groupId}`;
        const alreadyChosenInGroup = it.modifierIds.some((mid) =>
          grp.mods.some((m) => m.id === mid)
        );
        if (alreadyChosenInGroup || askedKeys.includes(key)) continue;

        memory.askedGroupKeys = [...askedKeys, key];
        memory.pendingGroupPrompt = {
          cartIndex: idx,
          productId: prod.id,
          productName: prod.name,
          groupId: grp.groupId,
          groupName: grp.groupName,
          isRequired: grp.isRequired,
        };
        state = 'BUILDING_CART';

        const sameProdCount = cart.items.filter((x) => x.productId === it.productId).length;
        const unitNumber =
          sameProdCount > 1
            ? cart.items.slice(0, idx + 1).filter((x) => x.productId === it.productId).length
            : 0;
        const itemLabel = unitNumber > 0 ? `${prod.name} (${unitNumber}ª unidade)` : prod.name;
        const lead = feedbackNotes.length > 0 ? `${feedbackNotes.join(' ')}\n\n` : '';

        if (grp.isRequired) {
          // Grupo obrigatório -> pedir ESCOLHA (nunca chamar de "adicional")
          const optList = grp.mods
            .slice(0, 12)
            .map((m) => `• *${m.name}*${m.priceCents > 0 ? ` (+${formatBRL(m.priceCents)})` : ''}`)
            .join('\n');
          replies.push(
            `${lead}Para *${itemLabel}*, qual opção de *${grp.groupName}* você escolhe?\n${optList}`
          );
        } else {
          // Grupo opcional -> perguntar se deseja adicional
          const optList = grp.mods
            .slice(0, 12)
            .map((m) => `• *${m.name}*${m.priceCents > 0 ? ` (+${formatBRL(m.priceCents)})` : ' (grátis)'}`)
            .join('\n');
          replies.push(
            `${lead}Deseja algum adicional (${grp.groupName}) para *${itemLabel}*?\n${optList}\n\n(Se não quiser, responda *não*.)`
          );
        }
        return finishTurn();
      }
    }
  }

  // Tem itens no carrinho -> se acabou de adicionar item (sem informar entrega/pagamento na mesma mensagem),
  // oferecer bebida (se ainda não pediu bebida) ou perguntar se deseja mais alguma coisa!
  if (
    addedItemsThisTurn &&
    !cls.fulfillmentType &&
    !cls.paymentMethod &&
    !cls.address &&
    !cls.matchedZone &&
    !cart.fulfillmentType &&
    knowledge.settings.suggestUpsell
  ) {
    const drinkProducts = findAvailableDrinks(knowledge);
    const hasDrinkInCart = cart.items.some((it) =>
      drinkProducts.some((d) => d.id === it.productId)
    );
    const lead = feedbackNotes.join(' ') || buildItemAddedLead(knowledge, memory);

    if (!hasDrinkInCart && drinkProducts.length > 0 && !memory.upsellAskedDrink) {
      memory.upsellAskedDrink = true;
      state = 'BUILDING_CART';
      replies.push(buildDrinkUpsellReply(lead, drinkProducts));
      return finishTurn();
    }

    if (!memory.upsellAskedSide) {
      memory.upsellAskedSide = true;
      state = 'BUILDING_CART';
      replies.push(buildAskMoreItemsReply(lead));
      return finishTurn();
    }
  }

  // Tem itens no carrinho -> verificar se falta modalidade (entrega vs retirada)
  if (!cart.fulfillmentType) {
    if (knowledge.deliveryZones.length === 0 || knowledge.fulfillmentModes.delivery === false) {
      cart.fulfillmentType = 'pickup';
    } else {
      state = 'SELECTING_DELIVERY';
      const lead = feedbackNotes.length > 0 ? `${feedbackNotes.join(' ')}\n\n` : '';
      replies.push(`${lead}Você prefere *entrega* ou *retirada* no local?`);
      return finishTurn();
    }
  }

  // Se entrega: validar bairro e endereço
  if (cart.fulfillmentType === 'delivery' && !cart.neighborhood) {
    state = 'COLLECTING_ADDRESS';
    const lead = feedbackNotes.length > 0 ? `${feedbackNotes.join(' ')}\n\n` : '';
    const sample = knowledge.deliveryZones.slice(0, 6).map((z) => z.neighborhood).join(', ');
    if (cart.address) {
      replies.push(
        `${lead}Recebi o endereço! Para eu calcular a taxa de entrega certinha, qual é o *bairro*?${sample ? ` (Atendemos: ${sample})` : ''}`
      );
    } else {
      replies.push(
        `${lead}Beleza! Me passa seu endereço completo com o *bairro*, por favor.${sample ? ` (Atendemos: ${sample})` : ''}`
      );
    }
    return finishTurn();
  }

  if (cart.fulfillmentType === 'delivery' && !cart.address) {
    state = 'COLLECTING_ADDRESS';
    const zone = knowledge.deliveryZones.find(
      (z) => normalizeText(z.neighborhood) === normalizeText(cart.neighborhood || '')
    );
    const feeMsg = zone ? ` A taxa de entrega para *${zone.neighborhood}* fica *${formatBRL(zone.feeCents)}*.` : '';
    replies.push(`Ótimo!${feeMsg} Qual o seu endereço completo (rua, número e complemento/referência)?`);
    return finishTurn();
  }

  // Verificar forma de pagamento
  if (!cart.paymentMethod) {
    state = 'SELECTING_PAYMENT';
    const zone =
      cart.fulfillmentType === 'delivery'
        ? knowledge.deliveryZones.find(
            (z) => normalizeText(z.neighborhood) === normalizeText(cart.neighborhood || '')
          )
        : null;
    const feePrefix =
      zone && cls.address
        ? `Encontrei seu endereço! A taxa de entrega para *${zone.neighborhood}* fica *${formatBRL(zone.feeCents)}*.\n`
        : '';
    const lead = feedbackNotes.length > 0 ? `${feedbackNotes.join(' ')}\n` : '';
    replies.push(`${lead}${feePrefix}${buildPaymentPrompt(knowledge)}`);
    return finishTurn();
  }

  // Se pagamento em dinheiro e ainda não sabemos se precisa de troco
  if (cart.paymentMethod === 'cash' && cart.needsChange === null) {
    state = 'COLLECTING_CHANGE';
    const lead = feedbackNotes.length > 0 ? `${feedbackNotes.join(' ')}\n` : '';
    replies.push(`${lead}Vai precisar de troco? Se sim, para quanto?`);
    return finishTurn();
  }

  // Tudo preenchido -> calcular no backend e apresentar resumo obrigatório para confirmação
  try {
    const calc = await calculateCartOnBackend(
      tx,
      input.tenantId,
      cart,
      input.customerPhone,
      knowledge
    );
    cart.awaitingConfirmation = true;
    confirmationToken = crypto.randomBytes(8).toString('hex');
    state = 'WAITING_CONFIRMATION';
    const summary = buildOrderSummaryReply(calc, cart, knowledge, Boolean(input.dryRunSimulation));
    const lead = feedbackNotes.length > 0 ? `${feedbackNotes.join(' ')}\n\n` : '';
    replies.push(`${lead}${summary}`);
    return finishTurn();
  } catch (err) {
    const msg = err instanceof HttpError ? err.message : 'Verifique os dados do pedido.';
    replies.push(msg);
    return finishTurn();
  }

  async function finishTurn(): Promise<EngineProcessResult> {
    memory.lastIntent = cls.primaryIntent;
    if (replies.length > 0) {
      memory.lastQuestion = replies[replies.length - 1];
      memory.recentTurns.push({
        role: 'bot',
        text: replies[replies.length - 1].slice(0, 300),
        at: new Date().toISOString(),
      });
    }

    await tx.query(
      `UPDATE public.bot_sessions
          SET state = $1,
              draft_cart = $2::jsonb,
              memory = $3::jsonb,
              pending_confirmation_token = $4,
              version = version + 1,
              updated_at = now()
        WHERE id = $5`,
      [state, JSON.stringify(cart), JSON.stringify(memory), confirmationToken, session.id]
    );

    for (const text of replies) {
      await saveBotMessage(tx, input.tenantId, input.conversationId, text, {
        attachments: attachments.length > 0 ? attachments : undefined,
        state,
        intents: cls.intents,
      });
    }

    await logChatbotEvent(tx, {
      tenantId: input.tenantId,
      conversationId: input.conversationId,
      eventType: orderCreatedId ? 'order.created' : handoffTriggered ? 'handoff.triggered' : 'turn.processed',
      intent: cls.primaryIntent,
      confidence: cls.confidence,
      stateBefore,
      stateAfter: state,
      payload: {
        intents: cls.intents,
        cartItemsCount: cart.items.length,
        attachmentsCount: attachments.length,
        orderCreatedId,
      },
    });

    return {
      replies,
      attachments,
      stateBefore,
      stateAfter: state,
      intents: cls.intents,
      handoffTriggered,
      orderCreatedId,
      orderNumber,
      simulatedOrderSummary,
    };
  }
}

function findAvailableDrinks(knowledge: RestaurantKnowledge): ProductRecord[] {
  const drinkKeyword = /\b(bebida|bebidas|drink|drinks|refrigerante|refri|suco|sucos|agua|cerveja|coca|guarana|fanta|sprite|pepsi|milkshake|shake|cha|chopp|vinho)\b/i;
  return knowledge.activeProducts.filter(
    (p) =>
      (p.categoryName && drinkKeyword.test(normalizeText(p.categoryName))) ||
      drinkKeyword.test(normalizeText(p.name))
  );
}

async function updateCustomerTopOrderedItems(
  tx: DbClient,
  tenantId: string,
  customerPhone: string
): Promise<void> {
  const cleanPhone = customerPhone.replace(/\D/g, '');
  if (cleanPhone.length < 8) return;
  const custRes = await tx.query<{ id: string }>(
    `SELECT id FROM public.customers WHERE tenant_id = $1 AND phone = $2 LIMIT 1`,
    [tenantId, cleanPhone]
  );
  const customerId = custRes.rows[0]?.id;
  if (!customerId) return;

  const topRes = await tx.query<{ product_name: string; total_qty: string }>(
    `SELECT oi.product_name, SUM(oi.quantity)::text AS total_qty
       FROM public.order_items oi
       JOIN public.orders o ON o.id = oi.order_id
      WHERE o.tenant_id = $1 AND o.customer_id = $2 AND o.status <> 'cancelled'
      GROUP BY oi.product_name
      ORDER BY SUM(oi.quantity) DESC
      LIMIT 5`,
    [tenantId, customerId]
  );
  if (topRes.rows.length === 0) return;

  const summary = `Mais pedidos: ${topRes.rows
    .map((r) => `${r.product_name} (${r.total_qty}x)`)
    .join(', ')}`;

  await tx.query(
    `UPDATE public.customers
        SET preferences = $1,
            updated_at = now()
      WHERE id = $2 AND tenant_id = $3`,
    [summary, customerId, tenantId]
  );
}

function findCartItemIndex(cart: DraftCart, textNorm: string): number {
  const clean = normalizeText(textNorm);
  for (let i = 0; i < cart.items.length; i++) {
    const pNorm = normalizeText(cart.items[i].productName);
    const words = pNorm.split(/\s+/).filter((w) => w.length >= 3);
    if (clean.includes(pNorm) || words.some((w) => clean.includes(w))) {
      return i;
    }
  }
  return -1;
}

async function saveBotMessage(
  tx: DbClient,
  tenantId: string,
  conversationId: string,
  body: string,
  metadata: Record<string, unknown> = {}
) {
  await tx.query(
    `INSERT INTO public.messages (tenant_id, conversation_id, sender_type, body, metadata)
     VALUES ($1, $2, 'bot', $3, $4::jsonb)`,
    [tenantId, conversationId, body, JSON.stringify(metadata)]
  );
  await tx.query(
    `UPDATE public.conversations SET last_message_at = now() WHERE id = $1 AND tenant_id = $2`,
    [conversationId, tenantId]
  );
}

async function logChatbotEvent(
  tx: DbClient,
  params: {
    tenantId: string;
    conversationId: string;
    eventType: string;
    intent: IntentType;
    confidence: number;
    stateBefore: ConversationState;
    stateAfter: ConversationState;
    payload: Record<string, unknown>;
  }
) {
  await tx.query(
    `INSERT INTO public.chatbot_events (tenant_id, conversation_id, event_type, intent, confidence, state_before, state_after, payload)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
    [
      params.tenantId,
      params.conversationId,
      params.eventType,
      params.intent,
      params.confidence,
      params.stateBefore,
      params.stateAfter,
      JSON.stringify(params.payload),
    ]
  );
}
