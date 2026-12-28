export interface KmTier {
  maxKm: number;
  feeCents: number;
}

export interface DeliveryKmConfig {
  enabled: boolean;
  originAddress: string;
  originPostalCode?: string;
  originLat: number;
  originLng: number;
  maxRadiusKm: number;
  tiers: KmTier[];
}

export interface KmEstimateInput {
  postalCode?: string | null;
  street?: string | null;
  number?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
}

export interface KmEstimateResult {
  deliverable: boolean;
  distanceKm: number;
  billedKm: number;
  feeCents: number;
  resolvedAddress?: string;
  reason?: string;
}

const geocodeCache = new Map<string, { lat: number; lng: number; display: string; expiresAt: number }>();

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function queryNominatim(query: string): Promise<{ lat: number; lng: number; display: string } | null> {
  const cacheKey = query.toLowerCase().trim();
  const cached = geocodeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { lat: cached.lat, lng: cached.lng, display: cached.display };
  }

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&q=${encodeURIComponent(query)}`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'PedeAI-Delivery/1.0 (contato@pedeai.com.br)' },
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return null;
    const rows = (await resp.json()) as Array<{ lat?: string; lon?: string; display_name?: string }>;
    const first = rows[0];
    if (!first?.lat || !first?.lon) return null;
    const result = {
      lat: Number(first.lat),
      lng: Number(first.lon),
      display: first.display_name || query,
    };
    if (!Number.isFinite(result.lat) || !Number.isFinite(result.lng)) return null;
    geocodeCache.set(cacheKey, { ...result, expiresAt: Date.now() + 24 * 60 * 60 * 1000 });
    return result;
  } catch {
    return null;
  }
}

export async function geocodeBrazilAddress(
  input: KmEstimateInput
): Promise<{ lat: number; lng: number; display: string; neighborhood?: string } | null> {
  let street = (input.street || '').trim();
  let neighborhood = (input.neighborhood || '').trim();
  let city = (input.city || '').trim();
  let state = (input.state || '').trim().toUpperCase();
  const cepDigits = (input.postalCode || '').replace(/\D/g, '');

  // 1. Se tiver CEP, enriquecer com ViaCEP oficial (gratuito, sem chave)
  if (cepDigits.length === 8) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3500);
      const r = await fetch(`https://viacep.com.br/ws/${cepDigits}/json/`, { signal: ctrl.signal });
      clearTimeout(timer);
      if (r.ok) {
        const v = (await r.json()) as {
          erro?: boolean;
          logradouro?: string;
          bairro?: string;
          localidade?: string;
          uf?: string;
        };
        if (!v.erro) {
          if (!street && v.logradouro) street = v.logradouro;
          if (!neighborhood && v.bairro) neighborhood = v.bairro;
          if (!city && v.localidade) city = v.localidade;
          if (!state && v.uf) state = v.uf;
        }
      }
    } catch {
      // ignora falha de rede
    }
  }

  const queries: string[] = [];
  if (street && city) {
    const numPart = input.number && input.number !== 'S/N' ? ` ${input.number}` : '';
    queries.push(`${street}${numPart}, ${neighborhood ? neighborhood + ', ' : ''}${city}, ${state || 'SP'}, Brasil`);
    queries.push(`${street}, ${city}, ${state || 'SP'}, Brasil`);
  }
  if (neighborhood && city) {
    queries.push(`${neighborhood}, ${city}, ${state || 'SP'}, Brasil`);
  }
  if (cepDigits.length === 8) {
    queries.push(`${cepDigits.slice(0, 5)}-${cepDigits.slice(5)}, Brasil`);
  }

  for (const q of queries) {
    const hit = await queryNominatim(q);
    if (hit) {
      return { ...hit, neighborhood: neighborhood || undefined };
    }
  }
  return null;
}

export function extractDeliveryKmConfig(settings: Record<string, unknown> | null | undefined): DeliveryKmConfig | null {
  const raw = (settings as any)?.deliveryKmConfig;
  if (!raw || typeof raw !== 'object') return null;
  if (!raw.enabled) return null;
  const originLat = Number(raw.originLat);
  const originLng = Number(raw.originLng);
  if (!Number.isFinite(originLat) || !Number.isFinite(originLng)) return null;
  const tiers: KmTier[] = Array.isArray(raw.tiers)
    ? raw.tiers
        .map((t: any) => ({ maxKm: Number(t.maxKm), feeCents: Math.max(0, Math.round(Number(t.feeCents))) }))
        .filter((t: KmTier) => Number.isFinite(t.maxKm) && t.maxKm > 0 && Number.isFinite(t.feeCents))
        .sort((a: KmTier, b: KmTier) => a.maxKm - b.maxKm)
    : [];
  if (tiers.length === 0) return null;
  return {
    enabled: true,
    originAddress: String(raw.originAddress || ''),
    originPostalCode: raw.originPostalCode ? String(raw.originPostalCode) : undefined,
    originLat,
    originLng,
    maxRadiusKm: Number(raw.maxRadiusKm) > 0 ? Number(raw.maxRadiusKm) : tiers[tiers.length - 1].maxKm,
    tiers,
  };
}

export async function calculateKmDeliveryFee(
  config: DeliveryKmConfig,
  dest: KmEstimateInput
): Promise<KmEstimateResult> {
  const geo = await geocodeBrazilAddress(dest);
  if (!geo) {
    return {
      deliverable: false,
      distanceKm: 0,
      billedKm: 0,
      feeCents: 0,
      reason: 'Não consegui localizar esse endereço/CEP para calcular a distância. Confira o CEP ou nome da rua.',
    };
  }

  // Distância em linha reta × 1.22 (fator urbano aproximado de rota viária)
  const straightKm = haversineKm(config.originLat, config.originLng, geo.lat, geo.lng);
  const roadKm = Math.round(straightKm * 1.22 * 10) / 10;
  const billedKm = Math.max(1, Math.ceil(roadKm));

  if (billedKm > config.maxRadiusKm) {
    return {
      deliverable: false,
      distanceKm: roadKm,
      billedKm,
      feeCents: 0,
      resolvedAddress: geo.display,
      reason: `Esse endereço fica a ~${roadKm.toFixed(1)} km da loja (nosso limite de entrega é de até ${config.maxRadiusKm} km).`,
    };
  }

  const tier = config.tiers.find((t) => billedKm <= t.maxKm);
  if (!tier) {
    return {
      deliverable: false,
      distanceKm: roadKm,
      billedKm,
      feeCents: 0,
      resolvedAddress: geo.display,
      reason: `Fora da área de entrega (${roadKm.toFixed(1)} km).`,
    };
  }

  return {
    deliverable: true,
    distanceKm: roadKm,
    billedKm,
    feeCents: tier.feeCents,
    resolvedAddress: geo.display,
  };
}
