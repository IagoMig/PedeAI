# PedeAí — AGENTS.md (Governança e Organização de Agentes)

Este repositório implementa o **PedeAí**, uma plataforma SaaS multi-tenant completa para gestão e operação de restaurantes, acompanhada pelo aplicativo desktop Windows **PedeAí Print Bridge**.

## Coordenação Executiva (CEO / CTO)
- **CEO (Orchestrator)**: Mantém visão do produto, prioriza milestones, resolve dependências, exige evidências concretas antes de declarar qualquer item concluído e consolida relatórios executivos.
- **CTO**: Governa arquitetura técnica, stack TypeScript/React/PostgreSQL/RLS, integrações via adapters, segurança e qualidade de código.
- **Regra de Concorrência**: Não executar múltiplos agentes editando os mesmos arquivos simultaneamente. Subagentes de escrita possuem escopo de diretório isolado.

## Estrutura dos 19 Papéis Especializados
Detalhes completos em [agent-charters.md](docs/organization/agent-charters.md):
1. CEO — Chief Executive Officer / Orchestrator
2. CTO — Chief Technology Officer
3. CPO — Chief Product Officer
4. UX/UI Design Lead
5. Software Architect
6. Frontend Engineering Team
7. Backend Engineering Team
8. Supabase / Database Engineer
9. AI Engineer
10. Marketing Director — CMO
11. CFO — Chief Financial Officer
12. Sales / Business Development
13. Customer Success
14. QA Engineer
15. Security Engineer
16. DevOps / SRE
17. Legal / Privacy Advisor
18. Operations Manager
19. Brand / Content Agent

## Regras Obrigatórias do Repositório
- **Design System**: Seguir rigorosamente `.agents/rules/design-system.md` (Bordô `#702C3B`, Off-white `#F7F5F2`, Branco `#FFFFFF`, Grafite `#252525`, Cinza `#6B6B6B`, Bordas `#E5E3DF`; ZERO gradientes, ZERO neon, ZERO cards dentro de cards, glassmorphism sutil apenas em modais/popovers/menus flutuantes).
- **Segurança e Multi-Tenancy**: Seguir rigorosamente `.agents/rules/security-and-multitenancy.md` (`tenant_id`, RLS com `FORCE ROW LEVEL SECURITY`, cálculo financeiro em centavos inteiros no backend, RBAC server-side, adapters honestos sem fingir integrações ou pagamentos reais).
- **Windows PowerShell 5.1**: Usar `npm.cmd` e `npx.cmd`. Não usar `&&`/`||`. Não adicionar dependências nativas `node-gyp`.
- **Evidência Obrigatória**: Ao final de cada milestone, classificar entregas em: *Implementado*, *Testado*, *Integrado*, *Mock/Sandbox*, *Aguardando credenciais*, *Pendente de revisão*.
