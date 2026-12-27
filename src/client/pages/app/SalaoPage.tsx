import React, { useEffect, useState } from 'react';
import { QrCode, Plus, ExternalLink } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL, parseBRLToCents } from '../../../shared/utils';
import { Badge, Button, Field, Input, Modal, PageHeader, Select, Tabs, useToast } from '../../design-system';

export function SalaoPage() {
  const { toast } = useToast();
  const [tab, setTab] = useState('tables');
  const [data, setData] = useState<any>({ areas: [], tables: [], openTabs: [] });
  const [qrModal, setQrModal] = useState<{ name: string; url: string; svg: string } | null>(null);
  const [newTableOpen, setNewTableOpen] = useState(false);
  const [tableForm, setTableForm] = useState({ code: '', name: '', capacity: 4 });
  const [payTab, setPayTab] = useState<any>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'pix' | 'cash' | 'debit_card' | 'credit_card'>('pix');
  const [splitPeople, setSplitPeople] = useState(1);

  const load = () => {
    apiFetch('/api/v1/tenant/tables/overview').then(setData).catch(() => undefined);
  };

  useEffect(() => {
    load();
  }, []);

  async function showQr(tableId: string) {
    const res = await apiFetch(`/api/v1/tenant/tables/${tableId}/qrcode`);
    setQrModal(res);
  }

  async function createTable(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/v1/tenant/tables', { method: 'POST', json: tableForm });
    setNewTableOpen(false);
    setTableForm({ code: '', name: '', capacity: 4 });
    toast('Mesa criada com QR Code seguro.', 'success');
    load();
  }

  async function openTable(tableId: string) {
    await apiFetch(`/api/v1/tenant/tables/${tableId}/open`, { method: 'POST', json: { guestCount: 2 } });
    toast('Mesa aberta!', 'success');
    load();
  }

  async function submitTabPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payTab) return;
    const res = await apiFetch(`/api/v1/tenant/tabs/${payTab.id}/pay`, {
      method: 'POST',
      json: { method: payMethod, amountCents: parseBRLToCents(payAmount), splitPeople },
    });
    toast(res.closed ? 'Comanda paga e mesa liberada!' : `Pagamento parcial registrado. Restante: ${formatBRL(res.remainingCents)}`, 'success');
    setPayTab(null);
    load();
  }

  return (
    <div>
      <PageHeader
        title="Salão, Mesas e Comandas"
        description="QR Codes seguros por mesa, acompanhamento de ocupação, comandas e divisão de conta."
        actions={<Button onClick={() => setNewTableOpen(true)}><Plus className="h-4 w-4" /> Nova mesa</Button>}
      />

      <Tabs
        tabs={[
          { id: 'tables', label: 'Mapa de mesas', count: data.tables.length },
          { id: 'tabs', label: 'Comandas abertas', count: data.openTabs.length },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'tables' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.tables.map((t: any) => (
            <div key={t.id} className="bg-white border border-[#E5E3DF] rounded-xl p-5 space-y-3">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-base font-semibold text-[#252525]">{t.name}</h3>
                  <p className="text-xs text-[#6B6B6B]">Código {t.code} · {t.capacity} lugares</p>
                </div>
                <Badge tone={t.status === 'free' ? 'success' : t.status === 'awaiting_payment' ? 'warning' : 'bordo'}>
                  {t.status === 'free' ? 'Livre' : t.status === 'awaiting_payment' ? 'Aguard. conta' : 'Ocupada'}
                </Badge>
              </div>
              {t.open_balance_cents > 0 && (
                <p className="text-sm font-semibold tabular-nums text-[#702C3B]">Saldo: {formatBRL(t.open_balance_cents)}</p>
              )}
              <div className="flex items-center gap-2 pt-2 border-t border-[#E5E3DF]">
                <Button variant="secondary" size="sm" onClick={() => showQr(t.id)}>
                  <QrCode className="h-3.5 w-3.5" /> QR Code
                </Button>
                {t.status === 'free' && (
                  <Button size="sm" onClick={() => openTable(t.id)}>Abrir mesa</Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'tabs' && (
        <div className="bg-white border border-[#E5E3DF] rounded-xl divide-y divide-[#E5E3DF]">
          {data.openTabs.length === 0 ? (
            <p className="p-8 text-center text-sm text-[#6B6B6B]">Nenhuma comanda aberta no momento.</p>
          ) : (
            data.openTabs.map((tb: any) => {
              const remaining = Math.max(0, tb.total_cents - tb.paid_cents);
              return (
                <div key={tb.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-[#252525]">{tb.label}</p>
                    <p className="text-xs text-[#6B6B6B]">
                      Total: {formatBRL(tb.total_cents)} · Pago: {formatBRL(tb.paid_cents)} · Restante: <strong className="text-[#702C3B]">{formatBRL(remaining)}</strong>
                    </p>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => {
                      setPayTab(tb);
                      setPayAmount((remaining / 100).toFixed(2).replace('.', ','));
                      setSplitPeople(1);
                    }}
                  >
                    Receber / Dividir
                  </Button>
                </div>
              );
            })
          )}
        </div>
      )}

      <Modal open={Boolean(qrModal)} onClose={() => setQrModal(null)} title={`QR Code — ${qrModal?.name || ''}`}>
        {qrModal && (
          <div className="space-y-4 text-center">
            <img
              className="mx-auto w-56 h-56 border border-[#E5E3DF] rounded-xl p-3 bg-white qr-preserve-light object-contain"
              src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrModal.svg)}`}
              alt={`QR Code da ${qrModal.name}`}
            />
            <p className="text-xs text-[#6B6B6B] break-all">{qrModal.url}</p>
            <a href={qrModal.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-medium text-[#702C3B] hover:underline">
              Abrir cardápio da mesa <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        )}
      </Modal>

      <Modal open={newTableOpen} onClose={() => setNewTableOpen(false)} title="Nova mesa">
        <form onSubmit={createTable} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Código"><Input required value={tableForm.code} onChange={(e) => setTableForm({ ...tableForm, code: e.target.value })} placeholder="M07" /></Field>
            <Field label="Capacidade"><Input type="number" min={1} value={tableForm.capacity} onChange={(e) => setTableForm({ ...tableForm, capacity: Number(e.target.value) })} /></Field>
          </div>
          <Field label="Nome"><Input required value={tableForm.name} onChange={(e) => setTableForm({ ...tableForm, name: e.target.value })} placeholder="Mesa 7 — Varanda" /></Field>
          <Button type="submit" className="w-full">Criar mesa</Button>
        </form>
      </Modal>

      <Modal open={Boolean(payTab)} onClose={() => setPayTab(null)} title={`Fechar / Dividir — ${payTab?.label || ''}`}>
        {payTab && (
          <form onSubmit={submitTabPayment} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Dividir por pessoas">
                <Input
                  type="number"
                  min={1}
                  max={20}
                  value={splitPeople}
                  onChange={(e) => {
                    const n = Math.max(1, Number(e.target.value));
                    setSplitPeople(n);
                    const rem = Math.max(0, payTab.total_cents - payTab.paid_cents);
                    setPayAmount((Math.ceil(rem / n) / 100).toFixed(2).replace('.', ','));
                  }}
                />
              </Field>
              <Field label="Forma de pagamento">
                <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value as any)}>
                  <option value="pix">Pix</option>
                  <option value="cash">Dinheiro</option>
                  <option value="debit_card">Débito</option>
                  <option value="credit_card">Crédito</option>
                </Select>
              </Field>
            </div>
            <Field label="Valor recebido agora (R$)">
              <Input required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
            </Field>
            <Button type="submit" className="w-full">Confirmar pagamento</Button>
          </form>
        )}
      </Modal>
    </div>
  );
}
