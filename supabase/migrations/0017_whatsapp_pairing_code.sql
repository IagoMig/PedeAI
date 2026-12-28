-- 0017_whatsapp_pairing_code.sql
-- Suporte a pareamento do WhatsApp Web por código de 8 dígitos (sem câmera / QR Code)

ALTER TABLE public.whatsapp_channels
  ADD COLUMN IF NOT EXISTS pairing_phone TEXT,
  ADD COLUMN IF NOT EXISTS pairing_code TEXT;
