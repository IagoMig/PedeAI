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
  Store,
  UtensilsCrossed,
  Tag,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL } from '../../../shared/utils';
import { ORDER_STATUS_LABELS, PAYMENT_METHOD_LABELS } from '../../../shared/constants';
import {
  RestaurantLogo,
  useToast,
  resolveProductImage,
} from '../../design-system';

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

const glassInputClass =
  'w-full rounded-xl bg-[#0D0A0C]/80 border border-[#F7EDDB]/12 px-3.5 py-2.5 text-sm text-[#F6F1EC] placeholder:text-[#8A7D81] focus:border-[#F7EDDB]/32 focus:outline-none transition-colors';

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

  // Sacola e Checkout (Delivery, Retirada e Consumo no Local)
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState<'bag' | 'details'>('bag');
  const [fulfillmentType, setFulfillmentType] = useState<'delivery' | 'pickup' | 'dine_in'>('delivery');
  const [tableNumber, setTableNumber] = useState('');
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
        const waitMs = Math.max(0, 280 - elapsed);
        setTimeout(() => {
          if (cancelled) return;
          setSplashFading(true);
          setTimeout(() => {
            if (!cancelled) setShowSplash(false);
          }, 200);
        }, waitMs);
      });

    return () => {
      cancelled = true;
    };
  }, [restaurantSlug]);

  function triggerCartPulse() {
    setCartPulse(true);
    setTimeout(() => setCartPulse(false), 280);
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
        (c) =>
          c.productId === p.id &&
          (c.variantId ?? null) === (defVar?.id ?? null) &&
          c.modifierIds.length === 0 &&
          !c.notes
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

  function updateCartItemQty(key: string, delta: number) {
    setCart((prev) =>
      prev
        .map((c) => (c.key === key ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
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

    const composedNotes =
      fulfillmentType === 'dine_in' && tableNumber.trim()
        ? `[Mesa ${tableNumber.trim()}]${notes.trim() ? ` ${notes.trim()}` : ''}`
        : notes.trim() || null;

    setSubmitting(true);
    try {
      const idempotencyKey = `store-${restaurantSlug}-${customerPhone.replace(/\D/g, '')}-${Date.now()}`;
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
          notes: composedNotes,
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
        const modeSummary =
          fulfillmentType === 'delivery'
            ? `Entrega: ${street}, ${number} - ${neighborhood}`
            : fulfillmentType === 'dine_in'
              ? `Consumo no local${tableNumber.trim() ? ` (Mesa ${tableNumber.trim()})` : ''}`
              : 'Retirada no estabelecimento';
        const waMsg =
          `Olá! Fiz o *Pedido #${res.order.order_number}* em *${store.restaurant.name}*:\n\n` +
          `${itemsText}\n\n` +
          `Total: *${formatBRL(res.order.total_cents)}*\n` +
          `${modeSummary}\n` +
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
      <div className="min-h-screen pedi-store-canvas flex flex-col items-center justify-center gap-4 px-8 text-[#F6F1EC]">
        <img src="/assets/brand/pedi-logo.png" alt="Pedi" className="h-12 w-auto object-contain" />
        <div className="w-36 h-1 rounded-full bg-[#F7EDDB]/12 overflow-hidden">
          <div className="h-full w-full bg-[#702C3B] animate-splash-bar" />
        </div>
        <p className="text-xs text-[#ACA0A4] tracking-wide">Abrindo cardápio...</p>
      </div>
    );
  }

  if (error || !store) {
    return (
      <div className="min-h-screen pedi-store-canvas text-[#F6F1EC] flex flex-col items-center justify-center gap-3 p-6 text-center">
        <div className="glass-panel p-8 max-w-sm w-full space-y-3">
          <h1 className="text-lg font-bold text-[#F7EDDB]">Loja não encontrada</h1>
          <p className="text-sm text-[#ACA0A4]">{error || 'Verifique o link informado.'}</p>
          <Link to="/" className="inline-block pt-2 text-sm font-semibold text-[#F7EDDB] underline">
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
    <div className="min-h-screen pedi-store-canvas text-[#F6F1EC] pb-28">
      {/* Splash Screen rápida */}
      {showSplash && (
        <div
          className={`fixed inset-0 z-50 bg-[#110E10] flex flex-col items-center justify-center gap-4 px-8 transition-opacity duration-200 pointer-events-none ${
            splashFading ? 'opacity-0' : 'opacity-100'
          }`}
        >
          <div className="animate-fade-up flex flex-col items-center gap-3">
            <RestaurantLogo logoUrl={rest.logo_url} name={rest.name} size="md" />
            <p className="text-base font-extrabold tracking-tight text-[#F7EDDB]">{rest.name}</p>
            <div className="w-32 h-1 rounded-full bg-[#F7EDDB]/12 overflow-hidden">
              <div className="h-full w-full bg-[#702C3B] animate-splash-bar" />
            </div>
          </div>
        </div>
      )}

      {/* Container responsivo: app fluido no mobile, vitrine sofisticada no desktop */}
      <div className="mx-auto max-w-5xl min-h-screen flex flex-col">
        {/* Banner Superior da Loja */}
        <div className="h-44 sm:h-56 w-full relative overflow-hidden bg-[#1B1216] sm:rounded-b-3xl border-b border-[#F7EDDB]/8">
          {rest.cover_url ? (
            <>
              <img
                src={rest.cover_url}
                alt={rest.name}
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-black/45" />
            </>
          ) : (
            <div className="h-full w-full bg-[#1C1115]" />
          )}

          <div className="absolute top-4 left-4 right-4 flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-[#110E10]/70 backdrop-blur-md border border-[#F7EDDB]/14 px-3 py-1.5">
              <img src="/assets/brand/pedi-logo.png" alt="Pedi" className="h-4 w-auto object-contain" />
            </div>
            <button
              type="button"
              onClick={() => setInfoOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#110E10]/70 backdrop-blur-md border border-[#F7EDDB]/14 px-3.5 py-1.5 text-xs font-semibold text-[#F7EDDB] hover:bg-[#110E10]/85 transition-colors cursor-pointer"
            >
              <Info className="h-3.5 w-3.5" /> Informações
            </button>
          </div>
        </div>

        {/* Card Principal em Expo Glass sobreposto ao Banner */}
        <div className="px-4 sm:px-6 -mt-12 relative z-10 animate-fade-up">
          <div className="glass-panel p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <RestaurantLogo logoUrl={rest.logo_url} name={rest.name} size="md" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h1 className="text-xl sm:text-2xl font-extrabold text-[#F7EDDB] tracking-tight leading-snug">
                      {rest.name}
                    </h1>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
                        rest.isOpenNow
                          ? 'bg-[#1F6E4A]/22 text-[#84E1B1] border-[#84E1B1]/25'
                          : 'bg-[#F7EDDB]/8 text-[#ACA0A4] border-[#F7EDDB]/12'
                      }`}
                    >
                      {rest.isOpenNow ? 'Aberto agora' : 'Fechado'}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-[#ACA0A4] mt-0.5 truncate">
                    {rest.establishment_type}
                    {rest.city ? ` · ${rest.city}` : ''}
                  </p>
                </div>
              </div>

              {/* Seletor rápido de modalidade: Delivery / Retirada / No local */}
              <div className="inline-grid grid-cols-3 gap-1 p-1 rounded-2xl bg-[#0D0A0C]/70 border border-[#F7EDDB]/10 shrink-0">
                {[
                  { id: 'delivery', label: 'Delivery', icon: Truck },
                  { id: 'pickup', label: 'Retirada', icon: Store },
                  { id: 'dine_in', label: 'No local', icon: UtensilsCrossed },
                ].map((m) => {
                  const Icon = m.icon;
                  const active = fulfillmentType === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setFulfillmentType(m.id as any)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? 'bg-[#6B1A30] text-[#F7EDDB] border border-[#F7EDDB]/20'
                          : 'text-[#ACA0A4] hover:text-[#F7EDDB] border border-transparent'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-3.5 border-t border-[#F7EDDB]/8 flex flex-wrap items-center justify-between gap-3 text-xs text-[#ACA0A4]">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#F6F1EC]">
                  <Clock className="h-3.5 w-3.5 text-[#E8C5B0]" />
                  {rest.prep_time_minutes}–{Number(rest.prep_time_minutes) + 15} min
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Truck className="h-3.5 w-3.5 text-[#E8C5B0]" />
                  {lowestFeeCents !== null
                    ? lowestFeeCents === 0
                      ? 'Entrega grátis'
                      : `Entrega a partir de ${formatBRL(lowestFeeCents)}`
                    : 'Retirada no local'}
                </span>
                {minOrderCents > 0 && <span>Pedido mín. {formatBRL(minOrderCents)}</span>}
              </div>

              {cartCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setCheckoutStep('bag');
                    setCartOpen(true);
                  }}
                  className="hidden sm:inline-flex items-center gap-2 rounded-xl bg-[#6B1A30] hover:bg-[#7E213A] border border-[#F7EDDB]/20 px-3.5 py-2 text-xs font-bold text-[#F7EDDB] transition-colors cursor-pointer"
                >
                  <ShoppingBag className="h-3.5 w-3.5" />
                  <span>Sacola ({cartCount})</span>
                  <span className="tabular-nums">{formatBRL(calcPreview?.totalCents ?? cartLocalSubtotal)}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Barra Sticky em Expo Glass de Busca e Categorias */}
        <div
          className="sticky top-0 z-20 mt-4 pt-3 pb-3 border-b border-[#F7EDDB]/8 backdrop-blur-xl"
          style={{ backgroundColor: 'rgba(17, 14, 16, 0.84)' }}
        >
          <div className="px-4 sm:px-6 space-y-3">
            <div className="relative">
              <Search className="h-4 w-4 text-[#8A7D81] absolute left-3.5 top-3" />
              <input
                className="w-full rounded-xl bg-[#1A1518]/90 border border-[#F7EDDB]/10 pl-10 pr-9 py-2.5 text-sm text-[#F6F1EC] placeholder:text-[#8A7D81] focus:border-[#F7EDDB]/28 focus:outline-none transition-colors"
                placeholder="Buscar prato, bebida ou ingrediente..."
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

            <div className="flex items-center gap-2 overflow-x-auto wine-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => scrollToCategory('all')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border transition-all cursor-pointer ${
                  activeCategory === 'all'
                    ? 'bg-[#6B1A30] border-[#F7EDDB]/25 text-[#F7EDDB]'
                    : 'bg-[#1A1518]/80 border-[#F7EDDB]/10 text-[#ACA0A4] hover:text-[#F7EDDB] hover:border-[#F7EDDB]/20'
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
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border transition-all cursor-pointer ${
                      active
                        ? 'bg-[#6B1A30] border-[#F7EDDB]/25 text-[#F7EDDB]'
                        : 'bg-[#1A1518]/80 border-[#F7EDDB]/10 text-[#ACA0A4] hover:text-[#F7EDDB] hover:border-[#F7EDDB]/20'
                    }`}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Destaques da Casa com Fotografia em Evidência */}
        {activeCategory === 'all' && !search.trim() && featuredProducts.length > 0 && (
          <section className="pt-6 pb-5 border-b border-[#F7EDDB]/8">
            <div className="px-4 sm:px-6 mb-3.5 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#E8C5B0]" />
              <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-[#F7EDDB]">
                Destaques da casa
              </h2>
            </div>
            <div className="flex gap-3.5 overflow-x-auto px-4 sm:px-6 pb-1 wine-scrollbar">
              {featuredProducts.map((p: any) => {
                const inBag = cartQtyByProduct.get(p.id) ?? 0;
                return (
                  <button
                    key={`feat-${p.id}`}
                    type="button"
                    onClick={() => openProduct(p)}
                    className="w-44 sm:w-52 shrink-0 text-left glass-card glass-interactive overflow-hidden active:scale-[0.985] cursor-pointer flex flex-col justify-between"
                  >
                    <div>
                      <div className="h-32 sm:h-36 w-full bg-[#181215] overflow-hidden relative">
                        <img
                          src={resolveProductImage(p.name, p.image_url)}
                          alt={p.name}
                          className="h-full w-full object-cover transition-transform duration-300 hover:scale-105"
                          loading="lazy"
                        />
                        {inBag > 0 && (
                          <span className="absolute top-2.5 right-2.5 h-6 min-w-6 px-1.5 rounded-full bg-[#6B1A30] border border-[#F7EDDB]/30 text-[#F7EDDB] text-[11px] font-bold flex items-center justify-center tabular-nums">
                            {inBag}
                          </span>
                        )}
                      </div>
                      <div className="p-3">
                        <p className="text-sm font-bold text-[#F6F1EC] line-clamp-2 leading-snug">
                          {p.name}
                        </p>
                      </div>
                    </div>
                    <div className="px-3 pb-3 flex items-center justify-between">
                      <p className="text-sm font-extrabold tabular-nums text-[#F7EDDB]">
                        {formatBRL(p.price_cents)}
                      </p>
                      <span className="h-6 w-6 rounded-full bg-[#6B1A30] border border-[#F7EDDB]/20 flex items-center justify-center text-[#F7EDDB]">
                        <Plus className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Categorias e Grade de Produtos (1 col mobile / 2 cols desktop) */}
        <main className="flex-1 px-4 sm:px-6 py-6 space-y-8">
          {groupedSections.length === 0 ? (
            <div className="glass-card py-14 px-6 text-center space-y-2">
              <p className="text-sm font-semibold text-[#F7EDDB]">Nenhum item encontrado.</p>
              <p className="text-xs text-[#ACA0A4]">Tente buscar por outro nome ou limpe o filtro.</p>
            </div>
          ) : (
            groupedSections.map((sec, secIdx) => (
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
                        style={{ animationDelay: `${Math.min(itemIdx * 24, 180)}ms` }}
                        className={`w-full text-left glass-card p-3.5 sm:p-4 flex items-stretch justify-between gap-4 animate-fade-up ${
                          soldOut
                            ? 'opacity-45 cursor-not-allowed'
                            : inBag > 0
                              ? 'border-[#F7EDDB]/28 glass-interactive active:scale-[0.99] cursor-pointer'
                              : 'glass-interactive active:scale-[0.99] cursor-pointer'
                        }`}
                      >
                        <div className="flex-1 min-w-0 flex flex-col justify-between">
                          <div>
                            <div className="flex items-center gap-2">
                              <h3 className="text-[15px] font-bold text-[#F6F1EC] leading-snug">
                                {p.name}
                              </h3>
                              {inBag > 0 && (
                                <span className="shrink-0 rounded-full bg-[#6B1A30] border border-[#F7EDDB]/25 px-2 py-0.5 text-[10px] font-bold text-[#F7EDDB] tabular-nums">
                                  {inBag}x
                                </span>
                              )}
                            </div>
                            {p.description && (
                              <p className="mt-1.5 text-xs text-[#ACA0A4] line-clamp-2 leading-relaxed">
                                {p.description}
                              </p>
                            )}
                          </div>

                          <div className="mt-3 flex items-center gap-2">
                            <p className="text-sm sm:text-[15px] font-extrabold tabular-nums text-[#F7EDDB]">
                              {soldOut ? 'Esgotado' : formatBRL(p.price_cents)}
                            </p>
                            {p.variants?.length > 1 && !soldOut && (
                              <span className="text-[10px] font-semibold text-[#E8C5B0] bg-[#6B1A30]/35 border border-[#F7EDDB]/12 px-2 py-0.5 rounded-full">
                                {p.variants.length} opções
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="relative h-24 w-24 sm:h-28 sm:w-28 rounded-2xl bg-[#181215] border border-[#F7EDDB]/10 shrink-0 overflow-hidden">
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
                              className="absolute bottom-2 right-2 h-8 w-8 rounded-full bg-[#6B1A30] hover:bg-[#82223C] text-[#F7EDDB] flex items-center justify-center border border-[#F7EDDB]/25 active:scale-95 transition-all cursor-pointer"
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
      </div>

      {/* Modal de Informações da Loja em Vidro Escuro */}
      {infoOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-md flex justify-center items-end sm:items-center p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInfoOpen(false);
          }}
        >
          <div className="w-full max-w-md glass-overlay sm:rounded-2xl rounded-t-3xl max-h-[85vh] overflow-y-auto p-6 space-y-5 animate-glass-pop text-[#F6F1EC]">
            <div className="flex items-center justify-between border-b border-[#F7EDDB]/10 pb-3.5">
              <h2 className="text-base font-extrabold text-[#F7EDDB]">{rest.name}</h2>
              <button
                type="button"
                onClick={() => setInfoOpen(false)}
                className="p-1.5 rounded-lg text-[#ACA0A4] hover:text-[#F7EDDB] hover:bg-[#F7EDDB]/10 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {rest.address_line && (
              <div className="flex items-start gap-2.5 text-xs text-[#ACA0A4]">
                <MapPin className="h-4 w-4 text-[#E8C5B0] shrink-0 mt-0.5" />
                <span>
                  {rest.address_line}
                  {rest.neighborhood ? `, ${rest.neighborhood}` : ''}
                  {rest.city ? ` — ${rest.city}` : ''}
                </span>
              </div>
            )}
            <div className="space-y-1 text-xs">
              <p className="font-bold text-[#F7EDDB] uppercase tracking-wider text-[11px]">
                Tempo estimado de preparo
              </p>
              <p className="text-[#ACA0A4]">
                {rest.prep_time_minutes} a {Number(rest.prep_time_minutes) + 15} minutos
              </p>
            </div>
            {store.deliveryZones?.length > 0 && (
              <div className="space-y-2 text-xs">
                <p className="font-bold text-[#F7EDDB] uppercase tracking-wider text-[11px]">
                  Bairros e taxas de entrega
                </p>
                <div className="divide-y divide-[#F7EDDB]/8 border border-[#F7EDDB]/10 rounded-xl bg-[#0D0A0C]/60">
                  {store.deliveryZones.slice(0, 12).map((z: any) => (
                    <div key={z.id} className="px-3.5 py-2.5 flex items-center justify-between">
                      <span className="text-[#F6F1EC]">{z.neighborhood}</span>
                      <span className="font-bold tabular-nums text-[#F7EDDB]">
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

      {/* Barra Flutuante Inferior em Expo Glass da Sacola */}
      {cartCount > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-xl z-30">
          <button
            type="button"
            onClick={() => {
              setCheckoutStep('bag');
              setCartOpen(true);
            }}
            className={`w-full rounded-2xl px-5 py-4 bg-[#6B1A30]/92 hover:bg-[#7D2039] backdrop-blur-xl border border-[#F7EDDB]/22 text-[#F7EDDB] flex items-center justify-between text-sm font-bold cursor-pointer active:scale-[0.99] transition-all shadow-[inset_0_1px_0_rgba(247,237,219,0.25),0_18px_40px_-12px_rgba(0,0,0,0.72)] ${
              cartPulse ? 'animate-cart-pop' : ''
            }`}
          >
            <span className="inline-flex items-center gap-3">
              <ShoppingBag className="h-4 w-4 text-[#F7EDDB]" />
              <span>Ver sacola</span>
              <span className="rounded-full bg-[#F7EDDB]/18 text-[#F7EDDB] px-2.5 py-0.5 text-xs font-bold tabular-nums">
                {cartCount}
              </span>
            </span>
            <span className="tabular-nums font-extrabold text-base text-[#F7EDDB]">
              {formatBRL(calcPreview?.totalCents ?? cartLocalSubtotal)}
            </span>
          </button>
        </div>
      )}

      {/* Sheet de Customização do Produto em Vidro Escuro */}
      {selectedProd && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-md flex justify-center items-end sm:items-center p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedProd(null);
          }}
        >
          <div className="w-full max-w-lg glass-overlay text-[#F6F1EC] sm:rounded-3xl rounded-t-3xl max-h-[92vh] flex flex-col overflow-hidden animate-glass-pop">
            <div className="relative h-60 sm:h-68 w-full bg-[#151012] flex items-center justify-center shrink-0 overflow-hidden">
              <img
                src={resolveProductImage(selectedProd.name, selectedProd.image_url)}
                alt={selectedProd.name}
                className="h-full w-full object-cover"
              />
              <button
                type="button"
                onClick={() => setSelectedProd(null)}
                className="absolute top-3.5 right-3.5 h-9 w-9 rounded-full bg-[#110E10]/75 backdrop-blur-md border border-[#F7EDDB]/18 text-[#F7EDDB] flex items-center justify-center hover:bg-[#110E10] cursor-pointer"
                aria-label="Fechar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              <div>
                <h2 className="text-xl font-extrabold text-[#F7EDDB]">{selectedProd.name}</h2>
                {selectedProd.description && (
                  <p className="mt-1.5 text-xs sm:text-sm text-[#ACA0A4] leading-relaxed">
                    {selectedProd.description}
                  </p>
                )}
                <p className="mt-2.5 text-lg font-extrabold tabular-nums text-[#F7EDDB]">
                  {formatBRL(selectedProd.price_cents)}
                </p>
              </div>

              {selectedProd.variants?.length > 0 && (
                <div className="space-y-2.5">
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#ACA0A4]">
                    Escolha uma opção
                  </p>
                  <div className="divide-y divide-[#F7EDDB]/8 border border-[#F7EDDB]/10 rounded-2xl bg-[#0D0A0C]/55">
                    {selectedProd.variants.map((v: any) => (
                      <label
                        key={v.id}
                        className="flex items-center justify-between p-3.5 text-sm cursor-pointer hover:bg-[#F7EDDB]/[0.04] transition-colors"
                      >
                        <span className="font-medium text-[#F6F1EC]">{v.name}</span>
                        <span className="flex items-center gap-3">
                          <span className="tabular-nums text-xs font-bold text-[#F7EDDB]">
                            {formatBRL(v.price_cents)}
                          </span>
                          <input
                            type="radio"
                            name="variant"
                            checked={variantId === v.id}
                            onChange={() => setVariantId(v.id)}
                            className="accent-[#702C3B] h-4 w-4"
                          />
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {(selectedProd.modifier_groups || []).map((grp: any) => (
                <div key={grp.id} className="space-y-2">
                  <div className="flex items-center justify-between bg-[#0D0A0C]/65 border border-[#F7EDDB]/8 px-3.5 py-2.5 rounded-xl">
                    <div>
                      <p className="text-xs font-bold text-[#F7EDDB]">{grp.name}</p>
                      <p className="text-[11px] text-[#ACA0A4]">Escolha até {grp.max_select}</p>
                    </div>
                    {grp.is_required && (
                      <span className="rounded-full bg-[#6B1A30] border border-[#F7EDDB]/20 text-[#F7EDDB] px-2.5 py-0.5 text-[10px] font-bold">
                        Obrigatório
                      </span>
                    )}
                  </div>
                  <div className="divide-y divide-[#F7EDDB]/8">
                    {grp.modifiers.map((m: any) => {
                      const checked = modifierIds.includes(m.id);
                      return (
                        <label
                          key={m.id}
                          className="flex items-center justify-between py-2.5 px-1.5 text-sm cursor-pointer hover:bg-[#F7EDDB]/[0.03] rounded-lg"
                        >
                          <div>
                            <p className="font-medium text-[#F6F1EC]">{m.name}</p>
                            {m.price_cents > 0 && (
                              <p className="text-xs text-[#E8C5B0] tabular-nums">
                                + {formatBRL(m.price_cents)}
                              </p>
                            )}
                          </div>
                          <input
                            type={grp.max_select === 1 ? 'radio' : 'checkbox'}
                            checked={checked}
                            onChange={() => toggleModifier(grp, m.id)}
                            className="h-4 w-4 accent-[#702C3B]"
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}

              <label className="block space-y-1.5">
                <span className="block text-xs font-semibold text-[#F7EDDB]/85">Alguma observação?</span>
                <input
                  className={glassInputClass}
                  value={itemNotes}
                  onChange={(e) => setItemNotes(e.target.value)}
                  placeholder="Ex: tirar cebola, molho à parte..."
                />
              </label>
            </div>

            <div className="p-4 border-t border-[#F7EDDB]/10 bg-[#140F11]/90 flex items-center gap-3">
              <div className="inline-flex items-center border border-[#F7EDDB]/14 bg-[#0D0A0C]/70 rounded-xl">
                <button
                  type="button"
                  onClick={() => setItemQty(Math.max(1, itemQty - 1))}
                  className="p-2.5 text-[#F7EDDB] hover:bg-[#F7EDDB]/10 rounded-l-xl cursor-pointer"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="px-3.5 text-sm font-bold tabular-nums text-[#F7EDDB]">{itemQty}</span>
                <button
                  type="button"
                  onClick={() => setItemQty(itemQty + 1)}
                  className="p-2.5 text-[#F7EDDB] hover:bg-[#F7EDDB]/10 rounded-r-xl cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={addSelectedToCart}
                className="flex-1 rounded-xl px-4 py-3 bg-[#6B1A30] hover:bg-[#7D2039] border border-[#F7EDDB]/20 text-[#F7EDDB] text-sm font-bold flex items-center justify-between cursor-pointer transition-colors"
              >
                <span>Adicionar</span>
                <span className="tabular-nums">{formatBRL(selectedUnitPriceCents * itemQty)}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sheet da Sacola e Finalização em Vidro Escuro */}
      {cartOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-md flex justify-center items-end sm:items-center p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCartOpen(false);
          }}
        >
          <div className="w-full max-w-lg glass-overlay text-[#F6F1EC] sm:rounded-3xl rounded-t-3xl max-h-[92vh] flex flex-col overflow-hidden animate-glass-pop">
            <div className="px-5 py-4 border-b border-[#F7EDDB]/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                {checkoutStep === 'details' && (
                  <button
                    type="button"
                    onClick={() => setCheckoutStep('bag')}
                    className="p-1 rounded-lg text-[#F7EDDB] hover:bg-[#F7EDDB]/10 cursor-pointer"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                )}
                <h2 className="text-base font-extrabold text-[#F7EDDB]">
                  {checkoutStep === 'bag' ? 'Sua sacola' : 'Finalizar pedido'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="p-1.5 rounded-lg text-[#ACA0A4] hover:text-[#F7EDDB] hover:bg-[#F7EDDB]/10 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {cart.length === 0 ? (
              <div className="p-12 text-center text-sm text-[#ACA0A4]">Sua sacola está vazia.</div>
            ) : checkoutStep === 'bag' ? (
              <>
                <div className="p-5 overflow-y-auto space-y-5 flex-1">
                  <div className="divide-y divide-[#F7EDDB]/8">
                    {cart.map((item) => (
                      <div key={item.key} className="py-3.5 first:pt-0 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={resolveProductImage(item.productName, item.productImageUrl)}
                            alt={item.productName}
                            className="h-12 w-12 rounded-xl object-cover border border-[#F7EDDB]/12 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[#F6F1EC] truncate">
                              {item.productName}
                            </p>
                            {item.modifierNames.length > 0 && (
                              <p className="text-xs text-[#ACA0A4] truncate">
                                + {item.modifierNames.join(', ')}
                              </p>
                            )}
                            {item.notes && (
                              <p className="text-xs italic text-[#F5CA82] truncate">{item.notes}</p>
                            )}
                            <p className="text-xs font-bold tabular-nums mt-0.5 text-[#F7EDDB]">
                              {formatBRL(item.unitPriceCents * item.quantity)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <div className="inline-flex items-center rounded-xl border border-[#F7EDDB]/12 bg-[#0D0A0C]/70">
                            <button
                              type="button"
                              onClick={() => updateCartItemQty(item.key, -1)}
                              className="p-1.5 text-[#ACA0A4] hover:text-[#F7EDDB] cursor-pointer"
                              aria-label="Diminuir"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="px-2 text-xs font-bold tabular-nums text-[#F7EDDB]">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartItemQty(item.key, 1)}
                              className="p-1.5 text-[#F7EDDB] hover:bg-[#F7EDDB]/10 rounded-r-xl cursor-pointer"
                              aria-label="Aumentar"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => setCart((p) => p.filter((c) => c.key !== item.key))}
                            className="p-1.5 text-[#ACA0A4] hover:text-[#F59AA0] cursor-pointer"
                            aria-label="Remover"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <label className="block space-y-1.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F7EDDB]/85">
                      <Tag className="h-3.5 w-3.5 text-[#E8C5B0]" /> Cupom de desconto
                    </span>
                    <input
                      className={glassInputClass}
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                      placeholder="Digite seu cupom (opcional)"
                    />
                  </label>

                  <div className="pt-4 border-t border-[#F7EDDB]/10 space-y-2 text-sm">
                    <div className="flex justify-between text-[#ACA0A4]">
                      <span>Subtotal</span>
                      <span className="tabular-nums text-[#F6F1EC]">
                        {formatBRL(calcPreview?.subtotalCents ?? cartLocalSubtotal)}
                      </span>
                    </div>
                    {calcPreview?.deliveryFeeCents > 0 && (
                      <div className="flex justify-between text-[#ACA0A4]">
                        <span>Taxa de entrega</span>
                        <span className="tabular-nums text-[#F6F1EC]">
                          {formatBRL(calcPreview.deliveryFeeCents)}
                        </span>
                      </div>
                    )}
                    {calcPreview?.discountCents > 0 && (
                      <div className="flex justify-between text-[#84E1B1]">
                        <span>Desconto</span>
                        <span className="tabular-nums">-{formatBRL(calcPreview.discountCents)}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-extrabold text-base pt-2.5 border-t border-[#F7EDDB]/10">
                      <span className="text-[#F7EDDB]">Total</span>
                      <span className="tabular-nums text-[#F7EDDB]">
                        {formatBRL(calcPreview?.totalCents ?? cartLocalSubtotal)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="p-4 border-t border-[#F7EDDB]/10 bg-[#140F11]/90 space-y-2">
                  <button
                    type="button"
                    onClick={() => setCheckoutStep('details')}
                    className="w-full rounded-xl py-3.5 bg-[#6B1A30] hover:bg-[#7D2039] border border-[#F7EDDB]/20 text-[#F7EDDB] text-sm font-bold cursor-pointer transition-colors"
                  >
                    Continuar para entrega e pagamento
                  </button>
                  <button
                    type="button"
                    onClick={() => setCartOpen(false)}
                    className="w-full py-2 text-xs font-semibold text-[#ACA0A4] hover:text-[#F7EDDB] cursor-pointer"
                  >
                    Adicionar mais itens
                  </button>
                </div>
              </>
            ) : (
              <form onSubmit={submitOrder} className="flex flex-col flex-1 overflow-hidden">
                <div className="p-5 overflow-y-auto space-y-4 flex-1">
                  {/* Modalidade: Delivery / Retirada / No local */}
                  <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#0D0A0C]/75 border border-[#F7EDDB]/10">
                    {[
                      { id: 'delivery', label: 'Delivery' },
                      { id: 'pickup', label: 'Retirada' },
                      { id: 'dine_in', label: 'No local' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setFulfillmentType(opt.id as any)}
                        className={`py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                          fulfillmentType === opt.id
                            ? 'bg-[#6B1A30] text-[#F7EDDB] border border-[#F7EDDB]/20'
                            : 'text-[#ACA0A4] hover:text-[#F7EDDB]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 gap-3">
                    <label className="block space-y-1.5">
                      <span className="block text-xs font-semibold text-[#F7EDDB]/85">Seu nome</span>
                      <input
                        required
                        className={glassInputClass}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="block text-xs font-semibold text-[#F7EDDB]/85">WhatsApp / Telefone</span>
                      <input
                        required
                        className={glassInputClass}
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="(11) 99999-9999"
                      />
                    </label>
                  </div>

                  {fulfillmentType === 'dine_in' && (
                    <div className="pt-2 border-t border-[#F7EDDB]/8">
                      <label className="block space-y-1.5">
                        <span className="block text-xs font-semibold text-[#F7EDDB]/85">
                          Número da mesa (opcional)
                        </span>
                        <input
                          className={glassInputClass}
                          value={tableNumber}
                          onChange={(e) => setTableNumber(e.target.value)}
                          placeholder="Ex: Mesa 04"
                        />
                      </label>
                    </div>
                  )}

                  {fulfillmentType === 'delivery' && (
                    <div className="space-y-3 pt-2 border-t border-[#F7EDDB]/8">
                      <label className="block space-y-1.5">
                        <span className="block text-xs font-semibold text-[#F7EDDB]/85">Bairro</span>
                        <select
                          required
                          className={glassInputClass}
                          value={neighborhood}
                          onChange={(e) => setNeighborhood(e.target.value)}
                        >
                          <option value="" className="bg-[#1A1014]">Selecione seu bairro</option>
                          {store.deliveryZones.map((z: any) => (
                            <option key={z.id} value={z.neighborhood} className="bg-[#1A1014]">
                              {z.neighborhood} ({z.fee_cents === 0 ? 'Grátis' : formatBRL(z.fee_cents)})
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="grid grid-cols-3 gap-2.5">
                        <label className="col-span-2 block space-y-1.5">
                          <span className="block text-xs font-semibold text-[#F7EDDB]/85">Rua / Avenida</span>
                          <input
                            required
                            className={glassInputClass}
                            value={street}
                            onChange={(e) => setStreet(e.target.value)}
                          />
                        </label>
                        <label className="block space-y-1.5">
                          <span className="block text-xs font-semibold text-[#F7EDDB]/85">Número</span>
                          <input
                            required
                            className={glassInputClass}
                            value={number}
                            onChange={(e) => setNumber(e.target.value)}
                          />
                        </label>
                      </div>
                      <label className="block space-y-1.5">
                        <span className="block text-xs font-semibold text-[#F7EDDB]/85">Complemento (opcional)</span>
                        <input
                          className={glassInputClass}
                          value={complement}
                          onChange={(e) => setComplement(e.target.value)}
                        />
                      </label>
                    </div>
                  )}

                  <div className="space-y-3 pt-2 border-t border-[#F7EDDB]/8">
                    <label className="block space-y-1.5">
                      <span className="block text-xs font-semibold text-[#F7EDDB]/85">
                        Forma de pagamento
                      </span>
                      <select
                        className={glassInputClass}
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value as any)}
                      >
                        <option value="pix" className="bg-[#1A1014]">Pix</option>
                        <option value="credit_card" className="bg-[#1A1014]">Cartão de crédito</option>
                        <option value="debit_card" className="bg-[#1A1014]">Cartão de débito</option>
                        <option value="cash" className="bg-[#1A1014]">Dinheiro</option>
                      </select>
                    </label>

                    {paymentMethod === 'cash' && (
                      <label className="block space-y-1.5">
                        <span className="block text-xs font-semibold text-[#F7EDDB]/85">
                          Precisa de troco para quanto?
                        </span>
                        <input
                          className={glassInputClass}
                          value={changeFor}
                          onChange={(e) => setChangeFor(e.target.value)}
                          placeholder="Ex: 100,00"
                        />
                      </label>
                    )}

                    <label className="block space-y-1.5">
                      <span className="block text-xs font-semibold text-[#F7EDDB]/85">
                        Observações do pedido (opcional)
                      </span>
                      <textarea
                        className={`${glassInputClass} min-h-[76px]`}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                      />
                    </label>

                    <label className="flex items-start gap-2 text-xs text-[#ACA0A4] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={marketingOptIn}
                        onChange={(e) => setMarketingOptIn(e.target.checked)}
                        className="mt-0.5 accent-[#702C3B]"
                      />
                      <span>Quero receber promoções e cupons deste restaurante no WhatsApp.</span>
                    </label>
                  </div>

                  {calcError && (
                    <div className="rounded-xl border border-[#F59AA0]/30 bg-[#9B2226]/22 p-3 text-xs text-[#F59AA0]">
                      {calcError}
                    </div>
                  )}
                </div>

                <div className="p-4 border-t border-[#F7EDDB]/10 bg-[#140F11]/90 space-y-2">
                  <button
                    type="submit"
                    disabled={submitting || Boolean(calcError)}
                    className="w-full rounded-xl py-3.5 px-4 bg-[#6B1A30] hover:bg-[#7D2039] border border-[#F7EDDB]/20 text-[#F7EDDB] text-sm font-bold flex items-center justify-between cursor-pointer disabled:opacity-50 transition-colors"
                  >
                    <span>{submitting ? 'Enviando pedido...' : 'Confirmar pedido'}</span>
                    <span className="tabular-nums font-extrabold">
                      {formatBRL(calcPreview?.totalCents ?? cartLocalSubtotal)}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={submitting || Boolean(calcError)}
                    onClick={() => finalizeOrder(true)}
                    className="w-full rounded-xl py-2.5 px-4 border border-[#F7EDDB]/12 bg-[#F7EDDB]/[0.06] hover:bg-[#F7EDDB]/[0.12] text-[#F7EDDB] text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors"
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
      <div className="min-h-screen pedi-store-canvas flex items-center justify-center text-sm text-[#ACA0A4]">
        Localizando pedido...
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
    <div className="min-h-screen pedi-store-canvas text-[#F6F1EC] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md glass-panel p-6 space-y-6 animate-fade-up">
        <div className="flex items-start justify-between border-b border-[#F7EDDB]/10 pb-4">
          <div>
            <p className="text-xs font-semibold text-[#ACA0A4]">{order.restaurant_name}</p>
            <h1 className="mt-1 text-2xl font-extrabold text-[#F7EDDB] tabular-nums">
              Pedido #{order.order_number}
            </h1>
          </div>
          <span className="rounded-full bg-[#6B1A30] border border-[#F7EDDB]/20 text-[#F7EDDB] px-3 py-1 text-xs font-bold">
            {ORDER_STATUS_LABELS[order.status] || order.status}
          </span>
        </div>

        <div className="flex items-center gap-2.5 text-sm font-medium text-[#84E1B1]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>Pedido registrado no sistema do restaurante.</span>
        </div>

        {order.status !== 'cancelled' && (
          <div className="space-y-3.5 glass-inset p-4">
            {steps.map((st, idx) => {
              const reached = idx <= Math.max(0, curIdx);
              return (
                <div key={st} className="flex items-center gap-3 text-sm">
                  <span
                    className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                      reached ? 'bg-[#F7EDDB]' : 'bg-[#F7EDDB]/20'
                    }`}
                  />
                  <span className={reached ? 'font-bold text-[#F7EDDB]' : 'text-[#ACA0A4]'}>
                    {ORDER_STATUS_LABELS[st]}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        <div className="space-y-2.5 text-sm border-t border-[#F7EDDB]/10 pt-4">
          {data.items.map((i: any, idx: number) => (
            <div key={idx} className="flex items-center justify-between gap-3">
              <span className="font-medium text-[#F6F1EC]">
                <span className="text-[#E8C5B0] font-bold tabular-nums">{i.quantity}x</span> {i.product_name}
              </span>
              <span className="tabular-nums font-semibold text-[#F7EDDB]">
                {formatBRL(i.line_total_cents)}
              </span>
            </div>
          ))}
          <div className="pt-3 border-t border-[#F7EDDB]/10 flex justify-between font-extrabold text-base">
            <span className="text-[#F6F1EC]">
              Total ({PAYMENT_METHOD_LABELS[order.payment_method] || order.payment_method})
            </span>
            <span className="tabular-nums text-[#F7EDDB]">{formatBRL(order.total_cents)}</span>
          </div>
        </div>

        <Link
          to={`/${restaurantSlug}`}
          className="block w-full text-center rounded-xl bg-[#6B1A30] hover:bg-[#7D2039] border border-[#F7EDDB]/20 py-3 text-sm font-bold text-[#F7EDDB] transition-colors"
        >
          Voltar ao cardápio
        </Link>
      </div>
    </div>
  );
}
