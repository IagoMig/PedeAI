import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PublicSiteLayout } from '../../layouts/PublicSiteLayout';
import { BarMetricChart, Reveal } from '../../design-system';
import { formatBRL } from '../../../shared/utils';

type HeroScene = 'cardapio' | 'whatsapp' | 'cozinha';

const HERO_SCENES: Array<{
  id: HeroScene;
  label: string;
  headlineAccent: string;
}> = [
  {
    id: 'cardapio',
    label: 'Cardápio',
    headlineAccent: 'no seu cardápio,',
  },
  {
    id: 'whatsapp',
    label: 'WhatsApp',
    headlineAccent: 'no WhatsApp,',
  },
  {
    id: 'cozinha',
    label: 'Cozinha',
    headlineAccent: 'no salão,',
  },
];

const HERO_DISHES = [
  { id: 'smash', name: 'Duplo Smash da Casa', priceCents: 3890 },
  { id: 'pizza', name: 'Margherita Napoletana', priceCents: 6490 },
  { id: 'rigatoni', name: 'Rigatoni ao Molho Rústico', priceCents: 4800 },
  { id: 'limonada', name: 'Limonada Siciliana', priceCents: 1490 },
];

type KitchenStage = 'Recebido' | 'Preparando' | 'Pronto';

const INITIAL_KITCHEN_FLOW: Array<{
  id: string;
  customer: string;
  dish: string;
  stage: KitchenStage;
}> = [
  {
    id: 'lucas',
    customer: 'Lucas Andrade',
    dish: 'Duplo Smash da Casa e Batata Rústica',
    stage: 'Preparando',
  },
  {
    id: 'fernanda',
    customer: 'Fernanda Costa',
    dish: 'Rigatoni ao Molho Rústico e Tiramisu',
    stage: 'Recebido',
  },
  {
    id: 'varanda',
    customer: 'Mesa da Varanda',
    dish: 'Margherita Napoletana e Limonada',
    stage: 'Pronto',
  },
];

const CLEAN_PLANS = [
  {
    slug: 'free',
    name: 'Plano Free',
    recommended: false,
    price: 'Grátis',
    suffix: 'no início',
    features: [
      'Cardápio digital próprio e QR Code nas mesas',
      'Frente de caixa, cozinha e impressão automática',
      'Controle financeiro, estoque e clientes',
    ],
    cta: 'Começar grátis',
  },
  {
    slug: 'pro',
    name: 'Plano Pro',
    recommended: true,
    price: 'R$ 89,90',
    suffix: '/mês',
    features: [
      'Todos os recursos completos da plataforma',
      'Atendimento inteligente integrado ao WhatsApp',
      'Pedidos e cardápio liberados sem limites',
    ],
    cta: 'Escolher Plano Pro',
  },
  {
    slug: 'pro-anual',
    name: 'Plano Pro Anual',
    recommended: false,
    price: 'R$ 69,90',
    suffix: '/mês',
    features: [
      'Todos os recursos do Plano Pro inclusos',
      'Atendimento inteligente integrado ao WhatsApp',
      'Economia garantida na assinatura anual',
    ],
    cta: 'Escolher Pro Anual',
  },
];

