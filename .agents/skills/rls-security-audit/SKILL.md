---
name: rls-security-audit
description: Audita isolamento multi-tenant PostgreSQL RLS, RBAC, webhooks HMAC, integridade financeira no backend e conformidade LGPD.
---

# RLS & Security Audit Skill

1. Verificar que todas as tabelas com `tenant_id` em `supabase/migrations/` possuem `ENABLE ROW LEVEL SECURITY` e `FORCE ROW LEVEL SECURITY`.
2. Confirmar que nenhuma rota `/api/v1/tenant/*` confia em `tenant_id` do body/query/params.
3. Confirmar que `orders`, `cart/calculate`, `coupons`, `tabs`, `payments` recalculam preços e descontos no backend em centavos inteiros.
4. Confirmar que o acesso administrativo de suporte em `/api/v1/platform/*` exige justificativa auditada em `audit_logs`.
5. Confirmar que não há gradientes ou vazamentos visuais em `src/client`.
6. Rodar `npx.cmd vitest run tests/security/multitenancy-rls.test.ts` e reportar evidências.
