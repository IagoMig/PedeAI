import { Router, type Request } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.js';
import {
  generateOpaqueToken,
  generateTotpSecret,
  hashPassword,
  sha256Hex,
  verifyPassword,
  verifyTotpCode,
} from '../../lib/security.js';
import {
  loadAuthContextByToken,
  requireAuth,
  serializeAuthUser,
  SESSION_COOKIE_NAME,
} from './middleware.js';
import { ROLE_IDS } from '../../../shared/constants.js';
import { RESERVED_SLUGS } from '../../../shared/constants.js';
import { slugify } from '../../../shared/utils.js';

export const authRouter = Router();

function getSessionCookieOptions(req: Request) {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const isHttps = Boolean(req.secure || forwardedProto === 'https');
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: isHttps,
    path: '/',
    maxAge: 1000 * 60 * 60 * 24 * 14, // 14 days
  };
}

const signupSchema = z.object({
  fullName: z.string().min(2).max(120),
  email: z.string().email().max(160),
  password: z.string().min(8).max(128),
  phone: z.string().max(30).optional(),
  restaurantName: z.string().min(2).max(120).optional(),
});

authRouter.post('/signup', async (req, res, next) => {
  try {
    const body = signupSchema.parse(req.body);
    const email = body.email.toLowerCase().trim();

    const result = await db.withSystemTx(async (tx) => {
      const existing = await tx.query('SELECT id FROM public.users WHERE email = $1', [email]);
      if (existing.rows.length > 0) {
        return { error: 'Este e-mail já está cadastrado.' as const };
      }

      const userRes = await tx.query<{ id: string }>(
        `INSERT INTO public.users (email, password_hash, full_name, phone)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [email, hashPassword(body.password), body.fullName.trim(), body.phone?.trim() || null]
      );
      const userId = userRes.rows[0].id;

      // Token de verificação de e-mail
      const verifyToken = generateOpaqueToken(24);
      await tx.query(
        `INSERT INTO public.email_tokens (user_id, token_hash, purpose, expires_at)
         VALUES ($1, $2, 'verify_email', now() + interval '48 hours')`,
        [userId, sha256Hex(verifyToken)]
      );

      let tenantId: string | null = null;
      let restaurantSlug: string | null = null;

      if (body.restaurantName) {
        const orgRes = await tx.query<{ id: string }>(
          'INSERT INTO public.organizations (name, owner_user_id) VALUES ($1, $2) RETURNING id',
          [body.restaurantName.trim(), userId]
        );
        const orgId = orgRes.rows[0].id;
        let baseSlug = slugify(body.restaurantName) || 'restaurante';
        if (RESERVED_SLUGS.has(baseSlug)) baseSlug = `${baseSlug}-loja`;
        let finalSlug = baseSlug;
        let suffix = 1;
        while (true) {
          const check = await tx.query('SELECT id FROM public.restaurants WHERE slug = $1', [finalSlug]);
          if (check.rows.length === 0) break;
          suffix += 1;
          finalSlug = `${baseSlug}-${suffix}`;
        }

        const restRes = await tx.query<{ id: string }>(
          `INSERT INTO public.restaurants (organization_id, slug, name, phone)
           VALUES ($1, $2, $3, $4)
           RETURNING id`,
          [orgId, finalSlug, body.restaurantName.trim(), body.phone?.trim() || null]
        );
        tenantId = restRes.rows[0].id;
        restaurantSlug = finalSlug;

        await provisionRestaurantDefaults(tx, tenantId, userId, body.restaurantName.trim());
      }

      const sessionToken = generateOpaqueToken(32);
      await tx.query(
        `INSERT INTO public.user_sessions (user_id, token_hash, active_tenant_id, ip_address, user_agent, expires_at)
         VALUES ($1, $2, $3, $4, $5, now() + interval '14 days')`,
        [
          userId,
          sha256Hex(sessionToken),
          tenantId,
          req.ip || null,
          req.headers['user-agent']?.slice(0, 255) || null,
        ]
      );

      return { userId, tenantId, restaurantSlug, sessionToken, verifyToken };
    });

    if ('error' in result) {
      res.status(409).json({ error: result.error });
      return;
    }

    const authCtx = await loadAuthContextByToken(result.sessionToken);
    res.cookie(SESSION_COOKIE_NAME, result.sessionToken, getSessionCookieOptions(req));
    res.status(201).json({
      userId: result.userId,
      tenantId: result.tenantId,
      restaurantSlug: result.restaurantSlug,
      user: authCtx ? serializeAuthUser(authCtx) : null,
      // Exposto apenas em ambiente sem SMTP/Resend configurado para fluxo real de verificação local
      verificationNotice: process.env.RESEND_API_KEY || process.env.SMTP_HOST
        ? 'E-mail de verificação enviado.'
        : 'Modo local sem SMTP: use o link de verificação exibido para confirmar o e-mail.',
      localVerificationToken:
        process.env.NODE_ENV === 'production' || process.env.RESEND_API_KEY || process.env.SMTP_HOST
          ? undefined
          : result.verifyToken,
    });
  } catch (err) {
    next(err);
  }
});

export async function provisionRestaurantDefaults(
  tx: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> },
  tenantId: string,
  ownerUserId: string,
  restaurantName: string
): Promise<void> {
  await tx.query(
    `INSERT INTO public.tenant_memberships (tenant_id, user_id, role_id, display_name, status)
     VALUES ($1, $2, $3, $4, 'active')
     ON CONFLICT (tenant_id, user_id) DO NOTHING`,
    [tenantId, ownerUserId, ROLE_IDS.owner, 'Proprietário']
  );

  await tx.query(
    `INSERT INTO public.restaurant_locations (tenant_id, name, is_primary, is_active)
     VALUES ($1, $2, true, true)`,
    [tenantId, `${restaurantName} — Unidade Principal`]
  );

  await tx.query(
    `INSERT INTO public.menus (tenant_id, name, is_active, is_default)
     VALUES ($1, 'Cardápio Principal', true, true)`,
    [tenantId]
  );

  const stations = [
    ['cozinha', 'Cozinha', 1],
    ['bar', 'Bar', 2],
    ['sobremesas', 'Sobremesas', 3],
    ['embalagem', 'Embalagem', 4],
    ['expedicao', 'Expedição', 5],
  ];
  for (const [slug, name, order] of stations) {
    await tx.query(
      `INSERT INTO public.kitchen_stations (tenant_id, slug, name, sort_order)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (tenant_id, slug) DO NOTHING`,
      [tenantId, slug, name, order]
    );
  }

  await tx.query(
    `INSERT INTO public.cash_registers (tenant_id, name, is_active)
     VALUES ($1, 'Caixa Principal', true)`,
    [tenantId]
  );

  await tx.query(
    `INSERT INTO public.dining_areas (tenant_id, name, sort_order)
     VALUES ($1, 'Salão Principal', 1)`,
    [tenantId]
  );

  await tx.query(
    `INSERT INTO public.whatsapp_channels (tenant_id, provider, status, verify_token)
     VALUES ($1, 'meta_cloud_api', 'sandbox_local', $2)
     ON CONFLICT (tenant_id) DO NOTHING`,
    [tenantId, process.env.META_WHATSAPP_VERIFY_TOKEN || 'pedeai-verify-token']
  );

  const trialDaysSetting = await tx
    .query(
      `SELECT value FROM public.platform_settings WHERE key = 'default_trial_days' LIMIT 1`
    )
    .catch(() => ({ rows: [] as Array<{ value: unknown }> }));
  const parsedTrialDays = Number(trialDaysSetting.rows[0]?.value ?? 60);
  const effectiveTrialDays = Number.isFinite(parsedTrialDays) && parsedTrialDays > 0 ? parsedTrialDays : 60;

  const targetSlug = 'free';
  const planRes = await tx.query(
    `SELECT id FROM public.plans WHERE slug = $1 LIMIT 1`,
    [targetSlug]
  );
  const fallbackPlanRes = planRes.rows[0]
    ? planRes
    : await tx.query(`SELECT id FROM public.plans WHERE is_public = true ORDER BY sort_order ASC LIMIT 1`);
  if (fallbackPlanRes.rows[0]) {
    await tx.query(
      `INSERT INTO public.subscriptions (
         tenant_id, plan_id, status, provider, trial_started_at, trial_ends_at, current_period_start, current_period_end
       )
       VALUES (
         $1, $2, 'trial', 'free_trial', now(),
         now() + ($3::text || ' days')::interval,
         now(),
         now() + ($3::text || ' days')::interval
       )
       ON CONFLICT (tenant_id) DO NOTHING`,
      [tenantId, fallbackPlanRes.rows[0].id, String(effectiveTrialDays)]
    );
  }
}

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  totpCode: z.string().optional(),
});

authRouter.post('/login', async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const email = body.email.toLowerCase().trim();

    const result = await db.withSystemTx(async (tx) => {
      const userRes = await tx.query<{
        id: string;
        email: string;
        password_hash: string;
        full_name: string;
        status: string;
        mfa_enabled: boolean;
        mfa_secret: string | null;
        must_change_password: boolean;
      }>(
        `SELECT id, email, password_hash, full_name, status, mfa_enabled, mfa_secret,
                COALESCE(must_change_password, false) AS must_change_password
           FROM public.users
          WHERE email = $1
          LIMIT 1`,
        [email]
      );
      const user = userRes.rows[0];
      if (!user || user.status !== 'active' || !verifyPassword(body.password, user.password_hash)) {
        return { error: 'E-mail ou senha inválidos.' as const, status: 401 };
      }

      if (user.mfa_enabled && user.mfa_secret) {
        if (!body.totpCode || !verifyTotpCode(user.mfa_secret, body.totpCode)) {
          return { error: 'Código MFA (2FA) inválido ou ausente.' as const, status: 401, mfaRequired: true };
        }
      }

      const membRes = await tx.query<{ tenant_id: string }>(
        `SELECT tenant_id FROM public.tenant_memberships
          WHERE user_id = $1 AND status = 'active'
          ORDER BY created_at ASC LIMIT 1`,
        [user.id]
      );
      const activeTenantId = membRes.rows[0]?.tenant_id ?? null;

      const adminRes = await tx.query<{ id: string; access_level: string }>(
        'SELECT id, access_level FROM public.platform_admins WHERE user_id = $1 LIMIT 1',
        [user.id]
      );
      const isPlatformAdmin = adminRes.rows.length > 0;
      const platformAccessLevel = adminRes.rows[0]?.access_level ?? null;

      const sessionToken = generateOpaqueToken(32);
      await tx.query(
        `INSERT INTO public.user_sessions (user_id, token_hash, active_tenant_id, ip_address, user_agent, expires_at)
         VALUES ($1, $2, $3, $4, $5, now() + interval '14 days')`,
        [
          user.id,
          sha256Hex(sessionToken),
          activeTenantId,
          req.ip || null,
          req.headers['user-agent']?.slice(0, 255) || null,
        ]
      );
      await tx.query('UPDATE public.users SET last_login_at = now() WHERE id = $1', [user.id]);

      return {
        sessionToken,
        userId: user.id,
        fullName: user.full_name,
        activeTenantId,
        isPlatformAdmin,
        platformAccessLevel,
        mustChangePassword: Boolean(user.must_change_password),
      };
    });

    if ('error' in result) {
      res.status(result.status ?? 401).json({ error: result.error, mfaRequired: 'mfaRequired' in result });
      return;
    }

    const authCtx = await loadAuthContextByToken(result.sessionToken);
    res.cookie(SESSION_COOKIE_NAME, result.sessionToken, getSessionCookieOptions(req));
    res.json({
      userId: result.userId,
      fullName: result.fullName,
      activeTenantId: authCtx?.activeTenantId ?? result.activeTenantId,
      isPlatformAdmin: result.isPlatformAdmin,
      platformAccessLevel: result.platformAccessLevel,
      mustChangePassword: result.mustChangePassword,
      user: authCtx ? serializeAuthUser(authCtx) : null,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', requireAuth, async (req, res, next) => {
  try {
    await db.withSystemTx(async (tx) => {
      await tx.query('UPDATE public.user_sessions SET revoked_at = now() WHERE id = $1', [
        req.auth!.sessionId,
      ]);
    });
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');
  if (!req.auth) {
    res.json({ authenticated: false, user: null });
    return;
  }
  res.json({
    authenticated: true,
    user: serializeAuthUser(req.auth),
  });
});

authRouter.post('/switch-tenant', requireAuth, async (req, res, next) => {
  try {
    const { tenantId } = z.object({ tenantId: z.string().uuid() }).parse(req.body);
    const hasAccess = req.auth!.tenants.some((t) => t.id === tenantId);
    if (!hasAccess) {
      res.status(403).json({ error: 'Você não possui acesso a este restaurante.' });
      return;
    }
    await db.withSystemTx(async (tx) => {
      await tx.query('UPDATE public.user_sessions SET active_tenant_id = $1 WHERE id = $2', [
        tenantId,
        req.auth!.sessionId,
      ]);
    });
    res.json({ ok: true, activeTenantId: tenantId });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/verify-email', async (req, res, next) => {
  try {
    const { token } = z.object({ token: z.string().min(8) }).parse(req.body);
    const ok = await db.withSystemTx(async (tx) => {
      const tokRes = await tx.query<{ id: string; user_id: string }>(
        `SELECT id, user_id FROM public.email_tokens
          WHERE token_hash = $1 AND purpose = 'verify_email'
            AND consumed_at IS NULL AND expires_at > now()
          LIMIT 1`,
        [sha256Hex(token)]
      );
      const tok = tokRes.rows[0];
      if (!tok) return false;
      await tx.query('UPDATE public.email_tokens SET consumed_at = now() WHERE id = $1', [tok.id]);
      await tx.query('UPDATE public.users SET email_verified_at = now() WHERE id = $1', [tok.user_id]);
      return true;
    });
    if (!ok) {
      res.status(400).json({ error: 'Token de verificação inválido ou expirado.' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/forgot-password', async (req, res, next) => {
  try {
    const { email } = z.object({ email: z.string().email() }).parse(req.body);
    const localToken = await db.withSystemTx(async (tx) => {
      const uRes = await tx.query<{ id: string }>('SELECT id FROM public.users WHERE email = $1', [
        email.toLowerCase().trim(),
      ]);
      if (!uRes.rows[0]) return null;
      const raw = generateOpaqueToken(24);
      await tx.query(
        `INSERT INTO public.email_tokens (user_id, token_hash, purpose, expires_at)
         VALUES ($1, $2, 'reset_password', now() + interval '2 hours')`,
        [uRes.rows[0].id, sha256Hex(raw)]
      );
      return raw;
    });
    res.json({
      ok: true,
      message: 'Se o e-mail estiver cadastrado, enviaremos instruções de recuperação.',
      localResetToken:
        process.env.NODE_ENV === 'production' || process.env.RESEND_API_KEY || process.env.SMTP_HOST
          ? undefined
          : localToken ?? undefined,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/reset-password', async (req, res, next) => {
  try {
    const body = z
      .object({ token: z.string().min(8), newPassword: z.string().min(8).max(128) })
      .parse(req.body);
    const ok = await db.withSystemTx(async (tx) => {
      const tokRes = await tx.query<{ id: string; user_id: string }>(
        `SELECT id, user_id FROM public.email_tokens
          WHERE token_hash = $1 AND purpose = 'reset_password'
            AND consumed_at IS NULL AND expires_at > now()
          LIMIT 1`,
        [sha256Hex(body.token)]
      );
      const tok = tokRes.rows[0];
      if (!tok) return false;
      await tx.query('UPDATE public.email_tokens SET consumed_at = now() WHERE id = $1', [tok.id]);
      await tx.query('UPDATE public.users SET password_hash = $1, updated_at = now() WHERE id = $2', [
        hashPassword(body.newPassword),
        tok.user_id,
      ]);
      await tx.query('UPDATE public.user_sessions SET revoked_at = now() WHERE user_id = $1', [
        tok.user_id,
      ]);
      return true;
    });
    if (!ok) {
      res.status(400).json({ error: 'Token inválido ou expirado.' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/change-password', requireAuth, async (req, res, next) => {
  try {
    const body = z
      .object({
        currentPassword: z.string().min(1),
        newPassword: z
          .string()
          .min(8, 'A nova senha deve ter no mínimo 8 caracteres.')
          .max(128),
      })
      .parse(req.body);

    if (body.currentPassword === body.newPassword) {
      res.status(400).json({ error: 'A nova senha deve ser diferente da senha atual.' });
      return;
    }

    const userId = req.auth!.userId;
    const currentSessionId = req.auth!.sessionId;

    const outcome = await db.withSystemTx(async (tx) => {
      const uRes = await tx.query<{ password_hash: string }>(
        'SELECT password_hash FROM public.users WHERE id = $1 LIMIT 1',
        [userId]
      );
      const user = uRes.rows[0];
      if (!user || !verifyPassword(body.currentPassword, user.password_hash)) {
        return { ok: false as const, error: 'Senha atual incorreta.' };
      }

      await tx.query(
        `UPDATE public.users
            SET password_hash = $1,
                must_change_password = false,
                password_changed_at = now(),
                updated_at = now()
          WHERE id = $2`,
        [hashPassword(body.newPassword), userId]
      );

      await tx.query(
        `UPDATE public.user_sessions
            SET revoked_at = now()
          WHERE user_id = $1
            AND id <> $2
            AND revoked_at IS NULL`,
        [userId, currentSessionId]
      );

      await tx.query(
        `INSERT INTO public.audit_logs (
           tenant_id, actor_user_id, actor_role, action, entity_type, entity_id, justification
         ) VALUES (NULL, $1::uuid, $2, 'auth.password_changed', 'user', $1::text, 'Troca de senha autenticada pelo usuário.')`,
        [userId, req.auth!.isPlatformAdmin ? 'super_admin' : req.auth!.activeRoleSlug ?? 'user']
      );

      return { ok: true as const };
    });

    if (!outcome.ok) {
      res.status(400).json({ error: outcome.error });
      return;
    }

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/mfa/setup', requireAuth, async (req, res, next) => {
  try {
    const secret = generateTotpSecret();
    await db.withSystemTx(async (tx) => {
      await tx.query('UPDATE public.users SET mfa_secret = $1 WHERE id = $2', [
        secret,
        req.auth!.userId,
      ]);
    });
    res.json({
      secret,
      otpauthUri: `otpauth://totp/PedeAi:${encodeURIComponent(req.auth!.email)}?secret=${secret}&issuer=PedeAi`,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/mfa/enable', requireAuth, async (req, res, next) => {
  try {
    const { code } = z.object({ code: z.string().length(6) }).parse(req.body);
    const ok = await db.withSystemTx(async (tx) => {
      const uRes = await tx.query<{ mfa_secret: string | null }>(
        'SELECT mfa_secret FROM public.users WHERE id = $1',
        [req.auth!.userId]
      );
      const secret = uRes.rows[0]?.mfa_secret;
      if (!secret || !verifyTotpCode(secret, code)) return false;
      await tx.query('UPDATE public.users SET mfa_enabled = true WHERE id = $1', [req.auth!.userId]);
      return true;
    });
    if (!ok) {
      res.status(400).json({ error: 'Código TOTP inválido.' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
