---
trigger: always_on
description: Regras obrigatórias de multi-tenancy, RLS, segurança, LGPD e adapters honestos
---

# Regras de Segurança e Multi-Tenancy — PedeAí

1. **Multi-tenancy real**: Toda entidade de negócio possui `tenant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE` e políticas PostgreSQL RLS com `ENABLE ROW LEVEL SECURITY` e `FORCE ROW LEVEL SECURITY`.
2. **Sessão e RBAC**: Nunca confiar em `tenant_id` enviado livremente pelo frontend. Resolver o tenant ativo pela sessão autenticada verificada em `tenant_memberships` e validar permissões granulares no backend (`requirePermission`).
3. **Cálculos financeiros no backend**: Todos os valores monetários são armazenados e calculados em centavos inteiros (`*_cents INTEGER`) no backend. Nunca confiar em totais, preços ou descontos enviados pelo cliente.
4. **QR Code de mesa seguro**: Utilizar token criptográfico (`qr_token`) associado à mesa e ao tenant. Nunca permitir alteração arbitrária de mesa pela URL.
5. **Integrações honestas**: Cada integração externa usa um adapter que informa explicitamente seu status (`connected_live`, `sandbox_local`, `awaiting_credentials`). Nunca simular pagamento real ou assinatura como confirmada pelo provedor sem credenciais e validação real.
6. **LGPD e privacidade**: Não armazenar dados de cartão de pagamento. Exigir consentimento explícito para campanhas de marketing. Registrar auditoria para merge de clientes, remoção de itens de comanda, cancelamentos, reimpressões e acesso administrativo de suporte.
7. **IA segura**: O agente de WhatsApp nunca inventa preços, produtos, taxas, prazos ou promoções, e nunca confirma pedidos sem confirmação explícita do cliente. Importação de PDF exige etapa de revisão manual antes da publicação.
