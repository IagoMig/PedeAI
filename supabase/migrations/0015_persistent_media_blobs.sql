-- 0015_persistent_media_blobs.sql
-- Persistência de imagens enviadas (banner, logo, fotos de produtos) diretamente no PostgreSQL/Supabase
-- para funcionamento 100% confiável em ambientes serverless (Vercel) sem depender de disco efêmero.

ALTER TABLE public.file_assets
  ADD COLUMN IF NOT EXISTS data_base64 TEXT;

GRANT SELECT ON public.file_assets TO app_public_store;
