import React, { useEffect, useMemo, useState } from 'react';
import {
  Printer,
  Search,
  Plus,
  Clock,
  AlertTriangle,
  Trash2,
  Truck,
  Store,
  UtensilsCrossed,
  LayoutGrid,
  Columns3,
  ChevronRight,
  CheckCircle2,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL, formatDateTimeBR, formatTimeAgoMinutes } from '../../../shared/utils';
import {
  FULFILLMENT_LABELS,
  ORDER_CHANNEL_LABELS,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
} from '../../../shared/constants';
import {
  Button,
  Field,
  Input,
  Modal,
  RestaurantLogo,
  Select,
  useToast,
  resolveProductImage,
} from '../../design-system';

const NEXT_STATUS: Record<string, { status: string; label: string } | null> = {
  new: { status: 'confirmed', label: 'Confirmar' },
  confirmed: { status: 'preparing', label: 'Preparar' },
  preparing: { status: 'ready', label: 'Marcar pronto' },
  ready: { status: 'out_for_delivery', label: 'Despachar' },
  out_for_delivery: { status: 'delivered', label: 'Concluir' },
  delivered: null,
  picked_up: null,
  cancelled: null,
};

function getStatusBadgeStyle(status: string) {
  switch (status) {
    case 'new':
      return 'bg-[#6B1A30] text-[#F7EDDB] border-[#F7EDDB]/25';
    case 'confirmed':
      return 'bg-[#702C3B]/30 text-[#F2D7BF] border-[#F2D7BF]/22';
    case 'preparing':
      return 'bg-[#9A5B13]/25 text-[#F5CA82] border-[#F5CA82]/25';
    case 'ready':
    case 'delivered':
    case 'picked_up':
      return 'bg-[#1F6E4A]/25 text-[#84E1B1] border-[#84E1B1]/25';
    case 'out_for_delivery':
      return 'bg-[#F7EDDB]/12 text-[#F7EDDB] border-[#F7EDDB]/22';
    case 'cancelled':
      return 'bg-[#9B2226]/25 text-[#F59AA0] border-[#F59AA0]/25';
    default:
      return 'bg-[#F7EDDB]/8 text-[#F6F1EC] border-[#F7EDDB]/12';
  }
}

function getModalityInfo(fulfillmentType: string) {
  switch (fulfillmentType) {
    case 'delivery':
      return { label: 'Delivery', icon: Truck, tone: 'bg-[#6B1A30]/32 text-[#F2D7BF] border-[#F2D7BF]/18' };
    case 'pickup':
      return { label: 'Retirada', icon: Store, tone: 'bg-[#F7EDDB]/10 text-[#F7EDDB] border-[#F7EDDB]/15' };
    case 'dine_in':
      return { label: 'Mesa', icon: UtensilsCrossed, tone: 'bg-[#1F6E4A]/22 text-[#84E1B1] border-[#84E1B1]/22' };
    default:
      return {
        label: FULFILLMENT_LABELS[fulfillmentType] || fulfillmentType,
        icon: Store,
        tone: 'bg-[#F7EDDB]/8 text-[#ACA0A4] border-[#F7EDDB]/12',
      };
  }
}

function formatClockTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

const KANBAN_COLUMNS = [
  { id: 'incoming', label: 'Novos e Confirmados', statuses: ['new', 'confirmed'] },
  { id: 'preparing', label: 'Em preparo', statuses: ['preparing'] },
  { id: 'ready', label: 'Prontos', statuses: ['ready'] },
  { id: 'out_for_delivery', label: 'Em entrega', statuses: ['out_for_delivery'] },
];

