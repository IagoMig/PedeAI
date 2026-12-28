import type { DbClient } from '../../../db/index.js';
import {
  calculateOrderTotals,
  createPersistedOrder,
  type CalculatedCart,
} from '../../orders/order-engine.js';
import type { DraftCart, DraftCartItem, ProductRecord, RestaurantKnowledge } from './types.js';

export function createEmptyCart(): DraftCart {
  return {
    items: [],
    fulfillmentType: null,
    neighborhood: null,
    address: null,
    paymentMethod: null,
    changeForCents: null,
    needsChange: null,
    couponCode: null,
    awaitingConfirmation: false,
  };
}

export function normalizeDraftCart(raw: Partial<DraftCart> | null | undefined): DraftCart {
  return {
    items: Array.isArray(raw?.items)
      ? raw.items.map((it) => ({
          productId: it.productId,
          productName: it.productName,
          variantId: it.variantId ?? null,
          variantName: it.variantName ?? null,
          quantity: Number(it.quantity) || 1,
          unitPriceCents: Number(it.unitPriceCents) || 0,
          modifierIds: Array.isArray(it.modifierIds) ? it.modifierIds : [],
          modifierNames: Array.isArray(it.modifierNames) ? it.modifierNames : [],
          removedIngredients: Array.isArray(it.removedIngredients) ? it.removedIngredients : [],
          notes: it.notes ?? null,
        }))
      : [],
    fulfillmentType: raw?.fulfillmentType ?? null,
    neighborhood: raw?.neighborhood ?? null,
    address:
      typeof raw?.address === 'string'
        ? { raw: raw.address, street: raw.address, number: 'S/N' }
        : (raw?.address ?? null),
    paymentMethod: raw?.paymentMethod ?? null,
    changeForCents: raw?.changeForCents ?? null,
    needsChange: raw?.needsChange ?? null,
    couponCode: raw?.couponCode ?? null,
    awaitingConfirmation: Boolean(raw?.awaitingConfirmation),
  };
}

export function resolveDefaultRequiredModifiersForProduct(product: ProductRecord): string[] {
  const byGroup = new Map<string, typeof product.modifiers>();
  for (const m of product.modifiers) {
    const arr = byGroup.get(m.groupId) ?? [];
    arr.push(m);
    byGroup.set(m.groupId, arr);
  }
  const picked: string[] = [];
  for (const mods of byGroup.values()) {
    const first = mods[0];
    const needed = first.isRequired ? Math.max(1, first.minSelect) : first.minSelect;
    if (needed <= 0) continue;
    const sorted = [...mods].sort((a, b) => a.priceCents - b.priceCents);
    for (const m of sorted.slice(0, needed)) {
      picked.push(m.id);
    }
  }
  return picked;
}

export function addOrMergeCartItem(
  cart: DraftCart,
  newItem: DraftCartItem,
  options?: { splitUnits?: boolean }
): DraftCart {
  if (options?.splitUnits && newItem.quantity > 1 && newItem.modifierIds.length === 0) {
    const count = Math.min(10, newItem.quantity);
    for (let i = 0; i < count; i++) {
      cart.items.push({
        ...newItem,
        quantity: 1,
        modifierIds: [...newItem.modifierIds],
        modifierNames: [...newItem.modifierNames],
        removedIngredients: [...newItem.removedIngredients],
      });
    }
    cart.awaitingConfirmation = false;
    return cart;
  }

  const modKey = [...newItem.modifierIds].sort().join(',');
  const remKey = [...newItem.removedIngredients].sort().join(',');
  const existing = cart.items.find(
    (it) =>
      it.productId === newItem.productId &&
      (it.variantId ?? null) === (newItem.variantId ?? null) &&
      [...it.modifierIds].sort().join(',') === modKey &&
      [...it.removedIngredients].sort().join(',') === remKey &&
      (it.notes ?? '') === (newItem.notes ?? '')
  );

  if (existing && !options?.splitUnits) {
    existing.quantity = Math.min(20, existing.quantity + newItem.quantity);
  } else {
    cart.items.push({ ...newItem, quantity: Math.min(20, Math.max(1, newItem.quantity)) });
  }
  cart.awaitingConfirmation = false;
  return cart;
}

export function isPaymentMethodAllowed(
  method: NonNullable<DraftCart['paymentMethod']>,
  knowledge: RestaurantKnowledge
): boolean {
  const ap = knowledge.acceptedPayments;
  if (!ap || Object.keys(ap).length === 0) return true;
  if (method === 'pix') return ap.pix !== false;
  if (method === 'cash') return ap.cash !== false;
  if (method === 'credit_card') return ap.credit_on_delivery !== false;
  if (method === 'debit_card') return ap.debit_on_delivery !== false;
  if (method === 'online') return ap.online === true;
  return true;
}

