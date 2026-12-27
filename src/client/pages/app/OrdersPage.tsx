import React, { useEffect, useState } from 'react';
import { Printer, Search, Plus, Clock, AlertTriangle, Trash2 } from 'lucide-react';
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
  Tabs,
  useToast,
  resolveProductImage,
} from '../../design-system';

const NEXT_STATUS: Record<string, { status: string; label: string } | null> = {
  new: { status: 'confirmed', label: 'Confirmar' },
  confirmed: { status: 'preparing', label: 'Preparar' },
  preparing: { status: 'ready', label: 'Pronto' },
  ready: { status: 'out_for_delivery', label: 'Despachar' },
  out_for_delivery: { status: 'delivered', label: 'Concluir' },
  delivered: null,
  picked_up: null,
  cancelled: null,
};

function getStatusPillStyle(status: string) {
  switch (status) {
    case 'new':
      return 'bg-[#5B1728] text-white';
    case 'confirmed':
      return 'bg-[#F4ECEE] text-[#5B1728]';
    case 'preparing':
      return 'bg-[#FDF4E7] text-[#9A5B13]';
    case 'ready':
    case 'delivered':
    case 'picked_up':
      return 'bg-[#ECF6F0] text-[#1F6E4A]';
    case 'cancelled':
      return 'bg-[#FDEEEF] text-[#9B2226]';
    default:
      return 'bg-[#F2F0EC] text-[#252525]';
  }
}

function formatClockTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function OrdersPage() {
  const { toast } = useToast();
  const [restaurant, setRestaurant] = useState<any>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [statusTab, setStatusTab] = useState('active');
  const [channel, setChannel] = useState('all');
  const [search, setSearch] = useState('');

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
    const qs = new URLSearchParams({ status: statusTab, channel, search });
    apiFetch<{ orders: any[] }>(`/api/v1/tenant/orders?${qs.toString()}`)
      .then((d) => setOrders(d.orders))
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
  }, [statusTab, channel]);

  useEffect(() => {
    const id = setInterval(load, 10000);
    return () => clearInterval(id);
  }, [statusTab, channel, search]);

  async function advanceStatus(orderId: string, status: string) {
    try {
      await apiFetch(`/api/v1/tenant/orders/${orderId}/status`, { method: 'PATCH', json: { status } });
      toast(`Status alterado para ${ORDER_STATUS_LABELS[status]}.`, 'success');
      load();
      if (comandaOrder?.id === orderId) setComandaOrder(null);
    } catch (err: any) {
      toast(err.message, 'error');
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

  const restName = restaurant?.name || 'Restaurante';
  const restInitial = restName.slice(0, 1).toUpperCase();

  return (
    <div className="min-h-[calc(100vh-3.5rem)] bg-[#5B1728] text-white">
      {/* Topo simples com Logo e Nome do Restaurante */}
      <div className="bg-[#3D0D1B] border-b border-white/12">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <RestaurantLogo logoUrl={restaurant?.logo_url} name={restName} size="md" />
              <div>
                <h1 className="text-2xl font-extrabold tracking-tight text-white">{restName}</h1>
                <p className="text-xs text-white/70">Pedidos do restaurante</p>
              </div>
            </div>

            <Button variant="inverse" size="md" onClick={() => setManualOpen(true)}>
              <Plus className="h-4 w-4" /> Novo pedido
            </Button>
          </div>

          <div className="mt-5 pt-4 border-t border-white/12 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <Tabs
              tone="wine"
              tabs={[
                { id: 'active', label: 'Em andamento' },
                { id: 'confirmed', label: 'Confirmados' },
                { id: 'preparing', label: 'Em preparo' },
                { id: 'ready', label: 'Prontos' },
                { id: 'out_for_delivery', label: 'Em rota' },
                { id: 'all', label: 'Todos' },
              ]}
              active={statusTab}
              onChange={setStatusTab}
            />

            <div className="flex flex-col sm:flex-row gap-2 lg:w-96">
              <div className="relative flex-1">
                <Search className="h-4 w-4 text-white/60 absolute left-3 top-2.5" />
                <input
                  className="w-full rounded-xl bg-white/10 border border-white/18 pl-9 pr-3 py-2 text-sm text-white placeholder:text-white/55 focus:bg-white/15 focus:outline-none"
                  placeholder="Buscar pedido ou cliente..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && load()}
                />
              </div>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                aria-label="Canal"
                className="rounded-xl bg-white/10 border border-white/18 px-3 py-2 text-sm text-white focus:outline-none cursor-pointer"
              >
                <option value="all" className="text-[#252525]">Todos os canais</option>
                {Object.entries(ORDER_CHANNEL_LABELS).map(([k, v]) => (
                  <option key={k} value={k} className="text-[#252525]">
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Grade de Cards dos Pedidos */}
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-7">
        {orders.length === 0 ? (
          <div className="rounded-3xl bg-white text-[#252525] p-12 text-center max-w-md mx-auto">
            <h2 className="text-base font-bold text-[#252525]">Nenhum pedido neste momento</h2>
            <p className="mt-1 text-sm text-[#6B6B6B]">
              Novos pedidos aparecerão aqui automaticamente.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {orders.map((o) => {
              const mins = formatTimeAgoMinutes(o.created_at);
              const isLate = ['new', 'confirmed', 'preparing'].includes(o.status) && mins >= 35;
              const next =
                o.fulfillment_type === 'pickup' && o.status === 'ready'
                  ? { status: 'picked_up', label: 'Retirado' }
                  : o.fulfillment_type === 'dine_in' && o.status === 'ready'
                    ? { status: 'delivered', label: 'Entregue' }
                    : NEXT_STATUS[o.status];
              const items: any[] = Array.isArray(o.items) ? o.items : [];

              return (
                <article
                  key={o.id}
                  className="bg-white text-[#252525] rounded-2xl overflow-hidden flex flex-col justify-between wine-stage-shadow"
                >
                  <div>
                    {/* Topo do pedido */}
                    <div className="px-5 py-4 bg-[#FAF9F7] border-b border-[#E5E3DF] flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-display text-lg font-extrabold tabular-nums text-[#5B1728]">
                            #{o.order_number}
                          </span>
                          <span className="text-xs font-medium text-[#6B6B6B]">
                            {ORDER_CHANNEL_LABELS[o.channel] || o.channel}
                          </span>
                        </div>
                        <p className="text-xs text-[#6B6B6B] mt-0.5 flex items-center gap-1.5 tabular-nums">
                          <span>{formatClockTime(o.created_at)}</span>
                          <span>·</span>
                          <span className={isLate ? 'text-[#9B2226] font-bold inline-flex items-center gap-1' : ''}>
                            {isLate ? <AlertTriangle className="h-3 w-3" /> : <Clock className="h-3 w-3 inline" />}{' '}
                            {mins} min
                          </span>
                        </p>
                      </div>

                      <span
                        className={`rounded-full px-3 py-1 text-xs font-bold ${getStatusPillStyle(o.status)}`}
                      >
                        {ORDER_STATUS_LABELS[o.status] || o.status}
                      </span>
                    </div>

                    {/* Cliente */}
                    <div className="px-5 py-3 border-b border-[#EFECE6]">
                      <p className="text-sm font-bold text-[#252525]">{o.customer_name}</p>
                      <p className="text-xs text-[#6B6B6B] mt-0.5">
                        {FULFILLMENT_LABELS[o.fulfillment_type] || o.fulfillment_type}
                        {o.neighborhood ? ` · ${o.neighborhood}` : ''}
                        {o.table_name ? ` · ${o.table_name}` : ''}
                        {` · ${PAYMENT_METHOD_LABELS[o.payment_method] || o.payment_method}`}
                      </p>
                    </div>

                    {/* Produtos com foto no card da tela */}
                    <div className="px-5 py-3 divide-y divide-[#F2EFE9]">
                      {items.map((item: any, idx: number) => (
                        <div key={item.id || idx} className="py-2.5 first:pt-0 last:pb-0 flex items-center gap-3">
                          <img
                            src={resolveProductImage(item.productName, item.productImageUrl)}
                            alt={item.productName}
                            className="h-12 w-12 rounded-xl object-cover border border-[#EFECE6] shrink-0"
                            loading="lazy"
                          />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-[#252525] truncate">
                              <span className="text-[#5B1728] tabular-nums">{item.quantity}x</span> {item.productName}
                            </p>
                            {Array.isArray(item.modifiers) && item.modifiers.length > 0 && (
                              <p className="text-xs text-[#6B6B6B] truncate">
                                + {item.modifiers.map((m: any) => m.modifierName).join(', ')}
                              </p>
                            )}
                            {item.notes && (
                              <p className="text-xs font-medium text-[#9A5B13] truncate">Obs: {item.notes}</p>
                            )}
                          </div>
                          <span className="text-xs font-bold tabular-nums text-[#252525]">
                            {formatBRL(item.lineTotalCents)}
                          </span>
                        </div>
                      ))}
                    </div>

                    {o.notes && (
                      <div className="mx-5 mb-3 px-3 py-2 rounded-xl bg-[#FDF7EC] text-xs text-[#7C470B]">
                        <strong>Obs:</strong> {o.notes}
                      </div>
                    )}
                  </div>

                  {/* Total + Ações */}
                  <div className="px-5 py-3.5 bg-[#FAF9F7] border-t border-[#E5E3DF] flex items-center justify-between gap-2">
                    <span className="font-display text-xl font-extrabold tabular-nums text-[#5B1728]">
                      {formatBRL(o.total_cents)}
                    </span>

                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => openComandaForPrint(o)}
                        title="Ver e imprimir comanda (sem fotos)"
                      >
                        <Printer className="h-3.5 w-3.5" /> Comanda
                      </Button>
                      {next && (
                        <Button size="sm" onClick={() => advanceStatus(o.id, next.status)}>
                          {next.label}
                        </Button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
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

      {/* Modal novo pedido manual simples */}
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
