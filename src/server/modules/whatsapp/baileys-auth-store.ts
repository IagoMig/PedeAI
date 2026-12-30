import {
  BufferJSON,
  initAuthCreds,
  proto,
  type AuthenticationCreds,
  type AuthenticationState,
  type SignalDataTypeMap,
} from '@whiskeysockets/baileys';
import type { PedeAiDatabase } from '../../db/index.js';
import { logger } from '../../lib/logger.js';

/**
 * Persistência rápida, resiliente e isolada por restaurante (tenant_id) do estado de autenticação
 * do Baileys no PostgreSQL/Supabase (`public.whatsapp_auth_state`).
 * - Pré-carrega em 1 query para leituras em 0ms (RAM).
 * - Persiste gravações em lote usando bulk UNNEST (1 query SQL em <50ms em vez de 60 round-trips).
 * - Nunca derruba o worker em falhas transitórias de rede/banco (re-enfileira com backoff).
 */
export async function usePostgresAuthState(
  database: PedeAiDatabase,
  tenantId: string
): Promise<{
  state: AuthenticationState;
  saveCreds: () => Promise<void>;
  flushNow: () => Promise<void>;
}> {
  const cache = new Map<string, unknown>();
  const initialRows = await database.withSystemTx(async (tx) => {
    return (
      await tx.query<{ key_id: string; data_json: unknown }>(
        `SELECT key_id, data_json FROM public.whatsapp_auth_state WHERE tenant_id = $1`,
        [tenantId]
      )
    ).rows;
  });

  for (const row of initialRows) {
    cache.set(row.key_id, JSON.parse(JSON.stringify(row.data_json), BufferJSON.reviver));
  }

  const pendingWrites = new Map<string, unknown | null>();
  let flushTimer: NodeJS.Timeout | null = null;
  let flushing = false;

  async function flushNow(): Promise<void> {
    if (flushing || pendingWrites.size === 0) return;
    flushing = true;
    const batch = Array.from(pendingWrites.entries());
    pendingWrites.clear();

    const keysToDelete: string[] = [];
    const upsertKeys: string[] = [];
    const upsertPayloads: string[] = [];

    for (const [keyId, val] of batch) {
      if (val === null) {
        keysToDelete.push(keyId);
      } else {
        upsertKeys.push(keyId);
        upsertPayloads.push(JSON.stringify(val, BufferJSON.replacer));
      }
    }

    try {
      await database.withSystemTx(async (tx) => {
        if (keysToDelete.length > 0) {
          await tx.query(
            `DELETE FROM public.whatsapp_auth_state
              WHERE tenant_id = $1 AND key_id = ANY($2::text[])`,
            [tenantId, keysToDelete]
          );
        }
        if (upsertKeys.length > 0) {
          await tx.query(
            `INSERT INTO public.whatsapp_auth_state (tenant_id, key_id, data_json, updated_at)
             SELECT $1, k, v::jsonb, now()
               FROM unnest($2::text[], $3::text[]) AS t(k, v)
             ON CONFLICT (tenant_id, key_id) DO UPDATE
               SET data_json = EXCLUDED.data_json,
                   updated_at = now()`,
            [tenantId, upsertKeys, upsertPayloads]
          );
        }
      });
    } catch (err) {
      logger.error('Failed flushing Baileys auth batch, will retry', {
        tenantId,
        count: batch.length,
        err: err instanceof Error ? err.message : String(err),
      });
      // Re-enfileirar itens que não foram sobrescritos durante a tentativa
      for (const [keyId, val] of batch) {
        if (!pendingWrites.has(keyId)) {
          pendingWrites.set(keyId, val);
        }
      }
      scheduleFlush(2000);
    } finally {
      flushing = false;
      if (pendingWrites.size > 0 && !flushTimer) {
        scheduleFlush(300);
      }
    }
  }

  function scheduleFlush(delayMs = 300): void {
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      void flushNow();
    }, delayMs);
  }

  const creds: AuthenticationCreds =
    (cache.get('creds') as AuthenticationCreds | undefined) || initAuthCreds();
  cache.set('creds', creds);

  return {
    state: {
      creds,
      keys: {
        get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
          const data: { [id: string]: SignalDataTypeMap[T] } = {};
          for (const id of ids) {
            let value = cache.get(`${type}-${id}`) as SignalDataTypeMap[T] | undefined;
            if (type === 'app-state-sync-key' && value) {
              value = proto.Message.AppStateSyncKeyData.fromObject(
                value as unknown as Record<string, unknown>
              ) as unknown as SignalDataTypeMap[T];
            }
            if (value) {
              data[id] = value;
            }
          }
          return data;
        },
        set: async (data) => {
          for (const category of Object.keys(data) as Array<keyof SignalDataTypeMap>) {
            const categoryData = data[category];
            if (!categoryData) continue;
            for (const id of Object.keys(categoryData)) {
              const value = categoryData[id];
              const keyId = `${category}-${id}`;
              if (value) {
                cache.set(keyId, value);
                pendingWrites.set(keyId, value);
              } else {
                cache.delete(keyId);
                pendingWrites.set(keyId, null);
              }
            }
          }
          scheduleFlush();
        },
      },
    },
    saveCreds: async () => {
      cache.set('creds', creds);
      pendingWrites.set('creds', creds);
      await flushNow();
    },
    flushNow: async () => {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      await flushNow();
    },
  };
}

export async function clearTenantAuthState(
  database: PedeAiDatabase,
  tenantId: string
): Promise<void> {
  await database.withSystemTx(async (tx) => {
    await tx.query(`DELETE FROM public.whatsapp_auth_state WHERE tenant_id = $1`, [tenantId]);
  });
}
