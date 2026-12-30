import React, { useEffect, useState } from 'react';
import { Plus, Check, Upload, ExternalLink } from 'lucide-react';
import { apiFetch, playOrderAlertChime, playWaiterCallBell } from '../../lib/api';
import { formatBRL, parseBRLToCents } from '../../../shared/utils';
import { Badge, Button, Field, GlassSkeleton, Input, Modal, PageHeader, RestaurantLogo, Select, useToast } from '../../design-system';

export function TeamPage() {
  const { toast } = useToast();
  const [data, setData] = useState<any>({ members: [], roles: [] });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ fullName: '', email: '', roleId: '', temporaryPassword: '' });

  const load = () => {
    apiFetch('/api/v1/tenant/team')
      .then((d) => {
        setData(d);
        if (d.roles?.[0] && !form.roleId) setForm((f) => ({ ...f, roleId: d.roles[0].id }));
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    load();
  }, []);

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/v1/tenant/team/invite', { method: 'POST', json: form });
    setOpen(false);
    toast('Membro adicionado.', 'success');
    load();
  }

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Acessos & Permissões"
        title="Equipe"
        description="Adicione funcionários e defina o acesso de cada um."
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" /> Adicionar
          </Button>
        }
      />
      <div className="surface-elevated overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#E5E3DF] bg-[#FAF9F7] text-left text-xs text-[#6B6B6B]">
              <th className="py-3.5 px-5 font-semibold">Nome</th>
              <th className="py-3.5 px-5 font-semibold">E-mail</th>
              <th className="py-3.5 px-5 font-semibold">Função</th>
              <th className="py-3.5 px-5 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E3DF]">
            {data.members.map((m: any) => (
              <tr key={m.id}>
                <td className="py-3.5 px-5 font-semibold">{m.full_name}</td>
                <td className="py-3.5 px-5 text-xs text-[#6B6B6B]">{m.email}</td>
                <td className="py-3.5 px-5">
                  <Badge tone="bordo">{m.role_name}</Badge>
                </td>
                <td className="py-3.5 px-5">
                  <Badge tone={m.status === 'active' ? 'success' : 'neutral'}>{m.status}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Adicionar funcionário">
        <form onSubmit={invite} className="space-y-4">
          <Field label="Nome">
            <Input
              required
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
            />
          </Field>
          <Field label="E-mail">
            <Input
              required
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </Field>
          <Field label="Função">
            <Select
              required
              value={form.roleId}
              onChange={(e) => setForm({ ...form, roleId: e.target.value })}
            >
              {data.roles.map((r: any) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Senha inicial (opcional)">
            <Input
              type="password"
              minLength={8}
              value={form.temporaryPassword}
              onChange={(e) => setForm({ ...form, temporaryPassword: e.target.value })}
            />
          </Field>
          <Button type="submit" className="w-full">
            Salvar
          </Button>
        </form>
      </Modal>
    </div>
  );
}

export function IntegrationsPage() {
  const { toast } = useToast();
  const [data, setData] = useState<any>({ adapters: [], webhooks: [] });
  const [url, setUrl] = useState('');

  const load = () => apiFetch('/api/v1/tenant/integrations').then(setData).catch(() => undefined);
  useEffect(() => {
    load();
  }, []);

  async function addWebhook(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiFetch('/api/v1/tenant/webhooks', {
      method: 'POST',
      json: { url, events: ['order.confirmed', 'order.ready', 'order.cancelled'] },
    });
    setUrl('');
    toast(`Webhook salvo. Chave: ${res.signingSecretOnce.slice(0, 14)}...`, 'success');
    load();
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Integrações" description="Conexões externas da sua loja." />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {data.adapters.map((a: any) => (
          <div key={a.key} className="surface-elevated p-5 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-sm font-bold text-[#252525]">{a.displayName}</h3>
              <Badge tone={a.status === 'connected_live' ? 'success' : 'warning'}>
                {a.status === 'connected_live' ? 'Conectado' : 'Modo local'}
              </Badge>
            </div>
            <p className="text-xs text-[#6B6B6B]">{a.honestNotice}</p>
          </div>
        ))}
      </div>

      <section className="surface-elevated p-5 space-y-3">
        <h2 className="text-sm font-bold">Webhooks</h2>
        <form onSubmit={addWebhook} className="flex gap-2">
          <Input
            required
            type="url"
            placeholder="https://seu-sistema.com.br/webhook"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <Button type="submit">Adicionar</Button>
        </form>
      </section>
    </div>
  );
}

