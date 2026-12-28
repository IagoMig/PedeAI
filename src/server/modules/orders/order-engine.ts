import crypto from 'node:crypto';
import type { DbClient } from '../../db/index.js';
import { eventBus } from '../../lib/events.js';
import { logger } from '../../lib/logger.js';
import { normalizePhone } from '../../../shared/utils.js';
import { calculateKmDeliveryFee, extractDeliveryKmConfig } from '../delivery/km-pricing.js';

export interface OrderItemInput {
  productId: string;
  variantId?: string | null;
  quantity: number;
  modifierIds?: string[];
  notes?: string;
}

export interface OrderCalculationInput {
  tenantId: string;
  items: OrderItemInput[];
  fulfillmentType: 'delivery' | 'pickup' | 'dine_in' | 'counter';
  channel:
    | 'online_store'
    | 'whatsapp_ai'
    | 'whatsapp_human'
    | 'phone'
    | 'counter'
    | 'pos'
    | 'table'
    | 'qr_code'
    | 'manual'
    | 'marketplace';
  neighborhood?: string | null;
  deliveryAddress?: {
    postalCode?: string | null;
    street?: string | null;
    number?: string | null;
    neighborhood?: string | null;
    city?: string | null;
    state?: string | null;
  } | null;
  couponCode?: string | null;
  customerPhone?: string | null;
  manualDiscountCents?: number;
}

export interface PricedOrderItem {
  productId: string;
  productName: string;
  variantId: string | null;
  variantName: string | null;
  kitchenStationId: string | null;
  quantity: number;
  unitPriceCents: number;
  modifiersTotalCents: number;
  lineTotalCents: number;
  notes: string | null;
  modifiers: Array<{
    modifierId: string;
    groupName: string;
    modifierName: string;
    quantity: number;
    priceCents: number;
  }>;
  categoryId: string | null;
}

export interface CalculatedCart {
  items: PricedOrderItem[];
  subtotalCents: number;
  discountCents: number;
  deliveryFeeCents: number;
  packagingFeeCents: number;
  serviceFeeCents: number;
  totalCents: number;
  appliedCoupon: { id: string; code: string; discountType: string; discountCents: number } | null;
  estimatedMinutes: number;
  distanceKm?: number;
  billedKm?: number;
  warnings: string[];
}