export function OrdersPage() {
  const { toast } = useToast();
  const [restaurant, setRestaurant] = useState<any>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [statusTab, setStatusTab] = useState('active');
  const [modalityFilter, setModalityFilter] = useState<'all' | 'delivery' | 'pickup' | 'dine_in'>('all');
  const [channel, setChannel] = useState('all');
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'board'>('grid');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  // Modal de Comanda / Impressão (SEM fotos de produtos!)
  const [comandaOrder, setComandaOrder] = useState<any>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);

  // Novo pedido manual
  const [manualOpen, setManualOpen] = useState(false);
  const [products, setProducts] = useState<any[]>([]);
  const [manualForm, setManualForm] = useState({
    customerName: '',
    customerPhone: '',
    channel: 'phone',
    fulfillmentType: 'pickup',
    paymentMethod: 'pix',
    productId: '',
    quantity: 1,
    notes: '',
  });
  const [manualItems, setManualItems] = useState<Array<{ productId: string; quantity: number }>>([]);

  const load = () => {
    const queryStatus = viewMode === 'board' ? 'active' : statusTab;
    const qs = new URLSearchParams({ status: queryStatus, channel, search });
    apiFetch<{ orders: any[] }>(`/api/v1/tenant/orders?${qs.toString()}`)
      .then((d) => setOrders(d.orders || []))
      .catch(() => undefined);
  };

  useEffect(() => {
    apiFetch<{ restaurant: any }>('/api/v1/tenant/restaurant')
      .then((d) => setRestaurant(d.restaurant))
      .catch(() => undefined);

    apiFetch<{ products: any[] }>('/api/v1/tenant/catalog')
      .then((d) => {
        setProducts(d.products);
        if (d.products[0]) {
          setManualForm((f) => ({ ...f, productId: d.products[0].id }));
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    load();
  }, [statusTab, channel, viewMode]);

  useEffect(() => {
    const id = setInterval(load, 10000);
    return () => clearInterval(id);
  }, [statusTab, channel, search, viewMode]);

  async function advanceStatus(orderId: string, status: string) {
    setBusyOrderId(orderId);
    try {
      await apiFetch(`/api/v1/tenant/orders/${orderId}/status`, { method: 'PATCH', json: { status } });
      toast(`Pedido atualizado para ${ORDER_STATUS_LABELS[status]}.`, 'success');
      load();
      if (comandaOrder?.id === orderId) setComandaOrder(null);
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setBusyOrderId(null);
    }
  }

  async function handleCancel() {
    if (!comandaOrder || cancelReason.trim().length < 3) {
      toast('Informe o motivo do cancelamento.', 'error');
      return;
    }
    try {
      await apiFetch(`/api/v1/tenant/orders/${comandaOrder.id}/cancel`, {
        method: 'POST',
        json: { reason: cancelReason },
      });
      toast('Pedido cancelado.', 'info');
      setCancelOpen(false);
      setCancelReason('');
      setComandaOrder(null);
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function sendToPrintBridge(orderId: string) {
    try {
      await apiFetch(`/api/v1/tenant/orders/${orderId}/reprint`, { method: 'POST' });
      toast('Comanda enviada para a fila da impressora.', 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  function openComandaForPrint(order: any) {
    setComandaOrder(order);
  }

  function printBrowserComanda() {
    window.print();
  }

  function addManualDraftItem() {
    if (!manualForm.productId) return;
    setManualItems((prev) => {
      const found = prev.find((i) => i.productId === manualForm.productId);
      if (found) {
        return prev.map((i) =>
          i.productId === manualForm.productId
            ? { ...i, quantity: i.quantity + Math.max(1, manualForm.quantity) }
            : i
        );
      }
      return [...prev, { productId: manualForm.productId, quantity: Math.max(1, manualForm.quantity) }];
    });
  }

  async function createManualOrder(e: React.FormEvent) {
    e.preventDefault();
    const finalItems =
      manualItems.length > 0
        ? manualItems
        : manualForm.productId
          ? [{ productId: manualForm.productId, quantity: manualForm.quantity }]
          : [];
    if (finalItems.length === 0) {
      toast('Selecione ao menos um produto.', 'error');
      return;
    }
    try {
      await apiFetch('/api/v1/tenant/orders', {
        method: 'POST',
        json: {
          customerName: manualForm.customerName,
          customerPhone: manualForm.customerPhone || null,
          channel: manualForm.channel,
          fulfillmentType: manualForm.fulfillmentType,
          paymentMethod: manualForm.paymentMethod,
          notes: manualForm.notes || null,
          items: finalItems,
        },
      });
      toast('Pedido criado.', 'success');
      setManualOpen(false);
      setManualItems([]);
      setManualForm((f) => ({ ...f, customerName: '', customerPhone: '', notes: '', quantity: 1 }));
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  const visibleOrders = useMemo(() => {
    return orders.filter((o) => {
      if (modalityFilter !== 'all' && o.fulfillment_type !== modalityFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = `${o.order_number} ${o.customer_name || ''} ${o.neighborhood || ''} ${o.table_name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, modalityFilter, search]);

  const stageCounts = useMemo(() => {
    const counts = { incoming: 0, preparing: 0, ready: 0, out_for_delivery: 0 };
    for (const o of visibleOrders) {
      if (o.status === 'new' || o.status === 'confirmed') counts.incoming += 1;
      else if (o.status === 'preparing') counts.preparing += 1;
      else if (o.status === 'ready') counts.ready += 1;
      else if (o.status === 'out_for_delivery') counts.out_for_delivery += 1;
    }
    return counts;
  }, [visibleOrders]);

  const restName = restaurant?.name || 'Restaurante';

  function renderOrderCard(o: any) {
    const mins = formatTimeAgoMinutes(o.created_at);
    const isLate = ['new', 'confirmed', 'preparing'].includes(o.status) && mins >= 35;
    const next =
      o.fulfillment_type === 'pickup' && o.status === 'ready'
        ? { status: 'picked_up', label: 'Retirado' }
        : o.fulfillment_type === 'dine_in' && o.status === 'ready'
          ? { status: 'delivered', label: 'Entregue' }
          : NEXT_STATUS[o.status];
    const items: any[] = Array.isArray(o.items) ? o.items : [];
    const modality = getModalityInfo(o.fulfillment_type);
    const ModIcon = modality.icon;
    const isBusy = busyOrderId === o.id;

    return (
      <article
        key={o.id}
        className={`glass-panel overflow-hidden flex flex-col justify-between transition-all ${
          isLate ? 'border-[#F59AA0]/40' : 'hover:border-[#F7EDDB]/18'
        }`}
      >
        <div>
          {/* Cabeçalho do Pedido */}
          <div className="px-4 py-3.5 bg-[#0D0A0C]/45 border-b border-[#F7EDDB]/8 flex items-start justify-between gap-2">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-display text-lg font-extrabold tabular-nums text-[#F7EDDB]">
                  #{o.order_number}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${modality.tone}`}
                >
                  <ModIcon className="h-3 w-3 shrink-0" />
                  {modality.label}
                </span>
              </div>
              <p className="text-[11px] text-[#ACA0A4] flex items-center gap-1.5 tabular-nums">
                <span>{formatClockTime(o.created_at)}</span>
                <span>·</span>
                <span className={isLate ? 'text-[#F59AA0] font-bold inline-flex items-center gap-1' : 'inline-flex items-center gap-1'}>
                  {isLate ? <AlertTriangle className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                  {mins} min
                </span>
                <span>·</span>
                <span className="truncate">{ORDER_CHANNEL_LABELS[o.channel] || o.channel}</span>
              </p>
            </div>

            <span
              className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${getStatusBadgeStyle(o.status)}`}
            >
              {ORDER_STATUS_LABELS[o.status] || o.status}
            </span>
          </div>

          {/* Cliente e Destino */}
          <div className="px-4 py-3 border-b border-[#F7EDDB]/8 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#F6F1EC] truncate">{o.customer_name}</p>
              <p className="text-xs text-[#ACA0A4] truncate mt-0.5">
                {o.table_name
                  ? o.table_name
                  : o.neighborhood
                    ? o.neighborhood
                    : FULFILLMENT_LABELS[o.fulfillment_type] || o.fulfillment_type}
                {` · ${PAYMENT_METHOD_LABELS[o.payment_method] || o.payment_method}`}
              </p>
            </div>
          </div>

          {/* Itens do Pedido */}
          <div className="px-4 py-3 divide-y divide-[#F7EDDB]/6">
            {items.map((item: any, idx: number) => (
              <div key={item.id || idx} className="py-2 first:pt-0 last:pb-0 flex items-start gap-3">
                <img
                  src={resolveProductImage(item.productName, item.productImageUrl)}
                  alt={item.productName}
                  className="h-10 w-10 rounded-xl object-cover border border-[#F7EDDB]/10 shrink-0 mt-0.5"
                  loading="lazy"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-[#F6F1EC] leading-snug">
                    <span className="text-[#F7EDDB] font-extrabold tabular-nums mr-1">
                      {item.quantity}x
                    </span>
                    {item.productName}
                  </p>
                  {Array.isArray(item.modifiers) && item.modifiers.length > 0 && (
                    <p className="text-xs text-[#ACA0A4] mt-0.5 leading-snug">
                      + {item.modifiers.map((m: any) => m.modifierName).join(', ')}
                    </p>
                  )}
                  {item.notes && (
                    <p className="text-xs font-medium text-[#F5CA82] mt-0.5">Obs: {item.notes}</p>
                  )}
                </div>
                <span className="text-xs font-bold tabular-nums text-[#F7EDDB] shrink-0 pt-0.5">
                  {formatBRL(item.lineTotalCents)}
                </span>
              </div>
            ))}
          </div>

          {o.notes && (
            <div className="mx-4 mb-3 px-3 py-2 rounded-xl bg-[#9A5B13]/18 border border-[#F5CA82]/20 text-xs text-[#F5CA82]">
              <strong>Obs:</strong> {o.notes}
            </div>
          )}
        </div>

        {/* Rodapé: Total + Ações Rápidas */}
        <div className="px-4 py-3 bg-[#0D0A0C]/45 border-t border-[#F7EDDB]/8 flex items-center justify-between gap-2">
          <span className="font-display text-lg font-extrabold tabular-nums text-[#F7EDDB]">
            {formatBRL(o.total_cents)}
          </span>

          <div className="flex items-center gap-1.5">
            <Button
              variant="wineGhost"
              size="sm"
              onClick={() => openComandaForPrint(o)}
              title="Ver e imprimir comanda (sem fotos)"
            >
              <Printer className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Comanda</span>
            </Button>
            {next && (
              <Button
                size="sm"
                disabled={isBusy}
                onClick={() => advanceStatus(o.id, next.status)}
              >
                {isBusy ? '...' : next.label}
                {!isBusy && <ChevronRight className="h-3.5 w-3.5" />}
              </Button>
            )}
          </div>
        </div>
      </article>
    );
  }

  return (
    <div className="min-h-[calc(100vh-4rem)] text-[#F6F1EC] animate-fade-up">
      {/* Cabeçalho Operacional em Expo Glass */}
      <div className="bg-[#161114]/88 backdrop-blur-xl border-b border-[#F7EDDB]/8 sticky top-16 z-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <RestaurantLogo logoUrl={restaurant?.logo_url} name={restName} size="sm" />
              <div>
                <div className="flex items-center gap-2.5">
                  <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#F7EDDB]">
                    Pedidos
                  </h1>
                  <span className="rounded-full bg-[#6B1A30]/60 border border-[#F7EDDB]/18 px-2.5 py-0.5 text-xs font-bold tabular-nums text-[#F7EDDB]">
                    {visibleOrders.length}
                  </span>
                </div>
                <p className="text-xs text-[#ACA0A4]">
                  {restName} · atualização automática em tempo real
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Alternador Grade / Quadro Kanban (Desktop e Tablet) */}
              <div className="hidden md:inline-flex items-center p-1 rounded-xl bg-[#0D0A0C]/75 border border-[#F7EDDB]/10">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                    viewMode === 'grid'
                      ? 'bg-[#6B1A30] text-[#F7EDDB]'
                      : 'text-[#ACA0A4] hover:text-[#F7EDDB]'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" /> Grade
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('board')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                    viewMode === 'board'
                      ? 'bg-[#6B1A30] text-[#F7EDDB]'
                      : 'text-[#ACA0A4] hover:text-[#F7EDDB]'
                  }`}
                >
                  <Columns3 className="h-3.5 w-3.5" /> Quadro
                </button>
              </div>

              <Button variant="primary" size="md" onClick={() => setManualOpen(true)}>
                <Plus className="h-4 w-4" /> Novo pedido
              </Button>
            </div>
          </div>

          {/* Filtros de Status, Modalidade e Busca */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pt-3 border-t border-[#F7EDDB]/8">
            {/* Abas de Status (no modo Grade) ou resumo dos estágios (no modo Quadro) */}
            {viewMode === 'grid' ? (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 wine-scrollbar">
                {[
                  { id: 'active', label: 'Em andamento' },
                  { id: 'confirmed', label: 'Confirmados' },
                  { id: 'preparing', label: 'Em preparo' },
                  { id: 'ready', label: 'Prontos' },
                  { id: 'out_for_delivery', label: 'Em entrega' },
                  { id: 'delivered', label: 'Concluídos' },
                  { id: 'all', label: 'Todos' },
                ].map((t) => {
                  const active = statusTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setStatusTab(t.id)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border transition-all cursor-pointer ${
                        active
                          ? 'bg-[#6B1A30] border-[#F7EDDB]/25 text-[#F7EDDB]'
                          : 'bg-[#1D171A] border-[#F7EDDB]/10 text-[#ACA0A4] hover:text-[#F7EDDB] hover:border-[#F7EDDB]/18'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex items-center gap-2 flex-wrap text-xs">
                <span className="rounded-full bg-[#1D171A] border border-[#F7EDDB]/10 px-3 py-1 text-[#F7EDDB] tabular-nums">
                  Novos/Conf.: <strong>{stageCounts.incoming}</strong>
                </span>
                <span className="rounded-full bg-[#9A5B13]/20 border border-[#F5CA82]/20 px-3 py-1 text-[#F5CA82] tabular-nums">
                  Preparo: <strong>{stageCounts.preparing}</strong>
                </span>
                <span className="rounded-full bg-[#1F6E4A]/20 border border-[#84E1B1]/20 px-3 py-1 text-[#84E1B1] tabular-nums">
                  Prontos: <strong>{stageCounts.ready}</strong>
                </span>
                <span className="rounded-full bg-[#F7EDDB]/10 border border-[#F7EDDB]/15 px-3 py-1 text-[#F7EDDB] tabular-nums">
                  Em entrega: <strong>{stageCounts.out_for_delivery}</strong>
                </span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              {/* Filtro rápido de modalidade */}
              <div className="inline-flex items-center p-0.5 rounded-xl bg-[#0D0A0C]/75 border border-[#F7EDDB]/10">
                {[
                  { id: 'all', label: 'Todos' },
                  { id: 'delivery', label: 'Delivery' },
                  { id: 'pickup', label: 'Retirada' },
                  { id: 'dine_in', label: 'Mesa' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setModalityFilter(m.id as any)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                      modalityFilter === m.id
                        ? 'bg-[#6B1A30] text-[#F7EDDB]'
                        : 'text-[#ACA0A4] hover:text-[#F7EDDB]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="relative flex-1 sm:w-56">
                <Search className="h-3.5 w-3.5 text-[#8A7D81] absolute left-3 top-2.5" />
                <input
                  className="w-full rounded-xl bg-[#0D0A0C]/75 border border-[#F7EDDB]/12 pl-8 pr-3 py-1.5 text-xs text-[#F6F1EC] placeholder:text-[#8A7D81] focus:border-[#F7EDDB]/28 focus:outline-none"
                  placeholder="Buscar #pedido, cliente..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && load()}
                />
              </div>

              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                aria-label="Canal"
                className="rounded-xl bg-[#0D0A0C]/75 border border-[#F7EDDB]/12 px-3 py-1.5 text-xs text-[#F6F1EC] focus:border-[#F7EDDB]/28 focus:outline-none cursor-pointer"
              >
                <option value="all" className="bg-[#1A1014]">Todos os canais</option>
                {Object.entries(ORDER_CHANNEL_LABELS).map(([k, v]) => (
                  <option key={k} value={k} className="bg-[#1A1014]">
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Área Principal: Modo Quadro (Kanban) ou Grade */}
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-6">
        {visibleOrders.length === 0 ? (
          <div className="glass-panel p-14 text-center max-w-md mx-auto space-y-2">
            <div className="mx-auto h-11 w-11 rounded-2xl bg-[#6B1A30]/35 border border-[#F7EDDB]/15 flex items-center justify-center text-[#F7EDDB] mb-3">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <h2 className="text-base font-bold text-[#F7EDDB]">Nenhum pedido neste filtro</h2>
            <p className="text-xs text-[#ACA0A4]">
              Novos pedidos do cardápio digital, WhatsApp ou mesas aparecerão aqui automaticamente.
            </p>
          </div>
        ) : viewMode === 'board' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5 items-start">
            {KANBAN_COLUMNS.map((col) => {
              const colOrders = visibleOrders.filter((o) => col.statuses.includes(o.status));
              return (
                <section key={col.id} className="space-y-3">
                  <div className="glass-card px-4 py-3 flex items-center justify-between">
                    <h2 className="text-xs font-bold uppercase tracking-[0.12em] text-[#F7EDDB]">
                      {col.label}
                    </h2>
                    <span className="rounded-full bg-[#6B1A30]/55 border border-[#F7EDDB]/18 px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#F7EDDB]">
                      {colOrders.length}
                    </span>
                  </div>
                  <div className="space-y-3.5">
                    {colOrders.length === 0 ? (
                      <div className="glass-inset py-8 px-4 text-center text-xs text-[#8A7D81]">
                        Nenhum pedido nesta etapa
                      </div>
                    ) : (
                      colOrders.map((o) => renderOrderCard(o))
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {visibleOrders.map((o) => renderOrderCard(o))}
          </div>
        )}
      </div>

      {/* MODAL DE IMPRESSÃO DE COMANDA — 100% TEXTO PURO, ZERO FOTOS DE PRODUTO! */}
      <Modal
        open={Boolean(comandaOrder) && !cancelOpen}
        onClose={() => setComandaOrder(null)}
        title={comandaOrder ? `Comanda #${comandaOrder.order_number}` : ''}
        description="Formato limpo para impressão térmica (sem imagens)."
      >
        {comandaOrder && (
          <div className="space-y-4">
            {/* Cupom Térmico Somente Texto */}
            <div
              id="thermal-comanda-print"
              className="rounded-xl border border-[#D8D4CC] bg-[#FFFDF9] p-5 font-mono text-xs text-black space-y-3"
            >
              <div className="text-center border-b border-dashed border-black/30 pb-3">
                <p className="font-bold text-sm uppercase">{restName}</p>
                <p className="mt-0.5">
                  PEDIDO #{comandaOrder.order_number} ·{' '}
                  {(FULFILLMENT_LABELS[comandaOrder.fulfillment_type] || comandaOrder.fulfillment_type).toUpperCase()}
                </p>
                <p className="text-[11px] text-black/70">
                  {formatDateTimeBR(comandaOrder.created_at)} ·{' '}
                  {ORDER_CHANNEL_LABELS[comandaOrder.channel] || comandaOrder.channel}
                </p>
              </div>

              <div className="border-b border-dashed border-black/30 pb-3 space-y-0.5">
                <p>
                  <strong>CLIENTE:</strong> {comandaOrder.customer_name}
                </p>
                {comandaOrder.customer_phone && <p>TEL: {comandaOrder.customer_phone}</p>}
                {comandaOrder.table_name && <p>MESA: {comandaOrder.table_name}</p>}
                {comandaOrder.delivery_address && (
                  <p>
                    END: {comandaOrder.delivery_address.street}, {comandaOrder.delivery_address.number}
                    {comandaOrder.delivery_address.complement
                      ? ` (${comandaOrder.delivery_address.complement})`
                      : ''}
                    {comandaOrder.neighborhood ? ` - ${comandaOrder.neighborhood}` : ''}
                  </p>
                )}
              </div>

              {/* Lista de itens da comanda — ESTRITAMENTE SEM FOTOS */}
              <div className="border-b border-dashed border-black/30 pb-3 space-y-2">
                <p className="font-bold">ITENS DO PEDIDO:</p>
                {(comandaOrder.items || []).map((i: any, idx: number) => (
                  <div key={idx} className="space-y-0.5">
                    <div className="flex justify-between gap-2">
                      <span className="font-bold">
                        {i.quantity}x {i.productName}
                        {i.variantName ? ` (${i.variantName})` : ''}
                      </span>
                      <span className="tabular-nums shrink-0">{formatBRL(i.lineTotalCents)}</span>
                    </div>
                    {Array.isArray(i.modifiers) && i.modifiers.length > 0 && (
                      <p className="pl-3 text-[11px]">
                        + {i.modifiers.map((m: any) => m.modifierName).join(', ')}
                      </p>
                    )}
                    {i.notes && <p className="pl-3 text-[11px] font-bold">OBS: {i.notes}</p>}
                  </div>
                ))}
              </div>

              {comandaOrder.notes && (
                <div className="border-b border-dashed border-black/30 pb-3">
                  <p className="font-bold">OBSERVAÇÕES:</p>
                  <p>{comandaOrder.notes}</p>
                </div>
              )}

              <div className="space-y-1">
                <div className="flex justify-between">
                  <span>SUBTOTAL</span>
                  <span className="tabular-nums">{formatBRL(comandaOrder.subtotal_cents)}</span>
                </div>
                {comandaOrder.delivery_fee_cents > 0 && (
                  <div className="flex justify-between">
                    <span>ENTREGA</span>
                    <span className="tabular-nums">{formatBRL(comandaOrder.delivery_fee_cents)}</span>
                  </div>
                )}
                {comandaOrder.discount_cents > 0 && (
                  <div className="flex justify-between">
                    <span>DESCONTO</span>
                    <span className="tabular-nums">-{formatBRL(comandaOrder.discount_cents)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-sm pt-1 border-t border-dashed border-black/30">
                  <span>TOTAL</span>
                  <span className="tabular-nums">{formatBRL(comandaOrder.total_cents)}</span>
                </div>
                <p className="pt-1">
                  PAGAMENTO: {PAYMENT_METHOD_LABELS[comandaOrder.payment_method] || comandaOrder.payment_method}
                </p>
                <p className="text-center text-[10px] text-black/60 pt-2">
                  CONFERÊNCIA DE PEDIDO · NÃO É DOCUMENTO FISCAL
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              {comandaOrder.status !== 'cancelled' ? (
                <Button variant="danger" size="sm" onClick={() => setCancelOpen(true)}>
                  Cancelar pedido
                </Button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => sendToPrintBridge(comandaOrder.id)}
                >
                  Enviar p/ Print Bridge
                </Button>
                <Button size="sm" onClick={printBrowserComanda}>
                  <Printer className="h-3.5 w-3.5" /> Imprimir comanda
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal motivo de cancelamento */}
      <Modal open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancelar pedido">
        <div className="space-y-4">
          <Field label="Motivo do cancelamento">
            <Input
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Ex: Cliente pediu para cancelar"
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCancelOpen(false)}>
              Voltar
            </Button>
            <Button variant="danger" onClick={handleCancel}>
              Confirmar
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal novo pedido manual */}
      <Modal open={manualOpen} onClose={() => setManualOpen(false)} title="Novo pedido manual">
        <form onSubmit={createManualOrder} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Cliente">
              <Input
                required
                value={manualForm.customerName}
                onChange={(e) => setManualForm({ ...manualForm, customerName: e.target.value })}
              />
            </Field>
            <Field label="Telefone">
              <Input
                value={manualForm.customerPhone}
                onChange={(e) => setManualForm({ ...manualForm, customerPhone: e.target.value })}
              />
            </Field>
            <Field label="Modalidade">
              <Select
                value={manualForm.fulfillmentType}
                onChange={(e) => setManualForm({ ...manualForm, fulfillmentType: e.target.value })}
              >
                <option value="pickup">Retirada</option>
                <option value="delivery">Delivery</option>
                <option value="dine_in">Mesa / Local</option>
                <option value="counter">Balcão</option>
              </Select>
            </Field>
            <Field label="Canal">
              <Select
                value={manualForm.channel}
                onChange={(e) => setManualForm({ ...manualForm, channel: e.target.value })}
              >
                <option value="phone">Telefone</option>
                <option value="counter">Balcão</option>
                <option value="whatsapp_human">WhatsApp</option>
              </Select>
            </Field>
            <Field label="Pagamento">
              <Select
                value={manualForm.paymentMethod}
                onChange={(e) => setManualForm({ ...manualForm, paymentMethod: e.target.value })}
              >
                <option value="pix">Pix</option>
                <option value="cash">Dinheiro</option>
                <option value="credit_card">Cartão de crédito</option>
                <option value="debit_card">Cartão de débito</option>
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
            <div className="sm:col-span-2">
              <Field label="Produto">
                <Select
                  value={manualForm.productId}
                  onChange={(e) => setManualForm({ ...manualForm, productId: e.target.value })}
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatBRL(p.price_cents)})
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Qtd">
              <Input
                type="number"
                min={1}
                value={manualForm.quantity}
                onChange={(e) => setManualForm({ ...manualForm, quantity: Number(e.target.value) })}
              />
            </Field>
            <Button type="button" variant="secondary" onClick={addManualDraftItem}>
              Incluir
            </Button>
          </div>

          {manualItems.length > 0 && (
            <div className="divide-y divide-[#E5E3DF] border border-[#E5E3DF] rounded-xl">
              {manualItems.map((it) => {
                const prod = products.find((p) => p.id === it.productId);
                return (
                  <div key={it.productId} className="p-2.5 px-3 flex items-center justify-between text-sm">
                    <span className="font-medium">
                      {it.quantity}x {prod?.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => setManualItems((prev) => prev.filter((x) => x.productId !== it.productId))}
                      className="text-[#6B6B6B] hover:text-[#9B2226] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <Field label="Observação">
            <Input
              value={manualForm.notes}
              onChange={(e) => setManualForm({ ...manualForm, notes: e.target.value })}
            />
          </Field>

          <Button type="submit" className="w-full">
            Salvar pedido
          </Button>
        </form>
      </Modal>
    </div>
  );
}
