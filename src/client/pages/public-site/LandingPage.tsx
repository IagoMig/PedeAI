import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { PublicSiteLayout } from '../../layouts/PublicSiteLayout';
import { AreaTrendChart, BarMetricChart, Button, Reveal } from '../../design-system';
import { formatBRL } from '../../../shared/utils';
import { OFFICIAL_PLAN_CARDS } from '../app/SystemPages';

const DEMO_REVENUE_SERIES = [
  { label: 'Seg', value: 412000 },
  { label: 'Ter', value: 489000 },
  { label: 'Qua', value: 564000 },
  { label: 'Qui', value: 678000 },
  { label: 'Sex', value: 942000 },
  { label: 'Sáb', value: 1128000 },
  { label: 'Dom', value: 985000 },
];

const HERO_MENU_ITEMS = [
  {
    id: 'smash',
    category: 'Burgers',
    name: 'Duplo Smash Casa',
    desc: 'Dois blends de 90g na chapa, cheddar inglês derretido, picles artesanal e brioche tostado.',
    priceCents: 3890,
    img: '/assets/food/duplo-smash.jpg',
  },
  {
    id: 'fries',
    category: 'Acompanhamentos',
    name: 'Batata Rústica com Alecrim',
    desc: 'Corte artesanal crocante com flor de sal, alecrim fresco e aioli defumado da casa.',
    priceCents: 2390,
    img: '/assets/food/batata-rustica.jpg',
  },
  {
    id: 'pizza',
    category: 'Forno a Lenha',
    name: 'Margherita Napoletana',
    desc: 'Massa de longa fermentação, molho San Marzano, fior di latte e manjericão fresco.',
    priceCents: 6490,
    img: '/assets/food/pizza-artesanal.jpg',
  },
  {
    id: 'drink',
    category: 'Bebidas',
    name: 'Limonada Siciliana',
    desc: 'Limão siciliano espremido na hora, hortelã fresca e gelo cristalino.',
    priceCents: 1490,
    img: '/assets/food/limonada-siciliana.jpg',
  },
];

const DEMO_ORDERS = [
  {
    number: 208,
    modality: 'Delivery · Centro',
    channel: 'Loja online',
    elapsed: '6 min',
    status: 'Em preparo',
    statusTone: 'bg-[#9A5B13]/26 text-[#F5CA82] border-[#F5CA82]/24',
    customer: 'Lucas Andrade',
    totalCents: 8670,
    action: 'Marcar pronto',
    items: [
      { qty: 1, name: 'Duplo Smash Casa', img: '/assets/food/duplo-smash.jpg' },
      { qty: 2, name: 'Batata Rústica com Alecrim', img: '/assets/food/batata-rustica.jpg' },
    ],
  },
  {
    number: 209,
    modality: 'Delivery · Jardim Europa',
    channel: 'WhatsApp',
    elapsed: '2 min',
    status: 'Novo',
    statusTone: 'bg-[#6B1A30] text-[#F7EDDB] border-[#F7EDDB]/24',
    customer: 'Fernanda Costa',
    totalCents: 7480,
    action: 'Confirmar',
    items: [
      { qty: 1, name: 'Rigatoni ao Molho Rústico', img: '/assets/food/rigatoni-rustico.jpg' },
      { qty: 1, name: 'Tiramisu da Casa', img: '/assets/food/tiramisu-casa.jpg' },
    ],
  },
  {
    number: 210,
    modality: 'Mesa 04',
    channel: 'QR Code Salão',
    elapsed: '11 min',
    status: 'Pronto',
    statusTone: 'bg-[#1F6E4A]/26 text-[#84E1B1] border-[#84E1B1]/24',
    customer: 'Rafael Souza',
    totalCents: 9880,
    action: 'Entregar na mesa',
    items: [
      { qty: 1, name: 'Burger Bordô Clássico', img: '/assets/food/burger-bordo.jpg' },
      { qty: 1, name: 'Margherita Napoletana', img: '/assets/food/pizza-artesanal.jpg' },
    ],
  },
];

