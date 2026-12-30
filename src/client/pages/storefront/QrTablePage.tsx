import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Bell, Receipt, Plus, Minus, Search, X, ShoppingBag, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL } from '../../../shared/utils';
import { RestaurantLogo, useToast, resolveProductImage } from '../../design-system';

export function QrTablePage() {
  const { qrToken } = useParams();
  const { toast } = useToast();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [qtyMap, setQtyMap] = useState<Record<string, number>>({});
  const [customerName, setCustomerName] = useState('');
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [sending, setSending] = useState(false);
  const [callingService, setCallingService] = useState<'waiter' | 'bill' | null>(null);
  const [cartPulse, setCartPulse] = useState(false);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  const load = () => {
    apiFetch(`/api/v1/public/table/${qrToken}`)
      .then(setData)
      .catch((e) => setError(e.message));
  };

  useEffect(() => {
    load();
  }, [qrToken]);

  function adjustQty(productId: string, delta: number) {
    setQtyMap((m) => {
      const next = Math.max(0, (m[productId] || 0) + delta);
      return { ...m, [productId]: next };
    });
    if (delta > 0) {
      setCartPulse(true);
      setTimeout(() => setCartPulse(false), 280);
    }
  }

  function scrollToCategory(catId: string) {
    setActiveCategory(catId);
    if (catId === 'all') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const el = sectionRefs.current[catId];
    if (el) {
      const y = el.getBoundingClientRect().top + window.scrollY - 132;
      window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
    }
  }

  async function sendRound() {
    const items = Object.entries(qtyMap)
      .filter(([, q]) => q > 0)
      .map(([productId, quantity]) => ({ productId, quantity }));
    if (items.length === 0) return;
    setSending(true);
    try {
      await apiFetch(`/api/v1/public/table/${qrToken}/orders`, {
        method: 'POST',
        json: { customerName: customerName || 'Cliente', items },
      });
      setQtyMap({});
      toast('Pedido enviado para a cozinha!', 'success');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSending(false);
    }
  }

  async function requestService(type: 'waiter' | 'bill') {
    setCallingService(type);
    try {
      await apiFetch(`/api/v1/public/table/${qrToken}/request`, { method: 'POST', json: { type } });
      toast(
        type === 'bill'
          ? 'Conta solicitada! O garçom já foi notificado.'
          : 'Garçom chamado! Notificação enviada ao painel.',
        'success'
      );
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setCallingService(null);
    }
  }

  const filteredProducts = useMemo(() => {
    if (!data?.products) return [];
    return data.products.filter((p: any) => {
      const okCat = activeCategory === 'all' || p.category_id === activeCategory;
      const okSearch =
        !search.trim() ||
        `${p.name} ${p.description || ''}`.toLowerCase().includes(search.toLowerCase());
      return okCat && okSearch;
    });
  }, [data, activeCategory, search]);

  const groupedSections = useMemo(() => {
    if (!data) return [];
    if (activeCategory !== 'all' || search.trim()) {
      const catName =
        (data.categories || []).find((c: any) => c.id === activeCategory)?.name || 'Resultados';
      return [{ id: 'filtered', name: catName, items: filteredProducts }];
    }
    const groups: Array<{ id: string; name: string; items: any[] }> = [];
    for (const cat of data.categories || []) {
      const items = filteredProducts.filter((p: any) => p.category_id === cat.id);
      if (items.length > 0) groups.push({ id: cat.id, name: cat.name, items });
    }
    const uncategorized = filteredProducts.filter((p: any) => !p.category_id);
    if (uncategorized.length > 0) {
      groups.push({ id: 'others', name: 'Cardápio', items: uncategorized });
    }
    return groups;
  }, [data, activeCategory, search, filteredProducts]);

  if (error) {
    return (
      <div className="min-h-screen pedi-store-canvas text-[#F6F1EC] flex items-center justify-center p-6 text-center text-sm">
        <div className="glass-panel p-8 max-w-sm w-full">{error}</div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen pedi-store-canvas flex flex-col items-center justify-center gap-4 px-8 text-[#F6F1EC]">
        <img src="/assets/brand/pedi-logo.png" alt="Pedi" className="h-12 w-auto object-contain" />
        <div className="w-36 h-1 rounded-full bg-[#F7EDDB]/12 overflow-hidden">
          <div className="h-full w-full bg-[#702C3B] animate-splash-bar" />
        </div>
        <p className="text-xs text-[#ACA0A4]">Abrindo cardápio da mesa...</p>
      </div>
    );
  }

  const totalSelected = Object.entries(qtyMap).reduce((sum, [id, q]) => {
    const p = data.products.find((pr: any) => pr.id === id);
    return sum + (p ? p.price_cents * q : 0);
  }, 0);
  const totalCount = Object.values(qtyMap).reduce((s, q) => s + q, 0);

  return (
    <div className="min-h-screen pedi-store-canvas text-[#F6F1EC] pb-28">
      <div className="mx-auto max-w-5xl min-h-screen flex flex-col">
        {/* Banner Superior */}
        <div className="h-36 sm:h-44 w-full relative overflow-hidden bg-[#1B1216] sm:rounded-b-3xl border-b border-[#F7EDDB]/8">
          {data.restaurant.cover_url && (
            <>
              <img
                src={data.restaurant.cover_url}
                alt={data.restaurant.name}
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-black/45" />
            </>
          )}
          <div className="absolute top-4 left-4 inline-flex items-center rounded-full bg-[#110E10]/70 backdrop-blur-md border border-[#F7EDDB]/14 px-3 py-1.5">
            <img src="/assets/brand/pedi-logo.png" alt="Pedi" className="h-4 w-auto object-contain" />
          </div>
        </div>

        {/* Card da Mesa em Expo Glass + Chamar Garçom / Pedir Conta */}
        <div className="px-4 sm:px-6 -mt-10 relative z-10 animate-fade-up">
          <div className="glass-panel p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <RestaurantLogo
                  logoUrl={data.restaurant.logo_url}
                  name={data.restaurant.name}
                  size="md"
                />
                <div className="min-w-0">
                  <p className="text-xs text-[#ACA0A4] truncate">{data.restaurant.name}</p>
                  <div className="flex items-center gap-2.5 mt-0.5">
                    <h1 className="text-xl font-extrabold text-[#F7EDDB] leading-snug">
                      {data.table.name}
                    </h1>
                    <span className="shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border bg-[#1F6E4A]/22 text-[#84E1B1] border-[#84E1B1]/25">
                      Na mesa
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:w-auto">
                <button
                  type="button"
                  disabled={callingService === 'waiter'}
                  onClick={() => requestService('waiter')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#6B1A30] hover:bg-[#7D2039] active:scale-[0.98] border border-[#F7EDDB]/20 px-4 py-2.5 text-xs font-bold text-[#F7EDDB] transition-all cursor-pointer"
                >
                  <Bell className="h-3.5 w-3.5" />
                  {callingService === 'waiter' ? 'Chamando...' : 'Chamar garçom'}
                </button>
                <button
                  type="button"
                  disabled={callingService === 'bill'}
                  onClick={() => requestService('bill')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#F7EDDB]/[0.08] hover:bg-[#F7EDDB]/[0.14] active:scale-[0.98] border border-[#F7EDDB]/14 px-4 py-2.5 text-xs font-bold text-[#F7EDDB] transition-all cursor-pointer"
                >
                  <Receipt className="h-3.5 w-3.5" />
                  {callingService === 'bill' ? 'Solicitando...' : 'Pedir a conta'}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Barra Sticky Glass de Busca + Nome + Categorias */}
        <div
          className="sticky top-0 z-20 mt-4 pt-3 pb-3 border-b border-[#F7EDDB]/8 backdrop-blur-xl"
          style={{ backgroundColor: 'rgba(17, 14, 16, 0.84)' }}
        >
          <div className="px-4 sm:px-6 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="relative">
                <Search className="h-4 w-4 text-[#8A7D81] absolute left-3.5 top-3" />
                <input
                  className="w-full rounded-xl bg-[#1A1518]/90 border border-[#F7EDDB]/10 pl-10 pr-9 py-2.5 text-sm text-[#F6F1EC] placeholder:text-[#8A7D81] focus:border-[#F7EDDB]/28 focus:outline-none"
                  placeholder="Buscar no cardápio..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-3 top-2.5 text-[#ACA0A4] hover:text-[#F7EDDB] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
              <input
                className="w-full rounded-xl bg-[#1A1518]/75 border border-[#F7EDDB]/10 px-3.5 py-2.5 text-sm text-[#F6F1EC] placeholder:text-[#8A7D81] focus:border-[#F7EDDB]/28 focus:outline-none"
                placeholder="Seu nome (opcional para identificar na mesa)"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
              />
            </div>

            {(data.categories || []).length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto wine-scrollbar pb-0.5">
                <button
                  type="button"
                  onClick={() => scrollToCategory('all')}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border transition-all cursor-pointer ${
                    activeCategory === 'all'
                      ? 'bg-[#6B1A30] border-[#F7EDDB]/25 text-[#F7EDDB]'
                      : 'bg-[#1A1518]/80 border-[#F7EDDB]/10 text-[#ACA0A4] hover:text-[#F7EDDB]'
                  }`}
                >
                  Todos
                </button>
                {(data.categories || []).map((c: any) => {
                  const active = activeCategory === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => scrollToCategory(c.id)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border transition-all cursor-pointer ${
                        active
                          ? 'bg-[#6B1A30] border-[#F7EDDB]/25 text-[#F7EDDB]'
                          : 'bg-[#1A1518]/80 border-[#F7EDDB]/10 text-[#ACA0A4] hover:text-[#F7EDDB]'
                      }`}
                    >
                      {c.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Lista de Categorias e Produtos */}
        <main className="flex-1 px-4 sm:px-6 py-6 space-y-8">
          {groupedSections.map((sec, secIdx) => (
            <section
              key={sec.id}
              ref={(el) => {
                sectionRefs.current[sec.id] = el;
              }}
              className={`space-y-4 ${secIdx > 0 ? 'pt-7 border-t border-[#F7EDDB]/8' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="h-4 w-1 rounded-full bg-[#702C3B] shrink-0" />
                  <h2 className="text-sm sm:text-base font-extrabold uppercase tracking-[0.08em] text-[#F7EDDB] truncate">
                    {sec.name}
                  </h2>
                </div>
                <span className="text-[11px] font-semibold text-[#ACA0A4] bg-[#1A1518] border border-[#F7EDDB]/10 px-2.5 py-0.5 rounded-full shrink-0 tabular-nums">
                  {sec.items.length} {sec.items.length === 1 ? 'item' : 'itens'}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {sec.items.map((p: any, itemIdx: number) => {
                  const q = qtyMap[p.id] || 0;
                  return (
                    <div
                      key={p.id}
                      style={{ animationDelay: `${Math.min(itemIdx * 24, 180)}ms` }}
                      className={`glass-card p-3.5 sm:p-4 flex items-stretch justify-between gap-4 animate-fade-up transition-all ${
                        q > 0 ? 'border-[#F7EDDB]/28' : ''
                      }`}
                    >
                      <div className="flex-1 min-w-0 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-[15px] font-bold text-[#F6F1EC] leading-snug">
                              {p.name}
                            </h3>
                            {q > 0 && (
                              <span className="shrink-0 rounded-full bg-[#6B1A30] border border-[#F7EDDB]/25 px-2 py-0.5 text-[10px] font-bold text-[#F7EDDB] tabular-nums">
                                {q}x
                              </span>
                            )}
                          </div>
                          {p.description && (
                            <p className="mt-1.5 text-xs text-[#ACA0A4] line-clamp-2 leading-relaxed">
                              {p.description}
                            </p>
                          )}
                        </div>

                        <div className="mt-3 flex items-center justify-between gap-2">
                          <p className="text-sm sm:text-[15px] font-extrabold tabular-nums text-[#F7EDDB]">
                            {formatBRL(p.price_cents)}
                          </p>
                          <div className="inline-flex items-center rounded-xl border border-[#F7EDDB]/14 bg-[#0D0A0C]/75">
                            <button
                              type="button"
                              onClick={() => adjustQty(p.id, -1)}
                              className="p-1.5 text-[#ACA0A4] hover:text-[#F7EDDB] cursor-pointer"
                              aria-label="Diminuir"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="px-2.5 text-xs font-bold tabular-nums text-[#F7EDDB]">
                              {q}
                            </span>
                            <button
                              type="button"
                              onClick={() => adjustQty(p.id, 1)}
                              className="p-1.5 text-[#F7EDDB] hover:bg-[#6B1A30] rounded-r-xl transition-colors cursor-pointer"
                              aria-label="Adicionar"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="h-24 w-24 sm:h-26 sm:w-26 rounded-2xl bg-[#181215] border border-[#F7EDDB]/10 shrink-0 overflow-hidden">
                        <img
                          src={resolveProductImage(p.name, p.image_url)}
                          alt={p.name}
                          className="h-full w-full object-cover"
                          loading="lazy"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}

          {data.orders?.length > 0 && (
            <section className="pt-7 border-t border-[#F7EDDB]/8 space-y-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-[#84E1B1]" />
                <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-[#F7EDDB]">
                  Pedidos enviados desta mesa
                </h2>
              </div>
              <div className="glass-panel divide-y divide-[#F7EDDB]/8 overflow-hidden">
                {data.orders.map((o: any) => (
                  <div key={o.id} className="px-4 py-3.5 flex justify-between text-sm">
                    <span className="text-[#ACA0A4]">
                      Rodada {o.round_number} · <strong className="text-[#F7EDDB]">#{o.order_number}</strong>
                    </span>
                    <span className="tabular-nums font-bold text-[#F7EDDB]">
                      {formatBRL(o.total_cents)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </main>
      </div>

      {/* Barra Flutuante Inferior em Expo Glass */}
      {totalSelected > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-xl z-30">
          <button
            type="button"
            onClick={sendRound}
            disabled={sending}
            className={`w-full rounded-2xl px-5 py-4 bg-[#6B1A30]/92 hover:bg-[#7D2039] backdrop-blur-xl border border-[#F7EDDB]/22 text-[#F7EDDB] text-sm font-bold flex items-center justify-between cursor-pointer active:scale-[0.99] transition-all shadow-[inset_0_1px_0_rgba(247,237,219,0.25),0_18px_40px_-12px_rgba(0,0,0,0.72)] ${
              cartPulse ? 'animate-cart-pop' : ''
            }`}
          >
            <span className="inline-flex items-center gap-3">
              <ShoppingBag className="h-4 w-4" />
              <span>{sending ? 'Enviando...' : 'Enviar pedido para a cozinha'}</span>
              <span className="rounded-full bg-[#F7EDDB]/18 px-2.5 py-0.5 text-xs font-bold tabular-nums">
                {totalCount}
              </span>
            </span>
            <span className="tabular-nums font-extrabold text-base">{formatBRL(totalSelected)}</span>
          </button>
        </div>
      )}
    </div>
  );
}
