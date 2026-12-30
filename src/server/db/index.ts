import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { logger } from '../lib/logger.js';

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface DbClient {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}

class AsyncMutex {
  private chain: Promise<void> = Promise.resolve();
  async acquire(): Promise<() => void> {
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const prev = this.chain;
    this.chain = this.chain.then(() => next);
    await prev;
    return release;
  }
}

export interface DatabaseOptions {
  connectionString?: string;
  pgliteDataDir?: string;
}

export class PedeAiDatabase {
  private mode: 'pglite' | 'pg' = 'pglite';
  private pglite: PGlite | null = null;
  private pool: pg.Pool | null = null;
  private mutex = new AsyncMutex();
  private initialized = false;
  private opts: DatabaseOptions;

  constructor(opts: DatabaseOptions = {}) {
    this.opts = opts;
  }

  getEngineName(): 'pglite' | 'pg' {
    return this.mode;
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    const connectionString = this.opts.connectionString ?? process.env.DATABASE_URL;
    if (connectionString && connectionString.trim().length > 0) {
      this.mode = 'pg';
      const needsSsl =
        connectionString.includes('supabase.com') ||
        connectionString.includes('supabase.co') ||
        connectionString.includes('sslmode=require');
      const pool = new pg.Pool({
        connectionString,
        ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
        max: process.env.VERCEL ? 4 : 6,
        idleTimeoutMillis: process.env.VERCEL ? 15_000 : 30_000,
        connectionTimeoutMillis: 10_000,
        allowExitOnIdle: Boolean(process.env.VERCEL),
      });
      try {
        await pool.query('SELECT 1');
      } catch (err) {
        await pool.end().catch(() => undefined);
        throw err;
      }
      this.pool = pool;
      logger.info('Connected to external PostgreSQL database');
    } else {
      this.mode = 'pglite';
      const dataDir =
        this.opts.pgliteDataDir ??
        process.env.PGLITE_DATA_DIR ??
        (process.env.VERCEL ? '/tmp/pedeai-pgdata' : './data/pgdata');
      if (dataDir === 'memory://') {
        this.pglite = new PGlite();
      } else {
        fs.mkdirSync(path.resolve(dataDir), { recursive: true });
        this.pglite = new PGlite(path.resolve(dataDir));
      }
      await this.pglite.waitReady;
      logger.info('Initialized embedded PostgreSQL 17 (PGlite)', { dataDir });
    }
    this.initialized = true;
    await this.runMigrations();
  }

  async close(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
    if (this.pglite) {
      await this.pglite.close();
      this.pglite = null;
    }
    this.initialized = false;
  }

  private async runMigrations(): Promise<void> {
    const migrationsDir = path.resolve(process.cwd(), 'supabase/migrations');
    if (!fs.existsSync(migrationsDir)) {
      logger.warn('Migrations directory not found', { migrationsDir });
      return;
    }
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    await this.withSystemTx(async (tx) => {
      const existsRes = await tx.query<{ exists: boolean }>(
        `SELECT to_regclass('public._schema_migrations') IS NOT NULL AS exists`
      );
      if (!existsRes.rows[0]?.exists) {
        await tx.query(`
          CREATE TABLE IF NOT EXISTS public._schema_migrations (
            filename TEXT PRIMARY KEY,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
          );
        `);
        await tx.query(`ALTER TABLE public._schema_migrations ENABLE ROW LEVEL SECURITY;`);
      }
      const appliedRes = await tx.query<{ filename: string }>(
        'SELECT filename FROM public._schema_migrations'
      );
      const applied = new Set(appliedRes.rows.map((r) => r.filename));

      for (const file of files) {
        if (applied.has(file)) continue;
        const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
        if (this.mode === 'pglite' && this.pglite) {
          await this.pglite.exec(sql);
          await tx.query('INSERT INTO public._schema_migrations (filename) VALUES ($1)', [file]);
          logger.info('Applied PostgreSQL migration', { file });
        } else {
          await tx.query('SAVEPOINT sp_migration');
          try {
            await tx.query(sql);
            await tx.query('INSERT INTO public._schema_migrations (filename) VALUES ($1)', [file]);
            await tx.query('RELEASE SAVEPOINT sp_migration');
            logger.info('Applied PostgreSQL migration', { file });
          } catch (err: any) {
            await tx.query('ROLLBACK TO SAVEPOINT sp_migration');
            if (err?.code === '42501') {
              logger.warn(
                'Skipping runtime DDL migration (least-privilege DB role without CREATE on schema public); apply via Supabase migration',
                { file }
              );
              continue;
            }
            throw err;
          }
        }
      }
    });
  }

  private async runInTx<T>(
    setup: (tx: DbClient) => Promise<void>,
    fn: (tx: DbClient) => Promise<T>
  ): Promise<T> {
    if (!this.initialized) {
      await this.init();
    }

    if (this.mode === 'pglite' && this.pglite) {
      const release = await this.mutex.acquire();
      const db = this.pglite;
      const client: DbClient = {
        async query<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<R>> {
          const res = await db.query<R>(sql, params ?? []);
          return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
        },
      };
      try {
        await client.query('BEGIN');
        await setup(client);
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // ignore rollback errors
        }
        throw err;
      } finally {
        release();
      }
    }

    if (!this.pool) {
      throw new Error('Database not initialized');
    }
    const pgClient = await this.pool.connect();
    const client: DbClient = {
      async query<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<R>> {
        const res = await pgClient.query(sql, params ?? []);
        return { rows: res.rows as R[], rowCount: res.rowCount ?? res.rows.length };
      },
    };
    try {
      await client.query('BEGIN');
      await setup(client);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      pgClient.release();
    }
  }

  async withSystemTx<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
    return this.runInTx(async (tx) => {
      await tx.query("SELECT set_config('app.is_platform_admin', 'true', true)");
    }, fn);
  }

  async withTenantTx<T>(
    ctx: { userId: string; tenantId: string },
    fn: (tx: DbClient) => Promise<T>
  ): Promise<T> {
    return this.runInTx(async (tx) => {
      await tx.query('SET LOCAL ROLE app_authenticated');
      await tx.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [ctx.userId]);
      await tx.query("SELECT set_config('app.current_tenant_id', $1, true)", [ctx.tenantId]);
      await tx.query("SELECT set_config('app.is_platform_admin', 'false', true)");
      await tx.query("SELECT set_config('app.is_public_store', 'false', true)");
    }, fn);
  }

  async withPublicStoreTx<T>(tenantId: string, fn: (tx: DbClient) => Promise<T>): Promise<T> {
    return this.runInTx(async (tx) => {
      await tx.query('SET LOCAL ROLE app_public_store');
      await tx.query("SELECT set_config('request.jwt.claim.sub', '', true)");
      await tx.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
      await tx.query("SELECT set_config('app.is_platform_admin', 'false', true)");
      await tx.query("SELECT set_config('app.is_public_store', 'true', true)");
    }, fn);
  }

  async withPlatformAdminTx<T>(userId: string, fn: (tx: DbClient) => Promise<T>): Promise<T> {
    return this.runInTx(async (tx) => {
      await tx.query('SET LOCAL ROLE app_platform_admin');
      await tx.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [userId]);
      await tx.query("SELECT set_config('app.current_tenant_id', '', true)");
      await tx.query("SELECT set_config('app.is_platform_admin', 'true', true)");
      await tx.query("SELECT set_config('app.is_public_store', 'false', true)");
    }, fn);
  }
}

export const db = new PedeAiDatabase();
