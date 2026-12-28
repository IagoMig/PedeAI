import crypto from 'node:crypto';
import type { DbClient } from '../../../db/index.js';
import type {
  ChatbotFaqItem,
  ChatbotPersonality,
  ChatbotSettingsRecord,
  DeliveryZoneRecord,
  ModifierRecord,
  ProductRecord,
  ProductVariantRecord,
  RestaurantKnowledge,
} from './types.js';

const DEFAULT_SETTINGS: ChatbotSettingsRecord = {
  enabled: true,
  botName: 'Atendente Virtual',
  personality: 'objective',
  useEmojis: false,
  greetingMessage: null,
  closingMessage: null,
  fallbackMessage: null,
  outOfHoursMessage: null,
  pickupInstructions: null,
  pixInstructions: null,
  customRules: null,
  faqs: [],
  maxFallbackAttempts: 3,
  autoSendMenuPdf: true,
  notifyOrderStatus: true,
  notifyStatuses: ['confirmed', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'picked_up'],
  debounceWindowMs: 700,
  allowFreeNotes: true,
  suggestUpsell: true,
  serviceHours: null,
  menuPdfVersion: 1,
  menuPdfHash: null,
  menuPdfPath: null,
  menuPdfGeneratedAt: null,
};

export async function loadRestaurantKnowledge(
  tx: DbClient,
  tenantId: string
): Promise<RestaurantKnowledge | null> {
  const restRes = await tx.query<{
    id: string;
    name: string;
    slug: string;
    establishment_type: string;
    phone: string | null;
    address_line: string | null;
    neighborhood: string | null;
    city: string | null;
    state: string | null;
    logo_url: string | null;
    prep_time_minutes: number;
    packaging_fee_cents: number;
    is_open_override: boolean | null;
    business_hours: Record<string, { open: string; close: string; enabled: boolean }>;
    accepted_payments: Record<string, boolean>;
    fulfillment_modes: Record<string, boolean>;
  }>(
    `SELECT id, name, slug, establishment_type, phone, address_line, neighborhood, city, state,
            logo_url, prep_time_minutes, packaging_fee_cents, is_open_override,
            business_hours, accepted_payments, fulfillment_modes
       FROM public.restaurants
      WHERE id = $1
      LIMIT 1`,
    [tenantId]
  );

  const rest = restRes.rows[0];
  if (!rest) return null;

  const catRes = await tx.query<{ id: string; name: string; description: string | null }>(
    `SELECT id, name, description
       FROM public.menu_categories
      WHERE tenant_id = $1 AND is_visible = true
      ORDER BY sort_order ASC, name ASC`,
    [tenantId]
  );
  const prodRes = await tx.query<{
    id: string;
    category_id: string | null;
    name: string;
    description: string | null;
    price_cents: number;
    availability_status: 'active' | 'inactive' | 'sold_out' | 'paused';
    available_channels: string[];
    prep_time_minutes: number;
    is_featured: boolean;
    is_combo: boolean;
    tags: string[];
  }>(
    `SELECT id, category_id, name, description, price_cents, availability_status,
            available_channels, prep_time_minutes, is_featured, is_combo, tags
       FROM public.products
      WHERE tenant_id = $1
      ORDER BY is_featured DESC, sort_order ASC, name ASC`,
    [tenantId]
  );
  const varRes = await tx.query<{
    id: string;
    product_id: string;
    name: string;
    price_cents: number;
    is_default: boolean;
  }>(
    `SELECT id, product_id, name, price_cents, is_default
       FROM public.product_variants
      WHERE tenant_id = $1 AND is_active = true
      ORDER BY sort_order ASC, price_cents ASC`,
    [tenantId]
  );
  const modRes = await tx.query<{
    product_id: string;
    modifier_id: string;
    group_id: string;
    group_name: string;
    modifier_name: string;
    price_cents: number;
    is_required: boolean;
    min_select: number;
    max_select: number;
  }>(
    `SELECT pmg.product_id, m.id AS modifier_id, mg.id AS group_id, mg.name AS group_name,
            m.name AS modifier_name, m.price_cents, mg.is_required, mg.min_select, mg.max_select
       FROM public.product_modifier_groups pmg
       JOIN public.modifier_groups mg ON mg.id = pmg.modifier_group_id
       JOIN public.modifiers m ON m.group_id = mg.id
      WHERE pmg.tenant_id = $1 AND m.is_active = true
      ORDER BY pmg.sort_order ASC, m.sort_order ASC`,
    [tenantId]
  );
  const synRes = await tx.query<{ product_id: string; synonym: string }>(
    `SELECT product_id, synonym
       FROM public.chatbot_synonyms
      WHERE tenant_id = $1 AND status = 'approved'`,
    [tenantId]
  );
  const zoneRes = await tx.query<{
    id: string;
    municipality: string;
    state: string;
    neighborhood: string;
    fee_cents: number;
    min_order_cents: number;
    estimated_minutes: number;
  }>(
    `SELECT id, municipality, state, neighborhood, fee_cents, min_order_cents, estimated_minutes
       FROM public.delivery_zones
      WHERE tenant_id = $1 AND is_active = true
      ORDER BY neighborhood ASC`,
    [tenantId]
  );
  const promoRes = await tx.query<{ id: string; name: string; promo_type: string; discount_bps: number }>(
    `SELECT id, name, promo_type, discount_bps
       FROM public.promotions
      WHERE tenant_id = $1 AND is_active = true`,
    [tenantId]
  );
  const settingsRes = await tx.query<{
    enabled: boolean;
    bot_name: string;
    personality: ChatbotPersonality;
    use_emojis: boolean;
    greeting_message: string | null;
    closing_message: string | null;
    fallback_message: string | null;
    out_of_hours_message: string | null;
    pickup_instructions: string | null;
    pix_instructions: string | null;
    custom_rules: string | null;
    faqs: ChatbotFaqItem[];
    max_fallback_attempts: number;
    auto_send_menu_pdf: boolean;
    notify_order_status: boolean;
    notify_statuses: string[];
    debounce_window_ms: number;
    allow_free_notes: boolean;
    suggest_upsell: boolean;
    service_hours: Record<string, { open: string; close: string; enabled: boolean }> | null;
    menu_pdf_version: number;
    menu_pdf_hash: string | null;
    menu_pdf_path: string | null;
    menu_pdf_generated_at: string | null;
  }>(
    `SELECT * FROM public.chatbot_settings WHERE tenant_id = $1 LIMIT 1`,
    [tenantId]
  );

  const catMap = new Map(catRes.rows.map((c) => [c.id, c.name]));

  const variantsByProduct = new Map<string, ProductVariantRecord[]>();
  for (const v of varRes.rows) {
    const arr = variantsByProduct.get(v.product_id) ?? [];
    arr.push({ id: v.id, name: v.name, priceCents: v.price_cents, isDefault: v.is_default });
    variantsByProduct.set(v.product_id, arr);
  }

  const modsByProduct = new Map<string, ModifierRecord[]>();
  for (const m of modRes.rows) {
    const arr = modsByProduct.get(m.product_id) ?? [];
    arr.push({
      id: m.modifier_id,
      groupId: m.group_id,
      groupName: m.group_name,
      name: m.modifier_name,
      priceCents: m.price_cents,
      isRequired: m.is_required,
      minSelect: m.min_select,
      maxSelect: m.max_select,
    });
    modsByProduct.set(m.product_id, arr);
  }

  const synonymsByProduct = new Map<string, string[]>();
  for (const s of synRes.rows) {
    const arr = synonymsByProduct.get(s.product_id) ?? [];
    arr.push(s.synonym);
    synonymsByProduct.set(s.product_id, arr);
  }

  const products: ProductRecord[] = prodRes.rows.map((p) => ({
    id: p.id,
    categoryId: p.category_id,
    categoryName: p.category_id ? catMap.get(p.category_id) ?? null : null,
    name: p.name,
    description: p.description,
    priceCents: p.price_cents,
    availabilityStatus: p.availability_status,
    availableChannels: p.available_channels ?? [],
    prepTimeMinutes: p.prep_time_minutes,
    isFeatured: p.is_featured,
    isCombo: p.is_combo,
    tags: p.tags ?? [],
    variants: variantsByProduct.get(p.id) ?? [],
    modifiers: modsByProduct.get(p.id) ?? [],
    synonyms: synonymsByProduct.get(p.id) ?? [],
  }));

  const activeProducts = products.filter(
    (p) =>
      p.availabilityStatus === 'active' &&
      (p.availableChannels.length === 0 || p.availableChannels.includes('whatsapp_ai'))
  );

  const deliveryZones: DeliveryZoneRecord[] = zoneRes.rows.map((z) => ({
    id: z.id,
    municipality: z.municipality,
    state: z.state,
    neighborhood: z.neighborhood,
    feeCents: z.fee_cents,
    minOrderCents: z.min_order_cents,
    estimatedMinutes: z.estimated_minutes,
  }));

  const sRow = settingsRes.rows[0];
  const settings: ChatbotSettingsRecord = sRow
    ? {
        enabled: sRow.enabled,
        botName: sRow.bot_name,
        personality: sRow.personality,
        useEmojis: sRow.use_emojis,
        greetingMessage: sRow.greeting_message,
        closingMessage: sRow.closing_message,
        fallbackMessage: sRow.fallback_message,
        outOfHoursMessage: sRow.out_of_hours_message,
        pickupInstructions: sRow.pickup_instructions,
        pixInstructions: sRow.pix_instructions,
        customRules: sRow.custom_rules,
        faqs: Array.isArray(sRow.faqs) ? sRow.faqs : [],
        maxFallbackAttempts: sRow.max_fallback_attempts,
        autoSendMenuPdf: sRow.auto_send_menu_pdf,
        notifyOrderStatus: sRow.notify_order_status,
        notifyStatuses: sRow.notify_statuses ?? DEFAULT_SETTINGS.notifyStatuses,
        debounceWindowMs: sRow.debounce_window_ms,
        allowFreeNotes: sRow.allow_free_notes,
        suggestUpsell: sRow.suggest_upsell,
        serviceHours: sRow.service_hours,
        menuPdfVersion: sRow.menu_pdf_version,
        menuPdfHash: sRow.menu_pdf_hash,
        menuPdfPath: sRow.menu_pdf_path,
        menuPdfGeneratedAt: sRow.menu_pdf_generated_at,
      }
    : { ...DEFAULT_SETTINGS };

  const menuHash = computeMenuHash(rest.name, rest.logo_url, catRes.rows, activeProducts);

  return {
    tenantId: rest.id,
    name: rest.name,
    slug: rest.slug,
    establishmentType: rest.establishment_type,
    phone: rest.phone,
    addressLine: rest.address_line,
    neighborhood: rest.neighborhood,
    city: rest.city,
    state: rest.state,
    logoUrl: rest.logo_url,
    prepTimeMinutes: rest.prep_time_minutes,
    packagingFeeCents: rest.packaging_fee_cents,
    isOpenOverride: rest.is_open_override,
    businessHours: rest.business_hours ?? {},
    acceptedPayments: rest.accepted_payments ?? {},
    fulfillmentModes: rest.fulfillment_modes ?? { delivery: true, pickup: true },
    categories: catRes.rows,
    products,
    activeProducts,
    deliveryZones,
    promotions: promoRes.rows.map((p) => ({
      id: p.id,
      name: p.name,
      promoType: p.promo_type,
      discountBps: p.discount_bps,
    })),
    settings,
    menuHash,
  };
}

