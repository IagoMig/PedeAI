# PedeAí / Pedi — Arquitetura em Nuvem do Atendente de WhatsApp (Zero Máquina Local)

## 1. Visão Geral

A conexão de WhatsApp do Pedi opera **100% em nuvem**, podendo ser pareada (via QR Code ou Código de 8 dígitos) e utilizada a partir de **qualquer computador, tablet ou celular**, sem depender de nenhum computador local ligado.

### Arquitetura Dual-Engine em Nuvem

1. **Container 24/7 na Vercel (`Vercel Daemons` via `Dockerfile.worker` em `vercel.json`)**:
   - Declarado na chave `daemons.whatsapp-worker` do `vercel.json` na região `iad1` (próxima ao banco Supabase PostgreSQL).
   - Mantém os WebSockets do WhatsApp (`@whiskeysockets/baileys`) ativos 24/7 na infraestrutura da Vercel, com `livenessProbe` HTTP interno em `:8080/healthz` e encerramento gracioso (`SIGTERM`) que descarrega todas as chaves criptográficas no PostgreSQL antes de liberar o lease.
2. **Motor Autônomo Embutido no Backend (`Vercel Fluid Compute` com `maxDuration: 300`)**:
   - Incorporado automaticamente ao servidor da API (`api/index.ts` e `src/server/index.ts`).
   - Sempre que nenhum container `daemon` dedicado estiver segurando o lease no PostgreSQL (por exemplo, em ambientes Preview, durante rollouts ou no desenvolvimento em terminal único), a própria instância Fluid Compute assume o lease automaticamente, conecta ao WhatsApp direto da nuvem e retorna o QR Code ou Código de 8 dígitos na resposta HTTP em poucos segundos.
3. **Coordenação Distribuída por Leases no PostgreSQL (`0020_whatsapp_cloud_runtime.sql`)**:
   - A tabela `public.whatsapp_worker_nodes` e as colunas `lease_owner`, `lease_mode` e `lease_expires_at` em `public.whatsapp_channels` garantem exclusão mútua entre instâncias para evitar conflitos `connectionReplaced` (`440`).
   - Todas as credenciais Signal por restaurante ficam isoladas em `public.whatsapp_auth_state` com `ENABLE ROW LEVEL SECURITY` e `FORCE ROW LEVEL SECURITY`.

## 2. Operação no Painel

1. Acesse `/app/whatsapp` de qualquer navegador ou dispositivo.
2. Clique em **Conectar WhatsApp** para gerar o QR Code na nuvem, ou informe o telefone com DDD em **Conectar sem QR Code (Código de 8 dígitos)** e clique em **Gerar código**.
3. Escaneie o QR Code ou digite o código de 8 dígitos no celular do restaurante. A sessão fica salva no PostgreSQL em nuvem e reconecta automaticamente.
