# PedeAí Print Bridge

Aplicativo desktop Windows para impressão térmica **ESC/POS real** em bobinas de **58 mm (32 colunas)** e **80 mm (48 colunas)**, integrado à fila de pedidos do **PedeAí**.

Construído **sem dependências npm extras e sem `node-gyp`**:
- Daemon e fila local usando apenas built-ins do **Node.js 26** (`node:sqlite`, `node:http`, `node:net`, `node:crypto`, `node:fs`, `node:path`).
- Aplicativo nativo Windows (WinForms + Bandeja do Sistema + helper Win32 `winspool.Drv`) compilado em **C# .NET Framework 4.x** via `csc.exe`.

---

## Estrutura de Arquivos

- `src/escpos.ts`: Compilador ESC/POS real (CP860 / ASCII) para `kitchen`, `expedition`, `counter`, `table`, `payment_receipt` (com aviso **"CONFERÊNCIA — NÃO É DOCUMENTO FISCAL"**), `reprint` e `test`.
- `src/spool-queue.ts`: Fila persistente em SQLite (`node:sqlite` / `DatabaseSync`) com deduplicação por `idempotencyKey`/`remoteJobId`, estados (`pending`, `printing`, `printed`, `failed`), backoff exponencial (até 5 tentativas) e logs estruturados.
- `src/transports.ts`: Transportes `network` (TCP/IP raw porta 9100), `usb` (Windows Spooler RAW via `PedeAiPrintBridge.exe`) e `preview` (salva `.txt` e `.bin` em `data/previews/`).
- `src/bridge-daemon.ts`: Servidor HTTP local em `http://127.0.0.1:4789`, painel web de configuração/monitoramento e loop automático de heartbeat, polling e ACK.
- `windows/PedeAiPrintBridge.cs`: Interface WinForms minimalista, ícone na bandeja (`NotifyIcon`) e CLI `--raw-print` / `--list-printers`.
- `windows/build.ps1`: Script PowerShell 5.1 que compila `dist/PedeAiPrintBridge.exe`.

---

## 1. Compilar o Aplicativo Windows (`PedeAiPrintBridge.exe`)

No diretório raiz do repositório (PowerShell 5.1):

```powershell
npm.cmd run build:print-bridge
```

Saída esperada: `apps/print-bridge/dist/PedeAiPrintBridge.exe`.

---

## 2. Iniciar o Daemon Local

```powershell
npm.cmd run print-bridge:dev
```

Depois abra no navegador:

```
http://127.0.0.1:4789
```

Você também pode executar `apps/print-bridge/dist/PedeAiPrintBridge.exe` para manter o ícone na bandeja do Windows com atalho rápido para o painel e teste de impressão.

---

## 3. Pareamento com o PedeAí

1. No painel web do restaurante (**Impressão**), clique em gerar **Código de pareamento**.
2. No painel local do Print Bridge (`http://127.0.0.1:4789`):
   - Informe a **URL da API PedeAí** (ex.: `http://127.0.0.1:3000` em dev ou a URL HTTPS de produção).
   - Informe o **Nome do computador** (ex.: `PC Caixa Principal`).
   - Digite o **Código de pareamento** e clique em **Parear estação**.
3. O daemon realiza `POST /api/v1/print-bridge/pair`, salva o token em `apps/print-bridge/data/config.json` e inicia automaticamente:
   - Heartbeat periódico (`POST /api/v1/print-bridge/heartbeat`)
   - Polling de jobs (`GET /api/v1/print-bridge/jobs`)
   - Confirmação/falha (`POST /api/v1/print-bridge/jobs/:id/ack`)

> O token nunca é exibido completo na interface web local.

---

## 4. Configuração de Impressoras (58 mm / 80 mm)

### Modo Preview (sem impressora física)
Ideal para homologação segura. Cada job grava dois arquivos em `apps/print-bridge/data/previews/`:
- `.txt`: prévia visual UTF-8 exatamente com 32 ou 48 colunas.
- `.bin`: bytes ESC/POS brutos idênticos aos enviados para a impressora.

### Impressora USB Windows (Spooler RAW)
1. Instale o driver da impressora térmica (Epson TM-T20X, Elgin i9/i7, Bematech MP-4200, Daruma, etc.) no Windows.
2. No painel local, clique em **Atualizar** para listar as impressoras do Windows (`--list-printers`).
3. Selecione o transporte **USB Windows Spooler (RAW)**, escolha a impressora e a largura da bobina (**58 mm** ou **80 mm**).
4. Clique em **Salvar configuração** e depois em **Executar teste**.

### Impressora de Rede (TCP/IP Porta 9100)
1. Descubra o IP fixo da impressora na rede local (ex.: `192.168.0.100`).
2. Selecione o transporte **Rede TCP/IP (porta 9100)**.
3. Preencha IP/Host, porta `9100` e largura da bobina (**58 mm** ou **80 mm**).
4. Salve e execute um teste.

---

## 5. Uso via Linha de Comando do Helper `.exe`

```powershell
# Listar impressoras instaladas no Windows em JSON
.\apps\print-bridge\dist\PedeAiPrintBridge.exe --list-printers

# Enviar arquivo binário ESC/POS raw direto ao spooler Windows
.\apps\print-bridge\dist\PedeAiPrintBridge.exe --raw-print "EPSON TM-T20X Receipt" ".\apps\print-bridge\data\previews\teste.bin"
```

---

## 6. Troubleshooting

| Sintoma | Causa provável / Solução |
| --- | --- |
| **Helper USB: não compilado** | Execute `npm.cmd run build:print-bridge` para gerar `dist/PedeAiPrintBridge.exe`. |
| **Falha no pareamento (401)** | Código expirado (validade 30 min) ou já usado. Gere um novo código no painel PedeAí. |
| **OpenPrinter falhou** | Nome da impressora diferente do cadastrado no Windows ou spooler parado (`services.msc` → Spooler de Impressão). |
| **Acentos trocados na bobina** | Verifique se a impressora está configurada para tabela **CP860 / PC860 (Português)** ou altere `encoding` para `"ascii"` em `data/config.json`. |
| **Timeout TCP porta 9100** | Confira se o IP responde na rede (`Test-NetConnection <IP> -Port 9100`) e se o firewall permite saída na porta 9100. |
| **Job preso após queda de energia** | Na inicialização seguinte o daemon recupera automaticamente jobs em `printing` para `pending`. |
| **Job falhou 5 vezes** | Após o backoff exponencial (5s, 10s, 20s, 40s, 80s), o job fica em `failed` e envia ACK de falha ao painel. Clique em **Retentar** na fila local após corrigir a impressora. |
