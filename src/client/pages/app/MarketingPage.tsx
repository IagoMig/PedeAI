import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL, parseBRLToCents } from '../../../shared/utils';
import { Badge, Button, Field, Input, Modal, PageHeader, Select, Tabs, Textarea, useToast } from '../../design-system';

export function MarketingPage() {
  const { toast } = useToast();
  const [tab, setTab] = useState('coupons');
  const [data, setData] = useState<any>({ coupons: [], promotions: [], campaigns: [], loyalty: [] });
  const [couponOpen, setCouponOpen] = useState(false);
  const [campOpen, setCampOpen] = useState(false);
  const [couponForm, setCouponForm] = useState({ code: '', description: '', discountType: 'percent', discountValue: '10', minOrder: '30,00', firstOrderOnly: false });
  const [campForm, setCampForm] = useState({ name: '', campaignType: 'reactivation', messageTemplate: '' });

  const load = () => apiFetch('/api/v1/tenant/marketing/overview').then(setData).catch(() => undefined);
  useEffect(() => { load(); }, []);

  async function saveCoupon(e: React.FormEvent) {
    e.preventDefault();
    const val =
      couponForm.discountType === 'fixed'
        ? parseBRLToCents(couponForm.discountValue)
        : Number(couponForm.discountValue);
    await apiFetch('/api/v1/tenant/marketing/coupons', {
      method: 'POST',
      json: {
        code: couponForm.code,
        description: couponForm.description,
        discountType: couponForm.discountType,
        discountValue: val,
        minOrderCents: parseBRLToCents(couponForm.minOrder),
        firstOrderOnly: couponForm.firstOrderOnly,
      },
    });
    setCouponOpen(false);
    toast('Cupom criado e validado no backend.', 'success');
    load();
  }

  async function saveCampaign(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiFetch('/api/v1/tenant/marketing/campaigns', { method: 'POST', json: campForm });
    setCampOpen(false);
    toast(`Campanha criada (${res.campaign.eligibleOptInCustomers} clientes com opt-in LGPD).`, 'success');
    load();
  }

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Crescimento e Retenção"
        title="Cupons, Promoções e Fidelidade"
        description="Validação server-side contra abuso e campanhas estritamente restritas a clientes com consentimento."
        actions={
          <>
            <Button variant="secondary" onClick={() => setCampOpen(true)}>Nova campanha</Button>
            <Button onClick={() => setCouponOpen(true)}><Plus className="h-4 w-4" /> Novo cupom</Button>
          </>
        }
      />

      <Tabs
        tabs={[
          { id: 'coupons', label: 'Cupons', count: data.coupons.length },
          { id: 'loyalty', label: 'Fidelidade & Cashback', count: data.loyalty.length },
          { id: 'campaigns', label: 'Campanhas', count: data.campaigns.length },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'coupons' && (
        <div className="glass-panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#E5E3DF] bg-[#FAF9F7] text-left text-xs text-[#6B6B6B]">
                <th className="py-3.5 px-5 font-semibold">Código</th>
                <th className="py-3.5 px-4 font-semibold">Regra</th>
                <th className="py-3.5 px-4 font-semibold">Pedido mín.</th>
                <th className="py-3.5 px-4 font-semibold">Usos</th>
                <th className="py-3.5 px-5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E3DF]">
              {data.coupons.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-sm text-[#6B6B6B]">
                    Nenhum cupom cadastrado ainda.
                  </td>
                </tr>
              ) : (
                data.coupons.map((c: any) => (
                  <tr key={c.id}>
                    <td className="py-3.5 px-5 font-bold tracking-wide text-[#702C3B]">{c.code}</td>
                    <td className="py-3.5 px-4 text-xs">
                      {c.discount_type === 'percent'
                        ? `${c.discount_value}% off`
                        : c.discount_type === 'free_delivery'
                          ? 'Frete grátis'
                          : formatBRL(c.discount_value)}
                      {c.first_order_only ? ' · 1ª compra' : ''}
                    </td>
                    <td className="py-3.5 px-4 tabular-nums text-xs">{formatBRL(c.min_order_cents)}</td>
                    <td className="py-3.5 px-4 tabular-nums text-xs">{c.usage_count}{c.global_limit ? `/${c.global_limit}` : ''}</td>
                    <td className="py-3.5 px-5"><Badge tone={c.is_active ? 'success' : 'neutral'}>{c.is_active ? 'Ativo' : 'Inativo'}</Badge></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'loyalty' && (
        <div className="glass-panel divide-y divide-[#E5E3DF] overflow-hidden">
          {data.loyalty.length === 0 ? (
            <p className="p-10 text-center text-sm text-[#6B6B6B]">Nenhuma conta de fidelidade acumulada ainda.</p>
          ) : (
            data.loyalty.map((l: any) => (
              <div key={l.id} className="p-5 flex items-center justify-between text-sm hover:bg-[#FAF9F7] transition-colors">
                <div>
                  <p className="font-semibold text-[#252525]">{l.customer_name}</p>
                  <p className="text-xs text-[#6B6B6B] mt-0.5">{l.customer_phone} · Nível {l.tier}</p>
                </div>
                <div className="text-right tabular-nums">
                  <p className="font-bold text-[#702C3B]">{l.points_balance} pts</p>
                  {l.cashback_balance_cents > 0 && <p className="text-xs text-[#6B6B6B]">Cashback: {formatBRL(l.cashback_balance_cents)}</p>}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'campaigns' && (
        <div className="glass-panel divide-y divide-[#E5E3DF] overflow-hidden">
          {data.campaigns.length === 0 ? (
            <p className="p-10 text-center text-sm text-[#6B6B6B]">Nenhuma campanha criada.</p>
          ) : (
            data.campaigns.map((c: any) => (
              <div key={c.id} className="p-5 flex justify-between gap-4 text-sm hover:bg-[#FAF9F7] transition-colors">
                <div>
                  <p className="font-semibold text-[#252525]">{c.name}</p>
                  <p className="text-xs text-[#6B6B6B] mt-0.5">{c.message_template}</p>
                </div>
                <Badge>{c.status}</Badge>
              </div>
            ))
          )}
        </div>
      )}

      <Modal open={couponOpen} onClose={() => setCouponOpen(false)} title="Criar cupom">
        <form onSubmit={saveCoupon} className="space-y-4">
          <Field label="Código"><Input required value={couponForm.code} onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value.toUpperCase() })} placeholder="EX: SEXTA15" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo">
              <Select value={couponForm.discountType} onChange={(e) => setCouponForm({ ...couponForm, discountType: e.target.value })}>
                <option value="percent">Percentual (%)</option>
                <option value="fixed">Valor fixo (R$)</option>
                <option value="free_delivery">Frete grátis</option>
              </Select>
            </Field>
            <Field label="Valor"><Input required value={couponForm.discountValue} onChange={(e) => setCouponForm({ ...couponForm, discountValue: e.target.value })} /></Field>
          </div>
          <Field label="Pedido mínimo (R$)"><Input value={couponForm.minOrder} onChange={(e) => setCouponForm({ ...couponForm, minOrder: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" checked={couponForm.firstOrderOnly} onChange={(e) => setCouponForm({ ...couponForm, firstOrderOnly: e.target.checked })} className="accent-[#702C3B]" />
            Apenas primeira compra
          </label>
          <Button type="submit" className="w-full">Salvar cupom</Button>
        </form>
      </Modal>

      <Modal open={campOpen} onClose={() => setCampOpen(false)} title="Nova campanha consentida (LGPD)">
        <form onSubmit={saveCampaign} className="space-y-4">
          <Field label="Nome da campanha"><Input required value={campForm.name} onChange={(e) => setCampForm({ ...campForm, name: e.target.value })} /></Field>
          <Field label="Mensagem"><Textarea required value={campForm.messageTemplate} onChange={(e) => setCampForm({ ...campForm, messageTemplate: e.target.value })} /></Field>
          <Button type="submit" className="w-full">Criar rascunho</Button>
        </form>
      </Modal>
    </div>
  );
}