export async function calculateOrderTotals(
  tx: DbClient,
  input: OrderCalculationInput
): Promise<CalculatedCart> {
  if (!input.items || input.items.length === 0) {
    throw new HttpError(400, 'Adicione pelo menos um item ao pedido.');
  }

  const restRes = await tx.query<{
    packaging_fee_cents: number;
    service_fee_bps: number;
    prep_time_minutes: number;
    settings: Record<string, unknown> | null;
    city: string | null;
    state: string | null;
  }>(
    `SELECT packaging_fee_cents, service_fee_bps, prep_time_minutes, settings, city, state
       FROM public.restaurants
      WHERE id = $1 LIMIT 1`,
    [input.tenantId]
  );
  const rest = restRes.rows[0];
  if (!rest) {
    throw new HttpError(404, 'Restaurante não encontrado.');
  }

  const pricedItems: PricedOrderItem[] = [];
  let subtotalCents = 0;

  for (const item of input.items) {
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99) {
      throw new HttpError(400, 'Quantidade inválida.');
    }

    const prodRes = await tx.query<{
      id: string;
      name: string;
      price_cents: number;
      availability_status: string;
      category_id: string | null;
      kitchen_station_id: string | null;
      available_channels: string[];
    }>(
      `SELECT id, name, price_cents, availability_status, category_id, kitchen_station_id, available_channels
         FROM public.products
        WHERE id = $1 AND tenant_id = $2
        LIMIT 1`,
      [item.productId, input.tenantId]
    );
    const prod = prodRes.rows[0];
    if (!prod) {
      throw new HttpError(400, 'Um dos produtos selecionados não existe neste restaurante.');
    }
    if (prod.availability_status !== 'active') {
      throw new HttpError(400, `O produto "${prod.name}" está indisponível no momento.`);
    }

    let unitPriceCents = prod.price_cents;
    let variantId: string | null = null;
    let variantName: string | null = null;

    if (item.variantId) {
      const varRes = await tx.query<{ id: string; name: string; price_cents: number; is_active: boolean }>(
        `SELECT id, name, price_cents, is_active
           FROM public.product_variants
          WHERE id = $1 AND product_id = $2 AND tenant_id = $3
          LIMIT 1`,
        [item.variantId, prod.id, input.tenantId]
      );
      const variant = varRes.rows[0];
      if (!variant || !variant.is_active) {
        throw new HttpError(400, `Variação inválida para "${prod.name}".`);
      }
      variantId = variant.id;
      variantName = variant.name;
      unitPriceCents = variant.price_cents;
    }

    // Carregar grupos de adicionais vinculados ao produto para validar obrigatoriedade/min/max
    const grpRes = await tx.query<{
      id: string;
      name: string;
      is_required: boolean;
      min_select: number;
      max_select: number;
    }>(
      `SELECT mg.id, mg.name, mg.is_required, mg.min_select, mg.max_select
         FROM public.product_modifier_groups pmg
         JOIN public.modifier_groups mg ON mg.id = pmg.modifier_group_id
        WHERE pmg.product_id = $1 AND pmg.tenant_id = $2`,
      [prod.id, input.tenantId]
    );

    const requestedModIds = item.modifierIds ?? [];
    const selectedMods: PricedOrderItem['modifiers'] = [];
    const countByGroup = new Map<string, number>();

    if (requestedModIds.length > 0) {
      const modsRes = await tx.query<{
        id: string;
        group_id: string;
        group_name: string;
        name: string;
        price_cents: number;
        is_active: boolean;
      }>(
        `SELECT m.id, m.group_id, mg.name AS group_name, m.name, m.price_cents, m.is_active
           FROM public.modifiers m
           JOIN public.modifier_groups mg ON mg.id = m.group_id
          WHERE m.id = ANY($1::uuid[]) AND m.tenant_id = $2`,
        [requestedModIds, input.tenantId]
      );
      const modMap = new Map(modsRes.rows.map((m) => [m.id, m]));
      for (const modId of requestedModIds) {
        const mod = modMap.get(modId);
        if (!mod || !mod.is_active) {
          throw new HttpError(400, `Adicional inválido para "${prod.name}".`);
        }
        selectedMods.push({
          modifierId: mod.id,
          groupName: mod.group_name,
          modifierName: mod.name,
          quantity: 1,
          priceCents: mod.price_cents,
        });
        countByGroup.set(mod.group_id, (countByGroup.get(mod.group_id) ?? 0) + 1);
      }
    }

    for (const grp of grpRes.rows) {
      const selectedCount = countByGroup.get(grp.id) ?? 0;
      const minRequired = grp.is_required ? Math.max(1, grp.min_select) : grp.min_select;
      if (selectedCount < minRequired) {
        throw new HttpError(
          400,
          `Selecione pelo menos ${minRequired} opção(ões) em "${grp.name}" para "${prod.name}".`
        );
      }
      if (selectedCount > grp.max_select) {
        throw new HttpError(
          400,
          `Selecione no máximo ${grp.max_select} opção(ões) em "${grp.name}" para "${prod.name}".`
        );
      }
    }

    const modifiersTotalCents = selectedMods.reduce((sum, m) => sum + m.priceCents * m.quantity, 0);
    const lineTotalCents = (unitPriceCents + modifiersTotalCents) * item.quantity;
    subtotalCents += lineTotalCents;

    pricedItems.push({
      productId: prod.id,
      productName: prod.name,
      variantId,
      variantName,
      kitchenStationId: prod.kitchen_station_id,
      quantity: item.quantity,
      unitPriceCents,
      modifiersTotalCents,
      lineTotalCents,
      notes: item.notes?.trim() || null,
      modifiers: selectedMods,
      categoryId: prod.category_id,
    });
  }

  // Verificar promoções automáticas ativas por produto/categoria
  const promosRes = await tx.query<{
    promo_type: string;
    target_product_id: string | null;
    target_category_id: string | null;
    discount_bps: number;
    valid_weekdays: number[];
    valid_time_start: string | null;
    valid_time_end: string | null;
    eligible_channels: string[];
  }>(
    `SELECT promo_type, target_product_id, target_category_id, discount_bps,
            valid_weekdays, valid_time_start, valid_time_end, eligible_channels
       FROM public.promotions
      WHERE tenant_id = $1 AND is_active = true`,
    [input.tenantId]
  );

  const now = new Date();
  const weekday = now.getDay();
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  let promoDiscountCents = 0;
  for (const promo of promosRes.rows) {
    if (!promo.eligible_channels.includes(input.channel)) continue;
    if (!promo.valid_weekdays.includes(weekday)) continue;
    if (promo.valid_time_start && hhmm < promo.valid_time_start) continue;
    if (promo.valid_time_end && hhmm > promo.valid_time_end) continue;
    if (promo.discount_bps <= 0) continue;

    for (const item of pricedItems) {
      if (
        (promo.target_product_id && promo.target_product_id === item.productId) ||
        (promo.target_category_id && promo.target_category_id === item.categoryId) ||
        (!promo.target_product_id && !promo.target_category_id && promo.promo_type === 'happy_hour')
      ) {
        promoDiscountCents += Math.floor((item.lineTotalCents * promo.discount_bps) / 10000);
      }
    }
  }

  // Calcular taxa de entrega: por KM (se ativado na loja) ou por bairro
  let deliveryFeeCents = 0;
  let estimatedMinutes = rest.prep_time_minutes;
  let distanceKm: number | undefined;
  let billedKm: number | undefined;
  const warnings: string[] = [];

  if (input.fulfillmentType === 'delivery') {
    const kmConfig = extractDeliveryKmConfig(rest.settings);
    if (kmConfig) {
      const dest = {
        postalCode: input.deliveryAddress?.postalCode ?? null,
        street: input.deliveryAddress?.street ?? null,
        number: input.deliveryAddress?.number ?? null,
        neighborhood: input.deliveryAddress?.neighborhood || input.neighborhood || null,
        city: input.deliveryAddress?.city || rest.city || null,
        state: input.deliveryAddress?.state || rest.state || 'SP',
      };
      if (!dest.postalCode && !dest.street && !dest.neighborhood) {
        throw new HttpError(400, 'Informe seu endereço completo (rua, número e bairro) para calcular a taxa de entrega.');
      }
      const kmEst = await calculateKmDeliveryFee(kmConfig, dest);
      if (!kmEst.deliverable) {
        throw new HttpError(400, kmEst.reason || 'Endereço fora da área de entrega.');
      }
      deliveryFeeCents = kmEst.feeCents;
      distanceKm = kmEst.distanceKm;
      billedKm = kmEst.billedKm;
    } else {
      if (!input.neighborhood || !input.neighborhood.trim()) {
        throw new HttpError(400, 'Informe o bairro para entrega.');
      }
      const zoneRes = await tx.query<{
        fee_cents: number;
        min_order_cents: number;
        estimated_minutes: number;
        is_active: boolean;
      }>(
        `SELECT fee_cents, min_order_cents, estimated_minutes, is_active
           FROM public.delivery_zones
          WHERE tenant_id = $1 AND lower(neighborhood) = lower($2)
          LIMIT 1`,
        [input.tenantId, input.neighborhood.trim()]
      );
      const zone = zoneRes.rows[0];
      if (!zone || !zone.is_active) {
        throw new HttpError(400, `Ainda não realizamos entregas no bairro "${input.neighborhood}".`);
      }
      if (subtotalCents < zone.min_order_cents) {
        throw new HttpError(
          400,
          `Pedido mínimo para ${input.neighborhood} é R$ ${(zone.min_order_cents / 100).toFixed(2).replace('.', ',')}.`
        );
      }
      deliveryFeeCents = zone.fee_cents;
      estimatedMinutes = Math.max(rest.prep_time_minutes, zone.estimated_minutes);
    }
  }

  // Validar cupom no backend
  let appliedCoupon: CalculatedCart['appliedCoupon'] = null;
  let couponDiscountCents = 0;

  if (input.couponCode && input.couponCode.trim()) {
    const code = input.couponCode.trim().toUpperCase();
    const couponRes = await tx.query<{
      id: string;
      code: string;
      discount_type: string;
      discount_value: number;
      max_discount_cents: number | null;
      min_order_cents: number;
      starts_at: string | null;
      ends_at: string | null;
      valid_weekdays: number[];
      valid_time_start: string | null;
      valid_time_end: string | null;
      global_limit: number | null;
      per_customer_limit: number | null;
      usage_count: number;
      eligible_product_ids: string[];
      eligible_category_ids: string[];
      eligible_channels: string[];
      first_order_only: boolean;
      is_active: boolean;
    }>(
      `SELECT * FROM public.coupons WHERE tenant_id = $1 AND upper(code) = $2 LIMIT 1`,
      [input.tenantId, code]
    );
    const coupon = couponRes.rows[0];
    if (!coupon || !coupon.is_active) {
      throw new HttpError(400, 'Cupom inválido ou inativo.');
    }
    if (coupon.starts_at && new Date(coupon.starts_at) > now) {
      throw new HttpError(400, 'Este cupom ainda não está vigente.');
    }
    if (coupon.ends_at && new Date(coupon.ends_at) < now) {
      throw new HttpError(400, 'Este cupom está expirado.');
    }
    if (!coupon.valid_weekdays.includes(weekday)) {
      throw new HttpError(400, 'Este cupom não é válido para o dia de hoje.');
    }
    if (coupon.valid_time_start && hhmm < coupon.valid_time_start) {
      throw new HttpError(400, `Cupom válido a partir de ${coupon.valid_time_start}.`);
    }
    if (coupon.valid_time_end && hhmm > coupon.valid_time_end) {
      throw new HttpError(400, `Cupom válido até ${coupon.valid_time_end}.`);
    }
    if (!coupon.eligible_channels.includes(input.channel)) {
      throw new HttpError(400, 'Este cupom não é válido para este canal de pedido.');
    }
    if (subtotalCents < coupon.min_order_cents) {
      throw new HttpError(
        400,
        `Valor mínimo para o cupom ${coupon.code}: R$ ${(coupon.min_order_cents / 100).toFixed(2).replace('.', ',')}.`
      );
    }
    if (coupon.global_limit !== null && coupon.usage_count >= coupon.global_limit) {
      throw new HttpError(400, 'Este cupom atingiu o limite máximo de utilizações.');
    }

    // Checagem por cliente (primeira compra / limite por cliente)
    if (input.customerPhone && (coupon.first_order_only || coupon.per_customer_limit)) {
      const phone = normalizePhone(input.customerPhone);
      const custRes = await tx.query<{ id: string; order_count: number }>(
        `SELECT id, order_count FROM public.customers WHERE tenant_id = $1 AND phone = $2 LIMIT 1`,
        [input.tenantId, phone]
      );
      const cust = custRes.rows[0];
      if (coupon.first_order_only && cust && cust.order_count > 0) {
        throw new HttpError(400, 'Este cupom é exclusivo para a primeira compra.');
      }
      if (cust && coupon.per_customer_limit !== null) {
        const useRes = await tx.query<{ cnt: string }>(
          `SELECT count(*)::text AS cnt FROM public.coupon_redemptions
            WHERE coupon_id = $1 AND customer_id = $2`,
          [coupon.id, cust.id]
        );
        if (Number(useRes.rows[0]?.cnt ?? 0) >= coupon.per_customer_limit) {
          throw new HttpError(400, 'Você já atingiu o limite de uso deste cupom.');
        }
      }
    }

    // Base elegível por produto/categoria
    let eligibleBase = subtotalCents;
    if (coupon.eligible_product_ids.length > 0 || coupon.eligible_category_ids.length > 0) {
      eligibleBase = pricedItems
        .filter(
          (i) =>
            (coupon.eligible_product_ids.length > 0 && coupon.eligible_product_ids.includes(i.productId)) ||
            (coupon.eligible_category_ids.length > 0 &&
              i.categoryId !== null &&
              coupon.eligible_category_ids.includes(i.categoryId))
        )
        .reduce((sum, i) => sum + i.lineTotalCents, 0);
      if (eligibleBase <= 0) {
        throw new HttpError(400, 'Nenhum item do carrinho é elegível para este cupom.');
      }
    }

    if (coupon.discount_type === 'percent') {
      couponDiscountCents = Math.floor((eligibleBase * coupon.discount_value) / 100);
    } else if (coupon.discount_type === 'fixed' || coupon.discount_type === 'combo') {
      couponDiscountCents = Math.min(eligibleBase, coupon.discount_value);
    } else if (coupon.discount_type === 'free_delivery') {
      couponDiscountCents = deliveryFeeCents;
    } else if (coupon.discount_type === 'free_item') {
      couponDiscountCents = Math.min(eligibleBase, coupon.discount_value);
    }

    if (coupon.max_discount_cents !== null && coupon.discount_type !== 'free_delivery') {
      couponDiscountCents = Math.min(couponDiscountCents, coupon.max_discount_cents);
    }

    appliedCoupon = {
      id: coupon.id,
      code: coupon.code,
      discountType: coupon.discount_type,
      discountCents: couponDiscountCents,
    };
  }

  const manualDiscountCents = Math.max(0, Math.min(subtotalCents, Math.floor(input.manualDiscountCents ?? 0)));
  const totalDiscountCents = Math.min(subtotalCents + deliveryFeeCents, promoDiscountCents + couponDiscountCents + manualDiscountCents);

  const packagingFeeCents =
    input.fulfillmentType === 'delivery' || input.fulfillmentType === 'pickup'
      ? rest.packaging_fee_cents
      : 0;
  const serviceFeeCents =
    input.fulfillmentType === 'dine_in' && rest.service_fee_bps > 0
      ? Math.floor((Math.max(0, subtotalCents - totalDiscountCents) * rest.service_fee_bps) / 10000)
      : 0;

  const totalCents = Math.max(
    0,
    subtotalCents + deliveryFeeCents + packagingFeeCents + serviceFeeCents - totalDiscountCents
  );

  return {
    items: pricedItems,
    subtotalCents,
    discountCents: totalDiscountCents,
    deliveryFeeCents,
    packagingFeeCents,
    serviceFeeCents,
    totalCents,
    appliedCoupon,
    estimatedMinutes,
    distanceKm,
    billedKm,
    warnings,
  };
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface CreateOrderInput extends OrderCalculationInput {
  idempotencyKey?: string;
  customerName: string;
  customerPhone?: string | null;
  customerEmail?: string | null;
  deliveryAddress?: Record<string, unknown> | null;
  paymentMethod: string;
  changeForCents?: number | null;
  scheduledFor?: string | null;
  notes?: string | null;
  tableId?: string | null;
  tableSessionId?: string | null;
  tabId?: string | null;
  roundNumber?: number;
  createdBy?: string | null;
  marketingOptIn?: boolean;
  cashSessionId?: string | null;
}

