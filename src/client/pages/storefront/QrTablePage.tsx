import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Bell, Receipt, Plus, Minus, Search, X, ShoppingBag, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL } from '../../../shared/utils';
import { RestaurantLogo, useToast, resolveProductImage } from '../../design-system';

const STORE_OUTER_BG = '#220810';
const STORE_CANVAS = '#340B17';
const STORE_CARD = '#461221';
const BORDO_ACTION = '#702C3B';
const BORDO_DEEP = '#260811';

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
      const y = el.getBoundingClientRect().top + window.scrollY - 124;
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
      <div className="min-h-screen flex justify-center" style={{ backgroundColor: STORE_OUTER_BG }}>
        <div
          className="w-full max-w-[480px] min-h-screen text-white flex items-center justify-center p-6 text-center text-sm"
          style={{ backgroundColor: STORE_CANVAS }}
        >
          {error}
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen flex justify-center" style={{ backgroundColor: STORE_OUTER_BG }}>
        <div
          className="w-full max-w-[480px] min-h-screen flex flex-col items-center justify-center gap-4 px-8 text-white"
          style={{ backgroundColor: STORE_CANVAS }}
        >
          <img
            src="/assets/brand/pedeai-logo.jpg"
            alt="PedeAí"
            className="h-14 w-auto rounded-2xl object-contain border border-white/15"
          />
          <div className="w-36 h-1 rounded-full bg-white/15 overflow-hidden">
            <div className="h-full w-full bg-[#C46B80] animate-splash-bar" />
          </div>
          <p className="text-xs text-white/65">Abrindo cardápio da mesa...</p>
        </div>
      </div>
    );
  }

  const totalSelected = Object.entries(qtyMap).reduce((sum, [id, q]) => {
    const p = data.products.find((pr: any) => pr.id === id);
    return sum + (p ? p.price_cents * q : 0);
  }, 0);
  const totalCount = Object.values(qtyMap).reduce((s, q) => s + q, 0);

  return (
    <div className="min-h-screen flex justify-center" style={{ backgroundColor: STORE_OUTER_BG }}>
      <div
        className="w-full max-w-[480px] min-h-screen text-white flex flex-col relative pb-28 sm:border-x sm:border-white/10"
        style={{ backgroundColor: STORE_CANVAS }}
      >
        {/* Banner Superior */}
        <div
          className="h-32 w-full relative overflow-hidden shrink-0"
          style={{ backgroundColor: BORDO_DEEP }}
        >
          {data.restaurant.cover_url && (
            <>
              <img
                src={data.restaurant.cover_url}
                alt={data.restaurant.name}
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-black/35" />
            </>
          )}
        </div>

        {/* Card da Mesa + Botões Chamar Garçom / Pedir Conta */}
        <div className="px-4 -mt-9 relative z-10 animate-fade-up">
          <div
            className="rounded-2xl p-4 border border-white/14 space-y-3.5"
            style={{ backgroundColor: STORE_CARD }}
          >
            <div className="flex items-center gap-3.5">
              <RestaurantLogo
                logoUrl={data.restaurant.logo_url}
                name={data.restaurant.name}
                size="md"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs text-[#DFC8CE] truncate">{data.restaurant.name}</p>
                <h1 className="text-lg font-extrabold text-white leading-snug">
                  {data.table.name}
                </h1>
              </div>
              <span className="shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold border bg-[#153526] text-[#8CE2B5] border-[#265D43]">
                Na mesa
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={callingService === 'waiter'}
                onClick={() => requestService('waiter')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#702C3B] hover:brightness-110 active:scale-[0.98] border border-white/20 px-3 py-2 text-xs font-bold text-white transition-all cursor-pointer"
              >
                <Bell className="h-3.5 w-3.5" />
                {callingService === 'waiter' ? 'Chamando...' : 'Chamar garçom'}
              </button>
              <button
                type="button"
                disabled={callingService === 'bill'}
                onClick={() => requestService('bill')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/16 active:scale-[0.98] border border-white/15 px-3 py-2 text-xs font-bold text-white transition-all cursor-pointer"
              >
                <Receipt className="h-3.5 w-3.5" />
                {callingService === 'bill' ? 'Solicitando...' : 'Pedir a conta'}
              </button>
            </div>
          </div>
        </div>

        {/* Barra Sticky Glassmórfica de Busca + Categorias */}
        <div
          className="sticky top-0 z-20 pt-3 mt-3 border-b border-white/12 backdrop-blur-md"
          style={{ backgroundColor: 'rgba(52, 11, 23, 0.92)' }}
        >
          <div className="px-4 pb-2.5 space-y-2">
            <div className="relative">
              <Search className="h-4 w-4 text-white/55 absolute left-3.5 top-2.5" />
              <input
                className="w-full rounded-xl bg-[#461221] border border-white/14 pl-9 pr-8 py-2 text-sm text-white placeholder:text-white/55 focus:border-white/35 focus:outline-none"
                placeholder="Buscar no cardápio..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-2.5 text-white/70 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <input
              className="w-full rounded-xl bg-[#461221]/80 border border-white/10 px-3.5 py-1.5 text-xs text-white placeholder:text-white/50 focus:border-white/30 focus:outline-none"
              placeholder="Seu nome (opcional para identificar o pedido na mesa)"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
            />
          </div>

          {(data.categories || []).length > 0 && (
            <div className="flex items-center gap-2 px-4 pb-3 overflow-x-auto wine-scrollbar">
              <button
                type="button"
                onClick={() => scrollToCategory('all')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border transition-all cursor-pointer ${
                  activeCategory === 'all'
                    ? 'bg-[#702C3B] border-white/30 text-white'
                    : 'bg-[#461221] border-white/10 text-white/75 hover:text-white'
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
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border transition-all cursor-pointer ${
                      active
                        ? 'bg-[#702C3B] border-white/30 text-white'
                        : 'bg-[#461221] border-white/10 text-white/75 hover:text-white'
                    }`}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Lista de Categorias e Produtos (mesmo design da tela de pedidos) */}
        <main className="flex-1 px-4 py-5 space-y-7">
          {groupedSections.map((sec, secIdx) => (
            <section
              key={sec.id}
              ref={(el) => {
                sectionRefs.current[sec.id] = el;
              }}
              className={`space-y-3 ${secIdx > 0 ? 'pt-6 border-t border-white/12' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="h-5 w-1 rounded-full bg-[#D98A9C] shrink-0" />
                  <h2 className="text-[15px] font-extrabold uppercase tracking-wide text-white truncate">
                    {sec.name}
                  </h2>
                </div>
                <span className="text-[11px] font-semibold text-[#DFC8CE] bg-[#461221] border border-white/10 px-2.5 py-0.5 rounded-full shrink-0 tabular-nums">
                  {sec.items.length} {sec.items.length === 1 ? 'item' : 'itens'}
                </span>
              </div>

              <div className="space-y-2.5">
                {sec.items.map((p: any, itemIdx: number) => {
                  const q = qtyMap[p.id] || 0;
                  return (
                    <div
                      key={p.id}
                      style={{
                        backgroundColor: STORE_CARD,
                        animationDelay: `${Math.min(itemIdx * 28, 220)}ms`,
                      }}
                      className={`rounded-2xl p-3.5 border transition-all flex items-stretch justify-between gap-3 animate-fade-up ${
                        q > 0 ? 'border-[#D98A9C]/60' : 'border-white/12'
                      }`}
                    >
                      <div className="flex-1 min-w-0 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-[15px] font-bold text-white leading-snug">
                              {p.name}
                            </h3>
                            {q > 0 && (
                              <span className="shrink-0 rounded-full bg-[#702C3B] border border-white/25 px-2 py-0.5 text-[10px] font-extrabold text-white tabular-nums">
                                {q}x
                              </span>
                            )}
                          </div>
                          {p.description && (
                            <p className="mt-1 text-xs text-[#DFC8CE] line-clamp-2 leading-relaxed">
                              {p.description}
                            </p>
                          )}
                        </div>

                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <p className="text-sm font-extrabold tabular-nums text-white">
                            {formatBRL(p.price_cents)}
                          </p>
                          <div className="inline-flex items-center rounded-xl border border-white/15 bg-[#340B17]">
                            <button
                              type="button"
                              onClick={() => adjustQty(p.id, -1)}
                              className="p-1.5 text-white/80 hover:text-white cursor-pointer"
                              aria-label="Diminuir"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="px-2.5 text-xs font-bold tabular-nums text-white">
                              {q}
                            </span>
                            <button
                              type="button"
                              onClick={() => adjustQty(p.id, 1)}
                              className="p-1.5 text-white hover:text-[#F4D0D8] cursor-pointer"
                              aria-label="Adicionar"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="h-22 w-22 rounded-xl bg-[#260811] border border-white/12 shrink-0 overflow-hidden flex items-center justify-center">
                        <img
                          src={resolveProductImage(p.name, p.image_url)}
                          alt={p.name}
                          className="max-h-full max-w-full object-contain"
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
            <section className="pt-6 border-t border-white/12 space-y-2.5">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-[#8CE2B5]" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                  Pedidos enviados desta mesa
                </h2>
              </div>
              <div
                className="rounded-2xl border border-white/12 divide-y divide-white/10"
                style={{ backgroundColor: STORE_CARD }}
              >
                {data.orders.map((o: any) => (
                  <div key={o.id} className="px-4 py-3 flex justify-between text-sm">
                    <span className="text-[#DFC8CE]">
                      Rodada {o.round_number} · <strong className="text-white">#{o.order_number}</strong>
                    </span>
                    <span className="tabular-nums font-bold text-[#F4D0D8]">
                      {formatBRL(o.total_cents)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </main>

        {/* Barra Fixa Inferior Glassmórfica */}
        {totalSelected > 0 && (
          <div
            className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[480px] z-30 p-3 border-t border-white/14 backdrop-blur-md"
            style={{ backgroundColor: 'rgba(38, 8, 17, 0.92)' }}
          >
            <button
              type="button"
              onClick={sendRound}
              disabled={sending}
              className={`w-full rounded-xl px-4 py-3.5 text-white border border-white/20 text-sm font-extrabold flex items-center justify-between cursor-pointer hover:brightness-110 active:scale-[0.985] transition-all ${
                cartPulse ? 'animate-cart-pop' : ''
              }`}
              style={{ backgroundColor: BORDO_ACTION }}
            >
              <span className="inline-flex items-center gap-2.5">
                <ShoppingBag className="h-4 w-4" />
                <span>{sending ? 'Enviando...' : 'Pedir na mesa'}</span>
                <span className="rounded-full bg-white/18 px-2 py-0.5 text-xs tabular-nums">
                  {totalCount}
                </span>
              </span>
              <span className="tabular-nums font-extrabold">{formatBRL(totalSelected)}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
