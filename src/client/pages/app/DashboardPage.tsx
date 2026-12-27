import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL, formatTimeAgoMinutes } from '../../../shared/utils';
import { ORDER_CHANNEL_LABELS, ORDER_STATUS_LABELS } from '../../../shared/constants';
import {
  AreaTrendChart,
  Badge,
  Button,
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
    return <div className="py-12 text-sm text-[#6B6B6B]">Carregando...</div>;
  }

  const dailyChartPoints = (data.analytics?.dailySeries || []).map((d: any) => ({
    label: d.day_label,
    value: Number(d.gross_cents || 0),
  }));

  return (
    <div className="space-y-6">
      {/* Cabeçalho simples */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#252525]">{data.restaurant.name}</h1>
          <p className="text-sm text-[#6B6B6B]">Resumo de hoje</p>
        </div>
        <div className="flex items-center gap-2">
          <Link to={`/${data.restaurant.slug}`} target="_blank">
            <Button variant="secondary" size="sm">
              Abrir loja <ExternalLink className="h-3.5 w-3.5" />
            </Button>
          </Link>
          <Link to="/app/pedidos">
            <Button size="sm">Ver pedidos ({data.activeOrders.length})</Button>
          </Link>
        </div>
      </div>

      {/* Resumo simples: Vendas Hoje e Economia no Mês */}
      <section className="rounded-2xl bg-[#5B1728] text-white grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-white/15 overflow-hidden">
        <div className="p-6">
          <p className="text-xs text-white/75">Vendas hoje</p>
          <p className="mt-1 font-display text-3xl font-extrabold tabular-nums">
            {formatBRL(data.financialToday.grossCents)}
          </p>
        </div>
        <div className="p-6">
          <p className="text-xs text-white/75">Pedidos hoje</p>
          <p className="mt-1 font-display text-3xl font-extrabold tabular-nums">
            {data.financialToday.ordersCount}
          </p>
        </div>
        <div className="p-6 bg-[#3D0D1B]">
          <p className="text-xs text-white/75">Economia com taxas no mês</p>
          <p className="mt-1 font-display text-3xl font-extrabold tabular-nums">
            {formatBRL(data.savingsMonth.estimatedSavingsCents)}
          </p>
        </div>
      </section>

      {/* Pedidos em andamento + Situação operacional */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 surface-elevated overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E5E3DF] flex items-center justify-between">
            <h2 className="text-base font-bold text-[#252525]">Pedidos em andamento</h2>
            <Link to="/app/pedidos" className="text-xs font-bold text-[#5B1728] hover:underline">
              Ver todos
            </Link>
          </div>

          {data.activeOrders.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#6B6B6B]">
              Nenhum pedido em andamento agora.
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
                    className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[#FAF9F7]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={img}
                        alt={o.customer_name}
                        className="h-10 w-10 rounded-xl object-cover border border-[#EFECE6] shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#252525] truncate">
                          <span className="text-[#5B1728] tabular-nums mr-1.5">#{o.order_number}</span>
                          {o.customer_name}
                        </p>
                        <p className="text-xs text-[#6B6B6B] truncate">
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
                      <span className="text-sm font-extrabold tabular-nums text-[#252525]">
                        {formatBRL(o.total_cents)}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        <section className="surface-elevated p-5 space-y-3">
          <h2 className="text-base font-bold text-[#252525]">Status da loja</h2>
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
          <Link to="/app/configuracoes" className="block pt-2">
            <Button variant="secondary" size="sm" className="w-full">
              Personalizar banner e cor da loja
            </Button>
          </Link>
        </section>
      </div>

      {/* Gráfico limpo de vendas dos últimos 7 dias */}
      <section className="surface-elevated p-6">
        <h2 className="text-base font-bold text-[#252525] mb-4">Vendas nos últimos 7 dias</h2>
        <AreaTrendChart data={dailyChartPoints} formatValue={(v) => formatBRL(v)} height={185} />
      </section>
    </div>
  );
}
