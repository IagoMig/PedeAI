# PedeAí — Arquitetura e Operação do Atendente Inteligente de WhatsApp

## 1. Visão Geral da Arquitetura

O Atendente Inteligente de WhatsApp do PedeAí funciona **sem APIs externas de IA** (sem OpenAI, Gemini, Claude, Groq, OpenRouter ou Hugging Face). Ele utiliza um motor próprio e modular de interpretação de linguagem natural em português brasileiro (`src/server/modules/whatsapp/engine/`), conectado diretamente ao banco de dados oficial do PedeAí (PostgreSQL / Supabase).

### Separação de Infraestrutura (Vercel + Supabase + Worker Persistente)

- **Vercel (Serverless / Web)**:
  - Hospeda o frontend React (`/app/whatsapp`, `/app/whatsapp/configuracoes`), rotas REST serverless e endpoints de webhook.
  - **Importante**: Funções serverless da Vercel NÃO mantêm conexões WebSocket contínuas com o WhatsApp.
- **Supabase / PostgreSQL**:
  - Persiste sessões isoladas do Baileys (`whatsapp_auth_state`), canais (`whatsapp_channels`), conversas (`conversations`), mensagens (`messages`), estado/memória/carrinho (`bot_sessions`), configurações (`chatbot_settings`), sinônimos (`chatbot_synonyms`), fila com retry/DLQ (`chatbot_message_queue`) e auditoria (`chatbot_events`).
  - Isolamento estrito por `tenant_id` com `ENABLE ROW LEVEL SECURITY` e `FORCE ROW LEVEL SECURITY`.
- **Worker Persistente (`src/server/modules/whatsapp/worker.ts`)**:
  - Processo Node.js contínuo responsável por manter um socket Baileys **isolado por restaurante**, gerar QR Codes, reconectar automaticamente, agrupar mensagens consecutivas (`MessageDebouncer`), executar o motor conversacional, enviar o PDF oficial do cardápio e drenar a fila de envios/notificações de status.

---

## 2. Como Executar Localmente

1. Instale as dependências:
   ```powershell
   npm.cmd install
   ```
2. Aplique as migrations no PostgreSQL / Supabase (ou PGlite local):
   ```powershell
   npm.cmd run db:migrate
   ```
3. Em um terminal, inicie a plataforma web + API:
   ```powershell
   npm.cmd run dev
   ```
4. Em outro terminal, inicie o Worker Persistente do WhatsApp:
   ```powershell
   npm.cmd run whatsapp:worker
   ```
5. No painel do restaurante, acesse **WhatsApp → Conexão e Status**, clique em **Conectar WhatsApp** e escaneie o QR Code no aplicativo do WhatsApp.

---

## 3. Como Hospedar o Worker Persistente em Produção

O worker deve rodar em um provedor com suporte a processos persistentes (sem exigir computador local ligado), como **Railway**, **Render (Background Worker)**, **Fly.io** ou **VPS Linux/Docker**:

1. Configure as mesmas variáveis de ambiente do backend principal:
   - `DATABASE_URL` (string de conexão PostgreSQL do Supabase com permissões de serviço para o worker)
   - `UPLOAD_DIR` (diretório gravável para cache de PDFs do cardápio, ex: `/tmp/pedeai-uploads` ou volume persistente)
   - `BAILEYS_LOG_LEVEL` (opcional, padrão `silent`)
2. Comando de build:
   ```bash
   npm ci && npm run build:server
   ```
3. Comando de start do worker:
   ```bash
   npm run whatsapp:worker:start
   ```

---

## 4. Aviso sobre Integração Não Oficial e Migração Futura

- A biblioteca `@whiskeysockets/baileys` conecta-se via protocolo Web não oficial do WhatsApp. O uso desse método pode violar os Termos de Serviço do WhatsApp e está sujeito a desconexões ou bloqueios pelo provedor.
- Não há qualquer mecanismo para burlar limites ou bloqueios do WhatsApp.
- Toda a inteligência conversacional (`src/server/modules/whatsapp/engine/*`) é completamente desacoplada do transporte Baileys, e o webhook oficial da Meta (`/api/v1/webhooks/whatsapp/meta` com verificação HMAC-SHA256) já está integrado ao mesmo motor, permitindo migração transparente para a **WhatsApp Business Cloud API Oficial** quando desejado.

---

## 5. Melhoria Opcional com Modelo Open-Source Auto-Hospedado

O funcionamento completo **não exige** nenhum modelo de linguagem externo ou local. Caso no futuro o PedeAí deseje acoplar um classificador semântico open-source rodando em infraestrutura própria (ex: serviço HTTP interno com ONNX/Transformers em rede privada), basta plugá-lo como enriquecedor opcional antes de `classifyMessage()` em `src/server/modules/whatsapp/engine/intent-classifier.ts`, mantendo todas as validações de cardápio, preços, estoque, taxas e confirmação 100% determinísticas no backend.