export function LandingPage() {
  const [heroScene, setHeroScene] = useState<HeroScene>('cardapio');
  const [autoCycle, setAutoCycle] = useState(true);
  const [selectedDishes, setSelectedDishes] = useState<Record<string, boolean>>({
    smash: true,
    limonada: true,
  });
  const [whatsConfirmed, setWhatsConfirmed] = useState(false);
  const [kitchenOrders, setKitchenOrders] = useState(INITIAL_KITCHEN_FLOW);

  const [monthlyVolumeReais, setMonthlyVolumeReais] = useState(35000);
  const [ratePercent, setRatePercent] = useState(16);

  useEffect(() => {
    if (!autoCycle || typeof window === 'undefined') return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    const timer = window.setInterval(() => {
      setHeroScene((prev) => {
        const idx = HERO_SCENES.findIndex((s) => s.id === prev);
        return HERO_SCENES[(idx + 1) % HERO_SCENES.length].id;
      });
    }, 5200);

    return () => window.clearInterval(timer);
  }, [autoCycle]);

  function selectHeroScene(scene: HeroScene) {
    setAutoCycle(false);
    setHeroScene(scene);
  }

  function toggleDishInBag(id: string) {
    setAutoCycle(false);
    setSelectedDishes((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  }

  function advanceKitchenOrder(id: string) {
    setAutoCycle(false);
    setKitchenOrders((prev) =>
      prev.map((order) => {
        if (order.id !== id) return order;
        const nextStage: KitchenStage =
          order.stage === 'Recebido'
            ? 'Preparando'
            : order.stage === 'Preparando'
              ? 'Pronto'
              : 'Recebido';
        return { ...order, stage: nextStage };
      })
    );
  }

  const activeSceneMeta =
    HERO_SCENES.find((s) => s.id === heroScene) || HERO_SCENES[0];

  const selectedBagDishes = HERO_DISHES.filter((item) => Boolean(selectedDishes[item.id]));
  const demoBagTotalCents = selectedBagDishes.reduce((sum, item) => sum + item.priceCents, 0);

  const estimatedSavingsCents = Math.round(monthlyVolumeReais * 100 * (ratePercent / 100));
  const annualSavingsCents = estimatedSavingsCents * 12;
  const savingsBars = [
    { label: 'Mensal', value: estimatedSavingsCents },
    { label: 'Trimestral', value: estimatedSavingsCents * 3 },
    { label: 'Semestral', value: estimatedSavingsCents * 6 },
    { label: 'Anual', value: annualSavingsCents },
  ];

  return (
    <PublicSiteLayout surface="editorial">
      {/* =====================================================================
          HERO DINÂMICA SEM IMAGENS (BORDÔ PROFUNDO #4B010E + CREME #F7EDDB)
         ===================================================================== */}
      <section className="relative overflow-hidden bg-[#4B010E] text-[#F7EDDB] pt-14 pb-28 sm:pt-20 sm:pb-36">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -top-28 left-[10%] h-[420px] w-[540px] rounded-full bg-[#680E22] opacity-[0.42] blur-[125px]" />
          <div className="absolute bottom-[-8%] right-[6%] h-[420px] w-[500px] rounded-full bg-[#32020A] opacity-[0.52] blur-[130px]" />
        </div>

        <div className="relative z-10 mx-auto max-w-5xl px-4 sm:px-6">
          {/* Headline Cinética Centralizada */}
          <div className="text-center max-w-3xl mx-auto space-y-7">
            <h1 className="font-pedi-display text-4xl sm:text-6xl lg:text-[66px] font-bold text-[#F7EDDB] leading-[1.05]">
              O sabor da sua casa
              <br />
              vendendo direto{' '}
              <span
                key={activeSceneMeta.id}
                className="italic font-semibold text-[#FFE9C7] animate-pedi-word"
              >
                {activeSceneMeta.headlineAccent}
              </span>
              <br />
              sem pagar comissões.
            </h1>

            <p className="text-base sm:text-xl text-[#EAD7C3] font-medium leading-relaxed max-w-2xl mx-auto">
              Um canal próprio e acolhedor para o seu cliente pedir com leveza e a sua cozinha trabalhar em paz.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3.5 pt-1">
              <Link to="/cadastro" className="pedi-btn-cream text-base px-8 py-3.5">
                Começar grátis
              </Link>
              <Link to="/cantina-bordo" className="pedi-btn-glass text-base px-8 py-3.5">
                Ver loja de exemplo
              </Link>
            </div>
          </div>

          {/* Palco Interativo Dinâmico sem Imagens */}
          <div
            className="mt-14 sm:mt-16 space-y-5"
            onMouseEnter={() => setAutoCycle(false)}
          >
            {/* Seletor Dinâmico em Cápsula com Indicador de Ritmo */}
            <div className="flex justify-center">
              <div className="inline-flex rounded-full pedi-glass-wine p-1.5 gap-1.5">
                {HERO_SCENES.map((scene) => {
                  const active = heroScene === scene.id;
                  return (
                    <button
                      key={scene.id}
                      type="button"
                      onClick={() => selectHeroScene(scene.id)}
                      className={`relative overflow-hidden px-6 py-2.5 rounded-full text-xs sm:text-sm font-extrabold transition-all cursor-pointer ${
                        active
                          ? 'bg-[#F7EDDB] text-[#4B010E]'
                          : 'text-[#F7EDDB]/82 hover:text-[#F7EDDB]'
                      }`}
                    >
                      <span className="relative z-10">{scene.label}</span>
                      {active && autoCycle && (
                        <span
                          key={`bar-${scene.id}`}
                          className="absolute bottom-0 left-0 right-0 h-[3px] bg-[#4B010E]/30 animate-pedi-tab-progress"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Superfície Interativa Viva em Expo Glass Bordô & Creme */}
            <div className="pedi-glass-wine rounded-[34px] p-2.5 sm:p-3.5">
              <div
                key={heroScene}
                className="rounded-[26px] overflow-hidden bg-[#FAF6F0] text-[#2C1612] border border-[#F7EDDB]/35 animate-pedi-stage"
              >
                {heroScene === 'cardapio' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12">
                    <div className="lg:col-span-7 p-6 sm:p-9 space-y-5">
                      <h3 className="font-pedi-display text-2xl font-bold text-[#31040D] pb-4 border-b border-[#E5D5BE]">
                        Cantina Bordô
                      </h3>

                      <div className="divide-y divide-[#EADBC7]">
                        {HERO_DISHES.map((item) => {
                          const selected = Boolean(selectedDishes[item.id]);
                          return (
                            <div
                              key={item.id}
                              className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4"
                            >
                              <div>
                                <p className="text-base font-extrabold text-[#2C1612]">
                                  {item.name}
                                </p>
                                <p className="text-sm font-bold text-[#702C3B] tabular-nums mt-0.5">
                                  {formatBRL(item.priceCents)}
                                </p>
                              </div>

                              <button
                                type="button"
                                onClick={() => toggleDishInBag(item.id)}
                                className={`px-4.5 py-2 rounded-full text-xs font-extrabold border transition-all active:scale-95 cursor-pointer ${
                                  selected
                                    ? 'bg-[#4B010E] border-[#4B010E] text-[#F7EDDB]'
                                    : 'bg-[#F2E7D6] border-[#DFCEB6] text-[#4B010E] hover:bg-[#E7D6BE]'
                                }`}
                              >
                                {selected ? 'Na sacola' : 'Adicionar'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="lg:col-span-5 bg-[#560716] text-[#F7EDDB] p-6 sm:p-9 flex flex-col justify-between gap-6">
                      <div className="space-y-4">
                        <h4 className="font-pedi-display text-2xl font-bold text-[#F7EDDB] pb-4 border-b border-[#F7EDDB]/16">
                          Sacola direta
                        </h4>

                        {selectedBagDishes.length === 0 ? (
                          <p className="py-6 text-sm font-medium text-[#EAD7C3]/85">
                            Escolha um prato ao lado para simular o pedido direto.
                          </p>
                        ) : (
                          <div className="space-y-3 divide-y divide-[#F7EDDB]/12 text-sm">
                            {selectedBagDishes.map((dish) => (
                              <div
                                key={dish.id}
                                className="pt-3 first:pt-0 flex items-center justify-between gap-3"
                              >
                                <span className="font-bold text-[#F7EDDB] truncate">
                                  {dish.name}
                                </span>
                                <span className="font-extrabold tabular-nums text-[#FFE9C7] shrink-0">
                                  {formatBRL(dish.priceCents)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="space-y-4 pt-4 border-t border-[#F7EDDB]/16">
                        <div className="flex items-baseline justify-between">
                          <span className="text-sm font-bold text-[#EAD7C3]">
                            Valor líquido da casa
                          </span>
                          <span
                            key={demoBagTotalCents}
                            className="font-pedi-display text-3xl font-bold tabular-nums text-[#F7EDDB] animate-cart-pop"
                          >
                            {formatBRL(demoBagTotalCents)}
                          </span>
                        </div>

                        <Link
                          to="/cantina-bordo"
                          className="pedi-btn-cream w-full py-3 text-sm"
                        >
                          Experimentar cardápio completo
                        </Link>
                      </div>
                    </div>
                  </div>
                )}

                {heroScene === 'whatsapp' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12">
                    <div className="lg:col-span-7 p-6 sm:p-9 space-y-5">
                      <h3 className="font-pedi-display text-2xl font-bold text-[#31040D] pb-4 border-b border-[#E5D5BE]">
                        Conversa no WhatsApp
                      </h3>

                      <div className="space-y-4 text-sm sm:text-base">
                        <div className="ml-auto max-w-[88%] rounded-3xl rounded-tr-md bg-[#EFE3D1] px-5 py-3.5 text-[#2C1612] font-semibold leading-relaxed">
                          Boa noite! Quero um Duplo Smash sem picles e uma Limonada Siciliana para entrega no Jardim Europa.
                        </div>

                        <div className="mr-auto max-w-[90%] rounded-3xl rounded-tl-md bg-[#4B010E] text-[#F7EDDB] px-5 py-4 space-y-1.5">
                          <p className="font-bold text-[#FFE9C7]">
                            Tudo separado para você, Fernanda!
                          </p>
                          <p className="text-sm text-[#F7EDDB]/90 leading-relaxed">
                            Duplo Smash da Casa sem picles e Limonada Siciliana para o Jardim Europa. Total de R$ 59,80.
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-5 bg-[#560716] text-[#F7EDDB] p-6 sm:p-9 flex flex-col justify-between gap-6">
                      <div className="space-y-3">
                        <h4 className="font-pedi-display text-2xl font-bold text-[#F7EDDB]">
                          {whatsConfirmed ? 'Pedido na cozinha' : 'Pronto para confirmar'}
                        </h4>
                        <p className="text-sm text-[#EAD7C3] leading-relaxed">
                          {whatsConfirmed
                            ? 'A comanda já entrou automaticamente na fila de preparo sem precisar redigitar nada.'
                            : 'O assistente usa apenas os pratos e valores reais da sua loja e aguarda o cliente confirmar.'}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setAutoCycle(false);
                          setWhatsConfirmed((v) => !v);
                        }}
                        className="pedi-btn-cream w-full py-3.5 text-sm"
                      >
                        {whatsConfirmed ? 'Simular novo atendimento' : 'Confirmar envio à cozinha'}
                      </button>
                    </div>
                  </div>
                )}

                {heroScene === 'cozinha' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12">
                    <div className="lg:col-span-7 p-6 sm:p-9 space-y-5">
                      <h3 className="font-pedi-display text-2xl font-bold text-[#31040D] pb-4 border-b border-[#E5D5BE]">
                        Fila de preparo ao vivo
                      </h3>

                      <div className="divide-y divide-[#EADBC7]">
                        {kitchenOrders.map((order) => {
                          const badgeClass =
                            order.stage === 'Pronto'
                              ? 'bg-[#E7F4EC] text-[#1D6644] border-[#BFE0CC]'
                              : order.stage === 'Preparando'
                                ? 'bg-[#FDF3E1] text-[#8A4E0F] border-[#E8CFA6]'
                                : 'bg-[#4B010E] text-[#F7EDDB] border-[#4B010E]';

                          return (
                            <div
                              key={order.id}
                              className="py-3.5 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3"
                            >
                              <div>
                                <p className="text-base font-extrabold text-[#2C1612]">
                                  {order.customer}
                                </p>
                                <p className="text-xs sm:text-sm font-semibold text-[#5D3F35]">
                                  {order.dish}
                                </p>
                              </div>

                              <button
                                type="button"
                                onClick={() => advanceKitchenOrder(order.id)}
                                className={`px-4 py-1.5 rounded-full text-xs font-extrabold border transition-transform active:scale-95 cursor-pointer ${badgeClass}`}
                              >
                                {order.stage}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="lg:col-span-5 bg-[#560716] text-[#F7EDDB] p-6 sm:p-9 flex flex-col justify-between gap-5">
                      <h4 className="font-pedi-display text-2xl font-bold text-[#F7EDDB]">
                        Comanda impressa limpa
                      </h4>

                      <div className="rounded-2xl bg-[#F7EDDB] text-[#2C1612] p-5 font-mono text-xs space-y-2.5 shadow-md">
                        <div className="border-b border-dashed border-[#5D3F35]/40 pb-2 flex justify-between font-bold">
                          <span>COZINHA</span>
                          <span>CANTINA BORDO</span>
                        </div>
                        <div className="space-y-1">
                          <p className="font-bold">DUPLO SMASH DA CASA</p>
                          <p className="pl-2 font-semibold">SEM PICLES</p>
                          <p className="font-bold">BATATA RUSTICA</p>
                        </div>
                        <div className="border-t border-dashed border-[#5D3F35]/40 pt-2 flex justify-between font-bold">
                          <span>DELIVERY</span>
                          <span>PIX</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SEÇÃO EM CREME QUENTE (#F7EDDB) · CALCULADORA DE ECONOMIA
         ===================================================================== */}
      <section className="relative z-10 bg-[#F7EDDB] text-[#2C1612] rounded-t-[36px] sm:rounded-t-[52px] -mt-8 pt-20 pb-28 sm:pt-28 sm:pb-36">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-12">
          <Reveal className="max-w-2xl space-y-3">
            <h2 className="font-pedi-display text-3xl sm:text-5xl font-bold text-[#31040D] leading-[1.08]">
              Veja quanto permanece no caixa da sua casa.
            </h2>
            <p className="text-base sm:text-lg text-[#5D3F35] font-medium leading-relaxed">
              No Pedi você não divide o faturamento dos seus pratos com intermediários.
            </p>
          </Reveal>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-stretch">
            <Reveal className="lg:col-span-6 pedi-glass-cream rounded-[32px] p-7 sm:p-10 flex flex-col justify-between gap-8">
              <div className="flex flex-wrap items-center gap-2">
                {[
                  { label: 'Bistrô', val: 15000 },
                  { label: 'Restaurante', val: 35000 },
                  { label: 'Casa cheia', val: 75000 },
                  { label: 'Rede', val: 125000 },
                ].map((preset) => {
                  const active = monthlyVolumeReais === preset.val;
                  return (
                    <button
                      key={preset.val}
                      type="button"
                      onClick={() => setMonthlyVolumeReais(preset.val)}
                      className={`px-4.5 py-2 rounded-full text-xs sm:text-sm font-extrabold border transition-all cursor-pointer ${
                        active
                          ? 'bg-[#4B010E] border-[#4B010E] text-[#F7EDDB]'
                          : 'bg-[#FAF6F0]/85 border-[#DFCDB4] text-[#5D3F35] hover:border-[#4B010E]/40 hover:text-[#31040D]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-8">
                <div className="space-y-3.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm font-extrabold text-[#5D3F35]">
                      Vendas no canal próprio
                    </span>
                    <span className="font-pedi-display text-2xl sm:text-3xl font-bold tabular-nums text-[#4B010E]">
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
                    className="w-full pedi-slider-cream"
                    aria-label="Vendas mensais"
                  />
                </div>

                <div className="space-y-3.5 pt-5 border-t border-[#E5D5BE]">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm font-extrabold text-[#5D3F35]">
                      Comissão cobrada hoje
                    </span>
                    <span className="font-pedi-display text-2xl sm:text-3xl font-bold tabular-nums text-[#4B010E]">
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
                    className="w-full pedi-slider-cream"
                    aria-label="Comissão atual"
                  />
                </div>
              </div>
            </Reveal>

            <Reveal
              delayMs={80}
              className="lg:col-span-6 bg-[#4B010E] text-[#F7EDDB] rounded-[32px] p-7 sm:p-9 overflow-hidden flex flex-col justify-between gap-8 shadow-[0_24px_54px_-24px_rgba(75,1,14,0.45)]"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pb-7 border-b border-[#F7EDDB]/16">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#FFE9C7]/85">Por mês no caixa</p>
                  <p className="mt-2 font-pedi-display text-2xl sm:text-[28px] xl:text-[31px] font-bold tabular-nums whitespace-nowrap text-[#F7EDDB]">
                    {formatBRL(estimatedSavingsCents)}
                  </p>
                </div>
                <div className="min-w-0 sm:border-l sm:border-[#F7EDDB]/16 sm:pl-5">
                  <p className="text-sm font-bold text-[#FFE9C7]/85">No final do ano</p>
                  <p className="mt-2 font-pedi-display text-2xl sm:text-[28px] xl:text-[31px] font-bold tabular-nums whitespace-nowrap text-[#FFE9C7]">
                    {formatBRL(annualSavingsCents)}
                  </p>
                </div>
              </div>

              <BarMetricChart
                theme="wine"
                data={savingsBars}
                formatValue={(v) => formatBRL(v)}
                height={196}
              />
            </Reveal>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SEÇÃO EM OFF-WHITE (#FAF6F0) · EXPERIÊNCIA GASTRONÔMICA
         ===================================================================== */}
      <section className="relative z-20 bg-[#FAF6F0] text-[#2C1612] rounded-t-[36px] sm:rounded-t-[52px] -mt-8 pt-24 pb-28 sm:pt-32 sm:pb-36 border-t border-[#E6D7C3]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-24 sm:space-y-28">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <Reveal className="lg:col-span-5 space-y-4">
              <h2 className="font-pedi-display text-3xl sm:text-[44px] font-bold text-[#31040D] leading-[1.08]">
                Um cardápio convidativo que abre o apetite.
              </h2>
              <p className="text-base sm:text-lg text-[#5D3F35] font-medium leading-relaxed">
                Seu cliente acessa pelo celular ou pelo QR Code da mesa, escolhe seus pratos favoritos e conclui o pedido com rapidez, sem precisar baixar aplicativo.
              </p>
            </Reveal>

            <Reveal delayMs={80} className="lg:col-span-7 grid grid-cols-12 gap-4 items-stretch">
              <div className="col-span-7 rounded-[30px] overflow-hidden border border-[#E3D1B8] h-80 sm:h-96 bg-[#F7EDDB]">
                <img
                  src="/assets/food/rigatoni-rustico.jpg"
                  alt="Rigatoni artesanal ao molho rústico"
                  className="h-full w-full object-cover transition-transform duration-700 hover:scale-105"
                  loading="lazy"
                />
              </div>

              <div className="col-span-5 flex flex-col gap-4">
                <div className="rounded-[26px] overflow-hidden border border-[#E3D1B8] flex-1 bg-[#F7EDDB]">
                  <img
                    src="/assets/food/burger-bordo.jpg"
                    alt="Burger artesanal"
                    className="h-full w-full object-cover transition-transform duration-700 hover:scale-105"
                    loading="lazy"
                  />
                </div>
                <div className="rounded-[26px] overflow-hidden border border-[#E3D1B8] flex-1 bg-[#F7EDDB]">
                  <img
                    src="/assets/food/tiramisu-casa.jpg"
                    alt="Tiramisu da casa"
                    className="h-full w-full object-cover transition-transform duration-700 hover:scale-105"
                    loading="lazy"
                  />
                </div>
              </div>
            </Reveal>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center pt-8 border-t border-[#E6D7C3]">
            <Reveal className="lg:col-span-6 order-2 lg:order-1 pedi-glass-cream rounded-[32px] p-6 sm:p-8 space-y-5">
              <p className="font-pedi-display text-xl font-bold text-[#31040D] pb-4 border-b border-[#E5D5BE]">
                Cantina Bordô
              </p>

              <div className="space-y-3.5 text-sm sm:text-base">
                <div className="ml-auto max-w-[86%] rounded-3xl rounded-tr-md bg-[#EFE3D1] px-4.5 py-3.5 text-[#2C1612] font-semibold leading-relaxed">
                  Boa noite! Queria um Duplo Smash sem picles e uma Batata Rústica para entrega no Jardim Europa.
                </div>

                <div className="mr-auto max-w-[90%] rounded-3xl rounded-tl-md bg-[#4B010E] text-[#F7EDDB] px-5 py-4 space-y-1.5">
                  <p className="font-extrabold text-[#FFE9C7]">
                    Perfeito! Separei seu pedido:
                  </p>
                  <p className="text-sm text-[#F7EDDB]/90 leading-relaxed">
                    Duplo Smash da Casa sem picles e Batata Rústica para o Jardim Europa. Posso confirmar na cozinha?
                  </p>
                </div>
              </div>
            </Reveal>

            <Reveal delayMs={80} className="lg:col-span-6 order-1 lg:order-2 space-y-4">
              <h2 className="font-pedi-display text-3xl sm:text-[44px] font-bold text-[#31040D] leading-[1.08]">
                Atendimento próximo no WhatsApp, direto para a cozinha.
              </h2>
              <p className="text-base sm:text-lg text-[#5D3F35] font-medium leading-relaxed">
                O assistente responde com educação usando os pratos e bairros reais da sua casa e registra o pedido pronto para o preparo.
              </p>
            </Reveal>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SEÇÃO EM VINHO ESCURO (#31040D) · SALÃO, COZINHA E ENTREGA
         ===================================================================== */}
      <section className="relative z-30 bg-[#31040D] text-[#F7EDDB] rounded-t-[36px] sm:rounded-t-[52px] -mt-8 pt-24 pb-28 sm:pt-32 sm:pb-36">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-14">
          <Reveal className="max-w-2xl">
            <h2 className="font-pedi-display text-3xl sm:text-5xl font-bold text-[#F7EDDB] leading-[1.08]">
              Calma no salão.
              <br />
              Ritmo limpo na cozinha.
            </h2>
          </Reveal>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-stretch">
            <Reveal className="lg:col-span-6 pedi-glass-bordo landing-glass-hover rounded-[32px] p-7 sm:p-9 flex flex-col justify-between gap-8">
              <div className="space-y-3">
                <h3 className="font-pedi-display text-2xl sm:text-3xl font-bold text-[#F7EDDB]">
                  Impressão automática assim que o pedido entra
                </h3>
                <p className="text-sm sm:text-base text-[#EAD7C3]/85 leading-relaxed">
                  Alerta sonoro, tela organizada por setor, frente de caixa para o balcão e comanda impressa apenas com o que importa para o cozinheiro.
                </p>
              </div>

              <div className="rounded-2xl bg-[#F7EDDB] text-[#2C1612] p-5 font-mono text-xs space-y-2.5 shadow-md">
                <div className="border-b border-dashed border-[#5D3F35]/40 pb-2 flex justify-between font-bold">
                  <span>COZINHA</span>
                  <span>CANTINA BORDO</span>
                </div>
                <div className="space-y-1">
                  <p className="font-bold">DUPLO SMASH DA CASA</p>
                  <p className="pl-2 font-semibold">SEM PICLES</p>
                  <p className="font-bold">BATATA RUSTICA</p>
                </div>
                <div className="border-t border-dashed border-[#5D3F35]/40 pt-2 flex justify-between font-bold">
                  <span>DELIVERY</span>
                  <span>R$ 68,80</span>
                </div>
              </div>
            </Reveal>

            <Reveal
              delayMs={80}
              className="lg:col-span-6 pedi-glass-wine landing-glass-hover rounded-[32px] p-7 sm:p-9 flex flex-col justify-between gap-8"
            >
              <div className="space-y-3">
                <h3 className="font-pedi-display text-2xl sm:text-3xl font-bold text-[#F7EDDB]">
                  Entrega configurada pelos bairros da sua cidade
                </h3>
                <p className="text-sm sm:text-base text-[#EAD7C3]/85 leading-relaxed">
                  Informe sua cidade para carregar todos os bairros prontos e acompanhe entregas, estoque, cupons e caixa em um único painel.
                </p>
              </div>

              <div className="divide-y divide-[#F7EDDB]/14 border-t border-[#F7EDDB]/16 pt-2 text-sm">
                {[
                  { zone: 'Centro Gastronômico', fee: 'Entrega cortesia' },
                  { zone: 'Jardim Europa', fee: 'R$ 6,00' },
                  { zone: 'Vila Mariana', fee: 'R$ 8,50' },
                ].map((z) => (
                  <div key={z.zone} className="py-3.5 flex items-center justify-between gap-3">
                    <span className="font-bold text-[#F7EDDB]">{z.zone}</span>
                    <span className="font-extrabold tabular-nums text-[#FFE9C7]">{z.fee}</span>
                  </div>
                ))}
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SEÇÃO EM CREME QUENTE (#F7EDDB) · PLANOS SIMPLES
         ===================================================================== */}
      <section className="relative z-40 bg-[#F7EDDB] text-[#2C1612] rounded-t-[36px] sm:rounded-t-[52px] -mt-8 pt-24 pb-28 sm:pt-32 sm:pb-36">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-14">
          <Reveal className="text-center max-w-2xl mx-auto space-y-3">
            <h2 className="font-pedi-display text-3xl sm:text-5xl font-bold text-[#31040D]">
              Planos simples, sem taxa por pedido.
            </h2>
          </Reveal>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-7 items-stretch">
            {CLEAN_PLANS.map((plan, idx) => {
              const isPro = plan.recommended;
              return (
                <Reveal
                  key={plan.slug}
                  delayMs={idx * 75}
                  className={`rounded-[32px] p-8 sm:p-9 flex flex-col justify-between ${
                    isPro
                      ? 'bg-[#4B010E] text-[#F7EDDB] shadow-[0_28px_60px_-24px_rgba(75,1,14,0.50)]'
                      : 'pedi-glass-cream pedi-glass-cream-hover text-[#2C1612]'
                  }`}
                >
                  <div className="space-y-6">
                    <div className="flex items-center justify-between gap-2">
                      <h3
                        className={`font-pedi-display text-2xl font-bold ${
                          isPro ? 'text-[#F7EDDB]' : 'text-[#31040D]'
                        }`}
                      >
                        {plan.name}
                      </h3>
                      {isPro && (
                        <span className="rounded-full bg-[#F7EDDB] text-[#4B010E] px-3.5 py-1 text-xs font-extrabold">
                          Recomendado
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <span
                        className={`font-pedi-display text-3xl sm:text-[38px] font-bold tabular-nums leading-none whitespace-nowrap ${
                          isPro ? 'text-[#FFE9C7]' : 'text-[#4B010E]'
                        }`}
                      >
                        {plan.price}
                      </span>
                      <span
                        className={`text-sm font-bold whitespace-nowrap ${
                          isPro ? 'text-[#EAD7C3]/85' : 'text-[#6E4D41]'
                        }`}
                      >
                        {plan.suffix}
                      </span>
                    </div>

                    <ul
                      className={`space-y-3.5 pt-6 border-t text-sm font-semibold ${
                        isPro ? 'border-[#F7EDDB]/18' : 'border-[#E5D5BE]'
                      }`}
                    >
                      {plan.features.map((feat) => (
                        <li
                          key={feat}
                          className={`flex items-start gap-3 ${
                            isPro ? 'text-[#F7EDDB]' : 'text-[#2C1612]'
                          }`}
                        >
                          <span
                            className={`mt-2 h-1.5 w-1.5 rounded-full shrink-0 ${
                              isPro ? 'bg-[#FFE9C7]' : 'bg-[#4B010E]'
                            }`}
                          />
                          <span className="leading-snug">{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Link
                    to={`/cadastro?plano=${plan.slug}`}
                    className={`mt-9 w-full py-3.5 text-sm ${
                      isPro ? 'pedi-btn-cream' : 'pedi-btn-outline-warm'
                    }`}
                  >
                    {plan.cta}
                  </Link>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* =====================================================================
          CONVITE FINAL EM BORDÔ PROFUNDO (#4B010E)
         ===================================================================== */}
      <section className="relative z-50 bg-[#4B010E] text-[#F7EDDB] rounded-t-[36px] sm:rounded-t-[52px] -mt-8 py-20 sm:py-28">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Reveal className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7 space-y-6">
              <img
                src="/assets/brand/pedi-logo.png"
                alt="Pedi"
                className="h-12 w-auto object-contain"
              />
              <h2 className="font-pedi-display text-3xl sm:text-5xl font-bold text-[#F7EDDB] leading-[1.06]">
                Traga os pedidos da sua casa para o seu próprio canal.
              </h2>
              <p className="text-base sm:text-lg text-[#EAD7C3] font-medium max-w-xl leading-relaxed">
                Monte seu cardápio digital rapidamente, ative o atendimento no WhatsApp e venda direto com a identidade do seu restaurante.
              </p>
              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                <Link to="/cadastro" className="pedi-btn-cream text-base px-8 py-3.5">
                  Criar meu restaurante
                </Link>
                <Link to="/cantina-bordo" className="pedi-btn-glass text-base px-8 py-3.5">
                  Visitar loja exemplo
                </Link>
              </div>
            </div>

            <div className="lg:col-span-5 grid grid-cols-2 gap-4">
              <div className="rounded-[28px] overflow-hidden border border-[#F7EDDB]/25 h-52 sm:h-64 bg-[#F7EDDB]">
                <img
                  src="/assets/food/pizza-artesanal.jpg"
                  alt="Pizza artesanal"
                  className="h-full w-full object-cover transition-transform duration-700 hover:scale-105"
                  loading="lazy"
                />
              </div>
              <div className="rounded-[28px] overflow-hidden border border-[#F7EDDB]/25 h-52 sm:h-64 bg-[#F7EDDB] sm:mt-8">
                <img
                  src="/assets/food/batata-rustica.jpg"
                  alt="Batata rústica artesanal"
                  className="h-full w-full object-cover transition-transform duration-700 hover:scale-105"
                  loading="lazy"
                />
              </div>
            </div>
          </Reveal>
        </div>
      </section>
    </PublicSiteLayout>
  );
}
