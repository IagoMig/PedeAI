-- 0019_super_admin_and_platform_ops.sql
-- Super Admin exclusivo do proprietário Pedi, troca de senha obrigatória no primeiro acesso,
-- histórico de assinaturas/trials, configurações globais da plataforma e auditoria imutável

-- 1. Troca de senha obrigatória no primeiro login
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;

-- 2. Controle administrativo de status do restaurante (suspensão / arquivamento sem exclusão destrutiva)
ALTER TABLE public.restaurants
  ADD COLUMN IF NOT EXISTS platform_status TEXT NOT NULL DEFAULT 'active'
    CHECK (platform_status IN ('active', 'suspended', 'archived'));

ALTER TABLE public.restaurants
  ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ;

ALTER TABLE public.restaurants
  ADD COLUMN IF NOT EXISTS suspension_reason TEXT;

-- 3. Metadados de período de teste e concessão temporária em assinaturas
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS trial_started_at TIMESTAMPTZ;

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS temporary_access_until TIMESTAMPTZ;

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS admin_notes TEXT;

UPDATE public.subscriptions
   SET trial_started_at = COALESCE(trial_started_at, created_at)
 WHERE status = 'trial' AND trial_started_at IS NULL;

-- 4. Expandir status suportados em faturas/pagamentos SaaS (Pago, Pendente, Atrasado, Cancelado, Estornado, Em processamento)
DO $$
DECLARE
  con_name TEXT;
