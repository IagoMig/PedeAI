export const RESERVED_SLUGS = new Set([
  'api',
  'app',
  'platform',
  'super-admin',
  'alterar-senha',
  'onboarding',
  'mesa',
  'uploads',
  'funcionalidades',
  'como-funciona',
  'planos',
  'comparativo-de-planos',
  'seguranca',
  'faq',
  'contato',
  'ajuda',
  'termos',
  'privacidade',
  'cadastro',
  'login',
  'recuperar-senha',
  'verificar-email',
  'assets',
  'favicon.ico',
]);

export const ORDER_STATUS_LABELS: Record<string, string> = {
  new: 'Novo',
  confirmed: 'Confirmado',
  preparing: 'Em preparo',
  ready: 'Pronto',
  out_for_delivery: 'Saiu para entrega',
  delivered: 'Entregue',
  picked_up: 'Retirado',
  cancelled: 'Cancelado',
};

export const ORDER_CHANNEL_LABELS: Record<string, string> = {
  online_store: 'Loja online',
  whatsapp_ai: 'WhatsApp IA',
  whatsapp_human: 'WhatsApp humano',
  phone: 'Telefone',
  counter: 'Balcão',
  pos: 'PDV',
  table: 'Mesa',
  qr_code: 'QR Code',
  manual: 'Pedido manual',
  marketplace: 'Marketplace',
};

export const FULFILLMENT_LABELS: Record<string, string> = {
  delivery: 'Entrega',
  pickup: 'Retirada',
  dine_in: 'Salão / Mesa',
  counter: 'Balcão',
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  pix: 'Pix',
  cash: 'Dinheiro',
  debit_card: 'Cartão de débito',
  credit_card: 'Cartão de crédito',
  online: 'Pagamento online',
  on_delivery: 'Pagamento na entrega',
};

export const ROLE_IDS = {
  owner: '00000000-0000-4000-8000-000000000001',
  admin: '00000000-0000-4000-8000-000000000002',
  manager: '00000000-0000-4000-8000-000000000003',
  attendant: '00000000-0000-4000-8000-000000000004',
  waiter: '00000000-0000-4000-8000-000000000005',
  cashier: '00000000-0000-4000-8000-000000000006',
  kitchen: '00000000-0000-4000-8000-000000000007',
  dispatch: '00000000-0000-4000-8000-000000000008',
  courier: '00000000-0000-4000-8000-000000000009',
  finance: '00000000-0000-4000-8000-000000000010',
  marketing: '00000000-0000-4000-8000-000000000011',
  viewer: '00000000-0000-4000-8000-000000000012',
} as const;

export const ONBOARDING_STEPS = [
  { key: 'create_restaurant', label: 'Criar restaurante', path: '/onboarding' },
  { key: 'import_menu', label: 'Importar cardápio', path: '/app/cardapio?tab=importar' },
  { key: 'review_products', label: 'Revisar produtos', path: '/app/cardapio' },
  { key: 'configure_delivery', label: 'Configurar entrega', path: '/app/delivery' },
  { key: 'configure_payments', label: 'Configurar pagamentos', path: '/app/configuracoes?tab=pagamentos' },
  { key: 'connect_whatsapp', label: 'Conectar WhatsApp', path: '/app/whatsapp' },
  { key: 'configure_printing', label: 'Configurar impressão', path: '/app/impressao' },
  { key: 'test_store', label: 'Testar loja', path: '/app/configuracoes?tab=loja' },
  { key: 'activate_restaurant', label: 'Ativar restaurante', path: '/app/configuracoes?tab=loja' },
] as const;

export const NOTIFICATION_TYPES = [
  'order.new',
  'order.late',
  'order.cancelled',
  'payment.confirmed',
  'payment.failed',
  'printer.offline',
  'courier.assigned',
  'order.ready',
  'stock.low',
  'coupon.expiring',
  'subscription.expiring',
  'integration.failed',
  'staff.invite',
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
