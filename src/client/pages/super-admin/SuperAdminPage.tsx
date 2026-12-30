import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  LayoutDashboard,
  Store,
  Sparkles,
  CreditCard,
  Layers,
  ShieldCheck,
  SlidersHorizontal,
  LogOut,
  Search,
  Menu,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { formatBRL, formatDateTimeBR, parseBRLToCents } from '../../../shared/utils';
import {
  AreaTrendChart,
  Badge,
  BarMetricChart,
  Button,
  Field,
  GlassSkeleton,
  HorizontalDistributionChart,
  Input,
  Modal,
  PageHeader,
  Select,
  StatusDot,
  useToast,
} from '../../design-system';

const SUPER_NAV = [
  {
    group: 'Operação SaaS',
    items: [
      { to: '/super-admin', label: 'Visão geral', icon: LayoutDashboard, exact: true },
      { to: '/super-admin/restaurantes', label: 'Restaurantes', icon: Store },
      { to: '/super-admin/assinaturas', label: 'Assinaturas', icon: Sparkles },
      { to: '/super-admin/pagamentos', label: 'Pagamentos', icon: CreditCard },
    ],
  },
  {
    group: 'Governança',
    items: [
      { to: '/super-admin/planos', label: 'Planos', icon: Layers },
      { to: '/super-admin/auditoria', label: 'Auditoria', icon: ShieldCheck },
      { to: '/super-admin/configuracoes', label: 'Configurações', icon: SlidersHorizontal },
    ],
  },
];

const SUB_STATUS_LABELS: Record<string, string> = {
  trial: 'Trial grátis',
  active: 'Ativa',
  pending: 'Pendente',
  past_due: 'Inadimplente',
  suspended: 'Suspensa',
  cancelled: 'Cancelada',
  expired: 'Expirada',
};

const PAY_STATUS_LABELS: Record<string, string> = {
  paid: 'Pago',
  pending: 'Pendente',
  overdue: 'Atrasado',
  cancelled: 'Cancelado',
  refunded: 'Estornado',
  processing: 'Em processamento',
  void: 'Anulado',
  sandbox_pending: 'Sandbox pendente',
};

function subStatusTone(status?: string): 'success' | 'bordo' | 'warning' | 'danger' | 'neutral' {
  switch (status) {
    case 'active':
      return 'success';
    case 'trial':
      return 'bordo';
    case 'pending':
      return 'warning';
    case 'past_due':
    case 'suspended':
    case 'cancelled':
    case 'expired':
      return 'danger';
    default:
      return 'neutral';
  }
}

function payStatusTone(status?: string): 'success' | 'bordo' | 'warning' | 'danger' | 'neutral' {
  switch (status) {
    case 'paid':
      return 'success';
    case 'pending':
    case 'processing':
    case 'sandbox_pending':
      return 'warning';
    case 'overdue':
    case 'cancelled':
      return 'danger';
    case 'refunded':
      return 'bordo';
    default:
      return 'neutral';
  }
}

function formatDateShort(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('pt-BR');
  } catch {
    return '—';
  }
}