export function LandingPage() {
  const [heroTab, setHeroTab] = useState<'storefront' | 'orders' | 'analytics'>('storefront');
  const [demoBag, setDemoBag] = useState<Record<string, number>>({ smash: 1, fries: 1 });
  const [monthlyVolumeReais, setMonthlyVolumeReais] = useState(35000);
  const [ratePercent, setRatePercent] = useState(16);

  // Parallax sutil (mouse + scroll) restrito ao Hero em telas desktop, respeitando reduced-motion
  const heroRef = useRef<HTMLElement | null>(null);
  const [parallax, setParallax] = useState({ mx: 0, my: 0, sy: 0 });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isTouch = window.matchMedia('(max-width: 1023px)').matches;
    if (reduced || isTouch) return;

    let rafId = 0;
    let targetMx = 0;
    let targetMy = 0;
    let targetSy = 0;

    const onMouseMove = (e: MouseEvent) => {
      const nx = (e.clientX / window.innerWidth - 0.5) * 2;
      const ny = (e.clientY / window.innerHeight - 0.5) * 2;
      targetMx = nx;
      targetMy = ny;
      schedule();
    };

    const onScroll = () => {
      targetSy = Math.min(420, window.scrollY);
      schedule();
    };

    const schedule = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        setParallax({ mx: targetMx, my: targetMy, sy: targetSy });
      });
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  function toggleDemoItem(id: string, delta: number) {
    setDemoBag((prev) => {
      const next = Math.max(0, (prev[id] || 0) + delta);
      return { ...prev, [id]: next };
    });
  }

  const demoBagCount = Object.values(demoBag).reduce((a, b) => a + b, 0);
  const demoBagTotalCents = HERO_MENU_ITEMS.reduce(
    (sum, it) => sum + it.priceCents * (demoBag[it.id] || 0),
    0
  );

  const estimatedSavingsCents = Math.round(monthlyVolumeReais * 100 * (ratePercent / 100));
  const annualSavingsCents = estimatedSavingsCents * 12;
  const savingsBars = [
    { label: '1 mês', value: estimatedSavingsCents },
    { label: '3 meses', value: estimatedSavingsCents * 3 },
    { label: '6 meses', value: estimatedSavingsCents * 6 },
    { label: '1 ano', value: annualSavingsCents },
  ];

  return (
    <PublicSiteLayout surface="wine">
      {/* =====================================================================
          1. HERO SECTION — COMPOSIÇÃO GASTRONÔMICA + EXPO GLASS + PARALLAX
         ===================================================================== */}
      <section
        ref={heroRef}
        className="relative overflow-hidden border-b border-[#F7EDDB]/[0.07] pt-10 pb-20 sm:pt-16 sm:pb-28"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          {/* Grid Editorial Superior: Headline Expressiva + Composição Gastronômica em Camadas */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
            <div className="lg:col-span-7 space-y-7 animate-fade-up">
              <div className="inline-flex items-center gap-2.5 rounded-full bg-[#F7EDDB]/[0.06] border border-[#F7EDDB]/[0.13] px-3.5 py-1.5 backdrop-blur-md">
                <span className="h-1.5 w-1.5 rounded-full bg-[#F7EDDB]" />
                <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#F7EDDB]/85">
                  Canal próprio para restaurantes · 0% de comissão
                </span>
              </div>

              <h1 className="font-display text-4xl sm:text-6xl lg:text-[62px] font-extrabold tracking-[-0.032em] text-[#F6F1EC] leading-[1.03]">
                Venda direto aos
                <br />
                seus clientes,{' '}
                <span className="text-[#F7EDDB] block sm:inline">
                  sem pagar comissões.
                </span>
              </h1>

              <p className="text-base sm:text-lg text-[#C9BBAE]/85 leading-relaxed max-w-xl">
                Cardápio digital com acabamento de aplicativo nativo, pedidos pelo WhatsApp, operação de salão por QR Code, frente de caixa e impressão automática em uma única plataforma.
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-1">
                <Link to="/cadastro">
                  <Button
                    variant="inverse"
                    size="xl"
                    className="hover:-translate-y-0.5 transition-transform"
                  >
                    Começar 2 meses grátis
                  </Button>
                </Link>
                <Link to="/cantina-bordo">
                  <Button
                    variant="wineGhost"
                    size="xl"
                    className="hover:-translate-y-0.5 transition-transform"
                  >
                    Ver cardápio de exemplo
                  </Button>
                </Link>
              </div>

              {/* Faixa editorial de credibilidade operacional */}
              <div className="pt-5 border-t border-[#F7EDDB]/[0.08] grid grid-cols-3 gap-4 max-w-lg">
                <div>
                  <p className="font-display text-xl sm:text-2xl font-extrabold text-[#F7EDDB] tabular-nums">
                    0%
                  </p>
                  <p className="text-[11px] text-[#9E9296] mt-0.5">Taxa sobre seus pedidos</p>
                </div>
                <div>
                  <p className="font-display text-xl sm:text-2xl font-extrabold text-[#F7EDDB] tabular-nums">
                    3 canais
                  </p>
                  <p className="text-[11px] text-[#9E9296] mt-0.5">Link, WhatsApp e Mesa</p>
                </div>
                <div>
                  <p className="font-display text-xl sm:text-2xl font-extrabold text-[#F7EDDB] tabular-nums">
                    2 meses
                  </p>
                  <p className="text-[11px] text-[#9E9296] mt-0.5">Para testar sem cartão</p>
                </div>
              </div>
            </div>

            {/* Composição Gastronômica em Camadas com Parallax Sutil e Vidro */}
            <div className="lg:col-span-5 relative">
              <div
                className="relative mx-auto max-w-md lg:max-w-none"
                style={{
                  transform: `translate3d(${(parallax.mx * -8).toFixed(1)}px, ${(
                    parallax.my * -6 -
                    parallax.sy * 0.04
                  ).toFixed(1)}px, 0)`,
                  transition: 'transform 0.25s cubic-bezier(0.22, 1, 0.36, 1)',
                }}
              >
                {/* Fotografia Principal em Moldura de Vidro Escuro */}
                <div className="landing-glass-hero rounded-[28px] p-2.5 overflow-hidden">
                  <div className="relative h-72 sm:h-84 rounded-[22px] overflow-hidden bg-[#160D11]">
                    <img
                      src="/assets/food/duplo-smash.jpg"
                      alt="Duplo Smash Artesanal"
                      className="h-full w-full object-cover scale-[1.02] transition-transform duration-700 hover:scale-[1.06]"
                    />
                    <div className="absolute inset-0 bg-black/22" />

                    {/* Etiqueta de Produto em Vidro no canto interno */}
                    <div className="absolute bottom-3.5 left-3.5 right-3.5 landing-glass-float rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#F7EDDB]/70">
                          Cantina Bordô · Mais pedido
                        </p>
                        <p className="text-sm font-bold text-[#F7EDDB] truncate mt-0.5">
                          Combo Duplo Smash + Batata Rústica
                        </p>
                      </div>
                      <span className="font-display text-base font-extrabold tabular-nums text-[#F7EDDB] shrink-0">
                        R$ 62,80
                      </span>
                    </div>
                  </div>
                </div>

                {/* Card Gastronômico Secundário Flutuante (Batata Rústica) */}
                <div
                  className="hidden sm:flex items-center gap-3 landing-glass-float rounded-2xl p-2.5 pr-4 absolute -left-7 -top-6 w-60 animate-float-slow-a"
                  style={{
                    transform: `translate3d(${(parallax.mx * 11).toFixed(1)}px, ${(
                      parallax.my * 8
                    ).toFixed(1)}px, 0)`,
                  }}
                >
                  <img
                    src="/assets/food/batata-rustica.jpg"
                    alt="Batata Rústica com Alecrim"
                    className="h-13 w-13 rounded-xl object-cover border border-[#F7EDDB]/15 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#84E1B1]">
                      100% no seu caixa
                    </p>
                    <p className="text-xs font-bold text-[#F7EDDB] truncate">
                      Pedido #208 confirmado
                    </p>
                    <p className="text-[11px] text-[#C9BBAE]/75 tabular-nums">
                      Pix · Zero comissão
                    </p>
                  </div>
                </div>

                {/* Card Flutuante de Cozinha / Impressão */}
                <div
                  className="hidden sm:block landing-glass-float rounded-2xl px-4 py-3 absolute -right-5 -bottom-6 w-56 animate-float-slow-b"
                  style={{
                    transform: `translate3d(${(parallax.mx * -10).toFixed(1)}px, ${(
                      parallax.my * 10
                    ).toFixed(1)}px, 0)`,
                  }}
                >
                  <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.14em] text-[#F7EDDB]/65">
                    <span>Cozinha & Caixa</span>
                    <span className="text-[#F7EDDB]">Ao vivo</span>
                  </div>
                  <p className="text-xs font-bold text-[#F7EDDB] mt-1">
                    Comanda enviada para produção
                  </p>
                  <p className="text-[11px] text-[#9E9296] mt-0.5">
                    Impressão térmica 80mm automática
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* =================================================================
              VITRINE INTERATIVA DO PRODUTO REAL (Cardápio Digital + Painel)
             ================================================================= */}
          <Reveal delayMs={90} className="mt-16 sm:mt-24">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#C9BBAE]/70">
                  Experiência real do produto
                </p>
                <p className="text-sm text-[#9E9296] mt-0.5">
                   Alterne entre o cardápio que seu cliente usa e o painel de operação do restaurante.
                </p>
              </div>

              <div className="inline-flex rounded-2xl bg-black/35 border border-[#F7EDDB]/[0.10] p-1 gap-1 backdrop-blur-xl self-start">
                {[
                  { id: 'storefront', label: 'Cardápio do Cliente' },
                  { id: 'orders', label: 'Operação de Pedidos' },
                  { id: 'analytics', label: 'Resumo & Receita' },
                ].map((tab) => {
                  const active = heroTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setHeroTab(tab.id as any)}
                      className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? 'bg-[#6B1A30] text-[#F7EDDB] border border-[#F7EDDB]/22 shadow-[inset_0_1px_0_rgba(247,237,219,0.22)]'
                          : 'text-[#C9BBAE]/70 hover:text-[#F7EDDB] border border-transparent'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Palco Principal em Vidro Translúcido com Perspectiva Sutil */}
            <div
              className="landing-glass-hero rounded-[28px] overflow-hidden"
              style={{
                transform: `perspective(1600px) rotateX(${(parallax.my * -0.8).toFixed(2)}deg) rotateY(${(
                  parallax.mx * 0.8
                ).toFixed(2)}deg)`,
                transition: 'transform 0.3s cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
              {/* Barra de janela estilo macOS / Pedi */}
              <div className="px-5 py-3.5 bg-black/30 border-b border-[#F7EDDB]/[0.07] flex items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#F7EDDB]/20" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#F7EDDB]/20" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#F7EDDB]/20" />
                </div>
                <div className="rounded-lg bg-black/35 border border-[#F7EDDB]/[0.08] px-3.5 py-1 text-[11px] font-mono text-[#C9BBAE]/80 truncate">
                  {heroTab === 'storefront'
                    ? 'pedi.com.br/cantina-bordo'
                    : 'pedi.com.br/app/pedidos'}
                </div>
                <Link
                  to="/cantina-bordo"
                  className="text-[11px] font-semibold text-[#F7EDDB]/80 hover:text-[#F7EDDB] transition-colors shrink-0"
                >
                  Abrir loja real →
                </Link>
              </div>

              {heroTab === 'storefront' && (
                <div className="p-5 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  {/* Lista Interativa de Pratos Reais */}
                  <div className="lg:col-span-8 space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#F7EDDB]/[0.07]">
                      <div>
                        <div className="flex items-center gap-2.5">
                          <h3 className="text-lg sm:text-xl font-extrabold text-[#F7EDDB]">
                            Cantina Bordô
                          </h3>
                          <span className="rounded-full bg-[#1F6E4A]/24 border border-[#84E1B1]/25 text-[#84E1B1] px-2.5 py-0.5 text-[10px] font-semibold">
                            Aberto agora
                          </span>
                        </div>
                        <p className="text-xs text-[#9E9296] mt-0.5">
                          25–40 min · Delivery, Retirada e Pedido na Mesa
                        </p>
                      </div>
                      <div className="inline-flex rounded-xl bg-black/30 border border-[#F7EDDB]/[0.08] p-1 text-[11px] font-semibold text-[#C9BBAE]">
                        <span className="px-2.5 py-1 rounded-lg bg-[#6B1A30] text-[#F7EDDB]">
                          Delivery
                        </span>
                        <span className="px-2.5 py-1">Retirada</span>
                        <span className="px-2.5 py-1">No local</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      {HERO_MENU_ITEMS.map((item) => {
                        const qty = demoBag[item.id] || 0;
                        return (
                          <div
                            key={item.id}
                            className={`landing-glass-panel landing-glass-hover rounded-2xl p-3.5 flex items-stretch justify-between gap-3.5 ${
                              qty > 0 ? 'border-[#F7EDDB]/22' : ''
                            }`}
                          >
                            <div className="flex-1 min-w-0 flex flex-col justify-between">
                              <div>
                                <p className="text-[10px] font-semibold uppercase tracking-[0.13em] text-[#C9BBAE]/65">
                                  {item.category}
                                </p>
                                <h4 className="text-sm font-bold text-[#F6F1EC] mt-0.5 leading-snug">
                                  {item.name}
                                </h4>
                                <p className="text-[11px] text-[#9E9296] line-clamp-2 mt-1 leading-relaxed">
                                  {item.desc}
                                </p>
                              </div>
                              <div className="mt-3 flex items-center justify-between gap-2">
                                <span className="text-sm font-extrabold tabular-nums text-[#F7EDDB]">
                                  {formatBRL(item.priceCents)}
                                </span>
                                <div className="inline-flex items-center rounded-xl bg-black/40 border border-[#F7EDDB]/14">
                                  <button
                                    type="button"
                                    onClick={() => toggleDemoItem(item.id, -1)}
                                    className="px-2.5 py-1 text-xs font-bold text-[#C9BBAE] hover:text-[#F7EDDB] cursor-pointer"
                                    aria-label={`Remover ${item.name}`}
                                  >
                                    −
                                  </button>
                                  <span className="px-1.5 text-xs font-bold tabular-nums text-[#F7EDDB]">
                                    {qty}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => toggleDemoItem(item.id, 1)}
                                    className="px-2.5 py-1 text-xs font-bold text-[#F7EDDB] hover:bg-[#6B1A30] rounded-r-xl transition-colors cursor-pointer"
                                    aria-label={`Adicionar ${item.name}`}
                                  >
                                    +
                                  </button>
                                </div>
                              </div>
                            </div>

                            <img
                              src={item.img}
                              alt={item.name}
                              className="h-24 w-24 rounded-xl object-cover border border-[#F7EDDB]/12 shrink-0"
                              loading="lazy"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Sacola Flutuante Interativa em Vidro Bordô */}
                  <div className="lg:col-span-4 landing-glass-bordo rounded-2xl p-5 space-y-4">
                    <div className="flex items-center justify-between pb-3 border-b border-[#F7EDDB]/12">
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[#F7EDDB]/70">
                          Sacola interativa
                        </p>
                        <h4 className="text-base font-extrabold text-[#F7EDDB] mt-0.5">
                          Seu pedido direto
                        </h4>
                      </div>
                      <span className="rounded-full bg-[#F7EDDB]/15 border border-[#F7EDDB]/22 px-2.5 py-0.5 text-xs font-bold tabular-nums text-[#F7EDDB]">
                        {demoBagCount} {demoBagCount === 1 ? 'item' : 'itens'}
                      </span>
                    </div>

                    {demoBagCount === 0 ? (
                      <p className="py-8 text-xs text-center text-[#F7EDDB]/70">
                        Clique em + nos pratos ao lado para testar a sacola do cliente.
                      </p>
                    ) : (
                      <div className="space-y-2.5 divide-y divide-[#F7EDDB]/10 text-xs">
                        {HERO_MENU_ITEMS.filter((i) => (demoBag[i.id] || 0) > 0).map((i) => (
                          <div key={i.id} className="pt-2.5 first:pt-0 flex items-center justify-between gap-2">
                            <span className="text-[#F6F1EC] font-medium truncate">
                              <strong className="text-[#F7EDDB] tabular-nums">{demoBag[i.id]}x</strong>{' '}
                              {i.name}
                            </span>
                            <span className="font-bold tabular-nums text-[#F7EDDB] shrink-0">
                              {formatBRL(i.priceCents * (demoBag[i.id] || 0))}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="pt-3 border-t border-[#F7EDDB]/12 space-y-1.5 text-xs">
                      <div className="flex justify-between text-[#F7EDDB]/75">
                        <span>Comissão cobrada pelo Pedi</span>
                        <span className="font-bold text-[#84E1B1] tabular-nums">R$ 0,00</span>
                      </div>
                      <div className="flex justify-between text-base font-extrabold text-[#F7EDDB] pt-2">
                        <span>Total líquido da loja</span>
                        <span className="font-display tabular-nums">
                          {formatBRL(demoBagTotalCents)}
                        </span>
                      </div>
                    </div>

                    <Link to="/cantina-bordo" className="block pt-1">
                      <Button variant="inverse" className="w-full" size="md">
                        Testar fluxo completo na loja demo
                      </Button>
                    </Link>
                  </div>
                </div>
              )}

              {heroTab === 'orders' && (
                <div className="p-5 sm:p-8 space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#F7EDDB]/[0.07]">
                    <div>
                      <h3 className="text-lg font-extrabold text-[#F7EDDB]">
                        Central de Pedidos · Cantina Bordô
                      </h3>
                      <p className="text-xs text-[#9E9296] mt-0.5">
                        Loja online, WhatsApp e Mesas sincronizados na mesma fila
                      </p>
                    </div>
                    <span className="rounded-full bg-[#6B1A30]/55 border border-[#F7EDDB]/18 px-3 py-1 text-xs font-semibold text-[#F7EDDB]">
                      3 pedidos ativos agora
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                    {DEMO_ORDERS.map((ord) => (
                      <div
                        key={ord.number}
                        className="landing-glass-panel landing-glass-hover rounded-2xl overflow-hidden flex flex-col justify-between"
                      >
                        <div>
                          <div className="px-4 py-3.5 bg-black/25 border-b border-[#F7EDDB]/[0.07] flex items-start justify-between gap-2">
                            <div>
                              <span className="font-display font-extrabold text-lg text-[#F7EDDB] tabular-nums">
                                #{ord.number}
                              </span>
                              <p className="text-[11px] text-[#9E9296] mt-0.5">
                                {ord.modality} · {ord.elapsed}
                              </p>
                            </div>
                            <span
                              className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${ord.statusTone}`}
                            >
                              {ord.status}
                            </span>
                          </div>

                          <div className="px-4 py-3 border-b border-[#F7EDDB]/[0.06]">
                            <p className="text-sm font-bold text-[#F6F1EC]">{ord.customer}</p>
                            <p className="text-[11px] text-[#9E9296]">{ord.channel} · Pix</p>
                          </div>

                          <div className="p-4 space-y-2.5">
                            {ord.items.map((it) => (
                              <div key={it.name} className="flex items-center gap-3">
                                <img
                                  src={it.img}
                                  alt={it.name}
                                  className="h-10 w-10 rounded-xl object-cover border border-[#F7EDDB]/12 shrink-0"
                                />
                                <p className="text-xs font-semibold text-[#F6F1EC] truncate">
                                  <span className="text-[#F7EDDB] font-bold tabular-nums">
                                    {it.qty}x
                                  </span>{' '}
                                  {it.name}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="px-4 py-3 bg-black/25 border-t border-[#F7EDDB]/[0.07] flex items-center justify-between">
                          <span className="font-display text-base font-extrabold tabular-nums text-[#F7EDDB]">
                            {formatBRL(ord.totalCents)}
                          </span>
                          <span className="rounded-xl bg-[#6B1A30] border border-[#F7EDDB]/20 text-[#F7EDDB] text-xs font-semibold px-3 py-1.5">
                            {ord.action}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {heroTab === 'analytics' && (
                <div className="p-5 sm:p-8 space-y-6">
                  <div className="landing-glass-panel rounded-2xl overflow-hidden grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#F7EDDB]/[0.07]">
                    <div className="p-6">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#9E9296]">
                        Vendas na semana
                      </p>
                      <p className="mt-2 font-display text-3xl font-extrabold tabular-nums text-[#F6F1EC]">
                        R$ 51.980,00
                      </p>
                    </div>
                    <div className="p-6">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#9E9296]">
                        Pedidos diretos
                      </p>
                      <p className="mt-2 font-display text-3xl font-extrabold tabular-nums text-[#F6F1EC]">
                        476
                      </p>
                    </div>
                    <div className="p-6 bg-[#6B1A30]/35">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F7EDDB]/80">
                        Economia com taxas
                      </p>
                      <p className="mt-2 font-display text-3xl font-extrabold tabular-nums text-[#F7EDDB]">
                        R$ 7.797,00
                      </p>
                    </div>
                  </div>

                  <div className="landing-glass-panel rounded-2xl p-6">
                    <div className="flex items-baseline justify-between mb-4">
                      <h4 className="text-sm font-bold text-[#F7EDDB]">
                        Evolução diária de faturamento direto
                      </h4>
                      <span className="text-xs text-[#9E9296]">Últimos 7 dias</span>
                    </div>
                    <AreaTrendChart
                      theme="dark"
                      data={DEMO_REVENUE_SERIES}
                      formatValue={(v) => formatBRL(v)}
                      height={195}
                    />
                  </div>
                </div>
              )}
            </div>
          </Reveal>
        </div>
      </section>

      {/* =====================================================================
          2. CALCULADORA INTERATIVA DE ECONOMIA — EXPO GLASS COMERCIAL
         ===================================================================== */}
      <section className="py-24 sm:py-28 border-b border-[#F7EDDB]/[0.07]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-12">
          <Reveal className="max-w-2xl space-y-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C9BBAE]/75">
              Simulador de margem real
            </p>
            <h2 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-[#F6F1EC] leading-[1.08]">
              Veja quanto sobra no caixa vendendo pelo seu próprio link.
            </h2>
            <p className="text-sm sm:text-base text-[#9E9296] leading-relaxed">
              No Pedi você paga apenas uma assinatura fixa previsível. Cada pedido recorrente que migra para o seu canal próprio preserva margem líquida direta para o restaurante.
            </p>
          </Reveal>

          <Reveal delayMs={80} className="landing-glass-hero rounded-[28px] p-6 sm:p-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-6 space-y-7">
                {/* Atalhos rápidos de porte do restaurante */}
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { label: 'Operação inicial', val: 15000 },
                    { label: 'Restaurante médio', val: 35000 },
                    { label: 'Alto volume', val: 75000 },
                    { label: 'Rede / Dark kitchen', val: 125000 },
                  ].map((preset) => {
                    const active = monthlyVolumeReais === preset.val;
                    return (
                      <button
                        key={preset.val}
                        type="button"
                        onClick={() => setMonthlyVolumeReais(preset.val)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                          active
                            ? 'bg-[#6B1A30] border-[#F7EDDB]/25 text-[#F7EDDB]'
                            : 'bg-black/30 border-[#F7EDDB]/10 text-[#9E9296] hover:text-[#F7EDDB]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-3">
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs font-semibold uppercase tracking-[0.13em] text-[#C9BBAE]/80">
                      Vendas mensais migradas para o link próprio
                    </span>
                    <span className="font-display text-xl font-extrabold tabular-nums text-[#F7EDDB]">
                      {formatBRL(monthlyVolumeReais * 100)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5000}
                    max={150000}
                    step={2500}
                    value={monthlyVolumeReais}
                    onChange={(e) => setMonthlyVolumeReais(Number(e.target.value))}
                    className="w-full pedi-slider"
                    aria-label="Vendas mensais"
                  />
                  <div className="flex justify-between text-[11px] text-[#9E9296] tabular-nums">
                    <span>R$ 5.000/mês</span>
                    <span>R$ 150.000/mês</span>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs font-semibold uppercase tracking-[0.13em] text-[#C9BBAE]/80">
                      Comissão média cobrada por marketplaces
                    </span>
                    <span className="font-display text-xl font-extrabold tabular-nums text-[#F7EDDB]">
                      {ratePercent}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={27}
                    step={1}
                    value={ratePercent}
                    onChange={(e) => setRatePercent(Number(e.target.value))}
                    className="w-full pedi-slider"
                    aria-label="Taxa de aplicativos"
                  />
                  <div className="flex justify-between text-[11px] text-[#9E9296] tabular-nums">
                    <span>5%</span>
                    <span>15%</span>
                    <span>27%</span>
                  </div>
                </div>

                {/* Painel de Resultado em Vidro Bordô */}
                <div className="landing-glass-bordo rounded-2xl p-6 grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F7EDDB]/75">
                      Preservado por mês
                    </p>
                    <p className="mt-1.5 font-display text-3xl sm:text-4xl font-extrabold tabular-nums text-[#F7EDDB] transition-all">
                      {formatBRL(estimatedSavingsCents)}
                    </p>
                  </div>
                  <div className="sm:border-l sm:border-[#F7EDDB]/14 sm:pl-5">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F7EDDB]/75">
                      Acumulado em 1 ano
                    </p>
                    <p className="mt-1.5 font-display text-3xl sm:text-4xl font-extrabold tabular-nums text-[#F7EDDB] transition-all">
                      {formatBRL(annualSavingsCents)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6 landing-glass-panel rounded-2xl p-6 sm:p-7 space-y-4">
                <div className="flex items-baseline justify-between">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#C9BBAE]/70">
                      Projeção acumulada
                    </p>
                    <h3 className="text-base font-bold text-[#F7EDDB] mt-0.5">
                      Capital retido no caixa do restaurante
                    </h3>
                  </div>
                  <span className="text-xs text-[#9E9296] tabular-nums">Taxa {ratePercent}%</span>
                </div>
                <BarMetricChart
                  theme="dark"
                  data={savingsBars}
                  formatValue={(v) => formatBRL(v)}
                  height={224}
                />
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* =====================================================================
          3. FUNCIONALIDADES — APRESENTAÇÕES VISUAIS PRÓPRIAS (ZERO CARDS GENÉRICOS)
         ===================================================================== */}
      <section className="py-24 sm:py-28 border-b border-[#F7EDDB]/[0.07]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-16">
          <Reveal className="max-w-2xl space-y-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C9BBAE]/75">
              Arquitetura operacional completa
            </p>
            <h2 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-[#F6F1EC] leading-[1.08]">
              Simples para quem pede.
              <br />
              Rápido para quem trabalha.
            </h2>
          </Reveal>

          {/* BLOCO 1 (2 colunas assimétricas): Link Próprio + WhatsApp */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* 3.1 Link Próprio com fotos reais */}
            <Reveal className="lg:col-span-7 landing-glass-panel landing-glass-hover rounded-[26px] p-7 sm:p-8 flex flex-col justify-between gap-7">
              <div className="space-y-2 max-w-lg">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#F2D7BF]">
                  01 · Link próprio
                </p>
                <h3 className="text-2xl font-extrabold text-[#F7EDDB] tracking-tight">
                  Cardápio digital igual aos grandes apps, sem exigir cadastro
                </h3>
                <p className="text-sm text-[#9E9296] leading-relaxed">
                  Seus clientes escolhem pratos, personalizam adicionais, aplicam cupons e finalizam em segundos no celular ou computador — para delivery, retirada ou consumo na mesa.
                </p>
              </div>

              {/* Miniatura realista do Cardápio Digital com fotos gastronômicas */}
              <div className="rounded-2xl bg-black/35 border border-[#F7EDDB]/10 p-4 space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {[
                    {
                      name: 'Burger Bordô',
                      price: 'R$ 36,90',
                      tag: 'Artesanal',
                      img: '/assets/food/burger-bordo.jpg',
                    },
                    {
                      name: 'Rigatoni Rústico',
                      price: 'R$ 48,00',
                      tag: 'Massa fresca',
                      img: '/assets/food/rigatoni-rustico.jpg',
                    },
                    {
                      name: 'Tiramisu da Casa',
                      price: 'R$ 26,90',
                      tag: 'Sobremesa',
                      img: '/assets/food/tiramisu-casa.jpg',
                    },
                  ].map((dish) => (
                    <div
                      key={dish.name}
                      className="rounded-xl bg-[#161013]/90 border border-[#F7EDDB]/10 overflow-hidden group"
                    >
                      <div className="h-28 overflow-hidden">
                        <img
                          src={dish.img}
                          alt={dish.name}
                          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                          loading="lazy"
                        />
                      </div>
                      <div className="p-2.5">
                        <p className="text-[10px] text-[#9E9296]">{dish.tag}</p>
                        <p className="text-xs font-bold text-[#F6F1EC] truncate mt-0.5">
                          {dish.name}
                        </p>
                        <p className="text-xs font-extrabold text-[#F7EDDB] tabular-nums mt-1">
                          {dish.price}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </Reveal>

            {/* 3.2 WhatsApp com demonstração realista de conversa */}
            <Reveal
              delayMs={80}
              className="lg:col-span-5 landing-glass-panel landing-glass-hover rounded-[26px] p-7 sm:p-8 flex flex-col justify-between gap-6"
            >
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#F2D7BF]">
                  02 · WhatsApp integrado
                </p>
                <h3 className="text-2xl font-extrabold text-[#F7EDDB] tracking-tight">
                  Da conversa direto para a fila da cozinha
                </h3>
                <p className="text-sm text-[#9E9296] leading-relaxed">
                  O atendimento inteligente entende os itens, calcula a entrega real do bairro e registra o pedido automaticamente no painel.
                </p>
              </div>

              {/* Interface realista de conversa */}
              <div className="rounded-2xl bg-black/40 border border-[#F7EDDB]/10 p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between pb-2.5 border-b border-[#F7EDDB]/[0.07]">
                  <span className="font-bold text-[#F7EDDB]">Atendimento Cantina Bordô</span>
                  <span className="rounded-full bg-[#1F6E4A]/24 border border-[#84E1B1]/25 text-[#84E1B1] px-2 py-0.5 text-[10px] font-semibold">
                    Sincronizado
                  </span>
                </div>

                <div className="ml-auto max-w-[85%] rounded-2xl rounded-tr-sm bg-[#F7EDDB]/10 border border-[#F7EDDB]/14 px-3.5 py-2.5 text-[#F6F1EC]">
                  Oi! Quero 1 Duplo Smash sem picles e 1 Batata Rústica para entrega no Jardim Europa.
                </div>

                <div className="mr-auto max-w-[90%] rounded-2xl rounded-tl-sm bg-[#6B1A30]/45 border border-[#F7EDDB]/18 px-3.5 py-2.5 text-[#F7EDDB] space-y-1">
                  <p className="font-semibold">Pedido #214 montado:</p>
                  <p className="text-[#F7EDDB]/80">
                    1x Duplo Smash (s/ picles) + 1x Batata Rústica · Entrega Jardim Europa (R$ 6,00)
                  </p>
                  <p className="font-bold pt-1">Total: R$ 68,80 · Confirmado no painel</p>
                </div>
              </div>
            </Reveal>
          </div>

          {/* BLOCO 2 (2 colunas): Pedidos & Comanda Térmica + Entrega por Bairros/KM */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* 3.3 Pedidos e Comanda Limpa */}
            <Reveal className="lg:col-span-6 landing-glass-panel landing-glass-hover rounded-[26px] p-7 sm:p-8 flex flex-col justify-between gap-6">
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#F2D7BF]">
                  03 · Operação & Impressão
                </p>
                <h3 className="text-2xl font-extrabold text-[#F7EDDB] tracking-tight">
                  Acompanhamento em tempo real e comanda limpa na cozinha
                </h3>
                <p className="text-sm text-[#9E9296] leading-relaxed">
                  Avance etapas em um clique, organize mesas e balcão, e imprima automaticamente em bobinas de 58mm ou 80mm apenas com o que importa para o preparo.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-stretch">
                {/* Status ao vivo */}
                <div className="rounded-2xl bg-black/35 border border-[#F7EDDB]/10 p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-2.5">
                    {[
                      { code: '#214', step: 'Novo · WhatsApp', tone: 'text-[#F7EDDB]' },
                      { code: '#213', step: 'Em preparo · 8 min', tone: 'text-[#F5CA82]' },
                      { code: '#212', step: 'Pronto · Mesa 06', tone: 'text-[#84E1B1]' },
                    ].map((row) => (
                      <div
                        key={row.code}
                        className="flex items-center justify-between text-xs py-1.5 border-b border-[#F7EDDB]/[0.06] last:border-0"
                      >
                        <span className="font-display font-extrabold tabular-nums text-[#F7EDDB]">
                          {row.code}
                        </span>
                        <span className={`font-semibold ${row.tone}`}>{row.step}</span>
                      </div>
                    ))}
                  </div>
                  <p className="text-[11px] text-[#9E9296]">Alerta sonoro + KDS por setor</p>
                </div>

                {/* Representação fiel da comanda térmica */}
                <div className="rounded-2xl bg-[#F7F3EB] text-[#1A1617] p-4 font-mono text-[11px] space-y-2 border border-[#F7EDDB]/20">
                  <div className="border-b border-dashed border-black/25 pb-1.5 flex justify-between font-bold">
                    <span>PEDIDO #214</span>
                    <span>80MM</span>
                  </div>
                  <div className="space-y-1">
                    <p className="font-bold">1x DUPLO SMASH CASA</p>
                    <p className="pl-2 text-[10px]">OBS: SEM PICLES</p>
                    <p className="font-bold">1x BATATA RUSTICA</p>
                  </div>
                  <div className="border-t border-dashed border-black/25 pt-1.5 flex justify-between font-bold">
                    <span>DELIVERY · PIX</span>
                    <span>R$ 68,80</span>
                  </div>
                </div>
              </div>
            </Reveal>

            {/* 3.4 Entrega: Bairros Automáticos + Raio por KM */}
            <Reveal
              delayMs={80}
              className="lg:col-span-6 landing-glass-panel landing-glass-hover rounded-[26px] p-7 sm:p-8 flex flex-col justify-between gap-6"
            >
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#F2D7BF]">
                  04 · Logística de entrega
                </p>
                <h3 className="text-2xl font-extrabold text-[#F7EDDB] tracking-tight">
                  Bairros automáticos pela cidade ou cálculo por KM
                </h3>
                <p className="text-sm text-[#9E9296] leading-relaxed">
                  Informe sua cidade para carregar todos os bairros prontos ou ative faixas precisas de quilometragem com despacho organizado por entregador.
                </p>
              </div>

              <div className="rounded-2xl bg-black/35 border border-[#F7EDDB]/10 divide-y divide-[#F7EDDB]/[0.07] text-xs overflow-hidden">
                <div className="px-4 py-2.5 bg-black/25 flex items-center justify-between text-[11px] text-[#9E9296]">
                  <span>Região configurada</span>
                  <span>Prazo & Taxa</span>
                </div>
                {[
                  { zone: 'Centro Histórico', time: '25–35 min', fee: 'Entrega grátis', free: true },
                  { zone: 'Jardim Europa', time: '30–40 min', fee: 'R$ 6,00', free: false },
                  { zone: 'Vila Mariana', time: '35–45 min', fee: 'R$ 8,50', free: false },
                  { zone: 'Cálculo automático por CEP / KM', time: 'Raio até 12 km', fee: 'Ativo', free: true },
                ].map((z) => (
                  <div key={z.zone} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-[#F6F1EC]">{z.zone}</p>
                      <p className="text-[11px] text-[#9E9296]">{z.time}</p>
                    </div>
                    <span
                      className={`font-bold tabular-nums ${
                        z.free ? 'text-[#84E1B1]' : 'text-[#F7EDDB]'
                      }`}
                    >
                      {z.fee}
                    </span>
                  </div>
                ))}
              </div>
            </Reveal>
          </div>

          {/* BLOCO 3 (2 colunas): Gestão & Importação PDF + Comparativo de Receita Preservada */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* 3.5 Gestão Completa */}
            <Reveal className="lg:col-span-6 landing-glass-panel landing-glass-hover rounded-[26px] p-7 sm:p-8 flex flex-col justify-between gap-6">
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#F2D7BF]">
                  05 · Gestão & Catálogo
                </p>
                <h3 className="text-2xl font-extrabold text-[#F7EDDB] tracking-tight">
                  Financeiro, estoque, clientes e importação de cardápio em PDF
                </h3>
                <p className="text-sm text-[#9E9296] leading-relaxed">
                  Suba o PDF do cardápio atual para cadastrar pratos rapidamente e acompanhe caixa, despesas, ficha técnica, cupons e equipe em um só lugar.
                </p>
              </div>

              <div className="rounded-2xl bg-black/35 border border-[#F7EDDB]/10 p-4 grid grid-cols-3 gap-3 text-center">
                <div className="rounded-xl bg-[#F7EDDB]/[0.04] border border-[#F7EDDB]/[0.07] p-3.5">
                  <p className="text-[10px] uppercase tracking-[0.12em] text-[#9E9296]">Ticket médio</p>
                  <p className="font-display text-lg font-extrabold text-[#F7EDDB] tabular-nums mt-1">
                    R$ 74,20
                  </p>
                </div>
                <div className="rounded-xl bg-[#F7EDDB]/[0.04] border border-[#F7EDDB]/[0.07] p-3.5">
                  <p className="text-[10px] uppercase tracking-[0.12em] text-[#9E9296]">Recorrência</p>
                  <p className="font-display text-lg font-extrabold text-[#F7EDDB] tabular-nums mt-1">
                    68%
                  </p>
                </div>
                <div className="rounded-xl bg-[#6B1A30]/35 border border-[#F7EDDB]/15 p-3.5">
                  <p className="text-[10px] uppercase tracking-[0.12em] text-[#F7EDDB]/75">CMV & Caixa</p>
                  <p className="font-display text-lg font-extrabold text-[#F7EDDB] tabular-nums mt-1">
                    Ao vivo
                  </p>
                </div>
              </div>
            </Reveal>

            {/* 3.6 Economia Direta por Pedido */}
            <Reveal
              delayMs={80}
              className="lg:col-span-6 landing-glass-bordo landing-glass-hover rounded-[26px] p-7 sm:p-8 flex flex-col justify-between gap-6"
            >
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#F7EDDB]/75">
                  06 · Margem preservada
                </p>
                <h3 className="text-2xl font-extrabold text-[#F7EDDB] tracking-tight">
                  Seu cliente fidelizado compra direto de você
                </h3>
                <p className="text-sm text-[#F7EDDB]/75 leading-relaxed">
                  Compare quanto permanece no restaurante a cada pedido de R$ 100,00 realizado pelos seus canais próprios em vez de intermediários.
                </p>
              </div>

              <div className="space-y-3 text-xs">
                <div className="rounded-2xl bg-black/30 border border-[#F7EDDB]/12 p-4 space-y-2">
                  <div className="flex justify-between text-[#F7EDDB]/75">
                    <span>Marketplace tradicional (comissão + taxas)</span>
                    <span className="tabular-nums font-semibold">Sobram ~R$ 77,00</span>
                  </div>
                  <div className="h-2 rounded-full bg-black/40 overflow-hidden">
                    <div className="h-full w-[77%] rounded-full bg-[#C9BBAE]/45" />
                  </div>
                </div>

                <div className="rounded-2xl bg-[#F7EDDB]/12 border border-[#F7EDDB]/24 p-4 space-y-2">
                  <div className="flex justify-between text-[#F7EDDB]">
                    <span className="font-bold">Canal próprio Pedi (0% comissão)</span>
                    <span className="tabular-nums font-extrabold">Ficam R$ 100,00</span>
                  </div>
                  <div className="h-2 rounded-full bg-black/35 overflow-hidden">
                    <div className="h-full w-full rounded-full bg-[#F7EDDB]" />
                  </div>
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* =====================================================================
          4. PLANOS — SUPERFÍCIES DE VIDRO COM DESTAQUE NATURAL PARA O PRO
         ===================================================================== */}
      <section className="py-24 sm:py-28 border-b border-[#F7EDDB]/[0.07]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-14">
          <Reveal className="text-center max-w-2xl mx-auto space-y-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C9BBAE]/75">
              Assinatura transparente
            </p>
            <h2 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-[#F6F1EC]">
              Planos sem taxa por pedido
            </h2>
            <p className="text-sm sm:text-base text-[#9E9296]">
              Comece com 2 meses grátis e escolha seu plano quando quiser, sem fidelidade obrigatória no mensal.
            </p>
          </Reveal>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
            {OFFICIAL_PLAN_CARDS.map((card, idx) => (
              <Reveal
                key={card.slug}
                delayMs={idx * 70}
                className={`rounded-[26px] p-8 flex flex-col justify-between ${
                  card.recommended
                    ? 'landing-glass-bordo landing-glass-hover'
                    : 'landing-glass-panel landing-glass-hover'
                }`}
              >
                <div className="space-y-6">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xl font-extrabold text-[#F7EDDB]">{card.name}</h3>
                    {card.recommended && (
                      <span className="rounded-full bg-[#F7EDDB] text-[#3D0D1B] px-3 py-1 text-[11px] font-bold tracking-tight">
                        Recomendado
                      </span>
                    )}
                  </div>

                  <div>
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-display text-4xl sm:text-[42px] font-extrabold tabular-nums text-[#F7EDDB] leading-none">
                        {card.headlinePrice}
                      </span>
                      <span
                        className={`text-sm ${
                          card.recommended ? 'text-[#F7EDDB]/75' : 'text-[#9E9296]'
                        }`}
                      >
                        {card.priceSuffix}
                      </span>
                    </div>
                    <p
                      className={`mt-2.5 text-xs leading-relaxed ${
                        card.recommended ? 'text-[#F7EDDB]/78' : 'text-[#9E9296]'
                      }`}
                    >
                      {card.billingSummary}
                    </p>
                  </div>

                  <ul
                    className={`space-y-3 pt-6 border-t text-sm ${
                      card.recommended ? 'border-[#F7EDDB]/16' : 'border-[#F7EDDB]/[0.08]'
                    }`}
                  >
                    {card.includedFeatures.map((feat) => (
                      <li key={feat} className="flex items-start gap-3 text-[#F6F1EC]">
                        <span className="mt-2 h-1.5 w-1.5 rounded-full bg-[#F7EDDB] shrink-0" />
                        <span className="leading-snug">{feat}</span>
                      </li>
                    ))}
                    {(card.excludedFeatures || []).map((ex) => (
                      <li
                        key={ex}
                        className={`text-xs pt-1 ${
                          card.recommended ? 'text-[#F7EDDB]/65' : 'text-[#9E9296]'
                        }`}
                      >
                        Obs: {ex}
                      </li>
                    ))}
                  </ul>
                </div>

                <Link to={`/cadastro?plano=${card.slug}`} className="mt-8 block">
                  <Button
                    variant={card.recommended ? 'inverse' : 'wineGhost'}
                    size="lg"
                    className="w-full"
                  >
                    {card.slug === 'free' ? 'Começar 2 meses grátis' : card.ctaLabel}
                  </Button>
                </Link>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* =====================================================================
          5. CTA FINAL — COMPOSIÇÃO GASTRONÔMICA EM BORDÔ PROFUNDO & VIDRO
         ===================================================================== */}
      <section className="py-24 sm:py-32">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Reveal className="landing-glass-bordo rounded-[32px] overflow-hidden relative">
            <div className="grid grid-cols-1 lg:grid-cols-12 items-center">
              <div className="lg:col-span-7 p-8 sm:p-14 space-y-6">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#F7EDDB]/75">
                  Comece hoje sem custos
                </p>
                <h2 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-[#F7EDDB] leading-[1.08]">
                  Pronto para criar a loja do seu restaurante?
                </h2>
                <p className="text-sm sm:text-base text-[#F7EDDB]/78 max-w-lg leading-relaxed">
                  Configure seu cardápio digital em poucos minutos, ative pedidos diretos no WhatsApp e opere durante 2 meses gratuitos com liberdade total.
                </p>
                <div className="flex flex-wrap items-center gap-3.5 pt-2">
                  <Link to="/cadastro">
                    <Button
                      variant="inverse"
                      size="xl"
                      className="hover:-translate-y-0.5 transition-transform"
                    >
                      Criar meu restaurante grátis
                    </Button>
                  </Link>
                  <Link to="/cantina-bordo">
                    <Button variant="wineGhost" size="xl">
                      Explorar loja demonstrativa
                    </Button>
                  </Link>
                </div>
              </div>

              {/* Composição gastronômica editorial integrada à direita */}
              <div className="lg:col-span-5 p-6 sm:p-10 lg:pl-0 grid grid-cols-2 gap-3.5">
                <div className="rounded-2xl overflow-hidden border border-[#F7EDDB]/18 h-48 sm:h-56 bg-[#160C10]">
                  <img
                    src="/assets/food/pizza-artesanal.jpg"
                    alt="Pizza artesanal"
                    className="h-full w-full object-cover transition-transform duration-700 hover:scale-105"
                    loading="lazy"
                  />
                </div>
                <div className="rounded-2xl overflow-hidden border border-[#F7EDDB]/18 h-48 sm:h-56 bg-[#160C10] sm:mt-7">
                  <img
                    src="/assets/food/burger-bordo.jpg"
                    alt="Burger artesanal"
                    className="h-full w-full object-cover transition-transform duration-700 hover:scale-105"
                    loading="lazy"
                  />
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </section>
    </PublicSiteLayout>
  );
}
