import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PedeAiDatabase } from '../../src/server/db/index.js';
import { provisionRestaurantDefaults } from '../../src/server/modules/auth/routes.js';
import { hashPassword, signHmacSha256, verifyHmacSha256, generateOpaqueToken } from '../../src/server/lib/security.js';

describe('Multi-Tenancy & PostgreSQL RLS Isolation', () => {
  const testDb = new PedeAiDatabase({ pgliteDataDir: 'memory://' });
  let userAId = '';
  let userBId = '';
  let tenantAId = '';
  let tenantBId = '';
  let prodAId = '';
  let prodBId = '';
  let tableAQr = '';

  beforeAll(async () => {
    await testDb.init();
    await testDb.withSystemTx(async (tx) => {
      userAId = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.users (email, password_hash, full_name) VALUES ('a@tenant.test', $1, 'Owner A') RETURNING id`,
          [hashPassword('Pass123456')]
        )
      ).rows[0].id;
      userBId = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.users (email, password_hash, full_name) VALUES ('b@tenant.test', $1, 'Owner B') RETURNING id`,
          [hashPassword('Pass123456')]
        )
      ).rows[0].id;

      const orgA = (
        await tx.query<{ id: string }>(`INSERT INTO public.organizations (name, owner_user_id) VALUES ('Org A', $1) RETURNING id`, [userAId])
      ).rows[0].id;
      const orgB = (
        await tx.query<{ id: string }>(`INSERT INTO public.organizations (name, owner_user_id) VALUES ('Org B', $1) RETURNING id`, [userBId])
      ).rows[0].id;

      tenantAId = (
        await tx.query<{ id: string }>(`INSERT INTO public.restaurants (organization_id, slug, name) VALUES ($1, 'rest-a', 'Restaurante A') RETURNING id`, [orgA])
      ).rows[0].id;
      tenantBId = (
        await tx.query<{ id: string }>(`INSERT INTO public.restaurants (organization_id, slug, name) VALUES ($1, 'rest-b', 'Restaurante B') RETURNING id`, [orgB])
      ).rows[0].id;

      await provisionRestaurantDefaults(tx, tenantAId, userAId, 'Restaurante A');
      await provisionRestaurantDefaults(tx, tenantBId, userBId, 'Restaurante B');

      prodAId = (
        await tx.query<{ id: string }>(`INSERT INTO public.products (tenant_id, name, price_cents) VALUES ($1, 'Burger Secreto A', 4000) RETURNING id`, [tenantAId])
      ).rows[0].id;
      prodBId = (
        await tx.query<{ id: string }>(`INSERT INTO public.products (tenant_id, name, price_cents) VALUES ($1, 'Pizza Secreta B', 6000) RETURNING id`, [tenantBId])
      ).rows[0].id;

      tableAQr = generateOpaqueToken(16);
      await tx.query(
        `INSERT INTO public.tables (tenant_id, code, name, capacity, qr_token) VALUES ($1, 'M1', 'Mesa 1', 4, $2)`,
        [tenantAId, tableAQr]
      );
    });
  });

  afterAll(async () => {
    await testDb.close();
  });

  it('prevents Tenant A from reading Tenant B products even without WHERE clause (FORCE RLS)', async () => {
    const rows = await testDb.withTenantTx({ userId: userAId, tenantId: tenantAId }, async (tx) => {
      return (await tx.query<{ id: string; name: string }>('SELECT id, name FROM public.products')).rows;
    });
    expect(rows.map((r) => r.id)).toContain(prodAId);
    expect(rows.map((r) => r.id)).not.toContain(prodBId);
  });

  it('prevents Tenant A user from spoofing Tenant B context (membership check in RLS)', async () => {
    const rows = await testDb.withTenantTx({ userId: userAId, tenantId: tenantBId }, async (tx) => {
      return (await tx.query<{ id: string }>('SELECT id FROM public.products')).rows;
    });
    expect(rows).toHaveLength(0);
  });

  it('blocks Tenant A from inserting a product into Tenant B via WITH CHECK policy', async () => {
    await expect(
      testDb.withTenantTx({ userId: userAId, tenantId: tenantAId }, async (tx) => {
        await tx.query(`INSERT INTO public.products (tenant_id, name, price_cents) VALUES ($1, 'Invasao', 100)`, [
          tenantBId,
        ]);
      })
    ).rejects.toThrow();
  });

  it('isolates public store reads strictly to the requested tenant', async () => {
    const rows = await testDb.withPublicStoreTx(tenantBId, async (tx) => {
      return (await tx.query<{ id: string }>('SELECT id FROM public.products')).rows;
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(prodBId);
  });

  it('verifies HMAC-SHA256 webhook signatures securely', () => {
    const payload = JSON.stringify({ event: 'message.received' });
    const secret = 'my-meta-app-secret';
    const sig = `sha256=${signHmacSha256(payload, secret)}`;
    expect(verifyHmacSha256(payload, secret, sig)).toBe(true);
    expect(verifyHmacSha256(payload, 'wrong-secret', sig)).toBe(false);
    expect(verifyHmacSha256(payload + 'x', secret, sig)).toBe(false);
  });

  it('enforces unguessable QR tokens per table', () => {
    expect(tableAQr.length).toBeGreaterThanOrEqual(20);
  });
});
