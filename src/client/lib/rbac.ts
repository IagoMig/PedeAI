import type { AuthUser } from './auth-context';

export interface RouteAccessRule {
  permission?: string;
  roles?: string[];
}

/**
 * Mapa oficial de acesso por cargo e permissão no painel do restaurante.
 * Proprietário (owner) e Administrador (admin) têm acesso completo.
 */
const ROUTE_ACCESS_MAP: Record<string, RouteAccessRule> = {
  '/app': {
    roles: ['owner', 'admin', 'manager', 'attendant', 'cashier', 'finance', 'viewer'],
  },
  '/app/pedidos': {
    roles: ['owner', 'admin', 'manager', 'attendant', 'cashier', 'kitchen', 'courier', 'dispatch', 'finance', 'viewer'],
  },
  '/app/cardapio': {
    permission: 'products.manage',
  },
  '/app/delivery': {
    roles: ['owner', 'admin', 'manager', 'attendant', 'courier', 'dispatch'],
  },
  '/app/whatsapp': {
    roles: ['owner', 'admin', 'manager', 'attendant'],
  },
  '/app/whatsapp/configuracoes': {
    roles: ['owner', 'admin', 'manager'],
  },
  '/app/salao': {
    roles: ['owner', 'admin', 'manager', 'attendant', 'cashier', 'waiter'],
  },
  '/app/garcom': {
    roles: ['owner', 'admin', 'manager', 'attendant', 'cashier', 'waiter'],
  },
  '/app/reservas': {
    roles: ['owner', 'admin', 'manager', 'attendant', 'waiter'],
  },
  '/app/pdv': {
    permission: 'cash.manage',
  },
  '/app/caixa': {
    permission: 'cash.manage',
  },
  '/app/kds': {
    roles: ['owner', 'admin', 'manager', 'kitchen', 'attendant'],
  },
  '/app/impressao': {
    roles: ['owner', 'admin', 'manager', 'cashier', 'attendant'],
  },
  '/app/clientes': {
    permission: 'customers.manage',
  },
  '/app/marketing': {
    permission: 'coupons.manage',
  },
  '/app/estoque': {
    permission: 'products.manage',
  },
  '/app/financeiro': {
    permission: 'finance.view',
  },
  '/app/relatorios': {
    permission: 'finance.view',
  },
  '/app/minha-economia': {
    permission: 'finance.view',
  },
  '/app/configuracoes': {
    permission: 'settings.manage',
  },
  '/app/equipe': {
    permission: 'team.manage',
  },
  '/app/integracoes': {
    permission: 'integrations.manage',
  },
  '/app/assinatura': {
    roles: ['owner', 'admin'],
  },
};

export function getDefaultRouteForRole(roleSlug: string | null | undefined): string {
  switch (roleSlug) {
    case 'waiter':
      return '/app/salao';
    case 'kitchen':
      return '/app/kds';
    case 'courier':
    case 'dispatch':
      return '/app/delivery';
    case 'cashier':
      return '/app/pdv';
    case 'marketing':
      return '/app/marketing';
    case 'finance':
      return '/app/financeiro';
    default:
      return '/app';
  }
}

export function canAccessRoute(user: AuthUser | null, path: string): boolean {
  if (!user) return false;
  const role = user.activeRoleSlug;
  if (role === 'owner' || role === 'admin') return true;

  const rule = ROUTE_ACCESS_MAP[path];
  if (!rule) return true;

  if (rule.roles && role) {
    return rule.roles.includes(role);
  }
  if (rule.permission) {
    return user.permissions.includes(rule.permission);
  }
  return true;
}