BEGIN
  FOR con_name IN
    SELECT c.conname
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname = 'public'
       AND t.relname = 'subscription_invoices'
       AND c.contype = 'c'
       AND pg_get_constraintdef(c.oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.subscription_invoices DROP CONSTRAINT IF EXISTS %I', con_name);
  END LOOP;
END
$$;

ALTER TABLE public.subscription_invoices
  ADD CONSTRAINT subscription_invoices_status_check
  CHECK (status IN ('paid', 'pending', 'overdue', 'cancelled', 'refunded', 'processing', 'void', 'sandbox_pending'));

ALTER TABLE public.subscription_invoices
  ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;

ALTER TABLE public.subscription_invoices
  ADD COLUMN IF NOT EXISTS gateway_payload JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_subscription_invoices_status_due
  ON public.subscription_invoices (status, due_date DESC);

CREATE INDEX IF NOT EXISTS idx_subscription_invoices_paid_at
  ON public.subscription_invoices (paid_at DESC)
  WHERE paid_at IS NOT NULL;

-- 5. Histórico detalhado de alterações de assinaturas e testes grátis (multi-tenant com FORCE RLS)
CREATE TABLE IF NOT EXISTS public.subscription_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  subscription_id UUID REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  actor_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  previous_plan_id UUID REFERENCES public.plans(id) ON DELETE SET NULL,
  new_plan_id UUID REFERENCES public.plans(id) ON DELETE SET NULL,
  previous_status TEXT,
  new_status TEXT,
  trial_starts_at TIMESTAMPTZ,
  trial_ends_at TIMESTAMPTZ,
  notes TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_subscription_events_tenant_created
  ON public.subscription_events (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_subscription_events_type_created
  ON public.subscription_events (event_type, created_at DESC);

ALTER TABLE public.subscription_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_events FORCE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON public.subscription_events TO app_authenticated, app_platform_admin;

DROP POLICY IF EXISTS subscription_events_select_policy ON public.subscription_events;
CREATE POLICY subscription_events_select_policy ON public.subscription_events
  FOR SELECT
  USING (
    (SELECT app_sec.is_platform_admin())
    OR (tenant_id = (SELECT app_sec.current_tenant_id()) AND app_sec.user_has_tenant_membership(tenant_id))
  );

DROP POLICY IF EXISTS subscription_events_insert_policy ON public.subscription_events;
CREATE POLICY subscription_events_insert_policy ON public.subscription_events
  FOR INSERT
  WITH CHECK (
    (SELECT app_sec.is_platform_admin())
    OR (tenant_id = (SELECT app_sec.current_tenant_id()) AND app_sec.user_has_tenant_membership(tenant_id))
  );

-- 6. Configurações globais da plataforma Pedi (FORCE RLS)
CREATE TABLE IF NOT EXISTS public.platform_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  description TEXT,
  updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings FORCE ROW LEVEL SECURITY;

GRANT SELECT ON public.platform_settings TO app_authenticated, app_public_store, app_platform_admin;
GRANT INSERT, UPDATE ON public.platform_settings TO app_platform_admin;

DROP POLICY IF EXISTS platform_settings_select_policy ON public.platform_settings;
CREATE POLICY platform_settings_select_policy ON public.platform_settings
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS platform_settings_write_policy ON public.platform_settings;
CREATE POLICY platform_settings_write_policy ON public.platform_settings
  FOR ALL
  USING ((SELECT app_sec.is_platform_admin()))
  WITH CHECK ((SELECT app_sec.is_platform_admin()));

INSERT INTO public.platform_settings (key, value, description)
VALUES
  ('default_trial_days', '60'::jsonb, 'Duração padrão do período de teste grátis em dias (2 meses).'),
  ('trial_auto_grant_on_signup', 'true'::jsonb, 'Conceder período de teste automaticamente a novos restaurantes.'),
  ('trial_excludes_whatsapp', 'true'::jsonb, 'No período de teste todas as funções ficam liberadas, exceto WhatsApp.'),
  ('overdue_grace_days', '5'::jsonb, 'Dias de tolerância após vencimento antes de marcar inadimplência crítica.'),
  ('auto_suspend_overdue_days', '15'::jsonb, 'Dias de atraso para bloqueio automático de painel por inadimplência.'),
  ('billing_gateway_preferred', '"asaas"'::jsonb, 'Gateway prioritário configurado para cobrança recorrente SaaS.'),
  ('platform_notifications', '{"notify_new_restaurant":true,"notify_trial_expiring_days":5,"notify_overdue_invoice":true}'::jsonb, 'Preferências de alertas operacionais da plataforma.')
ON CONFLICT (key) DO NOTHING;

-- 7. Proteção estrita append-only em audit_logs (nenhum papel da aplicação pode alterar ou excluir logs)
REVOKE UPDATE, DELETE ON public.audit_logs FROM app_authenticated, app_platform_admin, app_public_store;

-- 8. Cadastro oficial do proprietário Super Admin (iagomiguel3008@gmail.com / Miguel3008!)
-- Exige obrigatoriamente a troca de senha no primeiro login (must_change_password = true)
DO $$
DECLARE
  v_owner_id UUID;
BEGIN
  INSERT INTO public.users (
    email,
    password_hash,
    full_name,
    email_verified_at,
    status,
    must_change_password
  )
  VALUES (
    'iagomiguel3008@gmail.com',
    'scrypt:9f4c2e8a1b7d6f3e5c0a9b8d7e6f1a2b:a19bac1e05782af2e5a3e7f0b78dffd17137dd445f776ebd2aab2ed6dcb83e6e64bb8c58198feb1b7e6ed27fb14028abd12cafd75c54eb49446c91fed516ea57',
    'Iago Miguel · Proprietário Pedi',
    now(),
    'active',
    true
  )
  ON CONFLICT (email) DO UPDATE
    SET status = 'active',
        email_verified_at = COALESCE(public.users.email_verified_at, now()),
        password_hash = CASE
          WHEN public.users.password_changed_at IS NULL THEN EXCLUDED.password_hash
          ELSE public.users.password_hash
        END,
        must_change_password = CASE
          WHEN public.users.password_changed_at IS NULL THEN true
          ELSE public.users.must_change_password
        END,
        updated_at = now()
  RETURNING id INTO v_owner_id;

  INSERT INTO public.platform_admins (user_id, access_level)
  VALUES (v_owner_id, 'super_admin')
  ON CONFLICT (user_id) DO UPDATE
    SET access_level = 'super_admin';
END
$$;
