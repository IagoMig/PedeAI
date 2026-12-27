-- 0016_whatsapp_remote_jid.sql
-- Armazena o JID original do WhatsApp (suporta @s.whatsapp.net e @lid do Baileys v7)
-- para garantir entrega de notificações automáticas de status do pedido e respostas humanas.

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS remote_jid TEXT;
