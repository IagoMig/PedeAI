/**
 * Fila persistente local usando `node:sqlite` (`DatabaseSync` built-in do Node 26).
 * Oferece deduplicação por idempotencyKey/jobId, estados (pending, printing, printed, failed),
 * retry com backoff exponencial (até 5 tentativas) e logs estruturados.
 */

import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { PaperWidthMm, PrintTicketInput, TicketType } from './escpos.js';

export type SpoolJobStatus = 'pending' | 'printing' | 'printed' | 'failed';
export type LogLevel = 'info' | 'warn' | 'error';

export interface SpoolJob {
  id: string;
  idempotencyKey: string;
  remoteJobId: string | null;
  tenantId: string | null;
  ticketType: TicketType;
  sector: string | null;
  paperWidthMm: PaperWidthMm;
  payload: PrintTicketInput;
  status: SpoolJobStatus;
  attempts: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  lastError: string | null;
  printerName: string | null;
  transportType: string | null;
  previewBinPath: string | null;
  previewTxtPath: string | null;
  createdAt: string;
  updatedAt: string;
  printedAt: string | null;
  ackedAt: string | null;
}

export interface BridgeLogEntry {
  id: number;
  level: LogLevel;
  category: string;
  message: string;
  meta: Record<string, unknown> | null;
  createdAt: string;
}

export interface EnqueueJobInput {
  id?: string;
  idempotencyKey: string;
  remoteJobId?: string | null;
  tenantId?: string | null;
  ticketType: TicketType;
  sector?: string | null;
  paperWidthMm?: PaperWidthMm;
  payload: PrintTicketInput;
  printerName?: string | null;
  transportType?: string | null;
  maxAttempts?: number;
}

export interface SpoolStats {
  pending: number;
  printing: number;
  printed: number;
  failed: number;
  unacked: number;
  total: number;
}

interface RawSpoolRow {
  id: string;
  idempotency_key: string;
  remote_job_id: string | null;
  tenant_id: string | null;
  ticket_type: string;
  sector: string | null;
  paper_width_mm: number;
  payload_json: string;
  status: SpoolJobStatus;
  attempts: number;
  max_attempts: number;
  next_retry_at: string | null;
  last_error: string | null;
  printer_name: string | null;
  transport_type: string | null;
  preview_bin_path: string | null;
  preview_txt_path: string | null;
  created_at: string;
  updated_at: string;
  printed_at: string | null;
  acked_at: string | null;
}

interface RawLogRow {
  id: number;
  level: LogLevel;
  category: string;
  message: string;
  meta_json: string | null;
  created_at: string;
}

const DEFAULT_MAX_ATTEMPTS = 5;
const BASE_BACKOFF_MS = 5_000;
const MAX_BACKOFF_MS = 5 * 60_000;

export function calculateBackoffMs(attemptNumber: number): number {
  const safe = Math.max(1, attemptNumber);
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, safe - 1));
}

function mapJobRow(row: RawSpoolRow): SpoolJob {
  let payload: PrintTicketInput;
  try {
    payload = JSON.parse(row.payload_json) as PrintTicketInput;
  } catch {
    payload = { ticketType: (row.ticket_type as TicketType) || 'test' };
  }
  return {
    id: row.id,
    idempotencyKey: row.idempotency_key,
    remoteJobId: row.remote_job_id,
    tenantId: row.tenant_id,
    ticketType: (row.ticket_type as TicketType) || 'test',
    sector: row.sector,
    paperWidthMm: row.paper_width_mm === 58 ? 58 : 80,
    payload,
    status: row.status,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    nextRetryAt: row.next_retry_at,
    lastError: row.last_error,
    printerName: row.printer_name,
    transportType: row.transport_type,
    previewBinPath: row.preview_bin_path,
    previewTxtPath: row.preview_txt_path,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    printedAt: row.printed_at,
    ackedAt: row.acked_at,
  };
}

function mapLogRow(row: RawLogRow): BridgeLogEntry {
  let meta: Record<string, unknown> | null = null;
  if (row.meta_json) {
    try {
      meta = JSON.parse(row.meta_json) as Record<string, unknown>;
    } catch {
      meta = null;
    }
  }
  return {
    id: row.id,
    level: row.level,
    category: row.category,
    message: row.message,
    meta,
    createdAt: row.created_at,
  };
}

