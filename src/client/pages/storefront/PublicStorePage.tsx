import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Search, ShoppingBag, Plus, Minus, Clock, CheckCircle2, Trash2, X, ChevronLeft } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL } from '../../../shared/utils';
import { ORDER_STATUS_LABELS, PAYMENT_METHOD_LABELS } from '../../../shared/constants';
import {
  Field,
  Input,
  RestaurantLogo,
  Select,
  Textarea,
  useToast,
  resolveProductImage,
} from '../../design-system';

const BORDO_MAIN = '#5B1728';
const BORDO_ACTION = '#702C3B';
const BORDO_DEEP = '#3D0D1B';

interface CartEntry {
  key: string;
  productId: string;
  productName: string;
  productImageUrl?: string | null;
  variantId?: string | null;
  variantName?: string | null;
  modifierIds: string[];
  modifierNames: string[];
  unitPriceCents: number;
  quantity: number;
  notes?: string;
}

export function PublicStorePage() {
  const { restaurantSlug } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [store, setStore] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('all');

  // Produto selecionado
  const [selectedProd, setSelectedProd] = useState<any>(null);
  const [variantId, setVariantId] = useState<string | null>(null);
  const [modifierIds, setModifierIds] = useState<string[]>([]);
  const [itemNotes, setItemNotes] = useState('');
  const [itemQty, setItemQty] = useState(1);

  // Sacola e Checkout
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState<'bag' | 'details'>('bag');
  const [fulfillmentType, setFulfillmentType] = useState<'delivery' | 'pickup'>('delivery');
  const [neighborhood, setNeighborhood] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [calcPreview, setCalcPreview] = useState<any>(null);
  const [calcError, setCalcError] = useState<string | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [street, setStreet] = useState('');
  const [number, setNumber] = useState('');
  const [complement, setComplement] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'pix' | 'cash' | 'debit_card' | 'credit_card'>('pix');
  const [changeFor, setChangeFor] = useState('');
  const [notes, setNotes] = useState('');
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setLoading(true);
    apiFetch(`/api/v1/public/stores/${restaurantSlug}`)
      .then((d) => {
        setStore(d);
        if (d.deliveryZones?.[0]?.neighborhood) {
          setNeighborhood(d.deliveryZones[0].neighborhood);
        }
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [restaurantSlug]);

  useEffect(() => {
    if (!store || cart.length === 0) {
      setCalcPreview(null);
      setCalcError(null);
      return;
    }
    const timer = setTimeout(() => {
      apiFetch(`/api/v1/public/stores/${restaurantSlug}/cart/calculate`, {
        method: 'POST',
        json: {
          items: cart.map((c) => ({
            productId: c.productId,
            variantId: c.variantId,
            quantity: c.quantity,
            modifierIds: c.modifierIds,
            notes: c.notes,
          })),
          fulfillmentType,
          neighborhood: fulfillmentType === 'delivery' ? neighborhood : null,
          couponCode: couponCode.trim() || null,
          customerPhone: customerPhone || null,
        },
      })
        .then((res) => {
          setCalcPreview(res);
          setCalcError(null);
        })
        .catch((err) => {
          setCalcPreview(null);
          setCalcError(err.message);
        });
    }, 220);
    return () => clearTimeout(timer);
  }, [cart, fulfillmentType, neighborhood, couponCode, customerPhone, restaurantSlug, store]);

  const filteredProducts = useMemo(() => {
    if (!store) return [];
    return store.products.filter((p: any) => {
      const okCat = activeCategory === 'all' || p.category_id === activeCategory;
      const okSearch =
        !search.trim() ||
        `${p.name} ${p.description || ''}`.toLowerCase().includes(search.toLowerCase());
      return okCat && okSearch;
    });
  }, [store, activeCategory, search]);

  const featuredProducts = useMemo(() => {
    if (!store) return [];
    return store.products.filter((p: any) => p.is_featured && p.availability_status !== 'sold_out');
  }, [store]);

  const groupedSections = useMemo(() => {
    if (!store) return [];
    if (activeCategory !== 'all' || search.trim()) {
      const catName =
        store.categories.find((c: any) => c.id === activeCategory)?.name || 'Resultados';
      return [{ id: 'filtered', name: catName, items: filteredProducts }];
    }
    const groups: Array<{ id: string; name: string; items: any[] }> = [];
    for (const cat of store.categories) {
      const items = filteredProducts.filter((p: any) => p.category_id === cat.id);
      if (items.length > 0) groups.push({ id: cat.id, name: cat.name, items });
    }
    const uncategorized = filteredProducts.filter((p: any) => !p.category_id);
    if (uncategorized.length > 0) {
      groups.push({ id: 'others', name: 'Cardápio', items: uncategorized });
    }
    return groups;
  }, [store, activeCategory, search, filteredProducts]);

  function openProduct(p: any) {
    setSelectedProd(p);
    const defVar = p.variants?.find((v: any) => v.is_default) ?? p.variants?.[0];
    setVariantId(defVar?.id ?? null);
    setModifierIds([]);
    setItemNotes('');
    setItemQty(1);
  }

  const selectedUnitPriceCents = useMemo(() => {
    if (!selectedProd) return 0;
    const chosenVar = selectedProd.variants?.find((v: any) => v.id === variantId);
    const modObjs = (selectedProd.modifier_groups || [])
      .flatMap((g: any) => g.modifiers)
      .filter((m: any) => modifierIds.includes(m.id));
    return (
      (chosenVar ? chosenVar.price_cents : selectedProd.price_cents) +
      modObjs.reduce((s: number, m: any) => s + m.price_cents, 0)
    );
  }, [selectedProd, variantId, modifierIds]);

  function addSelectedToCart() {
    if (!selectedProd) return;
    for (const grp of selectedProd.modifier_groups || []) {
      const count = grp.modifiers.filter((m: any) => modifierIds.includes(m.id)).length;
      const minReq = grp.is_required ? Math.max(1, grp.min_select) : grp.min_select;
      if (count < minReq) {
        toast(`Selecione pelo menos ${minReq} opção em "${grp.name}".`, 'error');
        return;
      }
    }
    const chosenVar = selectedProd.variants?.find((v: any) => v.id === variantId);
    const modObjs = (selectedProd.modifier_groups || [])
      .flatMap((g: any) => g.modifiers)
      .filter((m: any) => modifierIds.includes(m.id));

    const entry: CartEntry = {
      key: `${selectedProd.id}:${variantId || ''}:${modifierIds.sort().join(',')}:${Date.now()}`,
      productId: selectedProd.id,
      productName: selectedProd.name,
      productImageUrl: selectedProd.image_url,
      variantId: chosenVar?.id ?? null,
      variantName: chosenVar?.name ?? null,
      modifierIds: [...modifierIds],
      modifierNames: modObjs.map((m: any) => m.name),
      unitPriceCents: selectedUnitPriceCents,
      quantity: itemQty,
      notes: itemNotes.trim() || undefined,
    };
    setCart((prev) => [...prev, entry]);
    setSelectedProd(null);
    toast('Item adicionado à sacola.', 'success');
  }

  function toggleModifier(grp: any, modId: string) {
    setModifierIds((prev) => {
      const exists = prev.includes(modId);
      if (exists) return prev.filter((id) => id !== modId);
      const grpModIds = new Set(grp.modifiers.map((m: any) => m.id));
      const inGroup = prev.filter((id) => grpModIds.has(id));
      if (grp.max_select === 1) {
        return [...prev.filter((id) => !grpModIds.has(id)), modId];
      }
      if (inGroup.length >= grp.max_select) {
        toast(`Máximo de ${grp.max_select} opções em "${grp.name}".`, 'info');
        return prev;
      }
      return [...prev, modId];
    });
  }

  async function finalizeOrder(viaWhatsApp: boolean) {
    if (cart.length === 0) return;
    if (!customerName.trim() || customerPhone.trim().length < 8) {
      toast('Preencha seu nome e WhatsApp.', 'error');
      return;
    }
    if (fulfillmentType === 'delivery' && (!neighborhood || !street.trim() || !number.trim())) {
      toast('Preencha o bairro e endereço completo para entrega.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const idempotencyKey = `store-${restaurantSlug}-${customerPhone.replace(/\D/g, '')}-${Date.now()}`;
      // Sempre grava o pedido primeiro no sistema PedeAí (mesmo quando enviado pelo WhatsApp!)
      const res = await apiFetch(`/api/v1/public/stores/${restaurantSlug}/orders`, {
        method: 'POST',
        json: {
          items: cart.map((c) => ({
            productId: c.productId,
            variantId: c.variantId,
            quantity: c.quantity,
            modifierIds: c.modifierIds,
            notes: c.notes,
          })),
          fulfillmentType,
          neighborhood: fulfillmentType === 'delivery' ? neighborhood : null,
          couponCode: couponCode.trim() || null,
          customerName,
          customerPhone,
          deliveryAddress: fulfillmentType === 'delivery' ? { street, number, complement } : null,
          paymentMethod,
          changeForCents:
            paymentMethod === 'cash' && changeFor
              ? Math.round(Number(changeFor.replace(',', '.')) * 100)
              : null,
          notes: notes || null,
          marketingOptIn,
          channel: viaWhatsApp ? 'whatsapp_human' : 'online_store',
          idempotencyKey,
        },
      });

      if (viaWhatsApp) {
        const restPhoneDigits = String(store?.restaurant?.phone || '').replace(/\D/g, '');
        const itemsText = cart
          .map((c) => `${c.quantity}x ${c.productName}${c.notes ? ` (${c.notes})` : ''}`)
          .join('\n');
        const waMsg =
          `Olá! Fiz o *Pedido #${res.order.order_number}* em *${store.restaurant.name}*:\n\n` +
          `${itemsText}\n\n` +
          `Total: *${formatBRL(res.order.total_cents)}*\n` +
          `${
            fulfillmentType === 'delivery'
              ? `Entrega: ${street}, ${number} - ${neighborhood}`
              : 'Retirada no local'
          }\n` +
          `Pagamento: ${PAYMENT_METHOD_LABELS[paymentMethod] || paymentMethod}`;
        const targetPhone = restPhoneDigits.length >= 10 ? `55${restPhoneDigits.replace(/^55/, '')}` : '';
        const waUrl = targetPhone
          ? `https://wa.me/${targetPhone}?text=${encodeURIComponent(waMsg)}`
          : `https://wa.me/?text=${encodeURIComponent(waMsg)}`;
        window.open(waUrl, '_blank', 'noopener,noreferrer');
      }

      setCart([]);
      setCartOpen(false);
      toast(`Pedido #${res.order.order_number} registrado no sistema!`, 'success');
      navigate(res.trackingUrl);
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  function submitOrder(e: React.FormEvent) {
    e.preventDefault();
    finalizeOrder(false);
  }

  const cartCount = cart.reduce((s, i) => s + i.quantity, 0);
  const cartLocalSubtotal = cart.reduce((s, i) => s + i.unitPriceCents * i.quantity, 0);

  if (loading) {
    return (
      <div className="min-h-screen bg-white flex justify-center">
        <div className="w-full max-w-[480px] min-h-screen bg-[#5B1728] flex items-center justify-center text-sm text-white/80">
          Carregando cardápio...
        </div>
      </div>
    );
  }

  if (error || !store) {
    return (
      <div className="min-h-screen bg-white flex justify-center">
        <div className="w-full max-w-[480px] min-h-screen bg-[#5B1728] text-white flex flex-col items-center justify-center gap-3 p-6 text-center">
          <h1 className="text-lg font-bold">Loja não encontrada</h1>
          <p className="text-sm text-white/75">{error || 'Verifique o link informado.'}</p>
          <Link to="/" className="text-sm font-semibold text-white underline">
            Voltar ao início
          </Link>
        </div>
      </div>
    );
  }

  const rest = store.restaurant;
  const lowestFeeCents =
    store.deliveryZones?.length > 0
      ? Math.min(...store.deliveryZones.map((z: any) => Number(z.fee_cents || 0)))
      : null;
  const minOrderCents =
    store.deliveryZones?.length > 0
      ? Math.min(...store.deliveryZones.map((z: any) => Number(z.min_order_cents || 0)))
      : 0;

  return (
    /* Segundo fundo Branco no PC + Coluna Mobile de Pedidos em Bordô (tanto no mobile quanto no PC!) */
    <div className="min-h-screen bg-white flex justify-center">
      <div
        className="w-full max-w-[480px] min-h-screen text-white flex flex-col relative pb-24 sm:border-x sm:border-[#E5E3DF] sm:shadow-[0_0_32px_rgba(91,23,40,0.12)]"
        style={{ backgroundColor: BORDO_MAIN }}
      >
        {/* Banner Superior da Loja */}
        <div
          className="h-36 sm:h-40 w-full relative overflow-hidden shrink-0"
          style={{ backgroundColor: BORDO_DEEP }}
        >
          {rest.cover_url && (
            <>
              <img
                src={rest.cover_url}
                alt={rest.name}
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-black/25" />
            </>
          )}
        </div>

        {/* Card da Loja com Logo Adaptável */}
        <div className="px-4 -mt-9 relative z-10">
          <div className="bg-white text-[#252525] rounded-2xl p-4 shadow-[0_6px_20px_rgba(0,0,0,0.16)]">
            <div className="flex items-center gap-3.5">
              <RestaurantLogo logoUrl={rest.logo_url} name={rest.name} size="md" />

              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <h1 className="text-lg font-extrabold text-[#252525] leading-snug break-words">
                    {rest.name}
                  </h1>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      rest.isOpenNow
                        ? 'bg-[#ECF6F0] text-[#1F6E4A]'
                        : 'bg-[#F2F0EC] text-[#6B6B6B]'
                    }`}
                  >
                    {rest.isOpenNow ? 'Aberto' : 'Fechado'}
                  </span>
                </div>
                <p className="text-xs text-[#6B6B6B] truncate mt-0.5">
                  {rest.establishment_type}
                  {rest.city ? ` · ${rest.city}` : ''}
                </p>
              </div>
            </div>

            <div className="mt-3 pt-3 border-t border-[#F1EFEA] flex items-center justify-between text-xs text-[#6B6B6B]">
              <span className="inline-flex items-center gap-1 font-semibold text-[#252525]">
                <Clock className="h-3.5 w-3.5 text-[#702C3B]" />
                {rest.prep_time_minutes}-{Number(rest.prep_time_minutes) + 15} min
              </span>
              <span>
                {lowestFeeCents !== null
                  ? lowestFeeCents === 0
                    ? 'Entrega grátis'
                    : `Entrega a partir de ${formatBRL(lowestFeeCents)}`
                  : 'Retirada no local'}
              </span>
              {minOrderCents > 0 && <span>Mín. {formatBRL(minOrderCents)}</span>}
            </div>
          </div>
        </div>

        {/* Barra Sticky de Busca e Categorias sobre Fundo Bordô */}
        <div
          className="sticky top-0 z-20 pt-3 mt-2 border-b border-white/15"
          style={{ backgroundColor: BORDO_MAIN }}
        >
          <div className="px-4 pb-2.5">
            <div className="relative">
              <Search className="h-4 w-4 text-white/60 absolute left-3.5 top-2.5" />
              <input
                className="w-full rounded-xl bg-white/12 border border-white/15 pl-9 pr-8 py-2 text-sm text-white placeholder:text-white/60 focus:bg-white/18 focus:outline-none"
                placeholder="Buscar no cardápio..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-2.5 text-white/70 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-5 px-4 overflow-x-auto wine-scrollbar">
            <button
              type="button"
              onClick={() => setActiveCategory('all')}
              className={`pb-2.5 text-xs font-bold whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                activeCategory === 'all'
                  ? 'border-white text-white'
                  : 'border-transparent text-white/65 hover:text-white'
              }`}
            >
              Início
            </button>
            {store.categories.map((c: any) => {
              const active = activeCategory === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setActiveCategory(c.id)}
                  className={`pb-2.5 text-xs font-bold whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-white text-white'
                      : 'border-transparent text-white/65 hover:text-white'
                  }`}
                >
                  {c.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* Carrossel Horizontal "Destaques" */}
        {activeCategory === 'all' && !search.trim() && featuredProducts.length > 0 && (
          <section className="pt-5 pb-3 border-b border-white/12">
            <h2 className="px-4 text-base font-extrabold text-white mb-3">Destaques</h2>
            <div className="flex gap-3 overflow-x-auto px-4 pb-1 wine-scrollbar">
              {featuredProducts.map((p: any) => (
                <button
                  key={`feat-${p.id}`}
                  type="button"
                  onClick={() => openProduct(p)}
                  className="w-36 shrink-0 text-left rounded-2xl overflow-hidden bg-white text-[#252525] cursor-pointer flex flex-col justify-between shadow-sm"
                >
                  <div>
                    <div className="h-28 w-full bg-[#F7F5F2] overflow-hidden">
                      <img
                        src={resolveProductImage(p.name, p.image_url)}
                        alt={p.name}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="p-2.5">
                      <p className="text-xs font-bold text-[#252525] line-clamp-2 leading-snug">
                        {p.name}
                      </p>
                    </div>
                  </div>
                  <p className="px-2.5 pb-2.5 text-xs font-extrabold tabular-nums text-[#5B1728]">
                    {formatBRL(p.price_cents)}
                  </p>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Lista de Produtos por Categoria sobre o Fundo Bordô */}
        <main className="flex-1 px-4 py-4 space-y-6">
          {groupedSections.length === 0 ? (
            <div className="py-12 text-center text-sm text-white/75">
              Nenhum item encontrado no cardápio.
            </div>
          ) : (
            groupedSections.map((sec) => (
              <section key={sec.id} className="space-y-2.5">
                <h2 className="text-base font-extrabold text-white px-0.5">{sec.name}</h2>
                <div className="space-y-2.5">
                  {sec.items.map((p: any) => {
                    const soldOut = p.availability_status === 'sold_out';
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={soldOut}
                        onClick={() => openProduct(p)}
                        className="w-full text-left bg-white text-[#252525] rounded-2xl p-3.5 flex items-start justify-between gap-3.5 hover:bg-[#FAF9F7] transition-colors cursor-pointer disabled:opacity-55 shadow-sm"
                      >
                        <div className="flex-1 min-w-0 pr-1">
                          <h3 className="text-[15px] font-bold text-[#252525] leading-snug">
                            {p.name}
                          </h3>
                          {p.description && (
                            <p className="mt-1 text-xs text-[#6B6B6B] line-clamp-2 leading-relaxed">
                              {p.description}
                            </p>
                          )}
                          <p className="mt-2.5 text-sm font-extrabold tabular-nums text-[#5B1728]">
                            {soldOut ? 'Esgotado' : formatBRL(p.price_cents)}
                          </p>
                        </div>

                        <div className="relative h-22 w-22 rounded-xl bg-[#F7F5F2] border border-[#EFECE6] shrink-0 overflow-hidden">
                          <img
                            src={resolveProductImage(p.name, p.image_url)}
                            alt={p.name}
                            className="h-full w-full object-cover"
                            loading="lazy"
                          />
                          {!soldOut && (
                            <span
                              className="absolute bottom-1.5 right-1.5 h-6 w-6 rounded-full text-white flex items-center justify-center shadow-sm"
                              style={{ backgroundColor: BORDO_ACTION }}
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </main>

        {/* Barra Fixa Inferior da Sacola */}
        {cartCount > 0 && (
          <div
            className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[480px] z-30 p-3 border-t border-white/15"
            style={{ backgroundColor: BORDO_DEEP }}
          >
            <button
              type="button"
              onClick={() => {
                setCheckoutStep('bag');
                setCartOpen(true);
              }}
              className="w-full rounded-xl px-4 py-3.5 bg-white text-[#3D0D1B] flex items-center justify-between text-sm font-extrabold cursor-pointer hover:bg-[#F7F5F2]"
            >
              <span className="inline-flex items-center gap-2">
                <ShoppingBag className="h-4 w-4 text-[#5B1728]" />
                <span>Ver sacola</span>
                <span className="rounded-md bg-[#F4ECEE] text-[#5B1728] px-1.5 py-0.5 text-xs tabular-nums">
                  {cartCount}
                </span>
              </span>
              <span className="tabular-nums font-extrabold text-[#5B1728]">
                {formatBRL(calcPreview?.totalCents ?? cartLocalSubtotal)}
              </span>
            </button>
          </div>
        )}

        {/* Sheet de Customização do Produto */}
        {selectedProd && (
          <div
            className="fixed inset-0 z-50 bg-black/50 flex justify-center items-end sm:items-center"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSelectedProd(null);
            }}
          >
            <div className="w-full max-w-[480px] bg-white text-[#252525] sm:rounded-2xl rounded-t-2xl max-h-[92vh] flex flex-col overflow-hidden animate-fade-up">
              <div className="relative h-52 w-full bg-[#F7F5F2] shrink-0">
                <img
                  src={resolveProductImage(selectedProd.name, selectedProd.image_url)}
                  alt={selectedProd.name}
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => setSelectedProd(null)}
                  className="absolute top-3 right-3 h-9 w-9 rounded-full bg-white/95 text-[#252525] flex items-center justify-center shadow-sm cursor-pointer"
                  aria-label="Fechar"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="p-4 overflow-y-auto space-y-5 flex-1">
                <div>
                  <h2 className="text-lg font-extrabold text-[#252525]">{selectedProd.name}</h2>
                  {selectedProd.description && (
                    <p className="mt-1 text-xs text-[#6B6B6B] leading-relaxed">
                      {selectedProd.description}
                    </p>
                  )}
                  <p className="mt-2 text-base font-extrabold tabular-nums text-[#5B1728]">
                    {formatBRL(selectedProd.price_cents)}
                  </p>
                </div>

                {selectedProd.variants?.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#6B6B6B]">
                      Escolha uma opção
                    </p>
                    <div className="divide-y divide-[#F1EFEA] border border-[#EFECE6] rounded-xl">
                      {selectedProd.variants.map((v: any) => (
                        <label
                          key={v.id}
                          className="flex items-center justify-between p-3 text-sm cursor-pointer"
                        >
                          <span className="font-medium text-[#252525]">{v.name}</span>
                          <span className="flex items-center gap-3">
                            <span className="tabular-nums text-xs font-bold">
                              {formatBRL(v.price_cents)}
                            </span>
                            <input
                              type="radio"
                              name="variant"
                              checked={variantId === v.id}
                              onChange={() => setVariantId(v.id)}
                              className="accent-[#5B1728]"
                            />
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {(selectedProd.modifier_groups || []).map((grp: any) => (
                  <div key={grp.id} className="space-y-2">
                    <div className="flex items-center justify-between bg-[#F7F5F2] px-3 py-2 rounded-lg">
                      <div>
                        <p className="text-xs font-bold text-[#252525]">{grp.name}</p>
                        <p className="text-[11px] text-[#6B6B6B]">Escolha até {grp.max_select}</p>
                      </div>
                      {grp.is_required && (
                        <span className="rounded bg-[#5B1728] text-white px-2 py-0.5 text-[10px] font-bold">
                          Obrigatório
                        </span>
                      )}
                    </div>
                    <div className="divide-y divide-[#F1EFEA]">
                      {grp.modifiers.map((m: any) => {
                        const checked = modifierIds.includes(m.id);
                        return (
                          <label
                            key={m.id}
                            className="flex items-center justify-between py-2.5 px-1 text-sm cursor-pointer"
                          >
                            <div>
                              <p className="font-medium text-[#252525]">{m.name}</p>
                              {m.price_cents > 0 && (
                                <p className="text-xs text-[#6B6B6B] tabular-nums">
                                  + {formatBRL(m.price_cents)}
                                </p>
                              )}
                            </div>
                            <input
                              type={grp.max_select === 1 ? 'radio' : 'checkbox'}
                              checked={checked}
                              onChange={() => toggleModifier(grp, m.id)}
                              className="h-4 w-4 accent-[#5B1728]"
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}

                <Field label="Alguma observação?">
                  <Input
                    value={itemNotes}
                    onChange={(e) => setItemNotes(e.target.value)}
                    placeholder="Ex: tirar cebola, maionese à parte..."
                  />
                </Field>
              </div>

              <div className="p-3.5 border-t border-[#EFECE6] bg-white flex items-center gap-3">
                <div className="inline-flex items-center border border-[#E5E3DF] rounded-xl">
                  <button
                    type="button"
                    onClick={() => setItemQty(Math.max(1, itemQty - 1))}
                    className="p-2.5 text-[#252525] cursor-pointer"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="px-3 text-sm font-bold tabular-nums">{itemQty}</span>
                  <button
                    type="button"
                    onClick={() => setItemQty(itemQty + 1)}
                    className="p-2.5 text-[#252525] cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={addSelectedToCart}
                  className="flex-1 rounded-xl px-4 py-3 bg-[#5B1728] hover:bg-[#3D0D1B] text-white text-sm font-bold flex items-center justify-between cursor-pointer"
                >
                  <span>Adicionar</span>
                  <span className="tabular-nums">{formatBRL(selectedUnitPriceCents * itemQty)}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Sheet da Sacola e Finalização */}
        {cartOpen && (
          <div
            className="fixed inset-0 z-50 bg-black/50 flex justify-center items-end sm:items-center"
            onClick={(e) => {
              if (e.target === e.currentTarget) setCartOpen(false);
            }}
          >
            <div className="w-full max-w-[480px] bg-white text-[#252525] sm:rounded-2xl rounded-t-2xl max-h-[92vh] flex flex-col overflow-hidden animate-fade-up">
              <div className="px-4 py-3.5 border-b border-[#EFECE6] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {checkoutStep === 'details' && (
                    <button
                      type="button"
                      onClick={() => setCheckoutStep('bag')}
                      className="p-1 rounded-lg hover:bg-[#F5F3F0] cursor-pointer"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                  )}
                  <h2 className="text-base font-extrabold text-[#252525]">
                    {checkoutStep === 'bag' ? 'Sua sacola' : 'Entrega e pagamento'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setCartOpen(false)}
                  className="p-1.5 rounded-lg text-[#6B6B6B] hover:bg-[#F5F3F0] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {cart.length === 0 ? (
                <div className="p-10 text-center text-sm text-[#6B6B6B]">Sua sacola está vazia.</div>
              ) : checkoutStep === 'bag' ? (
                <>
                  <div className="p-4 overflow-y-auto space-y-4 flex-1">
                    <div className="divide-y divide-[#F1EFEA]">
                      {cart.map((item) => (
                        <div key={item.key} className="py-3 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <img
                              src={resolveProductImage(item.productName, item.productImageUrl)}
                              alt={item.productName}
                              className="h-12 w-12 rounded-xl object-cover border border-[#EFECE6] shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-[#252525] truncate">
                                {item.quantity}x {item.productName}
                              </p>
                              {item.modifierNames.length > 0 && (
                                <p className="text-xs text-[#6B6B6B] truncate">
                                  + {item.modifierNames.join(', ')}
                                </p>
                              )}
                              {item.notes && (
                                <p className="text-xs italic text-[#6B6B6B] truncate">{item.notes}</p>
                              )}
                              <p className="text-xs font-bold tabular-nums mt-0.5 text-[#5B1728]">
                                {formatBRL(item.unitPriceCents * item.quantity)}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setCart((p) => p.filter((c) => c.key !== item.key))}
                            className="p-2 text-[#6B6B6B] hover:text-[#9B2226] cursor-pointer"
                            aria-label="Remover"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>

                    <Field label="Cupom de desconto">
                      <Input
                        value={couponCode}
                        onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                        placeholder="Digite seu cupom (opcional)"
                      />
                    </Field>

                    <div className="pt-3 border-t border-[#EFECE6] space-y-1.5 text-sm">
                      <div className="flex justify-between text-[#6B6B6B]">
                        <span>Subtotal</span>
                        <span className="tabular-nums">
                          {formatBRL(calcPreview?.subtotalCents ?? cartLocalSubtotal)}
                        </span>
                      </div>
                      {calcPreview?.deliveryFeeCents > 0 && (
                        <div className="flex justify-between text-[#6B6B6B]">
                          <span>Taxa de entrega</span>
                          <span className="tabular-nums">{formatBRL(calcPreview.deliveryFeeCents)}</span>
                        </div>
                      )}
                      {calcPreview?.discountCents > 0 && (
                        <div className="flex justify-between text-[#1F6E4A]">
                          <span>Desconto</span>
                          <span className="tabular-nums">-{formatBRL(calcPreview.discountCents)}</span>
                        </div>
                      )}
                      <div className="flex justify-between font-extrabold text-base pt-2 border-t border-[#EFECE6]">
                        <span>Total</span>
                        <span className="tabular-nums text-[#5B1728]">
                          {formatBRL(calcPreview?.totalCents ?? cartLocalSubtotal)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="p-3.5 border-t border-[#EFECE6] bg-white space-y-2">
                    <button
                      type="button"
                      onClick={() => setCheckoutStep('details')}
                      className="w-full rounded-xl py-3.5 bg-[#5B1728] hover:bg-[#3D0D1B] text-white text-sm font-bold cursor-pointer"
                    >
                      Continuar
                    </button>
                    <button
                      type="button"
                      onClick={() => setCartOpen(false)}
                      className="w-full py-2 text-xs font-bold text-[#6B6B6B] cursor-pointer"
                    >
                      Adicionar mais itens
                    </button>
                  </div>
                </>
              ) : (
                <form onSubmit={submitOrder} className="flex flex-col flex-1 overflow-hidden">
                  <div className="p-4 overflow-y-auto space-y-4 flex-1">
                    <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#F5F3F0]">
                      <button
                        type="button"
                        onClick={() => setFulfillmentType('delivery')}
                        className={`py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                          fulfillmentType === 'delivery'
                            ? 'bg-[#5B1728] text-white'
                            : 'text-[#6B6B6B]'
                        }`}
                      >
                        Entrega
                      </button>
                      <button
                        type="button"
                        onClick={() => setFulfillmentType('pickup')}
                        className={`py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                          fulfillmentType === 'pickup'
                            ? 'bg-[#5B1728] text-white'
                            : 'text-[#6B6B6B]'
                        }`}
                      >
                        Retirada na loja
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-3">
                      <Field label="Seu nome">
                        <Input required value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
                      </Field>
                      <Field label="WhatsApp / Telefone">
                        <Input
                          required
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          placeholder="(11) 99999-9999"
                        />
                      </Field>
                    </div>

                    {fulfillmentType === 'delivery' && (
                      <div className="space-y-3 pt-2 border-t border-[#EFECE6]">
                        <Field label="Bairro">
                          <Select required value={neighborhood} onChange={(e) => setNeighborhood(e.target.value)}>
                            <option value="">Selecione seu bairro</option>
                            {store.deliveryZones.map((z: any) => (
                              <option key={z.id} value={z.neighborhood}>
                                {z.neighborhood} ({formatBRL(z.fee_cents)})
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <div className="grid grid-cols-3 gap-2.5">
                          <div className="col-span-2">
                            <Field label="Rua / Avenida">
                              <Input required value={street} onChange={(e) => setStreet(e.target.value)} />
                            </Field>
                          </div>
                          <Field label="Número">
                            <Input required value={number} onChange={(e) => setNumber(e.target.value)} />
                          </Field>
                        </div>
                        <Field label="Complemento (opcional)">
                          <Input value={complement} onChange={(e) => setComplement(e.target.value)} />
                        </Field>
                      </div>
                    )}

                    <div className="space-y-3 pt-2 border-t border-[#EFECE6]">
                      <Field label="Pagamento na entrega / retirada">
                        <Select
                          value={paymentMethod}
                          onChange={(e) => setPaymentMethod(e.target.value as any)}
                        >
                          <option value="pix">Pix</option>
                          <option value="credit_card">Cartão de crédito</option>
                          <option value="debit_card">Cartão de débito</option>
                          <option value="cash">Dinheiro</option>
                        </Select>
                      </Field>

                      {paymentMethod === 'cash' && (
                        <Field label="Precisa de troco para quanto?">
                          <Input
                            value={changeFor}
                            onChange={(e) => setChangeFor(e.target.value)}
                            placeholder="Ex: 100,00"
                          />
                        </Field>
                      )}

                      <Field label="Observações (opcional)">
                        <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
                      </Field>

                      <label className="flex items-start gap-2 text-xs text-[#6B6B6B] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={marketingOptIn}
                          onChange={(e) => setMarketingOptIn(e.target.checked)}
                          className="mt-0.5 accent-[#5B1728]"
                        />
                        <span>Quero receber promoções e cupons deste restaurante no WhatsApp.</span>
                      </label>
                    </div>

                    {calcError && (
                      <div className="rounded-xl border border-[#F1CDCF] bg-[#FDEEEF] p-3 text-xs text-[#9B2226]">
                        {calcError}
                      </div>
                    )}
                  </div>

                  <div className="p-3.5 border-t border-[#EFECE6] bg-white space-y-2">
                    <button
                      type="submit"
                      disabled={submitting || Boolean(calcError)}
                      className="w-full rounded-xl py-3.5 px-4 bg-[#5B1728] hover:bg-[#3D0D1B] text-white text-sm font-bold flex items-center justify-between cursor-pointer disabled:opacity-50"
                    >
                      <span>{submitting ? 'Enviando pedido...' : 'Fazer pedido'}</span>
                      <span className="tabular-nums font-extrabold">
                        {formatBRL(calcPreview?.totalCents ?? cartLocalSubtotal)}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={submitting || Boolean(calcError)}
                      onClick={() => finalizeOrder(true)}
                      className="w-full rounded-xl py-2.5 px-4 border border-[#E5E3DF] bg-[#FAF9F7] hover:bg-[#EFECE6] text-[#252525] text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      Enviar pelo WhatsApp (também salva no sistema)
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function OrderTrackingPage() {
  const { restaurantSlug, trackingToken } = useParams();
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    const load = () => {
      apiFetch(`/api/v1/public/stores/${restaurantSlug}/orders/track/${trackingToken}`)
        .then(setData)
        .catch(() => undefined);
    };
    load();
    const id = setInterval(load, 8000);
    return () => clearInterval(id);
  }, [restaurantSlug, trackingToken]);

  if (!data) {
    return (
      <div className="min-h-screen bg-white flex justify-center">
        <div className="w-full max-w-[480px] min-h-screen bg-[#5B1728] flex items-center justify-center text-sm text-white/80">
          Localizando pedido...
        </div>
      </div>
    );
  }

  const order = data.order;
  const steps = [
    'confirmed',
    'preparing',
    'ready',
    ...(order.fulfillment_type === 'delivery' ? ['out_for_delivery', 'delivered'] : ['picked_up']),
  ];
  const curIdx = steps.indexOf(order.status);

  return (
    <div className="min-h-screen bg-white flex justify-center">
      <div className="w-full max-w-[480px] min-h-screen bg-[#5B1728] p-5 space-y-5 sm:border-x sm:border-[#E5E3DF] sm:shadow-[0_0_32px_rgba(91,23,40,0.12)]">
        <div className="bg-white text-[#252525] rounded-2xl p-5 space-y-5">
          <div className="flex items-start justify-between border-b border-[#EFECE6] pb-4">
            <div>
              <p className="text-xs font-bold text-[#6B6B6B]">{order.restaurant_name}</p>
              <h1 className="mt-0.5 text-2xl font-extrabold text-[#252525] tabular-nums">
                Pedido #{order.order_number}
              </h1>
            </div>
            <span className="rounded-full bg-[#F4ECEE] text-[#5B1728] px-3 py-1 text-xs font-bold">
              {ORDER_STATUS_LABELS[order.status] || order.status}
            </span>
          </div>

          <div className="flex items-center gap-2 text-sm font-medium text-[#1F6E4A]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>Pedido registrado no sistema do restaurante.</span>
          </div>

          {order.status !== 'cancelled' && (
            <div className="space-y-3 bg-[#FAF9F7] rounded-2xl p-4 border border-[#EFECE6]">
              {steps.map((st, idx) => (
                <div key={st} className="flex items-center gap-3 text-sm">
                  <span
                    className={`h-3 w-3 rounded-full ${
                      idx <= Math.max(0, curIdx) ? 'bg-[#5B1728]' : 'bg-[#DCD8D0]'
                    }`}
                  />
                  <span className={idx <= Math.max(0, curIdx) ? 'font-bold text-[#252525]' : 'text-[#6B6B6B]'}>
                    {ORDER_STATUS_LABELS[st]}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2.5 text-sm border-t border-[#EFECE6] pt-4">
            {data.items.map((i: any, idx: number) => (
              <div key={idx} className="flex items-center justify-between gap-3">
                <span className="font-medium text-[#252525]">
                  {i.quantity}x {i.product_name}
                </span>
                <span className="tabular-nums font-semibold">{formatBRL(i.line_total_cents)}</span>
              </div>
            ))}
            <div className="pt-3 border-t border-[#EFECE6] flex justify-between font-extrabold text-base">
              <span>Total ({PAYMENT_METHOD_LABELS[order.payment_method] || order.payment_method})</span>
              <span className="tabular-nums text-[#5B1728]">{formatBRL(order.total_cents)}</span>
            </div>
          </div>

          <Link
            to={`/${restaurantSlug}`}
            className="block w-full text-center rounded-xl bg-[#5B1728] py-3 text-sm font-bold text-white hover:bg-[#3D0D1B]"
          >
            Voltar ao cardápio
          </Link>
        </div>
      </div>
    </div>
  );
}
