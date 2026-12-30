import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  ClipboardList,
  UtensilsCrossed,
  MessageSquare,
  Printer,
  Truck,
  LayoutGrid,
  Monitor,
  ChefHat,
  Package,
  Users,
  Tag,
  Wallet,
  Calculator,
  Settings,
  Shield,
  Bell,
  LogOut,
  Volume2,
  VolumeX,
  ExternalLink,
  CreditCard,
  Menu,
  X,
  Moon,
  Sun,
} from 'lucide-react';
import { BrandMark } from './PublicSiteLayout';
import { useAuth } from '../lib/auth-context';
import { apiFetch, playOrderAlertChime, playWaiterCallBell } from '../lib/api';
import { canAccessRoute } from '../lib/rbac';
import { useToast, Modal, Button } from '../design-system';

interface NavItem {
  to: string;
  label: string;
  icon: React.ElementType;
  exact?: boolean;
}

const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'Dia a dia',
    items: [
      { to: '/app', label: 'Início', icon: LayoutDashboard, exact: true },
      { to: '/app/pedidos', label: 'Pedidos', icon: ClipboardList },
      { to: '/app/cardapio', label: 'Cardápio', icon: UtensilsCrossed },
      { to: '/app/delivery', label: 'Delivery', icon: Truck },
      { to: '/app/whatsapp', label: 'WhatsApp', icon: MessageSquare },
      { to: '/app/salao', label: 'Mesas', icon: LayoutGrid },
      { to: '/app/pdv', label: 'PDV e Caixa', icon: Monitor },
      { to: '/app/kds', label: 'Cozinha', icon: ChefHat },
      { to: '/app/impressao', label: 'Impressão', icon: Printer },
    ],
  },
  {
    label: 'Gestão',
    items: [
      { to: '/app/clientes', label: 'Clientes', icon: Users },
      { to: '/app/marketing', label: 'Cupons', icon: Tag },
      { to: '/app/estoque', label: 'Estoque', icon: Package },
      { to: '/app/financeiro', label: 'Financeiro', icon: Wallet },
      { to: '/app/minha-economia', label: 'Minha Economia', icon: Calculator },
    ],
  },
  {
    label: 'Loja',
    items: [
      { to: '/app/configuracoes', label: 'Minha Loja', icon: Settings },
      { to: '/app/equipe', label: 'Equipe', icon: Shield },
      { to: '/app/assinatura', label: 'Plano Pro', icon: CreditCard },
    ],
  },
];

