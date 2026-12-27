# PedeAí — Organização de Agentes Especializados (19 Papéis)

Sob coordenação do **CEO** e do **CTO**, o PedeAí estrutura sua execução nos 19 papéis definidos no Prompt Mestre:

| # | Papel | Escopo Principal | Entregáveis Concretos |
|---|---|---|---|
| 1 | CEO — Orchestrator | Coordenação, prioridades, roadmap, governança | `AGENTS.md`, `docs/reports/executive-milestone-reports.md` |
| 2 | CTO | Arquitetura técnica, stack, qualidade, integrações | `docs/architecture/architecture-and-adrs.md`, `package.json`, `tsconfig.json` |
| 3 | CPO | PRD, user stories, critérios de aceite, backlog | `docs/product/PRD.md`, `docs/product/backlog-and-roadmap.md` |
| 4 | UX/UI Design Lead | Design system Apple-like, bordô `#702C3B`, acessibilidade | `docs/design/design-system.md`, `src/client/design-system/` |
| 5 | Software Architect | Modularidade, multi-tenancy, APIs, eventos internos | `src/server/modules/`, `src/shared/` |
| 6 | Frontend Engineering Team | Site, onboarding, painel, loja, PDV, KDS, salão, CRM | `src/client/pages/`, `src/client/components/` |
| 7 | Backend Engineering Team | APIs REST `/api/v1`, regras de negócio, centavos inteiros | `src/server/modules/*`, `src/server/index.ts` |
| 8 | Supabase / Database Engineer | PostgreSQL, migrations, índices, RLS, isolamento | `supabase/migrations/0001..0008.sql`, `src/server/db/` |
| 9 | AI Engineer | WhatsApp IA padronizada, tool calling, extração PDF | `src/server/modules/whatsapp/ai-agent.ts`, `src/server/modules/ai/` |
| 10 | Marketing Director — CMO | Posicionamento, SEO, landing page, aquisição | `src/client/pages/public-site/`, `docs/business/cmo-sales-gtm-playbook.md` |
| 11 | CFO | Modelagem SaaS, planos, custos IA/infra/WhatsApp, margem | `docs/business/cfo-saas-financial-model.md` |
| 12 | Sales / Business Development | Funil comercial, leads, roteiro de demo | `docs/business/cmo-sales-gtm-playbook.md`, `/contato` |
| 13 | Customer Success | Onboarding, retenção, base de conhecimento, suporte | `docs/operations/customer-success-onboarding.md`, `/ajuda` |
| 14 | QA Engineer | Testes unitários, integração, RLS, checkout, impressão | `tests/**` |
| 15 | Security Engineer | Threat modeling, OWASP, RLS, HMAC, LGPD, auditoria | `.agents/rules/security-and-multitenancy.md`, auditoria final |
| 16 | DevOps / SRE | CI/CD, logs estruturados, backups, rollback, health | `docs/operations/sops-runbooks-deploy.md`, `/api/v1/health` |
| 17 | Legal / Privacy Advisor | Checklists LGPD, Termos, Privacidade, retenção | `docs/legal/lgpd-and-legal-checklists.md`, `/termos`, `/privacidade` |
| 18 | Operations Manager | SOPs, playbooks, lançamento, gestão de incidentes | `docs/operations/sops-runbooks-deploy.md` |
| 19 | Brand / Content Agent | Identidade verbal, microcopy, honestidade comercial | Copy do site institucional e do painel em português BR |
