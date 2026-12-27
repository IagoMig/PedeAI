-- 0008_indexes_and_seeds.sql
-- Índices compostos de performance + seeds de sistema (permissões, 12 papéis padrão, planos SaaS, feature flags)

-- Índices compostos (tenant_id, ...)
CREATE INDEX IF NOT EXISTS idx_orders_tenant_status_created ON public.orders (tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_tenant_channel_created ON public.orders (tenant_id, channel, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_tenant_created ON public.orders (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_tenant_customer ON public.orders (tenant_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON public.order_items (tenant_id, order_id);
CREATE INDEX IF NOT EXISTS idx_products_tenant_category ON public.products (tenant_id, category_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_menu_categories_tenant_menu ON public.menu_categories (tenant_id, menu_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_customers_tenant_last_order ON public.customers (tenant_id, last_order_at DESC);
CREATE INDEX IF NOT EXISTS idx_print_jobs_tenant_status ON public.print_jobs (tenant_id, status, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_kitchen_tickets_tenant_status ON public.kitchen_tickets (tenant_id, status, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_notifications_tenant_unread ON public.notifications (tenant_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_tenant_due ON public.expenses (tenant_id, due_date, status);
CREATE INDEX IF NOT EXISTS idx_conversations_tenant_last ON public.conversations (tenant_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON public.messages (tenant_id, conversation_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_created ON public.audit_logs (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_delivery_zones_tenant_muni ON public.delivery_zones (tenant_id, municipality);
CREATE INDEX IF NOT EXISTS idx_reservations_tenant_date ON public.reservations (tenant_id, reservation_date, reservation_time);

-- Permissões granulares (RBAC)
INSERT INTO public.permissions (key, module, description) VALUES
  ('orders.view', 'orders', 'Visualizar pedidos'),
  ('orders.create', 'orders', 'Criar pedidos manuais, balcão e PDV'),
  ('orders.status', 'orders', 'Alterar status de pedidos e KDS'),
  ('orders.cancel', 'orders', 'Cancelar pedidos com motivo'),
  ('orders.discount', 'orders', 'Aplicar descontos autorizados'),
  ('cash.manage', 'pos', 'Gerenciar caixa, abertura, sangria, suprimento e fechamento'),
  ('finance.view', 'finance', 'Visualizar financeiro, despesas e Minha Economia'),
  ('products.manage', 'catalog', 'Gerenciar cardápio, produtos, estoque e fichas técnicas'),
  ('customers.manage', 'crm', 'Gerenciar clientes, CRM e solicitações LGPD'),
  ('coupons.manage', 'marketing', 'Gerenciar cupons, promoções, fidelidade e campanhas'),
  ('team.manage', 'team', 'Gerenciar funcionários e papéis'),
  ('settings.manage', 'settings', 'Gerenciar configurações do restaurante e salão'),
  ('integrations.manage', 'integrations', 'Gerenciar WhatsApp, impressoras e webhooks'),
  ('reports.export', 'reports', 'Exportar relatórios e dados autorizados')
ON CONFLICT (key) DO NOTHING;

-- 12 papéis padrão de sistema (tenant_id NULL = template global)
INSERT INTO public.roles (id, tenant_id, slug, name, description, is_system) VALUES
  ('00000000-0000-4000-8000-000000000001', NULL, 'owner', 'Proprietário', 'Acesso total ao restaurante e assinatura', true),
  ('00000000-0000-4000-8000-000000000002', NULL, 'admin', 'Administrador', 'Administração geral do restaurante', true),
  ('00000000-0000-4000-8000-000000000003', NULL, 'manager', 'Gerente', 'Operação, equipe, cardápio e relatórios', true),
  ('00000000-0000-4000-8000-000000000004', NULL, 'attendant', 'Atendente', 'Pedidos, clientes e WhatsApp', true),
  ('00000000-0000-4000-8000-000000000005', NULL, 'waiter', 'Garçom', 'Mesas, comandas e pedidos de salão', true),
  ('00000000-0000-4000-8000-000000000006', NULL, 'cashier', 'Caixa', 'PDV, pagamentos e fechamento de caixa', true),
  ('00000000-0000-4000-8000-000000000007', NULL, 'kitchen', 'Cozinha', 'Visualização e avanço no KDS', true),
  ('00000000-0000-4000-8000-000000000008', NULL, 'dispatch', 'Expedição', 'Prontos, embalagem e despacho', true),
  ('00000000-0000-4000-8000-000000000009', NULL, 'courier', 'Entregador', 'Entregas atribuídas e atualização de rota', true),
  ('00000000-0000-4000-8000-000000000010', NULL, 'finance', 'Financeiro', 'Receitas, despesas e relatórios financeiros', true),
  ('00000000-0000-4000-8000-000000000011', NULL, 'marketing', 'Marketing', 'Cupons, promoções, fidelidade e campanhas', true),
  ('00000000-0000-4000-8000-000000000012', NULL, 'viewer', 'Visualização', 'Acesso somente leitura aos pedidos', true)
ON CONFLICT (id) DO NOTHING;

-- Permissões por papel
INSERT INTO public.role_permissions (role_id, permission_key)
SELECT '00000000-0000-4000-8000-000000000001', key FROM public.permissions
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_key)
SELECT '00000000-0000-4000-8000-000000000002', key FROM public.permissions
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_key) VALUES
  ('00000000-0000-4000-8000-000000000003', 'orders.view'),
  ('00000000-0000-4000-8000-000000000003', 'orders.create'),
  ('00000000-0000-4000-8000-000000000003', 'orders.status'),
  ('00000000-0000-4000-8000-000000000003', 'orders.cancel'),
  ('00000000-0000-4000-8000-000000000003', 'orders.discount'),
  ('00000000-0000-4000-8000-000000000003', 'cash.manage'),
  ('00000000-0000-4000-8000-000000000003', 'finance.view'),
  ('00000000-0000-4000-8000-000000000003', 'products.manage'),
  ('00000000-0000-4000-8000-000000000003', 'customers.manage'),
  ('00000000-0000-4000-8000-000000000003', 'coupons.manage'),
  ('00000000-0000-4000-8000-000000000003', 'reports.export'),
  ('00000000-0000-4000-8000-000000000004', 'orders.view'),
  ('00000000-0000-4000-8000-000000000004', 'orders.create'),
  ('00000000-0000-4000-8000-000000000004', 'orders.status'),
  ('00000000-0000-4000-8000-000000000004', 'customers.manage'),
  ('00000000-0000-4000-8000-000000000005', 'orders.view'),
  ('00000000-0000-4000-8000-000000000005', 'orders.create'),
  ('00000000-0000-4000-8000-000000000005', 'orders.status'),
  ('00000000-0000-4000-8000-000000000006', 'orders.view'),
  ('00000000-0000-4000-8000-000000000006', 'orders.create'),
  ('00000000-0000-4000-8000-000000000006', 'orders.status'),
  ('00000000-0000-4000-8000-000000000006', 'cash.manage'),
  ('00000000-0000-4000-8000-000000000007', 'orders.view'),
  ('00000000-0000-4000-8000-000000000007', 'orders.status'),
  ('00000000-0000-4000-8000-000000000008', 'orders.view'),
  ('00000000-0000-4000-8000-000000000008', 'orders.status'),
  ('00000000-0000-4000-8000-000000000009', 'orders.view'),
  ('00000000-0000-4000-8000-000000000009', 'orders.status'),
  ('00000000-0000-4000-8000-000000000010', 'orders.view'),
  ('00000000-0000-4000-8000-000000000010', 'finance.view'),
  ('00000000-0000-4000-8000-000000000010', 'reports.export'),
  ('00000000-0000-4000-8000-000000000011', 'customers.manage'),
  ('00000000-0000-4000-8000-000000000011', 'coupons.manage'),
  ('00000000-0000-4000-8000-000000000012', 'orders.view')
ON CONFLICT DO NOTHING;

-- Planos SaaS iniciais (valores de referência editáveis pelo console /platform)
INSERT INTO public.plans (slug, name, description, price_monthly_cents, price_yearly_cents, billing_interval, max_locations, max_staff, max_orders_month, features, includes_ai, includes_marketing, includes_integrations, sort_order) VALUES
  (
    'essencial',
    'Essencial',
    'Loja online própria, OMS centralizado, bairros e impressão automática para começar sem comissões por pedido.',
    14900,
    149000,
    'monthly',
    1,
    6,
    600,
    '{"online_store":true,"oms":true,"pdf_import":true,"print_bridge":true,"delivery":true,"qr_tables":true,"pdv":false,"kds":false,"whatsapp_ai":false,"crm_marketing":false,"advanced_inventory":false}'::jsonb,
    false,
    false,
    true,
    1
  ),
  (
    'operacao-completa',
    'Operação Completa',
    'Toda a operação do restaurante: WhatsApp com IA padronizada, PDV, caixa, KDS, mesas, CRM, cupons e financeiro.',
    29900,
    299000,
    'monthly',
    2,
    25,
    NULL,
    '{"online_store":true,"oms":true,"pdf_import":true,"print_bridge":true,"delivery":true,"qr_tables":true,"pdv":true,"kds":true,"whatsapp_ai":true,"crm_marketing":true,"advanced_inventory":true}'::jsonb,
    true,
    true,
    true,
    2
  ),
  (
    'enterprise',
    'Enterprise Multi-Unidades',
    'Para redes e operações com múltiplas unidades, permissões avançadas, webhooks e suporte prioritário.',
    59900,
    599000,
    'monthly',
    15,
    150,
    NULL,
    '{"online_store":true,"oms":true,"pdf_import":true,"print_bridge":true,"delivery":true,"qr_tables":true,"pdv":true,"kds":true,"whatsapp_ai":true,"crm_marketing":true,"advanced_inventory":true,"multi_location":true,"priority_support":true}'::jsonb,
    true,
    true,
    true,
    3
  )
ON CONFLICT (slug) DO NOTHING;

-- Feature flags padrão
INSERT INTO public.feature_flags (key, scope, scope_id, environment, enabled, description) VALUES
  ('whatsapp_ai_bot', 'global', 'all', 'all', true, 'Habilita agente padronizado de pedidos no WhatsApp'),
  ('pdf_menu_importer', 'global', 'all', 'all', true, 'Habilita importação assistida de cardápios em PDF'),
  ('print_bridge', 'global', 'all', 'all', true, 'Habilita fila de impressão e pareamento do PedeAí Print Bridge'),
  ('advanced_inventory', 'global', 'all', 'all', true, 'Habilita ingredientes, lotes e fichas técnicas'),
  ('minha_economia', 'global', 'all', 'all', true, 'Habilita página estratégica Minha Economia'),
  ('online_payments', 'global', 'all', 'all', true, 'Habilita adapter de pagamentos online (requer credenciais reais)')
ON CONFLICT (key, scope, scope_id, environment) DO NOTHING;
