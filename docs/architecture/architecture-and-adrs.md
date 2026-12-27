# PedeAí — Arquitetura Técnica e ADRs

## Stack
- **Frontend**: React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + React Router v6 + Lucide React.
- **Backend**: Node.js 26 + Express 4 + TypeScript (ESM) + Zod v3 + Server-Sent Events (SSE).
- **Banco de Dados**: PostgreSQL 17 real — `@electric-sql/pglite` em desenvolvimento/testes locais (persistido em `./data/pgdata`) e `pg.Pool` para Supabase PostgreSQL quando `DATABASE_URL` é definido.
- **Desktop Windows**: `PedeAí Print Bridge` em TypeScript/Node (`node:sqlite` para fila offline + ESC/POS 58mm/80mm + TCP 9100) acompanhado de launcher/spooler nativo WinForms C# (`winspool.Drv`) compilado com `csc.exe` para `apps/print-bridge/dist/PedeAiPrintBridge.exe`.

## ADRs Principais
- **ADR-001 (PGlite + Supabase PG Dual Runner)**: Garante execução real de PostgreSQL 17, JSONB, índices compostos e `FORCE ROW LEVEL SECURITY` tanto localmente sem Docker quanto em produção no Supabase. Usa `AsyncMutex` no runner PGlite para impedir intercalação de `SET LOCAL ROLE` e `set_config` entre requisições concorrentes.
- **ADR-002 (Centavos Inteiros no Backend)**: Evita erros de ponto flutuante e manipulação de preços no frontend.
- **ADR-003 (Adapters Honestos de Integração)**: WhatsApp Cloud API, Pagamentos (Stripe/MercadoPago/Asaas), LLM (Gemini/OpenAI), Email (Resend/SMTP) e Geo (IBGE/BrasilAPI/ViaCEP) implementam contratos tipados com status explícito.
- **ADR-004 (Fila Assíncrona e Idempotência de Impressão)**: Falhas de rede ou impressora desligada jamais bloqueiam a criação do pedido.
