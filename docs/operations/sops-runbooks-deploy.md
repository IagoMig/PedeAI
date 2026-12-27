# PedeAí — SOPs, Runbooks, Deploy e Gestão de Incidentes (Operations / DevOps / SRE)

Este documento define os procedimentos operacionais padrão (SOPs) para deploy, gestão de ambientes, backups, rollback, monitoramento e resposta a incidentes do **PedeAí** e do aplicativo Windows **PedeAí Print Bridge**.

---

## 1. Ambientes e Isolamento

| Ambiente | Banco de Dados | Credenciais Externas | Uso |
| --- | --- | --- | --- |
| **Desenvolvimento (`development`)** | `@electric-sql/pglite` real em `./data/pgdata` (sem Docker) | Vazias (`sandbox_local` / `awaiting_credentials`) | Desenvolvimento local, testes unitários/integrados e demos offline |
| **Homologação (`staging`)** | Projeto Supabase/PostgreSQL 17 dedicado (**separado de prod**) | Chaves de teste/sandbox (Stripe test, Meta test number, Resend test) | Validação de migrations, E2E, testes de RLS e release candidate |
| **Produção (`production`)** | Supabase PostgreSQL 17 dedicado (PITR e backups habilitados) | Credenciais reais em cofre de secrets (nunca no Git) | Clientes ativos e dados reais |

