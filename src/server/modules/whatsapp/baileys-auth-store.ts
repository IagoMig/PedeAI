import {
  BufferJSON,
  initAuthCreds,
  proto,
  type AuthenticationCreds,
  type AuthenticationState,
  type SignalDataTypeMap,
} from '@whiskeysockets/baileys';
import type { PedeAiDatabase } from '../../db/index.js';

/**
 * Persistência rápida e isolada por restaurante (tenant_id) do estado de autenticação do Baileys
 * no PostgreSQL/Supabase (`public.whatsapp_auth_state`), com cache write-through em memória
 * para eliminar dezenas de round-trips ao banco a cada mensagem recebida/enviada.
 */
export async function usePostgresAuthState(
  database: PedeAiDatabase,
  tenantId: string
): Promise<{ state: AuthenticationState; saveCreds: () => Promise<void> }> {
  // 1. Pré-carregar todas as chaves do tenant em UMA única query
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

  // Fila de escrita agrupada para persistir alterações em lote numa única transação
  const pendingWrites = new Map<string, unknown | null>();
  let flushTimer: NodeJS.Timeout | null = null;
  let flushing = false;

  async function flushNow(): Promise<void> {
    if (flushing || pendingWrites.size === 0) return;
    flushing = true;
    const batch = Array.from(pendingWrites.entries());
    pendingWrites.clear();
    try {
      await database.withSystemTx(async (tx) => {
        for (const [keyId, val] of batch) {
          if (val === null) {
            await tx.query(
              `DELETE FROM public.whatsapp_auth_state WHERE tenant_id = $1 AND key_id = $2`,
              [tenantId, keyId]
            );
          } else {
            const serialized = JSON.stringify(val, BufferJSON.replacer);
            await tx.query(
              `INSERT INTO public.whatsapp_auth_state (tenant_id, key_id, data_json, updated_at)
               VALUES ($1, $2, $3::jsonb, now())
               ON CONFLICT (tenant_id, key_id) DO UPDATE
                 SET data_json = EXCLUDED.data_json,
                     updated_at = now()`,
              [tenantId, keyId, serialized]
            );
          }
        }
      });
    } finally {
      flushing = false;
      if (pendingWrites.size > 0) {
        scheduleFlush();
      }
    }
  }

  function scheduleFlush(): void {
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      void flushNow();
    }, 250);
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
