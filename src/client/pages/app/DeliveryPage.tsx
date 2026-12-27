import React, { useEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL, parseBRLToCents } from '../../../shared/utils';
import { Badge, Button, Field, Input, Modal, PageHeader, Select, Tabs, useToast } from '../../design-system';

export function DeliveryPage() {
  const { toast } = useToast();
  const [tab, setTab] = useState('zones');
  const [zones, setZones] = useState<any[]>([]);
  const [couriers, setCouriers] = useState<any[]>([]);
  const [queue, setQueue] = useState<any[]>([]);

  // Campo direto de cidade que puxa todos os bairros automaticamente
  const [cityInput, setCityInput] = useState('');
  const [stateInput, setStateInput] = useState('SP');
  const [defaultFee, setDefaultFee] = useState('7,00');
  const [autoLoadingCity, setAutoLoadingCity] = useState(false);
  const lastImportedCityRef = useRef<string>('');

  const [zoneOpen, setZoneOpen] = useState(false);
  const [zoneForm, setZoneForm] = useState({
    municipality: 'São Paulo',
    state: 'SP',
    neighborhood: '',
    fee: '7,00',
    minOrder: '25,00',
    mins: 40,
  });
  const [courierOpen, setCourierOpen] = useState(false);
  const [courierForm, setCourierForm] = useState({
    name: '',
    phone: '',
    vehicleType: 'moto',
    payoutValue: '7,00',
  });

  const load = () => {
    apiFetch<{ zones: any[] }>('/api/v1/tenant/delivery/zones')
      .then((d) => setZones(d.zones))
      .catch(() => undefined);
    apiFetch<{ couriers: any[]; dispatchQueue: any[] }>('/api/v1/tenant/delivery/couriers')
      .then((d) => {
        setCouriers(d.couriers);
        setQueue(d.dispatchQueue);
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    load();
    apiFetch<{ restaurant: any }>('/api/v1/tenant/restaurant')
      .then((d) => {
        if (d.restaurant?.city) {
          setCityInput(d.restaurant.city);
          setStateInput(d.restaurant.state || 'SP');
          lastImportedCityRef.current = `${d.restaurant.city.trim().toLowerCase()}:${(d.restaurant.state || 'SP').toUpperCase()}`;
          setZoneForm((f) => ({
            ...f,
            municipality: d.restaurant.city,
            state: d.restaurant.state || 'SP',
          }));
        }
      })
      .catch(() => undefined);
  }, []);

  async function pullNeighborhoodsForCity(
    city: string,
    uf: string,
    silentIfZero = false,
    replaceExisting = false
  ) {
    const cleanCity = city.trim();
    if (cleanCity.length < 3) return;
    setAutoLoadingCity(true);
    try {
      const res = await apiFetch<{ added: number; totalFound: number }>(
        '/api/v1/tenant/delivery/zones/import',
        {
          method: 'POST',
          json: {
            municipality: cleanCity,
            state: uf.trim().toUpperCase() || undefined,
            defaultFeeCents: parseBRLToCents(defaultFee),
            defaultMinOrderCents: 2500,
            replaceExisting,
          },
        }
      );
      lastImportedCityRef.current = `${cleanCity.toLowerCase()}:${(uf || '').toUpperCase()}`;
      setZoneForm((f) => ({ ...f, municipality: cleanCity, state: (uf || 'SP').toUpperCase() }));
      if (res.added > 0) {
        toast(`${res.added} bairros reais de ${cleanCity} carregados!`, 'success');
      } else if (res.totalFound === 0 && !silentIfZero) {
        toast(`Não encontramos bairros cadastrados para "${cleanCity}". Confira a grafia e a UF.`, 'info');
      } else if (!silentIfZero) {
        toast(`Todos os ${res.totalFound} bairros reais de ${cleanCity} já estão na lista.`, 'info');
      }
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setAutoLoadingCity(false);
    }
  }

  async function deleteZone(z: any) {
    await apiFetch(`/api/v1/tenant/delivery/zones/${z.id}`, { method: 'DELETE' });
    toast(`Bairro "${z.neighborhood}" removido.`, 'info');
    load();
  }

  // Assim que o dono digita uma cidade diferente, puxa todos os bairros automaticamente!
  useEffect(() => {
    const clean = cityInput.trim();
    if (clean.length < 3) return;
    const key = `${clean.toLowerCase()}:${(stateInput || 'SP').toUpperCase()}`;
    if (key === lastImportedCityRef.current) return;

    const timer = setTimeout(() => {
      pullNeighborhoodsForCity(clean, stateInput, true);
    }, 850);
    return () => clearTimeout(timer);
  }, [cityInput, stateInput]);

  async function addZone(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/v1/tenant/delivery/zones', {
      method: 'POST',
      json: {
        municipality: cityInput || zoneForm.municipality,
        state: stateInput || zoneForm.state,
        neighborhood: zoneForm.neighborhood,
        feeCents: parseBRLToCents(zoneForm.fee),
        minOrderCents: parseBRLToCents(zoneForm.minOrder),
        estimatedMinutes: zoneForm.mins,
      },
    });
    setZoneOpen(false);
    toast('Bairro salvo.', 'success');
    load();
  }

  async function updateZoneFee(zone: any, newFeeStr: string) {
    await apiFetch(`/api/v1/tenant/delivery/zones/${zone.id}`, {
      method: 'PATCH',
      json: { feeCents: parseBRLToCents(newFeeStr) },
    });
    toast(`Taxa de ${zone.neighborhood} atualizada.`, 'success');
    load();
  }

  async function toggleZone(z: any) {
    await apiFetch(`/api/v1/tenant/delivery/zones/${z.id}`, {
      method: 'PATCH',
      json: { isActive: !z.is_active },
    });
    load();
  }

  async function addCourier(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/v1/tenant/delivery/couriers', {
      method: 'POST',
      json: {
        name: courierForm.name,
        phone: courierForm.phone,
        vehicleType: courierForm.vehicleType,
        payoutValue: parseBRLToCents(courierForm.payoutValue),
      },
    });
    setCourierOpen(false);
    toast('Entregador salvo.', 'success');
    load();
  }

  async function assign(orderId: string, courierId: string, status: string) {
    await apiFetch('/api/v1/tenant/delivery/assign', {
      method: 'POST',
      json: { orderId, courierId, status },
    });
    toast('Entrega atualizada.', 'success');
    load();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Delivery e Bairros"
        description="Digite sua cidade abaixo para puxar todos os bairros automaticamente."
        actions={
          <Button onClick={() => (tab === 'couriers' ? setCourierOpen(true) : setZoneOpen(true))}>
            <Plus className="h-4 w-4" /> {tab === 'couriers' ? 'Novo entregador' : 'Adicionar bairro manual'}
          </Button>
        }
      />

      <Tabs
        tabs={[
          { id: 'zones', label: 'Bairros e taxas', count: zones.length },
          { id: 'dispatch', label: 'Entregas em andamento', count: queue.length },
          { id: 'couriers', label: 'Entregadores', count: couriers.length },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'zones' && (
        <div className="space-y-5">
          {/* Barra automática de cidade */}
          <div className="surface-elevated p-5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-5">
              <Field label="Cidade do restaurante">
                <Input
                  placeholder="Ex: São Paulo, Campinas, Rio de Janeiro..."
                  value={cityInput}
                  onChange={(e) => setCityInput(e.target.value)}
                />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="UF">
                <Input
                  maxLength={2}
                  value={stateInput}
                  onChange={(e) => setStateInput(e.target.value.toUpperCase())}
                />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Taxa padrão (R$)">
                <Input
                  value={defaultFee}
                  onChange={(e) => setDefaultFee(e.target.value)}
                />
              </Field>
            </div>
            <div className="sm:col-span-3 flex gap-2">
              <Button
                type="button"
                className="flex-1"
                disabled={autoLoadingCity || cityInput.trim().length < 2}
                onClick={() => pullNeighborhoodsForCity(cityInput, stateInput, false, zones.length > 0)}
              >
                {autoLoadingCity ? 'Buscando...' : 'Carregar bairros'}
              </Button>
            </div>
          </div>

          <div className="surface-elevated overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E5E3DF] bg-[#FAF9F7] text-left text-xs text-[#6B6B6B]">
                  <th className="py-3 px-4 font-semibold">Bairro</th>
                  <th className="py-3 px-4 font-semibold">Cidade</th>
                  <th className="py-3 px-4 font-semibold">Taxa (R$)</th>
                  <th className="py-3 px-4 font-semibold">Tempo</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 text-right font-semibold">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E3DF]">
                {zones.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-[#6B6B6B]">
                      Digite sua cidade acima para puxar todos os bairros automaticamente.
                    </td>
                  </tr>
                ) : (
                  zones.map((z) => (
                    <tr key={z.id} className="hover:bg-[#FAF9F7]">
                      <td className="py-3 px-4 font-semibold text-[#252525]">{z.neighborhood}</td>
                      <td className="py-3 px-4 text-xs text-[#6B6B6B]">
                        {z.municipality}/{z.state}
                      </td>
                      <td className="py-3 px-4">
                        <input
                          defaultValue={(z.fee_cents / 100).toFixed(2).replace('.', ',')}
                          onBlur={(e) => {
                            const nextCents = parseBRLToCents(e.target.value);
                            if (nextCents !== z.fee_cents) {
                              updateZoneFee(z, e.target.value);
                            }
                          }}
                          className="w-24 rounded-lg border border-[#E5E3DF] px-2.5 py-1 text-xs font-bold tabular-nums text-[#252525]"
                          aria-label={`Taxa ${z.neighborhood}`}
                        />
                      </td>
                      <td className="py-3 px-4 tabular-nums text-xs text-[#6B6B6B]">
                        {z.estimated_minutes} min
                      </td>
                      <td className="py-3 px-4">
                        <Badge tone={z.is_active ? 'success' : 'neutral'}>
                          {z.is_active ? 'Ativo' : 'Pausado'}
                        </Badge>
                      </td>
                      <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                        <Button variant="secondary" size="sm" onClick={() => toggleZone(z)}>
                          {z.is_active ? 'Pausar' : 'Ativar'}
                        </Button>
                        <button
                          type="button"
                          onClick={() => deleteZone(z)}
                          className="inline-flex items-center justify-center p-1.5 rounded-lg text-[#6B6B6B] hover:text-[#9B2226] cursor-pointer align-middle"
                          title="Excluir bairro"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'dispatch' && (
        <div className="surface-elevated divide-y divide-[#E5E3DF]">
          {queue.length === 0 ? (
            <p className="p-10 text-center text-sm text-[#6B6B6B]">Nenhuma entrega aguardando.</p>
          ) : (
            queue.map((o) => (
              <div key={o.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-bold text-[#5B1728]">
                    #{o.order_number} · {o.customer_name}
                  </p>
                  <p className="text-xs text-[#6B6B6B]">
                    {o.neighborhood || 'Entrega'} · {formatBRL(o.total_cents)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Select
                    className="w-44"
                    defaultValue={o.courier_id || ''}
                    onChange={(e) => e.target.value && assign(o.id, e.target.value, 'in_route')}
                  >
                    <option value="">Escolher entregador</option>
                    {couriers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                  {o.courier_id && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => assign(o.id, o.courier_id, 'delivered')}
                    >
                      Entregue
                    </Button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'couriers' && (
        <div className="surface-elevated overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#E5E3DF] bg-[#FAF9F7] text-left text-xs text-[#6B6B6B]">
                <th className="py-3 px-4 font-semibold">Nome</th>
                <th className="py-3 px-4 font-semibold">Telefone</th>
                <th className="py-3 px-4 font-semibold">Veículo</th>
                <th className="py-3 px-4 font-semibold">Entregas</th>
                <th className="py-3 px-4 font-semibold text-right">Total repassado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E3DF]">
              {couriers.map((c) => (
                <tr key={c.id}>
                  <td className="py-3 px-4 font-semibold">{c.name}</td>
                  <td className="py-3 px-4 text-xs text-[#6B6B6B]">{c.phone}</td>
                  <td className="py-3 px-4 text-xs">{c.vehicle_type}</td>
                  <td className="py-3 px-4 tabular-nums">{c.total_deliveries}</td>
                  <td className="py-3 px-4 text-right tabular-nums font-bold">
                    {formatBRL(c.total_payout_cents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={zoneOpen} onClose={() => setZoneOpen(false)} title="Adicionar bairro">
        <form onSubmit={addZone} className="space-y-4">
          <Field label="Nome do bairro">
            <Input
              required
              value={zoneForm.neighborhood}
              onChange={(e) => setZoneForm({ ...zoneForm, neighborhood: e.target.value })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Taxa (R$)">
              <Input
                required
                value={zoneForm.fee}
                onChange={(e) => setZoneForm({ ...zoneForm, fee: e.target.value })}
              />
            </Field>
            <Field label="Pedido mínimo (R$)">
              <Input
                required
                value={zoneForm.minOrder}
                onChange={(e) => setZoneForm({ ...zoneForm, minOrder: e.target.value })}
              />
            </Field>
          </div>
          <Button type="submit" className="w-full">
            Salvar
          </Button>
        </form>
      </Modal>

      <Modal open={courierOpen} onClose={() => setCourierOpen(false)} title="Novo entregador">
        <form onSubmit={addCourier} className="space-y-4">
          <Field label="Nome">
            <Input
              required
              value={courierForm.name}
              onChange={(e) => setCourierForm({ ...courierForm, name: e.target.value })}
            />
          </Field>
          <Field label="WhatsApp / Telefone">
            <Input
              required
              value={courierForm.phone}
              onChange={(e) => setCourierForm({ ...courierForm, phone: e.target.value })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Veículo">
              <Select
                value={courierForm.vehicleType}
                onChange={(e) => setCourierForm({ ...courierForm, vehicleType: e.target.value })}
              >
                <option value="moto">Moto</option>
                <option value="bike">Bicicleta</option>
                <option value="car">Carro</option>
              </Select>
            </Field>
            <Field label="Taxa por entrega (R$)">
              <Input
                value={courierForm.payoutValue}
                onChange={(e) => setCourierForm({ ...courierForm, payoutValue: e.target.value })}
              />
            </Field>
          </div>
          <Button type="submit" className="w-full">
            Salvar
          </Button>
        </form>
      </Modal>
    </div>
  );
}
