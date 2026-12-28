export type ConversationState =
  | 'INITIAL'
  | 'GREETING'
  | 'MENU_SENT'
  | 'BROWSING'
  | 'BUILDING_CART'
  | 'CLARIFYING_PRODUCT'
  | 'SELECTING_DELIVERY'
  | 'COLLECTING_ADDRESS'
  | 'SELECTING_PAYMENT'
  | 'COLLECTING_CHANGE'
  | 'REVIEWING_ORDER'
  | 'WAITING_CONFIRMATION'
  | 'ORDER_CONFIRMED'
  | 'ORDER_TRACKING'
  | 'HUMAN_HANDOFF'
  | 'COMPLETED';

export type ChatbotPersonality = 'friendly' | 'objective' | 'casual' | 'formal' | 'family';

export type IntentType =
  | 'greeting'
  | 'request_menu'
  | 'query_category'
  | 'query_product'
  | 'query_price'
  | 'query_availability'
  | 'request_recommendation'
  | 'add_item'
  | 'update_quantity'
  | 'remove_item'
  | 'replace_item'
  | 'add_modifier'
  | 'remove_ingredient'
  | 'view_cart'
  | 'query_subtotal'
  | 'select_delivery'
  | 'select_pickup'
  | 'provide_address'
  | 'query_delivery_fee'
  | 'select_payment'
  | 'provide_change'
  | 'confirm_order'
  | 'cancel_order'
  | 'query_order_status'
  | 'query_hours_info'
  | 'faq_match'
  | 'complaint'
  | 'request_human'
  | 'ambiguous'
  | 'unknown';

export interface DraftCartItem {
  productId: string;
  productName: string;
  variantId?: string | null;
  variantName?: string | null;
  quantity: number;
  unitPriceCents: number;
  modifierIds: string[];
  modifierNames: string[];
  removedIngredients: string[];
  notes: string | null;
}

export interface DeliveryAddressInfo {
  raw: string;
  street?: string;
  number?: string;
  neighborhood?: string;
  complement?: string;
  referencePoint?: string;
  postalCode?: string;
}

export interface DraftCart {
  items: DraftCartItem[];
  fulfillmentType: 'delivery' | 'pickup' | null;
  neighborhood: string | null;
  address: DeliveryAddressInfo | null;
  paymentMethod: 'pix' | 'cash' | 'credit_card' | 'debit_card' | 'online' | null;
  changeForCents: number | null;
  needsChange: boolean | null;
  couponCode: string | null;
  awaitingConfirmation: boolean;
}

export interface ClarificationCandidate {
  productId: string;
  productName: string;
  priceCents: number;
  variantId?: string | null;
  variantName?: string | null;
  quantity: number;
  modifierIds: string[];
  modifierNames: string[];
  removedIngredients: string[];
  notes: string | null;
}

export interface PendingClarification {
  kind: 'product_disambiguation' | 'replace_disambiguation' | 'category_selection';
  originalQuery: string;
  candidates: ClarificationCandidate[];
  targetCartIndex?: number;
}

export interface ConversationMemory {
  lastQuestion: string | null;
  lastIntent: IntentType | null;
  lastReplyKeys: string[];
  mentionedProductIds: string[];
  pendingClarification: PendingClarification | null;
  pendingActions: string[];
  fallbackCount: number;
  upsellAskedDrink: boolean;
  upsellAskedSide: boolean;
  askedModifiersForProductIds?: string[];
  pendingModifierProductId?: string | null;
  askedGroupKeys?: string[];
  pendingGroupPrompt?: {
    cartIndex: number;
    productId: string;
    productName: string;
    groupId: string;
    groupName: string;
    isRequired: boolean;
  } | null;
  menuPdfSentAt: string | null;
  recentTurns: Array<{ role: 'customer' | 'bot'; text: string; at: string }>;
}

export interface ChatbotFaqItem {
  question: string;
  keywords: string[];
  answer: string;
}

export interface ChatbotSettingsRecord {
  enabled: boolean;
  botName: string;
  personality: ChatbotPersonality;
  useEmojis: boolean;
  greetingMessage: string | null;
  closingMessage: string | null;
  fallbackMessage: string | null;
  outOfHoursMessage: string | null;
  pickupInstructions: string | null;
  pixInstructions: string | null;
  customRules: string | null;
  faqs: ChatbotFaqItem[];
  maxFallbackAttempts: number;
  autoSendMenuPdf: boolean;
  notifyOrderStatus: boolean;
  notifyStatuses: string[];
  debounceWindowMs: number;
  allowFreeNotes: boolean;
  suggestUpsell: boolean;
  serviceHours: Record<string, { open: string; close: string; enabled: boolean }> | null;
  menuPdfVersion: number;
  menuPdfHash: string | null;
  menuPdfPath: string | null;
  menuPdfGeneratedAt: string | null;
}

export interface ProductVariantRecord {
  id: string;
  name: string;
  priceCents: number;
  isDefault: boolean;
}

export interface ModifierRecord {
  id: string;
  groupId: string;
  groupName: string;
  name: string;
  priceCents: number;
  isRequired: boolean;
  minSelect: number;
  maxSelect: number;
}

export interface ProductRecord {
  id: string;
  categoryId: string | null;
  categoryName: string | null;
  name: string;
  description: string | null;
  priceCents: number;
  availabilityStatus: 'active' | 'inactive' | 'sold_out' | 'paused';
  availableChannels: string[];
  prepTimeMinutes: number;
  isFeatured: boolean;
  isCombo: boolean;
  tags: string[];
  variants: ProductVariantRecord[];
  modifiers: ModifierRecord[];
  synonyms: string[];
}

export interface DeliveryZoneRecord {
  id: string;
  municipality: string;
  state: string;
  neighborhood: string;
  feeCents: number;
  minOrderCents: number;
  estimatedMinutes: number;
}

export interface RestaurantKnowledge {
  tenantId: string;
  name: string;
  slug: string;
  establishmentType: string;
  phone: string | null;
  addressLine: string | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
  logoUrl: string | null;
  prepTimeMinutes: number;
  packagingFeeCents: number;
  isOpenOverride: boolean | null;
  businessHours: Record<string, { open: string; close: string; enabled: boolean }>;
  acceptedPayments: Record<string, boolean>;
  fulfillmentModes: Record<string, boolean>;
  categories: Array<{ id: string; name: string; description: string | null }>;
  products: ProductRecord[];
  activeProducts: ProductRecord[];
  deliveryZones: DeliveryZoneRecord[];
  promotions: Array<{ id: string; name: string; promoType: string; discountBps: number }>;
  settings: ChatbotSettingsRecord;
  menuHash: string;
}

export interface OutboundAttachment {
  type: 'pdf_menu';
  filename: string;
  caption?: string;
}

export interface EngineProcessResult {
  replies: string[];
  attachments: OutboundAttachment[];
  stateBefore: ConversationState;
  stateAfter: ConversationState;
  intents: IntentType[];
  handoffTriggered: boolean;
  orderCreatedId?: string;
  orderNumber?: number;
  simulatedOrderSummary?: {
    totalCents: number;
    subtotalCents: number;
    deliveryFeeCents: number;
    itemsCount: number;
  };
  deduplicated?: boolean;
}
