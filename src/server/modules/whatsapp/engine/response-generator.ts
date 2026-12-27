import { formatBRL } from '../../../../shared/utils.js';
import type { CalculatedCart } from '../../orders/order-engine.js';
import type {
  ChatbotPersonality,
  ConversationMemory,
  DraftCart,
  ProductRecord,
  RestaurantKnowledge,
} from './types.js';
import { getAcceptedPaymentLabels } from './restaurant-knowledge.js';

function pickVariant(
  key: string,
  options: string[],
  memory: ConversationMemory
): string {
  const used = new Set(memory.lastReplyKeys.slice(-4));
  for (let i = 0; i < options.length; i++) {
    const tag = `${key}:${i}`;
    if (!used.has(tag)) {
      memory.lastReplyKeys = [...memory.lastReplyKeys.slice(-8), tag];
      return options[i];
    }
  }
  const idx = memory.recentTurns.length % options.length;
  memory.lastReplyKeys = [...memory.lastReplyKeys.slice(-8), `${key}:${idx}`];
  return options[idx];
}

function emoji(knowledge: RestaurantKnowledge, symbol: string): string {
  return knowledge.settings.useEmojis ? ` ${symbol}` : '';
}

function getTimeGreeting(): string {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return 'bom dia';
  if (h >= 12 && h < 18) return 'boa tarde';
  return 'boa noite';
}

export function getStoreOnlineUrl(slug: string): string {
  const base = (process.env.PUBLIC_APP_URL || 'https://pede-ai-phi.vercel.app').replace(/\/$/, '');
  return `${base}/${slug}`;
}

export function buildGreetingReply(
  knowledge: RestaurantKnowledge,
  memory: ConversationMemory
): string {
  const storeUrl = getStoreOnlineUrl(knowledge.slug);
  if (knowledge.settings.greetingMessage?.trim()) {
    return `${knowledge.settings.greetingMessage.trim()}\n\nObs: Não ouvimos áudios por aqui (envie por texto). Se preferir pedir pelo cardápio online: ${storeUrl}`;
  }
  const period = getTimeGreeting();
  const p: ChatbotPersonality = knowledge.settings.personality;
  const botIntro =
    knowledge.settings.botName && knowledge.settings.botName !== 'Atendente Virtual'
      ? ` Sou ${knowledge.settings.botName}, atendente virtual de *${knowledge.name}*.`
      : ` Atendimento virtual de *${knowledge.name}*.`;
  const audioAndLinkNote = `\n\nObs: Não ouvimos áudios por aqui — envie seu pedido por texto (pode mandar vários itens em lista). Se preferir, peça direto pelo nosso app: ${storeUrl}`;

  const templates: Record<ChatbotPersonality, string[]> = {
    friendly: [
      `Oi, ${period}! Tudo bem?${emoji(knowledge, '😊')}${botIntro} O que você vai querer pedir hoje? Se quiser, posso enviar o cardápio.${audioAndLinkNote}`,
      `Olá, ${period}!${emoji(knowledge, '👋')}${botIntro} Como posso te ajudar hoje? Pode mandar os itens que deseja ou pedir o cardápio.${audioAndLinkNote}`,
    ],
    objective: [
      `Olá, ${period}. Atendimento virtual de *${knowledge.name}*. Qual item você deseja pedir ou prefere receber o cardápio em PDF?${audioAndLinkNote}`,
    ],
    casual: [
      `Opa, ${period}! Tudo certo?${emoji(knowledge, '😄')}${botIntro} Já sabe o que vai pedir hoje ou quer o cardápio?${audioAndLinkNote}`,
    ],
    formal: [
      `Olá, ${period}. Seja bem-vindo(a) a *${knowledge.name}*.${botIntro} Como posso auxiliá-lo(a) com seu pedido hoje?${audioAndLinkNote}`,
    ],
    family: [
      `Oi, ${period}! Que bom ter você por aqui em *${knowledge.name}*!${emoji(knowledge, '😊')} O que vamos preparar pra você hoje?${audioAndLinkNote}`,
    ],
  };

  return pickVariant(`greeting_${p}`, templates[p], memory);
}