export async function createPersistedOrder(tx: DbClient, input: CreateOrderInput) {
  // Idempotência: evita pedidos duplicados em cliques duplos ou retries de rede/webhook
  if (input.idempotencyKey) {
    const existing = await tx.query<{
      id: string;
      order_number: number;
      tracking_token: string;
      total_cents: number;
      status: string;
    }>(
      `SELECT id, order_number, tracking_token, total_cents, status
         FROM public.orders
        WHERE tenant_id = $1 AND idempotency_key = $2
        LIMIT 1`,
      [input.tenantId, input.idempotencyKey]
    );
    if (existing.rows[0]) {
      return { order: existing.rows[0], deduplicated: true };
    }
  }

  const calc = await calculateOrderTotals(tx, input);

  // Upsert cliente (opcional para balcão/PDV sem telefone)
  let customerId: string | null = null;
  const cleanPhone = input.customerPhone ? normalizePhone(input.customerPhone) : '';
  if (cleanPhone.length >= 8) {
    const custRes = await tx.query<{ id: string }>(
      `INSERT INTO public.customers (tenant_id, name, phone, email, order_count, total_spent_cents, last_order_at, marketing_opt_in)
       VALUES ($1, $2, $3, $4, 1, $5, now(), $6)
       ON CONFLICT (tenant_id, phone) DO UPDATE
         SET name = EXCLUDED.name,
             email = COALESCE(EXCLUDED.email, public.customers.email),
             order_count = public.customers.order_count + 1,
             total_spent_cents = public.customers.total_spent_cents + EXCLUDED.total_spent_cents,
             last_order_at = now(),
             marketing_opt_in = public.customers.marketing_opt_in OR EXCLUDED.marketing_opt_in,
             updated_at = now()
       RETURNING id`,
      [
        input.tenantId,
        input.customerName.trim(),
        cleanPhone,
        input.customerEmail?.trim() || null,
        calc.totalCents,
        Boolean(input.marketingOptIn),
      ]
    );
    customerId = custRes.rows[0].id;

    if (input.marketingOptIn) {
      await tx.query(
        `INSERT INTO public.consent_records (tenant_id, customer_id, purpose, granted, legal_basis, source)
         VALUES ($1, $2, 'marketing_whatsapp', true, 'consent', $3)`,
        [input.tenantId, customerId, input.channel]
      );
    }

    if (input.deliveryAddress && input.deliveryAddress.street && input.neighborhood) {
      await tx.query(
        `INSERT INTO public.customer_addresses (tenant_id, customer_id, street, number, complement, neighborhood, city, state, postal_code, reference_point)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          input.tenantId,
          customerId,
          String(input.deliveryAddress.street),
          String(input.deliveryAddress.number || 'S/N'),
          input.deliveryAddress.complement ? String(input.deliveryAddress.complement) : null,
          input.neighborhood,
          input.deliveryAddress.city ? String(input.deliveryAddress.city) : null,
          input.deliveryAddress.state ? String(input.deliveryAddress.state) : null,
          input.deliveryAddress.postalCode ? String(input.deliveryAddress.postalCode) : null,
          input.deliveryAddress.referencePoint ? String(input.deliveryAddress.referencePoint) : null,
        ]
      );
    }
  }

  // Próximo número sequencial do pedido para este tenant
  const seqRes = await tx.query<{ next_num: number }>(
    `SELECT COALESCE(MAX(order_number), 100) + 1 AS next_num
       FROM public.orders
      WHERE tenant_id = $1`,
    [input.tenantId]
  );
  const orderNumber = Number(seqRes.rows[0].next_num);
  const trackingToken = crypto.randomBytes(12).toString('base64url');

  // Honestidade de pagamentos online: sem credenciais reais nunca marca como pago
  const hasLivePaymentCreds = Boolean(
    process.env.STRIPE_SECRET_KEY || process.env.MERCADOPAGO_ACCESS_TOKEN || process.env.ASAAS_API_KEY
  );
  let paymentStatus: string = 'on_delivery';
  if (input.paymentMethod === 'online') {
    paymentStatus = hasLivePaymentCreds ? 'pending' : 'sandbox_pending';
  } else if (input.channel === 'pos' || input.channel === 'counter') {
    paymentStatus = 'paid';
  } else if (input.paymentMethod === 'pix' && input.fulfillmentType === 'delivery') {
    paymentStatus = 'pending';
  }

  const orderRes = await tx.query<{
    id: string;
    order_number: number;
    tracking_token: string;
    total_cents: number;
    status: string;
    created_at: string;
  }>(
    `INSERT INTO public.orders (
       tenant_id, order_number, idempotency_key, tracking_token,
       customer_id, customer_name, customer_phone,
       table_id, table_session_id, tab_id, round_number,
       channel, fulfillment_type, status, scheduled_for,
       delivery_address, neighborhood,
       subtotal_cents, discount_cents, delivery_fee_cents, packaging_fee_cents, service_fee_cents, total_cents,
       coupon_code, payment_method, payment_status, change_for_cents, notes, created_by
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'confirmed',$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28
     ) RETURNING id, order_number, tracking_token, total_cents, status, created_at`,
    [
      input.tenantId,
      orderNumber,
      input.idempotencyKey || null,
      trackingToken,
      customerId,
      input.customerName.trim(),
      cleanPhone || null,
      input.tableId || null,
      input.tableSessionId || null,
      input.tabId || null,
      input.roundNumber ?? 1,
      input.channel,
      input.fulfillmentType,
      input.scheduledFor || null,
      input.deliveryAddress ? JSON.stringify(input.deliveryAddress) : null,
      input.neighborhood || null,
      calc.subtotalCents,
      calc.discountCents,
      calc.deliveryFeeCents,
      calc.packagingFeeCents,
      calc.serviceFeeCents,
      calc.totalCents,
      calc.appliedCoupon?.code ?? null,
      input.paymentMethod,
      paymentStatus,
      input.changeForCents ?? null,
      input.notes?.trim() || null,
      input.createdBy || null,
    ]
  );
  const order = orderRes.rows[0];

  // Inserir itens e adicionais + agrupar para KDS por setor
  const itemsByStation = new Map<string, Array<{ name: string; quantity: number; notes: string | null; modifiers: string[] }>>();
  const defaultStationRes = await tx.query<{ id: string; name: string }>(
    `SELECT id, name FROM public.kitchen_stations WHERE tenant_id = $1 ORDER BY sort_order ASC LIMIT 1`,
    [input.tenantId]
  );
  const defaultStationId = defaultStationRes.rows[0]?.id ?? null;
  const stationNamesRes = await tx.query<{ id: string; name: string }>(
    `SELECT id, name FROM public.kitchen_stations WHERE tenant_id = $1`,
    [input.tenantId]
  );
  const stationNameMap = new Map(stationNamesRes.rows.map((s) => [s.id, s.name]));

  for (const item of calc.items) {
    const oiRes = await tx.query<{ id: string }>(
      `INSERT INTO public.order_items (
         tenant_id, order_id, product_id, variant_id, kitchen_station_id,
         product_name, variant_name, quantity, unit_price_cents, modifiers_total_cents, line_total_cents, notes
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING id`,
      [
        input.tenantId,
        order.id,
        item.productId,
        item.variantId,
        item.kitchenStationId || defaultStationId,
        item.productName,
        item.variantName,
        item.quantity,
        item.unitPriceCents,
        item.modifiersTotalCents,
        item.lineTotalCents,
        item.notes,
      ]
    );
    const orderItemId = oiRes.rows[0].id;

    for (const mod of item.modifiers) {
      await tx.query(
        `INSERT INTO public.order_item_modifiers (tenant_id, order_item_id, modifier_id, group_name, modifier_name, quantity, price_cents)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [input.tenantId, orderItemId, mod.modifierId, mod.groupName, mod.modifierName, mod.quantity, mod.priceCents]
      );
    }

    // Se pedido está vinculado a uma comanda (tab), lançar itens na comanda
    if (input.tabId) {
      await tx.query(
        `INSERT INTO public.tab_items (tenant_id, tab_id, order_id, product_id, product_name, quantity, unit_price_cents, line_total_cents, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          input.tenantId,
          input.tabId,
          order.id,
          item.productId,
          item.variantName ? `${item.productName} (${item.variantName})` : item.productName,
          item.quantity,
          item.unitPriceCents + item.modifiersTotalCents,
          item.lineTotalCents,
          item.notes,
        ]
      );
    }

    const sid = item.kitchenStationId || defaultStationId || 'default';
    const list = itemsByStation.get(sid) ?? [];
    list.push({
      name: item.variantName ? `${item.productName} (${item.variantName})` : item.productName,
      quantity: item.quantity,
      notes: item.notes,
      modifiers: item.modifiers.map((m) => m.modifierName),
    });
    itemsByStation.set(sid, list);

    // Baixa automática de estoque de produto e ficha técnica (ingredientes)
    await deductInventoryForItem(tx, input.tenantId, order.id, item.productId, item.quantity);
  }

  if (input.tabId) {
    await tx.query(
      `UPDATE public.tabs
          SET total_cents = (
            SELECT COALESCE(SUM(line_total_cents), 0) FROM public.tab_items
             WHERE tab_id = $1 AND removed_at IS NULL
          )
        WHERE id = $1 AND tenant_id = $2`,
      [input.tabId, input.tenantId]
    );
  }

  // Registrar uso de cupom com proteção de concorrência
  if (calc.appliedCoupon) {
    await tx.query(
      `UPDATE public.coupons
          SET usage_count = usage_count + 1, updated_at = now()
        WHERE id = $1 AND tenant_id = $2`,
      [calc.appliedCoupon.id, input.tenantId]
    );
    await tx.query(
      `INSERT INTO public.coupon_redemptions (tenant_id, coupon_id, order_id, customer_id, discount_applied_cents)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (coupon_id, order_id) DO NOTHING`,
      [input.tenantId, calc.appliedCoupon.id, order.id, customerId, calc.appliedCoupon.discountCents]
    );
  }

  // Acúmulo de pontos de fidelidade e cashback (se configurado)
  if (customerId) {
    const restSettings = await tx.query<{ settings: { loyalty_points_per_real?: number; cashback_bps?: number } }>(
      `SELECT settings FROM public.restaurants WHERE id = $1 LIMIT 1`,
      [input.tenantId]
    );
    const ptsRate = Number(restSettings.rows[0]?.settings?.loyalty_points_per_real ?? 0);
    const cbBps = Number(restSettings.rows[0]?.settings?.cashback_bps ?? 0);
    const earnedPts = ptsRate > 0 ? Math.floor((calc.totalCents / 100) * ptsRate) : 0;
    const earnedCashback = cbBps > 0 ? Math.floor((calc.totalCents * cbBps) / 10000) : 0;

    if (earnedPts > 0 || earnedCashback > 0) {
      const acctRes = await tx.query<{ id: string }>(
        `INSERT INTO public.loyalty_accounts (tenant_id, customer_id, points_balance, cashback_balance_cents)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (customer_id) DO UPDATE
           SET points_balance = public.loyalty_accounts.points_balance + EXCLUDED.points_balance,
               cashback_balance_cents = public.loyalty_accounts.cashback_balance_cents + EXCLUDED.cashback_balance_cents,
               updated_at = now()
         RETURNING id`,
        [input.tenantId, customerId, earnedPts, earnedCashback]
      );
      await tx.query(
        `INSERT INTO public.loyalty_ledger (tenant_id, account_id, order_id, entry_type, points_delta, cashback_delta_cents, description)
         VALUES ($1,$2,$3,'earn',$4,$5,$6)`,
        [input.tenantId, acctRes.rows[0].id, order.id, earnedPts, earnedCashback, `Pedido #${orderNumber}`]
      );
    }
  }

  // Criar tickets no KDS automaticamente por setor
  for (const [sid, stationItems] of itemsByStation.entries()) {
    const isUuid = sid !== 'default';
    await tx.query(
      `INSERT INTO public.kitchen_tickets (tenant_id, order_id, station_id, station_name, status, items_snapshot)
       VALUES ($1,$2,$3,$4,'new',$5)`,
      [
        input.tenantId,
        order.id,
        isUuid ? sid : null,
        (isUuid ? stationNameMap.get(sid) : null) || 'Cozinha',
        JSON.stringify(stationItems),
      ]
    );
  }

  // Evento de criação/confirmação
  await tx.query(
    `INSERT INTO public.order_events (tenant_id, order_id, event_type, actor_user_id, payload)
     VALUES ($1,$2,'order.confirmed',$3,$4)`,
    [
      input.tenantId,
      order.id,
      input.createdBy || null,
      JSON.stringify({ channel: input.channel, totalCents: calc.totalCents }),
    ]
  );

  // Notificação centralizada no painel
  await tx.query(
    `INSERT INTO public.notifications (tenant_id, type, title, body, severity, link_url, metadata)
     VALUES ($1,'order.new',$2,$3,'info',$4,$5)`,
    [
      input.tenantId,
      `Novo pedido #${orderNumber}`,
      `${input.customerName} — R$ ${(calc.totalCents / 100).toFixed(2).replace('.', ',')}`,
      `/app/pedidos`,
      JSON.stringify({ orderId: order.id, orderNumber, channel: input.channel }),
    ]
  );

  // Impressão automática isolada (falha de impressão JAMAIS impede ou perde o pedido)
  try {
    await enqueuePrintJobsForOrder(tx, {
      tenantId: input.tenantId,
      orderId: order.id,
      orderNumber,
      channel: input.channel,
      fulfillmentType: input.fulfillmentType,
      customerName: input.customerName,
      customerPhone: cleanPhone || null,
      neighborhood: input.neighborhood || null,
      deliveryAddress: input.deliveryAddress || null,
      items: calc.items,
      subtotalCents: calc.subtotalCents,
      discountCents: calc.discountCents,
      deliveryFeeCents: calc.deliveryFeeCents,
      packagingFeeCents: calc.packagingFeeCents,
      serviceFeeCents: calc.serviceFeeCents,
      totalCents: calc.totalCents,
      paymentMethod: input.paymentMethod,
      notes: input.notes || null,
    });
  } catch (err) {
    logger.error('Failed to enqueue automatic print job (order safely preserved)', {
      orderId: order.id,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  // Publicar evento SSE para atualização em tempo real do painel e KDS
  eventBus.publish(input.tenantId, 'order.confirmed', {
    orderId: order.id,
    orderNumber,
    channel: input.channel,
    fulfillmentType: input.fulfillmentType,
    customerName: input.customerName,
    totalCents: calc.totalCents,
    status: order.status,
  });

  return { order, calculated: calc, deduplicated: false };
}

async function deductInventoryForItem(
  tx: DbClient,
  tenantId: string,
  orderId: string,
  productId: string,
  quantity: number
): Promise<void> {
  // Estoque simples de produto
  const prodRes = await tx.query<{ track_stock: boolean }>(
    'SELECT track_stock FROM public.products WHERE id = $1 AND tenant_id = $2 LIMIT 1',
    [productId, tenantId]
  );
  if (prodRes.rows[0]?.track_stock) {
    const invRes = await tx.query<{ quantity: string; min_quantity: string }>(
      `UPDATE public.inventory_items
          SET quantity = quantity - $1, updated_at = now()
        WHERE product_id = $2 AND tenant_id = $3
        RETURNING quantity, min_quantity`,
      [quantity, productId, tenantId]
    );
    if (invRes.rows[0]) {
      await tx.query(
        `INSERT INTO public.inventory_movements (tenant_id, item_type, product_id, movement_type, quantity_delta, reason, reference_order_id)
         VALUES ($1,'product',$2,'sale_deduction',$3,'Baixa automática por venda',$4)`,
        [tenantId, productId, -quantity, orderId]
      );
      if (Number(invRes.rows[0].quantity) <= Number(invRes.rows[0].min_quantity)) {
        await tx.query(
          `INSERT INTO public.notifications (tenant_id, type, title, body, severity, link_url)
           VALUES ($1,'stock.low','Estoque baixo de produto','Um produto atingiu o nível mínimo após venda.','warning','/app/estoque')`,
          [tenantId]
        );
      }
    }
  }

  // Baixa automática de ingredientes pela ficha técnica
  const recipeRes = await tx.query<{ ingredient_id: string; quantity: string; name: string; min_quantity: string }>(
    `SELECT ri.ingredient_id, ri.quantity, ing.name, ing.min_quantity
       FROM public.recipes r
       JOIN public.recipe_items ri ON ri.recipe_id = r.id
       JOIN public.ingredients ing ON ing.id = ri.ingredient_id
      WHERE r.product_id = $1 AND r.tenant_id = $2`,
    [productId, tenantId]
  );
  for (const row of recipeRes.rows) {
    const deduct = Number(row.quantity) * quantity;
    const upd = await tx.query<{ quantity: string }>(
      `UPDATE public.ingredients
          SET quantity = quantity - $1, updated_at = now()
        WHERE id = $2 AND tenant_id = $3
        RETURNING quantity`,
      [deduct, row.ingredient_id, tenantId]
    );
    await tx.query(
      `INSERT INTO public.inventory_movements (tenant_id, item_type, ingredient_id, movement_type, quantity_delta, reason, reference_order_id)
       VALUES ($1,'ingredient',$2,'sale_deduction',$3,'Baixa automática por ficha técnica',$4)`,
      [tenantId, row.ingredient_id, -deduct, orderId]
    );
    if (upd.rows[0] && Number(upd.rows[0].quantity) <= Number(row.min_quantity)) {
      await tx.query(
        `INSERT INTO public.notifications (tenant_id, type, title, body, severity, link_url)
         VALUES ($1,'stock.low',$2,$3,'warning','/app/estoque')`,
        [
          tenantId,
          `Ingrediente baixo: ${row.name}`,
          `Saldo atual: ${Number(upd.rows[0].quantity).toFixed(2)} (mínimo: ${Number(row.min_quantity).toFixed(2)})`,
        ]
      );
    }
  }
}

export async function enqueuePrintJobsForOrder(
  tx: DbClient,
  data: {
    tenantId: string;
    orderId: string;
    orderNumber: number;
    channel: string;
    fulfillmentType: string;
    customerName: string;
    customerPhone: string | null;
    neighborhood: string | null;
    deliveryAddress: Record<string, unknown> | null;
    items: PricedOrderItem[];
    subtotalCents: number;
    discountCents: number;
    deliveryFeeCents: number;
    packagingFeeCents: number;
    serviceFeeCents: number;
    totalCents: number;
    paymentMethod: string;
    notes: string | null;
    isReprint?: boolean;
    requestedBy?: string | null;
  }
): Promise<void> {
  const printersRes = await tx.query<{
    id: string;
    bridge_id: string | null;
    paper_width_mm: number;
    sectors: string[];
    is_default: boolean;
  }>(
    `SELECT id, bridge_id, paper_width_mm, sectors, is_default
       FROM public.printers
      WHERE tenant_id = $1 AND is_active = true
      ORDER BY is_default DESC, created_at ASC`,
    [data.tenantId]
  );

  const defaultPrinter = printersRes.rows[0] ?? null;
  const ticketType = data.isReprint
    ? 'reprint'
    : data.fulfillmentType === 'dine_in'
      ? 'table'
      : data.fulfillmentType === 'counter'
        ? 'counter'
        : 'expedition';

  const idempotencyKey = data.isReprint
    ? `reprint:${data.orderId}:${Date.now()}:${crypto.randomBytes(4).toString('hex')}`
    : `order:${data.orderId}:expedition`;

  const payload = {
    orderNumber: data.orderNumber,
    channel: data.channel,
    fulfillmentType: data.fulfillmentType,
    customerName: data.customerName,
    customerPhone: data.customerPhone,
    neighborhood: data.neighborhood,
    deliveryAddress: data.deliveryAddress,
    items: data.items.map((i) => ({
      name: i.variantName ? `${i.productName} (${i.variantName})` : i.productName,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
      modifiers: i.modifiers.map((m) => ({ name: m.modifierName, priceCents: m.priceCents })),
      lineTotalCents: i.lineTotalCents,
      notes: i.notes,
    })),
    subtotalCents: data.subtotalCents,
    discountCents: data.discountCents,
    deliveryFeeCents: data.deliveryFeeCents,
    packagingFeeCents: data.packagingFeeCents,
    serviceFeeCents: data.serviceFeeCents,
    totalCents: data.totalCents,
    paymentMethod: data.paymentMethod,
    notes: data.notes,
    isReprint: Boolean(data.isReprint),
    nonFiscalNotice: 'CONFERÊNCIA — NÃO É DOCUMENTO FISCAL',
    printedAt: new Date().toISOString(),
  };

  const jobRes = await tx.query<{ id: string }>(
    `INSERT INTO public.print_jobs (
       tenant_id, order_id, printer_id, bridge_id, idempotency_key,
       ticket_type, sector, paper_width_mm, payload, status, is_reprint, requested_by
     ) VALUES ($1,$2,$3,$4,$5,$6,'expedicao',$7,$8,'pending',$9,$10)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING id`,
    [
      data.tenantId,
      data.orderId,
      defaultPrinter?.id ?? null,
      defaultPrinter?.bridge_id ?? null,
      idempotencyKey,
      ticketType,
      defaultPrinter?.paper_width_mm ?? 80,
      JSON.stringify(payload),
      Boolean(data.isReprint),
      data.requestedBy ?? null,
    ]
  );

  if (jobRes.rows[0]) {
    await tx.query(
      `INSERT INTO public.print_events (tenant_id, print_job_id, event_type, detail)
       VALUES ($1,$2,'job.created',$3)`,
      [data.tenantId, jobRes.rows[0].id, data.isReprint ? 'Reimpressão solicitada com auditoria' : 'Enfileirado automaticamente ao confirmar pedido']
    );
  }
}

export async function reverseLoyaltyForCancelledOrder(
  tx: DbClient,
  tenantId: string,
  orderId: string
): Promise<void> {
  const entries = await tx.query<{
    account_id: string;
    points_delta: number;
    cashback_delta_cents: number;
  }>(
    `SELECT account_id, points_delta, cashback_delta_cents
       FROM public.loyalty_ledger
      WHERE tenant_id = $1 AND order_id = $2 AND entry_type = 'earn'`,
    [tenantId, orderId]
  );

  for (const e of entries.rows) {
    await tx.query(
      `UPDATE public.loyalty_accounts
          SET points_balance = GREATEST(0, points_balance - $1),
              cashback_balance_cents = GREATEST(0, cashback_balance_cents - $2),
              updated_at = now()
        WHERE id = $3 AND tenant_id = $4`,
      [e.points_delta, e.cashback_delta_cents, e.account_id, tenantId]
    );
    await tx.query(
      `INSERT INTO public.loyalty_ledger (tenant_id, account_id, order_id, entry_type, points_delta, cashback_delta_cents, description)
       VALUES ($1,$2,$3,'reversal',$4,$5,'Estorno por cancelamento de pedido')`,
      [tenantId, e.account_id, orderId, -e.points_delta, -e.cashback_delta_cents]
    );
  }
}
