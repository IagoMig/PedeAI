-- 0012_fix_public_tracking_and_unlock_pro.sql
-- Permite leitura segura do nome do entregador no rastreamento público de pedidos e garante Plano Pro ativo em todas as contas

GRANT SELECT ON public.couriers TO app_public_store;

UPDATE public.subscriptions
   SET plan_id = (SELECT id FROM public.plans WHERE slug = 'pro' LIMIT 1),
       status = 'active',
       billing_cycle = 'monthly',
       updated_at = now()
 WHERE EXISTS (SELECT 1 FROM public.plans WHERE slug = 'pro');
