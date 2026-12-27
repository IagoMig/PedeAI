import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Shield,
  LogOut,
  Building2,
  CreditCard,
  Sliders,
  LifeBuoy,
  Users,
  FileSearch,
  ExternalLink,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { formatBRL, formatDateTimeBR } from '../../../shared/utils';
import { BrandMark } from '../../layouts/PublicSiteLayout';
import {
  Badge,
  BarMetricChart,
  Button,
  Field,
  Input,
  Modal,
  PageHeader,
  useToast,
} from '../../design-system';

export function PlatformAdminPage() {
  const { user, logout } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [tab, setTab] = useState('tenants');
  const [data, setData] = useState<any>(null);

  // Acesso auditado e justificado a dados de suporte do tenant (sem impersonation livre!)
  const [inspectTenant, setInspectTenant] = useState<any>(null);
  const [justification, setJustification] = useState('');
  const [inspectResult, setInspectResult] = useState<any>(null);

  const load = () => {
    apiFetch('/api/v1/platform/overview').then(setData).catch((e) => toast(e.message, 'error'));
  };

  useEffect(() => {
    load();
  }, []);

  async function runSupportInspect(e: React.FormEvent) {
    e.preventDefault();
    if (!inspectTenant) return;
    try {
      const res = await apiFetch(`/api/v1/platform/tenants/${inspectTenant.id}/support-inspect`, {
        method: 'POST',
        json: { justification },
      });
      setInspectResult(res);
      toast('Acesso de suporte registrado em auditoria.', 'info');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  const navItems = [
    { id: 'tenants', label: 'Restaurantes', icon: Building2, count: data?.tenants?.length },
    { id: 'plans', label: 'Planos SaaS', icon: CreditCard, count: data?.plans?.filter((p: any) => p.is_public)?.length },
    { id: 'flags', label: 'Feature Flags', icon: Sliders, count: data?.featureFlags?.length },
    { id: 'tickets', label: 'Suporte', icon: LifeBuoy, count: data?.tickets?.length },
    { id: 'leads', label: 'Leads Comerciais', icon: Users, count: data?.leads?.length },
    { id: 'audit', label: 'Auditoria Global', icon: FileSearch, count: data?.auditLogs?.length },
  ];

  const totalPlatformOrders = (data?.tenants || []).reduce(
    (acc: number, t: any) => acc + Number(t.orders_count || 0),
    0
  );
  const activeTenantsCount = (data?.tenants || []).filter((t: any) => t.is_active).length;

  const tenantOrderBars = (data?.tenants || []).slice(0, 6).map((t: any) => ({
    label: t.name.length > 12 ? `${t.name.slice(0, 12)}…` : t.name,
    value: Number(t.orders_count || 0),
  }));

  return (
    <div className="min-h-screen flex bg-[#F7F5F2] text-[#252525]">
      {/* Sidebar Bordô/Vinho do Console Administrativo Geral */}
      <aside className="hidden lg:flex w-68 shrink-0 flex-col bg-[#3D0D1B] text-white border-r border-white/10 sticky top-0 h-screen">
        <div className="h-16 px-5 flex items-center justify-between border-b border-white/10">
          <BrandMark dark />
          <Badge tone="inverse">SaaS Core</Badge>
        </div>

        <div className="px-5 py-4 border-b border-white/10 bg-[#5B1728]/60">
          <div className="flex items-center gap-2.5 text-xs font-semibold text-[#E8C5CD]">
            <Shield className="h-4 w-4" />
            <span>Governança Multi-Tenant</span>
          </div>
          <p className="text-xs text-white/75 mt-1 truncate">{user?.email}</p>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-[#3D0D1B] font-bold'
                    : 'text-white/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className={`h-4 w-4 ${active ? 'text-[#5B1728]' : ''}`} />
                  <span>{item.label}</span>
                </span>
                {typeof item.count === 'number' && (
                  <span
                    className={`text-xs tabular-nums px-2 py-0.5 rounded-full ${
                      active ? 'bg-[#F4ECEE] text-[#5B1728]' : 'bg-white/10 text-white/80'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-2">
          {user?.activeTenantId && (
            <Link
              to="/app"
              className="flex items-center justify-between px-3.5 py-2 text-xs font-semibold text-white bg-[#702C3B] hover:bg-[#5B1728] rounded-xl transition-colors"
            >
              <span>Painel do Restaurante</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          )}
          <button
            onClick={async () => {
              await logout();
              navigate('/login');
            }}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs text-white/75 hover:text-white hover:bg-white/10 rounded-xl cursor-pointer"
          >
            <LogOut className="h-4 w-4" /> Encerrar sessão
          </button>
        </div>
      </aside>

      {/* Conteúdo Principal */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Topbar mobile / compact */}
        <header className="lg:hidden h-14 bg-[#3D0D1B] text-white px-4 flex items-center justify-between">
          <BrandMark dark />
          <div className="flex items-center gap-3 text-xs">
            {user?.activeTenantId && (
              <Link to="/app" className="underline text-white/90">
                Restaurante
              </Link>
            )}
            <button
              onClick={async () => {
                await logout();
                navigate('/login');
              }}
              className="text-white/80 cursor-pointer"
            >
              Sair
            </button>
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-8 lg:p-10 max-w-6xl w-full mx-auto space-y-8">
          <PageHeader
            eyebrow="Console Administrativo Geral"
            title="Administração da Plataforma PedeAí"
            description="Governança isolada de restaurantes (tenants), planos SaaS, feature flags, leads e diagnóstico auditado sem impersonation livre."
          />

          {/* Navegação mobile de abas */}
          <div className="flex lg:hidden gap-1.5 overflow-x-auto pb-1">
            {navItems.map((n) => (
              <button
                key={n.id}
                onClick={() => setTab(n.id)}
                className={`px-3.5 py-2 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer ${
                  tab === n.id ? 'bg-[#5B1728] text-white' : 'bg-white border border-[#E5E3DF] text-[#252525]'
                }`}
              >
                {n.label}
              </button>
            ))}
          </div>

          {!data ? (
            <p className="text-sm text-[#6B6B6B]">Carregando console da plataforma...</p>
          ) : (
            <>
              {/* Indicadores Executivos + Gráfico de Volume por Restaurante */}
              <section className="rounded-3xl overflow-hidden border border-[#E5E3DF] bg-white">
                <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#E5E3DF] border-b border-[#E5E3DF]">
                  <div className="p-6 bg-[#5B1728] text-white">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#E8C5CD]">
                      Restaurantes cadastrados
                    </p>
                    <p className="mt-2 font-display text-3xl font-extrabold tabular-nums">
                      {data.tenants.length}
                    </p>
                    <p className="mt-1 text-xs text-white/75">{activeTenantsCount} vitrine(s) ativa(s)</p>
                  </div>
                  <div className="p-6">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#6B6B6B]">
                      Pedidos processados
                    </p>
                    <p className="mt-2 font-display text-3xl font-extrabold tabular-nums text-[#252525]">
                      {totalPlatformOrders}
                    </p>
                    <p className="mt-1 text-xs text-[#6B6B6B]">Isolamento PostgreSQL FORCE RLS</p>
                  </div>
                  <div className="p-6">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#6B6B6B]">
                      Chamados & Leads
                    </p>
                    <p className="mt-2 font-display text-3xl font-extrabold tabular-nums text-[#5B1728]">
                      {data.tickets.length} / {data.leads.length}
                    </p>
                    <p className="mt-1 text-xs text-[#6B6B6B]">Tickets de suporte / Leads comerciais</p>
                  </div>
                </div>

                {tenantOrderBars.length > 0 && (
                  <div className="p-6">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#702C3B] mb-3">
                      Volume operacional por tenant
                    </p>
                    <BarMetricChart
                      data={tenantOrderBars}
                      formatValue={(v) => `${v} ped.`}
                      height={150}
                    />
                  </div>
                )}
              </section>

              {tab === 'tenants' && (
                <div className="surface-elevated overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#E5E3DF] bg-[#FAF9F7] text-left text-xs text-[#6B6B6B]">
                        <th className="py-3.5 px-5 font-semibold">Restaurante</th>
                        <th className="py-3.5 px-5 font-semibold">Plano</th>
                        <th className="py-3.5 px-5 font-semibold">Pedidos</th>
                        <th className="py-3.5 px-5 font-semibold">Status</th>
                        <th className="py-3.5 px-5 text-right font-semibold">Suporte auditado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E3DF]">
                      {data.tenants.map((t: any) => (
                        <tr key={t.id} className="hover:bg-[#FAF9F7]">
                          <td className="py-3.5 px-5">
                            <p className="font-bold text-[#252525]">
                              {t.name} {t.is_demo && <Badge tone="warning">Demo</Badge>}
                            </p>
                            <p className="text-xs text-[#6B6B6B]">
                              /{t.slug} · {t.city || '—'}
                            </p>
                          </td>
                          <td className="py-3.5 px-5 text-xs font-medium">
                            <Badge tone="bordo">{t.plan_name || 'Plano Free'}</Badge>{' '}
                            <span className="text-[#6B6B6B] ml-1">({t.subscription_status || 'trial'})</span>
                          </td>
                          <td className="py-3.5 px-5 font-bold tabular-nums">{t.orders_count}</td>
                          <td className="py-3.5 px-5">
                            <Badge tone={t.is_active ? 'success' : 'neutral'}>
                              {t.is_active ? 'Ativo' : 'Onboarding'}
                            </Badge>
                          </td>
                          <td className="py-3.5 px-5 text-right">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                setInspectTenant(t);
                                setInspectResult(null);
                                setJustification('');
                              }}
                            >
                              Inspecionar
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {tab === 'plans' && (
                <div className="surface-elevated divide-y divide-[#E5E3DF]">
                  {data.plans
                    .filter((p: any) => p.is_public)
                    .map((p: any) => (
                      <div key={p.id} className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-sm">
                        <div className="space-y-1 max-w-xl">
                          <div className="flex items-center gap-2">
                            <p className="text-base font-bold text-[#252525]">{p.name}</p>
                            {p.is_recommended && <Badge tone="wine">Recomendado</Badge>}
                            {p.badge_label && !p.is_recommended && <Badge tone="bordo">{p.badge_label}</Badge>}
                          </div>
                          <p className="text-xs text-[#6B6B6B] leading-relaxed">{p.description}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-display text-xl font-extrabold tabular-nums text-[#5B1728]">
                            {p.price_monthly_cents === 0
                              ? 'Grátis (2 meses)'
                              : `${formatBRL(p.price_monthly_cents)}/mês`}
                          </p>
                          {p.billing_interval === 'yearly' && (
                            <p className="text-xs text-[#6B6B6B] tabular-nums">
                              Cobrança anual antecipada de {formatBRL(p.price_yearly_cents)}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                </div>
              )}

              {tab === 'flags' && (
                <div className="surface-elevated divide-y divide-[#E5E3DF]">
                  {data.featureFlags.map((f: any) => (
                    <div key={f.id} className="p-5 flex justify-between items-center text-sm">
                      <div>
                        <p className="font-mono text-xs font-bold text-[#5B1728]">{f.key}</p>
                        <p className="text-xs text-[#6B6B6B] mt-0.5">{f.description}</p>
                      </div>
                      <Badge tone={f.enabled ? 'success' : 'neutral'}>
                        {f.enabled ? 'Ativa' : 'Desativada'}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}

              {tab === 'tickets' && (
                <div className="surface-elevated divide-y divide-[#E5E3DF]">
                  {data.tickets.length === 0 ? (
                    <p className="p-10 text-center text-sm text-[#6B6B6B]">Nenhum ticket de suporte aberto.</p>
                  ) : (
                    data.tickets.map((tk: any) => (
                      <div key={tk.id} className="p-5 flex justify-between text-sm">
                        <div>
                          <p className="font-bold text-[#252525]">{tk.subject}</p>
                          <p className="text-xs text-[#6B6B6B]">
                            {tk.restaurant_name} · Prioridade {tk.priority}
                          </p>
                        </div>
                        <Badge tone="bordo">{tk.status}</Badge>
                      </div>
                    ))
                  )}
                </div>
              )}

              {tab === 'leads' && (
                <div className="surface-elevated divide-y divide-[#E5E3DF]">
                  {data.leads.length === 0 ? (
                    <p className="p-10 text-center text-sm text-[#6B6B6B]">Nenhum lead comercial ainda.</p>
                  ) : (
                    data.leads.map((l: any) => (
                      <div key={l.id} className="p-5 text-sm">
                        <p className="font-bold text-[#252525]">
                          {l.name} — {l.restaurant_name || 'Sem restaurante'}
                        </p>
                        <p className="text-xs text-[#6B6B6B] mt-0.5">
                          {l.email} · {l.phone || '—'} · {l.city || '—'}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              )}

              {tab === 'audit' && (
                <div className="surface-elevated divide-y divide-[#E5E3DF]">
                  {data.auditLogs.map((al: any) => (
                    <div key={al.id} className="p-4 text-xs flex justify-between gap-4">
                      <div>
                        <span className="font-bold text-[#5B1728]">{al.action}</span> ·{' '}
                        {al.actor_name || al.actor_role}
                        {al.justification && (
                          <p className="text-[#6B6B6B] mt-0.5">Justificativa: {al.justification}</p>
                        )}
                      </div>
                      <span className="text-[#6B6B6B] whitespace-nowrap tabular-nums">
                        {formatDateTimeBR(al.created_at)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </main>
      </div>

      <Modal
        open={Boolean(inspectTenant)}
        onClose={() => setInspectTenant(null)}
        title={`Diagnóstico auditado — ${inspectTenant?.name || ''}`}
        description="Não há impersonation livre. Todo acesso de suporte exige justificativa registrada em audit_logs."
      >
        {!inspectResult ? (
          <form onSubmit={runSupportInspect} className="space-y-4">
            <Field label="Justificativa obrigatória (mín. 10 caracteres)">
              <Input
                required
                minLength={10}
                value={justification}
                onChange={(e) => setJustification(e.target.value)}
                placeholder="Ex: Atendimento ao ticket #12 sobre fila de impressão"
              />
            </Field>
            <Button type="submit" className="w-full">
              Registrar auditoria e consultar diagnóstico
            </Button>
          </form>
        ) : (
          <div className="space-y-3 text-sm">
            <Badge tone="success">Acesso auditado registrado</Badge>
            <div className="divide-y divide-[#E5E3DF] border border-[#E5E3DF] rounded-xl">
              <div className="p-3.5 flex justify-between">
                <span>Produtos cadastrados</span>
                <strong className="tabular-nums">{inspectResult.summary.productsCount}</strong>
              </div>
              <div className="p-3.5 flex justify-between">
                <span>Pedidos totais</span>
                <strong className="tabular-nums">{inspectResult.summary.ordersCount}</strong>
              </div>
              <div className="p-3.5 flex justify-between">
                <span>Jobs de impressão pendentes</span>
                <strong className="tabular-nums">{inspectResult.summary.printJobsPending}</strong>
              </div>
              <div className="p-3.5 flex justify-between">
                <span>Status WhatsApp</span>
                <strong>{inspectResult.summary.whatsappStatus}</strong>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
