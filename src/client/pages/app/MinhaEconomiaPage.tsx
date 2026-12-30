import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { formatBRL } from '../../../shared/utils';
import { BarMetricChart, Button, Field, Input, PageHeader, useToast } from '../../design-system';

export function MinhaEconomiaPage() {
  const { toast } = useToast();
  const [period, setPeriod] = useState('month');
  const [data, setData] = useState<any>(null);
  const [rateInput, setRateInput] = useState('12');

  const load = (p = period) => {
    apiFetch(`/api/v1/tenant/minha-economia?period=${p}`)
      .then((d) => {
        setData(d);
        setRateInput(String(d.referenceCommissionPercent));
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    load(period);
  }, [period]);

  async function saveRate(e: React.FormEvent) {
    e.preventDefault();
    const num = Number(rateInput.replace(',', '.'));
    await apiFetch('/api/v1/tenant/minha-economia/config', {
      method: 'PATCH',
      json: { referenceCommissionPercent: num },
    });
    toast('Taxa de comissão de referência atualizada.', 'success');
    load(period);
  }

  if (!data) return <div className="py-12 text-sm text-[#6B6B6B]">Calculando estimativa...</div>;

  const historyBars = [...(data.history || [])]
    .reverse()
    .map((h: any) => ({
      label: h.month,
      value: Number(h.estimatedSavingsCents || 0),
    }));

  return (
    <div className="space-y-8 max-w-5xl animate-fade-up">
      <PageHeader
        eyebrow="Inteligência Comercial"
        title="Minha Economia"
        description="Estimativa transparente das comissões de marketplaces preservadas nas vendas pelos seus canais próprios."
      />

      {/* Seletor limpo de período */}
      <div className="inline-flex flex-wrap gap-1 bg-white border border-[#E5E3DF] rounded-xl p-1.5 text-xs">
        {[
          ['today', 'Hoje'],
          ['week', 'Semana'],
          ['month', 'Mês'],
          ['year', 'Ano'],
          ['all', 'Desde o início'],
        ].map(([k, label]) => (
          <button
            key={k}
            onClick={() => setPeriod(k)}
            className={`px-4 py-2 rounded-lg font-semibold cursor-pointer transition-colors ${
              period === k ? 'bg-[#5B1728] text-white' : 'text-[#6B6B6B] hover:text-[#252525]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Destaque principal em Liquid Glass Bordô/Creme */}
      <section className="glass-cream-accent p-8 sm:p-10 space-y-8">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#F7EDDB]/80">
            Economia estimada no período
          </p>
          <p className="mt-3 font-display text-5xl sm:text-6xl font-extrabold tracking-tight tabular-nums text-[#F7EDDB]">
            {formatBRL(data.estimatedSavingsCents)}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-7 border-t border-[#F7EDDB]/15">
          <div>
            <p className="text-xs text-[#F7EDDB]/65">Volume direto elegível</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#F7EDDB]">
              {formatBRL(data.eligibleVolumeCents)}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#F7EDDB]/65">Pedidos nos canais próprios</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#F7EDDB]">
              {data.eligibleOrdersCount}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#F7EDDB]/65">Taxa de referência configurada</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#F7EDDB]">
              {data.referenceCommissionPercent}%
            </p>
          </div>
        </div>
      </section>

      {/* Gráfico de barras e histórico mensal */}
      {historyBars.length > 0 && (
        <section className="surface-elevated p-6 sm:p-8 space-y-6">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#702C3B]">Histórico</p>
            <h2 className="text-lg font-bold text-[#252525]">Economia estimada mês a mês</h2>
          </div>
          <BarMetricChart data={historyBars} formatValue={(v) => formatBRL(v)} height={190} />
          <div className="divide-y divide-[#E5E3DF] border-t border-[#E5E3DF]">
            {data.history.map((h: any) => (
              <div key={h.month} className="py-3.5 flex items-center justify-between text-sm">
                <span className="font-semibold tabular-nums text-[#252525]">
                  {h.month} <span className="text-xs font-normal text-[#6B6B6B]">({h.ordersCount} pedidos)</span>
                </span>
                <div className="text-right tabular-nums">
                  <span className="text-xs text-[#6B6B6B] mr-4">Volume: {formatBRL(h.volumeCents)}</span>
                  <span className="font-bold text-[#5B1728]">{formatBRL(h.estimatedSavingsCents)}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Configuração simples da taxa */}
      <form
        onSubmit={saveRate}
        className="surface-elevated p-6 flex flex-col sm:flex-row sm:items-end gap-4"
      >
        <div className="flex-1">
          <Field
            label="Taxa de comissão de referência (%)"
            hint="Altere conforme a comissão média cobrada pelos aplicativos de mercado na sua região."
          >
            <Input
              type="number"
              step="0.5"
              min="0"
              max="40"
              value={rateInput}
              onChange={(e) => setRateInput(e.target.value)}
            />
          </Field>
        </div>
        <Button type="submit" size="lg">
          Atualizar referência
        </Button>
      </form>

      <p className="text-xs text-[#6B6B6B] leading-relaxed">
        <strong>Metodologia transparente:</strong> {data.methodology}
      </p>
    </div>
  );
}