export class SpoolQueue {
  private readonly db: DatabaseSync;
  public readonly dbPath: string;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.init();
  }

  private init() {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;

      CREATE TABLE IF NOT EXISTS spool_jobs (
        id TEXT PRIMARY KEY,
        idempotency_key TEXT NOT NULL UNIQUE,
        remote_job_id TEXT UNIQUE,
        tenant_id TEXT,
        ticket_type TEXT NOT NULL,
        sector TEXT,
        paper_width_mm INTEGER NOT NULL DEFAULT 80,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'printing', 'printed', 'failed')),
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 5,
        next_retry_at TEXT,
        last_error TEXT,
        printer_name TEXT,
        transport_type TEXT,
        preview_bin_path TEXT,
        preview_txt_path TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        printed_at TEXT,
        acked_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_spool_jobs_status_retry
        ON spool_jobs (status, next_retry_at, created_at);

      CREATE TABLE IF NOT EXISTS bridge_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        level TEXT NOT NULL CHECK (level IN ('info', 'warn', 'error')),
        category TEXT NOT NULL,
        message TEXT NOT NULL,
        meta_json TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_bridge_logs_created_at
        ON bridge_logs (id DESC);
    `);
  }

  resetStuckPrintingJobs(): number {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(
      `UPDATE spool_jobs
          SET status = 'pending',
              next_retry_at = ?,
              last_error = COALESCE(last_error, 'Recuperado após reinicialização do daemon'),
              updated_at = ?
        WHERE status = 'printing'`
    );
    const result = stmt.run(now, now);
    const changed = Number(result.changes || 0);
    if (changed > 0) {
      this.log('warn', 'queue', `${changed} job(s) em 'printing' recuperado(s) para 'pending' na inicialização.`);
    }
    return changed;
  }

  enqueue(input: EnqueueJobInput): { inserted: boolean; job: SpoolJob } {
    const id = input.id || crypto.randomUUID();
    const now = new Date().toISOString();
    const paperWidthMm: PaperWidthMm = input.paperWidthMm === 58 ? 58 : 80;
    const maxAttempts = Math.max(1, Math.min(5, input.maxAttempts ?? DEFAULT_MAX_ATTEMPTS));
    const payloadJson = JSON.stringify({
      ...input.payload,
      ticketType: input.ticketType,
      paperWidthMm,
    });

    const insertStmt = this.db.prepare(`
      INSERT OR IGNORE INTO spool_jobs (
        id, idempotency_key, remote_job_id, tenant_id, ticket_type, sector,
        paper_width_mm, payload_json, status, attempts, max_attempts,
        next_retry_at, printer_name, transport_type, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?, ?, ?, ?)
    `);

    const info = insertStmt.run(
      id,
      input.idempotencyKey,
      input.remoteJobId ?? null,
      input.tenantId ?? null,
      input.ticketType,
      input.sector ?? null,
      paperWidthMm,
      payloadJson,
      maxAttempts,
      now,
      input.printerName ?? null,
      input.transportType ?? null,
      now,
      now
    );

    const inserted = Number(info.changes || 0) > 0;

    let row = this.db
      .prepare('SELECT * FROM spool_jobs WHERE idempotency_key = ? LIMIT 1')
      .get(input.idempotencyKey) as RawSpoolRow | undefined;

    if (!row && input.remoteJobId) {
      row = this.db
        .prepare('SELECT * FROM spool_jobs WHERE remote_job_id = ? LIMIT 1')
        .get(input.remoteJobId) as RawSpoolRow | undefined;
    }

    if (!row) {
      throw new Error(`Falha ao ler job recém-enfileirado (${input.idempotencyKey}).`);
    }

    if (inserted) {
      this.log('info', 'queue', `Job enfileirado: ${input.ticketType} (${input.idempotencyKey})`, {
        jobId: row.id,
        remoteJobId: input.remoteJobId ?? null,
        paperWidthMm,
      });
    } else {
      this.log('info', 'queue', `Job duplicado ignorado por idempotência: ${input.idempotencyKey}`, {
        existingJobId: row.id,
      });
    }

    return { inserted, job: mapJobRow(row) };
  }

  claimNextDueJob(nowIso = new Date().toISOString()): SpoolJob | null {
    const candidate = this.db
      .prepare(
        `SELECT * FROM spool_jobs
          WHERE (status = 'pending' OR (status = 'failed' AND attempts < max_attempts))
            AND (next_retry_at IS NULL OR next_retry_at <= ?)
          ORDER BY created_at ASC
          LIMIT 1`
      )
      .get(nowIso) as RawSpoolRow | undefined;

    if (!candidate) return null;

    const updated = this.db
      .prepare(
        `UPDATE spool_jobs
            SET status = 'printing',
                attempts = attempts + 1,
                updated_at = ?
          WHERE id = ?
            AND status = ?`
      )
      .run(nowIso, candidate.id, candidate.status);

    if (Number(updated.changes || 0) === 0) return null;

    const row = this.db
      .prepare('SELECT * FROM spool_jobs WHERE id = ? LIMIT 1')
      .get(candidate.id) as RawSpoolRow | undefined;

    return row ? mapJobRow(row) : null;
  }

  claimById(jobId: string): SpoolJob | null {
    const nowIso = new Date().toISOString();
    const candidate = this.db
      .prepare('SELECT * FROM spool_jobs WHERE id = ? LIMIT 1')
      .get(jobId) as RawSpoolRow | undefined;
    if (!candidate) return null;
    if (candidate.status === 'printing' || candidate.status === 'printed') return null;

    this.db
      .prepare(
        `UPDATE spool_jobs
            SET status = 'printing',
                attempts = attempts + 1,
                updated_at = ?
          WHERE id = ?`
      )
      .run(nowIso, jobId);

    const row = this.db
      .prepare('SELECT * FROM spool_jobs WHERE id = ? LIMIT 1')
      .get(jobId) as RawSpoolRow | undefined;
    return row ? mapJobRow(row) : null;
  }

  markPrinted(
    jobId: string,
    meta?: {
      printerName?: string | null;
      transportType?: string | null;
      previewBinPath?: string | null;
      previewTxtPath?: string | null;
    }
  ): SpoolJob | null {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE spool_jobs
            SET status = 'printed',
                last_error = NULL,
                next_retry_at = NULL,
                printer_name = COALESCE(?, printer_name),
                transport_type = COALESCE(?, transport_type),
                preview_bin_path = COALESCE(?, preview_bin_path),
                preview_txt_path = COALESCE(?, preview_txt_path),
                printed_at = ?,
                updated_at = ?
          WHERE id = ?`
      )
      .run(
        meta?.printerName ?? null,
        meta?.transportType ?? null,
        meta?.previewBinPath ?? null,
        meta?.previewTxtPath ?? null,
        now,
        now,
        jobId
      );

    const job = this.getJob(jobId);
    if (job) {
      this.log('info', 'print', `Job impresso com sucesso (${job.ticketType})`, {
        jobId: job.id,
        remoteJobId: job.remoteJobId,
        transport: job.transportType,
        printer: job.printerName,
        attempt: job.attempts,
      });
    }
    return job;
  }

  markFailed(jobId: string, errorMessage: string): { job: SpoolJob | null; isPermanent: boolean; nextRetryAt: string | null } {
    const current = this.getJob(jobId);
    if (!current) {
      return { job: null, isPermanent: true, nextRetryAt: null };
    }
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const isPermanent = current.attempts >= current.maxAttempts;
    const backoffMs = isPermanent ? 0 : calculateBackoffMs(current.attempts);
    const nextRetryAt = isPermanent ? null : new Date(nowMs + backoffMs).toISOString();
    const cleanErr = errorMessage.slice(0, 400);

    this.db
      .prepare(
        `UPDATE spool_jobs
            SET status = 'failed',
                last_error = ?,
                next_retry_at = ?,
                updated_at = ?
          WHERE id = ?`
      )
      .run(cleanErr, nextRetryAt, now, jobId);

    this.log(
      isPermanent ? 'error' : 'warn',
      'print',
      isPermanent
        ? `Falha definitiva no job ${jobId} após ${current.attempts}/${current.maxAttempts} tentativas: ${cleanErr}`
        : `Falha na tentativa ${current.attempts}/${current.maxAttempts} do job ${jobId}. Novo retry em ${Math.round(backoffMs / 1000)}s.`,
      { jobId, remoteJobId: current.remoteJobId, nextRetryAt }
    );

    return { job: this.getJob(jobId), isPermanent, nextRetryAt };
  }

  retryManually(jobId: string): SpoolJob | null {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `UPDATE spool_jobs
            SET status = 'pending',
                attempts = 0,
                next_retry_at = ?,
                last_error = NULL,
                acked_at = NULL,
                updated_at = ?
          WHERE id = ?
            AND status = 'failed'`
      )
      .run(now, now, jobId);

    if (Number(res.changes || 0) === 0) return null;
    this.log('info', 'queue', `Retry manual solicitado para job ${jobId}`);
    return this.getJob(jobId);
  }

  listJobsNeedingAck(limit = 20): SpoolJob[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM spool_jobs
          WHERE remote_job_id IS NOT NULL
            AND acked_at IS NULL
            AND (status = 'printed' OR (status = 'failed' AND attempts >= max_attempts))
          ORDER BY updated_at ASC
          LIMIT ?`
      )
      .all(limit) as unknown as RawSpoolRow[];

    return rows.map(mapJobRow);
  }

  markAcked(jobId: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE spool_jobs SET acked_at = ?, updated_at = ? WHERE id = ?')
      .run(now, now, jobId);
  }

  getJob(jobId: string): SpoolJob | null {
    const row = this.db
      .prepare('SELECT * FROM spool_jobs WHERE id = ? LIMIT 1')
      .get(jobId) as RawSpoolRow | undefined;
    return row ? mapJobRow(row) : null;
  }

  listJobs(limit = 50): SpoolJob[] {
    const rows = this.db
      .prepare('SELECT * FROM spool_jobs ORDER BY created_at DESC LIMIT ?')
      .all(Math.max(1, Math.min(200, limit))) as unknown as RawSpoolRow[];
    return rows.map(mapJobRow);
  }

  getStats(): SpoolStats {
    const rows = this.db
      .prepare('SELECT status, COUNT(*) as cnt FROM spool_jobs GROUP BY status')
      .all() as unknown as Array<{ status: SpoolJobStatus; cnt: number }>;

    const stats: SpoolStats = {
      pending: 0,
      printing: 0,
      printed: 0,
      failed: 0,
      unacked: 0,
      total: 0,
    };
    for (const r of rows) {
      const c = Number(r.cnt || 0);
      stats[r.status] = c;
      stats.total += c;
    }
    const unackedRow = this.db
      .prepare(
        `SELECT COUNT(*) as cnt FROM spool_jobs
          WHERE remote_job_id IS NOT NULL
            AND acked_at IS NULL
            AND (status = 'printed' OR (status = 'failed' AND attempts >= max_attempts))`
      )
      .get() as { cnt: number } | undefined;
    stats.unacked = Number(unackedRow?.cnt || 0);
    return stats;
  }

  log(level: LogLevel, category: string, message: string, meta?: Record<string, unknown>): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        'INSERT INTO bridge_logs (level, category, message, meta_json, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(level, category, message.slice(0, 1000), meta ? JSON.stringify(meta) : null, now);

    // Mantém tabela enxuta (últimos 2.000 registros)
    this.db
      .prepare(
        `DELETE FROM bridge_logs
          WHERE id <= (SELECT COALESCE(MAX(id), 0) - 2000 FROM bridge_logs)`
      )
      .run();
  }

  listLogs(limit = 100): BridgeLogEntry[] {
    const rows = this.db
      .prepare('SELECT * FROM bridge_logs ORDER BY id DESC LIMIT ?')
      .all(Math.max(1, Math.min(500, limit))) as unknown as RawLogRow[];
    return rows.map(mapLogRow);
  }

  close(): void {
    this.db.close();
  }
}
