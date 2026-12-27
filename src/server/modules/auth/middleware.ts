import type { Request, Response, NextFunction } from 'express';
import { db } from '../../db/index.js';
import { sha256Hex } from '../../lib/security.js';

export interface AuthContext {
  sessionId: string;
  userId: string;
  email: string;
  fullName: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
  activeTenantId: string | null;
  activeRoleSlug: string | null;
  activeRoleName: string | null;
  permissions: string[];
  isPlatformAdmin: boolean;
  platformAccessLevel: string | null;
  tenants: Array<{
    id: string;
    slug: string;
    name: string;
    roleSlug: string;
    roleName: string;
    isActive: boolean;
  }>;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export const SESSION_COOKIE_NAME = 'pedeai_sid';

export async function loadAuthContext(req: Request): Promise<AuthContext | null> {
  const token =
    req.cookies?.[SESSION_COOKIE_NAME] ||
    (req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : null);

  if (!token) return null;
  const tokenHash = sha256Hex(token);

  return db.withSystemTx(async (tx) => {
    const sessRes = await tx.query<{
      session_id: string;
      user_id: string;
      active_tenant_id: string | null;
      email: string;
      full_name: string;
      email_verified_at: string | null;
      mfa_enabled: boolean;
      status: string;
    }>(
      `SELECT s.id AS session_id, s.user_id, s.active_tenant_id,
              u.email, u.full_name, u.email_verified_at, u.mfa_enabled, u.status
         FROM public.user_sessions s
         JOIN public.users u ON u.id = s.user_id
        WHERE s.token_hash = $1
          AND s.revoked_at IS NULL
          AND s.expires_at > now()
          AND u.status = 'active'
        LIMIT 1`,
      [tokenHash]
    );
    const row = sessRes.rows[0];
    if (!row) return null;

    const adminRes = await tx.query<{ access_level: string }>(
      'SELECT access_level FROM public.platform_admins WHERE user_id = $1 LIMIT 1',
      [row.user_id]
    );
    const isPlatformAdmin = adminRes.rows.length > 0;
    const platformAccessLevel = adminRes.rows[0]?.access_level ?? null;

    const membRes = await tx.query<{
      id: string;
      slug: string;
      name: string;
      is_active: boolean;
      role_id: string;
      role_slug: string;
      role_name: string;
    }>(
      `SELECT r.id, r.slug, r.name, r.is_active,
              tm.role_id, ro.slug AS role_slug, ro.name AS role_name
         FROM public.tenant_memberships tm
         JOIN public.restaurants r ON r.id = tm.tenant_id
         JOIN public.roles ro ON ro.id = tm.role_id
        WHERE tm.user_id = $1
          AND tm.status = 'active'
        ORDER BY r.created_at ASC`,
      [row.user_id]
    );

    const tenants = membRes.rows.map((m) => ({
      id: m.id,
      slug: m.slug,
      name: m.name,
      roleSlug: m.role_slug,
      roleName: m.role_name,
      isActive: m.is_active,
    }));

    let activeTenantId = row.active_tenant_id;
    let activeMemb = membRes.rows.find((m) => m.id === activeTenantId) ?? null;
    if (!activeMemb && membRes.rows.length > 0) {
      activeMemb = membRes.rows[0];
      activeTenantId = activeMemb.id;
    }

    let permissions: string[] = [];
    if (activeMemb) {
      const permRes = await tx.query<{ permission_key: string }>(
        'SELECT permission_key FROM public.role_permissions WHERE role_id = $1',
        [activeMemb.role_id]
      );
      permissions = permRes.rows.map((p) => p.permission_key);
    }

    return {
      sessionId: row.session_id,
      userId: row.user_id,
      email: row.email,
      fullName: row.full_name,
      emailVerified: Boolean(row.email_verified_at),
      mfaEnabled: row.mfa_enabled,
      activeTenantId: activeMemb ? activeMemb.id : null,
      activeRoleSlug: activeMemb?.role_slug ?? null,
      activeRoleName: activeMemb?.role_name ?? null,
      permissions,
      isPlatformAdmin,
      platformAccessLevel,
      tenants,
    };
  });
}

export async function attachAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    req.auth = (await loadAuthContext(req)) ?? undefined;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({ error: 'Autenticação necessária.' });
    return;
  }
  next();
}

export function requireTenant(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({ error: 'Autenticação necessária.' });
    return;
  }
  if (!req.auth.activeTenantId) {
    res.status(403).json({ error: 'Nenhum restaurante vinculado à sessão. Conclua o onboarding.' });
    return;
  }
  next();
}

export function requirePermission(permissionKey: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth || !req.auth.activeTenantId) {
      res.status(401).json({ error: 'Autenticação e restaurante ativo são obrigatórios.' });
      return;
    }
    if (req.auth.activeRoleSlug === 'owner' || req.auth.activeRoleSlug === 'admin') {
      next();
      return;
    }
    if (!req.auth.permissions.includes(permissionKey)) {
      res.status(403).json({ error: `Permissão insuficiente: ${permissionKey}` });
      return;
    }
    next();
  };
}

export function requirePlatformAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({ error: 'Autenticação necessária.' });
    return;
  }
  if (!req.auth.isPlatformAdmin) {
    res.status(403).json({ error: 'Acesso restrito aos administradores da plataforma PedeAí.' });
    return;
  }
  next();
}
