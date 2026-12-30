import React, { useEffect, useRef, useState } from 'react';
import { Printer, Plus } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { printThermalReceipt } from '../../lib/thermal-print';
import { formatBRL, formatDateTimeBR } from '../../../shared/utils';
import { Badge, Button, Field, Input, Modal, PageHeader, Select, useToast } from '../../design-system';

export function PrintingPage() {
  const { toast } = useToast();
  const [data, setData] = useState<any>({ bridges: [], printers: [], jobs: [] });
  const [printerOpen, setPrinterOpen] = useState(false);
  const [previewJob, setPreviewJob] = useState<any>(null);
  const [autoPrint, setAutoPrint] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('pedeai_auto_print');
      return saved ? saved === '1' : true;
    } catch {
      return true;
    }
  });
  const printedIdsRef = useRef<Set<string>>(new Set());
  const initialLoadedRef = useRef<boolean>(false);
  const [form, setForm] = useState({ name: '', connectionType: 'usb', address: '', paperWidthMm: 80, isDefault: true });

  const markPrinted = async (jobId: string) => {
    try {
      await apiFetch(`/api/v1/tenant/printing/jobs/${jobId}/mark-printed`, { method: 'POST' });
    } catch {
      // ignore
    }
  };

  const load = (triggerAutoPrint = false) => {
    apiFetch<any>('/api/v1/tenant/printing')
      .then((res) => {
        const jobs = res.jobs || [];
        if (!initialLoadedRef.current) {
          initialLoadedRef.current = true;
          jobs.forEach((j: any) => printedIdsRef.current.add(String(j.id)));
        } else if (triggerAutoPrint && autoPrint) {
          const freshPending = jobs.filter(
            (j: any) => j.status === 'pending' && !printedIdsRef.current.has(String(j.id))
          );
          if (freshPending.length > 0) {
            const jobToPrint = freshPending[0];
            printedIdsRef.current.add(String(jobToPrint.id));
            printThermalReceipt(jobToPrint);
            void markPrinted(jobToPrint.id);
            toast(
              `Imprimindo comanda automática (${jobToPrint.paper_width_mm || 80}mm)...`,
              'info'
            );
          }
        }
        setData(res);
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    try {
      localStorage.setItem('pedeai_auto_print', autoPrint ? '1' : '0');
    } catch {
      // ignore
    }
  }, [autoPrint]);

  useEffect(() => {
    load(false);
    const es = new EventSource('/api/v1/tenant/events/stream', { withCredentials: true });
    es.addEventListener('order.confirmed', () => load(true));
    const poll = setInterval(() => load(true), 4000);
    return () => {
      clearInterval(poll);
      es.close();
    };
  }, [autoPrint]);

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
    const res = await apiFetch<{ job: any }>('/api/v1/tenant/printing/test', {
      method: 'POST',
      json: { paperWidthMm },
    });
    toast(`Comanda de teste ${paperWidthMm}mm enviada para impressão!`, 'success');
    if (res?.job) {
      printedIdsRef.current.add(String(res.job.id));
      printThermalReceipt(res.job);
      void markPrinted(res.job.id);
    }
    load(false);
  }

  return (
    <div className="space-y-6 animate-fade-up">
      <PageHeader
        eyebrow="Hardware & Produção"
        title="Impressão de Comandas"
        description="Comandas térmicas 58mm e 80mm no tamanho exato da bobina com disparo automático ao chegar pedido."
        actions={
          <>
            <label className="inline-flex items-center gap-2 rounded-xl glass-card px-3.5 py-2 text-xs font-semibold text-[#252525] cursor-pointer">
              <input
                type="checkbox"
                checked={autoPrint}
                onChange={(e) => setAutoPrint(e.target.checked)}
                className="accent-[#6B1A30]"
              />
              Impressão automática ao chegar pedido
            </label>
            <Button variant="secondary" onClick={generatePairingCode}>
              Gerar código Windows
            </Button>
            <Button onClick={() => setPrinterOpen(true)}>
              <Plus className="h-4 w-4" /> Nova impressora
            </Button>
          </>
        }
      />

      <div className="glass-inset p-4 text-xs text-[#6B6B6B] flex flex-wrap items-center justify-between gap-2">
        <span>
          <strong className="text-[#252525]">Dica para sair direto sem a janela do Windows:</strong> abra o Chrome/Edge com{' '}
          <code className="px-1.5 py-0.5 rounded bg-[#FAF9F7] border border-[#E5E3DF] text-[#702C3B] font-mono">
            --kiosk-printing
          </code>{' '}
          no atalho (e deixe sua térmica como impressora padrão do Windows) ou use o Print Bridge.
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="glass-panel p-6 space-y-3">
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
            <div className="flex justify-end gap-2">
              <Button
                size="sm"
                onClick={() => {
                  printThermalReceipt(previewJob);
                  if (previewJob?.id && previewJob.status === 'pending') {
                    void markPrinted(previewJob.id);
                    load(false);
                  }
                }}
              >
                <Printer className="h-3.5 w-3.5" /> Imprimir ({previewJob.paper_width_mm || 80}mm)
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
