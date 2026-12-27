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
 * Persistência segura e isolada por restaurante (tenant_id) do estado de autenticação do Baileys
 * no PostgreSQL/Supabase (`public.whatsapp_auth_state`).
 * Nunca compartilha sessão entre restaurantes e sobrevive a reinicializações do worker.
 */
export async function usePostgresAuthState(
  database: PedeAiDatabase,
  tenantId: string
): Promise<{ state: AuthenticationState; saveCreds: () => Promise<void> }> {
  async function readData<T>(keyId: string): Promise<T | null> {
    const row = await database.withSystemTx(async (tx) => {
      const res = await tx.query<{ data_json: unknown }>(
        `SELECT data_json FROM public.whatsapp_auth_state
          WHERE tenant_id = $1 AND key_id = $2
          LIMIT 1`,
        [tenantId, keyId]
      );
      return res.rows[0]?.data_json ?? null;
    });
    if (!row) return null;
    return JSON.parse(JSON.stringify(row), BufferJSON.reviver) as T;
  }

  async function writeData(keyId: string, data: unknown): Promise<void> {
    const serialized = JSON.stringify(data, BufferJSON.replacer);
    await database.withSystemTx(async (tx) => {
      await tx.query(
        `INSERT INTO public.whatsapp_auth_state (tenant_id, key_id, data_json, updated_at)
         VALUES ($1, $2, $3::jsonb, now())
         ON CONFLICT (tenant_id, key_id) DO UPDATE
           SET data_json = EXCLUDED.data_json,
               updated_at = now()`,
        [tenantId, keyId, serialized]
      );
    });
  }

  async function removeData(keyId: string): Promise<void> {
    await database.withSystemTx(async (tx) => {
      await tx.query(
        `DELETE FROM public.whatsapp_auth_state WHERE tenant_id = $1 AND key_id = $2`,
        [tenantId, keyId]
      );
    });
  }

  const creds: AuthenticationCreds = (await readData<AuthenticationCreds>('creds')) || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
          const data: { [id: string]: SignalDataTypeMap[T] } = {};
          await Promise.all(
            ids.map(async (id) => {
              let value = await readData<SignalDataTypeMap[T]>(`${type}-${id}`);
              if (type === 'app-state-sync-key' && value) {
                value = proto.Message.AppStateSyncKeyData.fromObject(
                  value as unknown as Record<string, unknown>
                ) as unknown as SignalDataTypeMap[T];
              }
              if (value) {
                data[id] = value;
              }
            })
          );
          return data;
        },
        set: async (data) => {
          const tasks: Array<Promise<void>> = [];
          for (const category of Object.keys(data) as Array<keyof SignalDataTypeMap>) {
            const categoryData = data[category];
            if (!categoryData) continue;
            for (const id of Object.keys(categoryData)) {
              const value = categoryData[id];
              const keyId = `${category}-${id}`;
              tasks.push(value ? writeData(keyId, value) : removeData(keyId));
            }
          }
          await Promise.all(tasks);
        },
      },
    },
    saveCreds: async () => {
      await writeData('creds', creds);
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
