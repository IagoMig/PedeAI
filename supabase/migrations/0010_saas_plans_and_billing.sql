-- 0010_saas_plans_and_billing.sql
-- Atualização oficial dos planos SaaS PedeAí (Free 2 meses, Pro R$ 89,90/mês, Pro Anual R$ 69,90/mês [R$ 838,80/ano])
-- e enriquecimento de metadados de cobrança e fotos do catálogo demo

ALTER TABLE public.plans ADD COLUMN IF NOT EXISTS is_recommended BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.plans ADD COLUMN IF NOT EXISTS trial_days INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.plans ADD COLUMN IF NOT EXISTS badge_label TEXT;

ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT 'credit_card';
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS provider_checkout_url TEXT;

ALTER TABLE public.subscription_invoices ADD COLUMN IF NOT EXISTS billing_cycle TEXT NOT NULL DEFAULT 'monthly';
ALTER TABLE public.subscription_invoices ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT 'credit_card';
ALTER TABLE public.subscription_invoices ADD COLUMN IF NOT EXISTS checkout_url TEXT;

-- Ocultar planos legados da vitrine pública mantendo integridade referencial
UPDATE public.plans
   SET is_public = false,
       updated_at = now()
 WHERE slug IN ('essencial', 'operacao-completa', 'enterprise');

-- Inserir / atualizar os 3 planos oficiais do PedeAí (valores em centavos inteiros)
INSERT INTO public.plans (
  slug,
  name,
  description,
  price_monthly_cents,
  price_yearly_cents,
  billing_interval,
  max_locations,
  max_staff,
  max_orders_month,
  features,
  includes_ai,
  includes_marketing,
  includes_integrations,
  is_public,
  is_recommended,
  trial_days,
  badge_label,
  sort_order
) VALUES
  (
    'free',
    'Plano Free',
    'Grátis por 2 meses com todas as funcionalidades do PedeAí e sem limitação de recursos. Única exceção: integração e automação de WhatsApp não inclusas.',
    0,
    0,
    'monthly',
    999,
    999,
    NULL,
    '{"online_store":true,"oms":true,"pdf_import":true,"print_bridge":true,"delivery":true,"qr_tables":true,"pdv":true,"kds":true,"crm_marketing":true,"advanced_inventory":true,"finance":true,"minha_economia":true,"whatsapp_integration":false,"whatsapp_ai":false,"unlimited_resources":true}'::jsonb,
    false,
    true,
    true,
    true,
    false,
    60,
    'Grátis por 2 meses',
    1
  ),
  (
    'pro',
    'Plano Pro',
    'Todas as funcionalidades do PedeAí, integração oficial com WhatsApp, automação de atendimento com IA e todas as ferramentas de gestão na cobrança mensal.',
    8990,
    83880,
    'monthly',
    999,
    999,
    NULL,
    '{"online_store":true,"oms":true,"pdf_import":true,"print_bridge":true,"delivery":true,"qr_tables":true,"pdv":true,"kds":true,"crm_marketing":true,"advanced_inventory":true,"finance":true,"minha_economia":true,"whatsapp_integration":true,"whatsapp_ai":true,"unlimited_resources":true}'::jsonb,
    true,
    true,
    true,
    true,
    true,
    0,
    'Recomendado',
    2
  ),
  (
    'pro-anual',
    'Plano Pro Anual',
    'Todas as funcionalidades do Plano Pro, incluindo WhatsApp e IA, por R$ 69,90/mês equivalentes na cobrança anual antecipada de R$ 838,80 no cartão de crédito.',
    6990,
    83880,
    'yearly',
    999,
    999,
    NULL,
    '{"online_store":true,"oms":true,"pdf_import":true,"print_bridge":true,"delivery":true,"qr_tables":true,"pdv":true,"kds":true,"crm_marketing":true,"advanced_inventory":true,"finance":true,"minha_economia":true,"whatsapp_integration":true,"whatsapp_ai":true,"unlimited_resources":true,"annual_upfront":true}'::jsonb,
    true,
    true,
    true,
    true,
    false,
    0,
    'Economia de 22%',
    3
  )
ON CONFLICT (slug) DO UPDATE
  SET name = EXCLUDED.name,
      description = EXCLUDED.description,
      price_monthly_cents = EXCLUDED.price_monthly_cents,
      price_yearly_cents = EXCLUDED.price_yearly_cents,
      billing_interval = EXCLUDED.billing_interval,
      max_locations = EXCLUDED.max_locations,
      max_staff = EXCLUDED.max_staff,
      max_orders_month = EXCLUDED.max_orders_month,
      features = EXCLUDED.features,
      includes_ai = EXCLUDED.includes_ai,
      includes_marketing = EXCLUDED.includes_marketing,
      includes_integrations = EXCLUDED.includes_integrations,
      is_public = EXCLUDED.is_public,
      is_recommended = EXCLUDED.is_recommended,
      trial_days = EXCLUDED.trial_days,
      badge_label = EXCLUDED.badge_label,
      sort_order = EXCLUDED.sort_order,
      updated_at = now();

-- Migrar assinaturas de restaurantes não-demo em trial legado para o novo Plano Free de 2 meses
UPDATE public.subscriptions s
   SET plan_id = (SELECT id FROM public.plans WHERE slug = 'free' LIMIT 1),
       trial_ends_at = COALESCE(s.created_at, now()) + interval '2 months',
       current_period_end = COALESCE(s.created_at, now()) + interval '2 months',
       updated_at = now()
 WHERE s.status = 'trial'
   AND EXISTS (
     SELECT 1 FROM public.plans p
      WHERE p.id = s.plan_id AND p.slug IN ('essencial', 'operacao-completa', 'enterprise')
   )
   AND NOT EXISTS (
     SELECT 1 FROM public.restaurants r
      WHERE r.id = s.tenant_id AND r.is_demo = true
   );

-- Vincular restaurante de demonstração ao Plano Pro para demonstrar todos os módulos (incluindo WhatsApp IA)
UPDATE public.subscriptions s
   SET plan_id = (SELECT id FROM public.plans WHERE slug = 'pro' LIMIT 1),
       status = 'active',
       billing_cycle = 'monthly',
       updated_at = now()
 WHERE EXISTS (
   SELECT 1 FROM public.restaurants r
    WHERE r.id = s.tenant_id AND r.is_demo = true
 );

-- Associar fotos reais aos produtos do restaurante de demonstração caso ainda não tenham imagem
UPDATE public.products p
   SET image_url = CASE
     WHEN p.name ILIKE '%Burger Bord%' THEN '/assets/food/burger-bordo.jpg'
     WHEN p.name ILIKE '%Smash%' THEN '/assets/food/duplo-smash.jpg'
     WHEN p.name ILIKE '%Rigatoni%' OR p.name ILIKE '%Massa%' THEN '/assets/food/rigatoni-rustico.jpg'
     WHEN p.name ILIKE '%Limonada%' THEN '/assets/food/limonada-siciliana.jpg'
     WHEN p.name ILIKE '%Tiramisu%' THEN '/assets/food/tiramisu-casa.jpg'
     ELSE p.image_url
   END
 WHERE p.image_url IS NULL
   AND EXISTS (
     SELECT 1 FROM public.restaurants r WHERE r.id = p.tenant_id AND r.is_demo = true
   );