export async function calculateCartOnBackend(
  tx: DbClient,
  tenantId: string,
  cart: DraftCart,
  customerPhone: string,
  knowledge: RestaurantKnowledge
): Promise<CalculatedCart> {
  const productMap = new Map(knowledge.products.map((p) => [p.id, p]));

  const items = cart.items.map((it) => {
    const prod = productMap.get(it.productId);
    const modIds = [...it.modifierIds];
    if (prod) {
      // Garantir que grupos obrigatórios não fiquem vazios se cliente não escolheu
      const requiredDefaults = resolveDefaultRequiredModifiersForProduct(prod);
      for (const defId of requiredDefaults) {
        const defMod = prod.modifiers.find((m) => m.id === defId);
        if (!defMod) continue;
        const alreadyInGroup = modIds.some((id) =>
          prod.modifiers.some((m) => m.id === id && m.groupId === defMod.groupId)
        );
        if (!alreadyInGroup) modIds.push(defId);
      }
    }

    const noteParts: string[] = [];
    if (it.removedIngredients.length > 0) {
      noteParts.push(`Sem ${it.removedIngredients.join(', ')}`);
    }
    if (it.notes && !noteParts.includes(it.notes)) {
      noteParts.push(it.notes);
    }

    return {
      productId: it.productId,
      variantId: it.variantId ?? null,
      quantity: it.quantity,
      modifierIds: modIds,
      notes: noteParts.length > 0 ? noteParts.join(' | ') : undefined,
    };
  });

  // Se fulfillment ainda não foi definido, calcular subtotal como pickup para não falhar na validação de bairro/km
  const hasDeliveryDest = Boolean(cart.neighborhood || cart.address?.street || cart.address?.postalCode);
  const effectiveFulfillment =
    cart.fulfillmentType === 'delivery' && hasDeliveryDest ? 'delivery' : 'pickup';

  return calculateOrderTotals(tx, {
    tenantId,
    items,
    fulfillmentType: effectiveFulfillment,
    channel: 'whatsapp_ai',
    neighborhood: effectiveFulfillment === 'delivery' ? cart.neighborhood : null,
    deliveryAddress:
      effectiveFulfillment === 'delivery'
        ? {
            postalCode: cart.address?.postalCode ?? null,
            street: cart.address?.street ?? null,
            number: cart.address?.number ?? null,
            neighborhood: cart.address?.neighborhood || cart.neighborhood || null,
            city: knowledge.city,
            state: knowledge.state,
          }
        : null,
    couponCode: cart.couponCode,
    customerPhone,
  });
}

export async function persistConfirmedWhatsAppOrder(
  tx: DbClient,
  params: {
    tenantId: string;
    conversationId: string;
    confirmationToken: string;
    customerName: string;
    customerPhone: string;
    cart: DraftCart;
    knowledge: RestaurantKnowledge;
  }
) {
  const productMap = new Map(params.knowledge.products.map((p) => [p.id, p]));

  const items = params.cart.items.map((it) => {
    const prod = productMap.get(it.productId);
    const modIds = [...it.modifierIds];
    if (prod) {
      const requiredDefaults = resolveDefaultRequiredModifiersForProduct(prod);
      for (const defId of requiredDefaults) {
        const defMod = prod.modifiers.find((m) => m.id === defId);
        if (!defMod) continue;
        const alreadyInGroup = modIds.some((id) =>
          prod.modifiers.some((m) => m.id === id && m.groupId === defMod.groupId)
        );
        if (!alreadyInGroup) modIds.push(defId);
      }
    }
    const noteParts: string[] = [];
    if (it.removedIngredients.length > 0) {
      noteParts.push(`Sem ${it.removedIngredients.join(', ')}`);
    }
    if (it.notes && !noteParts.includes(it.notes)) {
      noteParts.push(it.notes);
    }
    return {
      productId: it.productId,
      variantId: it.variantId ?? null,
      quantity: it.quantity,
      modifierIds: modIds,
      notes: noteParts.length > 0 ? noteParts.join(' | ') : undefined,
    };
  });

  const fulfillmentType = params.cart.fulfillmentType ?? 'pickup';
  const deliveryAddress =
    fulfillmentType === 'delivery' && params.cart.address
      ? {
          street: params.cart.address.street || params.cart.address.raw,
          number: params.cart.address.number || 'S/N',
          complement: params.cart.address.complement || null,
          referencePoint: params.cart.address.referencePoint || null,
          postalCode: params.cart.address.postalCode || null,
          raw: params.cart.address.raw,
        }
      : null;

  return createPersistedOrder(tx, {
    tenantId: params.tenantId,
    items,
    fulfillmentType,
    channel: 'whatsapp_ai',
    neighborhood: fulfillmentType === 'delivery' ? params.cart.neighborhood : null,
    customerName: params.customerName || 'Cliente WhatsApp',
    customerPhone: params.customerPhone,
    deliveryAddress,
    paymentMethod: params.cart.paymentMethod || 'pix',
    changeForCents: params.cart.paymentMethod === 'cash' ? params.cart.changeForCents : null,
    couponCode: params.cart.couponCode,
    notes: `Origem: WhatsApp (Conversa ${params.conversationId.slice(0, 8)})`,
    idempotencyKey: `wa-confirm:${params.conversationId}:${params.confirmationToken}`,
  });
}
