import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PedeAiDatabase } from '../../src/server/db/index.js';
import { verifyPassword, hashPassword } from '../../src/server/lib/security.js';
import { provisionRestaurantDefaults } from '../../src/server/modules/auth/routes.js';

describe('Super Admin Security, Mandatory First-Login Password Change & Immutable Audit', () => {
  const testDb = new PedeAiDatabase({ pgliteDataDir: 'memory://' });
  let superAdminId = '';
  let restaurantOwnerId = '';
  let tenantId = '';

  beforeAll(async () => {
    await testDb.init();
    await testDb.withSystemTx(async (tx) => {
      const ownerRow = (
        await tx.query<{
          id: string;
          password_hash: string;
          must_change_password: boolean;
        }>(
          `SELECT id, password_hash, must_change_password
             FROM public.users
            WHERE email = 'iagomiguel3008@gmail.com'
            LIMIT 1`
        )
      ).rows[0];

      expect(ownerRow).toBeDefined();
      superAdminId = ownerRow.id;

      restaurantOwnerId = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.users (email, password_hash, full_name)
           VALUES ('rest-owner@pedi.test', $1, 'Dono Restaurante')
           RETURNING id`,
          [hashPassword('RestPass123!')]
        )
      ).rows[0].id;

      const orgId = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.organizations (name, owner_user_id) VALUES ('Org Test', $1) RETURNING id`,
          [restaurantOwnerId]
        )
      ).rows[0].id;

      tenantId = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.restaurants (organization_id, slug, name)
           VALUES ($1, 'los-potatos-test', 'Los Potatos Test')
           RETURNING id`,
          [orgId]
        )
      ).rows[0].id;

      await provisionRestaurantDefaults(tx, tenantId, restaurantOwnerId, 'Los Potatos Test');
    });
  });

  afterAll(async () => {
    await testDb.close();
  });

  it('seeds iagomiguel3008@gmail.com with Miguel3008!, super_admin role, and must_change_password = true', async () => {
    await testDb.withSystemTx(async (tx) => {
      const u = (
        await tx.query<{
          email: string;
          password_hash: string;
          must_change_password: boolean;
          access_level: string;
        }>(
          `SELECT u.email, u.password_hash, u.must_change_password, pa.access_level
             FROM public.users u
             JOIN public.platform_admins pa ON pa.user_id = u.id
            WHERE u.email = 'iagomiguel3008@gmail.com'`
        )
      ).rows[0];

      expect(u).toBeDefined();
      expect(verifyPassword('Miguel3008!', u.password_hash)).toBe(true);
      expect(u.must_change_password).toBe(true);
      expect(u.access_level).toBe('super_admin');
    });
  });

  it('prevents a tenant owner from reading or escalating into platform_admins via RLS', async () => {
    const adminsVisible = await testDb.withTenantTx(
      { userId: restaurantOwnerId, tenantId },
      async (tx) => {
        return (await tx.query('SELECT * FROM public.platform_admins')).rows;
      }
    );
    expect(adminsVisible).toHaveLength(0);

    await expect(
      testDb.withTenantTx({ userId: restaurantOwnerId, tenantId }, async (tx) => {
        await tx.query(
          `INSERT INTO public.platform_admins (user_id, access_level) VALUES ($1, 'super_admin')`,
          [restaurantOwnerId]
        );
      })
    ).rejects.toThrow();
  });

  it('provisions new restaurants on 60-day (2-month) Free Trial excluding WhatsApp', async () => {
    await testDb.withPlatformAdminTx(superAdminId, async (tx) => {
      const sub = (
        await tx.query<{
          status: string;
          slug: string;
          includes_ai: boolean;
          days_left: number;
        }>(
          `SELECT s.status, p.slug, p.includes_ai,
                  CEIL(EXTRACT(EPOCH FROM (s.trial_ends_at - now())) / 86400.0)::int AS days_left
             FROM public.subscriptions s
             JOIN public.plans p ON p.id = s.plan_id
            WHERE s.tenant_id = $1`,
          [tenantId]
        )
      ).rows[0];

      expect(sub.status).toBe('trial');
      expect(sub.slug).toBe('free');
      expect(sub.includes_ai).toBe(false);
      expect(sub.days_left).toBeGreaterThanOrEqual(59);
    });
  });

  it('protects audit_logs against UPDATE and DELETE even for app_platform_admin', async () => {
    let logId = '';
    await testDb.withPlatformAdminTx(superAdminId, async (tx) => {
      logId = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.audit_logs (tenant_id, actor_user_id, actor_role, action, entity_type, entity_id, justification)
           VALUES ($1::uuid, $2, 'super_admin', 'super_admin.trial_granted', 'restaurant', $1::text, 'Teste auditoria imutável')
           RETURNING id`,
          [tenantId, superAdminId]
        )
      ).rows[0].id;
    });

    await expect(
      testDb.withPlatformAdminTx(superAdminId, async (tx) => {
        await tx.query(`DELETE FROM public.audit_logs WHERE id = $1`, [logId]);
      })
    ).rejects.toThrow();

    await expect(
      testDb.withPlatformAdminTx(superAdminId, async (tx) => {
        await tx.query(`UPDATE public.audit_logs SET justification = 'Adulterado' WHERE id = $1`, [logId]);
      })
    ).rejects.toThrow();
  });
});
