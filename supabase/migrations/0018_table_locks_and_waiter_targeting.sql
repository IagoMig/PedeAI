-- 0018_table_locks_and_waiter_targeting.sql
-- 1. Impedir abrir a mesma mesa duas vezes simultaneamente (PC + Celular)
-- 2. Direcionar notificações de mesa (chamar garçom / pedido pronto na mesa) apenas ao garçom que abriu a mesa

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS target_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_tenant_target_user
  ON public.notifications (tenant_id, target_user_id, created_at DESC);

-- Fecha eventuais sessões duplicadas antigas mantendo a mais recente aberta por mesa
WITH ranked AS (
  SELECT id,
         ROW_NUMBER() OVER (PARTITION BY table_id ORDER BY opened_at DESC) AS rn
    FROM public.table_sessions
   WHERE status <> 'closed'
)
UPDATE public.table_sessions ts
   SET status = 'closed', closed_at = now()
  FROM ranked r
 WHERE ts.id = r.id AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_table_sessions_one_open_per_table
  ON public.table_sessions (table_id)
  WHERE status <> 'closed';