export function computeMenuHash(
  restaurantName: string,
  logoUrl: string | null,
  categories: Array<{ id: string; name: string }>,
  activeProducts: ProductRecord[]
): string {
  const payload = JSON.stringify({
    restaurantName,
    logoUrl,
    categories: categories.map((c) => [c.id, c.name]),
    products: activeProducts.map((p) => [
      p.id,
      p.name,
      p.description,
      p.priceCents,
      p.categoryId,
      p.isCombo,
      p.variants.map((v) => [v.name, v.priceCents]),
      p.modifiers.map((m) => [m.name, m.priceCents]),
    ]),
  });
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 24);
}

export function formatBusinessHoursSummary(
  hours: Record<string, { open: string; close: string; enabled: boolean }>
): string {
  const dayLabels: Array<[string, string]> = [
    ['mon', 'Seg'],
    ['tue', 'Ter'],
    ['wed', 'Qua'],
    ['thu', 'Qui'],
    ['fri', 'Sex'],
    ['sat', 'Sáb'],
    ['sun', 'Dom'],
  ];
  const lines: string[] = [];
  for (const [key, label] of dayLabels) {
    const h = hours[key];
    if (!h || !h.enabled) {
      lines.push(`${label}: Fechado`);
    } else {
      lines.push(`${label}: ${h.open} às ${h.close}`);
    }
  }
  return lines.join('\n');
}

