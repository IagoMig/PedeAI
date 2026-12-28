import type {
  ConversationMemory,
  ConversationState,
  DeliveryAddressInfo,
  DeliveryZoneRecord,
  IntentType,
  RestaurantKnowledge,
} from './types.js';
import {
  normalizeText,
  parseMoneyCents,
  parsePortugueseNumber,
  similarityScore,
  tokenize,
} from './text-utils.js';

export interface ClassificationResult {
  primaryIntent: IntentType;
  intents: IntentType[];
  confidence: number;
  fulfillmentType?: 'delivery' | 'pickup';
  paymentMethod?: 'pix' | 'cash' | 'credit_card' | 'debit_card' | 'online';
  changeForCents?: number | null;
  noChangeNeeded?: boolean;
  matchedZone?: DeliveryZoneRecord | null;
  address?: DeliveryAddressInfo | null;
  matchedCategory?: { id: string; name: string } | null;
  matchedFaqAnswer?: string | null;
  isConfirmationWord: boolean;
  isNegationWord: boolean;
  requestedQuantityChange?: number | null;
}

const CONFIRMATION_REGEX =
  /^(?:sim|s|claro|com\s+certeza|confirmar|confirmo|confirma|confirmado|pode\s+confirmar|pode\s+fechar|fechar|fechar\s+pedido|fechado|pode\s+mandar|pode\s+enviar|manda\s+ver|manda|enviar|ok|certo|isso|isso\s+mesmo|beleza|show|perfeito|bora|ta\s+certo|tudo\s+certo)[!.]*$/i;

const NEGATION_REGEX =
  /^(?:nao|n|nao\s+obrigado|nao\s+precisa|deixa|so\s+isso|por\s+enquanto\s+nao|nada|dispenso|sem\s+troco)[!.]*$/i;

export function detectPaymentMethod(
  norm: string
): 'pix' | 'cash' | 'credit_card' | 'debit_card' | 'online' | undefined {
  if (/\bpix\b/.test(norm)) return 'pix';
  if (/\b(?:dinheiro|especie|nota|cedulas?)\b/.test(norm)) return 'cash';
  if (/\b(?:credito|cartao\s+de\s+credito)\b/.test(norm)) return 'credit_card';
  if (/\b(?:debito|cartao\s+de\s+debito)\b/.test(norm)) return 'debit_card';
  if (/\b(?:cartao|maquininha)\b/.test(norm)) return 'credit_card';
  if (/\b(?:online|link\s+de\s+pagamento)\b/.test(norm)) return 'online';
  return undefined;
}

export function detectFulfillmentType(norm: string): 'delivery' | 'pickup' | undefined {
  if (/\b(?:retirada|retirar|buscar|pegar\s+(?:ai|la|no\s+local|na\s+loja)|balcao|vou\s+buscar)\b/.test(norm)) {
    return 'pickup';
  }
  if (/\b(?:entrega|entregar|delivery|mandar\s+aqui|trazer\s+aqui|em\s+casa)\b/.test(norm)) {
    return 'delivery';
  }
  return undefined;
}

export function extractDeliveryZoneAndAddress(
  rawText: string,
  norm: string,
  zones: DeliveryZoneRecord[]
): { zone: DeliveryZoneRecord | null; address: DeliveryAddressInfo | null } {
  let matchedZone: DeliveryZoneRecord | null = null;
  for (const z of zones) {
    const zNorm = normalizeText(z.neighborhood);
    if (norm.includes(zNorm)) {
      matchedZone = z;
      break;
    }
  }
  // Tentar fuzzy para bairro se não houve match exato
  if (!matchedZone) {
    const words = norm.split(/\s+/).filter((w) => w.length >= 4);
    for (const z of zones) {
      const zNorm = normalizeText(z.neighborhood);
      if (words.some((w) => similarityScore(w, zNorm) >= 0.85)) {
        matchedZone = z;
        break;
      }
    }
  }

  const hasStreetPattern =
    /\b(?:rua|r\.|av\.?|avenida|alameda|travessa|tv\.|praca|estrada|rodovia|largo|vila|condominio|quadra|lote)\b/i.test(
      norm
    );
  const cepMatch = rawText.match(/\b(\d{5}-?\d{3})\b/);
  const numberMatch = rawText.match(/(?:n[°ºo.]?\s*|,?\s+)(\d{1,5}[a-z]?)\b/i);
  const compMatch = rawText.match(/\b(?:apto?|apartamento|bloco|bl|casa|fundos|sala|cj|andar)\s*[:.]?\s*([a-z0-9\s-]{1,20})/i);
  const refMatch = rawText.match(/\b(?:ref(?:erencia)?|perto\s+d[eoa]|em\s+frente\s+[ao]|ao\s+lado\s+d[eoa])\s*[:.]?\s*([^,\n]{3,60})/i);

  if (hasStreetPattern || cepMatch) {
    const streetPart = rawText
      .replace(/\b(?:entrega\s+n[ao]|entregar\s+n[ao]|meu\s+endereco\s+e|endereco:?)\s*/i, '')
      .split(/[,;\n]/)[0]
      .trim();

    return {
      zone: matchedZone,
      address: {
        raw: rawText.trim(),
        street: streetPart || rawText.trim(),
        number: numberMatch?.[1] || 'S/N',
        neighborhood: matchedZone?.neighborhood,
        complement: compMatch ? `${compMatch[0].trim()}` : undefined,
        referencePoint: refMatch ? refMatch[1].trim() : undefined,
        postalCode: cepMatch?.[1],
      },
    };
  }

  return { zone: matchedZone, address: null };
}

