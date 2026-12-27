-- 0002_core_tenancy_and_saas.sql
-- Organizações, restaurantes (tenants), unidades, RBAC, planos, assinaturas e feature flags

CREATE TABLE IF NOT EXISTS public.organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  owner_user_id UUID NOT NULL REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.restaurants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  legal_name TEXT,
  cnpj TEXT,
  phone TEXT,
  establishment_type TEXT NOT NULL DEFAULT 'Restaurante',
  address_line TEXT,
  neighborhood TEXT,
  city TEXT,
  state TEXT,
  postal_code TEXT,
  logo_url TEXT,
  cover_url TEXT,
  brand_color TEXT NOT NULL DEFAULT '#702C3B',
  is_active BOOLEAN NOT NULL DEFAULT false,
  is_open_override BOOLEAN,
  is_demo BOOLEAN NOT NULL DEFAULT false,
  prep_time_minutes INTEGER NOT NULL DEFAULT 35 CHECK (prep_time_minutes >= 5 AND prep_time_minutes <= 240),
  packaging_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (packaging_fee_cents >= 0),
  service_fee_bps INTEGER NOT NULL DEFAULT 0 CHECK (service_fee_bps >= 0 AND service_fee_bps <= 2000),
  reference_commission_bps INTEGER NOT NULL DEFAULT 1200 CHECK (reference_commission_bps >= 0 AND reference_commission_bps <= 4000),
  eligible_savings_channels TEXT[] NOT NULL DEFAULT ARRAY['online_store', 'whatsapp_ai', 'whatsapp_human', 'qr_code'],
  business_hours JSONB NOT NULL DEFAULT '{"mon":{"open":"11:00","close":"23:00","enabled":true},"tue":{"open":"11:00","close":"23:00","enabled":true},"wed":{"open":"11:00","close":"23:00","enabled":true},"thu":{"open":"11:00","close":"23:00","enabled":true},"fri":{"open":"11:00","close":"23:30","enabled":true},"sat":{"open":"11:00","close":"23:30","enabled":true},"sun":{"open":"11:00","close":"22:30","enabled":true}}'::jsonb,
  accepted_payments JSONB NOT NULL DEFAULT '{"pix":true,"cash":true,"debit_on_delivery":true,"credit_on_delivery":true,"online":false}'::jsonb,
  fulfillment_modes JSONB NOT NULL DEFAULT '{"delivery":true,"pickup":true,"dine_in":true,"scheduled":true}'::jsonb,
  onboarding_state JSONB NOT NULL DEFAULT '{"steps":{"create_restaurant":true,"import_menu":false,"review_products":false,"configure_delivery":false,"configure_payments":false,"connect_whatsapp":false,"configure_printing":false,"test_store":false,"activate_restaurant":false},"current_step":1}'::jsonb,
  settings JSONB NOT NULL DEFAULT '{"advanced_inventory_enabled":false,"loyalty_points_per_real":1,"cashback_bps":0,"auto_print_on_confirm":true,"audio_alerts_enabled":true}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.restaurant_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  address_line TEXT,
  city TEXT,
  state TEXT,
  postal_code TEXT,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.permissions (
  key TEXT PRIMARY KEY,
  module TEXT NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES public.restaurants(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, slug)
);

CREATE TABLE IF NOT EXISTS public.role_permissions (
  role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_key TEXT NOT NULL REFERENCES public.permissions(key) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_key)
);

CREATE TABLE IF NOT EXISTS public.tenant_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES public.roles(id),
  location_id UUID REFERENCES public.restaurant_locations(id) ON DELETE SET NULL,
  display_name TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('invited', 'active', 'suspended', 'removed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);

-- Planos e assinaturas SaaS do PedeAí
CREATE TABLE IF NOT EXISTS public.plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  price_monthly_cents INTEGER NOT NULL CHECK (price_monthly_cents >= 0),
  price_yearly_cents INTEGER NOT NULL CHECK (price_yearly_cents >= 0),
  billing_interval TEXT NOT NULL DEFAULT 'monthly' CHECK (billing_interval IN ('monthly', 'yearly')),
  max_locations INTEGER NOT NULL DEFAULT 1,
  max_staff INTEGER NOT NULL DEFAULT 10,
  max_orders_month INTEGER,
  features JSONB NOT NULL DEFAULT '{}'::jsonb,
  includes_ai BOOLEAN NOT NULL DEFAULT false,
  includes_marketing BOOLEAN NOT NULL DEFAULT false,
  includes_integrations BOOLEAN NOT NULL DEFAULT true,
  is_public BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL UNIQUE REFERENCES public.restaurants(id) ON DELETE CASCADE,
  plan_id UUID NOT NULL REFERENCES public.plans(id),
  status TEXT NOT NULL DEFAULT 'trial' CHECK (status IN ('trial', 'active', 'pending', 'past_due', 'suspended', 'cancelled', 'expired')),
  billing_cycle TEXT NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly', 'yearly')),
  provider TEXT NOT NULL DEFAULT 'sandbox_local',
  provider_subscription_id TEXT,
  trial_ends_at TIMESTAMPTZ,
  current_period_start TIMESTAMPTZ NOT NULL DEFAULT now(),
  current_period_end TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '14 days'),
  cancelled_at TIMESTAMPTZ,
  saas_coupon_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.subscription_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  subscription_id UUID NOT NULL REFERENCES public.subscriptions(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'overdue', 'void', 'sandbox_pending')),
  provider TEXT NOT NULL DEFAULT 'sandbox_local',
  provider_invoice_id TEXT,
  due_date DATE NOT NULL,
  paid_at TIMESTAMPTZ,
  description TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.feature_flags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('global', 'plan', 'tenant', 'environment')),
  scope_id TEXT,
  environment TEXT NOT NULL DEFAULT 'all',
  enabled BOOLEAN NOT NULL DEFAULT true,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (key, scope, scope_id, environment)
);

CREATE TABLE IF NOT EXISTS public.saas_coupons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  discount_type TEXT NOT NULL CHECK (discount_type IN ('percent', 'fixed')),
  discount_value INTEGER NOT NULL CHECK (discount_value > 0),
  valid_until TIMESTAMPTZ,
  max_redemptions INTEGER,
  redemption_count INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