export function buildDrinkUpsellReply(
  lead: string,
  drinks: ProductRecord[]
): string {
  const list = drinks
    .slice(0, 6)
    .map((d) => `• *${d.name}* — ${formatBRL(d.priceCents)}`)
    .join('\n');
  return `${lead}\n\nDeseja mais alguma coisa ou alguma *bebida* para acompanhar?\n${list}\n\n(Se não quiser mais nada, responda *não* ou *só isso*.)`;
}

export function buildAskMoreItemsReply(lead: string): string {
  return `${lead}\n\nDeseja adicionar mais alguma coisa ao pedido? (Se não, responda *não* ou *só isso* para continuarmos.)`;
}

export function buildItemAddedLead(
  knowledge: RestaurantKnowledge,
  memory: ConversationMemory
): string {
  const p = knowledge.settings.personality;
  const map: Record<ChatbotPersonality, string[]> = {
    friendly: ['Boa escolha!', 'Perfeito, já coloquei aqui!', 'Fechado, anotei no seu pedido!', 'Beleza, adicionei aqui!'],
    objective: ['Item adicionado.', 'Anotado no pedido.', 'Adicionado ao carrinho.'],
    casual: ['Boa! Já coloquei aqui.', 'Fechado, tá na sacola!', 'Show, já anotei!'],
    formal: ['Excelente escolha. Item incluído em seu pedido.', 'Perfeito, já registrei em seu pedido.'],
    family: ['Ótima escolha! Já deixei anotadinho aqui.', 'Perfeito, coloquei no seu pedido!'],
  };
  return pickVariant(`added_${p}`, map[p], memory);
}

export function buildDisambiguationQuestion(
  candidates: ProductRecord[],
  knowledge: RestaurantKnowledge
): string {
  const names = candidates.map((c) => `*${c.name}* (${formatBRL(c.priceCents)})`);
  if (names.length === 2) {
    return `Temos duas opções parecidas: ${names[0]} ou ${names[1]}. Qual você prefere?`;
  }
  const last = names.pop();
  return `Encontrei algumas opções no cardápio de *${knowledge.name}*: ${names.join(', ')} ou ${last}. Qual delas você prefere?`;
}

export function buildUnavailableReply(
  product: ProductRecord,
  alternatives: ProductRecord[],
  knowledge: RestaurantKnowledge
): string {
  const base = `No momento o item *${product.name}* está indisponível em *${knowledge.name}*.`;
  if (alternatives.length === 0) {
    return `${base} Posso te mandar nosso cardápio para você escolher outra opção?`;
  }
  const list = alternatives
    .map((a) => `• *${a.name}* (${formatBRL(a.priceCents)})`)
    .join('\n');
  return `${base}\n\nComo alternativa disponível agora, temos:\n${list}\n\nAlguma dessas opções te agrada?`;
}

