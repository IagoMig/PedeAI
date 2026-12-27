/**
 * Transportes físicos e de preview do PedeAí Print Bridge:
 * 1) `network`: TCP/IP raw porta 9100 via `node:net`
 * 2) `usb` / `spooler`: Windows Spooler RAW via helper nativo `PedeAiPrintBridge.exe --raw-print`
 * 3) `preview`: grava arquivos `.bin` e `.txt` em pasta local para validação segura
 */

import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { CompiledTicket } from './escpos.js';

export type TransportType = 'preview' | 'usb' | 'network';

export interface PrinterTransportConfig {
  transport: TransportType;
  printerName: string;
  host?: string;
  port?: number;
  timeoutMs?: number;
  previewDir: string;
  tempDir?: string;
  helperExePath?: string;
}

export interface TransportResult {
  ok: boolean;
  transport: TransportType;
  printerName: string;
  bytesSent: number;
  previewBinPath?: string | null;
  previewTxtPath?: string | null;
  detail: string;
}

export interface LocalPrinterInfo {
  name: string;
  isDefault: boolean;
  isValid: boolean;
}

export interface ListPrintersResult {
  printers: LocalPrinterInfo[];
  helperAvailable: boolean;
  helperPath: string;
  error?: string;
}

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_HELPER_EXE = path.resolve(THIS_DIR, '..', 'dist', 'PedeAiPrintBridge.exe');
export const DEFAULT_PREVIEW_DIR = path.resolve(THIS_DIR, '..', 'data', 'previews');
export const DEFAULT_TMP_DIR = path.resolve(THIS_DIR, '..', 'data', 'spool-tmp');

function sanitizeFileToken(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'ticket';
}

function execFilePromise(
  file: string,
  args: string[],
  timeoutMs: number
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      {
        timeout: timeoutMs,
        windowsHide: true,
        encoding: 'utf8',
      },
      (error, stdout, stderr) => {
        if (error) {
          const detail = (stderr || stdout || error.message || '').trim();
          reject(new Error(detail || `Falha ao executar ${path.basename(file)}`));
          return;
        }
        resolve({ stdout: stdout || '', stderr: stderr || '' });
      }
    );
  });
}

export async function listWindowsPrinters(
  helperExePath = DEFAULT_HELPER_EXE
): Promise<ListPrintersResult> {
  if (!fs.existsSync(helperExePath)) {
    return {
      printers: [],
      helperAvailable: false,
      helperPath: helperExePath,
      error: 'Helper Windows PedeAiPrintBridge.exe não encontrado. Execute npm.cmd run build:print-bridge.',
    };
  }

  try {
    const { stdout } = await execFilePromise(helperExePath, ['--list-printers'], 8_000);
    const trimmed = stdout.trim();
    if (!trimmed) {
      return {
        printers: [],
        helperAvailable: true,
        helperPath: helperExePath,
      };
    }
    const parsed = JSON.parse(trimmed) as LocalPrinterInfo[] | { printers?: LocalPrinterInfo[] };
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.printers) ? parsed.printers : [];
    return {
      printers: list.map((p) => ({
        name: String(p.name || ''),
        isDefault: Boolean(p.isDefault),
        isValid: p.isValid !== false,
      })).filter((p) => p.name.length > 0),
      helperAvailable: true,
      helperPath: helperExePath,
    };
  } catch (err) {
    return {
      printers: [],
      helperAvailable: true,
      helperPath: helperExePath,
      error: err instanceof Error ? err.message : 'Erro ao listar impressoras Windows.',
    };
  }
}

export async function sendTcpRaw(
  binary: Buffer,
  host: string,
  port = 9100,
  timeoutMs = 5_000
): Promise<void> {
  const cleanHost = host.trim();
  if (!cleanHost) {
    throw new Error('Endereço IP/host da impressora de rede não configurado.');
  }
  const safePort = Number.isInteger(port) && port > 0 && port <= 65535 ? port : 9100;

  await new Promise<void>((resolve, reject) => {
    const socket = new net.Socket();
    let settled = false;

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      socket.removeAllListeners();
      if (!socket.destroyed) socket.destroy();
      if (err) reject(err);
      else resolve();
    };

    socket.setTimeout(timeoutMs);

    socket.once('timeout', () => {
      finish(new Error(`Timeout ao conectar em ${cleanHost}:${safePort} (${timeoutMs}ms).`));
    });

    socket.once('error', (err) => {
      finish(new Error(`Erro TCP ${cleanHost}:${safePort}: ${err.message}`));
    });

    socket.connect(safePort, cleanHost, () => {
      socket.write(binary, (writeErr) => {
        if (writeErr) {
          finish(new Error(`Erro ao enviar dados ESC/POS para ${cleanHost}:${safePort}: ${writeErr.message}`));
          return;
        }
        socket.end(() => {
          finish();
        });
      });
    });
  });
}

