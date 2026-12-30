import React, { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatTimeAgoMinutes } from '../../../shared/utils';
import { Badge, Button, PageHeader, Select } from '../../design-system';

export function KdsPage() {
  const [stations, setStations] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);
  const [stationId, setStationId] = useState('all');

  const load = () => {
    apiFetch(`/api/v1/tenant/kds/board?stationId=${stationId}`)
      .then((d) => {
        setStations(d.stations);
        setTickets(d.tickets);
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    load();
    const id = setInterval(load, 6000);
    return () => clearInterval(id);
  }, [stationId]);

  async function setStatus(ticketId: string, status: 'preparing' | 'ready' | 'dispatched') {
    await apiFetch(`/api/v1/tenant/kds/tickets/${ticketId}/status`, { method: 'PATCH', json: { status } });
    load();
  }

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Produção em Tempo Real"
        title="KDS — Cozinha e Produção"
        description="Visualização legível à distância roteada automaticamente por setor."
        actions={
          <Select className="w-48" value={stationId} onChange={(e) => setStationId(e.target.value)}>
            <option value="all">Todos os setores</option>
            {stations.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </Select>
        }
      />

      {tickets.length === 0 ? (
        <div className="surface-elevated p-12 text-center text-sm text-[#6B6B6B]">
          Nenhum ticket pendente na produção.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {tickets.map((t) => {
            const mins = formatTimeAgoMinutes(t.order_created_at || t.created_at);
            const isLate = mins >= 25 && t.status !== 'ready';
            return (
              <div
                key={t.id}
                className={`surface-elevated p-5 flex flex-col justify-between gap-4 transition-all ${
                  isLate
                    ? 'border-[#F59AA0]/45'
                    : t.status === 'ready'
                      ? 'border-[#84E1B1]/40'
                      : ''
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#E5E3DF]">
                    <div>
                      <p className="text-xl font-semibold tabular-nums text-[#702C3B]">#{t.order_number}</p>
                      <p className="text-xs text-[#6B6B6B]">{t.station_name} · {t.customer_name}</p>
                    </div>
                    <div className="text-right">
                      <Badge tone={isLate ? 'danger' : t.status === 'ready' ? 'success' : t.status === 'preparing' ? 'warning' : 'bordo'}>
                        {t.status === 'new' ? 'Novo' : t.status === 'preparing' ? 'Preparo' : 'Pronto'}
                      </Badge>
                      <p className={`mt-1 text-xs tabular-nums inline-flex items-center gap-1 ${isLate ? 'text-[#9B2226] font-semibold' : 'text-[#6B6B6B]'}`}>
                        <Clock className="h-3 w-3" /> {mins} min
                      </p>
                    </div>
                  </div>
                  <ul className="space-y-2 text-sm">
                    {(t.items_snapshot || []).map((item: any, idx: number) => (
                      <li key={idx}>
                        <span className="font-semibold tabular-nums">{item.quantity}x</span> {item.name}
                        {item.modifiers?.length > 0 && (
                          <p className="text-xs text-[#6B6B6B] pl-5">+ {item.modifiers.join(', ')}</p>
                        )}
                        {item.notes && <p className="text-xs italic text-[#9A5B13] pl-5">Obs: {item.notes}</p>}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pt-2 flex gap-2">
                  {t.status === 'new' && (
                    <Button className="w-full" onClick={() => setStatus(t.id, 'preparing')}>Iniciar preparo</Button>
                  )}
                  {t.status === 'preparing' && (
                    <Button className="w-full" onClick={() => setStatus(t.id, 'ready')}>Marcar pronto</Button>
                  )}
                  {t.status === 'ready' && (
                    <Button variant="secondary" className="w-full" onClick={() => setStatus(t.id, 'dispatched')}>Expedir</Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
