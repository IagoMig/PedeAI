-- 0014_whatsapp_intelligent_attendant.sql
-- Atendente Inteligente de WhatsApp (Motor Conversacional Próprio, Baileys Worker Persistente,
-- Sinônimos Dinâmicos, Fila Confiável com Retry/DLQ, Cache de PDF do Cardápio e RLS Rigoroso)

-- 1. Estender whatsapp_channels para suportar sessão persistente Baileys + QR Code + heartbeat do worker
ALTER TABLE public.whatsapp_channels
  ADD COLUMN IF NOT EXISTS connection_state TEXT NOT NULL DEFAULT 'disconnected'
    CHECK (connection_state IN ('disconnected', 'connecting', 'qr_ready', 'connected', 'reconnecting', 'error')),
  ADD COLUMN IF NOT EXISTS desired_state TEXT NOT NULL DEFAULT 'disconnected'
    CHECK (desired_state IN ('connected', 'disconnected')),
  ADD COLUMN IF NOT EXISTS qr_code_raw TEXT,
  ADD COLUMN IF NOT EXISTS qr_code_data_url TEXT,
  ADD COLUMN IF NOT EXISTS qr_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS connected_jid TEXT,
  ADD COLUMN IF NOT EXISTS last_error TEXT,
  ADD COLUMN IF NOT EXISTS worker_heartbeat_at TIMESTAMPTZ;

-- 2. Estender conversations para distinguir explicitamente simulações de testes
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS is_simulation BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;

-- 3. Deduplicação estrita de mensagens externas recebidas do WhatsApp
CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_tenant_external_id
  ON public.messages (tenant_id, external_message_id)
  WHERE external_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_messages_conv_created
  ON public.messages (tenant_id, conversation_id, created_at DESC);

-- 4. Estender bot_sessions com memória estruturada persistente e idempotência de confirmação
ALTER TABLE public.bot_sessions
  ADD COLUMN IF NOT EXISTS memory JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS pending_confirmation_token TEXT,
  ADD COLUMN IF NOT EXISTS last_order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

-- 5. Credenciais/sessões isoladas do Baileys por restaurante (persistidas no banco)
CREATE TABLE IF NOT EXISTS public.whatsapp_auth_state (
  tenant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  key_id TEXT NOT NULL,
  data_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, key_id)
);

-- 6. Configurações completas do Atendente Inteligente por restaurante
CREATE TABLE IF NOT EXISTS public.chatbot_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL UNIQUE REFERENCES public.restaurants(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT true,
  bot_name TEXT NOT NULL DEFAULT 'Atendente Virtual',
  personality TEXT NOT NULL DEFAULT 'friendly'
    CHECK (personality IN ('friendly', 'objective', 'casual', 'formal', 'family')),
  use_emojis BOOLEAN NOT NULL DEFAULT true,
  greeting_message TEXT,
  closing_message TEXT,
  fallback_message TEXT,
  out_of_hours_message TEXT,
  pickup_instructions TEXT,
  pix_instructions TEXT,
  custom_rules TEXT,
  faqs JSONB NOT NULL DEFAULT '[]'::jsonb,
  max_fallback_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_fallback_attempts BETWEEN 1 AND 10),
  auto_send_menu_pdf BOOLEAN NOT NULL DEFAULT true,
  notify_order_status BOOLEAN NOT NULL DEFAULT true,
  notify_statuses TEXT[] NOT NULL DEFAULT ARRAY['confirmed', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'picked_up'],
  debounce_window_ms INTEGER NOT NULL DEFAULT 2500 CHECK (debounce_window_ms BETWEEN 0 AND 15000),
  allow_free_notes BOOLEAN NOT NULL DEFAULT true,
  suggest_upsell BOOLEAN NOT NULL DEFAULT true,
  service_hours JSONB,
  menu_pdf_version INTEGER NOT NULL DEFAULT 1,
  menu_pdf_hash TEXT,
  menu_pdf_path TEXT,
  menu_pdf_generated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Sinônimos dinâmicos vinculados a produtos (com revisão administrativa obrigatória para aprendidos)
CREATE TABLE IF NOT EXISTS public.chatbot_synonyms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  synonym TEXT NOT NULL,
  normalized_synonym TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'merchant' CHECK (source IN ('merchant', 'agent_learned', 'auto_suggested')),
  status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'pending_review', 'rejected')),
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, product_id, normalized_synonym)
);

CREATE INDEX IF NOT EXISTS idx_chatbot_synonyms_lookup
  ON public.chatbot_synonyms (tenant_id, status, normalized_synonym);

-- 8. Fila confiável de mensagens (inbound/outbound) com retry, backoff progressivo e DLQ
CREATE TABLE IF NOT EXISTS public.chatbot_message_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  message_type TEXT NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'document')),
  recipient_phone TEXT NOT NULL,
  external_message_id TEXT,
  idempotency_key TEXT UNIQUE,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'processing', 'sent', 'processed', 'retrying', 'dlq', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_chatbot_queue_pending
  ON public.chatbot_message_queue (direction, status, next_attempt_at)
  WHERE status IN ('queued', 'retrying');

CREATE INDEX IF NOT EXISTS idx_chatbot_queue_tenant
  ON public.chatbot_message_queue (tenant_id, created_at DESC);

-- 9. Eventos e telemetria estruturada do motor conversacional
CREATE TABLE IF NOT EXISTS public.chatbot_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  intent TEXT,
  confidence NUMERIC(4, 3),
  state_before TEXT,
  state_after TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chatbot_events_tenant_conv
  ON public.chatbot_events (tenant_id, conversation_id, created_at DESC);

-- 10. Permissões e RLS rigoroso (FORCE ROW LEVEL SECURITY) em todas as novas tabelas
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.whatsapp_auth_state,
  public.chatbot_settings,
  public.chatbot_synonyms,
  public.chatbot_message_queue,
  public.chatbot_events
TO app_authenticated, app_platform_admin;

DO $$
DECLARE
  tbl TEXT;
  new_tenant_tables TEXT[] := ARRAY[
    'whatsapp_auth_state',
    'chatbot_settings',
    'chatbot_synonyms',
    'chatbot_message_queue',
    'chatbot_events'
  ];
BEGIN
  FOREACH tbl IN ARRAY new_tenant_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON public.%I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON public.%I FOR ALL USING (
        (SELECT app_sec.is_platform_admin())
        OR (tenant_id = (SELECT app_sec.current_tenant_id()) AND app_sec.user_has_tenant_membership(tenant_id))
      ) WITH CHECK (
        (SELECT app_sec.is_platform_admin())
        OR (tenant_id = (SELECT app_sec.current_tenant_id()) AND app_sec.user_has_tenant_membership(tenant_id))
      )',
      tbl
    );
  END LOOP;
END
$$;
