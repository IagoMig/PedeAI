-- 0001_extensions_and_auth.sql
-- PedeAí: Schema privado app_sec compatível com Hosted Supabase PostgreSQL 17 + PGlite embarcado
-- (Não altera o schema gerenciado `auth` do Supabase)

CREATE SCHEMA IF NOT EXISTS app_sec;

-- Funções de contexto de sessão (compatíveis com JWT claims do Supabase e SET LOCAL)
CREATE OR REPLACE FUNCTION app_sec.current_uid()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('request.jwt.claim.sub', true), ''),
    (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid;
$$;

CREATE OR REPLACE FUNCTION app_sec.current_tenant_id()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION app_sec.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(current_setting('app.is_platform_admin', true), 'false') = 'true';
$$;

CREATE OR REPLACE FUNCTION app_sec.is_public_store()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(current_setting('app.is_public_store', true), 'false') = 'true';
$$;

CREATE OR REPLACE FUNCTION app_sec.current_bridge_id()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT NULLIF(current_setting('app.current_bridge_id', true), '')::uuid;
$$;

-- Papéis não-superusuário para aplicação real de RLS
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_authenticated') THEN
    CREATE ROLE app_authenticated NOLOGIN NOINHERIT NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_public_store') THEN
    CREATE ROLE app_public_store NOLOGIN NOINHERIT NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_platform_admin') THEN
    CREATE ROLE app_platform_admin NOLOGIN NOINHERIT NOBYPASSRLS;
  END IF;
END
$$;

GRANT app_authenticated, app_public_store, app_platform_admin TO CURRENT_USER;

GRANT USAGE ON SCHEMA public TO app_authenticated, app_public_store, app_platform_admin;
GRANT USAGE ON SCHEMA app_sec TO app_authenticated, app_public_store, app_platform_admin;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_sec FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app_sec TO app_authenticated, app_public_store, app_platform_admin;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT USAGE ON SCHEMA app_sec TO authenticated;
    GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app_sec TO authenticated;
  END IF;
END
$$;

-- Tabela global de usuários autenticáveis
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT,
  email_verified_at TIMESTAMPTZ,
  mfa_enabled BOOLEAN NOT NULL DEFAULT false,
  mfa_secret TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'deleted')),
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Administradores da plataforma SaaS (estritamente isolados dos restaurantes)
CREATE TABLE IF NOT EXISTS public.platform_admins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
  access_level TEXT NOT NULL DEFAULT 'super_admin' CHECK (access_level IN ('super_admin', 'support', 'ops', 'finance')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Sessões de servidor (hash SHA-256 do token opaco)
CREATE TABLE IF NOT EXISTS public.user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  active_tenant_id UUID,
  ip_address TEXT,
  user_agent TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Tokens de verificação de e-mail e recuperação de senha
CREATE TABLE IF NOT EXISTS public.email_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  purpose TEXT NOT NULL CHECK (purpose IN ('verify_email', 'reset_password', 'staff_invite')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
