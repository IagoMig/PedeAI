import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL, parseBRLToCents } from '../../../shared/utils';
import { Badge, Button, Field, Input, Modal, PageHeader, Select, Tabs, useToast } from '../../design-system';

export function InventoryPage() {
  const { toast } = useToast();
  const [tab, setTab] = useState('ingredients');
  const [data, setData] = useState<any>({ productStock: [], ingredients: [], suppliers: [], recipes: [], movements: [] });
  const [ingOpen, setIngOpen] = useState(false);
  const [ingForm, setIngForm] = useState({ name: '', unit: 'un', unitCost: '0,00', quantity: '0', minQuantity: '10' });

  const load = () => {
    apiFetch('/api/v1/tenant/inventory').then(setData).catch(() => undefined);
  };

  useEffect(() => {
    load();
  }, []);

  async function saveIng(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/v1/tenant/inventory/ingredients', {
      method: 'POST',
      json: {
        name: ingForm.name,
        unit: ingForm.unit,
        unitCostCents: parseBRLToCents(ingForm.unitCost),
        quantity: Number(ingForm.quantity),
        minQuantity: Number(ingForm.minQuantity),
      },
    });
    setIngOpen(false);
    toast('Ingrediente cadastrado.', 'success');
    load();
  }

  return (
    <div>
      <PageHeader
        title="Estoque e Ficha Técnica"
        description="Controle simples de produtos e módulo opcional de ingredientes com baixa automática."
        actions={<Button onClick={() => setIngOpen(true)}><Plus className="h-4 w-4" /> Novo ingrediente</Button>}
      />

      <Tabs
        tabs={[
          { id: 'ingredients', label: 'Ingredientes', count: data.ingredients.length },
          { id: 'products', label: 'Estoque de produtos', count: data.productStock.length },
          { id: 'recipes', label: 'Fichas técnicas', count: data.recipes.length },
          { id: 'movements', label: 'Movimentações', count: data.movements.length },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'ingredients' && (
        <div className="bg-white border border-[#E5E3DF] rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#E5E3DF] bg-[#FAF9F7] text-left text-xs text-[#6B6B6B]">
                <th className="py-3 px-4 font-medium">Ingrediente</th>
                <th className="py-3 px-4 font-medium">Saldo</th>
                <th className="py-3 px-4 font-medium">Mínimo</th>
                <th className="py-3 px-4 font-medium">Custo unit.</th>
                <th className="py-3 px-4 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E3DF]">
              {data.ingredients.map((i: any) => {
                const low = Number(i.quantity) <= Number(i.min_quantity);
                return (
                  <tr key={i.id}>
                    <td className="py-3 px-4 font-medium">{i.name}</td>
                    <td className="py-3 px-4 tabular-nums">{Number(i.quantity)} {i.unit}</td>
                    <td className="py-3 px-4 tabular-nums text-xs text-[#6B6B6B]">{Number(i.min_quantity)} {i.unit}</td>
                    <td className="py-3 px-4 tabular-nums">{formatBRL(i.unit_cost_cents)}</td>
                    <td className="py-3 px-4"><Badge tone={low ? 'danger' : 'success'}>{low ? 'Baixo' : 'OK'}</Badge></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'products' && (
        <div className="bg-white border border-[#E5E3DF] rounded-xl divide-y divide-[#E5E3DF]">
          {data.productStock.map((p: any) => (
            <div key={p.id} className="p-4 flex justify-between text-sm">
              <span className="font-medium">{p.product_name}</span>
              <span className="tabular-nums">{Number(p.quantity)} {p.unit}</span>
            </div>
          ))}
        </div>
      )}

      {tab === 'recipes' && (
        <div className="bg-white border border-[#E5E3DF] rounded-xl divide-y divide-[#E5E3DF]">
          {data.recipes.map((r: any) => {
            const cmv = (r.items || []).reduce((s: number, i: any) => s + Number(i.costCents || 0), 0);
            const margin = r.price_cents > 0 ? Math.round(((r.price_cents - cmv) / r.price_cents) * 100) : 0;
            return (
              <div key={r.id} className="p-5 space-y-2">
                <div className="flex justify-between text-sm">
                  <span className="font-semibold">{r.product_name}</span>
                  <span className="tabular-nums text-xs text-[#6B6B6B]">
                    CMV estimado: <strong>{formatBRL(cmv)}</strong> · Margem estimada: <strong>{margin}%</strong>
                  </span>
                </div>
                <p className="text-xs text-[#6B6B6B]">
                  {(r.items || []).map((i: any) => `${i.quantity} ${i.unit} ${i.ingredientName}`).join(' · ')}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'movements' && (
        <div className="bg-white border border-[#E5E3DF] rounded-xl divide-y divide-[#E5E3DF]">
          {data.movements.map((m: any) => (
            <div key={m.id} className="p-3.5 flex justify-between text-xs">
              <span>{m.ingredient_name || m.product_name} — {m.reason}</span>
              <span className={`tabular-nums font-semibold ${Number(m.quantity_delta) < 0 ? 'text-[#9B2226]' : 'text-[#1F6E4A]'}`}>
                {Number(m.quantity_delta) > 0 ? '+' : ''}{Number(m.quantity_delta)}
              </span>
            </div>
          ))}
        </div>
      )}

      <Modal open={ingOpen} onClose={() => setIngOpen(false)} title="Novo ingrediente">
        <form onSubmit={saveIng} className="space-y-4">
          <Field label="Nome"><Input required value={ingForm.name} onChange={(e) => setIngForm({ ...ingForm, name: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Unidade">
              <Select value={ingForm.unit} onChange={(e) => setIngForm({ ...ingForm, unit: e.target.value })}>
                <option value="un">un</option><option value="g">g</option><option value="kg">kg</option><option value="ml">ml</option><option value="l">l</option>
              </Select>
            </Field>
            <Field label="Custo unit. (R$)"><Input value={ingForm.unitCost} onChange={(e) => setIngForm({ ...ingForm, unitCost: e.target.value })} /></Field>
            <Field label="Qtd atual"><Input type="number" value={ingForm.quantity} onChange={(e) => setIngForm({ ...ingForm, quantity: e.target.value })} /></Field>
            <Field label="Estoque mínimo"><Input type="number" value={ingForm.minQuantity} onChange={(e) => setIngForm({ ...ingForm, minQuantity: e.target.value })} /></Field>
          </div>
          <Button type="submit" className="w-full">Salvar ingrediente</Button>
        </form>
      </Modal>
    </div>
  );
}