export interface PlanOptionCard {
  slug: 'free' | 'pro' | 'pro-anual';
  name: string;
  badge: string;
  recommended: boolean;
  headlinePrice: string;
  priceSuffix: string;
  billingSummary: string;
  billingCycle: 'monthly' | 'yearly';
  totalChargeLabel: string;
  description: string;
  includedFeatures: string[];
  excludedFeatures?: string[];
  ctaLabel: string;
}

export const OFFICIAL_PLAN_CARDS: PlanOptionCard[] = [
  {
    slug: 'free',
    name: 'Plano Free',
    badge: 'Grátis por 2 meses',
    recommended: false,
    headlinePrice: 'Grátis',
    priceSuffix: 'por 2 meses',
    billingSummary: 'Use sem pagar nada por 60 dias. Escolha um plano pago ao final do período.',
    billingCycle: 'monthly',
    totalChargeLabel: 'R$ 0,00 durante 2 meses',
    description: 'Todas as funções liberadas sem limite de pedidos ou produtos durante os 2 meses.',
    includedFeatures: [
      'Todas as funcionalidades do Pedi',
      'Sem limitação de recursos por 2 meses',
      'Loja online estilo app, Pedidos, PDV e Cozinha',
      'Mesas com QR Code, Impressão e Financeiro',
    ],
    excludedFeatures: ['Integração e automação de WhatsApp não inclusas'],
    ctaLabel: 'Usar Plano Free',
  },
  {
    slug: 'pro',
    name: 'Plano Pro',
    badge: 'Recomendado',
    recommended: true,
    headlinePrice: 'R$ 89,90',
    priceSuffix: '/mês',
    billingSummary: 'Cartão de crédito com cobrança recorrente mensal de R$ 89,90.',
    billingCycle: 'monthly',
    totalChargeLabel: 'Cobrança mensal recorrente de R$ 89,90 no cartão de crédito',
    description: 'Sistema completo com WhatsApp integrado e atendimento automático com IA.',
    includedFeatures: [
      'Todas as funcionalidades sem limites',
      'Integração com WhatsApp',
      'Automação de atendimento com IA',
      'Todas as ferramentas de gestão',
    ],
    ctaLabel: 'Escolher Plano Pro',
  },
  {
    slug: 'pro-anual',
    name: 'Plano Pro Anual',
    badge: 'Economia no anual',
    recommended: false,
    headlinePrice: 'R$ 69,90',
    priceSuffix: '/mês no anual',
    billingSummary: 'Cobrança anual antecipada no cartão no valor total de R$ 838,80 por ano.',
    billingCycle: 'yearly',
    totalChargeLabel: 'Cobrança única anual antecipada de R$ 838,80 no cartão (equivale a R$ 69,90/mês)',
    description: 'Todos os recursos do Plano Pro pagando menos no plano anual.',
    includedFeatures: [
      'Todas as funcionalidades do Pro',
      'Integração com WhatsApp e IA',
      'Valor equivalente a R$ 69,90 por mês',
      'Pagamento anual antecipado de R$ 838,80',
    ],
    ctaLabel: 'Escolher Pro Anual',
  },
];

