-- 0020_whatsapp_cloud_runtime.sql
-- Coordenação distribuída em nuvem para conexões WhatsApp multi-tenant (Vercel Daemon + Fluid Compute)
-- Permite operação 100% em nuvem sem necessidade de computador local ligado, evitando conexões duplicadas.

CREATE TABLE IF NOT EXISTS public.whatsapp_worker_nodes (
  node_id TEXT PRIMARY KEY,
  runtime_mode TEXT NOT NULL CHECK (runtime_mode IN ('daemon', 'fluid', 'standalone')),
  region TEXT,
  active_sessions INTEGER NOT NULL DEFAULT 0,
  last_heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_worker_nodes_mode_hb
  ON public.whatsapp_worker_nodes (runtime_mode, last_heartbeat_at DESC);

ALTER TABLE public.whatsapp_worker_nodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_worker_nodes FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_admin_worker_nodes_policy ON public.whatsapp_worker_nodes;
CREATE POLICY platform_admin_worker_nodes_policy ON public.whatsapp_worker_nodes
  FOR ALL
  USING ((SELECT app_sec.is_platform_admin()))
  WITH CHECK ((SELECT app_sec.is_platform_admin()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.whatsapp_worker_nodes TO app_authenticated, app_platform_admin;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pedeai_vercel_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.whatsapp_worker_nodes TO pedeai_vercel_app;
  END IF;
END
$$;

ALTER TABLE public.whatsapp_channels
  ADD COLUMN IF NOT EXISTS lease_owner TEXT,
  ADD COLUMN IF NOT EXISTS lease_mode TEXT,
  ADD COLUMN IF NOT EXISTS lease_expires_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_whatsapp_channels_desired_lease
  ON public.whatsapp_channels (provider, desired_state, lease_expires_at);
