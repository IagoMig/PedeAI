import React, { useEffect, useState } from 'react';
import { QrCode, Plus, Minus, ExternalLink, UtensilsCrossed, Search, Send } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL, parseBRLToCents } from '../../../shared/utils';
import { Badge, Button, Field, Input, Modal, PageHeader, Select, Tabs, useToast } from '../../design-system';

export function SalaoPage() {
  const { toast } = useToast();
  const [tab, setTab] = useState('tables');
  const [data, setData] = useState<any>({ areas: [], tables: [], openTabs: [] });
  const [catalog, setCatalog] = useState<{ categories: any[]; products: any[] }>({ categories: [], products: [] });
  const [qrModal, setQrModal] = useState<{ name: string; url: string; svg: string } | null>(null);
  const [newTableOpen, setNewTableOpen] = useState(false);
  const [tableForm, setTableForm] = useState({ code: '', name: '', capacity: 4 });
  const [payTab, setPayTab] = useState<any>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'pix' | 'cash' | 'debit_card' | 'credit_card'>('pix');
  const [splitPeople, setSplitPeople] = useState(1);

  // Anotar pedido da mesa (PDV rápido para o garçom)
  const [orderTable, setOrderTable] = useState<any>(null);
  const [searchProd, setSearchProd] = useState('');
  const [activeCatId, setActiveCatId] = useState<string>('all');
  const [cart, setCart] = useState<Array<{ product: any; quantity: number }>>([]);
  const [orderNotes, setOrderNotes] = useState('');
  const [sendingOrder, setSendingOrder] = useState(false);

  const load = () => {
    apiFetch('/api/v1/tenant/tables/overview').then(setData).catch(() => undefined);
  };

  useEffect(() => {
    load();
    apiFetch<{ categories: any[]; products: any[] }>('/api/v1/tenant/catalog')
      .then((d) =>
        setCatalog({
          categories: d.categories || [],
          products: (d.products || []).filter((p: any) => p.availability_status === 'active'),
        })
      )
      .catch(() => undefined);

    // Sincronização em tempo real entre PC e Celular (SSE + polling a cada 4s)
    const es = new EventSource('/api/v1/tenant/events/stream', { withCredentials: true });
    es.addEventListener('table.updated', () => load());
    es.addEventListener('order.confirmed', () => load());
    const poll = setInterval(load, 4000);
    return () => {
      clearInterval(poll);
      es.close();
    };
  }, []);

  async function showQr(tableId: string) {
    const res = await apiFetch(`/api/v1/tenant/tables/${tableId}/qrcode`);
    setQrModal(res);
  }

  async function createTable(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/v1/tenant/tables', { method: 'POST', json: tableForm });
    setNewTableOpen(false);
    setTableForm({ code: '', name: '', capacity: 4 });
    toast('Mesa criada com QR Code seguro.', 'success');
    load();
  }

  async function openTable(table: any, openOrderPadAfter = false) {
    try {
      await apiFetch(`/api/v1/tenant/tables/${table.id}/open`, { method: 'POST', json: { guestCount: 2 } });
      toast(`Mesa ${table.name} aberta no seu nome!`, 'success');
      load();
      if (openOrderPadAfter) {
        startTableOrder(table);
      }
    } catch (err: any) {
      toast(err.message || 'Esta mesa já foi aberta por outro atendente.', 'error');
      load();
    }
  }

  function startTableOrder(table: any) {
    setOrderTable(table);
    setCart([]);
    setSearchProd('');
    setActiveCatId('all');
    setOrderNotes('');
  }

  function addToCart(product: any) {
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.product.id === product.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [...prev, { product, quantity: 1 }];
    });
  }

  function updateQty(productId: string, delta: number) {
    setCart((prev) =>
      prev
        .map((i) => (i.product.id === productId ? { ...i, quantity: i.quantity + delta } : i))
        .filter((i) => i.quantity > 0)
    );
  }

  async function submitTableOrder() {
    if (!orderTable || cart.length === 0) return;
    setSendingOrder(true);
    try {
      await apiFetch(`/api/v1/tenant/tables/${orderTable.id}/orders`, {
        method: 'POST',
        json: {
          tabId: orderTable.active_tab_id || undefined,
          notes: orderNotes.trim() || undefined,
          items: cart.map((i) => ({ productId: i.product.id, quantity: i.quantity })),
        },
      });
      toast(`Pedido enviado para a cozinha (${orderTable.name})!`, 'success');
      setOrderTable(null);
      setCart([]);
      load();
    } catch (err: any) {
      toast(err.message || 'Não foi possível enviar o pedido.', 'error');
    } finally {
      setSendingOrder(false);
    }
  }

  async function submitTabPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payTab) return;
    const res = await apiFetch(`/api/v1/tenant/tabs/${payTab.id}/pay`, {
      method: 'POST',
      json: { method: payMethod, amountCents: parseBRLToCents(payAmount), splitPeople },
    });
    toast(
      res.closed
        ? 'Comanda paga e mesa liberada!'
        : `Pagamento parcial registrado. Restante: ${formatBRL(res.remainingCents)}`,
      'success'
    );
    setPayTab(null);
    load();
  }

  const filteredProducts = catalog.products.filter((p: any) => {
    if (activeCatId !== 'all' && p.category_id !== activeCatId) return false;
    if (searchProd.trim() && !p.name.toLowerCase().includes(searchProd.trim().toLowerCase())) return false;
    return true;
  });

  const cartTotalCents = cart.reduce((sum, i) => sum + Number(i.product.price_cents || 0) * i.quantity, 0);

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Operação de Salão"
        title="Salão, Mesas e Comandas"
        description="Abra mesas, anote pedidos direto para a cozinha e acompanhe o salão em tempo real."
        actions={
          <Button onClick={() => setNewTableOpen(true)}>
            <Plus className="h-4 w-4" /> Nova mesa
          </Button>
        }
      />

      <Tabs
        tabs={[
          { id: 'tables', label: 'Mapa de mesas', count: data.tables.length },
          { id: 'tabs', label: 'Comandas abertas', count: data.openTabs.length },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'tables' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.tables.map((t: any) => (
            <div
              key={t.id}
              className={`p-5 space-y-3.5 transition-all ${
                t.status === 'awaiting_payment'
                  ? 'glass-cream-accent'
                  : t.status === 'free'
                    ? 'glass-card glass-interactive'
                    : 'glass-panel glass-interactive'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-[#252525]">{t.name}</h3>
                  <p className="text-xs text-[#6B6B6B]">
                    Código {t.code} · {t.capacity} lugares
                  </p>
                  {t.opened_by_name && t.status !== 'free' && (
                    <p className="text-[11px] font-semibold text-[#702C3B] mt-1">
                      Garçom: {t.opened_by_name}
                    </p>
                  )}
                </div>
                <Badge tone={t.status === 'free' ? 'success' : t.status === 'awaiting_payment' ? 'warning' : 'bordo'}>
                  {t.status === 'free' ? 'Livre' : t.status === 'awaiting_payment' ? 'Aguard. conta' : 'Ocupada'}
                </Badge>
              </div>
              {t.open_balance_cents > 0 && (
                <p className="font-display text-lg font-extrabold tabular-nums text-[#702C3B]">
                  {formatBRL(t.open_balance_cents)}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#E5E3DF]">
                <Button variant="secondary" size="sm" onClick={() => showQr(t.id)}>
                  <QrCode className="h-3.5 w-3.5" /> QR
                </Button>
                {t.status === 'free' ? (
                  <Button size="sm" onClick={() => openTable(t, true)}>
                    Abrir mesa
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => startTableOrder(t)}>
                    <UtensilsCrossed className="h-3.5 w-3.5" /> Anotar pedido
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'tabs' && (
        <div className="glass-panel divide-y divide-[#E5E3DF] overflow-hidden">
          {data.openTabs.length === 0 ? (
            <p className="p-10 text-center text-sm text-[#6B6B6B]">Nenhuma comanda aberta no momento.</p>
          ) : (
            data.openTabs.map((tb: any) => {
              const remaining = Math.max(0, tb.total_cents - tb.paid_cents);
              return (
                <div key={tb.id} className="p-5 flex flex-wrap items-center justify-between gap-4 hover:bg-[#FAF9F7] transition-colors">
                  <div>
                    <p className="text-sm font-bold text-[#252525]">{tb.label}</p>
                    <p className="text-xs text-[#6B6B6B] mt-0.5 tabular-nums">
                      Total: {formatBRL(tb.total_cents)} · Pago: {formatBRL(tb.paid_cents)} · Restante:{' '}
                      <strong className="text-[#702C3B]">{formatBRL(remaining)}</strong>
                    </p>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => {
                      setPayTab(tb);
                      setPayAmount((remaining / 100).toFixed(2).replace('.', ','));
                      setSplitPeople(1);
                    }}
                  >
                    Receber / Dividir
                  </Button>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Modal PDV rápido para o garçom anotar pedido na mesa */}
      <Modal
        open={Boolean(orderTable)}
        onClose={() => setOrderTable(null)}
        title={`Anotar pedido — ${orderTable?.name || ''}`}
      >
        {orderTable && (
          <div className="space-y-4">
            <div className="relative">
              <Search className="h-4 w-4 text-[#6B6B6B] absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={searchProd}
                onChange={(e) => setSearchProd(e.target.value)}
                placeholder="Buscar item do cardápio..."
                className="pl-9"
              />
            </div>

            {catalog.categories.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setActiveCatId('all')}
                  className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 cursor-pointer border ${
                    activeCatId === 'all'
                      ? 'bg-[#5B1728] text-white border-[#5B1728]'
                      : 'bg-white text-[#252525] border-[#E5E3DF]'
                  }`}
                >
                  Todos
                </button>
                {catalog.categories.map((c: any) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setActiveCatId(c.id)}
                    className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 cursor-pointer border ${
                      activeCatId === c.id
                        ? 'bg-[#5B1728] text-white border-[#5B1728]'
                        : 'bg-white text-[#252525] border-[#E5E3DF]'
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            )}

            <div className="max-h-56 overflow-y-auto divide-y divide-[#E5E3DF] border border-[#E5E3DF] rounded-xl">
              {filteredProducts.length === 0 ? (
                <p className="p-4 text-center text-xs text-[#6B6B6B]">Nenhum produto encontrado.</p>
              ) : (
                filteredProducts.map((p: any) => {
                  const inCart = cart.find((i) => i.product.id === p.id);
                  return (
                    <div key={p.id} className="px-3 py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#252525] truncate">{p.name}</p>
                        <p className="text-xs text-[#6B6B6B] tabular-nums">{formatBRL(p.price_cents)}</p>
                      </div>
                      {inCart ? (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => updateQty(p.id, -1)}
                            className="h-7 w-7 rounded-lg border border-[#E5E3DF] flex items-center justify-center cursor-pointer"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="text-sm font-bold w-5 text-center tabular-nums">
                            {inCart.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateQty(p.id, 1)}
                            className="h-7 w-7 rounded-lg bg-[#5B1728] text-white flex items-center justify-center cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <Button type="button" size="sm" variant="secondary" onClick={() => addToCart(p)}>
                          <Plus className="h-3.5 w-3.5" /> Adicionar
                        </Button>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <Field label="Observações para a cozinha (opcional)">
              <Input
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
                placeholder="Ex: sem cebola, ponto bem passado..."
              />
            </Field>

            <div className="pt-2 border-t border-[#E5E3DF] flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] text-[#6B6B6B]">Total da rodada</p>
                <p className="text-base font-extrabold text-[#702C3B] tabular-nums">
                  {formatBRL(cartTotalCents)}
                </p>
              </div>
              <Button
                type="button"
                disabled={cart.length === 0 || sendingOrder}
                onClick={submitTableOrder}
              >
                <Send className="h-4 w-4" />
                {sendingOrder ? 'Enviando...' : `Enviar (${cart.reduce((s, i) => s + i.quantity, 0)})`}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={Boolean(qrModal)} onClose={() => setQrModal(null)} title={`QR Code — ${qrModal?.name || ''}`}>
        {qrModal && (
          <div className="space-y-4 text-center">
            <img
              className="mx-auto w-56 h-56 border border-[#E5E3DF] rounded-xl p-3 bg-white qr-preserve-light object-contain"
              src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrModal.svg)}`}
              alt={`QR Code da ${qrModal.name}`}
            />
            <p className="text-xs text-[#6B6B6B] break-all">{qrModal.url}</p>
            <a
              href={qrModal.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#702C3B] hover:underline"
            >
              Abrir cardápio da mesa <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        )}
      </Modal>

      <Modal open={newTableOpen} onClose={() => setNewTableOpen(false)} title="Nova mesa">
        <form onSubmit={createTable} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Código">
              <Input
                required
                value={tableForm.code}
                onChange={(e) => setTableForm({ ...tableForm, code: e.target.value })}
                placeholder="M07"
              />
            </Field>
            <Field label="Capacidade">
              <Input
                type="number"
                min={1}
                value={tableForm.capacity}
                onChange={(e) => setTableForm({ ...tableForm, capacity: Number(e.target.value) })}
              />
            </Field>
          </div>
          <Field label="Nome">
            <Input
              required
              value={tableForm.name}
              onChange={(e) => setTableForm({ ...tableForm, name: e.target.value })}
              placeholder="Mesa 7 — Varanda"
            />
          </Field>
          <Button type="submit" className="w-full">
            Criar mesa
          </Button>
        </form>
      </Modal>

      <Modal open={Boolean(payTab)} onClose={() => setPayTab(null)} title={`Fechar / Dividir — ${payTab?.label || ''}`}>
        {payTab && (
          <form onSubmit={submitTabPayment} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Dividir por pessoas">
                <Input
                  type="number"
                  min={1}
                  max={20}
                  value={splitPeople}
                  onChange={(e) => {
                    const n = Math.max(1, Number(e.target.value));
                    setSplitPeople(n);
                    const rem = Math.max(0, payTab.total_cents - payTab.paid_cents);
                    setPayAmount((Math.ceil(rem / n) / 100).toFixed(2).replace('.', ','));
                  }}
                />
              </Field>
              <Field label="Forma de pagamento">
                <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value as any)}>
                  <option value="pix">Pix</option>
                  <option value="cash">Dinheiro</option>
                  <option value="debit_card">Débito</option>
                  <option value="credit_card">Crédito</option>
                </Select>
              </Field>
            </div>
            <Field label="Valor recebido agora (R$)">
              <Input required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
            </Field>
            <Button type="submit" className="w-full">
              Confirmar pagamento
            </Button>
          </form>
        )}
      </Modal>
    </div>
  );
}
