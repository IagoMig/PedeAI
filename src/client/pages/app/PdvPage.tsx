import React, { useEffect, useState } from 'react';
import { Plus, Minus, Search } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL, parseBRLToCents } from '../../../shared/utils';
import { Badge, Button, Field, Input, Modal, PageHeader, Select, Tabs, useToast, resolveProductImage } from '../../design-system';

export function PdvPage() {
  const { toast } = useToast();
  const [tab, setTab] = useState('pos');
  const [products, setProducts] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<Array<{ product: any; qty: number }>>([]);
  const [method, setMethod] = useState<'pix' | 'cash' | 'debit_card' | 'credit_card'>('pix');
  const [receivedCash, setReceivedCash] = useState('');
  const [cash, setCash] = useState<any>(null);

  const [openFloat, setOpenFloat] = useState('200,00');
  const [movOpen, setMovOpen] = useState(false);
  const [movForm, setMovForm] = useState({ movementType: 'sangria', amount: '', reason: '' });
  const [closeOpen, setCloseOpen] = useState(false);
  const [countedCash, setCountedCash] = useState('');

  const loadCash = () => apiFetch('/api/v1/tenant/cash/status').then(setCash).catch(() => undefined);

  useEffect(() => {
    apiFetch<{ products: any[] }>('/api/v1/tenant/catalog')
      .then((d) => setProducts(d.products.filter((p) => p.availability_status === 'active')))
      .catch(() => undefined);
    loadCash();
  }, []);

  const totalCents = cart.reduce((s, c) => s + c.product.price_cents * c.qty, 0);
  const filtered = products.filter((p) => p.name.toLowerCase().includes(search.toLowerCase()));

  function addItem(p: any) {
    setCart((prev) => {
      const ex = prev.find((i) => i.product.id === p.id);
      if (ex) return prev.map((i) => (i.product.id === p.id ? { ...i, qty: i.qty + 1 } : i));
      return [...prev, { product: p, qty: 1 }];
    });
  }

  async function finalizeSale() {
    if (cart.length === 0) return;
    const receivedCents = method === 'cash' && receivedCash ? parseBRLToCents(receivedCash) : totalCents;
    const res = await apiFetch('/api/v1/tenant/pos/sale', {
      method: 'POST',
      json: {
        items: cart.map((c) => ({ productId: c.product.id, quantity: c.qty })),
        tenders: [{ method, amountCents: totalCents, receivedCents }],
      },
    });
    const change = res.tenders?.[0]?.changeCents || 0;
    toast(`Venda #${res.order.order_number} concluída!${change > 0 ? ` Troco: ${formatBRL(change)}` : ''}`, 'success');
    setCart([]);
    setReceivedCash('');
    loadCash();
  }

  async function openCash(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/v1/tenant/cash/open', { method: 'POST', json: { openingFloatCents: parseBRLToCents(openFloat) } });
    toast('Caixa aberto com sucesso.', 'success');
    loadCash();
  }

  async function addMov(e: React.FormEvent) {
    e.preventDefault();
    if (!cash?.openSession) return;
    await apiFetch('/api/v1/tenant/cash/movement', {
      method: 'POST',
      json: {
        cashSessionId: cash.openSession.id,
        movementType: movForm.movementType,
        amountCents: parseBRLToCents(movForm.amount),
        reason: movForm.reason,
      },
    });
    setMovOpen(false);
    toast('Movimentação registrada.', 'success');
    loadCash();
  }

  async function closeCash(e: React.FormEvent) {
    e.preventDefault();
    if (!cash?.openSession) return;
    const res = await apiFetch('/api/v1/tenant/cash/close', {
      method: 'POST',
      json: { cashSessionId: cash.openSession.id, countedCashCents: parseBRLToCents(countedCash) },
    });
    toast(`Caixa fechado. Diferença: ${formatBRL(res.session.difference_cents)}`, 'info');
    setCloseOpen(false);
    loadCash();
  }

  return (
    <div>
      <PageHeader
        title="PDV e Caixa"
        description="Venda rápida de balcão com pagamento dividido, troco e controle completo de caixa."
        actions={<Badge tone={cash?.openSession ? 'success' : 'warning'}>{cash?.openSession ? 'Caixa aberto' : 'Caixa fechado'}</Badge>}
      />

      <Tabs
        tabs={[
          { id: 'pos', label: 'Venda rápida (PDV)' },
          { id: 'cash', label: 'Controle de Caixa' },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'pos' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-4">
            <div className="relative">
              <Search className="h-4 w-4 text-[#6B6B6B] absolute left-3 top-2.5" />
              <Input className="pl-9" placeholder="Buscar produto ou código..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
              {filtered.map((p) => (
                <button
                  key={p.id}
                  onClick={() => addItem(p)}
                  className="surface-elevated hover:border-[#5B1728] p-3.5 text-left transition-all cursor-pointer flex items-center gap-3 group"
                >
                  <img
                    src={resolveProductImage(p.name, p.image_url)}
                    alt={p.name}
                    className="h-12 w-12 rounded-xl object-cover border border-[#E5E3DF] shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#252525] group-hover:text-[#5B1728] line-clamp-1">
                      {p.name}
                    </p>
                    <p className="mt-0.5 text-sm font-extrabold tabular-nums text-[#5B1728]">
                      {formatBRL(p.price_cents)}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white border border-[#E5E3DF] rounded-xl p-5 flex flex-col justify-between space-y-4 h-fit">
            <h2 className="text-sm font-semibold text-[#252525]">Cupom de venda</h2>
            <div className="divide-y divide-[#E5E3DF] max-h-64 overflow-y-auto">
              {cart.length === 0 ? (
                <p className="py-6 text-xs text-center text-[#6B6B6B]">Clique em um produto para adicionar.</p>
              ) : (
                cart.map((c) => (
                  <div key={c.product.id} className="py-2.5 flex items-center justify-between text-sm">
                    <div className="min-w-0">
                      <p className="font-medium truncate">{c.product.name}</p>
                      <p className="text-xs text-[#6B6B6B] tabular-nums">{formatBRL(c.product.price_cents * c.qty)}</p>
                    </div>
                    <div className="inline-flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => setCart((p) => p.map((i) => (i.product.id === c.product.id ? { ...i, qty: i.qty - 1 } : i)).filter((i) => i.qty > 0))}
                        className="p-1 border border-[#E5E3DF] rounded cursor-pointer"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="text-xs font-semibold tabular-nums w-5 text-center">{c.qty}</span>
                      <button onClick={() => addItem(c.product)} className="p-1 border border-[#E5E3DF] rounded cursor-pointer">
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-3 pt-3 border-t border-[#E5E3DF]">
              <Field label="Pagamento">
                <Select value={method} onChange={(e) => setMethod(e.target.value as any)}>
                  <option value="pix">Pix</option>
                  <option value="cash">Dinheiro</option>
                  <option value="debit_card">Cartão de débito</option>
                  <option value="credit_card">Cartão de crédito</option>
                </Select>
              </Field>
              {method === 'cash' && (
                <Field label="Valor recebido (R$)">
                  <Input value={receivedCash} onChange={(e) => setReceivedCash(e.target.value)} placeholder={(totalCents / 100).toFixed(2).replace('.', ',')} />
                </Field>
              )}
              <div className="flex justify-between text-base font-semibold">
                <span>Total</span>
                <span className="tabular-nums text-[#702C3B]">{formatBRL(totalCents)}</span>
              </div>
              <Button disabled={cart.length === 0} onClick={finalizeSale} className="w-full" size="lg">
                Finalizar venda
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {!cash?.openSession ? (
            <form onSubmit={openCash} className="bg-white border border-[#E5E3DF] rounded-xl p-6 max-w-md space-y-4">
              <h2 className="text-base font-semibold">Abertura de caixa</h2>
              <Field label="Fundo inicial (R$)">
                <Input required value={openFloat} onChange={(e) => setOpenFloat(e.target.value)} />
              </Field>
              <Button type="submit">Abrir caixa</Button>
            </form>
          ) : (
            <div className="bg-white border border-[#E5E3DF] rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs text-[#6B6B6B]">Saldo esperado em dinheiro</p>
                  <p className="text-3xl font-semibold tabular-nums text-[#252525]">
                    {formatBRL(cash.openSession.expected_cash_cents)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="secondary" onClick={() => setMovOpen(true)}>Sangria / Suprimento</Button>
                  <Button onClick={() => { setCountedCash(''); setCloseOpen(true); }}>Fechar caixa</Button>
                </div>
              </div>
              <div className="divide-y divide-[#E5E3DF] border-t border-[#E5E3DF]">
                {(cash.movements || []).map((m: any) => (
                  <div key={m.id} className="py-2.5 flex justify-between text-sm">
                    <span>{m.movement_type} · {m.reason || 'Venda'}</span>
                    <span className="tabular-nums font-medium">{formatBRL(m.amount_cents)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <Modal open={movOpen} onClose={() => setMovOpen(false)} title="Movimentação de caixa">
        <form onSubmit={addMov} className="space-y-4">
          <Field label="Tipo">
            <Select value={movForm.movementType} onChange={(e) => setMovForm({ ...movForm, movementType: e.target.value })}>
              <option value="sangria">Sangria (retirada)</option>
              <option value="suprimento">Suprimento (entrada)</option>
            </Select>
          </Field>
          <Field label="Valor (R$)"><Input required value={movForm.amount} onChange={(e) => setMovForm({ ...movForm, amount: e.target.value })} /></Field>
          <Field label="Motivo"><Input required value={movForm.reason} onChange={(e) => setMovForm({ ...movForm, reason: e.target.value })} /></Field>
          <Button type="submit" className="w-full">Registrar</Button>
        </form>
      </Modal>

      <Modal open={closeOpen} onClose={() => setCloseOpen(false)} title="Fechamento e conferência">
        <form onSubmit={closeCash} className="space-y-4">
          <Field label="Valor contado em dinheiro (R$)">
            <Input required value={countedCash} onChange={(e) => setCountedCash(e.target.value)} />
          </Field>
          <Button type="submit" className="w-full">Encerrar sessão de caixa</Button>
        </form>
      </Modal>
    </div>
  );
}
