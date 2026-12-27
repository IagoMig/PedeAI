-- 0011_unlock_pro_for_testing.sql
-- Libera o Plano Pro ativo em todos os restaurantes existentes no ambiente para teste completo

UPDATE public.subscriptions
   SET plan_id = (SELECT id FROM public.plans WHERE slug = 'pro' LIMIT 1),
       status = 'active',
       billing_cycle = 'monthly',
       updated_at = now()
 WHERE EXISTS (SELECT 1 FROM public.plans WHERE slug = 'pro');

-- Garantir assinatura Pro ativa para qualquer restaurante que eventualmente esteja sem registro em subscriptions
INSERT INTO public.subscriptions (tenant_id, plan_id, status, billing_cycle, provider)
SELECT r.id, p.id, 'active', 'monthly', 'test_unlocked'
  FROM public.restaurants r
 CROSS JOIN (SELECT id FROM public.plans WHERE slug = 'pro' LIMIT 1) p
 WHERE NOT EXISTS (
   SELECT 1 FROM public.subscriptions s WHERE s.tenant_id = r.id
 );
