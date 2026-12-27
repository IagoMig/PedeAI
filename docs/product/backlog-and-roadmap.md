# PedeAí — Backlog Priorizado e Roadmap de Milestones

| Milestone | Escopo | Prioridade | Dependências |
|---|---|---|---|
| M0 — Descoberta | Governança, agentes, PRD, arquitetura, design system | P0 | — |
| M1 — Fundação | Migrations PostgreSQL + RLS, Auth, RBAC, Design System, Site Institucional | P0 | M0 |
| M2 — Cardápio & Loja | Onboarding, PDF Menu Importer, Catálogo completo, Loja Pública, Carrinho & Checkout | P0 | M1 |
| M3 — Pedidos (OMS) | OMS 10 canais, SSE tempo real, alerta sonoro, Dashboard 4 blocos, Notificações | P0 | M2 |
| M4 — WhatsApp IA | Webhook Meta HMAC, Agente IA padronizado com tool calling, Handoff, Simulador | P0 | M3 |
| M5 — Impressão | Fila cloud idempotente, pareamento, App Windows C# + Node `PedeAí Print Bridge` | P0 | M3 |
| M6 — Delivery | Importação de bairros + fallback, entregadores, despacho, tracking público | P1 | M3 |
| M7 — Salão & PDV | Mesas, QR Code seguro, Garçom, Comandas, Reservas, PDV, Caixa, KDS | P1 | M3 |
| M8 — Estoque, CRM & Marketing | Ingredientes/Fichas Técnicas, CRM/LGPD, Cupons, Promoções, Fidelidade, Cashback | P1 | M3 |
| M9 — Financeiro & Minha Economia | Receitas, despesas, contas, conciliação, relatórios, Minha Economia | P0 | M3, M7, M8 |
| M10 — SaaS & Admin Console | Equipe/RBAC, API/Webhooks DLQ, Assinaturas, Console `/platform` auditado | P1 | M1..M9 |
| M11 — Qualidade & Produção | Docs CFO/CMO/Legal/Ops, Vitest (RLS/Int/Unit), Auditoria, Browser E2E, Relatório CEO | P0 | M0..M10 |
