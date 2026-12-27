import React, { useEffect, useState } from 'react';
import { Printer, Plus } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL, formatDateTimeBR } from '../../../shared/utils';
import { Badge, Button, Field, Input, Modal, PageHeader, Select, useToast } from '../../design-system';

export function PrintingPage() {
  const { toast } = useToast();
  const [data, setData] = useState<any>({ bridges: [], printers: [], jobs: [] });
  const [printerOpen, setPrinterOpen] = useState(false);
  const [previewJob, setPreviewJob] = useState<any>(null);
  const [form, setForm] = useState({ name: '', connectionType: 'usb', address: '', paperWidthMm: 80, isDefault: true });

  const load = () => {
    apiFetch('/api/v1/tenant/printing').then(setData).catch(() => undefined);
  };

  useEffect(() => {
    load();
  }, []);

  async function generatePairingCode() {
    const res = await apiFetch('/api/v1/tenant/printing/bridges/pairing-code', {
      method: 'POST',
      json: { name: 'Caixa Windows' },
    });
    toast(`Código gerado: ${res.bridge.pairing_code}`, 'success');
    load();
  }

  async function addPrinter(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/v1/tenant/printing/printers', { method: 'POST', json: form });
    setPrinterOpen(false);
    toast('Impressora salva.', 'success');
    load();
  }

  async function sendTest(paperWidthMm: 58 | 80) {
    await apiFetch('/api/v1/tenant/printing/test', { method: 'POST', json: { paperWidthMm } });
    toast(`Comanda de teste ${paperWidthMm}mm gerada.`, 'success');
    load();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Impressão de Comandas"
        description="Comandas térmicas 58mm e 80mm apenas com texto limpo (sem fotos de produtos)."
        actions={
          <>
            <Button variant="secondary" onClick={generatePairingCode}>
              Gerar código Windows
            </Button>
            <Button onClick={() => setPrinterOpen(true)}>
              <Plus className="h-4 w-4" /> Nova impressora
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="surface-elevated p-5 space-y-3">
          <h2 className="text-sm font-bold text-[#252525]">Conexão Windows (Print Bridge)</h2>
          {data.bridges.length === 0 ? (
            <p className="text-xs text-[#6B6B6B]">
              Clique em "Gerar código Windows" para conectar o computador do caixa.
            </p>
          ) : (
            <div className="divide-y divide-[#E5E3DF]">
              {data.bridges.map((b: any) => (
                <div key={b.id} className="py-3 flex items-center justify-between text-sm">
                  <div>
                    <p className="font-semibold text-[#252525]">{b.name}</p>
                    {b.pairing_code ? (
                      <p className="text-xs font-bold text-[#5B1728] tabular-nums">Código: {b.pairing_code}</p>
                    ) : (
                      <p className="text-xs text-[#6B6B6B]">Ativo em: {formatDateTimeBR(b.last_heartbeat_at)}</p>
                    )}
                  </div>
                  <Badge tone={b.status === 'online' ? 'success' : 'warning'}>{b.status}</Badge>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="surface-elevated p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#252525]">Impressoras</h2>
            <div className="flex gap-1.5">
              <Button variant="secondary" size="sm" onClick={() => sendTest(58)}>
                Testar 58mm
              </Button>
              <Button variant="secondary" size="sm" onClick={() => sendTest(80)}>
                Testar 80mm
              </Button>
            </div>
          </div>
          {data.printers.length === 0 ? (
            <p className="text-xs text-[#6B6B6B]">Nenhuma impressora cadastrada.</p>
          ) : (
            <div className="divide-y divide-[#E5E3DF]">
              {data.printers.map((p: any) => (
                <div key={p.id} className="py-3 flex items-center justify-between text-sm">
                  <div>
                    <p className="font-semibold text-[#252525]">{p.name}</p>
                    <p className="text-xs text-[#6B6B6B]">
                      {p.connection_type.toUpperCase()} · {p.paper_width_mm}mm
                    </p>
                  </div>
                  {p.is_default && <Badge tone="bordo">Padrão</Badge>}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="surface-elevated overflow-x-auto">
        <div className="px-5 py-4 border-b border-[#E5E3DF]">
          <h2 className="text-sm font-bold text-[#252525]">Fila de comandas</h2>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#E5E3DF] bg-[#FAF9F7] text-left text-xs text-[#6B6B6B]">
              <th className="py-3 px-4 font-semibold">Tipo</th>
              <th className="py-3 px-4 font-semibold">Bobina</th>
              <th className="py-3 px-4 font-semibold">Status</th>
              <th className="py-3 px-4 font-semibold">Horário</th>
              <th className="py-3 px-4 text-right font-semibold">Comanda</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E3DF]">
            {data.jobs.map((j: any) => (
              <tr key={j.id}>
                <td className="py-3 px-4 font-medium">
                  {j.ticket_type}
                  {j.is_reprint ? ' (reimpressão)' : ''}
                </td>
                <td className="py-3 px-4 tabular-nums text-xs">{j.paper_width_mm}mm</td>
                <td className="py-3 px-4">
                  <Badge tone={j.status === 'printed' ? 'success' : j.status === 'failed' ? 'danger' : 'warning'}>
                    {j.status}
                  </Badge>
                </td>
                <td className="py-3 px-4 text-xs text-[#6B6B6B]">{formatDateTimeBR(j.created_at)}</td>
                <td className="py-3 px-4 text-right">
                  <Button variant="secondary" size="sm" onClick={() => setPreviewJob(j)}>
                    Ver comanda
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Preview limpo da comanda térmica (somente texto, zero fotos!) */}
      <Modal
        open={Boolean(previewJob)}
        onClose={() => setPreviewJob(null)}
        title="Visualização da Comanda"
        description="Impressão térmica limpa (apenas texto)."
      >
        {previewJob && (
          <div className="space-y-4">
            <div
              id="thermal-comanda-print"
              className="rounded-xl border border-[#D8D4CC] bg-[#FFFDF9] p-5 font-mono text-xs text-black space-y-2.5"
            >
              <div className="text-center border-b border-dashed border-black/30 pb-2">
                <p className="font-bold text-sm">{previewJob.payload?.restaurantName || 'COMANDA'}</p>
                {previewJob.payload?.orderNumber > 0 && (
                  <p>PEDIDO #{previewJob.payload.orderNumber}</p>
                )}
              </div>
              {previewJob.payload?.customerName && (
                <p>
                  <strong>CLIENTE:</strong> {previewJob.payload.customerName}
                </p>
              )}
              <div className="border-y border-dashed border-black/30 py-2 space-y-1.5">
                {(previewJob.payload?.items || []).map((it: any, idx: number) => (
                  <div key={idx} className="flex justify-between gap-2">
                    <span>
                      {it.quantity}x {it.name || it.productName}
                    </span>
                    {typeof it.lineTotalCents === 'number' && (
                      <span className="tabular-nums">{formatBRL(it.lineTotalCents)}</span>
                    )}
                  </div>
                ))}
              </div>
              {typeof previewJob.payload?.totalCents === 'number' && (
                <div className="flex justify-between font-bold text-sm">
                  <span>TOTAL</span>
                  <span className="tabular-nums">{formatBRL(previewJob.payload.totalCents)}</span>
                </div>
              )}
              <p className="text-center text-[10px] text-black/60 pt-1">
                {previewJob.payload?.nonFiscalNotice || 'CONFERÊNCIA DE PEDIDO'}
              </p>
            </div>
            <div className="flex justify-end">
              <Button size="sm" onClick={() => window.print()}>
                <Printer className="h-3.5 w-3.5" /> Imprimir
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={printerOpen} onClose={() => setPrinterOpen(false)} title="Nova impressora">
        <form onSubmit={addPrinter} className="space-y-4">
          <Field label="Nome">
            <Input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Ex: Impressora Cozinha"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Conexão">
              <Select
                value={form.connectionType}
                onChange={(e) => setForm({ ...form, connectionType: e.target.value })}
              >
                <option value="usb">USB</option>
                <option value="network">Rede (IP)</option>
                <option value="preview">Apenas tela</option>
              </Select>
            </Field>
            <Field label="Bobina">
              <Select
                value={form.paperWidthMm}
                onChange={(e) => setForm({ ...form, paperWidthMm: Number(e.target.value) })}
              >
                <option value={80}>80 mm</option>
                <option value={58}>58 mm</option>
              </Select>
            </Field>
          </div>
          <Field label="Endereço IP ou nome USB (opcional)">
            <Input
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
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
