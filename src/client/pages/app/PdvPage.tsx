import React, { useEffect, useState } from 'react';
import { Plus, Minus, Search } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL, parseBRLToCents } from '../../../shared/utils';
import { Badge, Button, Field, GlassPanel, Input, MetricTile, Modal, PageHeader, Select, Tabs, useToast, resolveProductImage } from '../../design-system';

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
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Frente de Caixa"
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
              <Search className="h-4 w-4 text-[#6B6B6B] absolute left-3.5 top-3" />
              <Input className="pl-10" placeholder="Buscar produto ou código..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
              {filtered.map((p) => (
                <button
                  key={p.id}
                  onClick={() => addItem(p)}
                  className="glass-card glass-interactive p-3.5 text-left cursor-pointer flex items-center gap-3 group active:scale-[0.985]"
                >
                  <img
                    src={resolveProductImage(p.name, p.image_url)}
                    alt={p.name}
                    className="h-12 w-12 rounded-xl object-cover border border-[#E5E3DF] shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#252525] line-clamp-1">
                      {p.name}
                    </p>
                    <p className="mt-0.5 text-sm font-extrabold tabular-nums text-[#702C3B]">
                      {formatBRL(p.price_cents)}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <GlassPanel variant="panel" className="p-5 flex flex-col justify-between space-y-4 h-fit lg:sticky lg:top-20">
            <div className="flex items-center justify-between pb-3 border-b border-[#E5E3DF]">
              <h2 className="text-sm font-bold text-[#252525]">Cupom de venda</h2>
              {cart.length > 0 && <Badge tone="bordo">{cart.reduce((s, i) => s + i.qty, 0)} itens</Badge>}
            </div>
            <div className="divide-y divide-[#E5E3DF] max-h-64 overflow-y-auto wine-scrollbar">
              {cart.length === 0 ? (
                <p className="py-8 text-xs text-center text-[#6B6B6B]">Clique em um produto para adicionar ao cupom.</p>
              ) : (
                cart.map((c) => (
                  <div key={c.product.id} className="py-2.5 flex items-center justify-between text-sm gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#252525] truncate">{c.product.name}</p>
                      <p className="text-xs text-[#6B6B6B] tabular-nums">{formatBRL(c.product.price_cents * c.qty)}</p>
                    </div>
                    <div className="inline-flex items-center gap-1 rounded-xl glass-inset p-0.5 shrink-0">
                      <button
                        onClick={() => setCart((p) => p.map((i) => (i.product.id === c.product.id ? { ...i, qty: i.qty - 1 } : i)).filter((i) => i.qty > 0))}
                        className="p-1.5 rounded-lg hover:bg-[#FAF9F7] cursor-pointer"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="text-xs font-bold tabular-nums w-5 text-center">{c.qty}</span>
                      <button onClick={() => addItem(c.product)} className="p-1.5 rounded-lg hover:bg-[#FAF9F7] cursor-pointer">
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
              <div className="flex items-baseline justify-between pt-2 border-t border-[#E5E3DF]">
                <span className="text-sm font-semibold text-[#6B6B6B]">Total</span>
                <span className="font-display text-2xl font-extrabold tabular-nums text-[#702C3B]">{formatBRL(totalCents)}</span>
              </div>
              <Button disabled={cart.length === 0} onClick={finalizeSale} className="w-full" size="lg">
                Finalizar venda
              </Button>
            </div>
          </GlassPanel>
        </div>
      ) : (
        <div className="space-y-6">
          {!cash?.openSession ? (
            <GlassPanel variant="panel" className="p-6 max-w-md">
              <form onSubmit={openCash} className="space-y-4">
                <div>
                  <h2 className="text-base font-bold text-[#252525]">Abertura de caixa</h2>
                  <p className="text-xs text-[#6B6B6B] mt-0.5">Informe o fundo inicial em dinheiro na gaveta.</p>
                </div>
                <Field label="Fundo inicial (R$)">
                  <Input required value={openFloat} onChange={(e) => setOpenFloat(e.target.value)} />
                </Field>
                <Button type="submit" className="w-full">Abrir caixa</Button>
              </form>
            </GlassPanel>
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
                <MetricTile
                  variant="cream"
                  label="Saldo esperado em dinheiro"
                  value={formatBRL(cash.openSession.expected_cash_cents)}
                  hint="Gaveta atualizada em tempo real"
                />
                <GlassPanel variant="panel" className="md:col-span-2 p-6 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-bold text-[#252525]">Ações de turno</h2>
                    <p className="text-xs text-[#6B6B6B] mt-0.5">Registre sangrias, suprimentos ou realize o fechamento.</p>
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    <Button variant="secondary" onClick={() => setMovOpen(true)}>Sangria / Suprimento</Button>
                    <Button onClick={() => { setCountedCash(''); setCloseOpen(true); }}>Fechar caixa</Button>
                  </div>
                </GlassPanel>
              </div>

              <GlassPanel variant="panel" className="overflow-hidden">
                <div className="px-6 py-4 border-b border-[#E5E3DF]">
                  <h3 className="text-sm font-bold text-[#252525]">Movimentações do turno</h3>
                </div>
                <div className="divide-y divide-[#E5E3DF]">
                  {(cash.movements || []).length === 0 ? (
                    <p className="p-8 text-center text-xs text-[#6B6B6B]">Nenhuma movimentação registrada ainda.</p>
                  ) : (
                    (cash.movements || []).map((m: any) => (
                      <div key={m.id} className="px-6 py-3.5 flex justify-between text-sm hover:bg-[#FAF9F7] transition-colors">
                        <span className="text-[#252525] font-medium">{m.movement_type} · <span className="text-[#6B6B6B] font-normal">{m.reason || 'Venda'}</span></span>
                        <span className="tabular-nums font-bold text-[#702C3B]">{formatBRL(m.amount_cents)}</span>
                      </div>
                    ))
                  )}
                </div>
              </GlassPanel>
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