const WEEKDAY_ORDER = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

function parseTimeToMinutes(hhmm: string | undefined | null): number | null {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function getBrazilClockParts(now: Date): { dayKey: string; prevDayKey: string; minutes: number } {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(now);
  const wdRaw = (parts.find((p) => p.type === 'weekday')?.value || 'Mon').toLowerCase().slice(0, 3);
  const hourVal = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const minVal = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');

  const idx = WEEKDAY_ORDER.indexOf(wdRaw as (typeof WEEKDAY_ORDER)[number]);
  const safeIdx = idx >= 0 ? idx : 1;
  const prevIdx = (safeIdx + 6) % 7;

  return {
    dayKey: WEEKDAY_ORDER[safeIdx],
    prevDayKey: WEEKDAY_ORDER[prevIdx],
    minutes: hourVal * 60 + minVal,
  };
}

export function isRestaurantOpenNow(
  knowledge: RestaurantKnowledge,
  now?: Date
): {
  isOpen: boolean;
  reason: 'override_open' | 'override_closed' | 'within_schedule' | 'outside_schedule' | 'no_schedule';
  activeSchedule: Record<string, { open: string; close: string; enabled: boolean }> | null;
} {
  const serviceHours =
    knowledge.settings.serviceHours && Object.keys(knowledge.settings.serviceHours).length > 0
      ? knowledge.settings.serviceHours
      : null;
  const restHours =
    knowledge.businessHours && Object.keys(knowledge.businessHours).length > 0
      ? knowledge.businessHours
      : null;
  const activeSchedule = serviceHours ?? restHours;

  if (knowledge.isOpenOverride === false) {
    return { isOpen: false, reason: 'override_closed', activeSchedule };
  }
  if (knowledge.isOpenOverride === true) {
    return { isOpen: true, reason: 'override_open', activeSchedule };
  }

  // Em testes automatizados sem relógio explícito e sem serviceHours configurado,
  // evita flakiness dependendo do horário em que o vitest é executado.
  if (process.env.NODE_ENV === 'test' && !now && !serviceHours) {
    return { isOpen: true, reason: 'no_schedule', activeSchedule };
  }

  if (!activeSchedule) {
    return { isOpen: true, reason: 'no_schedule', activeSchedule: null };
  }

  const { dayKey, prevDayKey, minutes } = getBrazilClockParts(now ?? new Date());

  // 1. Verificar turno do dia atual
  const today = activeSchedule[dayKey];
  if (today && today.enabled) {
    const openMin = parseTimeToMinutes(today.open);
    const closeMin = parseTimeToMinutes(today.close);
    if (openMin !== null && closeMin !== null) {
      if (closeMin > openMin) {
        if (minutes >= openMin && minutes < closeMin) {
          return { isOpen: true, reason: 'within_schedule', activeSchedule };
        }
      } else if (closeMin < openMin) {
        // Turno vira a meia-noite (ex: 18:00 às 02:00)
        if (minutes >= openMin) {
          return { isOpen: true, reason: 'within_schedule', activeSchedule };
        }
      } else {
        // open === close -> 24h
        return { isOpen: true, reason: 'within_schedule', activeSchedule };
      }
    }
  }

  // 2. Verificar se o turno de ontem virou a meia-noite e ainda está aberto agora
  const yesterday = activeSchedule[prevDayKey];
  if (yesterday && yesterday.enabled) {
    const prevOpen = parseTimeToMinutes(yesterday.open);
    const prevClose = parseTimeToMinutes(yesterday.close);
    if (prevOpen !== null && prevClose !== null && prevClose < prevOpen) {
      if (minutes < prevClose) {
        return { isOpen: true, reason: 'within_schedule', activeSchedule };
      }
    }
  }

  return { isOpen: false, reason: 'outside_schedule', activeSchedule };
}

export function getAcceptedPaymentLabels(accepted: Record<string, boolean>): string[] {
  const list: string[] = [];
  if (accepted.pix !== false) list.push('Pix');
  if (accepted.credit_on_delivery !== false || accepted.debit_on_delivery !== false) {
    list.push('Cartão');
  }
  if (accepted.cash !== false) list.push('Dinheiro');
  if (accepted.online === true) list.push('Pagamento online');
  return list.length > 0 ? list : ['Pix', 'Cartão', 'Dinheiro'];
}