### Regras Inegociáveis de Segredos e Configuração
- Nunca commitar `.env`, tokens Meta, chaves `STRIPE_*`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET` ou `WEBHOOK_SIGNING_SECRET`.
- Em `production`, `SESSION_SECRET` e `WEBHOOK_SIGNING_SECRET` devem ter no mínimo **64 caracteres hexadecimais aleatórios** distintos entre ambientes.
- `DATABASE_URL` preenchida ativa automaticamente o pool `pg` (Supabase/PostgreSQL); nunca apontar staging para o banco de produção.
- Conferir `.env.example` a cada nova integração para manter paridade de nomes de variáveis.

---

## 2. Pipeline CI/CD e Checklist de Deploy

### 2.1 Portões Obrigatórios (CI antes do Merge)
No ambiente Windows PowerShell 5.1 local, executar sem `&&`/`||`:
```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```
Critérios de aprovação:
1. `tsc --noEmit` sem erros.
2. Suite `vitest run` 100% verde (incluindo testes de isolamento multi-tenant/RLS e cálculos financeiros em centavos inteiros).
3. Build cliente (`vite build`) e servidor (`tsc -p tsconfig.server.json`) concluídos sem erro.
4. Revisão manual de qualquer nova migration em `supabase/migrations/` verificando:
   - `tenant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE` em toda tabela de negócio.
   - `ENABLE ROW LEVEL SECURITY` e `FORCE ROW LEVEL SECURITY`.
   - Políticas RLS explícitas e índices compostos iniciando por `(tenant_id, ...)`.
   - Ausência de valores monetários em `FLOAT`/`NUMERIC` impreciso (padrão `*_cents INTEGER`).

### 2.2 SOP de Deploy em Produção
1. **Janela preferencial**: evitar horário de pico de restaurantes (evitar 11h30–14h00 e 18h30–22h30 BRT, especialmente sexta a domingo). Preferir **terça a quinta, 05h00–08h00 BRT**.
2. **Validar em `staging`** primeiro (smoke test dos fluxos críticos).
3. **Confirmar backup pré-deploy**: validar ponto de restauração (PITR) ou disparar snapshot manual no Supabase antes de aplicar migrations destrutivas ou estruturais.
4. **Aplicar migrations** (preferir padrão *expand-and-contract*: adicionar colunas opcionais primeiro; remover colunas antigas apenas em deploy posterior):
   - Executar `npm.cmd run db:migrate` apontando para o banco alvo com role administrativa.
5. **Publicar nova versão** da aplicação (frontend Vite + servidor Express/Node).
6. **Smoke Test Pós-Deploy (até 10 min)**:
   - [ ] Health check HTTP `200 OK` na API e carregamento da página inicial.
   - [ ] Login de conta smoke dedicada (tenant de teste interno).
   - [ ] Carregamento de loja pública e cálculo de frete/subtotal no backend.
   - [ ] Conexão SSE em `/app` recebendo eventos sem erro no console/log.
   - [ ] Consulta rápida de status em `/app/impressao` e `/app/whatsapp` (status honesto exibido).
   - [ ] Verificação de ausência de pico de erros `5xx` nos logs nos primeiros 15 minutos.
7. **Build do PedeAí Print Bridge Windows** (quando houver alteração desktop):
   - Executar `npm.cmd run build:print-bridge`, validar geração de `apps/print-bridge/dist/PedeAiPrintBridge.exe`, testar pareamento (`pairing_code`), fila offline `node:sqlite`, impressão 58mm/80mm e reimpressão idempotente.
   - Incrementar versão semântica e manter instalador/versão anterior disponível para rollback.

---

## 3. Backups e Restauração PostgreSQL / Supabase

### 3.1 Política de Backup (Alvo Operacional)
| Tipo | Frequência | Retenção | Observação |
| --- | --- | --- | --- |
| Automático Diário (Supabase) | 1x/dia | Mín. 7–30 dias (conforme plano Supabase) | Verificar painel diariamente |
| Point-in-Time Recovery (PITR) | Contínuo (recomendado em produção ativa) | Mín. 7 dias | Permite recuperar para minuto anterior a erro lógico |
| Dump lógico criptografado off-site (`pg_dump`) | Semanal (ou pré-migration crítica) | 90 dias (bucket separado, acesso restrito) | Protege contra falha/exclusão acidental de projeto |
| Arquivos / Uploads (`UPLOAD_DIR` / Supabase Storage) | Versionamento ou sync diário | 30 dias | Imagens de cardápio e PDFs |

- **RPO alvo (Perda Máxima Aceitável de Dados):** até 24h (backup diário) na fase inicial; **<= 5 minutos** após ativação de PITR.
- **RTO alvo (Tempo Máximo de Restauração):** até **2 horas** para incidentes críticos de banco.

### 3.2 Runbook de Restauração (Drill Obrigatório Trimestral)
Um backup nunca testado não é um backup confiável. A cada trimestre, realizar simulação em **ambiente isolado de staging**:
1. Restaurar snapshot ou backup mais recente em nova instância PostgreSQL temporária.
2. Verificar contagem de linhas nas tabelas críticas (`restaurants`, `users`, `orders`, `order_items`, `print_jobs`, `audit_logs`).
3. Confirmar que RLS e `FORCE ROW LEVEL SECURITY` permanecem ativos após restauração.
4. Testar consulta de 1 pedido completo com cálculo em centavos batendo exatamente com o esperado.
5. Registrar data, duração total (RTO real medido), responsável e anomalias encontradas.
6. Em restauração **de emergência em produção**:
   - Ativar página/aviso de manutenção breve se houver risco de escrita divergente.
   - Executar restore para novo ponto/instância, atualizar `DATABASE_URL`, reiniciar API.
   - Validar fluxos críticos e reconciliar webhooks/pagamentos recebidos durante a janela de queda.

---

## 4. Procedimento de Rollback

### 4.1 Rollback de Aplicação (Sem Migration Quebrante)
1. Identificar versão estável imediatamente anterior na plataforma de hospedagem / tag Git.
2. Promover rollback instantâneo do deploy anterior.
3. Confirmar smoke test (login, pedido, OMS, SSE).
4. Abrir incidente interno e investigar causa raiz em `staging`.

### 4.2 Rollback com Migration de Banco
- **Regra de ouro**: não rodar `DROP COLUMN` / `DROP TABLE` no mesmo deploy que altera o código.
- Se a migration nova apenas adicionou coluna/índice opcional, fazer rollback apenas da aplicação.
- Se a migration corrompeu dados ou bloqueou gravações:
  1. Pausar criação de novos pedidos/webhooks temporariamente (retornar `503` com header `Retry-After` para fila externa reenviar).
  2. Executar script corretivo (*forward-fix*) revisado em par, **ou** restaurar via PITR para o minuto anterior ao deploy.
  3. Reprocessar eventos na fila/DLQ (`webhook_events`).

### 4.3 Rollback do PedeAí Print Bridge
- Manter binário anterior (`PedeAiPrintBridge-vX.Y.Z-prev.exe`) disponível para suporte.
- **Nunca apagar o arquivo local SQLite de fila offline** durante rollback/reinstalação, preservando `print_jobs` ainda não confirmados.

---

## 5. Logs, Alertas e Monitoramento

### 5.1 O que Monitorar Continuamente
| Camada | Métrica / Sinal | Gatilho de Alerta |
| --- | --- | --- |
| **API / Web** | Disponibilidade HTTP (ping externo a cada 1 min) | 2 falhas consecutivas → Alerta urgente |
| **API / Web** | Taxa de erros `5xx` | > 1% por 5 min → Investigar; > 5% → Sev-1/2 |
| **Latência** | p95 de criação de pedido e listagem OMS | > 1.500 ms sustentado por 5 min |
| **Banco (PG)** | Conexões ativas / CPU / disco | > 80% de capacidade → Planejar escala imediata |
| **Webhooks** | Eventos com status `retrying` ou `dlq` em `webhook_events` | Qualquer item em `dlq` > 5 min |
| **Impressão** | Bridges `offline` em horário operacional / `print_jobs` em `failed` | Notificação `printer.offline` para o restaurante; falha em massa (> 10% dos tenants) → Sev-2 |
| **WhatsApp / IA** | Status `error` em `whatsapp_channels` ou pico anormal de custo/latência LLM | Alerta para engenharia + fallback determinístico |
| **Segurança** | Erros repetidos de assinatura HMAC, tentativas 401/403 anômalas | Bloqueio / investigação imediata |

### 5.2 Regras de Logs (Segurança e LGPD)
- Usar logs estruturados (JSON) com `request_id`, `tenant_id` (UUID), `route`, `status_code`, `latency_ms`.
- **Proibido logar**: senhas, hashes de sessão, `SESSION_SECRET`, tokens Meta/Stripe/LLM, números de telefone completos ou endereços de clientes em texto livre desnecessário.

---

## 6. Gestão de Incidentes (Severidade, SLA e Comunicação)

Classificação alinhada à tabela `platform_incidents` (`minor`, `major`, `critical`):

| Severidade | Exemplo | Tempo de Resposta (Reconhecimento) | Atualização | Meta de Mitigação |
| --- | --- | --- | --- | --- |
| **Critical (`critical` / Sev-1)** | Queda total da plataforma, falha de criação de pedidos, suspeita de quebra de isolamento RLS ou vazamento de dados | <= 15 min | A cada 30 min | <= 2h |
| **Major (`major` / Sev-2)** | Falha em webhook de pagamento, fila de impressão travada para múltiplos tenants, erro geral no WhatsApp IA | <= 30 min | A cada 60 min | <= 4h |
| **Minor (`minor` / Sev-3)** | Degradação em relatório secundário, lentidão pontual, erro em recurso não crítico | <= 4h úteis | A cada 4h úteis | Próxima janela |

### Fluxo de Resposta
1. **Detectar e Registrar**: criar registro em `platform_incidents` (`status: investigating`).
2. **Designar Incident Commander (IC)**: uma pessoa coordena comunicação e decisão; outra executa investigação técnica.
3. **Conter antes de aperfeiçoar**: rollback rápido ou ativação de feature flag (`feature_flags` — ex.: desabilitar `whatsapp_ai_bot` ou `pdf_menu_importer` sem derrubar pedidos).
4. **Comunicar honestamente**: informar impacto, status atual (`identified` / `monitoring`) e workaround (ex.: operar KDS na tela enquanto fila de impressão reconecta). **Nunca esconder indisponibilidade.**
5. **Se envolver dados pessoais**: acionar imediatamente checklist de incidentes LGPD em `docs/legal/lgpd-and-legal-checklists.md`.
6. **Resolver e Pós-Morte (sem culpa)**: após `resolved`, registrar post-mortem em até 48h (linha do tempo, causa raiz, impacto real, ação preventiva com dono e prazo).

---

## 7. Playbook de Lançamento em Produção (Go-Live Checklist)

### Bloco A — Infraestrutura e Segurança
- [ ] Projeto Supabase/PostgreSQL de produção provisionado em região adequada (ex.: `sa-east-1` São Paulo).
- [ ] `SESSION_SECRET` e `WEBHOOK_SIGNING_SECRET` gerados com alta entropia (64+ hex).
- [ ] Todas as migrations (`0001` a `0008`+) aplicadas e auditadas (RLS + `FORCE ROW LEVEL SECURITY`).
- [ ] HTTPS/TLS forçado, cookies `HttpOnly` + `Secure` + `SameSite` validados.
- [ ] Backup automático confirmado + dump inicial verificado.
- [ ] Conta Platform Admin criada com senha forte e única (`PLATFORM_ADMIN_EMAIL` / `PLATFORM_ADMIN_PASSWORD`).

### Bloco B — Integrações (Honestidade de Status)
- [ ] E-mail transacional (`RESEND_API_KEY` ou SMTP) testado com envio real de recuperação de senha e convite.
- [ ] Provedor de pagamento SaaS configurado e webhook HMAC validado (ou explicitamente mantido em `sandbox_local` se pré-cobrança em piloto fechado).
- [ ] Meta WhatsApp Cloud API e provedor LLM testados com conta real — ou sinalizados como `awaiting_credentials` / `sandbox_local`.
- [ ] Download do `PedeAiPrintBridge.exe` testado em computador Windows limpo (verificar comportamento do SmartScreen).

### Bloco C — Comercial, Jurídico e Suporte
- [ ] Termos de Uso (`/termos`) e Política de Privacidade (`/privacidade`) revisados por advogado brasileiro e publicados.
- [ ] Caixa `privacidade@` e canal de suporte ativos com SLA definido.
- [ ] Primeiros 3 a 5 restaurantes em **piloto assistido** (acompanhamento próximo no primeiro fim de semana de pico antes de abrir aquisição em massa).
- [ ] Roteiro de onboarding e treinamento (`docs/operations/customer-success-onboarding.md`) compartilhado com o time de CS.
