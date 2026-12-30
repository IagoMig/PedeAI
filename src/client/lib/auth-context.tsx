import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { apiFetch } from './api';
import { getDefaultRouteForRole } from './rbac';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
  mustChangePassword?: boolean;
  activeTenantId: string | null;
  activeTenantPlatformStatus?: string | null;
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
    platformStatus?: string;
  }>;
}

export function resolvePostAuthDestination(
  u: Pick<
    AuthUser,
    | 'mustChangePassword'
    | 'platformAccessLevel'
    | 'isPlatformAdmin'
    | 'activeTenantId'
    | 'activeRoleSlug'
  > | null
): string {
  if (!u) return '/login';
  if (u.mustChangePassword) return '/alterar-senha';
  if (u.platformAccessLevel === 'super_admin') return '/super-admin';
  if (u.isPlatformAdmin && !u.activeTenantId) return '/platform';
  if (u.activeTenantId) return getDefaultRouteForRole(u.activeRoleSlug);
  return '/onboarding';
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  refresh: () => Promise<AuthUser | null>;
  applyAuthenticatedUser: (nextUser: AuthUser | null) => void;
  logout: () => Promise<void>;
  hasPermission: (key: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const applyAuthenticatedUser = useCallback((nextUser: AuthUser | null) => {
    try {
      flushSync(() => {
        setUser(nextUser);
        setLoading(false);
      });
    } catch {
      setUser(nextUser);
      setLoading(false);
    }
  }, []);

  const refresh = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const data = await apiFetch<{ authenticated: boolean; user: AuthUser | null }>(
        '/api/v1/auth/me'
      );
      const resolved = data.authenticated ? data.user : null;
      applyAuthenticatedUser(resolved);
      return resolved;
    } catch {
      applyAuthenticatedUser(null);
      return null;
    }
  }, [applyAuthenticatedUser]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    } finally {
      applyAuthenticatedUser(null);
    }
  }, [applyAuthenticatedUser]);

  const hasPermission = useCallback(
    (key: string) => {
      if (!user) return false;
      if (user.activeRoleSlug === 'owner' || user.activeRoleSlug === 'admin') return true;
      return user.permissions.includes(key);
    },
    [user]
  );

  return (
    <AuthContext.Provider
      value={{ user, loading, refresh, applyAuthenticatedUser, logout, hasPermission }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
