import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Search,
  ShoppingBag,
  Plus,
  Minus,
  Clock,
  CheckCircle2,
  Trash2,
  X,
  ChevronLeft,
  Info,
  MapPin,
  Sparkles,
  Truck,
} from 'lucide-react';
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

const STORE_OUTER_BG = '#220810';
const STORE_CANVAS = '#340B17';
const STORE_CARD = '#461221';
const STORE_CARD_HOVER = '#521628';
const BORDO_ACTION = '#702C3B';
const BORDO_DEEP = '#260811';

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

  const cacheKey = `pedeai_store_cache_v1:${restaurantSlug}`;
  const [store, setStore] = useState<any>(() => {
    try {
      const raw = localStorage.getItem(cacheKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(!store);
  const [showSplash, setShowSplash] = useState(true);
  const [splashFading, setSplashFading] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [cartPulse, setCartPulse] = useState(false);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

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
    let cancelled = false;
    const startedAt = Date.now();

    if (store?.deliveryZones?.[0]?.neighborhood && !neighborhood) {
      setNeighborhood(store.deliveryZones[0].neighborhood);
    }

    apiFetch(`/api/v1/public/stores/${restaurantSlug}`)
      .then((d) => {
        if (cancelled) return;
        setStore(d);
        try {
          localStorage.setItem(cacheKey, JSON.stringify(d));
        } catch {
          // ignore storage quota
        }
        if (d.deliveryZones?.[0]?.neighborhood) {
          setNeighborhood((prev) => prev || d.deliveryZones[0].neighborhood);
        }
      })
      .catch((e) => {
        if (!cancelled && !store) setError(e.message);
      })
      .finally(() => {
        if (cancelled) return;
        setLoading(false);
        const elapsed = Date.now() - startedAt;
        const waitMs = Math.max(0, 320 - elapsed);
        setTimeout(() => {
          if (cancelled) return;
          setSplashFading(true);
          setTimeout(() => {
            if (!cancelled) setShowSplash(false);
          }, 220);
        }, waitMs);
      });

    return () => {
      cancelled = true;
    };
  }, [restaurantSlug]);

  // Pulse tátil na barra da sacola quando um item é adicionado
  function triggerCartPulse() {
    setCartPulse(true);
    setTimeout(() => setCartPulse(false), 300);
  }

  function hasRequiredOptions(p: any): boolean {
    if (p.variants && p.variants.length > 1) return true;
    return (p.modifier_groups || []).some((g: any) => g.is_required || Number(g.min_select || 0) > 0);
  }

  function quickAddProduct(e: React.MouseEvent, p: any) {
    e.stopPropagation();
    if (p.availability_status === 'sold_out') return;
    if (hasRequiredOptions(p)) {
      openProduct(p);
      return;
    }
    const defVar = p.variants?.find((v: any) => v.is_default) ?? p.variants?.[0] ?? null;
    const unitPriceCents = defVar ? defVar.price_cents : p.price_cents;
    setCart((prev) => {
      const idx = prev.findIndex(
        (c) => c.productId === p.id && (c.variantId ?? null) === (defVar?.id ?? null) && c.modifierIds.length === 0 && !c.notes
      );
      if (idx >= 0) {
        return prev.map((c, i) => (i === idx ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [
        ...prev,
        {
          key: `${p.id}:${defVar?.id || ''}::${Date.now()}`,
          productId: p.id,
          productName: p.name,
          productImageUrl: p.image_url,
          variantId: defVar?.id ?? null,
          variantName: defVar?.name ?? null,
          modifierIds: [],
          modifierNames: [],
          unitPriceCents,
          quantity: 1,
        },
      ];
    });
    triggerCartPulse();
    toast(`${p.name} adicionado à sacola.`, 'success');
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
          deliveryAddress:
            fulfillmentType === 'delivery'
              ? {
                  street: street.trim() || null,
                  number: number.trim() || null,
                  neighborhood: neighborhood || null,
                }
              : null,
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
  }, [cart, fulfillmentType, neighborhood, street, number, couponCode, customerPhone, restaurantSlug, store]);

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
    triggerCartPulse();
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
  const cartQtyByProduct = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cart) {
      map.set(item.productId, (map.get(item.productId) ?? 0) + item.quantity);
    }
    return map;
  }, [cart]);

  if (loading && !store) {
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
            <div className="h-full w-full bg-white/80 animate-splash-bar" />
          </div>
          <p className="text-xs text-white/65 tracking-wide">Abrindo cardápio...</p>
        </div>
      </div>
    );
  }

  if (error || !store) {
    return (
      <div className="min-h-screen flex justify-center" style={{ backgroundColor: STORE_OUTER_BG }}>
        <div
          className="w-full max-w-[480px] min-h-screen text-white flex flex-col items-center justify-center gap-3 p-6 text-center"
          style={{ backgroundColor: STORE_CANVAS }}
        >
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
    <div className="min-h-screen flex justify-center" style={{ backgroundColor: STORE_OUTER_BG }}>
      {/* Splash Screen rápida e fluida (não bloqueia carregamento) */}
      {showSplash && (
        <div
          className={`fixed inset-0 z-50 flex justify-center transition-opacity duration-200 pointer-events-none ${
            splashFading ? 'opacity-0' : 'opacity-100'
          }`}
          style={{ backgroundColor: STORE_OUTER_BG }}
        >
          <div
            className="w-full max-w-[480px] min-h-screen flex flex-col items-center justify-center gap-4 px-8 text-white"
            style={{ backgroundColor: BORDO_DEEP }}
          >
            <div className="animate-fade-up flex flex-col items-center gap-3">
              <RestaurantLogo logoUrl={rest.logo_url} name={rest.name} size="md" />
              <p className="text-base font-extrabold tracking-tight text-white">{rest.name}</p>
              <div className="w-32 h-1 rounded-full bg-white/15 overflow-hidden">
                <div className="h-full w-full bg-[#C46B80] animate-splash-bar" />
              </div>
            </div>
          </div>
        </div>
      )}

      <div
        className="w-full max-w-[480px] min-h-screen text-white flex flex-col relative pb-28 sm:border-x sm:border-white/10"
        style={{ backgroundColor: STORE_CANVAS }}
      >
        {/* Banner Superior da Loja */}
        <div
          className="h-40 sm:h-44 w-full relative overflow-hidden shrink-0"
          style={{ backgroundColor: BORDO_DEEP }}
        >
          {rest.cover_url && (
            <>
              <img
                src={rest.cover_url}
                alt={rest.name}
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-black/30" />
            </>
          )}
          <button
            type="button"
            onClick={() => setInfoOpen(true)}
            className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-[#260811]/80 backdrop-blur-md border border-white/15 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#340B17] transition-colors cursor-pointer"
          >
            <Info className="h-3.5 w-3.5" /> Informações
          </button>
        </div>

        {/* Card Principal da Loja — Tom Bordô harmonizado (sem contraste branco agressivo) */}
        <div className="px-4 -mt-10 relative z-10 animate-fade-up">
          <div
            className="rounded-2xl p-4 border border-white/14"
            style={{ backgroundColor: STORE_CARD }}
          >
            <div className="flex items-center gap-3.5">
              <RestaurantLogo logoUrl={rest.logo_url} name={rest.name} size="md" />

              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <h1 className="text-lg font-extrabold text-white leading-snug break-words">
                    {rest.name}
                  </h1>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold border ${
                      rest.isOpenNow
                        ? 'bg-[#153526] text-[#8CE2B5] border-[#265D43]'
                        : 'bg-white/10 text-white/75 border-white/15'
                    }`}
                  >
                    {rest.isOpenNow ? 'Aberto' : 'Fechado'}
                  </span>
                </div>
                <p className="text-xs text-[#DFC8CE] truncate mt-0.5">
                  {rest.establishment_type}
                  {rest.city ? ` · ${rest.city}` : ''}
                </p>
              </div>
            </div>

            <div className="mt-3.5 pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs text-[#DFC8CE]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                <Clock className="h-3.5 w-3.5 text-[#E39BAE]" />
                {rest.prep_time_minutes}–{Number(rest.prep_time_minutes) + 15} min
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Truck className="h-3.5 w-3.5 text-[#E39BAE]" />
                {lowestFeeCents !== null
                  ? lowestFeeCents === 0
                    ? 'Entrega grátis'
                    : `A partir de ${formatBRL(lowestFeeCents)}`
                  : 'Retirada no local'}
              </span>
              {minOrderCents > 0 && <span>Mín. {formatBRL(minOrderCents)}</span>}
            </div>
          </div>
        </div>

        {/* Barra Sticky Glassmórfica de Busca e Navegação por Categorias */}
        <div
          className="sticky top-0 z-20 pt-3 mt-3 border-b border-white/12 backdrop-blur-md"
          style={{ backgroundColor: 'rgba(52, 11, 23, 0.92)' }}
        >
          <div className="px-4 pb-2.5">
            <div className="relative">
              <Search className="h-4 w-4 text-white/55 absolute left-3.5 top-2.5" />
              <input
                className="w-full rounded-xl bg-[#461221] border border-white/14 pl-9 pr-8 py-2 text-sm text-white placeholder:text-white/55 focus:border-white/35 focus:outline-none transition-colors"
                placeholder="Buscar lanche, bebida ou ingrediente..."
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
          </div>

          <div className="flex items-center gap-2 px-4 pb-3 overflow-x-auto wine-scrollbar">
            <button
              type="button"
              onClick={() => scrollToCategory('all')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border transition-all cursor-pointer ${
                activeCategory === 'all'
                  ? 'bg-[#702C3B] border-white/30 text-white'
                  : 'bg-[#461221] border-white/10 text-white/75 hover:text-white hover:border-white/20'
              }`}
            >
              Todos
            </button>
            {store.categories.map((c: any) => {
              const active = activeCategory === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => scrollToCategory(c.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border transition-all cursor-pointer ${
                    active
                      ? 'bg-[#702C3B] border-white/30 text-white'
                      : 'bg-[#461221] border-white/10 text-white/75 hover:text-white hover:border-white/20'
                  }`}
                >
                  {c.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* Carrossel Horizontal "Mais Pedidos / Destaques" em tom bordô harmonizado */}
        {activeCategory === 'all' && !search.trim() && featuredProducts.length > 0 && (
          <section className="pt-5 pb-4 border-b border-white/10">
            <div className="px-4 mb-3 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#E39BAE]" />
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-white">
                Destaques da casa
              </h2>
            </div>
            <div className="flex gap-3 overflow-x-auto px-4 pb-1 wine-scrollbar">
              {featuredProducts.map((p: any) => {
                const inBag = cartQtyByProduct.get(p.id) ?? 0;
                return (
                  <button
                    key={`feat-${p.id}`}
                    type="button"
                    onClick={() => openProduct(p)}
                    className="w-38 shrink-0 text-left rounded-2xl overflow-hidden border border-white/12 hover:border-white/25 transition-all active:scale-[0.97] cursor-pointer flex flex-col justify-between"
                    style={{ backgroundColor: STORE_CARD }}
                  >
                    <div>
                      <div className="h-28 w-full bg-[#260811] overflow-hidden relative">
                        <img
                          src={resolveProductImage(p.name, p.image_url)}
                          alt={p.name}
                          className="h-full w-full object-cover"
                          loading="lazy"
                        />
                        {inBag > 0 && (
                          <span className="absolute top-2 right-2 h-6 min-w-6 px-1.5 rounded-full bg-[#702C3B] border border-white/30 text-white text-[11px] font-extrabold flex items-center justify-center tabular-nums">
                            {inBag}
                          </span>
                        )}
                      </div>
                      <div className="p-2.5">
                        <p className="text-xs font-bold text-white line-clamp-2 leading-snug">
                          {p.name}
                        </p>
                      </div>
                    </div>
                    <p className="px-2.5 pb-2.5 text-xs font-extrabold tabular-nums text-[#F4D0D8]">
                      {formatBRL(p.price_cents)}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Seções de Categorias com Separação Clara e Cards Bordô Harmonizados */}
        <main className="flex-1 px-4 py-5 space-y-7">
          {groupedSections.length === 0 ? (
            <div className="py-14 text-center space-y-2">
              <p className="text-sm font-semibold text-white/85">Nenhum item encontrado.</p>
              <p className="text-xs text-white/60">Tente buscar por outro nome ou limpe o filtro.</p>
            </div>
          ) : (
            groupedSections.map((sec, secIdx) => (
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
                    const soldOut = p.availability_status === 'sold_out';
                    const inBag = cartQtyByProduct.get(p.id) ?? 0;
                    return (
                      <div
                        key={p.id}
                        role="button"
                        tabIndex={soldOut ? -1 : 0}
                        onClick={() => !soldOut && openProduct(p)}
                        onKeyDown={(e) => {
                          if (!soldOut && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault();
                            openProduct(p);
                          }
                        }}
                        style={{
                          backgroundColor: STORE_CARD,
                          animationDelay: `${Math.min(itemIdx * 28, 220)}ms`,
                        }}
                        className={`w-full text-left rounded-2xl p-3.5 border transition-all duration-150 flex items-stretch justify-between gap-3.5 animate-fade-up ${
                          soldOut
                            ? 'opacity-50 border-white/8 cursor-not-allowed'
                            : inBag > 0
                              ? 'border-[#D98A9C]/60 hover:bg-[#521628] active:scale-[0.985] cursor-pointer'
                              : 'border-white/12 hover:border-white/24 hover:bg-[#521628] active:scale-[0.985] cursor-pointer'
                        }`}
                      >
                        <div className="flex-1 min-w-0 flex flex-col justify-between pr-1">
                          <div>
                            <div className="flex items-center gap-2">
                              <h3 className="text-[15px] font-bold text-white leading-snug">
                                {p.name}
                              </h3>
                              {inBag > 0 && (
                                <span className="shrink-0 rounded-full bg-[#702C3B] border border-white/25 px-2 py-0.5 text-[10px] font-extrabold text-white tabular-nums">
                                  {inBag}x
                                </span>
                              )}
                            </div>
                            {p.description && (
                              <p className="mt-1 text-xs text-[#DFC8CE] line-clamp-2 leading-relaxed">
                                {p.description}
                              </p>
                            )}
                          </div>

                          <div className="mt-2.5 flex items-center gap-2">
                            <p className="text-sm font-extrabold tabular-nums text-white">
                              {soldOut ? 'Esgotado' : formatBRL(p.price_cents)}
                            </p>
                            {p.variants?.length > 1 && !soldOut && (
                              <span className="text-[10px] font-semibold text-[#E39BAE] bg-white/8 px-2 py-0.5 rounded-full">
                                {p.variants.length} opções
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="relative h-24 w-24 rounded-xl bg-[#260811] border border-white/12 shrink-0 overflow-hidden">
                          <img
                            src={resolveProductImage(p.name, p.image_url)}
                            alt={p.name}
                            className="h-full w-full object-cover"
                            loading="lazy"
                          />
                          {!soldOut && (
                            <button
                              type="button"
                              onClick={(e) => quickAddProduct(e, p)}
                              aria-label={`Adicionar ${p.name}`}
                              className="absolute bottom-1.5 right-1.5 h-7 w-7 rounded-full text-white flex items-center justify-center border border-white/25 hover:scale-105 active:scale-95 transition-transform cursor-pointer"
                              style={{ backgroundColor: BORDO_ACTION }}
                            >
                              <Plus className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </main>

        {/* Modal de Informações da Loja */}
        {infoOpen && (
          <div
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex justify-center items-end sm:items-center"
            onClick={(e) => {
              if (e.target === e.currentTarget) setInfoOpen(false);
            }}
          >
            <div
              className="w-full max-w-[480px] text-white border border-white/15 sm:rounded-2xl rounded-t-2xl max-h-[85vh] overflow-y-auto p-5 space-y-4 animate-fade-up"
              style={{ backgroundColor: STORE_CANVAS }}
            >
              <div className="flex items-center justify-between border-b border-white/12 pb-3">
                <h2 className="text-base font-extrabold">{rest.name}</h2>
                <button
                  type="button"
                  onClick={() => setInfoOpen(false)}
                  className="p-1.5 rounded-lg text-white/75 hover:bg-white/10 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {rest.address_line && (
                <div className="flex items-start gap-2 text-xs text-[#DFC8CE]">
                  <MapPin className="h-4 w-4 text-[#E39BAE] shrink-0 mt-0.5" />
                  <span>
                    {rest.address_line}
                    {rest.neighborhood ? `, ${rest.neighborhood}` : ''}
                    {rest.city ? ` — ${rest.city}` : ''}
                  </span>
                </div>
              )}
              <div className="space-y-1.5 text-xs">
                <p className="font-bold text-white uppercase tracking-wider text-[11px]">
                  Tempo estimado de preparo
                </p>
                <p className="text-[#DFC8CE]">{rest.prep_time_minutes} a {Number(rest.prep_time_minutes) + 15} minutos</p>
              </div>
              {store.deliveryZones?.length > 0 && (
                <div className="space-y-1.5 text-xs">
                  <p className="font-bold text-white uppercase tracking-wider text-[11px]">
                    Bairros atendidos
                  </p>
                  <div className="divide-y divide-white/10 border border-white/12 rounded-xl bg-[#461221]">
                    {store.deliveryZones.slice(0, 10).map((z: any) => (
                      <div key={z.id} className="px-3 py-2 flex items-center justify-between">
                        <span>{z.neighborhood}</span>
                        <span className="font-bold tabular-nums text-[#F4D0D8]">
                          {z.fee_cents === 0 ? 'Grátis' : formatBRL(z.fee_cents)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Barra Fixa Inferior Glassmórfica da Sacola */}
        {cartCount > 0 && (
          <div
            className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[480px] z-30 p-3 border-t border-white/14 backdrop-blur-md"
            style={{ backgroundColor: 'rgba(38, 8, 17, 0.92)' }}
          >
            <button
              type="button"
              onClick={() => {
                setCheckoutStep('bag');
                setCartOpen(true);
              }}
              className={`w-full rounded-xl px-4 py-3.5 text-white border border-white/20 flex items-center justify-between text-sm font-extrabold cursor-pointer hover:brightness-110 active:scale-[0.985] transition-all ${
                cartPulse ? 'animate-cart-pop' : ''
              }`}
              style={{ backgroundColor: BORDO_ACTION }}
            >
              <span className="inline-flex items-center gap-2.5">
                <ShoppingBag className="h-4 w-4 text-white" />
                <span>Ver sacola</span>
                <span className="rounded-full bg-white/18 text-white px-2 py-0.5 text-xs tabular-nums">
                  {cartCount}
                </span>
              </span>
              <span className="tabular-nums font-extrabold text-white">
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
              <div className="relative h-64 sm:h-72 w-full bg-[#260811] flex items-center justify-center p-3 shrink-0">
                <img
                  src={resolveProductImage(selectedProd.name, selectedProd.image_url)}
                  alt={selectedProd.name}
                  className="max-h-full max-w-full object-contain rounded-xl"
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
