import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  ClipboardList,
  ExternalLink,
  Sparkles,
  TrendingUp,
  ShoppingBag,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL, formatTimeAgoMinutes } from '../../../shared/utils';
import { ORDER_CHANNEL_LABELS, ORDER_STATUS_LABELS } from '../../../shared/constants';
import {
  AreaTrendChart,
  Badge,
  Button,
  GlassPanel,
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
    return (
      <div className="space-y-6 animate-fade-up">
        <div className="h-14 w-64 rounded-2xl glass-card animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="h-36 rounded-[20px] glass-card animate-pulse" />
          <div className="h-36 rounded-[20px] glass-card animate-pulse" />
          <div className="h-36 rounded-[20px] glass-wine-hero animate-pulse" />
        </div>
        <div className="h-72 rounded-[20px] glass-panel animate-pulse" />
      </div>
    );
  }

  const dailyChartPoints = (data.analytics?.dailySeries || []).map((d: any) => ({
    label: d.day_label,
    value: Number(d.gross_cents || 0),
  }));

  return (
    <div className="space-y-7 animate-fade-up">
      {/* Cabeçalho Executivo */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E5E3DF]">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#702C3B] mb-1">
            Painel operacional
          </p>
          <h1 className="text-2xl sm:text-[32px] font-extrabold tracking-tight text-[#252525] leading-tight">
            {data.restaurant.name}
          </h1>
          <p className="mt-1 text-sm text-[#6B6B6B]">Resumo em tempo real da operação de hoje</p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <Link to={`/${data.restaurant.slug}`} target="_blank">
            <Button variant="secondary" size="sm">
              Abrir loja <ExternalLink className="h-3.5 w-3.5" />
            </Button>
          </Link>
          <Link to="/app/pedidos">
            <Button size="sm">
              Ver pedidos ({data.activeOrders.length})
            </Button>
          </Link>
        </div>
      </div>

      {/* Indicadores Principais com Hierarquia de Profundidade em Vidro */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* Vendas Hoje — Vidro escuro translúcido */}
        <GlassPanel variant="panel" className="p-6 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-[0.12em] text-[#6B6B6B]">
              Vendas hoje
            </span>
            <span className="h-8 w-8 rounded-xl bg-[#F4ECEE] border border-[#E4CDD2] flex items-center justify-center text-[#702C3B]">
              <TrendingUp className="h-4 w-4" strokeWidth={1.85} />
            </span>
          </div>
          <div>
            <p className="font-display text-3xl sm:text-[34px] font-extrabold tracking-tight tabular-nums text-[#252525] leading-none">
              {formatBRL(data.financialToday.grossCents)}
            </p>
            <p className="mt-2 text-xs text-[#6B6B6B]">
              Faturamento acumulado no dia
            </p>
          </div>
        </GlassPanel>

        {/* Pedidos Hoje — Vidro escuro translúcido */}
        <GlassPanel variant="panel" className="p-6 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-[0.12em] text-[#6B6B6B]">
              Pedidos hoje
            </span>
            <span className="h-8 w-8 rounded-xl bg-[#F4ECEE] border border-[#E4CDD2] flex items-center justify-center text-[#702C3B]">
              <ShoppingBag className="h-4 w-4" strokeWidth={1.85} />
            </span>
          </div>
          <div>
            <div className="flex items-baseline gap-3">
              <p className="font-display text-3xl sm:text-[34px] font-extrabold tracking-tight tabular-nums text-[#252525] leading-none">
                {data.financialToday.ordersCount}
              </p>
              {data.activeOrders.length > 0 && (
                <Badge tone="bordo">{data.activeOrders.length} em andamento</Badge>
              )}
            </div>
            <p className="mt-2 text-xs text-[#6B6B6B]">
              Pedidos recebidos nos seus canais
            </p>
          </div>
        </GlassPanel>

        {/* Economia com Taxas — Destaque Principal em Vidro Bordô Iluminado */}
        <Link to="/app/minha-economia" className="block group focus:outline-none">
          <GlassPanel
            variant="cream"
            className="p-6 h-full flex flex-col justify-between gap-4 hover:border-[#F7EDDB]/35"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-[0.12em] text-[#F7EDDB]/80 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-[#F7EDDB]" strokeWidth={1.85} />
                Economia com taxas
              </span>
              <span className="h-8 w-8 rounded-xl bg-[#F7EDDB]/14 border border-[#F7EDDB]/22 flex items-center justify-center text-[#F7EDDB] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5">
                <ArrowUpRight className="h-4 w-4" strokeWidth={2} />
              </span>
            </div>
            <div>
              <p className="font-display text-3xl sm:text-[36px] font-extrabold tracking-tight tabular-nums text-[#F7EDDB] leading-none">
                {formatBRL(data.savingsMonth.estimatedSavingsCents)}
              </p>
              <p className="mt-2 text-xs text-[#F7EDDB]/70">
                Preservado em comissões neste mês
              </p>
            </div>
          </GlassPanel>
        </Link>
      </section>

      {/* Pedidos em andamento + Situação operacional */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 surface-elevated overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-[#E5E3DF] flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-[#252525]">Pedidos em andamento</h2>
              <p className="text-xs text-[#6B6B6B] mt-0.5">Acompanhe a fila ativa em tempo real</p>
            </div>
            <Link
              to="/app/pedidos"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#702C3B] hover:underline"
            >
              Ver todos <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {data.activeOrders.length === 0 ? (
            <div className="py-14 px-6 text-center flex-1 flex flex-col items-center justify-center">
              <div className="h-12 w-12 rounded-2xl bg-[#F4ECEE] border border-[#E4CDD2] flex items-center justify-center text-[#702C3B] mb-3.5">
                <ClipboardList className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <p className="text-sm font-semibold text-[#252525]">Nenhum pedido em andamento agora</p>
              <p className="mt-1 text-xs text-[#6B6B6B] max-w-xs">
                Assim que um cliente fizer um pedido no cardápio, WhatsApp ou salão, ele aparecerá aqui.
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
                    className="px-6 py-3.5 flex items-center justify-between gap-3 hover:bg-[#FAF9F7] transition-colors"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <img
                        src={img}
                        alt={o.customer_name}
                        className="h-11 w-11 rounded-xl object-cover border border-[#EFECE6] shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#252525] truncate">
                          <span className="text-[#702C3B] font-bold tabular-nums mr-1.5">
                            #{o.order_number}
                          </span>
                          {o.customer_name}
                        </p>
                        <p className="text-xs text-[#6B6B6B] truncate mt-0.5">
                          {ORDER_CHANNEL_LABELS[o.channel] || o.channel} · {formatTimeAgoMinutes(o.created_at)} min
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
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

        <section className="hairline-card p-6 flex flex-col justify-between gap-5">
          <div>
            <h2 className="text-base font-bold text-[#252525]">Status operacional</h2>
            <p className="text-xs text-[#6B6B6B] mt-0.5 mb-4">Canais e dispositivos conectados</p>
            <div className="divide-y divide-[#E5E3DF] text-sm">
              <div className="py-3 flex items-center justify-between">
                <span className="text-[#6B6B6B]">Loja online</span>
                <StatusDot
                  active={data.operational.storeActive}
                  label={data.operational.storeActive ? 'Aberta' : 'Oculta'}
                />
              </div>
              <div className="py-3 flex items-center justify-between">
                <span className="text-[#6B6B6B]">WhatsApp</span>
                <StatusDot active={true} label="Ativo" />
              </div>
              <div className="py-3 flex items-center justify-between">
                <span className="text-[#6B6B6B]">Impressora</span>
                <StatusDot
                  active={data.operational.printBridgeOnline}
                  label={data.operational.printBridgeOnline ? 'Conectada' : 'Offline'}
                />
              </div>
              <div className="py-3 flex items-center justify-between">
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

      {/* Gráfico fluido de vendas dos últimos 7 dias */}
      <section className="surface-elevated p-6 sm:p-7">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 className="text-base font-bold text-[#252525]">Vendas nos últimos 7 dias</h2>
            <p className="text-xs text-[#6B6B6B] mt-0.5">Evolução diária do faturamento</p>
          </div>
          <Link
            to="/app/financeiro"
            className="text-xs font-semibold text-[#702C3B] hover:underline inline-flex items-center gap-1"
          >
            Relatório completo <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <AreaTrendChart data={dailyChartPoints} formatValue={(v) => formatBRL(v)} height={204} />
      </section>
    </div>
  );
}
