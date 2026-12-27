import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL, parseBRLToCents } from '../../../shared/utils';
import { ORDER_CHANNEL_LABELS, PAYMENT_METHOD_LABELS } from '../../../shared/constants';
import {
  AreaTrendChart,
  Badge,
  Button,
  Field,
  HorizontalDistributionChart,
  Input,
  Modal,
  PageHeader,
  Select,
  Tabs,
  useToast,
} from '../../design-system';

export function FinancePage() {
  const { toast } = useToast();
  const [period, setPeriod] = useState('month');
  const [tab, setTab] = useState('summary');
  const [data, setData] = useState<any>(null);
  const [expOpen, setExpOpen] = useState(false);
  const [expForm, setExpForm] = useState({
    category: 'Insumos',
    description: '',
    amount: '',
    dueDate: new Date().toISOString().slice(0, 10),
    status: 'pending',
  });

  const load = () => {
    apiFetch(`/api/v1/tenant/finance/overview?period=${period}`).then(setData).catch(() => undefined);
  };

  useEffect(() => {
    load();
  }, [period]);

  async function saveExpense(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/v1/tenant/finance/expenses', {
      method: 'POST',
      json: {
        category: expForm.category,
        description: expForm.description,
        amountCents: parseBRLToCents(expForm.amount),
        dueDate: expForm.dueDate,
        status: expForm.status,
      },
    });
    setExpOpen(false);
    toast('Despesa lançada.', 'success');
    load();
  }

  async function markPaid(id: string) {
    await apiFetch(`/api/v1/tenant/finance/expenses/${id}/pay`, { method: 'PATCH' });
    toast('Despesa marcada como paga.', 'success');
    load();
  }

  if (!data) return <div className="py-12 text-sm text-[#6B6B6B]">Carregando financeiro...</div>;
  const s = data.summary;

  const revenueSeries = (data.dailySeries || []).map((d: any) => ({
    label: d.label,
    value: Number(d.revenue_cents || 0),
    secondaryValue: Number(d.orders_count || 0),
  }));

  return (
    <div className="space-y-7 animate-fade-up">
      <PageHeader
        eyebrow="Gestão Financeira"
        title="Financeiro e Relatórios"
        description="Separação rigorosa entre faturamento bruto, receita líquida, despesas e resultado operacional em centavos inteiros."
        actions={
          <>
            <Select className="w-40" value={period} onChange={(e) => setPeriod(e.target.value)}>
              <option value="today">Hoje</option>
              <option value="week">Últimos 7 dias</option>
              <option value="month">Este mês</option>
              <option value="year">Este ano</option>
            </Select>
            <Button onClick={() => setExpOpen(true)}>
              <Plus className="h-4 w-4" /> Nova despesa
            </Button>
          </>
        }
      />

      {/* Resumo Financeiro Consolidado com Presença Visual */}
      <section className="rounded-3xl overflow-hidden border border-[#E5E3DF] bg-white">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E5E3DF]">
          <div className="p-6">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#6B6B6B]">Faturamento bruto</p>
            <p className="mt-2 font-display text-2xl sm:text-3xl font-extrabold tabular-nums text-[#252525]">
              {formatBRL(s.grossRevenueCents)}
            </p>
            <p className="mt-1 text-xs text-[#6B6B6B] tabular-nums">{s.validOrders} pedidos válidos</p>
          </div>
          <div className="p-6">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#6B6B6B]">Receita líquida</p>
            <p className="mt-2 font-display text-2xl sm:text-3xl font-extrabold tabular-nums text-[#252525]">
              {formatBRL(s.netRevenueCents)}
            </p>
            <p className="mt-1 text-xs text-[#6B6B6B] tabular-nums">
              Ticket médio {formatBRL(s.averageTicketCents)}
            </p>
          </div>
          <div className="p-6">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#6B6B6B]">Despesas no período</p>
            <p className="mt-2 font-display text-2xl sm:text-3xl font-extrabold tabular-nums text-[#9B2226]">
              {formatBRL(s.totalExpensesCents)}
            </p>
            <p className="mt-1 text-xs text-[#6B6B6B] tabular-nums">
              Pagas: {formatBRL(s.paidExpensesCents)}
            </p>
          </div>
          <div className="p-6 bg-[#5B1728] text-white">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#E8C5CD]">
              Resultado operacional
            </p>
            <p className="mt-2 font-display text-2xl sm:text-3xl font-extrabold tabular-nums text-white">
              {formatBRL(s.estimatedOperatingResultCents)}
            </p>
            <p className="mt-1 text-xs text-white/75">Receita líquida menos despesas</p>
          </div>
        </div>
      </section>

      {/* Gráfico de Evolução Diária */}
      <section className="surface-elevated p-6 sm:p-7">
        <div className="mb-4">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#702C3B]">Curva de receita</p>
          <h2 className="text-lg font-bold text-[#252525]">Evolução diária (últimos 7 dias)</h2>
        </div>
        <AreaTrendChart
          data={revenueSeries}
          formatValue={(v) => formatBRL(v)}
          formatSecondary={(c) => `${c} pedidos`}
          height={210}
        />
      </section>

      <Tabs
        tabs={[
          { id: 'summary', label: 'Canais, pagamentos e produtos' },
          { id: 'expenses', label: 'Despesas e contas a pagar', count: data.expenses.length },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'summary' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="surface-elevated p-6 space-y-4">
            <h2 className="text-base font-bold text-[#252525]">Vendas por canal</h2>
            <HorizontalDistributionChart
              items={data.byChannel.map((c: any) => ({
                key: c.channel,
                label: ORDER_CHANNEL_LABELS[c.channel] || c.channel,
                value: Number(c.total_cents || 0),
                countLabel: `${c.orders_count} ped.`,
              }))}
              formatValue={(v) => formatBRL(v)}
            />
          </section>

          <section className="surface-elevated p-6 space-y-4">
            <h2 className="text-base font-bold text-[#252525]">Formas de pagamento</h2>
            <HorizontalDistributionChart
              items={data.byPayment.map((p: any) => ({
                key: p.payment_method,
                label: PAYMENT_METHOD_LABELS[p.payment_method] || p.payment_method,
                value: Number(p.total_cents || 0),
                countLabel: `${p.orders_count} ped.`,
              }))}
              formatValue={(v) => formatBRL(v)}
            />
          </section>

          <section className="lg:col-span-2 surface-elevated p-6 space-y-4">
            <h2 className="text-base font-bold text-[#252525]">Produtos com maior faturamento</h2>
            <div className="divide-y divide-[#E5E3DF]">
              {data.topProducts.map((tp: any, idx: number) => (
                <div key={tp.product_name} className="py-3 flex items-center justify-between text-sm">
                  <div className="flex items-center gap-3">
                    <span className="h-6 w-6 rounded-full bg-[#F4ECEE] text-[#5B1728] text-xs font-bold flex items-center justify-center tabular-nums">
                      {idx + 1}
                    </span>
                    <span className="font-semibold text-[#252525]">{tp.product_name}</span>
                    <span className="text-xs text-[#6B6B6B] tabular-nums">{tp.qty} un. vendidas</span>
                  </div>
                  <span className="tabular-nums font-bold text-[#5B1728]">{formatBRL(tp.revenue_cents)}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : (
        <div className="surface-elevated overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#E5E3DF] bg-[#FAF9F7] text-left text-xs text-[#6B6B6B]">
                <th className="py-3.5 px-5 font-semibold">Descrição</th>
                <th className="py-3.5 px-5 font-semibold">Categoria</th>
                <th className="py-3.5 px-5 font-semibold">Vencimento</th>
                <th className="py-3.5 px-5 font-semibold">Valor</th>
                <th className="py-3.5 px-5 font-semibold">Status</th>
                <th className="py-3.5 px-5 text-right font-semibold">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E3DF]">
              {data.expenses.map((e: any) => (
                <tr key={e.id} className="hover:bg-[#FAF9F7]">
                  <td className="py-3.5 px-5 font-semibold text-[#252525]">{e.description}</td>
                  <td className="py-3.5 px-5 text-xs text-[#6B6B6B]">{e.category}</td>
                  <td className="py-3.5 px-5 text-xs tabular-nums">{e.due_date}</td>
                  <td className="py-3.5 px-5 font-bold tabular-nums">{formatBRL(e.amount_cents)}</td>
                  <td className="py-3.5 px-5">
                    <Badge tone={e.status === 'paid' ? 'success' : 'warning'}>
                      {e.status === 'paid' ? 'Paga' : 'Pendente'}
                    </Badge>
                  </td>
                  <td className="py-3.5 px-5 text-right">
                    {e.status !== 'paid' && (
                      <Button variant="secondary" size="sm" onClick={() => markPaid(e.id)}>
                        Marcar paga
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={expOpen} onClose={() => setExpOpen(false)} title="Lançar despesa">
        <form onSubmit={saveExpense} className="space-y-4">
          <Field label="Descrição">
            <Input
              required
              value={expForm.description}
              onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Categoria">
              <Select
                value={expForm.category}
                onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
              >
                <option>Insumos</option>
                <option>Fixas</option>
                <option>Equipe</option>
                <option>Marketing</option>
                <option>Embalagens</option>
                <option>Outros</option>
              </Select>
            </Field>
            <Field label="Valor (R$)">
              <Input
                required
                value={expForm.amount}
                onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })}
              />
            </Field>
            <Field label="Vencimento">
              <Input
                type="date"
                required
                value={expForm.dueDate}
                onChange={(e) => setExpForm({ ...expForm, dueDate: e.target.value })}
              />
            </Field>
            <Field label="Status">
              <Select
                value={expForm.status}
                onChange={(e) => setExpForm({ ...expForm, status: e.target.value })}
              >
                <option value="pending">Pendente</option>
                <option value="paid">Paga</option>
              </Select>
            </Field>
          </div>
          <Button type="submit" className="w-full">
            Salvar despesa
          </Button>
        </form>
      </Modal>
    </div>
  );
}
