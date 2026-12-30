import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PublicSiteLayout } from '../../layouts/PublicSiteLayout';
import { Button, Field, Input, Select, useToast } from '../../design-system';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { slugify } from '../../../shared/utils';

export function OnboardingPage() {
  const { refresh } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    name: '',
    phone: '',
    establishmentType: 'Restaurante',
    city: '',
    state: 'SP',
    slug: '',
    prepTimeMinutes: 35,
  });
  const [detectedCount, setDetectedCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  // Ao digitar a cidade, já consulta automaticamente os bairros
  useEffect(() => {
    const clean = form.city.trim();
    if (clean.length < 3) {
      setDetectedCount(null);
      return;
    }
    const timer = setTimeout(() => {
      apiFetch<{ count: number; state: string }>(
        `/api/v1/tenant/delivery/lookup-city?city=${encodeURIComponent(clean)}&state=${encodeURIComponent(form.state)}`
      )
        .then((res) => {
          setDetectedCount(res.count);
          if (res.state && res.state.length === 2) {
            setForm((prev) => ({ ...prev, state: res.state }));
          }
        })
        .catch(() => undefined);
    }, 550);
    return () => clearTimeout(timer);
  }, [form.city]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiFetch<{ autoImportedNeighborhoods?: number }>(
        '/api/v1/tenant/onboarding/restaurant',
        { method: 'POST', json: form }
      );
      await refresh();
      if (res.autoImportedNeighborhoods && res.autoImportedNeighborhoods > 0) {
        toast(
          `Loja criada com ${res.autoImportedNeighborhoods} bairros de ${form.city} configurados automaticamente!`,
          'success'
        );
      } else {
        toast('Loja criada com sucesso!', 'success');
      }
      navigate('/app');
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <PublicSiteLayout surface="wine">
      <div className="mx-auto max-w-xl px-4 py-14">
        <div className="bg-white text-[#252525] rounded-3xl p-8 space-y-6 wine-stage-shadow">
          <div>
            <h1 className="text-2xl font-extrabold text-[#252525]">Dados do seu restaurante</h1>
            <p className="mt-1 text-sm text-[#6B6B6B]">
              Preencha o básico para abrir sua loja agora.
            </p>
          </div>
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Nome do restaurante">
                <Input
                  required
                  value={form.name}
                  onChange={(e) =>
                    setForm({ ...form, name: e.target.value, slug: form.slug || slugify(e.target.value) })
                  }
                />
              </Field>
              <Field label="Categoria">
                <Select
                  value={form.establishmentType}
                  onChange={(e) => setForm({ ...form, establishmentType: e.target.value })}
                >
                  <option>Restaurante</option>
                  <option>Hamburgueria</option>
                  <option>Pizzaria</option>
                  <option>Japonesa</option>
                  <option>Cafeteria</option>
                  <option>Açaí e Sorveteria</option>
                  <option>Marmitaria</option>
                </Select>
              </Field>
              <Field label="Link da sua loja" hint={`pedi.com.br/${form.slug || 'sua-loja'}`}>
                <Input
                  required
                  value={form.slug}
                  onChange={(e) => setForm({ ...form, slug: slugify(e.target.value) })}
                />
              </Field>
              <Field label="WhatsApp / Telefone">
                <Input
                  required
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </Field>
              <Field
                label="Cidade"
                hint={
                  detectedCount
                    ? `${detectedCount} bairros encontrados automaticamente para o delivery.`
                    : 'Os bairros serão puxados automaticamente.'
                }
              >
                <Input
                  required
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  placeholder="Ex: São Paulo"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="UF">
                  <Input
                    maxLength={2}
                    value={form.state}
                    onChange={(e) => setForm({ ...form, state: e.target.value.toUpperCase() })}
                  />
                </Field>
                <Field label="Preparo (min)">
                  <Input
                    type="number"
                    min={5}
                    max={180}
                    value={form.prepTimeMinutes}
                    onChange={(e) => setForm({ ...form, prepTimeMinutes: Number(e.target.value) })}
                  />
                </Field>
              </div>
            </div>
            <div className="pt-2">
              <Button type="submit" size="lg" className="w-full" disabled={loading}>
                {loading ? 'Criando loja...' : 'Criar minha loja'}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </PublicSiteLayout>
  );
}
