import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { Badge, Button, Field, Input, Modal, PageHeader, Tabs, useToast } from '../../design-system';

export function ReservasPage() {
  const { toast } = useToast();
  const [tab, setTab] = useState('reservations');
  const [data, setData] = useState<any>({ reservations: [], waitlist: [] });
  const [resOpen, setResOpen] = useState(false);
  const [waitOpen, setWaitOpen] = useState(false);
  const [resForm, setResForm] = useState({ customerName: '', customerPhone: '', partySize: 2, reservationDate: new Date().toISOString().slice(0, 10), reservationTime: '20:00' });
  const [waitForm, setWaitForm] = useState({ customerName: '', customerPhone: '', partySize: 2, estimatedWaitMinutes: 20 });

  const load = () => {
    apiFetch('/api/v1/tenant/reservations').then(setData).catch(() => undefined);
  };

  useEffect(() => {
    load();
  }, []);

  async function saveRes(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/v1/tenant/reservations', { method: 'POST', json: resForm });
    setResOpen(false);
    toast('Reserva registrada.', 'success');
    load();
  }

  async function saveWait(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/v1/tenant/waitlist', { method: 'POST', json: waitForm });
    setWaitOpen(false);
    toast('Adicionado à lista de espera.', 'success');
    load();
  }

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Atendimento Presencial"
        title="Reservas e Lista de Espera"
        description="Organize turnos, reservas antecipadas e fila presencial."
        actions={
          <>
            <Button variant="secondary" onClick={() => setWaitOpen(true)}>Lista de espera</Button>
            <Button onClick={() => setResOpen(true)}><Plus className="h-4 w-4" /> Nova reserva</Button>
          </>
        }
      />
      <Tabs
        tabs={[
          { id: 'reservations', label: 'Reservas', count: data.reservations.length },
          { id: 'waitlist', label: 'Lista de espera', count: data.waitlist.length },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'reservations' ? (
        <div className="glass-panel divide-y divide-[#E5E3DF] overflow-hidden">
          {data.reservations.length === 0 ? (
            <p className="p-10 text-center text-sm text-[#6B6B6B]">Nenhuma reserva cadastrada.</p>
          ) : (
            data.reservations.map((r: any) => (
              <div key={r.id} className="p-5 flex items-center justify-between text-sm hover:bg-[#FAF9F7] transition-colors">
                <div>
                  <p className="font-semibold text-[#252525]">{r.customer_name} · {r.party_size} pessoas</p>
                  <p className="text-xs text-[#6B6B6B] mt-0.5">{r.reservation_date} às {r.reservation_time} · {r.customer_phone}</p>
                </div>
                <Badge tone="bordo">{r.status}</Badge>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="glass-panel divide-y divide-[#E5E3DF] overflow-hidden">
          {data.waitlist.length === 0 ? (
            <p className="p-10 text-center text-sm text-[#6B6B6B]">Fila de espera vazia.</p>
          ) : (
            data.waitlist.map((w: any) => (
              <div key={w.id} className="p-5 flex items-center justify-between text-sm hover:bg-[#FAF9F7] transition-colors">
                <div>
                  <p className="font-semibold text-[#252525]">#{w.position} · {w.customer_name} ({w.party_size}p)</p>
                  <p className="text-xs text-[#6B6B6B] mt-0.5">Espera estimada: {w.estimated_wait_minutes} min · {w.customer_phone}</p>
                </div>
                <Badge>{w.status}</Badge>
              </div>
            ))
          )}
        </div>
      )}

      <Modal open={resOpen} onClose={() => setResOpen(false)} title="Nova reserva">
        <form onSubmit={saveRes} className="space-y-4">
          <Field label="Cliente"><Input required value={resForm.customerName} onChange={(e) => setResForm({ ...resForm, customerName: e.target.value })} /></Field>
          <Field label="Telefone"><Input required value={resForm.customerPhone} onChange={(e) => setResForm({ ...resForm, customerPhone: e.target.value })} /></Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Data"><Input type="date" required value={resForm.reservationDate} onChange={(e) => setResForm({ ...resForm, reservationDate: e.target.value })} /></Field>
            <Field label="Hora"><Input type="time" required value={resForm.reservationTime} onChange={(e) => setResForm({ ...resForm, reservationTime: e.target.value })} /></Field>
            <Field label="Pessoas"><Input type="number" min={1} value={resForm.partySize} onChange={(e) => setResForm({ ...resForm, partySize: Number(e.target.value) })} /></Field>
          </div>
          <Button type="submit" className="w-full">Salvar reserva</Button>
        </form>
      </Modal>

      <Modal open={waitOpen} onClose={() => setWaitOpen(false)} title="Adicionar à lista de espera">
        <form onSubmit={saveWait} className="space-y-4">
          <Field label="Nome"><Input required value={waitForm.customerName} onChange={(e) => setWaitForm({ ...waitForm, customerName: e.target.value })} /></Field>
          <Field label="Telefone"><Input required value={waitForm.customerPhone} onChange={(e) => setWaitForm({ ...waitForm, customerPhone: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Pessoas"><Input type="number" min={1} value={waitForm.partySize} onChange={(e) => setWaitForm({ ...waitForm, partySize: Number(e.target.value) })} /></Field>
            <Field label="Espera est. (min)"><Input type="number" min={5} value={waitForm.estimatedWaitMinutes} onChange={(e) => setWaitForm({ ...waitForm, estimatedWaitMinutes: Number(e.target.value) })} /></Field>
          </div>
          <Button type="submit" className="w-full">Entrar na fila</Button>
        </form>
      </Modal>
    </div>
  );
}