export function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const { toast } = useToast();
  const loc = useLocation();
  const navigate = useNavigate();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const sidebarCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [restaurantLogoUrl, setRestaurantLogoUrl] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const [bellOpen, setBellOpen] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [unread, setUnread] = useState(0);
  const [alertModal, setAlertModal] = useState<{
    kind: 'waiter_call' | 'order_ready';
    title: string;
    body: string;
  } | null>(null);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('pedeai_admin_theme');
      return saved ? saved === 'dark' : true;
    } catch {
      return true;
    }
  });

  useEffect(() => {
    if (!user?.activeTenantId) return;
    apiFetch<{ restaurant?: { logo_url?: string | null } }>('/api/v1/tenant/restaurant')
      .then((d) => setRestaurantLogoUrl(d?.restaurant?.logo_url || null))
      .catch(() => undefined);
  }, [user?.activeTenantId]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('admin-dark');
    } else {
      root.classList.remove('admin-dark');
    }
    try {
      localStorage.setItem('pedeai_admin_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
    return () => {
      root.classList.remove('admin-dark');
    };
  }, [darkMode]);

  const activeTenant = user?.tenants.find((t) => t.id === user.activeTenantId);
  const isOrdersImmersive = loc.pathname.startsWith('/app/pedidos');
  const isMobileApp = (() => {
    try {
      const qs = new URLSearchParams(loc.search);
      if (qs.get('mobile_app') === '1') {
        sessionStorage.setItem('pedeai_mobile_app', '1');
        return true;
      }
      if (sessionStorage.getItem('pedeai_mobile_app') === '1') return true;
      if (typeof navigator !== 'undefined' && navigator.userAgent.includes('PedeAiMobileAdmin')) {
        return true;
      }
      if (typeof window !== 'undefined' && (window as any).Capacitor?.isNativePlatform?.()) {
        return true;
      }
    } catch {
      // ignore
    }
    return false;
  })();
  const visibleNavGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => {
      if (isMobileApp && item.to === '/app/impressao') return false;
      return canAccessRoute(user, item.to);
    }),
  })).filter((group) => group.items.length > 0);
  const seenNotifIdsRef = useRef<Set<string> | null>(null);
  const lastSoundAtRef = useRef<number>(0);

  const pushNativeNotification = (title: string, body: string) => {
    try {
      const webkitHandler = (window as any).webkit?.messageHandlers?.pedeAiNotify;
      if (webkitHandler) {
        webkitHandler.postMessage({ title, body });
      }
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification(title, { body });
      }
    } catch {
      // ignore
    }
  };

  const loadNotifications = (allowSound = false) => {
    apiFetch<{ notifications: any[]; unreadCount: number }>('/api/v1/tenant/notifications')
      .then((d) => {
        const list = d.notifications || [];
        if (seenNotifIdsRef.current === null) {
          seenNotifIdsRef.current = new Set(list.map((n: any) => String(n.id)));
        } else {
          const fresh = list.filter((n: any) => !n.is_read && !seenNotifIdsRef.current!.has(String(n.id)));
          list.forEach((n: any) => seenNotifIdsRef.current!.add(String(n.id)));
          if (allowSound && fresh.length > 0 && Date.now() - lastSoundAtRef.current > 2500) {
            const waiterNotif = fresh.find((n: any) =>
              n.type === 'table.call_waiter' || n.type === 'table.bill' || /gar[çc]om|conta solicitada/i.test(`${n.type || ''} ${n.title || ''}`)
            );
            const tableReadyNotif = fresh.find((n: any) => n.type === 'table.order_ready');
            lastSoundAtRef.current = Date.now();
            if (waiterNotif) {
              if (soundOn) playWaiterCallBell();
              setAlertModal({
                kind: 'waiter_call',
                title: waiterNotif.title || 'Chamado de garçom!',
                body: waiterNotif.body || 'Uma mesa está chamando você agora.',
              });
              pushNativeNotification(waiterNotif.title || 'Chamado de garçom!', waiterNotif.body || '');
            } else if (tableReadyNotif) {
              if (soundOn) playWaiterCallBell();
              setAlertModal({
                kind: 'order_ready',
                title: tableReadyNotif.title || 'Pedido pronto para mesa!',
                body: tableReadyNotif.body || 'Retire na cozinha e entregue na mesa.',
              });
              pushNativeNotification(tableReadyNotif.title || 'Pedido pronto!', tableReadyNotif.body || '');
            } else {
              if (soundOn) playOrderAlertChime();
              toast(fresh[0].title || 'Novo pedido recebido!', 'info');
              pushNativeNotification(fresh[0].title || 'Novo pedido!', fresh[0].body || '');
            }
          }
        }
        setNotifications(list);
        setUnread(d.unreadCount);
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => undefined);
    }
    loadNotifications(false);
    const es = new EventSource('/api/v1/tenant/events/stream', { withCredentials: true });
    es.addEventListener('order.confirmed', (e: MessageEvent) => {
      try {
        const parsed = JSON.parse(e.data);
        if (user?.activeRoleSlug === 'waiter') return;
        const msg = `Novo pedido #${parsed.payload?.orderNumber || ''}`;
        toast(msg, 'info');
        if (soundOn) {
          lastSoundAtRef.current = Date.now();
          playOrderAlertChime();
        }
        pushNativeNotification('Pedi · Novo Pedido', msg);
        loadNotifications(false);
      } catch {
        // ignore
      }
    });
    es.addEventListener('table.call_waiter', (e: MessageEvent) => {
      try {
        const parsed = JSON.parse(e.data);
        const targetUserId = parsed.payload?.targetUserId;
        if (targetUserId && user?.id && targetUserId !== user.id) return;
        const title = parsed.payload?.title || `Chamado de garçom — ${parsed.payload?.tableName || 'Mesa'}`;
        const body = parsed.payload?.body || 'O cliente está chamando você na mesa.';
        if (soundOn) {
          lastSoundAtRef.current = Date.now();
          playWaiterCallBell();
        }
        setAlertModal({ kind: 'waiter_call', title, body });
        pushNativeNotification(title, body);
        loadNotifications(false);
      } catch {
        // ignore
      }
    });
    es.addEventListener('table.order_ready', (e: MessageEvent) => {
      try {
        const parsed = JSON.parse(e.data);
        const targetUserId = parsed.payload?.targetUserId;
        if (targetUserId && user?.id && targetUserId !== user.id) return;
        const title = parsed.payload?.title || `Pedido #${parsed.payload?.orderNumber || ''} pronto!`;
        const body = parsed.payload?.body || `Retire na cozinha e leve para ${parsed.payload?.tableName || 'a mesa'}.`;
        if (soundOn) {
          lastSoundAtRef.current = Date.now();
          playWaiterCallBell();
        }
        setAlertModal({ kind: 'order_ready', title, body });
        pushNativeNotification(title, body);
        loadNotifications(false);
      } catch {
        // ignore
      }
    });
    const poll = setInterval(() => {
      loadNotifications(true);
    }, 6000);

    // Mantém eventual sessão WhatsApp aquecida na nuvem em qualquer tela do painel caso não haja Daemon 24/7
    let pulseStopped = false;
    const keepWhatsAppCloudWarm = async () => {
      while (!pulseStopped) {
        try {
          const st = await apiFetch<{ channel?: { desired_state?: string }; runtimeMode?: string }>(
            '/api/v1/tenant/whatsapp/status'
          );
          if (pulseStopped || st?.runtimeMode === 'daemon' || st?.channel?.desired_state !== 'connected') {
            break;
          }
          const p = await apiFetch<{ runtimeMode?: string }>('/api/v1/tenant/whatsapp/cloud-pulse');
          if (pulseStopped || p?.runtimeMode === 'daemon') break;
        } catch {
          break;
        }
      }
    };
    void keepWhatsAppCloudWarm();

    return () => {
      pulseStopped = true;
      clearInterval(poll);
      es.close();
    };
  }, [soundOn, user?.id, user?.activeRoleSlug]);

  async function markAllRead() {
    await apiFetch('/api/v1/tenant/notifications/read-all', { method: 'POST' });
    setUnread(0);
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
  }

  async function handleLogout() {
    await logout();
    navigate('/login');
  }

  function handleSidebarEnter() {
    if (sidebarCloseTimerRef.current) {
      clearTimeout(sidebarCloseTimerRef.current);
      sidebarCloseTimerRef.current = null;
    }
    setSidebarExpanded(true);
  }

  function handleSidebarLeave() {
    if (sidebarCloseTimerRef.current) {
      clearTimeout(sidebarCloseTimerRef.current);
    }
    sidebarCloseTimerRef.current = setTimeout(() => {
      setSidebarExpanded(false);
    }, 220);
  }

  useEffect(() => {
    return () => {
      if (sidebarCloseTimerRef.current) {
        clearTimeout(sidebarCloseTimerRef.current);
      }
    };
  }, []);

  const userInitial = (user?.fullName || 'P').trim().slice(0, 1).toUpperCase();

  const sidebarContent = (
    <div
      className={`flex flex-col h-full glass-sidebar text-[#F7EDDB] transition-[background-color,border-color,box-shadow] duration-300 ${
        sidebarExpanded ? 'glass-sidebar-expanded' : ''
      }`}
    >
      {/* Logo Pedi + Logo do Restaurante exclusivamente na sidebar */}
      <div className="h-16 px-3.5 flex items-center justify-between border-b border-[#F7EDDB]/[0.08] shrink-0 overflow-hidden">
        <Link
          to="/app"
          onClick={(e) => {
            if (typeof window !== 'undefined' && window.matchMedia('(hover: none)').matches && !sidebarExpanded) {
              e.preventDefault();
              setSidebarExpanded(true);
            }
          }}
          className="focus:outline-none flex items-center justify-center w-full lg:justify-start transition-opacity hover:opacity-90"
          title={activeTenant?.name ? `Pedi · ${activeTenant.name}` : 'Pedi'}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/assets/brand/pedi-logo.png"
              alt="Pedi"
              className={`object-contain shrink-0 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                sidebarExpanded ? 'h-8 w-auto' : 'h-7 w-11 mx-auto'
              }`}
            />
            {sidebarExpanded && (
              <>
                <span className="h-5 w-px bg-[#F7EDDB]/16 shrink-0" aria-hidden="true" />
                {restaurantLogoUrl ? (
                  <img
                    src={restaurantLogoUrl}
                    alt={activeTenant?.name || 'Restaurante'}
                    className="h-8 w-8 rounded-lg object-contain bg-white/95 p-0.5 border border-[#F7EDDB]/18 shrink-0"
                  />
                ) : (
                  <span
                    title={activeTenant?.name || 'Restaurante'}
                    className="h-8 w-8 rounded-lg bg-[#6B1A30]/75 border border-[#F7EDDB]/18 text-xs font-extrabold text-[#F7EDDB] flex items-center justify-center shrink-0"
                  >
                    {(activeTenant?.name || 'R').trim().slice(0, 1).toUpperCase()}
                  </span>
                )}
              </>
            )}
          </div>
        </Link>
        {sidebarExpanded && (
          <button
            type="button"
            onClick={() => setSidebarExpanded(false)}
            className="hidden lg:inline-flex [@media(hover:hover)]:hidden p-1.5 rounded-lg text-[#F7EDDB]/65 hover:text-[#F7EDDB] hover:bg-[#F7EDDB]/10 cursor-pointer shrink-0"
            aria-label="Retrair menu"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Categorias e itens com expansão suave de largura, opacidade e deslocamento */}
      <nav className="flex-1 overflow-y-auto overflow-x-hidden px-2.5 py-4 space-y-5 wine-scrollbar">
        {visibleNavGroups.map((group, groupIdx) => (
          <div key={group.label}>
            <div className="h-5 mb-1.5 flex items-center px-2.5">
              {sidebarExpanded ? (
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#F7EDDB]/45 whitespace-nowrap transition-all duration-200 opacity-100 translate-x-0">
                  {group.label}
                </p>
              ) : (
                groupIdx > 0 && <span className="mx-auto block w-5 h-px bg-[#F7EDDB]/14" />
              )}
            </div>
            <div className="space-y-1">
              {group.items.map((item) => {
                const isActive = item.exact
                  ? loc.pathname === item.to
                  : loc.pathname.startsWith(item.to);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    title={!sidebarExpanded ? item.label : undefined}
                    onClick={() => {
                      setMobileOpen(false);
                      if (typeof window !== 'undefined' && window.matchMedia('(hover: none)').matches) {
                        setSidebarExpanded(false);
                      }
                    }}
                    className={`group relative flex items-center h-10 rounded-xl border transition-all duration-200 ${
                      sidebarExpanded ? 'px-3 gap-3 justify-start' : 'px-0 justify-center'
                    } ${
                      isActive
                        ? 'glass-nav-active font-semibold'
                        : 'border-transparent text-[#F7EDDB]/70 hover:bg-[#F7EDDB]/[0.07] hover:border-[#F7EDDB]/[0.10] hover:text-[#F7EDDB]'
                    }`}
                  >
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1/2 -translate-y-1/2 h-4 w-[2.5px] rounded-r-full bg-[#F7EDDB]"
                      />
                    )}
                    <Icon
                      strokeWidth={isActive ? 2 : 1.75}
                      className={`h-[18px] w-[18px] shrink-0 transition-all duration-200 ${
                        isActive
                          ? 'text-[#F7EDDB]'
                          : 'text-[#F7EDDB]/58 group-hover:text-[#F7EDDB] group-hover:scale-[1.06]'
                      }`}
                    />
                    <span
                      className={`text-[13.5px] whitespace-nowrap overflow-hidden transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        sidebarExpanded
                          ? 'opacity-100 translate-x-0 max-w-[168px]'
                          : 'opacity-0 -translate-x-2 max-w-0 pointer-events-none'
                      }`}
                    >
                      {item.label}
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Rodapé: Perfil do usuário, Página de pedidos e Sair */}
      <div className="border-t border-[#F7EDDB]/[0.08] p-2.5 shrink-0 space-y-2 overflow-hidden">
        {user && (
          <div
            title={!sidebarExpanded ? `${user.fullName} · ${user.activeRoleName || user.activeRoleSlug || 'Equipe'}` : undefined}
            className={`flex items-center rounded-xl bg-black/22 border border-[#F7EDDB]/[0.08] transition-all duration-200 ${
              sidebarExpanded ? 'px-2.5 py-2 gap-2.5' : 'p-1.5 justify-center'
            }`}
          >
            <span className="h-7 w-7 rounded-lg bg-[#6B1A30]/65 border border-[#F7EDDB]/18 text-[11px] font-bold text-[#F7EDDB] flex items-center justify-center shrink-0">
              {userInitial}
            </span>
            <div
              className={`min-w-0 overflow-hidden transition-all duration-250 ${
                sidebarExpanded ? 'opacity-100 max-w-[165px]' : 'opacity-0 max-w-0 pointer-events-none'
              }`}
            >
              <p className="text-xs font-semibold text-[#F7EDDB] truncate">{user.fullName}</p>
              <p className="text-[11px] text-[#F7EDDB]/55 truncate">
                {user.activeRoleName || user.activeRoleSlug || 'Equipe'}
              </p>
            </div>
          </div>
        )}

        {user?.platformAccessLevel === 'super_admin' && (
          <Link
            to="/super-admin"
            title={!sidebarExpanded ? 'Super Admin Pedi' : undefined}
            className={`flex items-center h-9 rounded-xl text-xs font-semibold text-[#F7EDDB] bg-[#6B1A30]/75 hover:bg-[#7D2039] border border-[#F7EDDB]/22 transition-all duration-200 ${
              sidebarExpanded ? 'px-3 justify-between gap-2' : 'justify-center px-0'
            }`}
          >
            <span
              className={`truncate whitespace-nowrap transition-all duration-250 ${
                sidebarExpanded ? 'opacity-100 max-w-[165px]' : 'opacity-0 max-w-0 pointer-events-none'
              }`}
            >
              Super Admin Pedi
            </span>
            <Shield className="h-3.5 w-3.5 shrink-0 text-[#F7EDDB]" />
          </Link>
        )}

        {activeTenant && (
          <Link
            to={`/${activeTenant.slug}`}
            target="_blank"
            title={!sidebarExpanded ? 'Ver página de pedidos' : undefined}
            className={`flex items-center h-9 rounded-xl text-xs font-semibold text-[#F7EDDB] bg-[#F7EDDB]/[0.09] hover:bg-[#F7EDDB]/[0.16] border border-[#F7EDDB]/[0.15] transition-all duration-200 shadow-[inset_0_1px_0_rgba(247,237,219,0.16)] ${
              sidebarExpanded ? 'px-3 justify-between gap-2' : 'justify-center px-0'
            }`}
          >
            <span
              className={`truncate whitespace-nowrap transition-all duration-250 ${
                sidebarExpanded ? 'opacity-100 max-w-[165px]' : 'opacity-0 max-w-0 pointer-events-none'
              }`}
            >
              Ver página de pedidos
            </span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#F7EDDB]/85" />
          </Link>
        )}

        <button
          onClick={handleLogout}
          title={!sidebarExpanded ? 'Sair' : undefined}
          className={`w-full flex items-center h-9 rounded-xl text-xs text-[#F7EDDB]/60 hover:text-[#F7EDDB] hover:bg-[#F7EDDB]/[0.07] cursor-pointer transition-all duration-200 ${
            sidebarExpanded ? 'px-3 gap-2.5 justify-start' : 'justify-center px-0'
          }`}
        >
          <LogOut className="h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span
            className={`whitespace-nowrap overflow-hidden transition-all duration-250 ${
              sidebarExpanded ? 'opacity-100 max-w-[120px]' : 'opacity-0 max-w-0 pointer-events-none'
            }`}
          >
            Sair
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <div
      className={`min-h-screen flex relative ${
        isOrdersImmersive
          ? 'pedi-ambient-orders text-[#F6F1EC]'
          : darkMode
            ? 'pedi-ambient-canvas text-[#F6F1EC]'
            : 'bg-[#F7F5F2] text-[#252525]'
      }`}
    >
      {/* Planos arquitetônicos sólidos (ZERO gradientes, ZERO neon) para tornar o blur do vidro realmente perceptível */}
      {(darkMode || isOrdersImmersive) && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
        >
          <div className="absolute -top-32 left-[8%] h-[420px] w-[520px] rounded-full bg-[#4A0E20] opacity-[0.26] blur-[120px]" />
          <div className="absolute top-[36%] right-[-6%] h-[440px] w-[440px] rounded-full bg-[#380B19] opacity-[0.22] blur-[130px]" />
          <div className="absolute -bottom-36 left-[34%] h-[380px] w-[560px] rounded-full bg-[#2B0A14] opacity-[0.24] blur-[125px]" />
        </div>
      )}

      {/* Espaçador fixo de 72px no desktop para evitar qualquer reflow ao expandir a sidebar */}
      <div className="hidden lg:block w-[72px] shrink-0" aria-hidden="true" />

      {/* Sidebar flutuante com expansão automática por hover (e toque em tablets) */}
      <aside
        onMouseEnter={handleSidebarEnter}
        onMouseLeave={handleSidebarLeave}
        className={`hidden lg:block fixed top-0 left-0 bottom-0 z-40 transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          sidebarExpanded ? 'w-[252px]' : 'w-[72px]'
        }`}
      >
        {sidebarContent}
      </aside>

      {/* Folha inferior de "Mais opções" no mobile */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end">
          <div
            className="flex-1 bg-black/60"
            style={{ backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)' }}
            onClick={() => setMobileOpen(false)}
          />
          <div className="glass-sidebar text-[#F7EDDB] rounded-t-3xl border-t border-[#F7EDDB]/18 max-h-[78vh] overflow-y-auto pb-[calc(1rem+env(safe-area-inset-bottom))] animate-fade-up">
            <div className="px-5 py-4 border-b border-[#F7EDDB]/10 flex items-center justify-between">
              <div>
                <p className="text-sm font-bold text-[#F7EDDB]">{user?.fullName}</p>
                <p className="text-[11px] text-[#F7EDDB]/60">
                  Cargo: {user?.activeRoleName || user?.activeRoleSlug || 'Equipe'}
                </p>
              </div>
              <button
                onClick={() => setMobileOpen(false)}
                className="p-1.5 rounded-lg text-[#F7EDDB]/75 hover:text-[#F7EDDB] hover:bg-[#F7EDDB]/10 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-4 space-y-4">
              {visibleNavGroups.map((group) => (
                <div key={group.label}>
                  <p className="px-2 mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#F7EDDB]/45">
                    {group.label}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {group.items.map((item) => {
                      const isActive = item.exact
                        ? loc.pathname === item.to
                        : loc.pathname.startsWith(item.to);
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.to}
                          to={item.to}
                          onClick={() => setMobileOpen(false)}
                          className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition-all ${
                            isActive
                              ? 'glass-nav-active'
                              : 'bg-[#F7EDDB]/[0.06] border border-[#F7EDDB]/[0.08] text-[#F7EDDB]/85 hover:bg-[#F7EDDB]/[0.12]'
                          }`}
                        >
                          <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                          <span className="truncate">{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
              <button
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-[#F7EDDB] bg-[#F7EDDB]/10 hover:bg-[#F7EDDB]/18 border border-[#F7EDDB]/15 rounded-xl cursor-pointer transition-colors"
              >
                <LogOut className="h-4 w-4" /> Sair da conta
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0 relative z-10">
        <header
          className={`h-14 sticky top-0 z-30 px-4 sm:px-7 flex items-center justify-between gap-4 ${
            isOrdersImmersive
              ? 'glass-wine text-[#F7EDDB]'
              : darkMode
                ? 'glass-header text-[#F6F1EC]'
                : 'glass-overlay border-x-0 border-t-0 border-b border-[#E5E3DF] text-[#252525]'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <Link to="/app" className="lg:hidden shrink-0 inline-flex items-center gap-2">
              <BrandMark dark size="sm" />
              {restaurantLogoUrl && (
                <img
                  src={restaurantLogoUrl}
                  alt={activeTenant?.name || 'Restaurante'}
                  className="h-7 w-7 rounded-lg object-contain bg-white/95 p-0.5 border border-[#F7EDDB]/18"
                />
              )}
            </Link>
            {user?.activeRoleName && (
              <span className="lg:hidden rounded-full bg-[#F7EDDB]/12 border border-[#F7EDDB]/20 text-[#F7EDDB] px-2.5 py-0.5 text-[10px] font-semibold shrink-0">
                {user.activeRoleName}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 relative">
            <button
              onClick={() => setDarkMode((d) => !d)}
              className={`p-2 rounded-xl cursor-pointer transition-colors ${
                isOrdersImmersive || darkMode
                  ? 'text-[#F7EDDB]/75 hover:text-[#F7EDDB] hover:bg-[#F7EDDB]/10'
                  : 'text-[#6B6B6B] hover:bg-[#ECEAE5]'
              }`}
              title={darkMode ? 'Alternar para modo claro' : 'Alternar para modo escuro'}
              aria-label={darkMode ? 'Alternar para modo claro' : 'Alternar para modo escuro'}
            >
              {darkMode ? <Sun className="h-4 w-4" strokeWidth={1.75} /> : <Moon className="h-4 w-4" strokeWidth={1.75} />}
            </button>

            <button
              onClick={() => setSoundOn((s) => !s)}
              className={`p-2 rounded-xl cursor-pointer transition-colors ${
                isOrdersImmersive || darkMode
                  ? 'text-[#F7EDDB]/75 hover:text-[#F7EDDB] hover:bg-[#F7EDDB]/10'
                  : 'text-[#6B6B6B] hover:bg-[#ECEAE5]'
              }`}
              title="Alerta sonoro"
            >
              {soundOn ? (
                <Volume2
                  strokeWidth={1.75}
                  className={`h-4 w-4 ${isOrdersImmersive || darkMode ? 'text-[#F7EDDB]' : 'text-[#5B1728]'}`}
                />
              ) : (
                <VolumeX strokeWidth={1.75} className="h-4 w-4" />
              )}
            </button>

            <button
              onClick={() => setBellOpen((o) => !o)}
              className={`relative p-2 rounded-xl cursor-pointer transition-colors ${
                isOrdersImmersive || darkMode
                  ? 'text-[#F7EDDB]/75 hover:text-[#F7EDDB] hover:bg-[#F7EDDB]/10'
                  : 'text-[#6B6B6B] hover:bg-[#ECEAE5]'
              }`}
              aria-label="Notificações"
            >
              <Bell className="h-4 w-4" strokeWidth={1.75} />
              {unread > 0 && (
                <span className="absolute top-1 right-1 h-4 min-w-4 px-1 rounded-full text-[10px] font-bold flex items-center justify-center tabular-nums bg-[#F7EDDB] text-[#3D0D1B]">
                  {unread > 9 ? '9+' : unread}
                </span>
              )}
            </button>

            {bellOpen && (
              <div className="absolute right-0 top-12 w-80 glass-overlay rounded-2xl overflow-hidden z-50 animate-glass-pop">
                <div className="px-4 py-3 border-b border-[#E5E3DF] flex items-center justify-between">
                  <span className="text-xs font-bold text-[#252525]">Avisos</span>
                  <button
                    onClick={markAllRead}
                    className="text-xs font-semibold text-[#5B1728] hover:underline cursor-pointer"
                  >
                    Limpar
                  </button>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-[#E5E3DF]">
                  {notifications.length === 0 ? (
                    <p className="p-6 text-xs text-[#6B6B6B] text-center">Nenhum aviso no momento.</p>
                  ) : (
                    notifications.slice(0, 8).map((n) => (
                      <div key={n.id} className="p-3.5 text-xs hover:bg-[#FAF9F7] transition-colors">
                        <p className="font-semibold text-[#252525]">{n.title}</p>
                        <p className="text-[#6B6B6B] mt-0.5 leading-relaxed">{n.body}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </header>

        <main
          className={
            isOrdersImmersive
              ? 'flex-1 w-full pb-20 lg:pb-0'
              : 'flex-1 p-4 sm:p-8 pb-24 lg:pb-8 max-w-6xl w-full mx-auto'
          }
        >
          {children}
        </main>

        {/* Barra de navegação inferior no mobile em Liquid Glass */}
        {(() => {
          const flatItems = visibleNavGroups.flatMap((g) => g.items);
          const hasMore = flatItems.length > 4;
          const primaryItems = hasMore ? flatItems.slice(0, 4) : flatItems;
          return (
            <nav
              aria-label="Navegação inferior"
              className="lg:hidden fixed bottom-0 inset-x-0 z-40 glass-sidebar border-r-0 border-t border-[#F7EDDB]/14 pb-[env(safe-area-inset-bottom)]"
            >
              <div className="flex items-center justify-around h-16 px-1">
                {primaryItems.map((item) => {
                  const isActive = item.exact
                    ? loc.pathname === item.to
                    : loc.pathname.startsWith(item.to);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      className={`flex flex-col items-center justify-center gap-1 flex-1 py-1.5 rounded-xl transition-all ${
                        isActive ? 'text-[#F7EDDB] font-semibold' : 'text-[#F7EDDB]/55 hover:text-[#F7EDDB]'
                      }`}
                    >
                      <span
                        className={`p-1.5 rounded-xl transition-all ${
                          isActive ? 'glass-nav-active' : ''
                        }`}
                      >
                        <Icon className="h-4 w-4" strokeWidth={1.85} />
                      </span>
                      <span className="text-[10px] leading-none truncate max-w-[68px]">
                        {item.label}
                      </span>
                    </Link>
                  );
                })}
                {hasMore ? (
                  <button
                    type="button"
                    onClick={() => setMobileOpen(true)}
                    className="flex flex-col items-center justify-center gap-1 flex-1 py-1.5 text-[#F7EDDB]/65 hover:text-[#F7EDDB] cursor-pointer"
                  >
                    <span className="p-1.5 rounded-xl">
                      <Menu className="h-4 w-4" strokeWidth={1.75} />
                    </span>
                    <span className="text-[10px] leading-none">Mais</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex flex-col items-center justify-center gap-1 flex-1 py-1.5 text-[#F7EDDB]/55 hover:text-[#F7EDDB] cursor-pointer"
                  >
                    <span className="p-1.5 rounded-xl">
                      <LogOut className="h-4 w-4" strokeWidth={1.75} />
                    </span>
                    <span className="text-[10px] leading-none">Sair</span>
                  </button>
                )}
              </div>
            </nav>
          );
        })()}
      </div>

      {/* Modal de alerta imediato (Chamado de Garçom / Pedido pronto para entrega na mesa) */}
      <Modal
        open={Boolean(alertModal)}
        onClose={() => setAlertModal(null)}
        title={
          alertModal?.kind === 'order_ready'
            ? 'Pedido pronto para levar à mesa!'
            : 'Chamado na Mesa!'
        }
      >
        {alertModal && (
          <div className="space-y-4 text-center py-2">
            <div className="mx-auto h-14 w-14 rounded-2xl bg-[#5B1728] text-[#F7EDDB] border border-[#F7EDDB]/20 flex items-center justify-center">
              {alertModal.kind === 'order_ready' ? (
                <ChefHat className="h-7 w-7" />
              ) : (
                <Bell className="h-7 w-7" />
              )}
            </div>
            <div className="space-y-1">
              <p className="text-lg font-extrabold text-[#252525]">{alertModal.title}</p>
              <p className="text-sm text-[#6B6B6B]">{alertModal.body}</p>
            </div>
            <Button
              type="button"
              size="lg"
              className="w-full"
              onClick={() => {
                setAlertModal(null);
                if (loc.pathname !== '/app/salao') {
                  navigate('/app/salao');
                }
              }}
            >
              {alertModal.kind === 'order_ready' ? 'Confirmar retirada' : 'Estou indo atender'}
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}
