import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Pencil, BookOpen } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL, parseBRLToCents } from '../../../shared/utils';
import { Badge, Button, Field, Input, Modal, PageHeader, Select, Tabs, useToast } from '../../design-system';

interface RecipeRowDraft {
  ingredientId: string;
  quantity: string;
}

export function InventoryPage() {
  const { toast } = useToast();
  const [tab, setTab] = useState('ingredients');
  const [data, setData] = useState<any>({
    productStock: [],
    ingredients: [],
    suppliers: [],
    recipes: [],
    movements: [],
    catalogProducts: [],
  });

  // Novo ingrediente
  const [ingOpen, setIngOpen] = useState(false);
  const [ingForm, setIngForm] = useState({ name: '', unit: 'un', unitCost: '0,00', quantity: '0', minQuantity: '10' });

  // Nova / Editar Ficha Técnica
  const [recipeOpen, setRecipeOpen] = useState(false);
  const [recipeProductId, setRecipeProductId] = useState('');
  const [recipeNotes, setRecipeNotes] = useState('');
  const [recipeItems, setRecipeItems] = useState<RecipeRowDraft[]>([]);
  const [savingRecipe, setSavingRecipe] = useState(false);

  const load = () => {
    apiFetch('/api/v1/tenant/inventory').then(setData).catch(() => undefined);
  };

  useEffect(() => {
    load();
  }, []);

  async function saveIng(e: React.FormEvent) {
    e.preventDefault();
    try {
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
      setIngForm({ name: '', unit: 'un', unitCost: '0,00', quantity: '0', minQuantity: '10' });
      setIngOpen(false);
      toast('Ingrediente cadastrado.', 'success');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function deleteIngredient(ing: any) {
    if (!window.confirm(`Excluir o ingrediente "${ing.name}" do estoque?`)) return;
    try {
      await apiFetch(`/api/v1/tenant/inventory/ingredients/${ing.id}`, { method: 'DELETE' });
      toast('Ingrediente excluído.', 'info');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  function openNewRecipeModal() {
    if ((data.catalogProducts || []).length === 0) {
      toast('Cadastre produtos no Cardápio antes de criar uma ficha técnica.', 'info');
      return;
    }
    if ((data.ingredients || []).length === 0) {
      toast('Cadastre ingredientes no Estoque antes de montar a ficha técnica.', 'info');
      return;
    }
    setRecipeProductId(data.catalogProducts[0].id);
    setRecipeNotes('');
    setRecipeItems([{ ingredientId: data.ingredients[0].id, quantity: '1' }]);
    setRecipeOpen(true);
  }

  function openEditRecipeModal(r: any) {
    setRecipeProductId(r.product_id);
    setRecipeNotes(r.notes || '');
    const existing = (r.items || []).map((it: any) => ({
      ingredientId: it.ingredientId,
      quantity: String(it.quantity),
    }));
    setRecipeItems(
      existing.length > 0
        ? existing
        : data.ingredients[0]
          ? [{ ingredientId: data.ingredients[0].id, quantity: '1' }]
          : []
    );
    setRecipeOpen(true);
  }

  function addRecipeRow() {
    if (!data.ingredients[0]) return;
    setRecipeItems((prev) => [...prev, { ingredientId: data.ingredients[0].id, quantity: '1' }]);
  }

  function removeRecipeRow(idx: number) {
    setRecipeItems((prev) => prev.filter((_, i) => i !== idx));
  }

  async function saveRecipe(e: React.FormEvent) {
    e.preventDefault();
    const validItems = recipeItems
      .map((r) => ({ ingredientId: r.ingredientId, quantity: Number(r.quantity) }))
      .filter((r) => r.ingredientId && Number.isFinite(r.quantity) && r.quantity > 0);

    if (!recipeProductId || validItems.length === 0) {
      toast('Selecione um produto e pelo menos um ingrediente com quantidade maior que zero.', 'error');
      return;
    }

    setSavingRecipe(true);
    try {
      await apiFetch('/api/v1/tenant/inventory/recipes', {
        method: 'POST',
        json: {
          productId: recipeProductId,
          notes: recipeNotes.trim() || undefined,
          items: validItems,
        },
      });
      setRecipeOpen(false);
      toast('Ficha técnica salva! Os pedidos consumirão automaticamente estes ingredientes.', 'success');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSavingRecipe(false);
    }
  }

  async function deleteRecipeItem(recipeId: string, itemId: string, ingName: string) {
    if (!window.confirm(`Remover "${ingName}" desta ficha técnica?`)) return;
    try {
      await apiFetch(`/api/v1/tenant/inventory/recipes/${recipeId}/items/${itemId}`, {
        method: 'DELETE',
      });
      toast('Item removido da ficha técnica.', 'info');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function deleteRecipe(recipe: any) {
    if (!window.confirm(`Excluir toda a ficha técnica de "${recipe.product_name}"?`)) return;
    try {
      await apiFetch(`/api/v1/tenant/inventory/recipes/${recipe.id}`, { method: 'DELETE' });
      toast('Ficha técnica excluída.', 'info');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  return (
    <div>
      <PageHeader
        title="Estoque e Ficha Técnica"
        description="Ingredientes com baixa automática por ficha técnica. Estoque negativo é permitido para nunca travar pedidos."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={openNewRecipeModal}>
              <BookOpen className="h-4 w-4" /> Nova ficha técnica
            </Button>
            <Button onClick={() => setIngOpen(true)}>
              <Plus className="h-4 w-4" /> Novo ingrediente
            </Button>
          </div>
        }
      />

      <Tabs
        tabs={[
          { id: 'ingredients', label: 'Ingredientes', count: data.ingredients.length },
          { id: 'recipes', label: 'Fichas técnicas', count: data.recipes.length },
          { id: 'products', label: 'Estoque de produtos', count: data.productStock.length },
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
                <th className="py-3 px-4 font-medium text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E3DF]">
              {data.ingredients.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[#6B6B6B]">
                    Nenhum ingrediente cadastrado.
                  </td>
                </tr>
              ) : (
                data.ingredients.map((i: any) => {
                  const qty = Number(i.quantity);
                  const neg = qty < 0;
                  const low = qty <= Number(i.min_quantity);
                  return (
                    <tr key={i.id} className="hover:bg-[#FAF9F7]">
                      <td className="py-3 px-4 font-medium text-[#252525]">{i.name}</td>
                      <td className={`py-3 px-4 tabular-nums font-semibold ${neg ? 'text-[#9B2226]' : ''}`}>
                        {qty} {i.unit}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-xs text-[#6B6B6B]">
                        {Number(i.min_quantity)} {i.unit}
                      </td>
                      <td className="py-3 px-4 tabular-nums">{formatBRL(i.unit_cost_cents)}</td>
                      <td className="py-3 px-4">
                        <Badge tone={neg ? 'danger' : low ? 'warning' : 'success'}>
                          {neg ? 'Negativo' : low ? 'Baixo' : 'OK'}
                        </Badge>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => deleteIngredient(i)}
                          className="p-1.5 rounded-lg text-[#6B6B6B] hover:text-[#9B2226] cursor-pointer"
                          title="Excluir ingrediente"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'recipes' && (
        <div className="bg-white border border-[#E5E3DF] rounded-xl divide-y divide-[#E5E3DF]">
          {data.recipes.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm text-[#6B6B6B]">Nenhuma ficha técnica cadastrada ainda.</p>
              <Button size="sm" onClick={openNewRecipeModal}>
                <Plus className="h-4 w-4" /> Criar primeira ficha técnica
              </Button>
            </div>
          ) : (
            data.recipes.map((r: any) => {
              const cmv = (r.items || []).reduce((s: number, i: any) => s + Number(i.costCents || 0), 0);
              const margin = r.price_cents > 0 ? Math.round(((r.price_cents - cmv) / r.price_cents) * 100) : 0;
              return (
                <div key={r.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-sm font-bold text-[#252525]">{r.product_name}</span>
                      <span className="ml-3 tabular-nums text-xs text-[#6B6B6B]">
                        CMV: <strong>{formatBRL(cmv)}</strong> · Margem: <strong>{margin}%</strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button variant="secondary" size="sm" onClick={() => openEditRecipeModal(r)}>
                        <Pencil className="h-3.5 w-3.5" /> Editar
                      </Button>
                      <button
                        type="button"
                        onClick={() => deleteRecipe(r)}
                        className="p-1.5 rounded-lg text-[#6B6B6B] hover:text-[#9B2226] cursor-pointer"
                        title="Excluir ficha técnica"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {(r.items || []).length === 0 ? (
                    <p className="text-xs text-[#6B6B6B]">Sem ingredientes vinculados.</p>
                  ) : (
                    <div className="divide-y divide-[#E5E3DF] border border-[#E5E3DF] rounded-lg">
                      {(r.items || []).map((it: any) => (
                        <div key={it.id} className="px-3 py-2 flex items-center justify-between text-xs">
                          <span className="text-[#252525]">
                            <strong className="tabular-nums">
                              {Number(it.quantity)} {it.unit}
                            </strong>{' '}
                            de {it.ingredientName}
                          </span>
                          <div className="flex items-center gap-3">
                            <span className="tabular-nums text-[#6B6B6B]">
                              {formatBRL(it.costCents || 0)}
                            </span>
                            <button
                              type="button"
                              onClick={() => deleteRecipeItem(r.id, it.id, it.ingredientName)}
                              className="text-[#6B6B6B] hover:text-[#9B2226] cursor-pointer"
                              title="Remover item da ficha técnica"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'products' && (
        <div className="bg-white border border-[#E5E3DF] rounded-xl divide-y divide-[#E5E3DF]">
          {data.productStock.length === 0 ? (
            <p className="p-8 text-center text-sm text-[#6B6B6B]">Nenhum produto com controle de estoque ativo.</p>
          ) : (
            data.productStock.map((p: any) => (
              <div key={p.id} className="p-4 flex justify-between text-sm">
                <span className="font-medium text-[#252525]">{p.product_name}</span>
                <span className={`tabular-nums font-semibold ${Number(p.quantity) < 0 ? 'text-[#9B2226]' : ''}`}>
                  {Number(p.quantity)} {p.unit}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'movements' && (
        <div className="bg-white border border-[#E5E3DF] rounded-xl divide-y divide-[#E5E3DF]">
          {data.movements.length === 0 ? (
            <p className="p-8 text-center text-sm text-[#6B6B6B]">Nenhuma movimentação registrada.</p>
          ) : (
            data.movements.map((m: any) => (
              <div key={m.id} className="p-3.5 flex justify-between text-xs">
                <span className="text-[#252525]">
                  {m.ingredient_name || m.product_name} — <span className="text-[#6B6B6B]">{m.reason}</span>
                </span>
                <span
                  className={`tabular-nums font-semibold ${
                    Number(m.quantity_delta) < 0 ? 'text-[#9B2226]' : 'text-[#1F6E4A]'
                  }`}
                >
                  {Number(m.quantity_delta) > 0 ? '+' : ''}
                  {Number(m.quantity_delta)}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {/* Modal: Novo Ingrediente */}
      <Modal open={ingOpen} onClose={() => setIngOpen(false)} title="Novo ingrediente">
        <form onSubmit={saveIng} className="space-y-4">
          <Field label="Nome">
            <Input required value={ingForm.name} onChange={(e) => setIngForm({ ...ingForm, name: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Unidade">
              <Select value={ingForm.unit} onChange={(e) => setIngForm({ ...ingForm, unit: e.target.value })}>
                <option value="un">un</option>
                <option value="g">g</option>
                <option value="kg">kg</option>
                <option value="ml">ml</option>
                <option value="l">l</option>
                <option value="pct">pct</option>
                <option value="cx">cx</option>
              </Select>
            </Field>
            <Field label="Custo unit. (R$)">
              <Input value={ingForm.unitCost} onChange={(e) => setIngForm({ ...ingForm, unitCost: e.target.value })} />
            </Field>
            <Field label="Qtd atual (pode ser negativa)">
              <Input type="number" step="any" value={ingForm.quantity} onChange={(e) => setIngForm({ ...ingForm, quantity: e.target.value })} />
            </Field>
            <Field label="Estoque mínimo">
              <Input type="number" step="any" value={ingForm.minQuantity} onChange={(e) => setIngForm({ ...ingForm, minQuantity: e.target.value })} />
            </Field>
          </div>
          <Button type="submit" className="w-full">Salvar ingrediente</Button>
        </form>
      </Modal>

      {/* Modal: Criar / Editar Ficha Técnica */}
      <Modal open={recipeOpen} onClose={() => setRecipeOpen(false)} title="Ficha Técnica do Produto">
        <form onSubmit={saveRecipe} className="space-y-4">
          <Field label="Produto do cardápio">
            <Select value={recipeProductId} onChange={(e) => setRecipeProductId(e.target.value)}>
              {(data.catalogProducts || []).map((p: any) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({formatBRL(p.price_cents)})
                </option>
              ))}
            </Select>
          </Field>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#252525]">
                Ingredientes consumidos por unidade vendida
              </span>
              <button
                type="button"
                onClick={addRecipeRow}
                className="text-xs font-bold text-[#702C3B] hover:underline cursor-pointer"
              >
                + Adicionar ingrediente
              </button>
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {recipeItems.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-7">
                    <Select
                      value={row.ingredientId}
                      onChange={(e) =>
                        setRecipeItems((list) =>
                          list.map((it, i) => (i === idx ? { ...it, ingredientId: e.target.value } : it))
                        )
                      }
                    >
                      {(data.ingredients || []).map((ing: any) => (
                        <option key={ing.id} value={ing.id}>
                          {ing.name} ({ing.unit})
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="col-span-4">
                    <Input
                      type="number"
                      step="any"
                      min="0.001"
                      placeholder="Qtd"
                      value={row.quantity}
                      onChange={(e) =>
                        setRecipeItems((list) =>
                          list.map((it, i) => (i === idx ? { ...it, quantity: e.target.value } : it))
                        )
                      }
                    />
                  </div>
                  <div className="col-span-1 text-right">
                    <button
                      type="button"
                      onClick={() => removeRecipeRow(idx)}
                      className="p-1 text-[#6B6B6B] hover:text-[#9B2226] cursor-pointer"
                      title="Remover"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <Field label="Observações (opcional)">
            <Input
              value={recipeNotes}
              onChange={(e) => setRecipeNotes(e.target.value)}
              placeholder="Ex: porção padrão 180g"
            />
          </Field>

          <Button type="submit" className="w-full" disabled={savingRecipe}>
            {savingRecipe ? 'Salvando...' : 'Salvar ficha técnica'}
          </Button>
        </form>
      </Modal>
    </div>
  );
}