// ============================================================================
// MODAL REUTILIZÁVEL DE LIBERAÇÃO / GESTÃO DE TESTE GRÁTIS
// ============================================================================
function TrialControlModal({
  open,
  onClose,
  restaurant,
  defaultDays = 60,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  restaurant: { id: string; name: string } | null;
  defaultDays?: number;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [operation, setOperation] = useState<'grant' | 'extend' | 'end_early' | 'convert_pro'>('grant');
  const [durationDays, setDurationDays] = useState(defaultDays);
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [reason, setReason] = useState('Liberação comercial de período de teste pelo Super Admin');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDurationDays(defaultDays || 60);
    setOperation('grant');
    setEndDate('');
  }, [restaurant?.id, defaultDays]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!restaurant) return;
    setSaving(true);
    try {
      await apiFetch(`/api/v1/super-admin/restaurants/${restaurant.id}/trial`, {
        method: 'POST',
        json: {
          operation,
          durationDays: endDate ? undefined : Number(durationDays),
          startDate: operation === 'grant' && startDate ? new Date(`${startDate}T12:00:00`).toISOString() : undefined,
          endDate: endDate ? new Date(`${endDate}T23:59:59`).toISOString() : undefined,
          billingCycle,
          reason,
        },
      });
      toast(`Operação de trial aplicada em ${restaurant.name}.`, 'success');
      onSaved();
      onClose();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={restaurant ? `Controle de Teste Grátis · ${restaurant.name}` : 'Controle de Teste Grátis'}
      description="O período de teste libera todas as funcionalidades do Pedi, exceto integração e IA de WhatsApp."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <Field label="Operação">
          <Select value={operation} onChange={(e) => setOperation(e.target.value as any)}>
            <option value="grant">Liberar / reiniciar período de teste grátis</option>
            <option value="extend">Estender período de teste atual</option>
            <option value="convert_pro">Converter imediatamente para Plano Pro</option>
            <option value="end_early">Encerrar teste grátis antecipadamente</option>
          </Select>
        </Field>

        {(operation === 'grant' || operation === 'extend') && (
          <>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: '15 dias', val: 15 },
                { label: '30 dias (1 mês)', val: 30 },
                { label: '60 dias (2 meses padrão)', val: 60 },
                { label: '90 dias (3 meses)', val: 90 },
              ].map((p) => (
                <button
                  key={p.val}
                  type="button"
                  onClick={() => {
                    setDurationDays(p.val);
                    setEndDate('');
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                    durationDays === p.val && !endDate
                      ? 'bg-[#6B1A30] border-[#F7EDDB]/25 text-[#F7EDDB]'
                      : 'border-[#E5E3DF] text-[#6B6B6B] hover:text-[#252525]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {operation === 'grant' && (
                <Field label="Data de início">
                  <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                </Field>
              )}
              <Field label={operation === 'extend' ? 'Dias adicionais' : 'Duração (dias)'}>
                <Input
                  type="number"
                  min={1}
                  max={730}
                  value={durationDays}
                  onChange={(e) => setDurationDays(Number(e.target.value) || 60)}
                />
              </Field>
              <Field label="Ou data fixa de expiração">
                <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </Field>
            </div>
          </>
        )}

        {operation === 'convert_pro' && (
          <Field label="Ciclo do Plano Pro">
            <Select value={billingCycle} onChange={(e) => setBillingCycle(e.target.value as any)}>
              <option value="monthly">Plano Pro Mensal (R$ 89,90/mês)</option>
              <option value="yearly">Plano Pro Anual (R$ 838,80/ano · equiv. R$ 69,90/mês)</option>
            </Select>
          </Field>
        )}

        {operation === 'end_early' && (
          <div className="rounded-xl border border-[#F1CDCF] bg-[#FDEEEF] p-3.5 text-xs text-[#9B2226]">
            Confirmação: o teste grátis de <strong>{restaurant?.name}</strong> será encerrado imediatamente e o status passará para expirado.
          </div>
        )}

        <Field label="Justificativa registrada em auditoria">
          <Input
            required
            minLength={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Motivo comercial ou operacional..."
          />
        </Field>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Aplicando...' : 'Confirmar operação'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ============================================================================
// 1. VISÃO GERAL — DASHBOARD EXECUTIVO DO SAAS
// ============================================================================
function SuperOverviewSection() {
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    apiFetch('/api/v1/super-admin/dashboard').then(setData).catch(() => undefined);
  }, []);

  if (!data) return <GlassSkeleton rows={4} cards={4} />;

  const m = data.metrics;
  const c = data.charts;

  return (
    <div className="space-y-8 animate-fade-up">
      <PageHeader
        eyebrow="Centro de Comando Pedi"
        title="Visão Geral da Plataforma"
        description="Indicadores reais consolidados de todos os restaurantes, receitas recorrentes, conversão de trials e saúde comercial."
        actions={
          <Link to="/super-admin/restaurantes">
            <Button size="sm">Gerenciar restaurantes</Button>
          </Link>
        }
      />

      {/* Bloco Financeiro Recorrente Principal */}
      <section className="glass-surface-primary overflow-hidden grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#F7EDDB]/[0.07]">
        <div className="p-6 bg-[#6B1A30]/28">
          <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-[#F7EDDB]/80">
            MRR (Receita Mensal Recorrente)
          </p>
          <p className="mt-3 font-display text-3xl sm:text-4xl font-extrabold tabular-nums text-[#F7EDDB]">
            {formatBRL(m.mrrCents)}
          </p>
          <p className="mt-2 text-xs text-[#F7EDDB]/70">Contratos Pro ativos pagantes</p>
        </div>

        <div className="p-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-[#6B6B6B]">
            ARR Estimado
          </p>
          <p className="mt-3 font-display text-3xl sm:text-4xl font-extrabold tabular-nums text-[#252525]">
            {formatBRL(m.arrCents)}
          </p>
          <p className="mt-2 text-xs text-[#6B6B6B]">Projeção anualizada (12x MRR)</p>
        </div>

        <div className="p-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-[#6B6B6B]">
            Receita recebida no mês
          </p>
          <p className="mt-3 font-display text-3xl sm:text-4xl font-extrabold tabular-nums text-[#252525]">
            {formatBRL(m.revenueReceivedMonthCents)}
          </p>
          <p className="mt-2 text-xs text-[#6B6B6B]">
            No ano: {formatBRL(m.revenueReceivedYearCents)}
          </p>
        </div>

        <div className="p-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-[#6B6B6B]">
            Conversão Trial → Pagante
          </p>
          <p className="mt-3 font-display text-3xl sm:text-4xl font-extrabold tabular-nums text-[#252525]">
            {m.trialConversionRatePercent}%
          </p>
          <p className="mt-2 text-xs text-[#6B6B6B]">Contas reais convertidas ao Pro</p>
        </div>
      </section>

      {/* Grade de 8 Indicadores Operacionais da Base de Restaurantes */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {[
          { label: 'Total cadastrados', val: m.totalRestaurants, sub: `${m.newRestaurantsMonth} novos no mês` },
          { label: 'Restaurantes ativos', val: m.activeRestaurants, sub: 'Operação habilitada' },
          { label: 'Em teste grátis', val: m.trialRestaurants, sub: `${m.expiredTrials} trials expirados` },
          { label: 'Assinatura Pro', val: m.proRestaurants, sub: 'Mensal + Anual' },
          { label: 'Inadimplentes', val: m.overdueRestaurants, sub: 'Cobrança vencida' },
          { label: 'Suspensos', val: m.suspendedRestaurants, sub: 'Acesso bloqueado' },
          { label: 'Novos no mês', val: m.newRestaurantsMonth, sub: 'Cadastros no mês atual' },
          { label: 'Cancelamentos no mês', val: m.cancellationsMonth, sub: 'Churn mensal' },
        ].map((item) => (
          <div key={item.label} className="glass-surface-secondary p-5 flex flex-col justify-between gap-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B6B6B]">
              {item.label}
            </span>
            <div>
              <p className="font-display text-2xl sm:text-3xl font-extrabold tabular-nums text-[#252525]">
                {item.val}
              </p>
              <p className="text-xs text-[#6B6B6B] mt-1">{item.sub}</p>
            </div>
          </div>
        ))}
      </section>

      {/* Gráficos Executivos */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="glass-surface-primary p-6 space-y-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-[#702C3B]">
              Receita líquida SaaS
            </p>
            <h2 className="text-base font-bold text-[#252525] mt-0.5">Evolução da receita recebida</h2>
          </div>
          <AreaTrendChart
            theme="dark"
            data={c.revenueSeries}
            formatValue={(v) => formatBRL(v)}
            height={196}
          />
        </section>

        <section className="glass-surface-primary p-6 space-y-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-[#702C3B]">
              Expansão da base
            </p>
            <h2 className="text-base font-bold text-[#252525] mt-0.5">
              Evolução de restaurantes cadastrados
            </h2>
          </div>
          <BarMetricChart
            theme="dark"
            data={c.signupsSeries}
            formatValue={(v) => `${v} lojas`}
            height={196}
          />
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="glass-surface-secondary p-6 space-y-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-[#702C3B]">
              Conversão
            </p>
            <h2 className="text-base font-bold text-[#252525] mt-0.5">Conversões Trial para Pro</h2>
          </div>
          <BarMetricChart
            theme="dark"
            data={c.conversionsSeries}
            formatValue={(v) => `${v}`}
            height={170}
          />
        </section>

        <section className="glass-surface-secondary p-6 space-y-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-[#702C3B]">
              Retenção
            </p>
            <h2 className="text-base font-bold text-[#252525] mt-0.5">Cancelamentos ao longo do tempo</h2>
          </div>
          <BarMetricChart
            theme="dark"
            data={c.cancellationsSeries}
            formatValue={(v) => `${v}`}
            height={170}
          />
        </section>

        <section className="glass-surface-secondary p-6 space-y-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-[#702C3B]">
              Mix comercial
            </p>
            <h2 className="text-base font-bold text-[#252525] mt-0.5">Distribuição dos planos</h2>
          </div>
          <HorizontalDistributionChart
            items={c.planDistribution}
            formatValue={(v) => `${v} ${v === 1 ? 'loja' : 'lojas'}`}
          />
        </section>
      </div>
    </div>
  );
}

// ============================================================================
// 2. GERENCIAMENTO DE RESTAURANTES (TABELA + FILTROS + BUSCA)
// ============================================================================
function SuperRestaurantsSection() {
  const navigate = useNavigate();
  const [restaurants, setRestaurants] = useState<any[]>([]);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [trialTarget, setTrialTarget] = useState<{ id: string; name: string } | null>(null);

  const load = () => {
    setLoading(true);
    const qs = new URLSearchParams({ filter, search });
    apiFetch<{ restaurants: any[] }>(`/api/v1/super-admin/restaurants?${qs.toString()}`)
      .then((d) => setRestaurants(d.restaurants || []))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [filter]);

  return (
    <div className="space-y-6 animate-fade-up">
      <PageHeader
        eyebrow="Base Multi-Tenant"
        title="Restaurantes"
        description="Gerencie todos os estabelecimentos cadastrados, status de assinatura, janelas de teste grátis e situação financeira."
      />

      {/* Barra de Filtros e Pesquisa */}
      <div className="glass-surface-secondary p-4 space-y-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            ['all', 'Todos'],
            ['active', 'Ativos'],
            ['trial', 'Trial'],
            ['pro', 'Pro'],
            ['overdue', 'Inadimplentes'],
            ['suspended', 'Suspensos'],
            ['cancelled', 'Cancelados'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                filter === id
                  ? 'bg-[#6B1A30] border-[#F7EDDB]/25 text-[#F7EDDB]'
                  : 'border-[#F7EDDB]/10 text-[#9E9296] hover:text-[#F7EDDB]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-[#6B6B6B] absolute left-3.5 top-3" />
            <Input
              className="pl-10"
              placeholder="Pesquisar por nome do restaurante, e-mail do proprietário ou slug..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && load()}
            />
          </div>
          <Button variant="secondary" onClick={load}>
            Pesquisar
          </Button>
        </div>
      </div>

      {loading ? (
        <GlassSkeleton rows={5} cards={0} />
      ) : (
        <div className="glass-surface-primary overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#E5E3DF] bg-[#FAF9F7] text-left text-[11px] uppercase tracking-wider text-[#6B6B6B]">
                <th className="py-3.5 px-4 font-semibold">Restaurante</th>
                <th className="py-3.5 px-4 font-semibold">Proprietário</th>
                <th className="py-3.5 px-3 font-semibold">Cadastro</th>
                <th className="py-3.5 px-3 font-semibold">Plano & Assinatura</th>
                <th className="py-3.5 px-3 font-semibold">Período de Teste</th>
                <th className="py-3.5 px-3 font-semibold">Próx. Cobrança</th>
                <th className="py-3.5 px-3 font-semibold">Pagamento</th>
                <th className="py-3.5 px-3 font-semibold">Loja</th>
                <th className="py-3.5 px-4 text-right font-semibold">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E3DF]">
              {restaurants.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-14 text-center text-sm text-[#6B6B6B]">
                    Nenhum restaurante encontrado para o filtro selecionado.
                  </td>
                </tr>
              ) : (
                restaurants.map((r) => (
                  <tr
                    key={r.id}
                    className="cursor-pointer"
                    onClick={() => navigate(`/super-admin/restaurantes/${r.id}`)}
                  >
                    <td className="py-3.5 px-4">
                      <p className="font-bold text-[#252525]">
                        {r.name}
                        {r.is_demo && (
                          <span className="ml-2 text-[10px] font-normal text-[#6B6B6B]">(demo)</span>
                        )}
                      </p>
                      <p className="text-xs text-[#6B6B6B] font-mono">/{r.slug}</p>
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-[#252525]">{r.owner_name}</p>
                      <p className="text-xs text-[#6B6B6B]">{r.owner_email}</p>
                    </td>
                    <td className="py-3.5 px-3 text-xs text-[#6B6B6B] tabular-nums">
                      {formatDateShort(r.created_at)}
                    </td>
                    <td className="py-3.5 px-3">
                      <p className="font-semibold text-[#252525] text-xs">{r.plan_name || 'Sem plano'}</p>
                      <div className="mt-1">
                        <Badge tone={subStatusTone(r.subscription_status)}>
                          {SUB_STATUS_LABELS[r.subscription_status] || r.subscription_status}
                        </Badge>
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-xs tabular-nums">
                      {r.trial_ends_at ? (
                        <div>
                          <p className="text-[#252525]">
                            {formatDateShort(r.trial_started_at)} → {formatDateShort(r.trial_ends_at)}
                          </p>
                          <p
                            className={`text-[11px] font-semibold ${
                              (r.trial_days_remaining ?? 0) <= 0
                                ? 'text-[#9B2226]'
                                : (r.trial_days_remaining ?? 0) <= 7
                                  ? 'text-[#9A5B13]'
                                  : 'text-[#6B6B6B]'
                            }`}
                          >
                            {(r.trial_days_remaining ?? 0) <= 0
                              ? 'Expirado'
                              : `${r.trial_days_remaining} dias restantes`}
                          </p>
                        </div>
                      ) : (
                        <span className="text-[#6B6B6B]">—</span>
                      )}
                    </td>
                    <td className="py-3.5 px-3 text-xs text-[#6B6B6B] tabular-nums">
                      {formatDateShort(r.next_billing_at)}
                    </td>
                    <td className="py-3.5 px-3">
                      {r.latest_payment_status ? (
                        <Badge tone={payStatusTone(r.latest_payment_status)}>
                          {PAY_STATUS_LABELS[r.latest_payment_status] || r.latest_payment_status}
                        </Badge>
                      ) : (
                        <span className="text-xs text-[#6B6B6B]">Isento / Trial</span>
                      )}
                    </td>
                    <td className="py-3.5 px-3">
                      {r.platform_status === 'suspended' ? (
                        <Badge tone="danger">Suspenso</Badge>
                      ) : (
                        <StatusDot
                          active={Boolean(r.store_is_open)}
                          label={r.store_is_open ? 'Ativa' : 'Oculta'}
                        />
                      )}
                    </td>
                    <td
                      className="py-3.5 px-4 text-right whitespace-nowrap space-x-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setTrialTarget({ id: r.id, name: r.name })}
                      >
                        Trial
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => navigate(`/super-admin/restaurantes/${r.id}`)}
                      >
                        Abrir
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      <TrialControlModal
        open={Boolean(trialTarget)}
        onClose={() => setTrialTarget(null)}
        restaurant={trialTarget}
        onSaved={load}
      />
    </div>
  );
}

// ============================================================================
// 2B. PÁGINA DETALHADA DO RESTAURANTE + AÇÕES SENSÍVEIS COM CONFIRMAÇÃO
// ============================================================================
function SuperRestaurantDetailSection() {
  const { restaurantId } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [data, setData] = useState<any>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [trialOpen, setTrialOpen] = useState(false);

  // Modal de confirmação obrigatória para ações administrativas sensíveis
  const [actionModal, setActionModal] = useState<{
    action:
      | 'suspend_restaurant'
      | 'reactivate_restaurant'
      | 'activate_subscription'
      | 'cancel_subscription'
      | 'change_plan'
      | 'grant_temporary_access'
      | 'set_expiration';
    title: string;
    warning: string;
  } | null>(null);
  const [planSlug, setPlanSlug] = useState('pro');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [expiresAt, setExpiresAt] = useState('');
  const [reason, setReason] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);

  const load = () => {
    apiFetch(`/api/v1/super-admin/restaurants/${restaurantId}`).then(setData).catch(() => undefined);
    apiFetch<{ plans: any[] }>('/api/v1/super-admin/plans')
      .then((d) => setPlans(d.plans || []))
      .catch(() => undefined);
  };

  useEffect(() => {
    load();
  }, [restaurantId]);

  async function executeAdminAction(e: React.FormEvent) {
    e.preventDefault();
    if (!actionModal || !restaurantId) return;
    setSubmittingAction(true);
    try {
      await apiFetch(`/api/v1/super-admin/restaurants/${restaurantId}/actions`, {
        method: 'POST',
        json: {
          action: actionModal.action,
          planSlug: ['activate_subscription', 'change_plan'].includes(actionModal.action)
            ? planSlug
            : undefined,
          billingCycle: ['activate_subscription', 'change_plan'].includes(actionModal.action)
            ? billingCycle
            : undefined,
          expiresAt: expiresAt ? new Date(`${expiresAt}T23:59:59`).toISOString() : undefined,
          reason,
        },
      });
      toast('Ação administrativa executada e registrada em auditoria.', 'success');
      setActionModal(null);
      setReason('');
      setExpiresAt('');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSubmittingAction(false);
    }
  }

  if (!data) return <GlassSkeleton rows={5} cards={4} />;

  const r = data.restaurant;
  const sub = data.subscription;
  const u = data.usage;
  const isSuspended = r.platform_status === 'suspended';

  return (
    <div className="space-y-7 animate-fade-up">
      <PageHeader
        eyebrow={`Restaurante · /${r.slug}`}
        title={r.name}
        description={`Cadastrado em ${formatDateTimeBR(r.created_at)} · Proprietário: ${r.owner_name} (${r.owner_email})`}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => navigate('/super-admin/restaurantes')}>
              Voltar à lista
            </Button>
            <Button size="sm" onClick={() => setTrialOpen(true)}>
              Controle de Trial
            </Button>
          </>
        }
      />

      {/* Barra de Ações Administrativas Diretas com Confirmação */}
      <section className="glass-surface-primary p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#702C3B]">
            Comandos administrativos
          </p>
          <p className="text-xs text-[#6B6B6B] mt-0.5">
            Todas as ações exigem confirmação e geram registro imutável de auditoria.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setPlanSlug(sub?.plan_slug || 'pro');
              setActionModal({
                action: 'activate_subscription',
                title: `Ativar assinatura manualmente · ${r.name}`,
                warning: `Você está prestes a ativar manualmente a assinatura de ${r.name}.`,
              });
            }}
          >
            Ativar assinatura
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setPlanSlug(sub?.plan_slug || 'pro');
              setActionModal({
                action: 'change_plan',
                title: `Alterar plano · ${r.name}`,
                warning: `Confirme o novo plano comercial para ${r.name}.`,
              });
            }}
          >
            Alterar plano
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              setActionModal({
                action: 'grant_temporary_access',
                title: `Conceder acesso temporário · ${r.name}`,
                warning: `Libera acesso ativo temporário ao painel de ${r.name} até a data escolhida.`,
              })
            }
          >
            Acesso temporário
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              setActionModal({
                action: 'set_expiration',
                title: `Definir data de expiração · ${r.name}`,
                warning: `Altera a data de vencimento/expiração do ciclo atual de ${r.name}.`,
              })
            }
          >
            Definir expiração
          </Button>
          {sub?.status !== 'cancelled' && (
            <Button
              variant="danger"
              size="sm"
              onClick={() =>
                setActionModal({
                  action: 'cancel_subscription',
                  title: `Cancelar assinatura · ${r.name}`,
                  warning: `Você está prestes a cancelar a assinatura de ${r.name}. Deseja continuar?`,
                })
              }
            >
              Cancelar assinatura
            </Button>
          )}
          {isSuspended ? (
            <Button
              size="sm"
              onClick={() =>
                setActionModal({
                  action: 'reactivate_restaurant',
                  title: `Reativar restaurante · ${r.name}`,
                  warning: `Você está prestes a reativar o acesso ao painel de ${r.name}. Deseja continuar?`,
                })
              }
            >
              Reativar restaurante
            </Button>
          ) : (
            <Button
              variant="danger"
              size="sm"
              onClick={() =>
                setActionModal({
                  action: 'suspend_restaurant',
                  title: `Suspender restaurante · ${r.name}`,
                  warning: `Você está prestes a suspender o restaurante ${r.name}. O acesso ao painel será bloqueado imediatamente. Deseja continuar?`,
                })
              }
            >
              Suspender restaurante
            </Button>
          )}
        </div>
      </section>

      {/* Resumo Cadastral, Proprietário, Assinatura e Utilização */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="glass-surface-secondary p-6 space-y-3 text-sm">
          <h2 className="text-base font-bold text-[#252525]">Dados cadastrais & Proprietário</h2>
          <div className="divide-y divide-[#E5E3DF] text-xs">
            <div className="py-2.5 flex justify-between gap-2">
              <span className="text-[#6B6B6B]">Status na plataforma</span>
              <Badge tone={isSuspended ? 'danger' : 'success'}>
                {isSuspended ? 'Suspenso' : 'Ativo'}
              </Badge>
            </div>
            <div className="py-2.5 flex justify-between gap-2">
              <span className="text-[#6B6B6B]">Proprietário</span>
              <span className="font-semibold text-[#252525]">{r.owner_name}</span>
            </div>
            <div className="py-2.5 flex justify-between gap-2">
              <span className="text-[#6B6B6B]">E-mail</span>
              <span className="text-[#252525]">{r.owner_email}</span>
            </div>
            <div className="py-2.5 flex justify-between gap-2">
              <span className="text-[#6B6B6B]">Telefone</span>
              <span className="text-[#252525]">{r.phone || r.owner_phone || '—'}</span>
            </div>
            <div className="py-2.5 flex justify-between gap-2">
              <span className="text-[#6B6B6B]">Cidade / UF</span>
              <span className="text-[#252525]">
                {r.city ? `${r.city}/${r.state || ''}` : '—'}
              </span>
            </div>
            <div className="py-2.5 flex justify-between gap-2">
              <span className="text-[#6B6B6B]">Último acesso ao painel</span>
              <span className="text-[#252525] tabular-nums">
                {u.last_panel_access_at ? formatDateTimeBR(u.last_panel_access_at) : 'Sem login recente'}
              </span>
            </div>
          </div>
        </section>

        <section className="glass-surface-primary p-6 space-y-3 text-sm">
          <h2 className="text-base font-bold text-[#252525]">Assinatura & Período de Teste</h2>
          {sub ? (
            <div className="divide-y divide-[#E5E3DF] text-xs">
              <div className="py-2.5 flex justify-between gap-2">
                <span className="text-[#6B6B6B]">Plano contratado</span>
                <span className="font-bold text-[#702C3B]">{sub.plan_name}</span>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <span className="text-[#6B6B6B]">Status</span>
                <Badge tone={subStatusTone(sub.status)}>
                  {SUB_STATUS_LABELS[sub.status] || sub.status}
                </Badge>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <span className="text-[#6B6B6B]">Ciclo</span>
                <span className="text-[#252525]">
                  {sub.billing_cycle === 'yearly' ? 'Anual' : 'Mensal'}
                </span>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <span className="text-[#6B6B6B]">Início do trial</span>
                <span className="text-[#252525] tabular-nums">{formatDateShort(sub.trial_started_at)}</span>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <span className="text-[#6B6B6B]">Expiração do trial</span>
                <span className="text-[#252525] tabular-nums">
                  {sub.trial_ends_at
                    ? `${formatDateShort(sub.trial_ends_at)} (${
                        (sub.trial_days_remaining ?? 0) <= 0
                          ? 'expirado'
                          : `${sub.trial_days_remaining}d restantes`
                      })`
                    : '—'}
                </span>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <span className="text-[#6B6B6B]">Próxima cobrança / Fim ciclo</span>
                <span className="text-[#252525] tabular-nums">
                  {formatDateShort(sub.current_period_end)}
                </span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-[#6B6B6B]">Nenhuma assinatura vinculada.</p>
          )}
        </section>

        <section className="glass-surface-secondary p-6 space-y-3 text-sm">
          <h2 className="text-base font-bold text-[#252525]">Utilização das Funcionalidades</h2>
          <div className="divide-y divide-[#E5E3DF] text-xs">
            <div className="py-2.5 flex justify-between">
              <span className="text-[#6B6B6B]">Pedidos processados</span>
              <span className="font-bold tabular-nums text-[#252525]">{u.orders_count}</span>
            </div>
            <div className="py-2.5 flex justify-between">
              <span className="text-[#6B6B6B]">Volume de vendas (GMV)</span>
              <span className="font-bold tabular-nums text-[#702C3B]">{formatBRL(u.gmv_cents)}</span>
            </div>
            <div className="py-2.5 flex justify-between">
              <span className="text-[#6B6B6B]">Produtos no cardápio</span>
              <span className="tabular-nums text-[#252525]">{u.products_count}</span>
            </div>
            <div className="py-2.5 flex justify-between">
              <span className="text-[#6B6B6B]">Clientes / Cupons / Mesas</span>
              <span className="tabular-nums text-[#252525]">
                {u.customers_count} · {u.coupons_count} · {u.tables_count}
              </span>
            </div>
            <div className="py-2.5 flex justify-between">
              <span className="text-[#6B6B6B]">WhatsApp / Print Bridge</span>
              <span className="text-[#252525]">
                {u.whatsapp_status || 'não conectado'} · {u.print_bridges_count} bridge(s)
              </span>
            </div>
            <div className="py-2.5 flex justify-between">
              <span className="text-[#6B6B6B]">Último pedido recebido</span>
              <span className="text-[#252525] tabular-nums">
                {u.last_order_at ? formatDateTimeBR(u.last_order_at) : '—'}
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Histórico de Pagamentos + Histórico de Assinaturas + Auditoria do Restaurante */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="glass-surface-primary overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E5E3DF]">
            <h3 className="text-sm font-bold text-[#252525]">Histórico de Pagamentos</h3>
          </div>
          <div className="divide-y divide-[#E5E3DF] max-h-80 overflow-y-auto wine-scrollbar">
            {data.payments.length === 0 ? (
              <p className="p-8 text-xs text-center text-[#6B6B6B]">Nenhuma cobrança registrada.</p>
            ) : (
              data.payments.map((p: any) => (
                <div key={p.id} className="px-6 py-3.5 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-semibold text-[#252525]">{p.description}</p>
                    <p className="text-[#6B6B6B] mt-0.5 tabular-nums">
                      Venc.: {formatDateShort(p.due_date)}
                      {p.provider_invoice_id ? ` · ID: ${p.provider_invoice_id}` : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <p className="font-bold tabular-nums text-[#252525]">{formatBRL(p.amount_cents)}</p>
                    <Badge tone={payStatusTone(p.status)}>
                      {PAY_STATUS_LABELS[p.status] || p.status}
                    </Badge>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="glass-surface-primary overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E5E3DF]">
            <h3 className="text-sm font-bold text-[#252525]">
              Histórico de Assinaturas e Alterações Administrativas
            </h3>
          </div>
          <div className="divide-y divide-[#E5E3DF] max-h-80 overflow-y-auto wine-scrollbar">
            {data.subscriptionHistory.length === 0 && data.auditLogs.length === 0 ? (
              <p className="p-8 text-xs text-center text-[#6B6B6B]">Nenhum evento administrativo ainda.</p>
            ) : (
              <>
                {data.subscriptionHistory.map((ev: any) => (
                  <div key={ev.id} className="px-6 py-3.5 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#702C3B]">{ev.event_type}</span>
                      <span className="text-[#6B6B6B] tabular-nums">{formatDateTimeBR(ev.created_at)}</span>
                    </div>
                    <p className="text-[#252525]">
                      {ev.previous_status ? `${ev.previous_status} → ` : ''}
                      <strong>{ev.new_status || 'atualizado'}</strong>
                      {ev.new_plan_name ? ` (${ev.new_plan_name})` : ''}
                    </p>
                    {ev.notes && <p className="text-[#6B6B6B]">{ev.notes}</p>}
                  </div>
                ))}
                {data.auditLogs.map((al: any) => (
                  <div key={al.id} className="px-6 py-3.5 text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#252525]">{al.action}</span>
                      <span className="text-[#6B6B6B] tabular-nums">{formatDateTimeBR(al.created_at)}</span>
                    </div>
                    <p className="text-[#6B6B6B]">
                      Responsável: {al.actor_name || al.actor_email || 'Sistema'}
                      {al.justification ? ` · "${al.justification}"` : ''}
                    </p>
                  </div>
                ))}
              </>
            )}
          </div>
        </section>
      </div>

      <TrialControlModal
        open={trialOpen}
        onClose={() => setTrialOpen(false)}
        restaurant={{ id: r.id, name: r.name }}
        onSaved={load}
      />

      {/* Modal de Confirmação de Ação Sensível */}
      <Modal
        open={Boolean(actionModal)}
        onClose={() => setActionModal(null)}
        title={actionModal?.title || 'Confirmar ação'}
      >
        {actionModal && (
          <form onSubmit={executeAdminAction} className="space-y-4">
            <div className="rounded-xl border border-[#F0DCBA] bg-[#FDF4E7] p-3.5 text-xs text-[#9A5B13] leading-relaxed">
              {actionModal.warning}
            </div>

            {['activate_subscription', 'change_plan'].includes(actionModal.action) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Plano">
                  <Select value={planSlug} onChange={(e) => setPlanSlug(e.target.value)}>
                    {plans.map((p) => (
                      <option key={p.id} value={p.slug}>
                        {p.name} ({formatBRL(p.price_monthly_cents)}/mês)
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Ciclo">
                  <Select value={billingCycle} onChange={(e) => setBillingCycle(e.target.value as any)}>
                    <option value="monthly">Mensal</option>
                    <option value="yearly">Anual</option>
                  </Select>
                </Field>
              </div>
            )}

            {['grant_temporary_access', 'set_expiration', 'activate_subscription'].includes(
              actionModal.action
            ) && (
              <Field
                label={
                  actionModal.action === 'set_expiration'
                    ? 'Nova data de expiração (obrigatória)'
                    : 'Válido até (opcional)'
                }
              >
                <Input
                  type="date"
                  required={actionModal.action === 'set_expiration'}
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                />
              </Field>
            )}

            <Field label="Motivo / Justificativa para auditoria">
              <Input
                required
                minLength={4}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Informe o motivo administrativo desta operação..."
              />
            </Field>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setActionModal(null)}>
                Cancelar
              </Button>
              <Button
                type="submit"
                variant={
                  ['suspend_restaurant', 'cancel_subscription'].includes(actionModal.action)
                    ? 'danger'
                    : 'primary'
                }
                disabled={submittingAction}
              >
                {submittingAction ? 'Processando...' : 'Confirmar e registrar'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

// ============================================================================
// 3. ASSINATURAS E CONTROLE CENTRAL DE TESTES GRÁTIS
// ============================================================================
function SuperSubscriptionsSection() {
  const navigate = useNavigate();
  const [restaurants, setRestaurants] = useState<any[]>([]);
  const [defaultTrialDays, setDefaultTrialDays] = useState(60);
  const [tab, setTab] = useState<'all_trials' | 'expired' | 'pro' | 'QuickGrant'>('all_trials');
  const [selectedId, setSelectedId] = useState('');
  const [trialTarget, setTrialTarget] = useState<{ id: string; name: string } | null>(null);

  const load = () => {
    apiFetch<{ restaurants: any[] }>('/api/v1/super-admin/restaurants')
      .then((d) => {
        const list = d.restaurants || [];
        setRestaurants(list);
        if (!selectedId && list[0]) setSelectedId(list[0].id);
      })
      .catch(() => undefined);
    apiFetch<any>('/api/v1/super-admin/settings')
      .then((d) => {
        if (d.settings?.default_trial_days) setDefaultTrialDays(Number(d.settings.default_trial_days));
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    if (tab === 'all_trials') {
      return restaurants.filter((r) => r.subscription_status === 'trial' && (r.trial_days_remaining ?? 1) > 0);
    }
    if (tab === 'expired') {
      return restaurants.filter(
        (r) =>
          r.subscription_status === 'expired' ||
          (r.subscription_status === 'trial' && typeof r.trial_days_remaining === 'number' && r.trial_days_remaining <= 0)
      );
    }
    return restaurants.filter((r) => r.subscription_status === 'active');
  }, [restaurants, tab]);

  const selectedRest = restaurants.find((r) => r.id === selectedId) ?? null;

  return (
    <div className="space-y-7 animate-fade-up">
      <PageHeader
        eyebrow="Ciclo Comercial & Trials"
        title="Assinaturas e Testes Grátis"
        description={`Período padrão atual configurado: ${defaultTrialDays} dias (2 meses) com todas as funcionalidades liberadas, exceto WhatsApp.`}
      />

      {/* Fluxo Rápido: Selecionar Restaurante -> Liberar Teste Grátis */}
      <section className="glass-surface-accent p-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="flex-1 max-w-xl space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#F7EDDB]/80">
            Liberação rápida de teste grátis
          </p>
          <Select
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="w-full"
          >
            {restaurants.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} (/{r.slug}) — {r.plan_name || 'Sem plano'} [{SUB_STATUS_LABELS[r.subscription_status] || r.subscription_status}]
              </option>
            ))}
          </Select>
        </div>
        <Button
          variant="inverse"
          disabled={!selectedRest}
          onClick={() => selectedRest && setTrialTarget({ id: selectedRest.id, name: selectedRest.name })}
        >
          Liberar / Gerenciar teste grátis
        </Button>
      </section>

      <div className="flex flex-wrap gap-2">
        {[
          { id: 'all_trials', label: 'Trials em andamento' },
          { id: 'expired', label: 'Testes expirados' },
          { id: 'pro', label: 'Assinaturas ativas' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as any)}
            className={`px-4 py-2 rounded-full text-xs font-semibold border cursor-pointer transition-all ${
              tab === t.id
                ? 'bg-[#6B1A30] border-[#F7EDDB]/25 text-[#F7EDDB]'
                : 'border-[#F7EDDB]/10 text-[#9E9296] hover:text-[#F7EDDB]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="glass-surface-primary overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#E5E3DF] bg-[#FAF9F7] text-left text-[11px] uppercase tracking-wider text-[#6B6B6B]">
              <th className="py-3.5 px-4 font-semibold">Restaurante</th>
              <th className="py-3.5 px-4 font-semibold">Plano</th>
              <th className="py-3.5 px-4 font-semibold">Status</th>
              <th className="py-3.5 px-4 font-semibold">Início</th>
              <th className="py-3.5 px-4 font-semibold">Expiração / Renovação</th>
              <th className="py-3.5 px-4 font-semibold">Dias restantes</th>
              <th className="py-3.5 px-4 text-right font-semibold">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E3DF]">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-12 text-center text-sm text-[#6B6B6B]">
                  Nenhum registro nesta categoria.
                </td>
              </tr>
            ) : (
              filtered.map((r) => (
                <tr key={r.id}>
                  <td className="py-3.5 px-4">
                    <p className="font-bold text-[#252525]">{r.name}</p>
                    <p className="text-xs text-[#6B6B6B]">{r.owner_email}</p>
                  </td>
                  <td className="py-3.5 px-4 text-xs font-semibold text-[#252525]">
                    {r.plan_name || '—'}
                  </td>
                  <td className="py-3.5 px-4">
                    <Badge tone={subStatusTone(r.subscription_status)}>
                      {SUB_STATUS_LABELS[r.subscription_status] || r.subscription_status}
                    </Badge>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-[#6B6B6B] tabular-nums">
                    {formatDateShort(r.trial_started_at || r.created_at)}
                  </td>
                  <td className="py-3.5 px-4 text-xs text-[#252525] tabular-nums">
                    {formatDateShort(r.trial_ends_at || r.next_billing_at)}
                  </td>
                  <td className="py-3.5 px-4 text-xs font-bold tabular-nums">
                    {typeof r.trial_days_remaining === 'number' ? (
                      <span className={r.trial_days_remaining <= 0 ? 'text-[#9B2226]' : 'text-[#702C3B]'}>
                        {r.trial_days_remaining <= 0 ? 'Expirado' : `${r.trial_days_remaining} dias`}
                      </span>
                    ) : (
                      <span className="text-[#6B6B6B]">Recorrente</span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setTrialTarget({ id: r.id, name: r.name })}
                    >
                      Gerenciar Trial
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => navigate(`/super-admin/restaurantes/${r.id}`)}
                    >
                      Dossiê
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <TrialControlModal
        open={Boolean(trialTarget)}
        onClose={() => setTrialTarget(null)}
        restaurant={trialTarget}
        defaultDays={defaultTrialDays}
        onSaved={load}
      />
    </div>
  );
}

// ============================================================================
// 4. PAGAMENTOS E RECEITAS DO SAAS
// ============================================================================
function SuperPaymentsSection() {
  const { toast } = useToast();
  const [data, setData] = useState<any>({ summary: null, payments: [] });
  const [status, setStatus] = useState('all');
  const [period, setPeriod] = useState('all');
  const [search, setSearch] = useState('');
  const [selectedTx, setSelectedTx] = useState<any>(null);
  const [newStatus, setNewStatus] = useState('paid');
  const [reason, setReason] = useState('');

  const load = () => {
    const qs = new URLSearchParams({ status, period, search });
    apiFetch(`/api/v1/super-admin/payments?${qs.toString()}`).then(setData).catch(() => undefined);
  };

  useEffect(() => {
    load();
  }, [status, period]);

  async function updatePaymentStatus(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTx) return;
    try {
      await apiFetch(`/api/v1/super-admin/payments/${selectedTx.id}/status`, {
        method: 'PATCH',
        json: { status: newStatus, reason },
      });
      toast('Status da transação atualizado e auditado.', 'success');
      setSelectedTx(null);
      setReason('');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  const s = data.summary || {
    paid_month_cents: 0,
    paid_year_cents: 0,
    pending_cents: 0,
    overdue_cents: 0,
    overdue_count: 0,
  };

  return (
    <div className="space-y-6 animate-fade-up">
      <PageHeader
        eyebrow="Faturamento SaaS"
        title="Pagamentos e Cobranças"
        description="Acompanhe todas as cobranças de assinaturas dos restaurantes, inadimplências e conciliação com gateways (Asaas, Stripe, Mercado Pago)."
      />

      <section className="glass-surface-primary overflow-hidden grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#F7EDDB]/[0.07]">
        <div className="p-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B6B6B]">
            Receita recebida no mês
          </p>
          <p className="mt-2 font-display text-3xl font-extrabold tabular-nums text-[#252525]">
            {formatBRL(s.paid_month_cents)}
          </p>
        </div>
        <div className="p-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B6B6B]">
            Receita acumulada no ano
          </p>
          <p className="mt-2 font-display text-3xl font-extrabold tabular-nums text-[#252525]">
            {formatBRL(s.paid_year_cents)}
          </p>
        </div>
        <div className="p-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B6B6B]">
            Pendente / Em processamento
          </p>
          <p className="mt-2 font-display text-3xl font-extrabold tabular-nums text-[#252525]">
            {formatBRL(s.pending_cents)}
          </p>
        </div>
        <div className="p-6 bg-[#9B2226]/16">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F59AA0]">
            Em atraso ({s.overdue_count})
          </p>
          <p className="mt-2 font-display text-3xl font-extrabold tabular-nums text-[#F59AA0]">
            {formatBRL(s.overdue_cents)}
          </p>
        </div>
      </section>

      <div className="glass-surface-secondary p-4 flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-[#6B6B6B] absolute left-3.5 top-3" />
          <Input
            className="pl-10"
            placeholder="Filtrar por restaurante, e-mail ou ID da transação no gateway..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
          />
        </div>
        <Select className="lg:w-48" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="all">Todos os status</option>
          <option value="paid">Pago</option>
          <option value="pending">Pendente</option>
          <option value="overdue">Atrasado</option>
          <option value="processing">Em processamento</option>
          <option value="cancelled">Cancelado</option>
          <option value="refunded">Estornado</option>
          <option value="sandbox_pending">Sandbox pendente</option>
        </Select>
        <Select className="lg:w-44" value={period} onChange={(e) => setPeriod(e.target.value)}>
          <option value="all">Todo o período</option>
          <option value="month">Este mês</option>
          <option value="quarter">Últimos 90 dias</option>
          <option value="year">Este ano</option>
        </Select>
        <Button variant="secondary" onClick={load}>
          Filtrar
        </Button>
      </div>

      <div className="glass-surface-primary overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#E5E3DF] bg-[#FAF9F7] text-left text-[11px] uppercase tracking-wider text-[#6B6B6B]">
              <th className="py-3.5 px-4 font-semibold">Restaurante & Proprietário</th>
              <th className="py-3.5 px-3 font-semibold">Plano</th>
              <th className="py-3.5 px-3 font-semibold">Valor</th>
              <th className="py-3.5 px-3 font-semibold">Método / Gateway</th>
              <th className="py-3.5 px-3 font-semibold">Vencimento</th>
              <th className="py-3.5 px-3 font-semibold">Pagamento</th>
              <th className="py-3.5 px-3 font-semibold">Status</th>
              <th className="py-3.5 px-3 font-semibold">ID Transação</th>
              <th className="py-3.5 px-4 text-right font-semibold">Detalhes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E3DF]">
            {data.payments.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-14 text-center text-sm text-[#6B6B6B]">
                  Nenhuma transação encontrada neste filtro.
                </td>
              </tr>
            ) : (
              data.payments.map((tx: any) => (
                <tr key={tx.id}>
                  <td className="py-3.5 px-4">
                    <p className="font-bold text-[#252525]">{tx.restaurant_name}</p>
                    <p className="text-xs text-[#6B6B6B]">
                      {tx.owner_name} · {tx.owner_email}
                    </p>
                  </td>
                  <td className="py-3.5 px-3 text-xs font-semibold text-[#252525]">
                    {tx.plan_name || '—'}
                  </td>
                  <td className="py-3.5 px-3 font-bold tabular-nums text-[#702C3B]">
                    {formatBRL(tx.amount_cents)}
                  </td>
                  <td className="py-3.5 px-3 text-xs text-[#6B6B6B]">
                    {tx.payment_method} · {tx.provider}
                  </td>
                  <td className="py-3.5 px-3 text-xs tabular-nums text-[#252525]">
                    {formatDateShort(tx.due_date)}
                  </td>
                  <td className="py-3.5 px-3 text-xs tabular-nums text-[#6B6B6B]">
                    {formatDateShort(tx.paid_at)}
                  </td>
                  <td className="py-3.5 px-3">
                    <Badge tone={payStatusTone(tx.status)}>
                      {PAY_STATUS_LABELS[tx.status] || tx.status}
                    </Badge>
                  </td>
                  <td className="py-3.5 px-3 text-xs font-mono text-[#6B6B6B]">
                    {tx.provider_invoice_id || tx.id.slice(0, 8)}
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setSelectedTx(tx);
                        setNewStatus(
                          ['paid', 'pending', 'overdue', 'cancelled', 'refunded', 'processing'].includes(tx.status)
                            ? tx.status
                            : 'paid'
                        );
                      }}
                    >
                      Gerenciar
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal
        open={Boolean(selectedTx)}
        onClose={() => setSelectedTx(null)}
        title={selectedTx ? `Transação · ${selectedTx.restaurant_name}` : 'Transação'}
      >
        {selectedTx && (
          <form onSubmit={updatePaymentStatus} className="space-y-4 text-xs">
            <div className="glass-inset p-4 space-y-1.5">
              <p>
                <strong>Restaurante:</strong> {selectedTx.restaurant_name} ({selectedTx.owner_email})
              </p>
              <p>
                <strong>Descrição:</strong> {selectedTx.description}
              </p>
              <p>
                <strong>Valor:</strong> {formatBRL(selectedTx.amount_cents)} ·{' '}
                <strong>Gateway:</strong> {selectedTx.provider}
              </p>
              <p>
                <strong>Identificador Gateway:</strong> {selectedTx.provider_invoice_id || 'Local / Manual'}
              </p>
              <p>
                <strong>Próxima cobrança da assinatura:</strong> {formatDateShort(selectedTx.next_billing_at)}
              </p>
            </div>

            <Field label="Atualizar status da cobrança">
              <Select value={newStatus} onChange={(e) => setNewStatus(e.target.value)}>
                <option value="paid">Pago</option>
                <option value="pending">Pendente</option>
                <option value="overdue">Atrasado</option>
                <option value="processing">Em processamento</option>
                <option value="cancelled">Cancelado</option>
                <option value="refunded">Estornado</option>
              </Select>
            </Field>

            <Field label="Justificativa para auditoria financeira">
              <Input
                required
                minLength={4}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ex: Conciliação comprovante Pix / ajuste operacional..."
              />
            </Field>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setSelectedTx(null)}>
                Fechar
              </Button>
              <Button type="submit">Confirmar alteração</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

// ============================================================================
// 5. GERENCIAMENTO DE PLANOS COMERCIAIS
// ============================================================================
function SuperPlansSection() {
  const { toast } = useToast();
  const [plans, setPlans] = useState<any[]>([]);
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState({
    name: '',
    description: '',
    monthlyReais: '0,00',
    yearlyReais: '0,00',
    trialDays: 0,
    isPublic: true,
    includesWhatsapp: false,
  });

  const load = () => {
    apiFetch<{ plans: any[] }>('/api/v1/super-admin/plans')
      .then((d) => setPlans(d.plans || []))
      .catch(() => undefined);
  };

  useEffect(() => {
    load();
  }, []);

  function openEdit(p: any) {
    setEditing(p);
    setForm({
      name: p.name,
      description: p.description,
      monthlyReais: (Number(p.price_monthly_cents || 0) / 100).toFixed(2).replace('.', ','),
      yearlyReais: (Number(p.price_yearly_cents || 0) / 100).toFixed(2).replace('.', ','),
      trialDays: Number(p.trial_days || 0),
      isPublic: Boolean(p.is_public),
      includesWhatsapp: Boolean(p.includes_ai || p.features?.whatsapp_integration),
    });
  }

  async function savePlan(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    try {
      await apiFetch(`/api/v1/super-admin/plans/${editing.id}`, {
        method: 'PATCH',
        json: {
          name: form.name,
          description: form.description,
          priceMonthlyCents: parseBRLToCents(form.monthlyReais),
          priceYearlyCents: parseBRLToCents(form.yearlyReais),
          trialDays: Number(form.trialDays),
          isPublic: form.isPublic,
          includesAi: form.includesWhatsapp,
          features: {
            whatsapp_integration: form.includesWhatsapp,
            whatsapp_ai: form.includesWhatsapp,
          },
        },
      });
      toast('Plano atualizado para novas contratações (contratos vigentes preservados).', 'success');
      setEditing(null);
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  return (
    <div className="space-y-6 animate-fade-up">
      <PageHeader
        eyebrow="Catálogo Comercial"
        title="Planos do Pedi"
        description="Configure preços, duração de trial, disponibilidade para novas assinaturas e módulos liberados por plano sem quebrar contratos vigentes."
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {plans.map((p) => (
          <section
            key={p.id}
            className={`p-6 flex flex-col justify-between gap-6 ${
              p.is_recommended ? 'glass-surface-accent' : 'glass-surface-primary'
            }`}
          >
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-mono text-[#6B6B6B]">slug: {p.slug}</p>
                  <h2 className="text-xl font-extrabold text-[#252525] mt-0.5">{p.name}</h2>
                </div>
                <Badge tone={p.is_public ? 'success' : 'neutral'}>
                  {p.is_public ? 'Ativo p/ vendas' : 'Oculto'}
                </Badge>
              </div>

              <div>
                <p className="font-display text-3xl font-extrabold tabular-nums text-[#252525]">
                  {formatBRL(p.price_monthly_cents)}
                  <span className="text-xs font-normal text-[#6B6B6B]"> /mês</span>
                </p>
                {p.price_yearly_cents > 0 && (
                  <p className="text-xs text-[#6B6B6B] mt-1 tabular-nums">
                    Cobrança anual: {formatBRL(p.price_yearly_cents)}/ano
                  </p>
                )}
                {p.trial_days > 0 && (
                  <p className="text-xs font-semibold text-[#702C3B] mt-1">
                    Duração padrão do trial: {p.trial_days} dias
                  </p>
                )}
              </div>

              <p className="text-xs text-[#6B6B6B] leading-relaxed">{p.description}</p>

              <div className="glass-inset p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#6B6B6B]">Assinantes vinculados</span>
                  <strong className="tabular-nums text-[#252525]">{p.total_subscribers}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B6B6B]">Ativos / Em trial</span>
                  <span className="tabular-nums text-[#252525]">
                    {p.active_subscribers} ativos · {p.trial_subscribers} em trial
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B6B6B]">WhatsApp & IA</span>
                  <span className="font-semibold text-[#252525]">
                    {p.includes_ai || p.features?.whatsapp_integration ? 'Incluso' : 'Não incluso'}
                  </span>
                </div>
              </div>
            </div>

            <Button variant="secondary" size="sm" onClick={() => openEdit(p)}>
              Editar configurações do plano
            </Button>
          </section>
        ))}
      </div>

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing ? `Editar ${editing.name}` : 'Editar plano'}
        description="Alterações aplicam-se a novas contratações sem alterar automaticamente faturas já emitidas."
      >
        <form onSubmit={savePlan} className="space-y-4">
          <Field label="Nome comercial">
            <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Descrição">
            <Input
              required
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Valor mensal (R$)">
              <Input
                required
                value={form.monthlyReais}
                onChange={(e) => setForm({ ...form, monthlyReais: e.target.value })}
              />
            </Field>
            <Field label="Valor anual (R$)">
              <Input
                required
                value={form.yearlyReais}
                onChange={(e) => setForm({ ...form, yearlyReais: e.target.value })}
              />
            </Field>
            <Field label="Dias de trial">
              <Input
                type="number"
                min={0}
                value={form.trialDays}
                onChange={(e) => setForm({ ...form, trialDays: Number(e.target.value) })}
              />
            </Field>
          </div>

          <div className="space-y-2 pt-1 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isPublic}
                onChange={(e) => setForm({ ...form, isPublic: e.target.checked })}
                className="accent-[#6B1A30]"
              />
              <span>Disponível para novas assinaturas na vitrine pública</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.includesWhatsapp}
                onChange={(e) => setForm({ ...form, includesWhatsapp: e.target.checked })}
                className="accent-[#6B1A30]"
              />
              <span>Liberar módulo de WhatsApp & Atendimento IA neste plano</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditing(null)}>
              Cancelar
            </Button>
            <Button type="submit">Salvar alterações</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// ============================================================================
// 6. AUDITORIA E SEGURANÇA (IMUTÁVEL / APPEND-ONLY)
// ============================================================================
function SuperAuditSection() {
  const [logs, setLogs] = useState<any[]>([]);
  const [action, setAction] = useState('all');
  const [search, setSearch] = useState('');

  const load = () => {
    const qs = new URLSearchParams({ action, search });
    apiFetch<{ auditLogs: any[] }>(`/api/v1/super-admin/audit-logs?${qs.toString()}`)
      .then((d) => setLogs(d.auditLogs || []))
      .catch(() => undefined);
  };

  useEffect(() => {
    load();
  }, [action]);

  return (
    <div className="space-y-6 animate-fade-up">
      <PageHeader
        eyebrow="Trilha Imutável (Append-Only)"
        title="Logs de Auditoria Administrativa"
        description="Registros protegidos no banco de dados contra alteração ou exclusão indevida."
      />

      <div className="glass-surface-secondary p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-[#6B6B6B] absolute left-3.5 top-3" />
          <Input
            className="pl-10"
            placeholder="Buscar por administrador, restaurante, ação ou justificativa..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
          />
        </div>
        <Select className="sm:w-56" value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="all">Todas as categorias</option>
          <option value="super_admin.trial">Controle de Trials</option>
          <option value="super_admin.">Ações do Super Admin</option>
          <option value="subscription.">Eventos de Assinatura</option>
          <option value="auth.">Segurança e Senhas</option>
        </Select>
        <Button variant="secondary" onClick={load}>
          Buscar
        </Button>
      </div>

      <div className="glass-surface-primary overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#E5E3DF] bg-[#FAF9F7] text-left text-[11px] uppercase tracking-wider text-[#6B6B6B]">
              <th className="py-3.5 px-4 font-semibold">Data e Horário</th>
              <th className="py-3.5 px-4 font-semibold">Administrador</th>
              <th className="py-3.5 px-4 font-semibold">Ação Executada</th>
              <th className="py-3.5 px-4 font-semibold">Restaurante Afetado</th>
              <th className="py-3.5 px-4 font-semibold">Justificativa & Dados</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E3DF]">
            {logs.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-14 text-center text-sm text-[#6B6B6B]">
                  Nenhum registro encontrado.
                </td>
              </tr>
            ) : (
              logs.map((l) => (
                <tr key={l.id}>
                  <td className="py-3.5 px-4 text-xs text-[#6B6B6B] tabular-nums whitespace-nowrap">
                    {formatDateTimeBR(l.created_at)}
                  </td>
                  <td className="py-3.5 px-4 text-xs">
                    <p className="font-semibold text-[#252525]">{l.actor_name || 'Sistema'}</p>
                    <p className="text-[#6B6B6B]">{l.actor_email || l.actor_role || '—'}</p>
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="font-mono text-xs font-semibold text-[#702C3B]">{l.action}</span>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-[#252525]">
                    {l.restaurant_name ? `${l.restaurant_name} (/${l.restaurant_slug})` : 'Global / Plataforma'}
                  </td>
                  <td className="py-3.5 px-4 text-xs text-[#6B6B6B] max-w-md">
                    {l.justification && <p className="text-[#252525] font-medium">{l.justification}</p>}
                    {l.after_state && (
                      <p className="font-mono text-[11px] text-[#6B6B6B] truncate mt-0.5">
                        {typeof l.after_state === 'string' ? l.after_state : JSON.stringify(l.after_state)}
                      </p>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ============================================================================
// 7. CONFIGURAÇÕES GLOBAIS & SAÚDE DOS SERVIÇOS DA PLATAFORMA
// ============================================================================
function SuperSettingsSection() {
  const { toast } = useToast();
  const [data, setData] = useState<any>(null);
  const [form, setForm] = useState({
    default_trial_days: 60,
    trial_auto_grant_on_signup: true,
    trial_excludes_whatsapp: true,
    overdue_grace_days: 5,
    auto_suspend_overdue_days: 15,
    billing_gateway_preferred: 'asaas' as 'asaas' | 'stripe' | 'mercadopago',
    notify_new_restaurant: true,
    notify_trial_expiring_days: 5,
    notify_overdue_invoice: true,
  });
  const [saving, setSaving] = useState(false);

  const load = () => {
    apiFetch<any>('/api/v1/super-admin/settings')
      .then((d) => {
        setData(d);
        const s = d.settings || {};
        const notif = s.platform_notifications || {};
        setForm({
          default_trial_days: Number(s.default_trial_days ?? 60),
          trial_auto_grant_on_signup: Boolean(s.trial_auto_grant_on_signup ?? true),
          trial_excludes_whatsapp: Boolean(s.trial_excludes_whatsapp ?? true),
          overdue_grace_days: Number(s.overdue_grace_days ?? 5),
          auto_suspend_overdue_days: Number(s.auto_suspend_overdue_days ?? 15),
          billing_gateway_preferred: s.billing_gateway_preferred || 'asaas',
          notify_new_restaurant: Boolean(notif.notify_new_restaurant ?? true),
          notify_trial_expiring_days: Number(notif.notify_trial_expiring_days ?? 5),
          notify_overdue_invoice: Boolean(notif.notify_overdue_invoice ?? true),
        });
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    load();
  }, []);

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/v1/super-admin/settings', {
        method: 'PATCH',
        json: {
          default_trial_days: Number(form.default_trial_days),
          trial_auto_grant_on_signup: form.trial_auto_grant_on_signup,
          trial_excludes_whatsapp: form.trial_excludes_whatsapp,
          overdue_grace_days: Number(form.overdue_grace_days),
          auto_suspend_overdue_days: Number(form.auto_suspend_overdue_days),
          billing_gateway_preferred: form.billing_gateway_preferred,
          platform_notifications: {
            notify_new_restaurant: form.notify_new_restaurant,
            notify_trial_expiring_days: Number(form.notify_trial_expiring_days),
            notify_overdue_invoice: form.notify_overdue_invoice,
          },
        },
      });
      toast('Configurações globais do Pedi salvas e auditadas.', 'success');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  if (!data) return <GlassSkeleton rows={4} cards={3} />;
  const h = data.serviceHealth;

  return (
    <div className="space-y-7 animate-fade-up">
      <PageHeader
        eyebrow="Governança Global"
        title="Configurações da Plataforma e Saúde dos Serviços"
        description="Regras padrão de trial, parâmetros de cobrança e monitoramento operacional sem exposição de segredos ou chaves privadas."
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={saveSettings} className="lg:col-span-7 glass-surface-primary p-6 sm:p-7 space-y-5">
          <h2 className="text-base font-bold text-[#252525]">Regras de Trial, Cobrança e Notificações</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Duração padrão do Trial (dias)" hint="Padrão comercial Pedi: 60 dias (2 meses)">
              <Input
                type="number"
                min={1}
                max={365}
                value={form.default_trial_days}
                onChange={(e) => setForm({ ...form, default_trial_days: Number(e.target.value) })}
              />
            </Field>
            <Field label="Gateway prioritário de assinaturas">
              <Select
                value={form.billing_gateway_preferred}
                onChange={(e) => setForm({ ...form, billing_gateway_preferred: e.target.value as any })}
              >
                <option value="asaas">Asaas (PIX / Cartão Recorrente)</option>
                <option value="stripe">Stripe</option>
                <option value="mercadopago">Mercado Pago</option>
              </Select>
            </Field>
            <Field label="Tolerância após vencimento (dias)">
              <Input
                type="number"
                min={0}
                max={90}
                value={form.overdue_grace_days}
                onChange={(e) => setForm({ ...form, overdue_grace_days: Number(e.target.value) })}
              />
            </Field>
            <Field label="Suspensão automática por atraso (dias)">
              <Input
                type="number"
                min={1}
                max={180}
                value={form.auto_suspend_overdue_days}
                onChange={(e) => setForm({ ...form, auto_suspend_overdue_days: Number(e.target.value) })}
              />
            </Field>
          </div>

          <div className="space-y-2.5 pt-3 border-t border-[#E5E3DF] text-xs">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={form.trial_auto_grant_on_signup}
                onChange={(e) => setForm({ ...form, trial_auto_grant_on_signup: e.target.checked })}
                className="accent-[#6B1A30]"
              />
              <span>Liberar período de teste grátis automaticamente ao criar novo restaurante</span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={form.trial_excludes_whatsapp}
                onChange={(e) => setForm({ ...form, trial_excludes_whatsapp: e.target.checked })}
                className="accent-[#6B1A30]"
              />
              <span>Restringir módulo de WhatsApp & IA apenas aos assinantes Pro</span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={form.notify_new_restaurant}
                onChange={(e) => setForm({ ...form, notify_new_restaurant: e.target.checked })}
                className="accent-[#6B1A30]"
              />
              <span>Notificar novos cadastros de restaurantes</span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={form.notify_overdue_invoice}
                onChange={(e) => setForm({ ...form, notify_overdue_invoice: e.target.checked })}
                className="accent-[#6B1A30]"
              />
              <span>Alertar faturas vencidas e risco de churn</span>
            </label>
          </div>

          <Button type="submit" disabled={saving}>
            {saving ? 'Salvando...' : 'Salvar configurações globais'}
          </Button>
        </form>

        {/* Monitoramento de Saúde dos Serviços */}
        <section className="lg:col-span-5 glass-surface-secondary p-6 sm:p-7 space-y-4">
          <div>
            <h2 className="text-base font-bold text-[#252525]">Estado dos Serviços</h2>
            <p className="text-xs text-[#6B6B6B] mt-0.5">Telemetria em tempo real da infraestrutura</p>
          </div>

          <div className="divide-y divide-[#E5E3DF] text-xs">
            <div className="py-3 flex items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-[#252525]">Banco de Dados & RLS</p>
                <p className="text-[#6B6B6B]">
                  {h.database.engine} · {h.database.latencyMs}ms · FORCE RLS ativo
                </p>
              </div>
              <StatusDot active={true} label="Operacional" />
            </div>

            <div className="py-3 flex items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-[#252525]">Processamento de Pagamentos</p>
                <p className="text-[#6B6B6B]">{h.payments.providerLabel}</p>
              </div>
              <Badge tone={h.payments.status === 'connected_live' ? 'success' : 'warning'}>
                {h.payments.status === 'connected_live' ? 'Live' : 'Aguard. chave'}
              </Badge>
            </div>

            <div className="py-3 flex items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-[#252525]">Webhooks de Cobrança</p>
                <p className="text-[#6B6B6B]">
                  {h.webhooks.totalEvents} processados · {h.webhooks.failedEvents} falhas · Endpoint{' '}
                  <code>/api/v1/webhooks/billing/asaas</code>
                </p>
              </div>
              <StatusDot active={h.webhooks.failedEvents === 0} label="Estável" />
            </div>

            <div className="py-3 flex items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-[#252525]">Worker do WhatsApp</p>
                <p className="text-[#6B6B6B]">
                  {h.whatsappWorker.connectedChannels} de {h.whatsappWorker.totalChannels} canais conectados
                </p>
              </div>
              <StatusDot active={true} label="Pronto" />
            </div>

            <div className="py-3 flex items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-[#252525]">Impressão (Print Bridge)</p>
                <p className="text-[#6B6B6B]">
                  {h.printing.onlineBridges} online de {h.printing.totalBridges} · {h.printing.pendingJobs} na fila
                </p>
              </div>
              <StatusDot active={true} label="Monitorado" />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

// ============================================================================
// SHELL EXCLUSIVO DO SUPER ADMIN (/super-admin)
// ============================================================================
export function SuperAdminPage() {
  const { user, logout } = useAuth();
  const loc = useLocation();
  const navigate = useNavigate();
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('admin-dark');
    return () => {
      root.classList.remove('admin-dark');
    };
  }, []);

  function onEnter() {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    setSidebarExpanded(true);
  }

  function onLeave() {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => setSidebarExpanded(false), 220);
  }

  async function handleLogout() {
    await logout();
    navigate('/login');
  }

  const initial = (user?.fullName || 'S').trim().slice(0, 1).toUpperCase();

  const renderSidebar = (isMobileSheet = false) => {
    const expanded = isMobileSheet || sidebarExpanded;
    return (
      <div
        className={`flex flex-col h-full glass-sidebar text-[#F7EDDB] transition-all duration-300 ${
          expanded ? 'glass-sidebar-expanded' : ''
        }`}
      >
        <div className="h-16 px-3.5 flex items-center justify-between border-b border-[#F7EDDB]/[0.08] shrink-0 overflow-hidden">
          <Link to="/super-admin" className="flex items-center gap-2.5 min-w-0">
            <img
              src="/assets/brand/pedi-logo.png"
              alt="Pedi"
              className={`object-contain shrink-0 transition-all duration-300 ${
                expanded ? 'h-8 w-auto' : 'h-7 w-11 mx-auto'
              }`}
            />
            {expanded && (
              <>
                <span className="h-4 w-px bg-[#F7EDDB]/18 shrink-0" />
                <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#F7EDDB]/80 whitespace-nowrap">
                  Super Admin
                </span>
              </>
            )}
          </Link>
          {isMobileSheet && (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="p-1.5 rounded-lg text-[#F7EDDB]/70 hover:text-[#F7EDDB]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto overflow-x-hidden px-2.5 py-4 space-y-5 wine-scrollbar">
          {SUPER_NAV.map((group, gIdx) => (
            <div key={group.group}>
              <div className="h-5 mb-1.5 flex items-center px-2.5">
                {expanded ? (
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#F7EDDB]/45 whitespace-nowrap">
                    {group.group}
                  </p>
                ) : (
                  gIdx > 0 && <span className="mx-auto block w-5 h-px bg-[#F7EDDB]/14" />
                )}
              </div>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const isActive = item.exact
                    ? loc.pathname === item.to
                    : loc.pathname.startsWith(item.to);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      title={!expanded ? item.label : undefined}
                      onClick={() => setMobileOpen(false)}
                      className={`group relative flex items-center h-10 rounded-xl border transition-all duration-200 ${
                        expanded ? 'px-3 gap-3 justify-start' : 'px-0 justify-center'
                      } ${
                        isActive
                          ? 'glass-nav-active font-semibold'
                          : 'border-transparent text-[#F7EDDB]/70 hover:bg-[#F7EDDB]/[0.07] hover:border-[#F7EDDB]/[0.10] hover:text-[#F7EDDB]'
                      }`}
                    >
                      {isActive && (
                        <span className="absolute left-0 top-1/2 -translate-y-1/2 h-4 w-[2.5px] rounded-r-full bg-[#F7EDDB]" />
                      )}
                      <Icon
                        strokeWidth={isActive ? 2 : 1.75}
                        className="h-[18px] w-[18px] shrink-0"
                      />
                      <span
                        className={`text-[13.5px] whitespace-nowrap overflow-hidden transition-all duration-200 ${
                          expanded ? 'opacity-100 max-w-[165px]' : 'opacity-0 max-w-0 pointer-events-none'
                        }`}
                      >
                        {item.label}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-[#F7EDDB]/[0.08] p-2.5 shrink-0 space-y-2 overflow-hidden">
          {user && (
            <div
              className={`flex items-center rounded-xl bg-black/25 border border-[#F7EDDB]/[0.08] ${
                expanded ? 'px-2.5 py-2 gap-2.5' : 'p-1.5 justify-center'
              }`}
            >
              <span className="h-7 w-7 rounded-lg bg-[#6B1A30] border border-[#F7EDDB]/20 text-[11px] font-bold text-[#F7EDDB] flex items-center justify-center shrink-0">
                {initial}
              </span>
              {expanded && (
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#F7EDDB] truncate">{user.fullName}</p>
                  <p className="text-[10px] text-[#F7EDDB]/55 truncate">{user.email}</p>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handleLogout}
            title={!expanded ? 'Sair' : undefined}
            className={`w-full flex items-center h-9 rounded-xl text-xs text-[#F7EDDB]/65 hover:text-[#F7EDDB] hover:bg-[#F7EDDB]/[0.07] cursor-pointer transition-all ${
              expanded ? 'px-3 gap-2.5 justify-start' : 'justify-center px-0'
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            {expanded && <span>Sair</span>}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen flex relative pedi-ambient-canvas text-[#F6F1EC]">
      {/* Planos arquitetônicos sólidos (ZERO gradientes, ZERO neon) */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div className="absolute -top-32 left-[10%] h-[420px] w-[520px] rounded-full bg-[#4A0E20] opacity-[0.26] blur-[125px]" />
        <div className="absolute top-[38%] right-[-6%] h-[440px] w-[440px] rounded-full bg-[#380B19] opacity-[0.22] blur-[130px]" />
        <div className="absolute -bottom-36 left-[32%] h-[380px] w-[560px] rounded-full bg-[#2B0A14] opacity-[0.24] blur-[125px]" />
      </div>

      <div className="hidden lg:block w-[72px] shrink-0" aria-hidden="true" />

      <aside
        onMouseEnter={onEnter}
        onMouseLeave={onLeave}
        className={`hidden lg:block fixed top-0 left-0 bottom-0 z-40 transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          sidebarExpanded ? 'w-[252px]' : 'w-[72px]'
        }`}
      >
        {renderSidebar(false)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{renderSidebar(true)}</div>
          <div className="flex-1 bg-black/65 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0 relative z-10">
        <header className="h-14 sticky top-0 z-30 px-4 sm:px-7 glass-header flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-xl text-[#F7EDDB]/80 hover:bg-[#F7EDDB]/10 cursor-pointer"
              aria-label="Menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="text-xs font-semibold uppercase tracking-[0.16em] text-[#F7EDDB]/70">
              Pedi · Super Admin Proprietário
            </span>
          </div>
          <div className="flex items-center gap-3">
            {user?.activeTenantId && (
              <Link
                to="/app"
                className="rounded-xl bg-[#F7EDDB]/[0.08] hover:bg-[#F7EDDB]/[0.14] border border-[#F7EDDB]/15 px-3 py-1.5 text-xs font-semibold text-[#F7EDDB] transition-colors"
              >
                Abrir painel do restaurante
              </Link>
            )}
            <span className="text-xs text-[#9E9296] hidden sm:inline">{user?.email}</span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
          <Routes>
            <Route index element={<SuperOverviewSection />} />
            <Route path="restaurantes" element={<SuperRestaurantsSection />} />
            <Route path="restaurantes/:restaurantId" element={<SuperRestaurantDetailSection />} />
            <Route path="assinaturas" element={<SuperSubscriptionsSection />} />
            <Route path="pagamentos" element={<SuperPaymentsSection />} />
            <Route path="planos" element={<SuperPlansSection />} />
            <Route path="auditoria" element={<SuperAuditSection />} />
            <Route path="configuracoes" element={<SuperSettingsSection />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}