export function SubscriptionPage() {
  const { toast } = useToast();
  const [data, setData] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = () => apiFetch('/api/v1/tenant/subscription').then(setData).catch(() => undefined);
  useEffect(() => {
    load();
  }, []);

  async function selectPlan(card: PlanOptionCard) {
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/v1/tenant/subscription/change-plan', {
        method: 'POST',
        json: {
          planSlug: card.slug,
          billingCycle: card.billingCycle,
          paymentMethod: 'credit_card',
        },
      });
      if (res.checkoutUrl) {
        window.location.assign(res.checkoutUrl);
        return;
      }
      toast(res.honestNotice || 'Plano atualizado.', 'success');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  if (!data) return <GlassSkeleton rows={3} cards={3} />;

  const currentSlug = data.subscription?.plan_slug;

  return (
    <div className="space-y-6 animate-fade-up">
      <PageHeader
        eyebrow="Assinatura Pedi"
        title="Plano Pro"
        description="Plano Pro liberado para o seu teste com WhatsApp e todas as funções ativas."
      />

      {data.subscription && (
        <div className="glass-wine-hero p-6 sm:p-7 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F7EDDB]/70">Plano ativo na sua conta</p>
            <h2 className="text-2xl font-extrabold mt-1 text-[#F7EDDB]">{data.subscription.plan_name}</h2>
            <p className="text-xs text-[#F7EDDB]/75 mt-1">
              Status: <strong className="text-[#F7EDDB]">Liberado para teste</strong> (WhatsApp com IA e todos os módulos habilitados)
            </p>
          </div>
          {currentSlug !== 'pro' && (
            <Button
              variant="inverse"
              disabled={submitting}
              onClick={() => selectPlan(OFFICIAL_PLAN_CARDS[1])}
            >
              Liberar Plano Pro agora
            </Button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {OFFICIAL_PLAN_CARDS.map((card) => {
          const isCurrent = currentSlug === card.slug;
          return (
            <div
              key={card.slug}
              className={`rounded-2xl p-6 flex flex-col justify-between ${
                card.recommended
                  ? 'glass-cream-accent text-[#F7EDDB]'
                  : 'surface-elevated text-[#252525]'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-extrabold">{card.name}</h3>
                  {card.recommended && (
                    <span className="rounded-full bg-[#F7EDDB] text-[#3D0D1B] px-2.5 py-0.5 text-xs font-bold">
                      Recomendado
                    </span>
                  )}
                </div>

                <div>
                  <span className="font-display text-3xl font-extrabold tabular-nums">
                    {card.headlinePrice}
                  </span>
                  <span className={`ml-1 text-xs ${card.recommended ? 'text-[#F7EDDB]/75' : 'text-[#6B6B6B]'}`}>
                    {card.priceSuffix}
                  </span>
                  <p className={`mt-1.5 text-xs ${card.recommended ? 'text-[#F7EDDB]/75' : 'text-[#6B6B6B]'}`}>
                    {card.billingSummary}
                  </p>
                </div>

                <ul className="space-y-2 pt-3 border-t border-current/12 text-xs">
                  {card.includedFeatures.map((f) => (
                    <li key={f} className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 shrink-0" />
                      <span>{f}</span>
                    </li>
                  ))}
                  {(card.excludedFeatures || []).map((ex) => (
                    <li key={ex} className="opacity-70">
                      Obs: {ex}
                    </li>
                  ))}
                </ul>
              </div>

              <Button
                variant={card.recommended ? 'inverse' : isCurrent ? 'secondary' : 'primary'}
                className="w-full mt-6"
                disabled={isCurrent || submitting}
                onClick={() => selectPlan(card)}
              >
                {isCurrent ? 'Plano atual' : card.ctaLabel}
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const BANNER_PRESETS = [
  { label: 'Apenas fundo Bordô (sem foto)', url: '' },
  { label: 'Burgers', url: '/assets/food/burger-bordo.jpg' },
  { label: 'Smash', url: '/assets/food/duplo-smash.jpg' },
  { label: 'Massas', url: '/assets/food/rigatoni-rustico.jpg' },
  { label: 'Pizzas', url: '/assets/food/pizza-artesanal.jpg' },
];

export function SettingsPage() {
  const { toast } = useToast();
  const [form, setForm] = useState<any>(null);
  const [uploadingField, setUploadingField] = useState<'logo' | 'cover' | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch<{ restaurant: any }>('/api/v1/tenant/restaurant')
      .then((d) => setForm(d.restaurant))
      .catch(() => undefined);
  }, []);

  async function uploadImage(file: File, target: 'logo_url' | 'cover_url') {
    setUploadingField(target === 'logo_url' ? 'logo' : 'cover');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const resp = await fetch('/api/v1/tenant/uploads/image', {
        method: 'POST',
        credentials: 'include',
        body: fd,
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Falha no upload.');
      setForm((prev: any) => ({ ...prev, [target]: data.url }));
      toast('Imagem carregada! Clique em Salvar para publicar.', 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setUploadingField(null);
    }
  }

  const WEEKDAYS = [
    { key: 'mon', label: 'Segunda-feira' },
    { key: 'tue', label: 'Terça-feira' },
    { key: 'wed', label: 'Quarta-feira' },
    { key: 'thu', label: 'Quinta-feira' },
    { key: 'fri', label: 'Sexta-feira' },
    { key: 'sat', label: 'Sábado' },
    { key: 'sun', label: 'Domingo' },
  ];

  const defaultBusinessHours = (): Record<string, { open: string; close: string; enabled: boolean }> => ({
    mon: { open: '18:00', close: '23:30', enabled: true },
    tue: { open: '18:00', close: '23:30', enabled: true },
    wed: { open: '18:00', close: '23:30', enabled: true },
    thu: { open: '18:00', close: '23:30', enabled: true },
    fri: { open: '18:00', close: '23:30', enabled: true },
    sat: { open: '18:00', close: '23:30', enabled: true },
    sun: { open: '18:00', close: '23:30', enabled: true },
  });

  const normalizedBusinessHours = (raw: any): Record<string, { open: string; close: string; enabled: boolean }> => {
    const base = defaultBusinessHours();
    if (raw && typeof raw === 'object' && Object.keys(raw).length > 0) {
      for (const { key } of WEEKDAYS) {
        if (raw[key]) {
          base[key] = {
            open: raw[key].open || '18:00',
            close: raw[key].close || '23:30',
            enabled: Boolean(raw[key].enabled),
          };
        }
      }
    }
    return base;
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ restaurant: any; autoImportedNeighborhoods?: number }>(
        '/api/v1/tenant/restaurant',
        {
          method: 'PATCH',
          json: {
            name: form.name,
            phone: form.phone,
            logoUrl: form.logo_url || null,
            coverUrl: form.cover_url || null,
            brandColor: '#702C3B',
            addressLine: form.address_line,
            neighborhood: form.neighborhood,
            city: form.city,
            state: form.state,
            prepTimeMinutes: Number(form.prep_time_minutes),
            packagingFeeCents: Number(form.packaging_fee_cents),
            serviceFeeBps: Number(form.service_fee_bps),
            isActive: Boolean(form.is_active),
            businessHours: normalizedBusinessHours(form.business_hours),
          },
        }
      );
      if (res.autoImportedNeighborhoods && res.autoImportedNeighborhoods > 0) {
        toast(
          `Salvo! ${res.autoImportedNeighborhoods} bairros de ${form.city} foram carregados automaticamente no Delivery.`,
          'success'
        );
      } else {
        toast('Configurações da loja salvas!', 'success');
      }
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  if (!form) return <GlassSkeleton rows={4} cards={0} />;

  return (
    <div className="max-w-3xl space-y-6 animate-fade-up">
      <PageHeader
        eyebrow="Identidade & Operação"
        title="Minha Loja e Configurações"
        description="Personalize a logo, o banner do topo e os dados do restaurante."
        actions={
          <a
            href={`/${form.slug}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E3DF] bg-white px-3.5 py-2 text-xs font-bold text-[#252525] hover:bg-[#FAF9F7]"
          >
            Ver loja <ExternalLink className="h-3.5 w-3.5" />
          </a>
        }
      />

      <form onSubmit={save} className="space-y-6">
        {/* APARÊNCIA DA LOJA: BANNER E LOGO ADAPTÁVEL (FUNDO BORDÔ PADRÃO) */}
        <section className="surface-elevated p-6 space-y-6">
          <h2 className="text-base font-bold text-[#252525]">Banner e Logo da loja</h2>

          {/* Mini Prévia ao vivo com Fundo Bordô e Logo Adaptável */}
          <div className="mx-auto max-w-sm rounded-2xl border border-[#E5E3DF] overflow-hidden bg-[#5B1728] pb-4 shadow-xs">
            <div className="h-24 w-full relative overflow-hidden bg-[#3D0D1B]">
              {form.cover_url && (
                <img src={form.cover_url} alt="Banner" className="h-full w-full object-cover" />
              )}
            </div>
            <div className="px-4 -mt-6 relative z-10">
              <div className="rounded-xl bg-white p-3 flex items-center gap-3 shadow-sm">
                <RestaurantLogo logoUrl={form.logo_url} name={form.name} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-extrabold text-[#252525] truncate">
                    {form.name || 'Seu Restaurante'}
                  </p>
                  <p className="text-[11px] text-[#6B6B6B]">Identidade Bordô oficial</p>
                </div>
              </div>
            </div>
          </div>

          {/* Escolha do Banner */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-[#252525]">Banner da loja (opcional)</span>
            <div className="flex flex-wrap items-center gap-2">
              {BANNER_PRESETS.map((b) => {
                const active = (form.cover_url || '') === b.url;
                return (
                  <button
                    key={b.label}
                    type="button"
                    onClick={() => setForm({ ...form, cover_url: b.url })}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      active
                        ? 'border-[#5B1728] bg-[#F4ECEE] text-[#5B1728]'
                        : 'border-[#E5E3DF] bg-white text-[#252525]'
                    }`}
                  >
                    {b.label}
                  </button>
                );
              })}

              <label className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E3DF] bg-[#FAF9F7] px-3 py-1.5 text-xs font-semibold cursor-pointer hover:bg-[#EFECE6]">
                <Upload className="h-3.5 w-3.5 text-[#5B1728]" />
                <span>{uploadingField === 'cover' ? 'Enviando...' : 'Enviar meu banner'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => e.target.files?.[0] && uploadImage(e.target.files[0], 'cover_url')}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {/* Upload da Logo Adaptável */}
          <div className="space-y-2 pt-2 border-t border-[#EFECE6]">
            <span className="block text-xs font-semibold text-[#252525]">
              Logo do restaurante (adapta-se automaticamente a qualquer formato)
            </span>
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E3DF] bg-[#FAF9F7] px-3.5 py-2 text-xs font-semibold cursor-pointer hover:bg-[#EFECE6]">
                <Upload className="h-3.5 w-3.5 text-[#5B1728]" />
                <span>{uploadingField === 'logo' ? 'Enviando...' : 'Enviar imagem da logo'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => e.target.files?.[0] && uploadImage(e.target.files[0], 'logo_url')}
                  className="hidden"
                />
              </label>
              {form.logo_url && (
                <button
                  type="button"
                  onClick={() => setForm({ ...form, logo_url: '' })}
                  className="text-xs text-[#9B2226] hover:underline cursor-pointer"
                >
                  Remover logo
                </button>
              )}
            </div>
          </div>
        </section>

        {/* DADOS E CIDADE COM BAIRROS AUTOMÁTICOS */}
        <section className="surface-elevated p-6 space-y-4">
          <h2 className="text-base font-bold text-[#252525]">Dados do restaurante</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Nome do restaurante">
              <Input value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="WhatsApp / Telefone">
              <Input value={form.phone || ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
            <Field
              label="Cidade"
              hint="Ao informar a cidade, o sistema carrega os bairros automaticamente."
            >
              <Input value={form.city || ''} onChange={(e) => setForm({ ...form, city: e.target.value })} />
            </Field>
            <Field label="UF">
              <Input
                maxLength={2}
                value={form.state || ''}
                onChange={(e) => setForm({ ...form, state: e.target.value.toUpperCase() })}
              />
            </Field>
            <Field label="Endereço">
              <Input
                value={form.address_line || ''}
                onChange={(e) => setForm({ ...form, address_line: e.target.value })}
              />
            </Field>
            <Field label="Bairro da loja">
              <Input
                value={form.neighborhood || ''}
                onChange={(e) => setForm({ ...form, neighborhood: e.target.value })}
              />
            </Field>
            <Field label="Tempo médio de preparo (min)">
              <Input
                type="number"
                value={form.prep_time_minutes || 30}
                onChange={(e) => setForm({ ...form, prep_time_minutes: e.target.value })}
              />
            </Field>
            <Field label="Taxa de embalagem (R$)">
              <Input
                value={((form.packaging_fee_cents || 0) / 100).toFixed(2).replace('.', ',')}
                onChange={(e) => setForm({ ...form, packaging_fee_cents: parseBRLToCents(e.target.value) })}
              />
            </Field>
          </div>

          <label className="flex items-center gap-2.5 text-sm font-medium cursor-pointer pt-2">
            <input
              type="checkbox"
              checked={Boolean(form.is_active)}
              onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
              className="accent-[#5B1728] h-4 w-4"
            />
            Loja aberta e visível em /{form.slug}
          </label>
        </section>

        {/* HORÁRIO DE FUNCIONAMENTO E DIAS */}
        <section className="surface-elevated p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#252525]">Dias e horários de funcionamento</h2>
              <p className="text-xs text-[#6B6B6B] mt-0.5">
                Define os dias abertos e o horário da loja (também utilizado pelo atendente de WhatsApp no fuso de Brasília).
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                const cur = normalizedBusinessHours(form.business_hours);
                const firstEnabled =
                  WEEKDAYS.map((w) => cur[w.key]).find((d) => d.enabled) || {
                    open: '18:00',
                    close: '23:30',
                    enabled: true,
                  };
                const next: Record<string, { open: string; close: string; enabled: boolean }> = {};
                for (const { key } of WEEKDAYS) {
                  next[key] = { ...cur[key], open: firstEnabled.open, close: firstEnabled.close };
                }
                setForm({ ...form, business_hours: next });
                toast('Horário aplicado para todos os dias.', 'info');
              }}
            >
              Replicar horário p/ todos os dias
            </Button>
          </div>

          <div className="divide-y divide-[#E5E3DF] border border-[#E5E3DF] rounded-xl overflow-hidden">
            {WEEKDAYS.map(({ key, label }) => {
              const hoursMap = normalizedBusinessHours(form.business_hours);
              const day = hoursMap[key];
              return (
                <div
                  key={key}
                  className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <label className="flex items-center gap-2.5 min-w-[140px] cursor-pointer text-[#252525] font-medium">
                    <input
                      type="checkbox"
                      checked={day.enabled}
                      className="accent-[#5B1728] h-4 w-4"
                      onChange={(e) =>
                        setForm({
                          ...form,
                          business_hours: {
                            ...hoursMap,
                            [key]: { ...day, enabled: e.target.checked },
                          },
                        })
                      }
                    />
                    {label}
                  </label>
                  {day.enabled ? (
                    <div className="flex items-center gap-2">
                      <Input
                        type="time"
                        value={day.open}
                        className="w-28"
                        onChange={(e) =>
                          setForm({
                            ...form,
                            business_hours: {
                              ...hoursMap,
                              [key]: { ...day, open: e.target.value },
                            },
                          })
                        }
                      />
                      <span className="text-[#6B6B6B]">às</span>
                      <Input
                        type="time"
                        value={day.close}
                        className="w-28"
                        onChange={(e) =>
                          setForm({
                            ...form,
                            business_hours: {
                              ...hoursMap,
                              [key]: { ...day, close: e.target.value },
                            },
                          })
                        }
                      />
                    </div>
                  ) : (
                    <span className="text-[#6B6B6B] font-medium">Fechado</span>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* TESTE DOS ALERTAS SONOROS */}
        <section className="surface-elevated p-6 space-y-3">
          <h2 className="text-base font-bold text-[#252525]">Alertas sonoros da operação</h2>
          <p className="text-xs text-[#6B6B6B]">
            Sons altos e distintos para você identificar imediatamente se chegou um novo pedido ou um chamado de garçom.
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button type="button" variant="secondary" size="sm" onClick={() => playOrderAlertChime()}>
              Testar som de Novo Pedido (sino escolar)
            </Button>
            <Button type="button" variant="secondary" size="sm" onClick={() => playWaiterCallBell()}>
              Testar som de Chamar Garçom (sino de balcão)
            </Button>
          </div>
        </section>

        <div>
          <Button type="submit" size="lg" disabled={saving}>
            {saving ? 'Salvando...' : 'Salvar alterações'}
          </Button>
        </div>
      </form>
    </div>
  );
}