export async function sendUsbWindowsSpooler(
  binary: Buffer,
  printerName: string,
  options?: { helperExePath?: string; tempDir?: string; timeoutMs?: number; jobId?: string }
): Promise<void> {
  const cleanName = printerName.trim();
  if (!cleanName) {
    throw new Error('Nome da impressora USB Windows não configurado.');
  }
  const helperExePath = options?.helperExePath ?? DEFAULT_HELPER_EXE;
  if (!fs.existsSync(helperExePath)) {
    throw new Error(
      `Helper PedeAiPrintBridge.exe não encontrado em ${helperExePath}. Execute npm.cmd run build:print-bridge.`
    );
  }
  const tempDir = options?.tempDir ?? DEFAULT_TMP_DIR;
  fs.mkdirSync(tempDir, { recursive: true });
  const token = sanitizeFileToken(options?.jobId || `job_${Date.now()}`);
  const tempFile = path.join(tempDir, `${token}_${Date.now()}.bin`);

  fs.writeFileSync(tempFile, binary);
  try {
    await execFilePromise(
      helperExePath,
      ['--raw-print', cleanName, tempFile],
      options?.timeoutMs ?? 15_000
    );
  } finally {
    try {
      if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
    } catch {
      // ignora erro de limpeza de arquivo temporário
    }
  }
}

export async function savePreviewFiles(
  compiled: CompiledTicket,
  previewDir: string,
  jobKey: string
): Promise<{ binPath: string; txtPath: string }> {
  fs.mkdirSync(previewDir, { recursive: true });
  const safe = sanitizeFileToken(jobKey);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const baseName = `${stamp}_${safe}_${compiled.ticketType}_${compiled.widthMm}mm`;
  const binPath = path.join(previewDir, `${baseName}.bin`);
  const txtPath = path.join(previewDir, `${baseName}.txt`);

  fs.writeFileSync(binPath, compiled.binary);
  fs.writeFileSync(txtPath, compiled.text, 'utf8');
  return { binPath, txtPath };
}

export async function sendToTransport(
  config: PrinterTransportConfig,
  compiled: CompiledTicket,
  meta: { jobId: string }
): Promise<TransportResult> {
  const timeoutMs = config.timeoutMs ?? 5_000;

  if (config.transport === 'preview') {
    const saved = await savePreviewFiles(compiled, config.previewDir, meta.jobId);
    return {
      ok: true,
      transport: 'preview',
      printerName: config.printerName || 'Preview Local',
      bytesSent: compiled.binary.length,
      previewBinPath: saved.binPath,
      previewTxtPath: saved.txtPath,
      detail: `Prévia salva em ${path.basename(saved.txtPath)} (${compiled.binary.length} bytes ESC/POS)`,
    };
  }

  if (config.transport === 'network') {
    const host = (config.host || '').trim();
    const port = config.port ?? 9100;
    await sendTcpRaw(compiled.binary, host, port, timeoutMs);
    return {
      ok: true,
      transport: 'network',
      printerName: `${host}:${port}`,
      bytesSent: compiled.binary.length,
      detail: `Enviado via TCP/IP raw para ${host}:${port} (${compiled.binary.length} bytes)`,
    };
  }

  if (config.transport === 'usb') {
    await sendUsbWindowsSpooler(compiled.binary, config.printerName, {
      helperExePath: config.helperExePath,
      tempDir: config.tempDir,
      timeoutMs: Math.max(timeoutMs, 15_000),
      jobId: meta.jobId,
    });
    return {
      ok: true,
      transport: 'usb',
      printerName: config.printerName,
      bytesSent: compiled.binary.length,
      detail: `Enviado via Windows Spooler RAW para "${config.printerName}" (${compiled.binary.length} bytes)`,
    };
  }

  throw new Error(`Transporte desconhecido: ${String(config.transport)}`);
}