export function classifyMessage(
  rawText: string,
  state: ConversationState,
  memory: ConversationMemory,
  knowledge: RestaurantKnowledge
): ClassificationResult {
  const norm = normalizeText(rawText);
  const intents: IntentType[] = [];

  const isConfirmationWord = CONFIRMATION_REGEX.test(norm);
  const isNegationWord = NEGATION_REGEX.test(norm);

  // 1. Atendimento humano / Reclamação (sempre alta prioridade)
  if (
    /\b(?:atendente|humano|pessoa|falar\s+com\s+alguem|gerente|suporte\s+humano|ajuda\s+humana|quero\s+falar\s+com)\b/.test(
      norm
    )
  ) {
    intents.push('request_human');
  }
  if (
    /\b(?:reclamacao|reclamar|absurdo|demora|demorando\s+muito|veio\s+errado|veio\s+frio|faltou|estragado|pessimo|horrivel)\b/.test(
      norm
    )
  ) {
    intents.push('complaint');
  }

  // 2. Consulta de status de pedido
  if (
    /\b(?:status|meu\s+pedido|onde\s+esta|ja\s+saiu|esta\s+pronto|previsao|acompanhar|cad[eê]\s+meu\s+pedido)\b/.test(
      norm
    )
  ) {
    intents.push('query_order_status');
  }

  // 3. Cancelar / Limpar pedido
  if (
    /\b(?:cancelar\s+(?:o\s+)?pedido|limpar\s+(?:o\s+)?(?:carrinho|sacola)|esvaziar|recomecar|comecar\s+de\s+novo|desisto|nao\s+quero\s+mais\s+nada)\b/.test(
      norm
    )
  ) {
    intents.push('cancel_order');
  }

  // 4. Confirmação contextual (SOMENTE quando em WAITING_CONFIRMATION ou REVIEWING_ORDER)
  if ((state === 'WAITING_CONFIRMATION' || state === 'REVIEWING_ORDER') && isConfirmationWord) {
    intents.push('confirm_order');
  }

  // 5. Troco quando em COLLECTING_CHANGE ou menção explícita a troco
  let changeForCents: number | null = null;
  let noChangeNeeded = false;
  if (/\btroco\b/.test(norm) || state === 'COLLECTING_CHANGE') {
    if (/\b(?:sem\s+troco|nao\s+precisa|nao\s+vou\s+precisar|valor\s+exato|certinho|trocado)\b/.test(norm) || (state === 'COLLECTING_CHANGE' && isNegationWord)) {
      noChangeNeeded = true;
      intents.push('provide_change');
    } else {
      const parsed = parseMoneyCents(rawText);
      if (parsed && parsed >= 100) {
        changeForCents = parsed;
        intents.push('provide_change');
      }
    }
  }

  // 6. Pagamento
  const paymentMethod = detectPaymentMethod(norm);
  if (paymentMethod) {
    intents.push('select_payment');
  }

  // 7. Entrega / Retirada / Endereço / Taxa
  const fulfillmentType = detectFulfillmentType(norm);
  if (fulfillmentType === 'pickup') intents.push('select_pickup');
  if (fulfillmentType === 'delivery') intents.push('select_delivery');

  const { zone: matchedZone, address } = extractDeliveryZoneAndAddress(
    rawText,
    norm,
    knowledge.deliveryZones
  );
  if (address || (matchedZone && (state === 'COLLECTING_ADDRESS' || state === 'SELECTING_DELIVERY' || fulfillmentType === 'delivery'))) {
    intents.push('provide_address');
  }

  if (
    /\b(?:taxa|frete|quanto\s+(?:e|fica|custa)\s+a?\s*entrega|entrega\s+(?:aqui|no\s+bairro|em)|bairros?\s+atendidos?|regioes)\b/.test(
      norm
    )
  ) {
    intents.push('query_delivery_fee');
  }

  // 8. Substituição / Remoção / Alteração de quantidade
  if (/\b(?:troca(?:r)?|substituir|substitui|muda(?:r)?)\b.*\b(?:por|pelo|pela|para|pra)\b/.test(norm)) {
    intents.push('replace_item');
  } else if (
    /\b(?:tira|tirar|remove|remover|retira|retirar|cancela\s+[oa])\b/.test(norm) &&
    !/\bsem\s+/.test(norm)
  ) {
    // Pode ser remoção de produto ("tira a batata", "tira a coca") OU de ingrediente ("tira a cebola")
    // O motor decide olhando se bate com item do carrinho ou ingrediente
    intents.push('remove_item');
  }

  let requestedQuantityChange: number | null = null;
  if (
    /\b(?:na\s+verdade\s+so|so\s+(?:um|uma|dois|duas|\d+)|muda\s+(?:para|pra)\s+|altera\s+(?:para|pra)\s+|quero\s+so\s+(?:um|uma|\d+))\b/.test(
      norm
    )
  ) {
    requestedQuantityChange = parsePortugueseNumber(norm);
    if (requestedQuantityChange !== null) {
      intents.push('update_quantity');
    }
  }

  // 9. Modificações / Adicionais isolados (ex: "pode ser sem cebola?", "sem cebola e com cheddar extra")
  if (/\b(?:sem\s+[a-z]+)\b/.test(norm)) {
    intents.push('remove_ingredient');
  }
  if (/\b(?:adicional|extra|com\s+(?:queijo|cheddar|bacon|molho|borda|catupiry|ovo|calabresa))\b/.test(norm)) {
    intents.push('add_modifier');
  }

  // 10. Carrinho / Subtotal
  if (/\b(?:quanto\s+(?:fica|deu|esta|ta)\s*(?:tudo|o\s+pedido)?|subtotal|valor\s+total|ver\s+(?:o\s+)?(?:carrinho|pedido|sacola)|o\s+que\s+(?:ja\s+)?(?:tem|coloquei|pedi))\b/.test(norm)) {
    intents.push('query_subtotal');
    intents.push('view_cart');
  }

  // 11. Cardápio completo ou categoria específica
  if (/\b(?:cardapio|menu|pdf|catalogo|ver\s+tudo|opcoes\s+do\s+dia|o\s+que\s+voces\s+(?:tem|vendem))\b/.test(norm)) {
    intents.push('request_menu');
  }

  let matchedCategory: { id: string; name: string } | null = null;
  let isPureCategoryRequest = false;
  const stemCat = (w: string) => (w.length >= 4 && w.endsWith('s') ? w.slice(0, -1) : w);
  const msgContentTokens = tokenize(norm, true).filter(
    (t) =>
      ![
        'ver',
        'quais',
        'tem',
        'mostra',
        'mostrar',
        'opcoes',
        'lista',
        'sabor',
        'sabores',
        'gostaria',
        'pedir',
      ].includes(t)
  );

  for (const cat of knowledge.categories) {
    const cNorm = normalizeText(cat.name);
    const cTokens = tokenize(cat.name, true);
    if (cTokens.length === 0) continue;

    const exactOrSingular =
      norm.includes(cNorm) ||
      (cNorm.endsWith('s') && norm.includes(cNorm.slice(0, -1))) ||
      cTokens.every((ct) => msgContentTokens.some((mt) => stemCat(mt) === stemCat(ct)));

    if (exactOrSingular) {
      matchedCategory = { id: cat.id, name: cat.name };
      // Se todos os tokens relevantes da mensagem pertencem ao nome da categoria (ex: "quero uma batata recheada"),
      // o cliente está pedindo a categoria sem sabor definido — mostrar opções da categoria!
      const leftoverTokens = msgContentTokens.filter(
        (mt) => !cTokens.some((ct) => stemCat(mt) === stemCat(ct))
      );
      if (leftoverTokens.length === 0 && msgContentTokens.length > 0) {
        isPureCategoryRequest = true;
      }
      break;
    }
  }
  if (
    matchedCategory &&
    (isPureCategoryRequest ||
      /\b(?:ver|quais|tem|mostra|mostrar|opcoes|lista|quero\s+ver|sabores?)\b/.test(norm))
  ) {
    intents.push('query_category');
  }

  // 12. Recomendação
  if (/\b(?:recomenda|recomendacao|indica|indicacao|sugere|sugestao|mais\s+pedido|mais\s+vendido|carro\s+chefe|o\s+que\s+e\s+bom)\b/.test(norm)) {
    intents.push('request_recommendation');
  }

  // 13. Consulta de preço / disponibilidade
  if (/\b(?:quanto\s+(?:custa|e|esta|ta|sai)|preco\s+d[eo]|valor\s+d[eo])\b/.test(norm)) {
    intents.push('query_price');
  } else if (/^(?:tem|voces\s+tem|ainda\s+tem|esta\s+disponivel)\s+/.test(norm)) {
    intents.push('query_availability');
  }

  // 14. Horários / endereço da loja / informações
  if (/\b(?:horario|que\s+horas\s+(?:abre|fecha)|estao\s+abertos|onde\s+(?:fica|estao)|endereco\s+d[ao]\s+(?:loja|restaurante)|telefone|contato)\b/.test(norm)) {
    intents.push('query_hours_info');
  }

  // 15. FAQs configuradas pelo restaurante
  let matchedFaqAnswer: string | null = null;
  for (const faq of knowledge.settings.faqs) {
    const kws = (faq.keywords || []).map((k) => normalizeText(k)).filter(Boolean);
    const qNorm = normalizeText(faq.question || '');
    if ((kws.length > 0 && kws.some((k) => norm.includes(k))) || (qNorm.length >= 6 && norm.includes(qNorm))) {
      matchedFaqAnswer = faq.answer;
      intents.push('faq_match');
      break;
    }
  }

  // 16. Saudação ou início de novo pedido
  if (
    /^(?:oi|ola|opa|eae|e\s+ai|fala|salve|bom\s+dia|boa\s+tarde|boa\s+noite|ola\s+tudo\s+bem|oi\s+tudo\s+bem)\b/.test(
      norm
    ) ||
    /\b(?:fazer\s+(?:um\s+)?(?:novo|outro)\s+pedido|outro\s+pedido|novo\s+pedido|pedir\s+(?:de\s+novo|novamente)|quero\s+pedir)\b/.test(
      norm
    )
  ) {
    intents.push('greeting');
  }

  // 17. Decidir intenção primária
  const deduped = Array.from(new Set(intents));
  let primaryIntent: IntentType = deduped[0] ?? 'unknown';

  // Prioridade para ações críticas
  const priorityOrder: IntentType[] = [
    'request_human',
    'complaint',
    'confirm_order',
    'cancel_order',
    'query_order_status',
    'replace_item',
    'remove_item',
    'update_quantity',
    'request_menu',
    'query_category',
    'query_subtotal',
    'query_delivery_fee',
    'query_price',
    'query_availability',
    'request_recommendation',
    'provide_change',
    'provide_address',
    'select_pickup',
    'select_delivery',
    'select_payment',
    'add_modifier',
    'remove_ingredient',
    'faq_match',
    'query_hours_info',
    'greeting',
  ];

  for (const p of priorityOrder) {
    if (deduped.includes(p)) {
      primaryIntent = p;
      break;
    }
  }

  // Se em estado de clarificação e não veio comando de saída, priorizar resolução
  if (
    state === 'CLARIFYING_PRODUCT' &&
    memory.pendingClarification &&
    !['request_human', 'cancel_order', 'request_menu'].includes(primaryIntent)
  ) {
    primaryIntent = 'add_item';
  }

  return {
    primaryIntent,
    intents: deduped.length > 0 ? deduped : [primaryIntent],
    confidence: deduped.length > 0 ? 0.88 : 0.4,
    fulfillmentType,
    paymentMethod,
    changeForCents,
    noChangeNeeded,
    matchedZone,
    address,
    matchedCategory,
    matchedFaqAnswer,
    isConfirmationWord,
    isNegationWord,
    requestedQuantityChange,
  };
}