export function buildOrderSummaryReply(
  calc: CalculatedCart,
  cart: DraftCart,
  knowledge: RestaurantKnowledge,
  isDryRunSimulation: boolean
): string {
  const e = (s: string) => (knowledge.settings.useEmojis ? `${s} ` : '• ');
  const itemsLines = calc.items.map((it) => {
    const variantStr = it.variantName ? ` (${it.variantName})` : '';
    const modStr =
      it.modifiers.length > 0
        ? `\n   + ${it.modifiers.map((m) => m.modifierName).join(', ')}`
        : '';
    const noteStr = it.notes ? `\n   Obs: ${it.notes}` : '';
    return `${e('🍽️')}${it.quantity}x *${it.productName}${variantStr}* — ${formatBRL(it.lineTotalCents)}${modStr}${noteStr}`;
  });

  const paymentLabels: Record<string, string> = {
    pix: 'Pix',
    cash: 'Dinheiro',
    credit_card: 'Cartão de crédito',
    debit_card: 'Cartão de débito',
    online: 'Pagamento online',
  };

  let paymentText = paymentLabels[cart.paymentMethod || 'pix'] || cart.paymentMethod || 'Pix';
  if (cart.paymentMethod === 'cash') {
    if (cart.changeForCents) {
      paymentText += ` (troco para ${formatBRL(cart.changeForCents)})`;
    } else if (cart.needsChange === false) {
      paymentText += ' (sem troco)';
    }
  }

  const lines: string[] = [
    isDryRunSimulation
      ? `[MODO SIMULAÇÃO] Prontinho! Confere o resumo do seu pedido:`
      : `Prontinho! Confere seu pedido:`,
    '',
    ...itemsLines,
    '',
    `Subtotal: ${formatBRL(calc.subtotalCents)}`,
  ];

  if (calc.discountCents > 0) {
    lines.push(`Desconto: -${formatBRL(calc.discountCents)}`);
  }
  if (calc.packagingFeeCents > 0) {
    lines.push(`Embalagem: ${formatBRL(calc.packagingFeeCents)}`);
  }
  if (cart.fulfillmentType === 'delivery') {
    lines.push(`Entrega (${cart.neighborhood}): ${formatBRL(calc.deliveryFeeCents)}`);
  }
  lines.push('');
  lines.push(`*Total: ${formatBRL(calc.totalCents)}*`);
  lines.push('');
  lines.push(`Pagamento: *${paymentText}*`);
  if (cart.fulfillmentType === 'delivery') {
    const addr = cart.address?.raw || cart.neighborhood || '';
    lines.push(`Endereço: ${addr}`);
  } else {
    lines.push(`Modalidade: Retirada no local`);
    if (knowledge.settings.pickupInstructions) {
      lines.push(`Retirada: ${knowledge.settings.pickupInstructions}`);
    } else if (knowledge.addressLine) {
      lines.push(`Local: ${knowledge.addressLine}`);
    }
  }
  if (cart.paymentMethod === 'pix' && knowledge.settings.pixInstructions) {
    lines.push(`Pix: ${knowledge.settings.pixInstructions}`);
  }
  lines.push(`Previsão: ~${calc.estimatedMinutes} min`);
  lines.push('');
  lines.push(`Posso confirmar? Responda *Sim* ou *CONFIRMAR* para enviar seu pedido.`);

  return lines.join('\n');
}

export function buildPaymentPrompt(knowledge: RestaurantKnowledge): string {
  const labels = getAcceptedPaymentLabels(knowledge.acceptedPayments);
  if (labels.length === 1) {
    return `A forma de pagamento disponível é *${labels[0]}*. Tudo bem?`;
  }
  const last = labels[labels.length - 1];
  const rest = labels.slice(0, -1).join(', ');
  return `E como você prefere pagar: ${rest} ou ${last}?`;
}

export function buildOrderStatusMessage(
  status: string,
  orderNumber: number,
  restaurantName: string,
  fulfillmentType: string,
  useEmojis = true
): string {
  const e = (s: string) => (useEmojis ? `${s} ` : '');
  switch (status) {
    case 'confirmed':
      return `${e('✅')}Seu pedido *#${orderNumber}* em *${restaurantName}* foi confirmado!`;
    case 'preparing':
      return `${e('👨‍🍳')}Seu pedido *#${orderNumber}* já está sendo preparado! Assim que ${fulfillmentType === 'delivery' ? 'sair para entrega' : 'ficar pronto'}, te aviso por aqui.`;
    case 'ready':
      return fulfillmentType === 'delivery'
        ? `${e('📦')}Seu pedido *#${orderNumber}* está pronto e aguardando o entregador.`
        : `${e('🎉')}Seu pedido *#${orderNumber}* está pronto para retirada em *${restaurantName}*!`;
    case 'out_for_delivery':
      return `${e('🛵')}Seu pedido *#${orderNumber}* saiu para entrega! Já está a caminho.`;
    case 'delivered':
    case 'picked_up':
      return `${e('🙌')}Pedido *#${orderNumber}* concluído! Obrigado por pedir em *${restaurantName}*.`;
    case 'cancelled':
      return `Seu pedido *#${orderNumber}* em *${restaurantName}* foi cancelado. Se precisar de ajuda, é só chamar por aqui.`;
    default:
      return `Atualização do seu pedido *#${orderNumber}*: status *${status}*.`;
  }
}
