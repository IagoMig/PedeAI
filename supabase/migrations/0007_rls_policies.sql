-- 0007_rls_policies.sql
-- Isolamento multi-tenant rigoroso via PostgreSQL Row-Level Security (FORCE RLS)
-- Compatível com Hosted Supabase PostgreSQL 17 e PGlite embarcado

-- Conceder privilégios DML para os papéis não-superusuário
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_platform_admin;
GRANT SELECT, INSERT, UPDATE ON public.customers, public.customer_addresses, public.consent_records, public.orders, public.order_items, public.order_item_modifiers, public.order_events, public.coupon_redemptions, public.coupons, public.loyalty_accounts, public.loyalty_ledger, public.print_jobs, public.print_events, public.kitchen_tickets, public.notifications, public.inventory_items, public.ingredients, public.inventory_movements, public.delivery_events, public.table_sessions, public.tables, public.tabs, public.tab_items, public.payments TO app_public_store;
GRANT SELECT ON public.restaurants, public.restaurant_locations, public.menus, public.menu_categories, public.products, public.product_variants, public.modifier_groups, public.modifiers, public.product_modifier_groups, public.combos, public.combo_items, public.delivery_zones, public.kitchen_stations, public.promotions, public.printers, public.print_bridges, public.recipes, public.recipe_items TO app_public_store;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_authenticated, app_public_store, app_platform_admin;

-- Revogar acesso direto de anon/authenticated às tabelas internas de auth customizada no Supabase
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.users, public.user_sessions, public.email_tokens, public.platform_admins FROM anon, authenticated;
  END IF;
END
$$;

-- Função auxiliar segura no schema privado app_sec para validar membership ativo do usuário autenticado
CREATE OR REPLACE FUNCTION app_sec.user_has_tenant_membership(target_tenant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_memberships tm
    WHERE tm.tenant_id = target_tenant_id
      AND tm.user_id = (SELECT app_sec.current_uid())
      AND tm.status = 'active'
  );
$$;

