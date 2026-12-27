import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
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

const DEMO_ORDERS = [
  {
    number: 208,
    channel: 'Loja online',
    status: 'Em preparo',
    statusClass: 'bg-[#FDF4E7] text-[#9A5B13]',
    customer: 'Lucas Andrade',
    totalCents: 11160,
    action: 'Marcar pronto',
    items: [
      { qty: 2, name: 'Duplo Smash Casa', img: '/assets/food/duplo-smash.jpg' },
      { qty: 2, name: 'Limonada Siciliana', img: '/assets/food/limonada-siciliana.jpg' },
    ],
  },
  {
    number: 209,
    channel: 'WhatsApp',
    status: 'Novo',
    statusClass: 'bg-[#5B1728] text-white',
    customer: 'Fernanda Costa',
    totalCents: 7480,
    action: 'Iniciar preparo',
    items: [
      { qty: 1, name: 'Rigatoni ao Molho Rústico', img: '/assets/food/rigatoni-rustico.jpg' },
      { qty: 1, name: 'Tiramisu da Casa', img: '/assets/food/tiramisu-casa.jpg' },
    ],
  },
  {
    number: 210,
    channel: 'Mesa 04',
    status: 'Pronto',
    statusClass: 'bg-[#ECF6F0] text-[#1F6E4A]',
    customer: 'Rafael Souza',
    totalCents: 9880,
    action: 'Entregar',
    items: [
      { qty: 1, name: 'Burger Bordô Clássico', img: '/assets/food/burger-bordo.jpg' },
      { qty: 1, name: 'Pizza Margherita', img: '/assets/food/pizza-artesanal.jpg' },
    ],
  },
];

