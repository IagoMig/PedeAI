import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Bell, Receipt, Plus, Minus } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL } from '../../../shared/utils';
import { Input, RestaurantLogo, useToast, resolveProductImage } from '../../design-system';

export function QrTablePage() {
  const { qrToken } = useParams();
  const { toast } = useToast();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [qtyMap, setQtyMap] = useState<Record<string, number>>({});
  const [customerName, setCustomerName] = useState('');
  const [sending, setSending] = useState(false);

  const load = () => {
    apiFetch(`/api/v1/public/table/${qrToken}`)
      .then(setData)
      .catch((e) => setError(e.message));
  };

  useEffect(() => {
    load();
  }, [qrToken]);

  async function sendRound() {
    const items = Object.entries(qtyMap)
      .filter(([, q]) => q > 0)
      .map(([productId, quantity]) => ({ productId, quantity }));
    if (items.length === 0) return;
    setSending(true);
    try {
      await apiFetch(`/api/v1/public/table/${qrToken}/orders`, {
        method: 'POST',
        json: { customerName: customerName || 'Cliente', items },
      });
      setQtyMap({});
      toast('Pedido enviado para a cozinha!', 'success');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSending(false);
    }
  }

  async function requestService(type: 'waiter' | 'bill') {
    try {
      await apiFetch(`/api/v1/public/table/${qrToken}/request`, { method: 'POST', json: { type } });
      toast(type === 'bill' ? 'Conta solicitada!' : 'Garçom chamado!', 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  if (error) {
    return (
      <div className="min-h-screen bg-white flex justify-center">
        <div className="w-full max-w-[480px] min-h-screen bg-[#5B1728] text-white flex items-center justify-center p-6 text-center text-sm">
          {error}
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="min-h-screen bg-white flex justify-center">
        <div className="w-full max-w-[480px] min-h-screen bg-[#5B1728] flex items-center justify-center text-sm text-white/80">
          Carregando cardápio da mesa...
        </div>
      </div>
    );
  }

  const totalSelected = Object.entries(qtyMap).reduce((sum, [id, q]) => {
    const p = data.products.find((pr: any) => pr.id === id);
    return sum + (p ? p.price_cents * q : 0);
  }, 0);

  return (
    <div className="min-h-screen bg-white flex justify-center">
      <div className="w-full max-w-[480px] min-h-screen bg-[#5B1728] text-white flex flex-col relative pb-24 sm:border-x sm:border-[#E5E3DF] sm:shadow-[0_0_32px_rgba(91,23,40,0.12)]">
        <header className="bg-[#3D0D1B] border-b border-white/12 px-4 py-5">
          <div className="flex items-center gap-3.5">
            <RestaurantLogo logoUrl={data.restaurant.logo_url} name={data.restaurant.name} size="sm" />
            <div>
              <p className="text-xs text-white/75 font-medium">{data.restaurant.name}</p>
              <h1 className="text-xl font-extrabold">{data.table.name}</h1>
            </div>
          </div>
          <div className="mt-3.5 flex gap-2">
            <button
              type="button"
              onClick={() => requestService('waiter')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 px-3 py-1.5 text-xs font-bold cursor-pointer"
            >
              <Bell className="h-3.5 w-3.5" /> Chamar garçom
            </button>
            <button
              type="button"
              onClick={() => requestService('bill')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 px-3 py-1.5 text-xs font-bold cursor-pointer"
            >
              <Receipt className="h-3.5 w-3.5" /> Pedir a conta
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 space-y-3">
          <Input
            placeholder="Seu nome (opcional)"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
          />

          <div className="space-y-2.5">
            {data.products.map((p: any) => {
              const q = qtyMap[p.id] || 0;
              return (
                <div
                  key={p.id}
                  className="bg-white text-[#252525] rounded-2xl p-3.5 flex items-center justify-between gap-3 shadow-sm"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={resolveProductImage(p.name, p.image_url)}
                      alt={p.name}
                      className="h-16 w-16 rounded-xl object-cover border border-[#EFECE6] shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#252525] truncate">{p.name}</p>
                      {p.description && (
                        <p className="text-xs text-[#6B6B6B] line-clamp-2">{p.description}</p>
                      )}
                      <p className="text-sm font-extrabold tabular-nums mt-1 text-[#5B1728]">
                        {formatBRL(p.price_cents)}
                      </p>
                    </div>
                  </div>
                  <div className="inline-flex items-center border border-[#E5E3DF] rounded-xl shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setQtyMap((m) => ({ ...m, [p.id]: Math.max(0, (m[p.id] || 0) - 1) }))
                      }
                      className="p-2 cursor-pointer"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="px-2.5 text-sm font-bold tabular-nums">{q}</span>
                    <button
                      type="button"
                      onClick={() => setQtyMap((m) => ({ ...m, [p.id]: (m[p.id] || 0) + 1 }))}
                      className="p-2 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {data.orders?.length > 0 && (
            <div className="rounded-2xl bg-white text-[#252525] p-4 space-y-2">
              <h2 className="text-xs font-bold text-[#6B6B6B]">Pedidos desta mesa</h2>
              {data.orders.map((o: any) => (
                <div key={o.id} className="flex justify-between text-sm">
                  <span>
                    Rodada {o.round_number} · #{o.order_number}
                  </span>
                  <span className="tabular-nums font-bold text-[#5B1728]">
                    {formatBRL(o.total_cents)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </main>

        {totalSelected > 0 && (
          <div className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[480px] z-30 p-3 bg-[#3D0D1B] border-t border-white/15">
            <button
              type="button"
              onClick={sendRound}
              disabled={sending}
              className="w-full rounded-xl px-4 py-3.5 bg-white text-[#3D0D1B] text-sm font-extrabold flex items-center justify-between cursor-pointer"
            >
              <span>{sending ? 'Enviando...' : 'Pedir na mesa'}</span>
              <span className="tabular-nums font-extrabold text-[#5B1728]">{formatBRL(totalSelected)}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