REVOKE ALL ON FUNCTION app_sec.user_has_tenant_membership(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_sec.user_has_tenant_membership(uuid) TO app_authenticated, app_public_store, app_platform_admin;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION app_sec.user_has_tenant_membership(uuid) TO authenticated;
  END IF;
END
$$;

-- RLS nas tabelas globais de autenticação / plataforma / referência
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS users_select_policy ON public.users;
CREATE POLICY users_select_policy ON public.users
  FOR SELECT
  USING (
    (SELECT app_sec.is_platform_admin())
    OR id = (SELECT app_sec.current_uid())
    OR EXISTS (
      SELECT 1 FROM public.tenant_memberships tm
      WHERE tm.user_id = public.users.id
        AND tm.tenant_id = (SELECT app_sec.current_tenant_id())
        AND app_sec.user_has_tenant_membership(tm.tenant_id)
    )
  );
DROP POLICY IF EXISTS users_write_policy ON public.users;
CREATE POLICY users_write_policy ON public.users
  FOR UPDATE
  USING ((SELECT app_sec.is_platform_admin()) OR id = (SELECT app_sec.current_uid()))
  WITH CHECK ((SELECT app_sec.is_platform_admin()) OR id = (SELECT app_sec.current_uid()));
DROP POLICY IF EXISTS users_insert_policy ON public.users;
CREATE POLICY users_insert_policy ON public.users
  FOR INSERT
  WITH CHECK ((SELECT app_sec.is_platform_admin()));

ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_sessions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_sessions_admin_policy ON public.user_sessions;
CREATE POLICY user_sessions_admin_policy ON public.user_sessions
  FOR ALL
  USING ((SELECT app_sec.is_platform_admin()))
  WITH CHECK ((SELECT app_sec.is_platform_admin()));

ALTER TABLE public.email_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_tokens FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS email_tokens_admin_policy ON public.email_tokens;
CREATE POLICY email_tokens_admin_policy ON public.email_tokens
  FOR ALL
  USING ((SELECT app_sec.is_platform_admin()))
  WITH CHECK ((SELECT app_sec.is_platform_admin()));

ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_admins FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_admins_policy ON public.platform_admins;
CREATE POLICY platform_admins_policy ON public.platform_admins
  FOR ALL
  USING ((SELECT app_sec.is_platform_admin()))
  WITH CHECK ((SELECT app_sec.is_platform_admin()));

ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS organizations_policy ON public.organizations;
CREATE POLICY organizations_policy ON public.organizations
  FOR ALL
  USING ((SELECT app_sec.is_platform_admin()) OR owner_user_id = (SELECT app_sec.current_uid()))
  WITH CHECK ((SELECT app_sec.is_platform_admin()) OR owner_user_id = (SELECT app_sec.current_uid()));

ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS permissions_select_policy ON public.permissions;
CREATE POLICY permissions_select_policy ON public.permissions FOR SELECT USING (true);
DROP POLICY IF EXISTS permissions_write_policy ON public.permissions;
CREATE POLICY permissions_write_policy ON public.permissions
  FOR ALL
  USING ((SELECT app_sec.is_platform_admin()))
  WITH CHECK ((SELECT app_sec.is_platform_admin()));

ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS role_permissions_select_policy ON public.role_permissions;
CREATE POLICY role_permissions_select_policy ON public.role_permissions FOR SELECT USING (true);
DROP POLICY IF EXISTS role_permissions_write_policy ON public.role_permissions;
CREATE POLICY role_permissions_write_policy ON public.role_permissions
  FOR ALL
  USING ((SELECT app_sec.is_platform_admin()))
  WITH CHECK ((SELECT app_sec.is_platform_admin()));

ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plans FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS plans_select_policy ON public.plans;
CREATE POLICY plans_select_policy ON public.plans
  FOR SELECT USING (is_public = true OR (SELECT app_sec.is_platform_admin()));
DROP POLICY IF EXISTS plans_write_policy ON public.plans;
CREATE POLICY plans_write_policy ON public.plans
  FOR ALL
  USING ((SELECT app_sec.is_platform_admin()))
  WITH CHECK ((SELECT app_sec.is_platform_admin()));

ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feature_flags FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS feature_flags_select_policy ON public.feature_flags;
CREATE POLICY feature_flags_select_policy ON public.feature_flags FOR SELECT USING (true);
DROP POLICY IF EXISTS feature_flags_write_policy ON public.feature_flags;
CREATE POLICY feature_flags_write_policy ON public.feature_flags
  FOR ALL
  USING ((SELECT app_sec.is_platform_admin()))
  WITH CHECK ((SELECT app_sec.is_platform_admin()));

ALTER TABLE public.saas_coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saas_coupons FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS saas_coupons_admin_policy ON public.saas_coupons;
CREATE POLICY saas_coupons_admin_policy ON public.saas_coupons
  FOR ALL
  USING ((SELECT app_sec.is_platform_admin()))
  WITH CHECK ((SELECT app_sec.is_platform_admin()));

ALTER TABLE public.platform_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_incidents FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_incidents_select_policy ON public.platform_incidents;
CREATE POLICY platform_incidents_select_policy ON public.platform_incidents FOR SELECT USING (true);
DROP POLICY IF EXISTS platform_incidents_write_policy ON public.platform_incidents;
CREATE POLICY platform_incidents_write_policy ON public.platform_incidents
  FOR ALL
  USING ((SELECT app_sec.is_platform_admin()))
  WITH CHECK ((SELECT app_sec.is_platform_admin()));

ALTER TABLE public.commercial_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commercial_leads FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS commercial_leads_insert_policy ON public.commercial_leads;
CREATE POLICY commercial_leads_insert_policy ON public.commercial_leads
  FOR INSERT WITH CHECK (true);
DROP POLICY IF EXISTS commercial_leads_select_policy ON public.commercial_leads;
CREATE POLICY commercial_leads_select_policy ON public.commercial_leads
  FOR SELECT USING ((SELECT app_sec.is_platform_admin()));

ALTER TABLE public.support_ticket_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_ticket_messages FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS support_ticket_messages_policy ON public.support_ticket_messages;
CREATE POLICY support_ticket_messages_policy ON public.support_ticket_messages
  FOR ALL
  USING (
    (SELECT app_sec.is_platform_admin())
    OR EXISTS (
      SELECT 1 FROM public.support_tickets st
      WHERE st.id = ticket_id
        AND st.tenant_id = (SELECT app_sec.current_tenant_id())
        AND app_sec.user_has_tenant_membership(st.tenant_id)
    )
  )
  WITH CHECK (
    (SELECT app_sec.is_platform_admin())
    OR EXISTS (
      SELECT 1 FROM public.support_tickets st
      WHERE st.id = ticket_id
        AND st.tenant_id = (SELECT app_sec.current_tenant_id())
        AND app_sec.user_has_tenant_membership(st.tenant_id)
    )
  );

-- RLS na tabela raiz restaurants (chave = id)
ALTER TABLE public.restaurants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurants FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS restaurants_isolation_select ON public.restaurants;
CREATE POLICY restaurants_isolation_select ON public.restaurants
  FOR SELECT
  USING (
    (SELECT app_sec.is_platform_admin())
    OR ((SELECT app_sec.is_public_store()) AND id = (SELECT app_sec.current_tenant_id()))
    OR (id = (SELECT app_sec.current_tenant_id()) AND app_sec.user_has_tenant_membership(id))
  );

DROP POLICY IF EXISTS restaurants_isolation_update ON public.restaurants;
CREATE POLICY restaurants_isolation_update ON public.restaurants
  FOR UPDATE
  USING (
    (SELECT app_sec.is_platform_admin())
    OR (id = (SELECT app_sec.current_tenant_id()) AND app_sec.user_has_tenant_membership(id))
  )
  WITH CHECK (
    (SELECT app_sec.is_platform_admin())
    OR (id = (SELECT app_sec.current_tenant_id()) AND app_sec.user_has_tenant_membership(id))
  );

DROP POLICY IF EXISTS restaurants_isolation_insert ON public.restaurants;
CREATE POLICY restaurants_isolation_insert ON public.restaurants
  FOR INSERT
  WITH CHECK ((SELECT app_sec.is_platform_admin()));

-- RLS na tabela tenant_memberships
ALTER TABLE public.tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_memberships FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_memberships_policy ON public.tenant_memberships;
CREATE POLICY tenant_memberships_policy ON public.tenant_memberships
  FOR ALL
  USING (
    (SELECT app_sec.is_platform_admin())
    OR user_id = (SELECT app_sec.current_uid())
    OR (tenant_id = (SELECT app_sec.current_tenant_id()) AND app_sec.user_has_tenant_membership(tenant_id))
  )
  WITH CHECK (
    (SELECT app_sec.is_platform_admin())
    OR (tenant_id = (SELECT app_sec.current_tenant_id()) AND app_sec.user_has_tenant_membership(tenant_id))
  );

-- RLS automática em todas as tabelas com tenant_id obrigatório
DO $$
DECLARE
  tbl TEXT;
  tenant_tables TEXT[] := ARRAY[
    'restaurant_locations',
    'subscriptions',
    'subscription_invoices',
    'kitchen_stations',
    'menus',
    'menu_categories',
    'products',
    'product_variants',
    'modifier_groups',
    'modifiers',
    'product_modifier_groups',
    'combos',
    'combo_items',
    'suppliers',
    'ingredients',
    'inventory_items',
    'inventory_batches',
    'inventory_movements',
    'recipes',
    'recipe_items',
    'file_assets',
    'import_jobs',
    'customers',
    'customer_addresses',
    'consent_records',
    'coupons',
    'promotions',
    'loyalty_accounts',
    'loyalty_ledger',
    'delivery_zones',
    'couriers',
    'dining_areas',
    'tables',
    'table_sessions',
    'tabs',
    'reservations',
    'waitlist',
    'cash_registers',
    'cash_sessions',
    'cash_movements',
    'orders',
    'order_items',
    'order_item_modifiers',
    'order_events',
    'coupon_redemptions',
    'tab_items',
    'payments',
    'refunds',
    'courier_assignments',
    'delivery_events',
    'kitchen_tickets',
    'customer_merges',
    'customer_feedback',
    'privacy_requests',
    'campaigns',
    'campaign_deliveries',
    'expenses',
    'reconciliation_records',
    'whatsapp_channels',
    'conversations',
    'messages',
    'bot_sessions',
    'handoffs',
    'print_bridges',
    'printers',
    'print_jobs',
    'print_events',
    'integrations',
    'webhook_endpoints',
    'notifications',
    'notification_preferences',
    'support_tickets'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON public.%I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON public.%I FOR ALL USING (
        (SELECT app_sec.is_platform_admin())
        OR ((SELECT app_sec.is_public_store()) AND tenant_id = (SELECT app_sec.current_tenant_id()))
        OR (tenant_id = (SELECT app_sec.current_tenant_id()) AND app_sec.user_has_tenant_membership(tenant_id))
      ) WITH CHECK (
        (SELECT app_sec.is_platform_admin())
        OR ((SELECT app_sec.is_public_store()) AND tenant_id = (SELECT app_sec.current_tenant_id()))
        OR (tenant_id = (SELECT app_sec.current_tenant_id()) AND app_sec.user_has_tenant_membership(tenant_id))
      )',
      tbl
    );
  END LOOP;
END
$$;

-- RLS em tabelas com tenant_id opcional (roles, audit_logs, webhook_events)
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS roles_isolation_policy ON public.roles;
CREATE POLICY roles_isolation_policy ON public.roles
  FOR ALL
  USING (
    (SELECT app_sec.is_platform_admin())
    OR tenant_id IS NULL
    OR (tenant_id = (SELECT app_sec.current_tenant_id()) AND app_sec.user_has_tenant_membership(tenant_id))
  )
  WITH CHECK (
    (SELECT app_sec.is_platform_admin())
    OR (tenant_id = (SELECT app_sec.current_tenant_id()) AND app_sec.user_has_tenant_membership(tenant_id))
  );

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS audit_logs_isolation_policy ON public.audit_logs;
CREATE POLICY audit_logs_isolation_policy ON public.audit_logs
  FOR ALL
  USING (
    (SELECT app_sec.is_platform_admin())
    OR (tenant_id = (SELECT app_sec.current_tenant_id()) AND app_sec.user_has_tenant_membership(tenant_id))
  )
  WITH CHECK (
    (SELECT app_sec.is_platform_admin())
    OR (tenant_id = (SELECT app_sec.current_tenant_id()) AND app_sec.user_has_tenant_membership(tenant_id))
  );

ALTER TABLE public.webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS webhook_events_isolation_policy ON public.webhook_events;
CREATE POLICY webhook_events_isolation_policy ON public.webhook_events
  FOR ALL
  USING (
    (SELECT app_sec.is_platform_admin())
    OR (tenant_id = (SELECT app_sec.current_tenant_id()) AND app_sec.user_has_tenant_membership(tenant_id))
  )
  WITH CHECK (
    (SELECT app_sec.is_platform_admin())
    OR (tenant_id = (SELECT app_sec.current_tenant_id()) AND app_sec.user_has_tenant_membership(tenant_id))
  );