export function LandingPage() {
  const [heroView, setHeroView] = useState<'orders' | 'dashboard'>('orders');
  const [monthlyVolumeReais, setMonthlyVolumeReais] = useState(30000);
  const [ratePercent, setRatePercent] = useState(15);

  const estimatedSavingsCents = Math.round(monthlyVolumeReais * 100 * (ratePercent / 100));
  const savingsBars = [
    { label: '1 mês', value: estimatedSavingsCents },
    { label: '3 meses', value: estimatedSavingsCents * 3 },
    { label: '6 meses', value: estimatedSavingsCents * 6 },
    { label: '1 ano', value: estimatedSavingsCents * 12 },
  ];

  return (
    <PublicSiteLayout surface="wine">
      {/* HERO LIMPO E DIRETO */}
      <section className="bg-[#3D0D1B] text-white border-b border-white/10">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 pt-16 pb-20 sm:pt-24 sm:pb-28">
          <div className="max-w-3xl mx-auto text-center animate-fade-up">
            <h1 className="text-4xl sm:text-6xl font-extrabold tracking-tight text-white leading-[1.06]">
              Venda direto aos seus clientes, sem pagar comissões.
            </h1>

            <p className="mt-6 text-lg sm:text-xl text-white/78 leading-relaxed max-w-2xl mx-auto">
              Cardápio digital igual aos grandes apps, pedidos pelo WhatsApp, mesas, caixa e impressão automática em um sistema simples de usar.
            </p>

            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <Link to="/cadastro">
                <Button variant="inverse" size="xl">
                  Começar 2 meses grátis
                </Button>
              </Link>
              <Link to="/cantina-bordo">
                <Button variant="wineGhost" size="xl">
                  Ver cardápio de exemplo
                </Button>
              </Link>
            </div>
          </div>

          {/* DEMONSTRAÇÃO LIMPA DO SISTEMA */}
          <Reveal delayMs={100} className="mt-14">
            <div className="flex justify-center mb-6">
              <div className="inline-flex rounded-full bg-[#5B1728] border border-white/15 p-1 gap-1">
                <button
                  type="button"
                  onClick={() => setHeroView('orders')}
                  className={`px-5 py-2 rounded-full text-sm font-semibold transition-all cursor-pointer ${
                    heroView === 'orders' ? 'bg-white text-[#3D0D1B]' : 'text-white/75 hover:text-white'
                  }`}
                >
                  Tela de Pedidos
                </button>
                <button
                  type="button"
                  onClick={() => setHeroView('dashboard')}
                  className={`px-5 py-2 rounded-full text-sm font-semibold transition-all cursor-pointer ${
                    heroView === 'dashboard' ? 'bg-white text-[#3D0D1B]' : 'text-white/75 hover:text-white'
                  }`}
                >
                  Resumo e Gráficos
                </button>
              </div>
            </div>

            <div className="rounded-3xl border border-white/15 bg-[#5B1728] overflow-hidden wine-stage-shadow">
              {heroView === 'orders' ? (
                <div className="p-6 sm:p-8 space-y-6">
                  <div className="flex items-center justify-between gap-4 pb-5 border-b border-white/15">
                    <div className="flex items-center gap-3.5">
                      <div className="h-12 w-12 rounded-2xl bg-white text-[#5B1728] font-display font-extrabold text-xl flex items-center justify-center">
                        C
                      </div>
                      <div>
                        <h3 className="text-xl font-extrabold text-white">Cantina Bordô</h3>
                        <p className="text-sm text-white/70">Pedidos em andamento</p>
                      </div>
                    </div>
                    <span className="rounded-xl bg-white text-[#3D0D1B] text-xs font-bold px-3.5 py-2">
                      Novo pedido
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                    {DEMO_ORDERS.map((ord) => (
                      <div
                        key={ord.number}
                        className="bg-white text-[#252525] rounded-2xl p-5 flex flex-col justify-between gap-4"
                      >
                        <div className="space-y-4">
                          <div className="flex items-center justify-between">
                            <div>
                              <span className="font-display font-extrabold text-lg text-[#5B1728] tabular-nums">
                                #{ord.number}
                              </span>
                              <span className="ml-2 text-xs text-[#6B6B6B]">{ord.channel}</span>
                            </div>
                            <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${ord.statusClass}`}>
                              {ord.status}
                            </span>
                          </div>

                          <p className="text-sm font-bold text-[#252525]">{ord.customer}</p>

                          <div className="space-y-2.5 pt-2 border-t border-[#EFECE6]">
                            {ord.items.map((it) => (
                              <div key={it.name} className="flex items-center gap-3">
                                <img
                                  src={it.img}
                                  alt={it.name}
                                  className="h-11 w-11 rounded-xl object-cover shrink-0"
                                />
                                <p className="text-xs font-semibold text-[#252525] truncate">
                                  {it.qty}x {it.name}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="pt-3 border-t border-[#EFECE6] flex items-center justify-between">
                          <span className="font-display text-base font-extrabold tabular-nums text-[#5B1728]">
                            {formatBRL(ord.totalCents)}
                          </span>
                          <span className="rounded-lg bg-[#5B1728] text-white text-xs font-semibold px-3 py-1.5">
                            {ord.action}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="bg-[#F7F5F2] text-[#252525] p-6 sm:p-8 space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="bg-white rounded-2xl p-5 border border-[#E5E3DF]">
                      <p className="text-xs text-[#6B6B6B]">Vendas na semana</p>
                      <p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-[#252525]">
                        R$ 51.980,00
                      </p>
                    </div>
                    <div className="bg-white rounded-2xl p-5 border border-[#E5E3DF]">
                      <p className="text-xs text-[#6B6B6B]">Pedidos diretos</p>
                      <p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-[#252525]">
                        476
                      </p>
                    </div>
                    <div className="bg-[#5B1728] text-white rounded-2xl p-5">
                      <p className="text-xs text-white/75">Economia com taxas</p>
                      <p className="mt-1 font-display text-2xl font-extrabold tabular-nums">
                        R$ 7.797,00
                      </p>
                    </div>
                  </div>

                  <div className="bg-white border border-[#E5E3DF] rounded-2xl p-6">
                    <h4 className="text-base font-bold text-[#252525] mb-4">Vendas dos últimos 7 dias</h4>
                    <AreaTrendChart
                      data={DEMO_REVENUE_SERIES}
                      formatValue={(v) => formatBRL(v)}
                      height={190}
                    />
                  </div>
                </div>
              )}
            </div>
          </Reveal>
        </div>
      </section>

      {/* SIMULADOR SIMPLES DE ECONOMIA */}
      <section className="bg-[#F7F5F2] text-[#252525] py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-10">
          <Reveal className="max-w-2xl">
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#252525]">
              Veja quanto sobra no caixa vendendo pelo seu próprio link.
            </h2>
          </Reveal>

          <Reveal delayMs={80} className="surface-elevated p-7 sm:p-10 grid grid-cols-1 lg:grid-cols-2 gap-10 items-center">
            <div className="space-y-6">
              <div>
                <div className="flex justify-between text-sm mb-2">
                  <span className="text-[#6B6B6B]">Vendas mensais no delivery</span>
                  <span className="font-bold tabular-nums">{formatBRL(monthlyVolumeReais * 100)}</span>
                </div>
                <input
                  type="range"
                  min={5000}
                  max={150000}
                  step={2500}
                  value={monthlyVolumeReais}
                  onChange={(e) => setMonthlyVolumeReais(Number(e.target.value))}
                  className="w-full accent-[#5B1728] cursor-pointer"
                  aria-label="Vendas mensais"
                />
              </div>

              <div>
                <div className="flex justify-between text-sm mb-2">
                  <span className="text-[#6B6B6B]">Taxa cobrada por aplicativos</span>
                  <span className="font-bold tabular-nums text-[#5B1728]">{ratePercent}%</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={27}
                  step={1}
                  value={ratePercent}
                  onChange={(e) => setRatePercent(Number(e.target.value))}
                  className="w-full accent-[#5B1728] cursor-pointer"
                  aria-label="Taxa de aplicativos"
                />
              </div>

              <div className="pt-5 border-t border-[#E5E3DF] flex items-baseline justify-between">
                <span className="text-sm text-[#6B6B6B]">Economia estimada por mês</span>
                <span className="font-display text-3xl sm:text-4xl font-extrabold tabular-nums text-[#5B1728]">
                  {formatBRL(estimatedSavingsCents)}
                </span>
              </div>
            </div>

            <div>
              <BarMetricChart data={savingsBars} formatValue={(v) => formatBRL(v)} height={200} />
            </div>
          </Reveal>
        </div>
      </section>

      {/* FUNCIONALIDADES DIRETAS SEM EXCESSO DE ÍCONES */}
      <section className="bg-[#5B1728] text-white py-20 border-y border-white/10">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-12">
          <Reveal className="max-w-2xl">
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
              Simples para quem pede. Rápido para quem trabalha.
            </h2>
          </Reveal>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              [
                'Loja igual a aplicativo',
                'Seus clientes pedem com facilidade tanto no celular quanto no computador, sem precisar criar conta.',
              ],
              [
                'Bairros automáticos pela cidade',
                'Informe sua cidade e todos os bairros aparecem prontos para você definir suas entregas.',
              ],
              [
                'Pedidos pelo WhatsApp no painel',
                'Quando o cliente faz o pedido pelo WhatsApp, ele entra direto na tela de pedidos do restaurante.',
              ],
              [
                'Comanda limpa na cozinha',
                'Os pedidos saem prontos para impressão na cozinha e no caixa apenas com as informações do preparo.',
              ],
              [
                'Atendimento de mesas e balcão',
                'Organize pedidos feitos nas mesas do salão e vendas rápidas direto no caixa.',
              ],
              [
                'Cadastro rápido de cardápio',
                'Envie o arquivo do cardápio que você já utiliza e monte sua loja em poucos minutos.',
              ],
            ].map(([title, desc], idx) => (
              <Reveal
                key={title}
                delayMs={(idx % 3) * 60}
                className="rounded-2xl bg-[#3D0D1B] border border-white/12 p-7 space-y-2.5"
              >
                <h3 className="text-lg font-bold text-white">{title}</h3>
                <p className="text-sm text-white/75 leading-relaxed">{desc}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* PLANOS SIMPLES E CLAROS */}
      <section className="bg-[#3D0D1B] text-white py-20 border-b border-white/10">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-12">
          <Reveal className="text-center max-w-2xl mx-auto">
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
              Planos sem taxa por pedido
            </h2>
            <p className="mt-3 text-base text-white/75">
              Comece com 2 meses grátis e escolha seu plano quando quiser.
            </p>
          </Reveal>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
            {OFFICIAL_PLAN_CARDS.map((card) => (
              <div
                key={card.slug}
                className={`rounded-3xl p-8 flex flex-col justify-between ${
                  card.recommended
                    ? 'bg-white text-[#252525] wine-stage-shadow'
                    : 'bg-[#5B1728] text-white border border-white/15'
                }`}
              >
                <div className="space-y-5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xl font-extrabold">{card.name}</h3>
                    {card.recommended && (
                      <span className="rounded-full bg-[#5B1728] text-white px-3 py-1 text-xs font-bold">
                        Recomendado
                      </span>
                    )}
                  </div>

                  <div>
                    <span
                      className={`font-display text-4xl font-extrabold tabular-nums ${
                        card.recommended ? 'text-[#5B1728]' : 'text-white'
                      }`}
                    >
                      {card.headlinePrice}
                    </span>
                    <span
                      className={`ml-1.5 text-sm ${
                        card.recommended ? 'text-[#6B6B6B]' : 'text-white/75'
                      }`}
                    >
                      {card.priceSuffix}
                    </span>
                    <p
                      className={`mt-2 text-xs font-medium ${
                        card.recommended ? 'text-[#6B6B6B]' : 'text-white/75'
                      }`}
                    >
                      {card.billingSummary}
                    </p>
                  </div>

                  <ul
                    className={`space-y-2.5 pt-5 border-t text-sm ${
                      card.recommended ? 'border-[#E5E3DF]' : 'border-white/15'
                    }`}
                  >
                    {card.includedFeatures.map((feat) => (
                      <li key={feat} className="flex items-start gap-2.5">
                        <Check
                          className={`h-4 w-4 shrink-0 mt-0.5 ${
                            card.recommended ? 'text-[#5B1728]' : 'text-white'
                          }`}
                        />
                        <span>{feat}</span>
                      </li>
                    ))}
                    {(card.excludedFeatures || []).map((ex) => (
                      <li
                        key={ex}
                        className={`text-xs pt-1 ${
                          card.recommended ? 'text-[#6B6B6B]' : 'text-white/65'
                        }`}
                      >
                        Obs: {ex}
                      </li>
                    ))}
                  </ul>
                </div>

                <Link to={`/cadastro?plano=${card.slug}`} className="mt-8 block">
                  <Button
                    variant={card.recommended ? 'primary' : 'inverse'}
                    size="lg"
                    className="w-full"
                  >
                    {card.slug === 'free' ? 'Começar 2 meses grátis' : card.ctaLabel}
                  </Button>
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA FINAL */}
      <section className="bg-[#5B1728] text-white py-20">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 text-center space-y-6">
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
            Pronto para criar a loja do seu restaurante?
          </h2>
          <div>
            <Link to="/cadastro">
              <Button variant="inverse" size="xl">
                Criar meu restaurante grátis
              </Button>
            </Link>
          </div>
        </div>
      </section>
    </PublicSiteLayout>
  );
}
