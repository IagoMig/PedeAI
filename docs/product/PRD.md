# PedeAí — PRD (Product Requirements Document)

## 1. Visão Geral
O **PedeAí** é uma plataforma SaaS multi-tenant completa para gestão e operação de restaurantes. Centraliza loja online, pedidos pelo WhatsApp com IA padronizada, pedidos de mesa via QR Code, salão e comandas, reservas e lista de espera, PDV e caixa, cozinha (KDS), impressão automática desktop Windows (**PedeAí Print Bridge**), delivery e entregadores, estoque e ficha técnica, CRM/LGPD, marketing/cupons/fidelidade/cashback, financeiro completo, a área estratégica **Minha Economia**, assinaturas SaaS e console de administração da plataforma.

## 2. Personas
- **Proprietário / Gestor do Restaurante**: Onboarding rápido, visão operacional enxuta, acompanhamento financeiro e de economia estimada com comissões.
- **Operador de Atendimento / Caixa**: Recebe pedidos multicanal, opera PDV rápido, abre/fecha caixa, aplica sangria/suprimento.
- **Garçom**: Interface móvel para abrir mesas, lançar rodadas, gerenciar comandas, dividir contas.
- **Equipe de Cozinha / Bar**: Visualiza KDS por setor com timers, alertas sonoros e prioridades.
- **Entregador**: Recebe atribuições de despacho e atualiza status da rota.
- **Cliente Final**: Compra sem cadastro obrigatório na loja mobile-first, via WhatsApp ou escaneando o QR Code da mesa.
- **Administrador da Plataforma SaaS**: Gerencia tenants, planos, feature flags, incidentes e suporte auditado.

## 3. Requisitos Não-Funcionais Críticos
- Multi-tenancy real com PostgreSQL RLS (`FORCE ROW LEVEL SECURITY`) e `tenant_id` em toda entidade de negócio.
- Todos os cálculos monetários executados no backend em centavos inteiros (`*_cents`).
- Idempotência em checkout, webhooks e fila de impressão (falha de impressora nunca perde pedido).
- Visual Apple-like limpo (Bordô `#702C3B`, Off-white `#F7F5F2`, Branco `#FFFFFF`, Grafite `#252525`), sem gradientes e sem dashboards poluídos.
- Honestidade comercial e técnica: integrações sem credenciais reais reportam `sandbox_local` ou `awaiting_credentials`.
