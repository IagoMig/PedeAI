import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch } from './api';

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

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
  hasPermission: (key: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await apiFetch<{ authenticated: boolean; user: AuthUser | null }>('/api/v1/auth/me');
      setUser(data.authenticated ? data.user : null);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    } finally {
      setUser(null);
    }
  }, []);

  const hasPermission = useCallback(
    (key: string) => {
      if (!user) return false;
      if (user.activeRoleSlug === 'owner' || user.activeRoleSlug === 'admin') return true;
      return user.permissions.includes(key);
    },
    [user]
  );

  return (
    <AuthContext.Provider value={{ user, loading, refresh, logout, hasPermission }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
