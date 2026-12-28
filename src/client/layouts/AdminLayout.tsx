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
        pushNativeNotification('PedeAí · Novo Pedido', msg);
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
    // Poll leve de fallback para ambientes serverless (garante alerta sonoro e modal em tempo real)
    const poll = setInterval(() => {
      loadNotifications(true);
    }, 6000);
    return () => {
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

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#3D0D1B] text-white border-r border-white/10">
      <div className="h-14 px-4 flex items-center justify-between border-b border-white/10 shrink-0">
        <Link to="/app" className="focus:outline-none">
          <BrandMark dark />
        </Link>
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-white/70 hover:text-white cursor-pointer"
          aria-label="Fechar menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5 wine-scrollbar">
        {visibleNavGroups.map((group) => (
          <div key={group.label}>
            <p className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-white/45">
              {group.label}
            </p>
            <div className="space-y-0.5">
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
                    className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors ${
                      isActive
                        ? 'bg-white text-[#3D0D1B] font-bold'
                        : 'text-white/80 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#5B1728]' : ''}`} />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 p-3 shrink-0 space-y-1.5">
        {user && (
          <div className="px-3 py-2 rounded-xl bg-white/5 border border-white/10">
            <p className="text-xs font-semibold text-white truncate">{user.fullName}</p>
            <p className="text-[11px] text-white/65 truncate">
              Cargo: {user.activeRoleName || user.activeRoleSlug || 'Equipe'}
            </p>
          </div>
        )}
        {activeTenant && (
          <Link
            to={`/${activeTenant.slug}`}
            target="_blank"
            className="flex items-center justify-between px-3 py-2 text-xs font-semibold text-white bg-[#5B1728] hover:bg-[#702C3B] rounded-xl transition-colors"
          >
            <span className="truncate">Ver página de pedidos</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
          </Link>
        )}
        <button
          onClick={handleLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-white/70 hover:text-white rounded-xl hover:bg-white/10 cursor-pointer"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          <span>Sair</span>
        </button>
      </div>
    </div>
  );

  return (
    <div
      className={`min-h-screen flex ${
        isOrdersImmersive
          ? 'bg-[#5B1728]'
          : darkMode
            ? 'bg-[#141213] text-[#F3EFEA]'
            : 'bg-[#F7F5F2] text-[#252525]'
      }`}
    >
      <aside className="hidden lg:block w-56 shrink-0 sticky top-0 h-screen">{sidebarContent}</aside>

      {/* Folha inferior de "Mais opções" no mobile quando o cargo possui mais de 4 abas */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end">
          <div className="flex-1 bg-black/55" onClick={() => setMobileOpen(false)} />
          <div className="bg-[#3D0D1B] text-white rounded-t-3xl border-t border-white/15 max-h-[78vh] overflow-y-auto pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <div>
                <p className="text-sm font-bold text-white">{user?.fullName}</p>
                <p className="text-[11px] text-white/65">
                  Cargo: {user?.activeRoleName || user?.activeRoleSlug || 'Equipe'}
                </p>
              </div>
              <button
                onClick={() => setMobileOpen(false)}
                className="p-1.5 rounded-lg text-white/75 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-4 space-y-4">
              {visibleNavGroups.map((group) => (
                <div key={group.label}>
                  <p className="px-2 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-white/45">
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
                          className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold ${
                            isActive
                              ? 'bg-white text-[#3D0D1B]'
                              : 'bg-white/10 text-white/90 hover:bg-white/15'
                          }`}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
              <button
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-white/10 hover:bg-white/20 rounded-xl cursor-pointer"
              >
                <LogOut className="h-4 w-4" /> Sair da conta
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header
          className={`h-14 sticky top-0 z-30 px-4 sm:px-6 flex items-center justify-between gap-4 ${
            isOrdersImmersive
              ? 'glass-wine text-white'
              : 'glass-overlay border-x-0 border-t-0 border-b border-[#E5E3DF] text-[#252525]'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <p className={`text-sm font-bold truncate ${isOrdersImmersive ? 'text-white' : 'text-[#252525]'}`}>
              {activeTenant?.name || 'Meu Restaurante'}
            </p>
            {user?.activeRoleName && (
              <span className="lg:hidden rounded-full bg-[#5B1728] text-white px-2 py-0.5 text-[10px] font-bold shrink-0">
                {user.activeRoleName}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 relative">
            <button
              onClick={() => setDarkMode((d) => !d)}
              className={`p-2 rounded-xl cursor-pointer ${
                isOrdersImmersive
                  ? 'text-white/80 hover:bg-white/10'
                  : darkMode
                    ? 'text-[#D6CFD2] hover:bg-[#282225]'
                    : 'text-[#6B6B6B] hover:bg-[#ECEAE5]'
              }`}
              title={darkMode ? 'Alternar para modo claro' : 'Alternar para modo escuro'}
              aria-label={darkMode ? 'Alternar para modo claro' : 'Alternar para modo escuro'}
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              onClick={() => setSoundOn((s) => !s)}
              className={`p-2 rounded-xl cursor-pointer ${
                isOrdersImmersive
                  ? 'text-white/80 hover:bg-white/10'
                  : 'text-[#6B6B6B] hover:bg-[#ECEAE5]'
              }`}
              title="Alerta sonoro"
            >
              {soundOn ? (
                <Volume2 className={`h-4 w-4 ${isOrdersImmersive ? 'text-white' : 'text-[#5B1728]'}`} />
              ) : (
                <VolumeX className="h-4 w-4" />
              )}
            </button>

            <button
              onClick={() => setBellOpen((o) => !o)}
              className={`relative p-2 rounded-xl cursor-pointer ${
                isOrdersImmersive
                  ? 'text-white/80 hover:bg-white/10'
                  : 'text-[#6B6B6B] hover:bg-[#ECEAE5]'
              }`}
              aria-label="Notificações"
            >
              <Bell className="h-4 w-4" />
              {unread > 0 && (
                <span
                  className={`absolute top-1 right-1 h-4 min-w-4 px-1 rounded-full text-[10px] font-bold flex items-center justify-center tabular-nums ${
                    isOrdersImmersive ? 'bg-white text-[#3D0D1B]' : 'bg-[#5B1728] text-white'
                  }`}
                >
                  {unread > 9 ? '9+' : unread}
                </span>
              )}
            </button>

            {bellOpen && (
              <div className="absolute right-0 top-12 w-80 glass-overlay rounded-2xl overflow-hidden z-50 text-[#252525]">
                <div className="px-4 py-3 border-b border-[#E5E3DF] flex items-center justify-between bg-white/90">
                  <span className="text-xs font-bold">Avisos</span>
                  <button
                    onClick={markAllRead}
                    className="text-xs font-semibold text-[#5B1728] hover:underline cursor-pointer"
                  >
                    Limpar
                  </button>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-[#E5E3DF] bg-white">
                  {notifications.length === 0 ? (
                    <p className="p-5 text-xs text-[#6B6B6B] text-center">Nenhum aviso.</p>
                  ) : (
                    notifications.slice(0, 8).map((n) => (
                      <div key={n.id} className="p-3 text-xs">
                        <p className="font-semibold text-[#252525]">{n.title}</p>
                        <p className="text-[#6B6B6B] mt-0.5">{n.body}</p>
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
              : 'flex-1 p-4 sm:p-7 pb-24 lg:pb-7 max-w-6xl w-full mx-auto'
          }
        >
          {children}
        </main>

        {/* Barra de navegação inferior no app / mobile (substitui a sidebar) */}
        {(() => {
          const flatItems = visibleNavGroups.flatMap((g) => g.items);
          const hasMore = flatItems.length > 4;
          const primaryItems = hasMore ? flatItems.slice(0, 4) : flatItems;
          return (
            <nav
              aria-label="Navegação inferior"
              className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-[#3D0D1B] border-t border-white/15 pb-[env(safe-area-inset-bottom)]"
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
                      className={`flex flex-col items-center justify-center gap-1 flex-1 py-1.5 rounded-xl transition-colors ${
                        isActive ? 'text-white font-bold' : 'text-white/60 hover:text-white'
                      }`}
                    >
                      <span
                        className={`p-1.5 rounded-xl ${
                          isActive ? 'bg-white text-[#3D0D1B]' : ''
                        }`}
                      >
                        <Icon className="h-4 w-4" />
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
                    className="flex flex-col items-center justify-center gap-1 flex-1 py-1.5 text-white/70 hover:text-white cursor-pointer"
                  >
                    <span className="p-1.5 rounded-xl">
                      <Menu className="h-4 w-4" />
                    </span>
                    <span className="text-[10px] leading-none">Mais</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex flex-col items-center justify-center gap-1 flex-1 py-1.5 text-white/60 hover:text-white cursor-pointer"
                  >
                    <span className="p-1.5 rounded-xl">
                      <LogOut className="h-4 w-4" />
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
            <div className="mx-auto h-14 w-14 rounded-2xl bg-[#5B1728] text-white flex items-center justify-center">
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
