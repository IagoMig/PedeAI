import React, { useEffect, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL, formatDateTimeBR } from '../../../shared/utils';
import { Badge, Button, Input, PageHeader, Select, useToast } from '../../design-system';

export function CrmPage() {
  const { toast } = useToast();
  const [customers, setCustomers] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [segment, setSegment] = useState('all');

  const load = () => {
    const qs = new URLSearchParams({ search, segment });
    apiFetch<{ customers: any[] }>(`/api/v1/tenant/customers?${qs.toString()}`)
      .then((d) => setCustomers(d.customers))
      .catch(() => undefined);
  };

  useEffect(() => {
    load();
  }, [segment]);

  async function privacyAction(customerId: string, requestType: 'opt_out' | 'deletion') {
    await apiFetch(`/api/v1/tenant/customers/${customerId}/privacy-request`, {
      method: 'POST',
      json: { requestType, notes: 'Executado via painel CRM' },
    });
    toast(requestType === 'opt_out' ? 'Opt-out de marketing registrado.' : 'Cliente anonimizado conforme LGPD.', 'info');
    load();
  }

  return (
    <div className="space-y-6 animate-fade-up">
      <PageHeader
        eyebrow="Relacionamento"
        title="Clientes e CRM (LGPD)"
        description="Histórico de compras, frequência, ticket médio, consentimentos e solicitações de privacidade."
        actions={
          <a href="/api/v1/tenant/customers/export.csv">
            <Button variant="secondary" size="sm">
              <Download className="h-3.5 w-3.5" /> Exportar CSV
            </Button>
          </a>
        }
      />

      <div className="glass-card p-3.5 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-[#6B6B6B] absolute left-3.5 top-3" />
          <Input
            className="pl-10"
            placeholder="Buscar cliente por nome, telefone ou e-mail..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
          />
        </div>
        <Select className="sm:w-52" value={segment} onChange={(e) => setSegment(e.target.value)}>
          <option value="all">Todos os segmentos</option>
          <option value="new">Novos (1 pedido)</option>
          <option value="recurrent">Recorrentes (2–4)</option>
          <option value="frequent">Frequentes (5+)</option>
          <option value="inactive">Inativos (30+ dias)</option>
        </Select>
        <Button variant="secondary" onClick={load}>Buscar</Button>
      </div>

      <div className="glass-panel overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#E5E3DF] bg-[#FAF9F7] text-left text-xs text-[#6B6B6B]">
              <th className="py-3.5 px-5 font-semibold">Cliente</th>
              <th className="py-3.5 px-4 font-semibold">Pedidos</th>
              <th className="py-3.5 px-4 font-semibold">Total gasto</th>
              <th className="py-3.5 px-4 font-semibold">Último pedido</th>
              <th className="py-3.5 px-4 font-semibold">Consentimento</th>
              <th className="py-3.5 px-5 text-right font-semibold">LGPD</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E3DF]">
            {customers.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-sm text-[#6B6B6B]">
                  Nenhum cliente encontrado neste filtro.
                </td>
              </tr>
            ) : (
              customers.map((c) => (
                <tr key={c.id}>
                  <td className="py-3.5 px-5">
                    <p className="font-semibold text-[#252525]">{c.name}</p>
                    <p className="text-xs text-[#6B6B6B]">{c.phone}</p>
                  </td>
                  <td className="py-3.5 px-4 tabular-nums font-medium">{c.order_count}</td>
                  <td className="py-3.5 px-4 tabular-nums font-bold text-[#702C3B]">{formatBRL(c.total_spent_cents)}</td>
                  <td className="py-3.5 px-4 text-xs text-[#6B6B6B]">{formatDateTimeBR(c.last_order_at)}</td>
                  <td className="py-3.5 px-4">
                    <Badge tone={c.marketing_opt_in ? 'success' : 'neutral'}>
                      {c.marketing_opt_in ? 'Opt-in ativo' : 'Sem opt-in'}
                    </Badge>
                  </td>
                  <td className="py-3.5 px-5 text-right space-x-2">
                    {c.marketing_opt_in && (
                      <Button variant="secondary" size="sm" onClick={() => privacyAction(c.id, 'opt_out')}>Opt-out</Button>
                    )}
                    {!c.anonymized_at && (
                      <Button variant="danger" size="sm" onClick={() => privacyAction(c.id, 'deletion')}>Anonimizar</Button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
