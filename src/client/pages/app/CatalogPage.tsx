import React, { useEffect, useState } from 'react';
import { Plus, Upload, Check, Trash2, Camera, Pencil, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL, parseBRLToCents } from '../../../shared/utils';
import { Badge, Button, Field, Input, Modal, PageHeader, Select, Tabs, Textarea, useToast, resolveProductImage } from '../../design-system';

export function CatalogPage() {
  const { toast } = useToast();
  const [tab, setTab] = useState('products');
  const [data, setData] = useState<any>({ categories: [], products: [], modifierGroups: [], stations: [], importJobs: [] });

  const [catOpen, setCatOpen] = useState(false);
  const [catName, setCatName] = useState('');
  const [modOpen, setModOpen] = useState(false);
  const [modGroupName, setModGroupName] = useState('');
  const [modMaxSelect, setModMaxSelect] = useState(5);
  const [modRequired, setModRequired] = useState(false);
  const [modCategoryIds, setModCategoryIds] = useState<string[]>([]);
  const [modOptions, setModOptions] = useState<Array<{ name: string; price: string }>>([
    { name: '', price: '0,00' },
  ]);
  const [prodOpen, setProdOpen] = useState(false);
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [quickUploadingId, setQuickUploadingId] = useState<string | null>(null);
  const [prodForm, setProdForm] = useState({ name: '', description: '', price: '', imageUrl: '', categoryId: '', stationId: '', trackStock: false });

  // PDF Importer
  const [rawText, setRawText] = useState('');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [reviewJob, setReviewJob] = useState<any>(null);
  const [reviewItems, setReviewItems] = useState<any[]>([]);

  const load = () => {
    apiFetch('/api/v1/tenant/catalog').then(setData).catch(() => undefined);
  };

  useEffect(() => {
    load();
  }, []);

  async function addCategory(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/v1/tenant/catalog/categories', { method: 'POST', json: { name: catName } });
    setCatName('');
    setCatOpen(false);
    toast('Categoria criada.', 'success');
    load();
  }

  async function saveModifierGroup(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = modOptions
      .map((m) => ({ name: m.name.trim(), priceCents: parseBRLToCents(m.price) }))
      .filter((m) => m.name.length > 0);
    if (!modGroupName.trim() || cleaned.length === 0) {
      toast('Informe o nome do grupo e pelo menos 1 adicional.', 'error');
      return;
    }
    try {
      await apiFetch('/api/v1/tenant/catalog/modifier-groups', {
        method: 'POST',
        json: {
          name: modGroupName.trim(),
          isRequired: modRequired,
          minSelect: modRequired ? 1 : 0,
          maxSelect: Math.max(1, modMaxSelect),
          allowMultiple: modMaxSelect > 1,
          categoryIds: modCategoryIds,
          modifiers: cleaned,
        },
      });
      setModOpen(false);
      setModGroupName('');
      setModMaxSelect(5);
      setModRequired(false);
      setModCategoryIds([]);
      setModOptions([{ name: '', price: '0,00' }]);
      toast('Grupo de adicionais salvo e vinculado!', 'success');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function deleteModifierGroup(group: any) {
    if (!window.confirm(`Remover o grupo de adicionais "${group.name}"?`)) return;
    await apiFetch(`/api/v1/tenant/catalog/modifier-groups/${group.id}`, { method: 'DELETE' });
    toast('Grupo de adicionais removido.', 'info');
    load();
  }

  async function uploadImageFile(file: File): Promise<string> {
    const fd = new FormData();
    fd.append('file', file);
    const resp = await fetch('/api/v1/tenant/uploads/image', {
      method: 'POST',
      credentials: 'include',
      body: fd,
    });
    const out = await resp.json();
    if (!resp.ok) throw new Error(out.error || 'Falha ao enviar imagem.');
    return out.url as string;
  }

  function openNewProductModal() {
    setEditingProdId(null);
    setProdForm({ name: '', description: '', price: '', imageUrl: '', categoryId: '', stationId: '', trackStock: false });
    setProdOpen(true);
  }

  function openEditProductModal(p: any) {
    setEditingProdId(p.id);
    setProdForm({
      name: p.name || '',
      description: p.description || '',
      price: (Number(p.price_cents || 0) / 100).toFixed(2).replace('.', ','),
      imageUrl: p.image_url || '',
      categoryId: p.category_id || '',
      stationId: p.kitchen_station_id || '',
      trackStock: Boolean(p.track_stock),
    });
    setProdOpen(true);
  }

  async function handleModalImageUpload(file: File) {
    setUploadingImage(true);
    try {
      const url = await uploadImageFile(file);
      setProdForm((f) => ({ ...f, imageUrl: url }));
      toast('Foto carregada! Clique em Salvar produto para aplicar.', 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleQuickRowImageUpload(productId: string, file: File) {
    setQuickUploadingId(productId);
    try {
      const url = await uploadImageFile(file);
      await apiFetch(`/api/v1/tenant/catalog/products/${productId}`, {
        method: 'PATCH',
        json: { imageUrl: url },
      });
      toast('Foto do produto atualizada!', 'success');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setQuickUploadingId(null);
    }
  }

  async function saveProduct(e: React.FormEvent) {
    e.preventDefault();
    const payload = {
      name: prodForm.name,
      description: prodForm.description,
      priceCents: parseBRLToCents(prodForm.price),
      imageUrl: prodForm.imageUrl.trim() ? prodForm.imageUrl.trim() : null,
      categoryId: prodForm.categoryId || null,
      kitchenStationId: prodForm.stationId || null,
      trackStock: prodForm.trackStock,
    };
    if (editingProdId) {
      await apiFetch(`/api/v1/tenant/catalog/products/${editingProdId}`, {
        method: 'PATCH',
        json: payload,
      });
      toast('Produto atualizado.', 'success');
    } else {
      await apiFetch('/api/v1/tenant/catalog/products', {
        method: 'POST',
        json: payload,
      });
      toast('Produto adicionado.', 'success');
    }
    setEditingProdId(null);
    setProdForm({ name: '', description: '', price: '', imageUrl: '', categoryId: '', stationId: '', trackStock: false });
    setProdOpen(false);
    load();
  }

  async function deleteProduct(p: any) {
    if (!window.confirm(`Remover "${p.name}" do cardápio?`)) return;
    await apiFetch(`/api/v1/tenant/catalog/products/${p.id}`, { method: 'DELETE' });
    toast('Produto removido.', 'info');
    load();
  }

  async function toggleStatus(p: any) {
    const next = p.availability_status === 'active' ? 'paused' : 'active';
    await apiFetch(`/api/v1/tenant/catalog/products/${p.id}`, {
      method: 'PATCH',
      json: { availabilityStatus: next },
    });
    toast(`Produto ${next === 'active' ? 'ativado' : 'pausado'}.`, 'info');
    load();
  }

  async function runImport(e: React.FormEvent) {
    e.preventDefault();
    setImporting(true);
    try {
      let res;
      if (pdfFile) {
        const fd = new FormData();
        fd.append('file', pdfFile);
        res = await apiFetch('/api/v1/tenant/catalog/import/pdf', { method: 'POST', body: fd });
      } else {
        res = await apiFetch('/api/v1/tenant/catalog/import/pdf', {
          method: 'POST',
          json: { rawText },
        });
      }
      setReviewJob(res.job);
      setReviewItems(
        (res.job.extracted_payload?.items || []).map((it: any) => ({ ...it, approved: true }))
      );
      toast('Extração concluída! Revise os itens antes de publicar.', 'success');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setImporting(false);
    }
  }

  async function publishReview() {
    if (!reviewJob) return;
    try {
      const res = await apiFetch(`/api/v1/tenant/catalog/import/${reviewJob.id}/publish`, {
        method: 'POST',
        json: { items: reviewItems },
      });
      toast(
        `${res.publishedCount} produto(s)${res.createdCategoriesCount ? `, ${res.createdCategoriesCount} categoria(s)` : ''}${res.createdVariantsCount ? ` e ${res.createdVariantsCount} variação(ões)` : ''} cadastrado(s) no cardápio!`,
        'success'
      );
      setReviewJob(null);
      setReviewItems([]);
      setTab('products');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  return (
    <div>
      <PageHeader
        title="Cardápio e Produtos"
        description="Gerencie categorias, produtos, adicionais e importação assistida por PDF."
        actions={
          <>
            <Button variant="secondary" onClick={() => setModOpen(true)}>Novo adicional</Button>
            <Button variant="secondary" onClick={() => setCatOpen(true)}>Nova categoria</Button>
            <Button onClick={openNewProductModal}><Plus className="h-4 w-4" /> Novo produto</Button>
          </>
        }
      />

      <Tabs
        tabs={[
          { id: 'products', label: 'Produtos', count: data.products.length },
          { id: 'modifiers', label: 'Adicionais', count: (data.modifierGroups || []).length },
          { id: 'categories', label: 'Categorias', count: data.categories.length },
          { id: 'importar', label: 'Importar PDF' },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'modifiers' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#E5E3DF] rounded-xl divide-y divide-[#E5E3DF]">
            {(data.modifierGroups || []).length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm text-[#6B6B6B]">
                  Nenhum grupo de adicionais cadastrado ainda. Quando você cadastrar adicionais e vincular às categorias, o cardápio e o bot do WhatsApp passam a perguntar automaticamente!
                </p>
                <Button size="sm" onClick={() => setModOpen(true)}>
                  <Plus className="h-4 w-4" /> Criar primeiro grupo de adicionais
                </Button>
              </div>
            ) : (
              (data.modifierGroups || []).map((g: any) => (
                <div key={g.id} className="p-5 flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-[#252525]">{g.name}</h3>
                      <Badge tone={g.is_required ? 'bordo' : 'neutral'}>
                        {g.is_required ? 'Obrigatório' : 'Opcional'} · até {g.max_select}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(g.modifiers || []).map((m: any) => (
                        <span
                          key={m.id}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E5E3DF] bg-[#FAF9F7] px-2.5 py-1 text-xs text-[#252525]"
                        >
                          <span className="font-medium">{m.name}</span>
                          <span className="text-[#702C3B] font-semibold tabular-nums">
                            {m.price_cents > 0 ? `+${formatBRL(m.price_cents)}` : 'Grátis'}
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => deleteModifierGroup(g)}>
                    <Trash2 className="h-3.5 w-3.5 text-[#9B1C1C]" />
                  </Button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'products' && (
        <div className="bg-white border border-[#E5E3DF] rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#E5E3DF] bg-[#FAF9F7] text-left text-xs text-[#6B6B6B]">
                <th className="py-3 px-4 font-medium">Produto</th>
                <th className="py-3 px-4 font-medium">Preço</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E3DF]">
              {data.products.length === 0 ? (
                <tr><td colSpan={4} className="py-10 text-center text-[#6B6B6B]">Nenhum produto cadastrado.</td></tr>
              ) : (
                data.products.map((p: any) => (
                  <tr key={p.id} className="hover:bg-[#FAF9F7]">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <label
                          className="relative group cursor-pointer shrink-0"
                          title="Clique para trocar a foto do produto"
                        >
                          <img
                            src={resolveProductImage(p.name, p.image_url)}
                            alt={p.name}
                            className={`h-12 w-12 rounded-xl object-cover border border-[#E5E3DF] ${quickUploadingId === p.id ? 'opacity-50' : ''}`}
                          />
                          <span className="absolute inset-0 rounded-xl bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                            <Camera className="h-4 w-4" />
                          </span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) void handleQuickRowImageUpload(p.id, f);
                              e.target.value = '';
                            }}
                          />
                        </label>
                        <div className="min-w-0">
                          <p className="font-bold text-[#252525]">{p.name}</p>
                          {p.description && <p className="text-xs text-[#6B6B6B] line-clamp-1">{p.description}</p>}
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-bold tabular-nums text-[#5B1728]">{formatBRL(p.price_cents)}</td>
                    <td className="py-3 px-4">
                      <Badge tone={p.availability_status === 'active' ? 'success' : 'neutral'}>
                        {p.availability_status === 'active' ? 'Ativo' : p.availability_status}
                      </Badge>
                    </td>
                    <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                      <Button variant="secondary" size="sm" onClick={() => openEditProductModal(p)}>
                        <Pencil className="h-3.5 w-3.5" /> Editar
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => toggleStatus(p)}>
                        {p.availability_status === 'active' ? 'Pausar' : 'Ativar'}
                      </Button>
                      <button
                        type="button"
                        onClick={() => deleteProduct(p)}
                        className="inline-flex items-center justify-center p-1.5 rounded-lg text-[#6B6B6B] hover:text-[#9B2226] cursor-pointer align-middle"
                        title="Remover produto"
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
      )}

      {tab === 'categories' && (
        <div className="bg-white border border-[#E5E3DF] rounded-xl divide-y divide-[#E5E3DF]">
          {data.categories.length === 0 ? (
            <p className="p-8 text-center text-sm text-[#6B6B6B]">Nenhuma categoria cadastrada.</p>
          ) : (
            data.categories.map((c: any) => (
              <div key={c.id} className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-[#252525]">{c.name}</p>
                  {c.description && <p className="text-xs text-[#6B6B6B]">{c.description}</p>}
                </div>
                <Badge tone={c.is_visible ? 'success' : 'neutral'}>{c.is_visible ? 'Visível' : 'Oculta'}</Badge>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'importar' && (
        <div className="space-y-6">
          <form onSubmit={runImport} className="bg-white border border-[#E5E3DF] rounded-xl p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#252525]">Importação inteligente de cardápio</h2>
              <p className="text-xs text-[#6B6B6B] mt-0.5">
                Envie um PDF pesquisável ou cole o texto do cardápio. Nenhum dado é inventado e nada é publicado sem sua revisão manual.
              </p>
            </div>
            <Field label="Arquivo PDF do cardápio (opcional se colar texto abaixo)">
              <input
                type="file"
                accept="application/pdf"
                onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
                className="block w-full text-xs text-[#6B6B6B]"
              />
            </Field>
            <Field label="Ou cole o texto do cardápio">
              <Textarea
                rows={5}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={'BURGERS\nX-Bacon Artesanal - Pão brioche, 180g angus e bacon R$ 36,90\n\nBEBIDAS\nRefrigerante Lata 350ml R$ 7,00'}
              />
            </Field>
            <Button type="submit" disabled={importing}>
              <Upload className="h-4 w-4" /> {importing ? 'Extraindo...' : 'Extrair para revisão'}
            </Button>
          </form>

          {reviewJob && (
            <div className="bg-white border border-[#702C3B]/40 rounded-xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-[#252525]">Revisão obrigatória antes da publicação</h3>
                  <p className="text-xs text-[#6B6B6B]">
                    Modo: {reviewJob.provider_mode} · {reviewItems.length} item(ns) extraído(s)
                  </p>
                </div>
                <Button onClick={publishReview} disabled={reviewItems.filter((i) => i.approved).length === 0}>
                  <Check className="h-4 w-4" /> Publicar aprovados
                </Button>
              </div>

              <div className="divide-y divide-[#E5E3DF] border border-[#E5E3DF] rounded-lg">
                {reviewItems.map((it, idx) => (
                  <div key={idx} className="p-3 grid grid-cols-1 md:grid-cols-12 gap-2 items-center text-sm">
                    <div className="md:col-span-1">
                      <input
                        type="checkbox"
                        checked={it.approved}
                        onChange={(e) => setReviewItems((list) => list.map((x, i) => (i === idx ? { ...x, approved: e.target.checked } : x)))}
                        className="accent-[#702C3B]"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <Input
                        value={it.categoryName}
                        onChange={(e) => setReviewItems((list) => list.map((x, i) => (i === idx ? { ...x, categoryName: e.target.value } : x)))}
                      />
                    </div>
                    <div className="md:col-span-3">
                      <Input
                        value={it.name}
                        onChange={(e) => setReviewItems((list) => list.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))}
                      />
                    </div>
                    <div className="md:col-span-3">
                      <Input
                        value={it.description}
                        placeholder="Descrição"
                        onChange={(e) => setReviewItems((list) => list.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)))}
                      />
                    </div>
                    <div className="md:col-span-2">
                      <Input
                        value={(it.priceCents / 100).toFixed(2).replace('.', ',')}
                        onChange={(e) => setReviewItems((list) => list.map((x, i) => (i === idx ? { ...x, priceCents: parseBRLToCents(e.target.value) } : x)))}
                      />
                    </div>
                    <div className="md:col-span-1 text-right">
                      <button
                        onClick={() => setReviewItems((list) => list.filter((_, i) => i !== idx))}
                        className="text-[#6B6B6B] hover:text-[#9B2226] cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <Modal open={catOpen} onClose={() => setCatOpen(false)} title="Nova categoria">
        <form onSubmit={addCategory} className="space-y-4">
          <Field label="Nome da categoria">
            <Input required value={catName} onChange={(e) => setCatName(e.target.value)} />
          </Field>
          <Button type="submit" className="w-full">Salvar categoria</Button>
        </form>
      </Modal>

      <Modal
        open={prodOpen}
        onClose={() => {
          setProdOpen(false);
          setEditingProdId(null);
        }}
        title={editingProdId ? 'Editar produto' : 'Novo produto'}
      >
        <form onSubmit={saveProduct} className="space-y-4">
          <div className="flex items-center gap-4">
            <img
              src={resolveProductImage(prodForm.name || 'Produto', prodForm.imageUrl || null)}
              alt="Prévia do produto"
              className="h-16 w-16 rounded-xl object-cover border border-[#E5E3DF] shrink-0"
            />
            <div className="flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E3DF] bg-[#FAF9F7] px-3 py-1.5 text-xs font-semibold cursor-pointer hover:bg-[#EFECE6]">
                  <Upload className="h-3.5 w-3.5 text-[#702C3B]" />
                  <span>{uploadingImage ? 'Enviando foto...' : 'Enviar foto do dispositivo'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleModalImageUpload(f);
                      e.target.value = '';
                    }}
                  />
                </label>
                {prodForm.imageUrl && (
                  <button
                    type="button"
                    onClick={() => setProdForm({ ...prodForm, imageUrl: '' })}
                    className="inline-flex items-center gap-1 text-xs text-[#6B6B6B] hover:text-[#9B2226] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" /> Remover foto
                  </button>
                )}
              </div>
              <p className="text-[11px] text-[#6B6B6B]">PNG, JPG ou WEBP até 5MB.</p>
            </div>
          </div>

          <Field label="Nome do produto">
            <Input required value={prodForm.name} onChange={(e) => setProdForm({ ...prodForm, name: e.target.value })} />
          </Field>
          <Field label="Descrição">
            <Textarea value={prodForm.description} onChange={(e) => setProdForm({ ...prodForm, description: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Preço (R$)">
              <Input required value={prodForm.price} onChange={(e) => setProdForm({ ...prodForm, price: e.target.value })} placeholder="35,90" />
            </Field>
            <Field label="Categoria">
              <Select value={prodForm.categoryId} onChange={(e) => setProdForm({ ...prodForm, categoryId: e.target.value })}>
                <option value="">Sem categoria</option>
                {data.categories.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="Ou URL da foto (opcional)">
            <Input value={prodForm.imageUrl} onChange={(e) => setProdForm({ ...prodForm, imageUrl: e.target.value })} placeholder="https://... ou /api/v1/public/media/..." />
          </Field>
          <Field label="Setor KDS">
            <Select value={prodForm.stationId} onChange={(e) => setProdForm({ ...prodForm, stationId: e.target.value })}>
              <option value="">Padrão (Cozinha)</option>
              {data.stations.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <label className="flex items-center gap-2 text-xs text-[#252525] cursor-pointer">
            <input type="checkbox" checked={prodForm.trackStock} onChange={(e) => setProdForm({ ...prodForm, trackStock: e.target.checked })} className="accent-[#702C3B]" />
            Controlar estoque simples deste produto
          </label>
          <Button type="submit" className="w-full" disabled={uploadingImage}>
            {editingProdId ? 'Salvar alterações' : 'Salvar produto'}
          </Button>
        </form>
      </Modal>

      <Modal open={modOpen} onClose={() => setModOpen(false)} title="Novo grupo de adicionais">
        <form onSubmit={saveModifierGroup} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <Field label="Nome do grupo">
                <Input
                  required
                  value={modGroupName}
                  onChange={(e) => setModGroupName(e.target.value)}
                  placeholder="Ex: Adicionais da Batata, Molhos..."
                />
              </Field>
            </div>
            <Field label="Máx. escolhas">
              <Input
                type="number"
                min={1}
                max={20}
                value={modMaxSelect}
                onChange={(e) => setModMaxSelect(Number(e.target.value) || 1)}
              />
            </Field>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#252525] cursor-pointer">
            <input
              type="checkbox"
              checked={modRequired}
              onChange={(e) => setModRequired(e.target.checked)}
              className="accent-[#5B1728]"
            />
            Seleção obrigatória no pedido
          </label>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#252525]">Opções de adicionais</span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setModOptions((prev) => [...prev, { name: '', price: '0,00' }])}
              >
                <Plus className="h-3.5 w-3.5" /> Opção
              </Button>
            </div>
            <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
              {modOptions.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <Input
                    required
                    placeholder="Ex: Bacon extra, Cheddar, Catupiry..."
                    value={opt.name}
                    onChange={(e) =>
                      setModOptions((prev) =>
                        prev.map((o, i) => (i === idx ? { ...o, name: e.target.value } : o))
                      )
                    }
                  />
                  <Input
                    className="w-28"
                    placeholder="0,00"
                    value={opt.price}
                    onChange={(e) =>
                      setModOptions((prev) =>
                        prev.map((o, i) => (i === idx ? { ...o, price: e.target.value } : o))
                      )
                    }
                  />
                  {modOptions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setModOptions((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-[#6B6B6B] hover:text-[#9B1C1C] cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {data.categories.length > 0 && (
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-[#252525]">
                Aplicar nos produtos das categorias:
              </span>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                {data.categories.map((c: any) => {
                  const selected = modCategoryIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() =>
                        setModCategoryIds((prev) =>
                          selected ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                        selected
                          ? 'bg-[#5B1728] text-white border-[#5B1728]'
                          : 'bg-white text-[#252525] border-[#E5E3DF]'
                      }`}
                    >
                      {c.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <Button type="submit" className="w-full">
            Salvar grupo de adicionais
          </Button>
        </form>
      </Modal>
    </div>
  );
}
