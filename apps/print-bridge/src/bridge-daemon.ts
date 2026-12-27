/**
 * Daemon local PedeAí Print Bridge — HTTP em http://127.0.0.1:4789
 * Fornece painel web limpo (paleta oficial PedeAí, zero gradientes),
 * pareamento com a API PedeAí (/api/v1/print-bridge/pair),
 * configuração de impressoras USB/Rede 58mm/80mm, teste de impressão,
 * fila local persistente (node:sqlite) e loop automático de heartbeat/polling/ack.
 *
 * Sem dependências externas — apenas built-ins do Node 26.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  compileTicket,
  type PaperWidthMm,
  type PrintTicketInput,
  type TicketType,
} from './escpos.js';
import { SpoolQueue, type SpoolJob } from './spool-queue.js';
import {
  DEFAULT_HELPER_EXE,
  DEFAULT_PREVIEW_DIR,
  DEFAULT_TMP_DIR,
  listWindowsPrinters,
  sendToTransport,
  type TransportType,
} from './transports.js';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(THIS_DIR, '..');
const DATA_DIR = path.join(APP_ROOT, 'data');
const CONFIG_PATH = process.env.PRINT_BRIDGE_CONFIG || path.join(DATA_DIR, 'config.json');
const DB_PATH = process.env.PRINT_BRIDGE_DB || path.join(DATA_DIR, 'spool-queue.sqlite');
const LISTEN_HOST = process.env.PRINT_BRIDGE_HOST || '127.0.0.1';
const LISTEN_PORT = Number(process.env.PRINT_BRIDGE_PORT || 4789);
const BRIDGE_VERSION = '1.0.0';

interface BridgeConfig {
  apiBaseUrl: string;
  bridgeId: string | null;
  tenantId: string | null;
  bridgeName: string;
  token: string | null;
  printer: {
    name: string;
    transport: TransportType;
    host: string;
    port: number;
    paperWidthMm: PaperWidthMm;
    autoCut: boolean;
    openDrawerOnReceipt: boolean;
    encoding: 'cp860' | 'ascii';
  };
  pollIntervalMs: number;
  heartbeatIntervalMs: number;
  previewDir: string;
}

interface RemotePrintJob {
  id: string;
  tenant_id?: string | null;
  order_id?: string | null;
  idempotency_key?: string | null;
  ticket_type?: string | null;
  sector?: string | null;
  paper_width_mm?: number | null;
  payload?: string | Record<string, unknown> | null;
  is_reprint?: boolean | null;
  printer_name?: string | null;
  connection_type?: string | null;
  printer_address?: string | null;
}

const VALID_TICKET_TYPES = new Set<TicketType>([
  'kitchen',
  'expedition',
  'counter',
  'table',
  'payment_receipt',
  'reprint',
  'test',
]);

function defaultConfig(): BridgeConfig {
  return {
    apiBaseUrl: process.env.PEDEAI_API_URL || 'http://127.0.0.1:3000',
    bridgeId: null,
    tenantId: null,
    bridgeName: os.hostname() || 'PC Caixa Windows',
    token: null,
    printer: {
      name: 'Preview Local',
      transport: 'preview',
      host: '',
      port: 9100,
      paperWidthMm: 80,
      autoCut: true,
      openDrawerOnReceipt: false,
      encoding: 'cp860',
    },
    pollIntervalMs: 4_000,
    heartbeatIntervalMs: 15_000,
    previewDir: DEFAULT_PREVIEW_DIR,
  };
}

function loadConfig(): BridgeConfig {
  const base = defaultConfig();
  try {
    if (!fs.existsSync(CONFIG_PATH)) {
      fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
      fs.writeFileSync(CONFIG_PATH, JSON.stringify(base, null, 2), 'utf8');
      return base;
    }
    const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) as Partial<BridgeConfig>;
    return {
      ...base,
      ...raw,
      printer: {
        ...base.printer,
        ...(raw.printer || {}),
        paperWidthMm: raw.printer?.paperWidthMm === 58 ? 58 : 80,
        port:
          Number.isInteger(raw.printer?.port) && Number(raw.printer?.port) > 0
            ? Number(raw.printer?.port)
            : 9100,
        transport:
          raw.printer?.transport === 'usb' || raw.printer?.transport === 'network'
            ? raw.printer.transport
            : 'preview',
        encoding: raw.printer?.encoding === 'ascii' ? 'ascii' : 'cp860',
      },
      pollIntervalMs: Math.max(2_000, Math.min(60_000, Number(raw.pollIntervalMs || base.pollIntervalMs))),
      heartbeatIntervalMs: Math.max(
        5_000,
        Math.min(120_000, Number(raw.heartbeatIntervalMs || base.heartbeatIntervalMs))
      ),
      previewDir: raw.previewDir || base.previewDir,
    };
  } catch {
    return base;
  }
}

function saveConfig(cfg: BridgeConfig): void {
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), 'utf8');
}

function maskToken(token: string | null): string | null {
  if (!token) return null;
  if (token.length <= 10) return '••••';
  return `${token.slice(0, 4)}••••${token.slice(-4)}`;
}

function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('URL da API deve usar http:// ou https://');
  }
  return parsed.toString().replace(/\/+$/, '');
}

function normalizeTicketType(raw?: string | null): TicketType {
  const lower = (raw || '').toLowerCase() as TicketType;
  if (VALID_TICKET_TYPES.has(lower)) return lower;
  return 'expedition';
}

function mapRemoteJobToTicket(remote: RemotePrintJob, cfg: BridgeConfig): PrintTicketInput {
  let payload: Record<string, unknown> = {};
  if (typeof remote.payload === 'string') {
    try {
      payload = JSON.parse(remote.payload) as Record<string, unknown>;
    } catch {
      payload = {};
    }
  } else if (remote.payload && typeof remote.payload === 'object') {
    payload = remote.payload;
  }

  const ticketType = normalizeTicketType(remote.ticket_type || (payload.ticketType as string | undefined));
  const widthRaw = remote.paper_width_mm ?? (payload.paperWidthMm as number | undefined) ?? cfg.printer.paperWidthMm;
  const paperWidthMm: PaperWidthMm = widthRaw === 58 ? 58 : 80;

  return {
    ...(payload as unknown as PrintTicketInput),
    ticketType,
    paperWidthMm,
    sector: remote.sector ?? (payload.sector as string | undefined) ?? null,
    isReprint: Boolean(remote.is_reprint || payload.isReprint || ticketType === 'reprint'),
    printerName: remote.printer_name || cfg.printer.name,
    autoCut: cfg.printer.autoCut,
    openDrawer: cfg.printer.openDrawerOnReceipt,
    encoding: cfg.printer.encoding,
  };
}

function buildSampleTicket(ticketType: TicketType, cfg: BridgeConfig): PrintTicketInput {
  const base = {
    ticketType,
    paperWidthMm: cfg.printer.paperWidthMm,
    restaurantName: 'PedeAí Restaurante Demo',
    restaurantCnpj: '00.000.000/0001-00',
    restaurantPhone: '(11) 99999-0000',
    printerName: cfg.printer.name,
    autoCut: cfg.printer.autoCut,
    openDrawer: cfg.printer.openDrawerOnReceipt,
    encoding: cfg.printer.encoding,
    printedAt: new Date().toISOString(),
  };

  if (ticketType === 'test') {
    return {
      ...base,
      nonFiscalNotice: 'TESTE — NÃO É DOCUMENTO FISCAL',
    };
  }

  const items = [
    {
      name: 'Burger Artesanal da Casa',
      quantity: 2,
      unitPriceCents: 3200,
      lineTotalCents: 6400,
      modifiers: [
        { name: 'Ponto ao ponto', priceCents: 0 },
        { name: 'Bacon crocante', priceCents: 600 },
      ],
      notes: 'Sem cebola em um dos lanches',
    },
    {
      name: 'Batata Rústica Grande',
      quantity: 1,
      unitPriceCents: 2200,
      lineTotalCents: 2200,
      modifiers: [],
      notes: null,
    },
    {
      name: 'Refrigerante Lata 350ml',
      quantity: 2,
      unitPriceCents: 700,
      lineTotalCents: 1400,
      modifiers: [],
      notes: 'Bem gelado',
    },
  ];

  return {
    ...base,
    orderNumber: 1042,
    tableNumber: ticketType === 'table' ? '07' : null,
    channel: ticketType === 'table' ? 'QR Mesa' : ticketType === 'counter' ? 'PDV Balcão' : 'Cardápio Digital',
    fulfillmentType:
      ticketType === 'table' ? 'dine_in' : ticketType === 'counter' ? 'counter' : 'delivery',
    sector: ticketType === 'kitchen' ? 'cozinha' : 'expedicao',
    customerName: 'Maria Oliveira',
    customerPhone: '(11) 98888-7777',
    deliveryAddress: ticketType === 'expedition' ? 'Rua das Flores, 240 — Apto 32' : null,
    neighborhood: ticketType === 'expedition' ? 'Centro' : null,
    items,
    subtotalCents: 10000,
    deliveryFeeCents: ticketType === 'expedition' ? 800 : 0,
    discountCents: 0,
    totalCents: ticketType === 'expedition' ? 10800 : 10000,
    paymentMethod: 'pix',
    paidAmountCents: ticketType === 'payment_receipt' ? 10000 : undefined,
    changeCents: 0,
    notes: 'Enviar guardanapos extras e sachês de ketchup.',
    isReprint: ticketType === 'reprint',
    reprintReason: ticketType === 'reprint' ? 'Conferência operacional do caixa' : null,
    operatorName: ticketType === 'reprint' ? 'Operador Caixa' : null,
    nonFiscalNotice: 'CONFERÊNCIA — NÃO É DOCUMENTO FISCAL',
  };
}

class PrintBridgeDaemon {
  private config: BridgeConfig;
  private readonly queue: SpoolQueue;
  private readonly startedAt = new Date().toISOString();
  private lastHeartbeatAt: string | null = null;
  private lastHeartbeatOk: boolean | null = null;
  private lastHeartbeatError: string | null = null;
  private lastPollAt: string | null = null;
  private lastPollError: string | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private processingQueue = false;
  private pollingRemote = false;
  private server: http.Server | null = null;

  constructor() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    this.config = loadConfig();
    this.queue = new SpoolQueue(DB_PATH);
    this.queue.resetStuckPrintingJobs();
    this.queue.log('info', 'daemon', `PedeAí Print Bridge v${BRIDGE_VERSION} iniciado`, {
      listen: `http://${LISTEN_HOST}:${LISTEN_PORT}`,
      transport: this.config.printer.transport,
      paperWidthMm: this.config.printer.paperWidthMm,
      helperExists: fs.existsSync(DEFAULT_HELPER_EXE),
    });
  }

  private getPublicStatus() {
    const stats = this.queue.getStats();
    return {
      ok: true,
      version: BRIDGE_VERSION,
      startedAt: this.startedAt,
      listenUrl: `http://${LISTEN_HOST}:${LISTEN_PORT}`,
      paired: Boolean(this.config.token && this.config.bridgeId),
      bridgeId: this.config.bridgeId,
      tenantId: this.config.tenantId,
      bridgeName: this.config.bridgeName,
      tokenPreview: maskToken(this.config.token),
      apiBaseUrl: this.config.apiBaseUrl,
      printer: this.config.printer,
      pollIntervalMs: this.config.pollIntervalMs,
      heartbeatIntervalMs: this.config.heartbeatIntervalMs,
      previewDir: this.config.previewDir,
      helperAvailable: fs.existsSync(DEFAULT_HELPER_EXE),
      helperPath: DEFAULT_HELPER_EXE,
      heartbeat: {
        lastAt: this.lastHeartbeatAt,
        ok: this.lastHeartbeatOk,
        error: this.lastHeartbeatError,
      },
      poll: {
        lastAt: this.lastPollAt,
        error: this.lastPollError,
      },
      queue: stats,
      hostOs: `${os.platform()} ${os.release()} (${os.arch()})`,
    };
  }

  private async sendHeartbeat(): Promise<void> {
    if (!this.config.token) return;
    const url = `${this.config.apiBaseUrl}/api/v1/print-bridge/heartbeat`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ version: BRIDGE_VERSION, status: 'online' }),
        signal: AbortSignal.timeout(8_000),
      });
      this.lastHeartbeatAt = new Date().toISOString();
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        this.lastHeartbeatOk = false;
        this.lastHeartbeatError = `HTTP ${res.status}: ${text.slice(0, 160)}`;
        this.queue.log('warn', 'heartbeat', `Falha no heartbeat (${res.status})`, {
          url,
          detail: text.slice(0, 200),
        });
        return;
      }
      this.lastHeartbeatOk = true;
      this.lastHeartbeatError = null;
    } catch (err) {
      this.lastHeartbeatAt = new Date().toISOString();
      this.lastHeartbeatOk = false;
      this.lastHeartbeatError = err instanceof Error ? err.message : 'Erro de conexão';
      this.queue.log('warn', 'heartbeat', `Heartbeat offline: ${this.lastHeartbeatError}`);
    }
  }

  private async pollRemoteJobs(): Promise<number> {
    if (!this.config.token || this.pollingRemote) return 0;
    this.pollingRemote = true;
    let enqueuedCount = 0;
    try {
      const url = `${this.config.apiBaseUrl}/api/v1/print-bridge/jobs`;
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.config.token}`,
        },
        signal: AbortSignal.timeout(10_000),
      });
      this.lastPollAt = new Date().toISOString();
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        this.lastPollError = `HTTP ${res.status}: ${text.slice(0, 160)}`;
        this.queue.log('warn', 'poll', `Falha ao buscar jobs (${res.status})`, {
          detail: text.slice(0, 200),
        });
        return 0;
      }
      const data = (await res.json()) as { jobs?: RemotePrintJob[] };
      const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
      this.lastPollError = null;

      for (const remote of jobs) {
        if (!remote?.id) continue;
        const ticketInput = mapRemoteJobToTicket(remote, this.config);
        const idempotencyKey = remote.idempotency_key || `remote:${remote.id}`;
        const { inserted } = this.queue.enqueue({
          idempotencyKey,
          remoteJobId: remote.id,
          tenantId: remote.tenant_id ?? this.config.tenantId,
          ticketType: ticketInput.ticketType,
          sector: ticketInput.sector ?? null,
          paperWidthMm: ticketInput.paperWidthMm,
          payload: ticketInput,
          printerName: this.config.printer.name,
          transportType: this.config.printer.transport,
        });
        if (inserted) enqueuedCount++;
      }
    } catch (err) {
      this.lastPollAt = new Date().toISOString();
      this.lastPollError = err instanceof Error ? err.message : 'Erro ao consultar fila remota';
      this.queue.log('warn', 'poll', `Erro no polling: ${this.lastPollError}`);
    } finally {
      this.pollingRemote = false;
    }
    return enqueuedCount;
  }

  private async executeJob(job: SpoolJob): Promise<{
    ok: boolean;
    previewText: string;
    detail: string;
    error?: string;
  }> {
    const compiled = compileTicket({
      ...job.payload,
      ticketType: job.ticketType,
      paperWidthMm: job.paperWidthMm || this.config.printer.paperWidthMm,
      printerName: this.config.printer.name,
      autoCut: this.config.printer.autoCut,
      openDrawer: this.config.printer.openDrawerOnReceipt,
      encoding: this.config.printer.encoding,
    });

    try {
      const result = await sendToTransport(
        {
          transport: this.config.printer.transport,
          printerName: this.config.printer.name,
          host: this.config.printer.host,
          port: this.config.printer.port,
          timeoutMs: 5_000,
          previewDir: this.config.previewDir,
          tempDir: DEFAULT_TMP_DIR,
          helperExePath: DEFAULT_HELPER_EXE,
        },
        compiled,
        { jobId: job.remoteJobId || job.id }
      );

      this.queue.markPrinted(job.id, {
        printerName: result.printerName,
        transportType: result.transport,
        previewBinPath: result.previewBinPath ?? null,
        previewTxtPath: result.previewTxtPath ?? null,
      });

      return { ok: true, previewText: compiled.text, detail: result.detail };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro desconhecido ao imprimir';
      this.queue.markFailed(job.id, message);
      return { ok: false, previewText: compiled.text, detail: message, error: message };
    }
  }

  private async flushPendingAcks(): Promise<void> {
    if (!this.config.token) return;
    const pendingAck = this.queue.listJobsNeedingAck(20);
    for (const job of pendingAck) {
      if (!job.remoteJobId) continue;
      const status = job.status === 'printed' ? 'printed' : 'failed';
      try {
        const res = await fetch(
          `${this.config.apiBaseUrl}/api/v1/print-bridge/jobs/${encodeURIComponent(job.remoteJobId)}/ack`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${this.config.token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              status,
              error: status === 'failed' ? job.lastError || 'Falha após 5 tentativas locais' : undefined,
            }),
            signal: AbortSignal.timeout(8_000),
          }
        );
        if (res.ok) {
          this.queue.markAcked(job.id);
          this.queue.log('info', 'ack', `ACK enviado (${status}) para job remoto ${job.remoteJobId}`);
        } else {
          this.queue.log('warn', 'ack', `ACK rejeitado (HTTP ${res.status}) para ${job.remoteJobId}`);
        }
      } catch (err) {
        this.queue.log(
          'warn',
          'ack',
          `Falha ao enviar ACK para ${job.remoteJobId}: ${err instanceof Error ? err.message : 'Erro de rede'}`
        );
      }
    }
  }

  private async processQueue(): Promise<void> {
    if (this.processingQueue) return;
    this.processingQueue = true;
    try {
      let processed = 0;
      while (processed < 10) {
        const due = this.queue.claimNextDueJob();
        if (!due) break;
        await this.executeJob(due);
        processed++;
      }
      await this.flushPendingAcks();
    } finally {
      this.processingQueue = false;
    }
  }

  private restartTimers(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);

    this.pollTimer = setInterval(() => {
      void (async () => {
        if (this.config.token) await this.pollRemoteJobs();
        await this.processQueue();
      })();
    }, this.config.pollIntervalMs);

    this.heartbeatTimer = setInterval(() => {
      void this.sendHeartbeat();
    }, this.config.heartbeatIntervalMs);
  }

  private async readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let total = 0;
      req.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > 512 * 1024) {
          reject(new Error('Payload excede 512KB'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        if (!raw) {
          resolve({});
          return;
        }
        try {
          const parsed = JSON.parse(raw) as unknown;
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            reject(new Error('JSON inválido'));
            return;
          }
          resolve(parsed as Record<string, unknown>);
        } catch {
          reject(new Error('Corpo JSON inválido'));
        }
      });
      req.on('error', reject);
    });
  }

  private sendJson(res: http.ServerResponse, statusCode: number, data: unknown): void {
    const body = JSON.stringify(data);
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(body);
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const urlObj = new URL(req.url || '/', `http://${LISTEN_HOST}:${LISTEN_PORT}`);
    const pathname = urlObj.pathname;
    const method = (req.method || 'GET').toUpperCase();

    try {
      if (method === 'GET' && pathname === '/') {
        const html = renderDashboardHtml();
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(html);
        return;
      }

      if (method === 'GET' && pathname === '/api/status') {
        this.sendJson(res, 200, this.getPublicStatus());
        return;
      }

      if (method === 'GET' && pathname === '/api/printers') {
        const result = await listWindowsPrinters(DEFAULT_HELPER_EXE);
        this.sendJson(res, 200, result);
        return;
      }

      if (method === 'GET' && pathname === '/api/queue') {
        const limit = Number(urlObj.searchParams.get('limit') || 50);
        this.sendJson(res, 200, {
          stats: this.queue.getStats(),
          jobs: this.queue.listJobs(limit).map((j) => ({
            id: j.id,
            idempotencyKey: j.idempotencyKey,
            remoteJobId: j.remoteJobId,
            ticketType: j.ticketType,
            sector: j.sector,
            paperWidthMm: j.paperWidthMm,
            status: j.status,
            attempts: j.attempts,
            maxAttempts: j.maxAttempts,
            nextRetryAt: j.nextRetryAt,
            lastError: j.lastError,
            printerName: j.printerName,
            transportType: j.transportType,
            hasPreview: Boolean(j.previewTxtPath && fs.existsSync(j.previewTxtPath)),
            previewTxtPath: j.previewTxtPath,
            createdAt: j.createdAt,
            updatedAt: j.updatedAt,
            printedAt: j.printedAt,
            ackedAt: j.ackedAt,
          })),
        });
        return;
      }

      const previewMatch = pathname.match(/^\/api\/queue\/([^/]+)\/preview$/);
      if (method === 'GET' && previewMatch) {
        const jobId = decodeURIComponent(previewMatch[1]);
        const job = this.queue.getJob(jobId);
        if (!job) {
          this.sendJson(res, 404, { error: 'Job não encontrado.' });
          return;
        }
        if (job.previewTxtPath && fs.existsSync(job.previewTxtPath)) {
          const text = fs.readFileSync(job.previewTxtPath, 'utf8');
          this.sendJson(res, 200, { jobId: job.id, text, path: job.previewTxtPath });
          return;
        }
        const compiled = compileTicket({
          ...job.payload,
          ticketType: job.ticketType,
          paperWidthMm: job.paperWidthMm,
        });
        this.sendJson(res, 200, { jobId: job.id, text: compiled.text, path: null });
        return;
      }

      const retryMatch = pathname.match(/^\/api\/queue\/([^/]+)\/retry$/);
      if (method === 'POST' && retryMatch) {
        const jobId = decodeURIComponent(retryMatch[1]);
        const updated = this.queue.retryManually(jobId);
        if (!updated) {
          this.sendJson(res, 400, { error: 'Apenas jobs com status failed podem receber retry manual.' });
          return;
        }
        void this.processQueue();
        this.sendJson(res, 200, { ok: true, job: updated });
        return;
      }

      if (method === 'GET' && pathname === '/api/logs') {
        const limit = Number(urlObj.searchParams.get('limit') || 80);
        this.sendJson(res, 200, { logs: this.queue.listLogs(limit) });
        return;
      }

      if (method === 'POST' && pathname === '/api/pair') {
        const body = await this.readJsonBody(req);
        const pairingCode = String(body.pairingCode || '').trim().toUpperCase();
        if (pairingCode.length < 4 || pairingCode.length > 16) {
          this.sendJson(res, 400, { error: 'Código de pareamento inválido (4 a 16 caracteres).' });
          return;
        }
        const apiBaseUrl = body.apiBaseUrl
          ? normalizeBaseUrl(String(body.apiBaseUrl))
          : this.config.apiBaseUrl;
        const name = String(body.name || this.config.bridgeName || os.hostname()).trim().slice(0, 80);

        const pairRes = await fetch(`${apiBaseUrl}/api/v1/print-bridge/pair`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pairingCode,
            hostOs: `Windows (${os.platform()} ${os.release()})`,
            version: BRIDGE_VERSION,
            name,
          }),
          signal: AbortSignal.timeout(12_000),
        });

        const payload = (await pairRes.json().catch(() => ({}))) as {
          bridgeId?: string;
          tenantId?: string;
          token?: string;
          name?: string;
          error?: string;
        };

        if (!pairRes.ok || !payload.token || !payload.bridgeId) {
          this.queue.log('warn', 'pair', `Pareamento recusado (${pairRes.status}): ${payload.error || 'sem detalhe'}`);
          this.sendJson(res, pairRes.ok ? 502 : pairRes.status, {
            error: payload.error || 'Falha ao parear com a API PedeAí.',
          });
          return;
        }

        this.config.apiBaseUrl = apiBaseUrl;
        this.config.bridgeId = payload.bridgeId;
        this.config.tenantId = payload.tenantId ?? null;
        this.config.bridgeName = payload.name || name;
        this.config.token = payload.token;
        saveConfig(this.config);

        this.queue.log('info', 'pair', `Pareado com sucesso ao tenant ${this.config.tenantId ?? 'desconhecido'}`, {
          bridgeId: this.config.bridgeId,
          apiBaseUrl: this.config.apiBaseUrl,
        });

        void this.sendHeartbeat();
        void this.pollRemoteJobs().then(() => this.processQueue());

        this.sendJson(res, 200, { ok: true, status: this.getPublicStatus() });
        return;
      }

      if (method === 'POST' && pathname === '/api/unpair') {
        this.config.token = null;
        this.config.bridgeId = null;
        this.config.tenantId = null;
        this.lastHeartbeatOk = null;
        this.lastHeartbeatError = null;
        saveConfig(this.config);
        this.queue.log('info', 'pair', 'Print Bridge despareado localmente.');
        this.sendJson(res, 200, { ok: true, status: this.getPublicStatus() });
        return;
      }

      if (method === 'POST' && pathname === '/api/config') {
        const body = await this.readJsonBody(req);
        if (body.apiBaseUrl !== undefined) {
          this.config.apiBaseUrl = normalizeBaseUrl(String(body.apiBaseUrl));
        }
        if (body.bridgeName !== undefined) {
          this.config.bridgeName = String(body.bridgeName).trim().slice(0, 80) || os.hostname();
        }
        if (body.printer && typeof body.printer === 'object') {
          const p = body.printer as Record<string, unknown>;
          const transport: TransportType =
            p.transport === 'usb' || p.transport === 'network' || p.transport === 'preview'
              ? p.transport
              : this.config.printer.transport;
          const paperWidthMm: PaperWidthMm =
            Number(p.paperWidthMm) === 58 ? 58 : Number(p.paperWidthMm) === 80 ? 80 : this.config.printer.paperWidthMm;
          const portNum = Number(p.port ?? this.config.printer.port);
          const port = Number.isInteger(portNum) && portNum > 0 && portNum <= 65535 ? portNum : 9100;
          const host = p.host !== undefined ? String(p.host).trim().slice(0, 120) : this.config.printer.host;
          const name = p.name !== undefined ? String(p.name).trim().slice(0, 160) : this.config.printer.name;

          if (transport === 'network' && !host) {
            this.sendJson(res, 400, { error: 'Informe o endereço IP/host para impressora de rede.' });
            return;
          }
          if (transport === 'usb' && !name) {
            this.sendJson(res, 400, { error: 'Selecione ou informe o nome da impressora USB Windows.' });
            return;
          }

          this.config.printer = {
            ...this.config.printer,
            transport,
            paperWidthMm,
            host,
            port,
            name: name || (transport === 'preview' ? 'Preview Local' : name),
            autoCut: p.autoCut !== undefined ? Boolean(p.autoCut) : this.config.printer.autoCut,
            openDrawerOnReceipt:
              p.openDrawerOnReceipt !== undefined
                ? Boolean(p.openDrawerOnReceipt)
                : this.config.printer.openDrawerOnReceipt,
            encoding: p.encoding === 'ascii' ? 'ascii' : p.encoding === 'cp860' ? 'cp860' : this.config.printer.encoding,
          };
        }
        if (body.pollIntervalMs !== undefined) {
          this.config.pollIntervalMs = Math.max(2_000, Math.min(60_000, Number(body.pollIntervalMs)));
        }
        if (body.heartbeatIntervalMs !== undefined) {
          this.config.heartbeatIntervalMs = Math.max(5_000, Math.min(120_000, Number(body.heartbeatIntervalMs)));
        }

        saveConfig(this.config);
        this.restartTimers();
        this.queue.log('info', 'config', 'Configuração atualizada', {
          transport: this.config.printer.transport,
          printerName: this.config.printer.name,
          paperWidthMm: this.config.printer.paperWidthMm,
        });
        this.sendJson(res, 200, { ok: true, status: this.getPublicStatus() });
        return;
      }

      if (method === 'POST' && pathname === '/api/test-print') {
        const body = await this.readJsonBody(req);
        const ticketType = normalizeTicketType(String(body.ticketType || 'test'));
        const paperWidthMm: PaperWidthMm =
          Number(body.paperWidthMm) === 58
            ? 58
            : Number(body.paperWidthMm) === 80
              ? 80
              : this.config.printer.paperWidthMm;

        const payload = buildSampleTicket(ticketType, {
          ...this.config,
          printer: { ...this.config.printer, paperWidthMm },
        });
        const idempotencyKey = `local-test:${ticketType}:${Date.now()}:${crypto.randomBytes(3).toString('hex')}`;
        const { job } = this.queue.enqueue({
          idempotencyKey,
          ticketType,
          sector: ticketType === 'kitchen' ? 'cozinha' : 'expedicao',
          paperWidthMm,
          payload,
          printerName: this.config.printer.name,
          transportType: this.config.printer.transport,
          maxAttempts: 3,
        });

        const claimed = this.queue.claimById(job.id);
        if (!claimed) {
          this.sendJson(res, 500, { error: 'Não foi possível reivindicar job de teste local.' });
          return;
        }
        const execResult = await this.executeJob(claimed);
        this.sendJson(res, execResult.ok ? 200 : 500, {
          ok: execResult.ok,
          jobId: job.id,
          ticketType,
          paperWidthMm,
          transport: this.config.printer.transport,
          detail: execResult.detail,
          error: execResult.error,
          previewText: execResult.previewText,
        });
        return;
      }

      if (method === 'POST' && pathname === '/api/sync-now') {
        if (!this.config.token) {
          await this.processQueue();
          this.sendJson(res, 200, { ok: true, paired: false, enqueued: 0, status: this.getPublicStatus() });
          return;
        }
        await this.sendHeartbeat();
        const enqueued = await this.pollRemoteJobs();
        await this.processQueue();
        this.sendJson(res, 200, { ok: true, paired: true, enqueued, status: this.getPublicStatus() });
        return;
      }

      this.sendJson(res, 404, { error: 'Endpoint não encontrado.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro interno no Print Bridge.';
      this.queue.log('error', 'http', `${method} ${pathname}: ${msg}`);
      this.sendJson(res, 400, { error: msg });
    }
  }

  public start(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => {
        void this.handleRequest(req, res);
      });
      this.server.once('error', reject);
      this.server.listen(LISTEN_PORT, LISTEN_HOST, () => {
        this.restartTimers();
        if (this.config.token) {
          void this.sendHeartbeat();
          void this.pollRemoteJobs().then(() => this.processQueue());
        }
        console.log(`[PedeAí Print Bridge] Online em http://${LISTEN_HOST}:${LISTEN_PORT}`);
        console.log(
          `[PedeAí Print Bridge] Transporte: ${this.config.printer.transport} | Bobina: ${this.config.printer.paperWidthMm}mm | SQLite: ${DB_PATH}`
        );
        resolve();
      });
    });
  }

  public stop(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.server) this.server.close();
    this.queue.close();
  }
}

function renderDashboardHtml(): string {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>PedeAí Print Bridge</title>
<style>
  :root {
    --bordo: #702C3B;
    --bordo-dark: #5A222F;
    --canvas: #F7F5F2;
    --surface: #FFFFFF;
    --ink: #252525;
    --muted: #6B6B6B;
    --border: #E5E3DF;
    --ok: #2D6A4F;
    --ok-bg: #EEF6F1;
    --warn: #8A5A00;
    --warn-bg: #FCF6E8;
    --err: #9B2226;
    --err-bg: #FDECEC;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    background: var(--canvas);
    color: var(--ink);
    line-height: 1.45;
  }
  header {
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    padding: 18px 28px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .brand { display: flex; align-items: center; gap: 12px; }
  .brand-mark {
    width: 34px; height: 34px; border-radius: 8px;
    background: var(--bordo); color: #FFFFFF;
    display: flex; align-items: center; justify-content: center;
    font-weight: 700; font-size: 16px; letter-spacing: -0.02em;
  }
  .brand h1 { margin: 0; font-size: 18px; font-weight: 600; }
  .brand small { color: var(--muted); font-size: 12px; }
  .status-pills { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .pill {
    font-size: 12px; font-weight: 500;
    padding: 4px 10px; border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--canvas); color: var(--ink);
  }
  .pill.ok { background: var(--ok-bg); color: var(--ok); border-color: #C9E2D4; }
  .pill.warn { background: var(--warn-bg); color: var(--warn); border-color: #EAD8AC; }
  .pill.err { background: var(--err-bg); color: var(--err); border-color: #F2C7C9; }
  main {
    max-width: 1120px;
    margin: 0 auto;
    padding: 24px 20px 48px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 20px;
  }
  @media (max-width: 900px) { main { grid-template-columns: 1fr; } }
  .section {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 20px;
  }
  .section.full { grid-column: 1 / -1; }
  .section h2 {
    margin: 0 0 4px;
    font-size: 15px;
    font-weight: 600;
  }
  .section p.sub {
    margin: 0 0 16px;
    font-size: 13px;
    color: var(--muted);
  }
  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  label { display: block; font-size: 12px; font-weight: 500; color: var(--muted); margin-bottom: 5px; }
  input, select {
    width: 100%;
    padding: 9px 11px;
    border: 1px solid var(--border);
    border-radius: 7px;
    font-size: 13px;
    background: #FFFFFF;
    color: var(--ink);
    outline: none;
  }
  input:focus, select:focus { border-color: var(--bordo); }
  .row { margin-bottom: 12px; }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 14px; }
  button {
    appearance: none;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--ink);
    padding: 9px 14px;
    border-radius: 7px;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
  }
  button.primary {
    background: var(--bordo);
    border-color: var(--bordo);
    color: #FFFFFF;
  }
  button.primary:hover { background: var(--bordo-dark); }
  button:hover:not(.primary) { background: var(--canvas); }
  button:disabled { opacity: 0.55; cursor: not-allowed; }
  .inline-check { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--ink); margin-top: 8px; }
  .inline-check input { width: auto; }
  .kpis {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 0;
    border-top: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
    margin: 12px 0 16px;
  }
  .kpi { padding: 12px 10px; border-right: 1px solid var(--border); }
  .kpi:last-child { border-right: none; }
  .kpi .num { font-size: 22px; font-weight: 600; }
  .kpi .lbl { font-size: 12px; color: var(--muted); }
  .preview-box {
    margin-top: 14px;
    padding: 14px;
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 7px;
    font-family: "Consolas", "Courier New", monospace;
    font-size: 12px;
    line-height: 1.35;
    white-space: pre;
    overflow-x: auto;
    max-height: 360px;
  }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 9px 8px; border-bottom: 1px solid var(--border); vertical-align: top; }
  th { font-size: 12px; font-weight: 500; color: var(--muted); }
  .mono { font-family: "Consolas", "Courier New", monospace; font-size: 12px; }
  .feedback {
    margin-top: 10px;
    font-size: 12px;
    padding: 8px 10px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--canvas);
    display: none;
  }
  .feedback.show { display: block; }
  .feedback.ok { background: var(--ok-bg); color: var(--ok); border-color: #C9E2D4; }
  .feedback.err { background: var(--err-bg); color: var(--err); border-color: #F2C7C9; }
  .logs {
    max-height: 280px;
    overflow-y: auto;
    border-top: 1px solid var(--border);
  }
  .log-row {
    padding: 7px 4px;
    border-bottom: 1px solid var(--border);
    font-size: 12px;
    display: flex;
    gap: 10px;
  }
  .log-lvl { min-width: 44px; font-weight: 600; text-transform: uppercase; font-size: 11px; }
  .log-lvl.info { color: var(--ok); }
  .log-lvl.warn { color: var(--warn); }
  .log-lvl.error { color: var(--err); }
</style>
</head>
<body>
<header>
  <div class="brand">
    <div class="brand-mark">P</div>
    <div>
      <h1>PedeAí Print Bridge</h1>
      <small id="daemonMeta">Serviço local Windows · 127.0.0.1:4789</small>
    </div>
  </div>
  <div class="status-pills">
    <span id="pairPill" class="pill warn">Não pareado</span>
    <span id="hbPill" class="pill">Heartbeat: aguardando</span>
    <span id="helperPill" class="pill">Helper USB: verificando</span>
    <button id="btnSync" type="button">Sincronizar agora</button>
  </div>
</header>

<main>
  <section class="section">
    <h2>Pareamento com o PedeAí</h2>
    <p class="sub">Gere um código de pareamento em Impressão no painel do restaurante.</p>
    <div class="row">
      <label for="apiUrl">URL da API PedeAí</label>
      <input id="apiUrl" type="url" placeholder="http://127.0.0.1:3000" />
    </div>
    <div class="grid-2">
      <div class="row">
        <label for="bridgeName">Nome deste computador</label>
        <input id="bridgeName" type="text" placeholder="PC Caixa Windows" />
      </div>
      <div class="row">
        <label for="pairingCode">Código de pareamento</label>
        <input id="pairingCode" type="text" maxlength="16" placeholder="Ex.: AB12CD" />
      </div>
    </div>
    <div class="actions">
      <button id="btnPair" class="primary" type="button">Parear estação</button>
      <button id="btnUnpair" type="button">Desparear</button>
    </div>
    <div id="pairFeedback" class="feedback"></div>
    <p id="pairSummary" class="sub" style="margin-top:12px;margin-bottom:0;"></p>
  </section>

  <section class="section">
    <h2>Configuração da Impressora</h2>
    <p class="sub">Escolha entre USB (Windows Spooler RAW), Rede TCP/IP (porta 9100) ou Preview seguro.</p>
    <div class="grid-2">
      <div class="row">
        <label for="transportType">Modo de transporte</label>
        <select id="transportType">
          <option value="preview">Preview local (.txt / .bin)</option>
          <option value="usb">USB Windows Spooler (RAW)</option>
          <option value="network">Rede TCP/IP (porta 9100)</option>
        </select>
      </div>
      <div class="row">
        <label for="paperWidth">Largura da bobina</label>
        <select id="paperWidth">
          <option value="80">80 mm (48 colunas)</option>
          <option value="58">58 mm (32 colunas)</option>
        </select>
      </div>
    </div>
    <div class="row">
      <label for="printerSelect">Impressoras instaladas no Windows</label>
      <div style="display:flex;gap:8px;">
        <select id="printerSelect" style="flex:1;"><option value="">Carregando...</option></select>
        <button id="btnRefreshPrinters" type="button">Atualizar</button>
      </div>
    </div>
    <div class="row">
      <label for="printerName">Nome da impressora ativa</label>
      <input id="printerName" type="text" placeholder="Ex.: EPSON TM-T20X Receipt" />
    </div>
    <div id="networkFields" class="grid-2" style="display:none;">
      <div class="row">
        <label for="netHost">IP / Host</label>
        <input id="netHost" type="text" placeholder="192.168.0.100" />
      </div>
      <div class="row">
        <label for="netPort">Porta TCP</label>
        <input id="netPort" type="number" min="1" max="65535" value="9100" />
      </div>
    </div>
    <label class="inline-check"><input id="autoCut" type="checkbox" checked /> Corte parcial automático ao final</label>
    <div class="actions">
      <button id="btnSaveConfig" class="primary" type="button">Salvar configuração</button>
    </div>
    <div id="cfgFeedback" class="feedback"></div>
  </section>

  <section class="section full">
    <h2>Teste de Impressão e Prévia ESC/POS</h2>
    <p class="sub">Gera bytes ESC/POS reais e envia para o transporte configurado (ou salva em data/previews no modo Preview).</p>
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:end;">
      <div style="min-width:220px;">
        <label for="testTicketType">Tipo de comanda</label>
        <select id="testTicketType">
          <option value="test">Impressão de teste (régua)</option>
          <option value="kitchen">Comanda de cozinha (sem preços)</option>
          <option value="expedition">Comanda de expedição</option>
          <option value="counter">Comanda de balcão</option>
          <option value="table">Comanda de mesa</option>
          <option value="payment_receipt">Recibo de pagamento (não fiscal)</option>
          <option value="reprint">Reimpressão marcada</option>
        </select>
      </div>
      <button id="btnTestPrint" class="primary" type="button">Executar teste</button>
    </div>
    <div id="testFeedback" class="feedback"></div>
    <div id="previewBox" class="preview-box" style="display:none;"></div>
  </section>

  <section class="section full">
    <h2>Fila Local Persistente (SQLite)</h2>
    <p class="sub">Deduplicação por idempotência e retry automático com backoff exponencial até 5 tentativas.</p>
    <div class="kpis">
      <div class="kpi"><div id="statPending" class="num">0</div><div class="lbl">Pendentes</div></div>
      <div class="kpi"><div id="statPrinting" class="num">0</div><div class="lbl">Imprimindo</div></div>
      <div class="kpi"><div id="statPrinted" class="num">0</div><div class="lbl">Impressos</div></div>
      <div class="kpi"><div id="statFailed" class="num">0</div><div class="lbl">Falhas</div></div>
    </div>
    <div style="overflow-x:auto;">
      <table>
        <thead>
          <tr>
            <th>Status</th>
            <th>Tipo</th>
            <th>Bobina</th>
            <th>Tentativas</th>
            <th>Transporte / Impressora</th>
            <th>Erro / Horário</th>
            <th>Ações</th>
          </tr>
        </thead>
        <tbody id="queueBody">
          <tr><td colspan="7" style="color:var(--muted);">Nenhum job na fila ainda.</td></tr>
        </tbody>
      </table>
    </div>
  </section>

  <section class="section full">
    <h2>Logs Estruturados</h2>
    <p class="sub">Eventos recentes de pareamento, heartbeat, polling, impressão e ACK.</p>
    <div id="logsContainer" class="logs"></div>
  </section>
</main>

<script>
const $ = (id) => document.getElementById(id);

function showFeedback(elId, message, ok) {
  const el = $(elId);
  el.textContent = message;
  el.className = 'feedback show ' + (ok ? 'ok' : 'err');
}

function toggleNetworkFields() {
  $('networkFields').style.display = $('transportType').value === 'network' ? 'grid' : 'none';
}

async function api(url, opts) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || ('Erro HTTP ' + res.status));
  return data;
}

let initializedForm = false;

async function refreshStatus() {
  try {
    const s = await api('/api/status');
    $('daemonMeta').textContent = 'PedeAí Print Bridge v' + s.version + ' · ' + s.hostOs;

    const pairPill = $('pairPill');
    if (s.paired) {
      pairPill.textContent = 'Pareado (' + (s.bridgeName || s.bridgeId.slice(0, 6)) + ')';
      pairPill.className = 'pill ok';
      $('pairSummary').textContent = 'Bridge ID: ' + s.bridgeId + ' · Token: ' + (s.tokenPreview || 'ativo');
    } else {
      pairPill.textContent = 'Não pareado';
      pairPill.className = 'pill warn';
      $('pairSummary').textContent = 'Aguardando código de pareamento do painel PedeAí.';
    }

    const hbPill = $('hbPill');
    if (!s.paired) {
      hbPill.textContent = 'Heartbeat: inativo';
      hbPill.className = 'pill';
    } else if (s.heartbeat.ok === true) {
      hbPill.textContent = 'Heartbeat OK · ' + new Date(s.heartbeat.lastAt).toLocaleTimeString('pt-BR');
      hbPill.className = 'pill ok';
    } else if (s.heartbeat.ok === false) {
      hbPill.textContent = 'Heartbeat falhou';
      hbPill.className = 'pill err';
    } else {
      hbPill.textContent = 'Heartbeat: enviando...';
      hbPill.className = 'pill warn';
    }

    const helperPill = $('helperPill');
    helperPill.textContent = s.helperAvailable ? 'Helper USB: pronto' : 'Helper USB: não compilado';
    helperPill.className = 'pill ' + (s.helperAvailable ? 'ok' : 'warn');

    $('statPending').textContent = String(s.queue.pending || 0);
    $('statPrinting').textContent = String(s.queue.printing || 0);
    $('statPrinted').textContent = String(s.queue.printed || 0);
    $('statFailed').textContent = String(s.queue.failed || 0);

    if (!initializedForm) {
      initializedForm = true;
      $('apiUrl').value = s.apiBaseUrl || 'http://127.0.0.1:3000';
      $('bridgeName').value = s.bridgeName || '';
      $('transportType').value = s.printer.transport || 'preview';
      $('paperWidth').value = String(s.printer.paperWidthMm || 80);
      $('printerName').value = s.printer.name || '';
      $('netHost').value = s.printer.host || '';
      $('netPort').value = String(s.printer.port || 9100);
      $('autoCut').checked = s.printer.autoCut !== false;
      toggleNetworkFields();
    }
  } catch (err) {
    $('hbPill').textContent = 'Daemon indisponível';
    $('hbPill').className = 'pill err';
  }
}

async function refreshPrinters() {
  try {
    const data = await api('/api/printers');
    const sel = $('printerSelect');
    sel.innerHTML = '';
    if (!data.printers || data.printers.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = data.error ? data.error : 'Nenhuma impressora Windows detectada';
      sel.appendChild(opt);
      return;
    }
    const empty = document.createElement('option');
    empty.value = '';
    empty.textContent = 'Selecione uma impressora instalada...';
    sel.appendChild(empty);
    for (const p of data.printers) {
      const opt = document.createElement('option');
      opt.value = p.name;
      opt.textContent = p.name + (p.isDefault ? ' (Padrão)' : '');
      sel.appendChild(opt);
    }
  } catch (err) {
    $('printerSelect').innerHTML = '<option value="">Erro ao listar impressoras</option>';
  }
}

function statusPillClass(st) {
  if (st === 'printed') return 'ok';
  if (st === 'failed') return 'err';
  return 'warn';
}

async function refreshQueue() {
  const data = await api('/api/queue?limit=30');
  const tbody = $('queueBody');
  tbody.innerHTML = '';
  if (!data.jobs || data.jobs.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" style="color:var(--muted);">Nenhum job na fila ainda.</td></tr>';
    return;
  }
  for (const j of data.jobs) {
    const tr = document.createElement('tr');
    const when = new Date(j.updatedAt).toLocaleTimeString('pt-BR');
    const detail = j.lastError ? j.lastError : ('Atualizado ' + when);
    tr.innerHTML =
      '<td><span class="pill ' + statusPillClass(j.status) + '">' + j.status + '</span></td>' +
      '<td>' + j.ticketType + '</td>' +
      '<td>' + j.paperWidthMm + 'mm</td>' +
      '<td>' + j.attempts + '/' + j.maxAttempts + '</td>' +
      '<td>' + (j.transportType || '-') + ' · ' + (j.printerName || '-') + '</td>' +
      '<td style="max-width:260px;font-size:12px;color:' + (j.lastError ? 'var(--err)' : 'var(--muted)') + ';">' + detail + '</td>' +
      '<td></td>';
    const actTd = tr.lastElementChild;
    const prevBtn = document.createElement('button');
    prevBtn.textContent = 'Prévia';
    prevBtn.onclick = async () => {
      const p = await api('/api/queue/' + encodeURIComponent(j.id) + '/preview');
      $('previewBox').textContent = p.text;
      $('previewBox').style.display = 'block';
      $('previewBox').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };
    actTd.appendChild(prevBtn);
    if (j.status === 'failed') {
      const retryBtn = document.createElement('button');
      retryBtn.textContent = 'Retentar';
      retryBtn.style.marginLeft = '6px';
      retryBtn.onclick = async () => {
        await api('/api/queue/' + encodeURIComponent(j.id) + '/retry', { method: 'POST' });
        await refreshQueue();
        await refreshStatus();
      };
      actTd.appendChild(retryBtn);
    }
    tbody.appendChild(tr);
  }
}

async function refreshLogs() {
  const data = await api('/api/logs?limit=50');
  const container = $('logsContainer');
  container.innerHTML = '';
  for (const l of (data.logs || [])) {
    const row = document.createElement('div');
    row.className = 'log-row';
    const t = new Date(l.createdAt).toLocaleTimeString('pt-BR');
    row.innerHTML =
      '<span class="mono" style="color:var(--muted);">' + t + '</span>' +
      '<span class="log-lvl ' + l.level + '">' + l.level + '</span>' +
      '<span style="color:var(--muted);min-width:68px;">[' + l.category + ']</span>' +
      '<span></span>';
    row.lastElementChild.textContent = l.message;
    container.appendChild(row);
  }
}

$('transportType').addEventListener('change', toggleNetworkFields);
$('printerSelect').addEventListener('change', (e) => {
  if (e.target.value) $('printerName').value = e.target.value;
});
$('btnRefreshPrinters').addEventListener('click', refreshPrinters);

$('btnPair').addEventListener('click', async () => {
  try {
    await api('/api/pair', {
      method: 'POST',
      body: JSON.stringify({
        apiBaseUrl: $('apiUrl').value,
        name: $('bridgeName').value,
        pairingCode: $('pairingCode').value,
      }),
    });
    $('pairingCode').value = '';
    showFeedback('pairFeedback', 'Estação pareada com sucesso ao PedeAí!', true);
    await refreshAll();
  } catch (err) {
    showFeedback('pairFeedback', err.message, false);
  }
});

$('btnUnpair').addEventListener('click', async () => {
  await api('/api/unpair', { method: 'POST' });
  showFeedback('pairFeedback', 'Estação despareada localmente.', true);
  await refreshAll();
});

$('btnSaveConfig').addEventListener('click', async () => {
  try {
    await api('/api/config', {
      method: 'POST',
      body: JSON.stringify({
        apiBaseUrl: $('apiUrl').value,
        bridgeName: $('bridgeName').value,
        printer: {
          transport: $('transportType').value,
          paperWidthMm: Number($('paperWidth').value),
          name: $('printerName').value,
          host: $('netHost').value,
          port: Number($('netPort').value || 9100),
          autoCut: $('autoCut').checked,
        },
      }),
    });
    showFeedback('cfgFeedback', 'Configuração salva com sucesso.', true);
    await refreshStatus();
  } catch (err) {
    showFeedback('cfgFeedback', err.message, false);
  }
});

$('btnTestPrint').addEventListener('click', async () => {
  try {
    const res = await api('/api/test-print', {
      method: 'POST',
      body: JSON.stringify({
        ticketType: $('testTicketType').value,
        paperWidthMm: Number($('paperWidth').value),
      }),
    });
    $('previewBox').textContent = res.previewText || '';
    $('previewBox').style.display = 'block';
    showFeedback('testFeedback', res.detail || 'Teste concluído!', true);
    await refreshQueue();
    await refreshLogs();
    await refreshStatus();
  } catch (err) {
    showFeedback('testFeedback', err.message, false);
    await refreshQueue();
    await refreshLogs();
  }
});

$('btnSync').addEventListener('click', async () => {
  try {
    const r = await api('/api/sync-now', { method: 'POST' });
    await refreshAll();
    if (!r.paired) showFeedback('pairFeedback', 'Fila local processada. Pareie para sincronizar pedidos remotos.', true);
  } catch (err) {
    showFeedback('pairFeedback', err.message, false);
  }
});

async function refreshAll() {
  await Promise.all([refreshStatus(), refreshQueue(), refreshLogs()]);
}

refreshAll();
refreshPrinters();
setInterval(refreshAll, 5000);
</script>
</body>
</html>`;
}

export { PrintBridgeDaemon };

const isMainModule =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  const daemon = new PrintBridgeDaemon();
  void daemon.start();

  const shutdown = () => {
    console.log('\n[PedeAí Print Bridge] Encerrando daemon...');
    daemon.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
