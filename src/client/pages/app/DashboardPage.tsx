import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { formatBRL, formatTimeAgoMinutes } from '../../../shared/utils';
import { ORDER_CHANNEL_LABELS, ORDER_STATUS_LABELS } from '../../../shared/constants';
import {
  AreaTrendChart,
  Badge,
  Button,
  GlassSkeleton,
  StatusDot,
  resolveProductImage,
} from '../../design-system';

export function DashboardPage() {
  const [data, setData] = useState<any>(null);

  const load = () => {
    apiFetch('/api/v1/tenant/dashboard').then(setData).catch(() => undefined);
  };

  useEffect(() => {
    load();
    const id = setInterval(load, 15000);
    return () => clearInterval(id);
  }, []);

  if (!data) {
    return <GlassSkeleton rows={4} cards={3} />;
  }

  const dailyChartPoints = (data.analytics?.dailySeries || []).map((d: any) => ({
    label: d.day_label,
    value: Number(d.gross_cents || 0),
  }));

  return (
    <div className="space-y-8 animate-fade-up">
      {/* Cabeçalho Editorial */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#E5E3DF]">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#702C3B] mb-1.5">
            Visão geral
          </p>
          <h1 className="text-3xl sm:text-[36px] font-extrabold tracking-tight text-[#252525] leading-none">
            {data.restaurant.name}
          </h1>
          <p className="mt-2 text-sm text-[#6B6B6B]">Operação de hoje em tempo real</p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <Link to={`/${data.restaurant.slug}`} target="_blank">
            <Button variant="secondary" size="sm">
              Abrir loja
            </Button>
          </Link>
          <Link to="/app/pedidos">
            <Button size="sm">
              Pedidos ({data.activeOrders.length})
            </Button>
          </Link>
        </div>
      </div>

      {/* Faixa Unificada de Indicadores em Vidro Translúcido (sem caixas repetidas e sem ícones decorativos) */}
      <section className="glass-surface-primary overflow-hidden grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#F7EDDB]/[0.07]">
        <div className="p-6 sm:p-8 flex flex-col justify-between gap-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#6B6B6B]">
            Vendas hoje
          </p>
          <div>
            <p className="font-display text-4xl sm:text-[42px] font-extrabold tracking-tight tabular-nums text-[#252525] leading-none">
              {formatBRL(data.financialToday.grossCents)}
            </p>
            <p className="mt-2.5 text-xs text-[#6B6B6B]">
              Faturamento acumulado no dia
            </p>
          </div>
        </div>

        <div className="p-6 sm:p-8 flex flex-col justify-between gap-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#6B6B6B]">
              Pedidos hoje
            </p>
            {data.activeOrders.length > 0 && (
              <Badge tone="bordo">{data.activeOrders.length} em andamento</Badge>
            )}
          </div>
          <div>
            <p className="font-display text-4xl sm:text-[42px] font-extrabold tracking-tight tabular-nums text-[#252525] leading-none">
              {data.financialToday.ordersCount}
            </p>
            <p className="mt-2.5 text-xs text-[#6B6B6B]">
              Recebidos nos canais próprios
            </p>
          </div>
        </div>

        <Link
          to="/app/minha-economia"
          className="p-6 sm:p-8 bg-[#6B1A30]/28 hover:bg-[#6B1A30]/38 transition-colors flex flex-col justify-between gap-5 group focus:outline-none"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#F7EDDB]/80">
              Economia com taxas
            </p>
            <span className="text-[11px] font-medium text-[#F7EDDB]/65 group-hover:text-[#F7EDDB] transition-colors">
              Detalhar
            </span>
          </div>
          <div>
            <p className="font-display text-4xl sm:text-[42px] font-extrabold tracking-tight tabular-nums text-[#F7EDDB] leading-none">
              {formatBRL(data.savingsMonth.estimatedSavingsCents)}
            </p>
            <p className="mt-2.5 text-xs text-[#F7EDDB]/70">
              Comissões preservadas neste mês
            </p>
          </div>
        </Link>
      </section>

      {/* Pedidos em andamento (Surface Principal) + Status operacional (Surface Secundária) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 glass-surface-primary overflow-hidden flex flex-col">
          <div className="px-7 py-5 border-b border-[#E5E3DF] flex items-baseline justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-[#252525]">Pedidos em andamento</h2>
              <p className="text-xs text-[#6B6B6B] mt-0.5">Fila ativa em tempo real</p>
            </div>
            <Link
              to="/app/pedidos"
              className="text-xs font-semibold text-[#702C3B] hover:underline shrink-0"
            >
              Ver todos
            </Link>
          </div>

          {data.activeOrders.length === 0 ? (
            <div className="py-16 px-7 text-center flex-1 flex flex-col items-center justify-center">
              <p className="text-base font-semibold tracking-tight text-[#252525]">
                Nenhum pedido em andamento agora
              </p>
              <p className="mt-1.5 text-xs text-[#6B6B6B] max-w-sm leading-relaxed">
                Assim que um cliente finalizar um pedido pelo cardápio, WhatsApp ou salão, ele aparecerá nesta fila.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E5E3DF]">
              {data.activeOrders.slice(0, 6).map((o: any) => {
                const firstDishName = (o.items_summary || '').split(',')[0] || '';
                const img = resolveProductImage(firstDishName, o.lead_image_url);
                return (
                  <Link
                    key={o.id}
                    to="/app/pedidos"
                    className="px-7 py-4 flex items-center justify-between gap-4 hover:bg-[#FAF9F7] transition-colors"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <img
                        src={img}
                        alt={o.customer_name}
                        className="h-10 w-10 rounded-xl object-cover border border-[#EFECE6] shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#252525] truncate">
                          <span className="text-[#702C3B] font-bold tabular-nums mr-2">
                            #{o.order_number}
                          </span>
                          {o.customer_name}
                        </p>
                        <p className="text-xs text-[#6B6B6B] truncate mt-0.5">
                          {ORDER_CHANNEL_LABELS[o.channel] || o.channel} · {formatTimeAgoMinutes(o.created_at)} min
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3.5 shrink-0">
                      <Badge
                        tone={
                          o.status === 'ready'
                            ? 'success'
                            : o.status === 'preparing'
                              ? 'warning'
                              : 'bordo'
                        }
                      >
                        {ORDER_STATUS_LABELS[o.status] || o.status}
                      </Badge>
                      <span className="text-sm font-bold tabular-nums text-[#252525]">
                        {formatBRL(o.total_cents)}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        <section className="glass-surface-secondary p-7 flex flex-col justify-between gap-6">
          <div>
            <h2 className="text-base font-bold text-[#252525]">Status operacional</h2>
            <p className="text-xs text-[#6B6B6B] mt-0.5 mb-5">Canais e dispositivos</p>
            <div className="divide-y divide-[#E5E3DF] text-sm">
              <div className="py-3.5 flex items-center justify-between">
                <span className="text-[#6B6B6B]">Loja online</span>
                <StatusDot
                  active={data.operational.storeActive}
                  label={data.operational.storeActive ? 'Aberta' : 'Oculta'}
                />
              </div>
              <div className="py-3.5 flex items-center justify-between">
                <span className="text-[#6B6B6B]">WhatsApp</span>
                <StatusDot active={true} label="Ativo" />
              </div>
              <div className="py-3.5 flex items-center justify-between">
                <span className="text-[#6B6B6B]">Impressora</span>
                <StatusDot
                  active={data.operational.printBridgeOnline}
                  label={data.operational.printBridgeOnline ? 'Conectada' : 'Offline'}
                />
              </div>
              <div className="py-3.5 flex items-center justify-between">
                <span className="text-[#6B6B6B]">Caixa</span>
                <StatusDot
                  active={data.operational.cashSessionOpen}
                  label={data.operational.cashSessionOpen ? 'Aberto' : 'Fechado'}
                />
              </div>
            </div>
          </div>
          <Link to="/app/configuracoes" className="block">
            <Button variant="secondary" size="sm" className="w-full">
              Configurar minha loja
            </Button>
          </Link>
        </section>
      </div>

      {/* Evolução de Vendas em Surface Principal */}
      <section className="glass-surface-primary p-7">
        <div className="flex items-baseline justify-between gap-4 mb-6">
          <div>
            <h2 className="text-base font-bold text-[#252525]">Vendas nos últimos 7 dias</h2>
            <p className="text-xs text-[#6B6B6B] mt-0.5">Evolução diária do faturamento</p>
          </div>
          <Link
            to="/app/financeiro"
            className="text-xs font-semibold text-[#702C3B] hover:underline shrink-0"
          >
            Relatório completo
          </Link>
        </div>
        <AreaTrendChart data={dailyChartPoints} formatValue={(v) => formatBRL(v)} height={210} />
      </section>
    </div>
  );
}
