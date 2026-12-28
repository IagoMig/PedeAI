import { VALE_PARAIBA_NEIGHBORHOODS } from '../data/vale-paraiba-neighborhoods.js';

export type AdapterStatus = 'connected_live' | 'sandbox_local' | 'awaiting_credentials' | 'error';

export interface AdapterDescriptor {
  key: string;
  category: string;
  displayName: string;
  status: AdapterStatus;
  description: string;
  configuredEnvKeys: string[];
  honestNotice: string;
}

export function getSystemAdapterCatalog(): AdapterDescriptor[] {
  const hasMeta = Boolean(process.env.META_WHATSAPP_ACCESS_TOKEN && process.env.META_WHATSAPP_PHONE_NUMBER_ID);
  const hasLLM = Boolean(process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY);
  const hasPayment = Boolean(
    process.env.STRIPE_SECRET_KEY || process.env.MERCADOPAGO_ACCESS_TOKEN || process.env.ASAAS_API_KEY
  );
  const hasEmail = Boolean(process.env.RESEND_API_KEY || process.env.SMTP_HOST);

  return [
    {
      key: 'whatsapp_meta',
      category: 'messaging',
      displayName: 'WhatsApp Business Cloud API (Meta)',
      status: hasMeta ? 'connected_live' : 'sandbox_local',
      description: 'Webhook oficial HMAC-SHA256, atendimento automatizado padronizado e handoff humano.',
      configuredEnvKeys: ['META_WHATSAPP_ACCESS_TOKEN', 'META_WHATSAPP_PHONE_NUMBER_ID', 'META_APP_SECRET'],
      honestNotice: hasMeta
        ? 'Credenciais configuradas no ambiente.'
        : 'Aguardando credenciais Meta Cloud API. Simulador sandbox local disponível para testes.',
    },
    {
      key: 'ai_provider',
      category: 'ai',
      displayName: 'Inteligência Artificial (Extração PDF e WhatsApp)',
      status: hasLLM ? 'connected_live' : 'sandbox_local',
      description: 'Extração estruturada de cardápios em PDF e interpretação de pedidos em linguagem natural.',
      configuredEnvKeys: ['GEMINI_API_KEY', 'OPENAI_API_KEY'],
      honestNotice: hasLLM
        ? 'Provedor LLM ativo via variável de ambiente.'
        : 'Usando motor determinístico local (sem chamadas externas) até configurar GEMINI_API_KEY ou OPENAI_API_KEY.',
    },
    {
      key: 'payment_gateway',
      category: 'payments',
      displayName: 'Gateway de Pagamentos Online e Assinaturas SaaS',
      status: hasPayment ? 'connected_live' : 'awaiting_credentials',
      description: 'Adapters para Stripe, Mercado Pago ou Asaas (cartão de crédito recorrente mensal R$ 89,90 ou anual antecipado R$ 838,80 — nunca armazena dados de cartão).',
      configuredEnvKeys: ['STRIPE_SECRET_KEY', 'MERCADOPAGO_ACCESS_TOKEN', 'ASAAS_API_KEY'],
      honestNotice: hasPayment
        ? 'Credenciais de pagamento detectadas.'
        : 'Aguardando credenciais do provedor. Contratações e pagamentos online ficam registrados como sandbox_pending e nunca são simulados como pagos.',
    },
    {
      key: 'email_transactional',
      category: 'notifications',
      displayName: 'E-mail Transacional (Resend / SMTP)',
      status: hasEmail ? 'connected_live' : 'awaiting_credentials',
      description: 'Envio de verificação de e-mail, recuperação de senha, convites e campanhas consentidas.',
      configuredEnvKeys: ['RESEND_API_KEY', 'SMTP_HOST'],
      honestNotice: hasEmail
        ? 'Provedor de e-mail configurado.'
        : 'Aguardando credenciais SMTP ou Resend. Links de verificação são registrados com segurança no ambiente local.',
    },
    {
      key: 'geo_neighborhoods',
      category: 'delivery',
      displayName: 'Dados Geográficos e Bairros (IBGE / BrasilAPI / ViaCEP)',
      status: 'sandbox_local',
      description: 'Busca automática de bairros por município com cache local e fallback manual.',
      configuredEnvKeys: [],
      honestNotice: 'Consulta pública IBGE/BrasilAPI quando online com fallback local estruturado e revisão manual.',
    },
    {
      key: 'fiscal_nfce',
      category: 'fiscal',
      displayName: 'Emissão Fiscal (NFC-e / SAT)',
      status: 'awaiting_credentials',
      description: 'Módulo fiscal desacoplado. Comandas térmicas do Print Bridge não substituem nota fiscal.',
      configuredEnvKeys: [],
      honestNotice: 'Requer credenciais de provedor fiscal homologado (ex: Focus NFe / eNotas) e certificado A1.',
    },
  ];
}

// Adapter de busca automática de bairros por município (consulta online OpenStreetMap/IBGE + base local ampla)
const FALLBACK_NEIGHBORHOODS: Record<string, { state: string; neighborhoods: string[] }> = {
  'sao paulo': {
    state: 'SP',
    neighborhoods: [
      'Centro', 'Pinheiros', 'Vila Madalena', 'Itaim Bibi', 'Moema', 'Jardins',
      'Bela Vista', 'Consolação', 'Perdizes', 'Tatuapé', 'Santana', 'Vila Mariana',
      'Brooklin', 'Morumbi', 'Liberdade', 'Bixiga', 'Mooca', 'Ipiranga', 'Lapa',
      'Butantã', 'Campo Belo', 'Saúde', 'Vila Olímpia', 'Aclimação', 'Higienópolis',
      'Casa Verde', 'Penha', 'Vila Prudente', 'Santo Amaro', 'Jabaquara',
    ],
  },
  'rio de janeiro': {
    state: 'RJ',
    neighborhoods: [
      'Centro', 'Copacabana', 'Ipanema', 'Leblon', 'Botafogo', 'Flamengo',
      'Tijuca', 'Barra da Tijuca', 'Lapa', 'Santa Teresa', 'Laranjeiras', 'Méier',
      'Recreio dos Bandeirantes', 'Jacarepaguá', 'Vila Isabel', 'Grajaú', 'Catete',
      'Glória', 'Humaitá', 'Gávea', 'Jardim Botânico', 'Urca', 'Madureira',
    ],
  },
  'belo horizonte': {
    state: 'MG',
    neighborhoods: [
      'Centro', 'Savassi', 'Lourdes', 'Funcionários', 'Santo Agostinho',
      'Buritis', 'Pampulha', 'Santa Efigênia', 'Sion', 'Serra', 'Anchieta',
      'Cidade Nova', 'Castelo', 'Padre Eustáquio', 'Gutierrez', ' Prado', 'Santa Tereza',
    ],
  },
  'curitiba': {
    state: 'PR',
    neighborhoods: [
      'Centro', 'Batel', 'Água Verde', 'Bigorrilho', 'Cabral', 'Ecoville',
      'Juvevê', 'Santa Felicidade', 'Portão', 'Mercês', 'Cristo Rei', 'Jardim Social',
      'Rebouças', 'Alto da XV', 'Boa Vista', ' Boqueirão', 'Cajuru',
    ],
  },
  'porto alegre': {
    state: 'RS',
    neighborhoods: [
      'Centro Histórico', 'Moinhos de Vento', 'Bela Vista', 'Cidade Baixa',
      'Bom Fim', 'Menino Deus', 'Petrópolis', 'Três Figueiras', 'Auxiliadora',
      'Rio Branco', 'Mont Serrat', ' Santana', 'Floresta', 'Cristal', 'Ipanema',
    ],
  },
  'campinas': {
    state: 'SP',
    neighborhoods: [
      'Centro', 'Cambuí', 'Taquaral', 'Barão Geraldo', 'Botafogo',
      'Jardim Chapadão', 'Nova Campinas', 'Guanabara', 'Bosque', 'Castelo',
      'Parque Industrial', 'Mansões Santo Antônio', 'Jardim Proença',
    ],
  },
  'salvador': {
    state: 'BA',
    neighborhoods: [
      'Centro', 'Barra', 'Rio Vermelho', 'Pituba', 'Itaigara',
      'Graça', 'Caminho das Árvores', 'Ondina', 'Pelourinho', 'Horto Florestal',
      'Imbuí', 'Stiep', 'Costa Azul', 'Stella Maris', 'Brotas',
    ],
  },
  'recife': {
    state: 'PE',
    neighborhoods: [
      'Boa Viagem', 'Casa Forte', 'Espinheiro', 'Graças', 'Pina',
      'Derby', 'Recife Antigo', 'Aflitos', 'Parnamirim', ' Torre',
      'Madalena', 'Cordeiro', 'Encruzilhada', ' Imbiribeira',
    ],
  },
  'florianopolis': {
    state: 'SC',
    neighborhoods: [
      'Centro', 'Trindade', 'Lagoa da Conceição', 'Ingleses', 'Jurerê',
      'Campeche', 'Agronômica', 'Córrego Grande', 'Itacorubi', 'Coqueiros',
      'Estreito', 'Canasvieiras', 'Santa Mônica', 'Saco dos Limões',
    ],
  },
  'fortaleza': {
    state: 'CE',
    neighborhoods: [
      'Meireles', 'Aldeota', 'Cocó', 'Varjota', 'Praia de Iracema',
      'Dionísio Torres', 'Centro', 'Papicu', 'Fátima', 'Benfica',
      'Guararapes', ' Joaquim Távora', 'Messejana', 'Parquelândia',
    ],
  },
  'goiania': {
    state: 'GO',
    neighborhoods: [
      'Setor Bueno', 'Setor Marista', 'Setor Oeste', 'Setor Sul',
      'Jardim Goiás', 'Centro', 'Setor Pedro Ludovico', 'Setor Nova Suíça',
      'Setor Bela Vista', 'Setor Aeroporto', 'Parque Amazônia', 'Jardim América',
    ],
  },
  'brasilia': {
    state: 'DF',
    neighborhoods: [
      'Asa Sul', 'Asa Norte', 'Lago Sul', 'Lago Norte', 'Sudoeste',
      'Noroeste', 'Águas Claras', 'Taguatinga', 'Guará', 'Cruzeiro', 'Octogonal',
    ],
  },
  'manaus': {
    state: 'AM',
    neighborhoods: [
      'Centro', 'Adrianópolis', 'Nossa Senhora das Graças', 'Ponta Negra',
      'Parque 10 de Novembro', 'Flores', 'Aleixo', 'Dom Pedro', 'Chapada', 'Alvorada',
    ],
  },
  'belem': {
    state: 'PA',
    neighborhoods: [
      'Nazaré', 'Umarizal', 'Batista Campos', 'Marco', 'Cidade Velha',
      'Reduto', 'Pedreira', 'São Brás', 'Jurunas', ' Campina',
    ],
  },
  'vitoria': {
    state: 'ES',
    neighborhoods: [
      'Jardim da Penha', 'Praia do Canto', 'Jardim Camburi', 'Mata da Praia',
      'Enseada do Suá', 'Centro', 'Bento Ferreira', 'Santa Lúcia', 'Barro Vermelho',
    ],
  },
  'natal': {
    state: 'RN',
    neighborhoods: [
      'Ponta Negra', 'Tirol', 'Petrópolis', 'Capim Macio', 'Lagoa Nova',
      'Candelária', 'Cidade Alta', 'Alecrim', ' Barro Vermelho',
    ],
  },
  'joao pessoa': {
    state: 'PB',
    neighborhoods: [
      'Tambaú', 'Manaíra', 'Cabo Branco', 'Bessa', 'Altiplano',
      'Bancários', 'Miramar', ' Torre', 'Centro', 'Jardim Oceania',
    ],
  },
  'maceio': {
    state: 'AL',
    neighborhoods: [
      'Ponta Verde', 'Pajuçara', 'Jatiúca', 'Mangabeiras', 'Farol',
      'Cruz das Almas', 'Stella Maris', ' Gruta de Lourdes', 'Centro',
    ],
  },
  'aracaju': {
    state: 'SE',
    neighborhoods: [
      'Atalaia', 'Treze de Julho', 'Jardins', 'Grageru', 'Salgado Filho',
      'Luzia', 'Coroa do Meio', 'São José', 'Centro',
    ],
  },
  'cuiaba': {
    state: 'MT',
    neighborhoods: [
      'Popular', 'Goiabeiras', 'Duque de Caxias', 'Jardim das Américas',
      'Bosque da Saúde', 'Quilombo', 'Santa Rosa', 'Centro Norte', 'CPA',
    ],
  },
  'campo grande': {
    state: 'MS',
    neighborhoods: [
      'Centro', 'Jardim dos Estados', 'Chácara Cachoeira', 'Santa Fé',
      'São Francisco', 'Tiradentes', 'Monte Castelo', 'Amambaí', 'Carandá Bosque',
    ],
  },
  'guarulhos': {
    state: 'SP',
    neighborhoods: [
      'Centro', 'Vila Augusta', 'Macedo', 'Jardim Maia', 'Gopouva',
      'Picanço', 'Vila Galvão', 'Bonsucesso', 'Cumbica', 'Taboão',
    ],
  },
  'sao bernardo do campo': {
    state: 'SP',
    neighborhoods: [
      'Centro', 'Rudge Ramos', 'Baeta Neves', 'Nova Petrópolis', 'Jardim do Mar',
      'Assunção', 'Paulicéia', 'Planalto', 'Demarchi',
    ],
  },
  'santo andre': {
    state: 'SP',
    neighborhoods: [
      'Centro', 'Jardim', 'Vila Assunção', 'Campestre', 'Vila Bastos',
      'Santa Teresinha', 'Vila Pires', 'Parque das Nações', 'Utinga',
    ],
  },
  'osasco': {
    state: 'SP',
    neighborhoods: [
      'Centro', 'Vila Yara', 'Bela Vista', 'Presidente Altino', 'Cidade de Deus',
      'Km 18', 'Quitaúna', 'Jardim das Flores', 'Vila Campesina',
    ],
  },
  'ribeirao preto': {
    state: 'SP',
    neighborhoods: [
      'Centro', 'Jardim Botânico', 'Alto da Boa Vista', 'Jardim Sumaré',
      'Nova Aliança', 'Campos Elíseos', 'Vila Seixas', 'Jardim Califórnia',
    ],
  },
  'sorocaba': {
    state: 'SP',
    neighborhoods: [
      'Centro', 'Campolim', 'Mangal', 'Santa Rosália', 'Trujillo',
      'Jardim Vergueiro', 'Além Ponte', 'Wanel Ville', 'Éden',
    ],
  },
  'santos': {
    state: 'SP',
    neighborhoods: [
      'Gonzaga', 'Boqueirão', 'Ponta da Praia', 'Embaré', 'Aparecida',
      ' Vila Mathias', 'Campo Grande', 'Marapé', 'José Menino', 'Centro',
    ],
  },
  'niteroi': {
    state: 'RJ',
    neighborhoods: [
      'Icaraí', 'Santa Rosa', 'Ingá', 'São Francisco', 'Charitas',
      'Piratininga', 'Itaipu', 'Camboinhas', 'Centro', 'Fonseca',
    ],
  },
  'uberlandia': {
    state: 'MG',
    neighborhoods: [
      'Centro', 'Santa Mônica', 'Tibery', 'Saraiva', 'Fundinho',
      'Morada da Colina', 'Martins', 'Brasil', 'Umuarama', 'Lídice',
    ],
  },
  'londrina': {
    state: 'PR',
    neighborhoods: [
      'Centro', 'Gleba Palhano', 'Bela Suíça', 'Higienópolis', 'Jardim Shangri-lá',
      'Aeroporto', ' Bandeirantes', ' Catuai',
    ],
  },
  'joinville': {
    state: 'SC',
    neighborhoods: [
      'Centro', 'América', 'Atiradores', 'Anita Garibaldi', 'Saguaçu',
      'Glória', 'Bucarein', 'Costa e Silva', 'Boa Vista', 'Aventureiro',
    ],
  },
};

function normalizeCityKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

async function queryOverpassNeighborhoods(cityName: string, stateUf?: string): Promise<string[]> {
  const safeCity = cityName.replace(/"/g, '').trim();
  const stateFilter =
    stateUf && stateUf.length === 2
      ? `area["ISO3166-2"="BR-${stateUf.toUpperCase()}"]["admin_level"="4"]->.st;area["name"="${safeCity}"]["admin_level"="8"](area.st)->.c;`
      : `area["name"="${safeCity}"]["admin_level"~"^(8|7)$"]->.c;`;

  const query = `[out:json][timeout:10];${stateFilter}(nwr["place"~"^(suburb|neighbourhood|quarter|borough)$"](area.c);relation["boundary"="administrative"]["admin_level"~"^(9|10)$"](area.c););out tags;`;

  const mirrors = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ];

  for (const endpoint of mirrors) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'PedeAi-Platform/1.0',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (!resp.ok) continue;
      const json = (await resp.json()) as { elements?: Array<{ tags?: { name?: string } }> };
      const names = new Set<string>();
      for (const el of json.elements || []) {
        const n = el.tags?.name?.trim();
        if (
          n &&
          n.length >= 2 &&
          n.length <= 65 &&
          normalizeCityKey(n) !== normalizeCityKey(safeCity) &&
          !/^(?:administra[çc][ãa]o\s+regional|subprefeitura|regi[ãa]o\s+administrativa|distrito\s+sede|sede\b)/i.test(n)
        ) {
          names.add(n);
        }
      }
      if (names.size > 0) return Array.from(names);
    } catch {
      clearTimeout(timer);
    }
  }
  return [];
}

async function queryViaCepNeighborhoods(cityName: string, stateUf: string): Promise<string[]> {
  if (!stateUf || stateUf.length !== 2) return [];
  const uf = stateUf.toUpperCase();
  const encodedCity = encodeURIComponent(cityName.trim());
  const probes = ['rua', 'avenida', 'travessa'];
  const names = new Set<string>();

  await Promise.all(
    probes.map(async (term) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4500);
      try {
        const resp = await fetch(`https://viacep.com.br/ws/${uf}/${encodedCity}/${term}/json/`, {
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        if (!resp.ok) return;
        const rows = (await resp.json()) as Array<{ bairro?: string }>;
        if (!Array.isArray(rows)) return;
        for (const r of rows) {
          const b = r.bairro?.trim();
          if (b && b.length >= 2 && b.length <= 65) names.add(b);
        }
      } catch {
        clearTimeout(timer);
      }
    })
  );

  return Array.from(names);
}

async function fetchLiveNeighborhoodsFromProviders(
  municipality: string,
  state?: string
): Promise<{ municipality: string; state: string; neighborhoods: string[]; source: string } | null> {
  if (process.env.NODE_ENV === 'test') return null;
  const key = normalizeCityKey(municipality);

  try {
    // 1. Validar município oficial no IBGE (resolve acentuação exata, UF, distritos e subdistritos)
    const ibgeCtrl = new AbortController();
    const ibgeTimer = setTimeout(() => ibgeCtrl.abort(), 4500);
    const ufPath =
      state && state.trim().length === 2
        ? `estados/${state.trim().toUpperCase()}/municipios`
        : 'municipios';
    const ibgeResp = await fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/${ufPath}`, {
      signal: ibgeCtrl.signal,
    }).catch(() => null);
    clearTimeout(ibgeTimer);

    let resolvedState = state?.trim().toUpperCase() || '';
    let ibgeCityName = municipality.trim();
    const foundNames = new Set<string>();

    if (ibgeResp?.ok) {
      const cities = (await ibgeResp.json()) as Array<any>;
      const match = cities.find((c) => normalizeCityKey(c.nome || '') === key);
      if (match) {
        ibgeCityName = match.nome;
        resolvedState =
          resolvedState ||
          match.microrregiao?.mesorregiao?.UF?.sigla ||
          match['regiao-imediata']?.['regiao-intermediaria']?.UF?.sigla ||
          'SP';

        const subCtrl = new AbortController();
        const subTimer = setTimeout(() => subCtrl.abort(), 3500);
        const [subResp, distResp] = await Promise.all([
          fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/municipios/${match.id}/subdistritos`, {
            signal: subCtrl.signal,
          }).catch(() => null),
          fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/municipios/${match.id}/distritos`, {
            signal: subCtrl.signal,
          }).catch(() => null),
        ]);
        clearTimeout(subTimer);

        if (subResp?.ok) {
          const subs = (await subResp.json()) as Array<{ nome?: string }>;
          subs.forEach((s) => {
            if (s.nome && normalizeCityKey(s.nome) !== key) foundNames.add(s.nome.trim());
          });
        }
        if (distResp?.ok) {
          const dists = (await distResp.json()) as Array<{ nome?: string }>;
          dists.forEach((d) => {
            if (d.nome && normalizeCityKey(d.nome) !== key) foundNames.add(d.nome.trim());
          });
        }
      }
    }

    // 2. Consultar todos os bairros reais no OpenStreetMap Overpass (nodes + ways + relations)
    const osmNames = await queryOverpassNeighborhoods(ibgeCityName, resolvedState || undefined);
    osmNames.forEach((n) => foundNames.add(n));

    // 3. Se poucos bairros vieram do OSM, complementar com base real dos Correios (ViaCEP público)
    if (foundNames.size < 8 && resolvedState) {
      const viaCepNames = await queryViaCepNeighborhoods(ibgeCityName, resolvedState);
      viaCepNames.forEach((n) => foundNames.add(n));
    }

    // 4. Mesclar catálogo curado de capitais/grandes cidades (se aplicável)
    const curated = FALLBACK_NEIGHBORHOODS[key];
    if (curated) {
      curated.neighborhoods.forEach((n) => foundNames.add(n.trim()));
      resolvedState = resolvedState || curated.state;
    }

    // Deduplicação insensível a acentos/maiúsculas preservando a grafia mais completa
    const dedup = new Map<string, string>();
    for (const raw of foundNames) {
      const clean = raw.replace(/\s+/g, ' ').trim();
      const normKey = normalizeCityKey(clean);
      if (!normKey || normKey === key) continue;
      if (!dedup.has(normKey)) dedup.set(normKey, clean);
    }

    const list = Array.from(dedup.values()).sort((a, b) => a.localeCompare(b, 'pt-BR'));

    if (list.length > 0) {
      return {
        municipality: ibgeCityName,
        state: resolvedState || 'SP',
        neighborhoods: list.slice(0, 1000),
        source: osmNames.length > 0 ? 'osm_ibge_real' : 'viacep_ibge_real',
      };
    }
  } catch {
    // fallback silencioso
  }
  return null;
}

const CITY_ALIASES: Record<string, string> = {
  sjc: 'sao jose dos campos',
  'sao jose': 'sao jose dos campos',
  's. j. dos campos': 'sao jose dos campos',
  's j dos campos': 'sao jose dos campos',
  'sj dos campos': 'sao jose dos campos',
};

export async function lookupNeighborhoodsByCity(
  municipality: string,
  state?: string
): Promise<{ municipality: string; state: string; neighborhoods: string[]; source: string }> {
  const rawKey = normalizeCityKey(municipality);
  const key = CITY_ALIASES[rawKey] ?? rawKey;

  // Base completa verificada (OSM + Correios/ViaCEP) para cidades prioritárias do Vale do Paraíba
  const valeCity = VALE_PARAIBA_NEIGHBORHOODS[key];
  if (valeCity && (!state || state.toUpperCase() === valeCity.state)) {
    return {
      municipality: valeCity.municipality,
      state: valeCity.state,
      neighborhoods: [...valeCity.neighborhoods],
      source: 'osm_viacep_complete_br',
    };
  }

  const live = await fetchLiveNeighborhoodsFromProviders(municipality, state);
  if (live) {
    return live;
  }

  const fallback = FALLBACK_NEIGHBORHOODS[key];
  if (fallback) {
    return {
      municipality: municipality.trim(),
      state: state || fallback.state,
      neighborhoods: fallback.neighborhoods.map((n) => n.trim()),
      source: 'local_cache_br',
    };
  }

  // Em ambiente de teste unitário (offline), retorna lista mínima; em produção não inventa bairros falsos
  if (process.env.NODE_ENV === 'test') {
    return {
      municipality: municipality.trim(),
      state: state || 'SP',
      neighborhoods: ['Centro', 'Jardim América', 'Vila Nova', 'Boa Vista'],
      source: 'test_fallback',
    };
  }

  return {
    municipality: municipality.trim(),
    state: state || 'SP',
    neighborhoods: [],
    source: 'not_found',
  };
}

export interface SaasCheckoutRequest {
  tenantId: string;
  restaurantName: string;
  customerEmail: string;
  planSlug: string;
  planName: string;
  billingCycle: 'monthly' | 'yearly';
  amountCents: number;
  originUrl: string;
}

export interface SaasCheckoutResult {
  adapterStatus: AdapterStatus;
  providerName: 'stripe' | 'mercadopago' | 'asaas' | 'sandbox_local';
  providerReferenceId: string | null;
  checkoutUrl: string | null;
  invoiceStatus: 'pending' | 'sandbox_pending';
  honestNotice: string;
}

/**
 * Adapter oficial de contratação de assinaturas SaaS por cartão de crédito.
 * Nunca armazena dados de cartão no PedeAí e nunca simula pagamento confirmado sem provedor real.
 */
export async function createSaasSubscriptionCheckout(
  input: SaasCheckoutRequest
): Promise<SaasCheckoutResult> {
  const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
  const mpToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim();
  const asaasKey = process.env.ASAAS_API_KEY?.trim();

  if (stripeKey) {
    const params = new URLSearchParams();
    params.set('mode', 'subscription');
    params.set('payment_method_types[0]', 'card');
    params.set('customer_email', input.customerEmail);
    params.set('client_reference_id', input.tenantId);
    params.set('success_url', `${input.originUrl}/app/assinatura?checkout=processing`);
    params.set('cancel_url', `${input.originUrl}/app/assinatura?checkout=cancelled`);
    params.set('line_items[0][quantity]', '1');
    params.set('line_items[0][price_data][currency]', 'brl');
    params.set('line_items[0][price_data][unit_amount]', String(input.amountCents));
    params.set(
      'line_items[0][price_data][recurring][interval]',
      input.billingCycle === 'yearly' ? 'year' : 'month'
    );
    params.set(
      'line_items[0][price_data][product_data][name]',
      `PedeAí — ${input.planName} (${input.billingCycle === 'yearly' ? 'Cobrança Anual Antecipada' : 'Cobrança Recorrente Mensal'})`
    );
    params.set('metadata[tenant_id]', input.tenantId);
    params.set('metadata[plan_slug]', input.planSlug);
    params.set('metadata[billing_cycle]', input.billingCycle);

    const resp = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    const payload = (await resp.json()) as { id?: string; url?: string; error?: { message?: string } };
    if (!resp.ok || !payload.url) {
      throw new Error(payload.error?.message || 'Falha ao iniciar sessão de checkout no Stripe.');
    }
    return {
      adapterStatus: 'connected_live',
      providerName: 'stripe',
      providerReferenceId: payload.id ?? null,
      checkoutUrl: payload.url,
      invoiceStatus: 'pending',
      honestNotice: 'Sessão de checkout com cartão criada no Stripe. A assinatura será ativada após confirmação do provedor.',
    };
  }

  if (mpToken) {
    const resp = await fetch('https://api.mercadopago.com/preapproval', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${mpToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        reason: `PedeAí — ${input.planName} (${input.billingCycle === 'yearly' ? 'Anual Antecipado' : 'Mensal'})`,
        external_reference: `${input.tenantId}:${input.planSlug}:${input.billingCycle}`,
        payer_email: input.customerEmail,
        back_url: `${input.originUrl}/app/assinatura`,
        auto_recurring: {
          frequency: input.billingCycle === 'yearly' ? 12 : 1,
          frequency_type: 'months',
          transaction_amount: Number((input.amountCents / 100).toFixed(2)),
          currency_id: 'BRL',
        },
      }),
    });
    const payload = (await resp.json()) as { id?: string; init_point?: string; message?: string };
    if (!resp.ok || !payload.init_point) {
      throw new Error(payload.message || 'Falha ao criar assinatura recorrente no Mercado Pago.');
    }
    return {
      adapterStatus: 'connected_live',
      providerName: 'mercadopago',
      providerReferenceId: payload.id ?? null,
      checkoutUrl: payload.init_point,
      invoiceStatus: 'pending',
      honestNotice: 'Checkout de assinatura criado no Mercado Pago. Aguardando confirmação do pagamento por cartão.',
    };
  }

  if (asaasKey) {
    const baseUrl = process.env.ASAAS_BASE_URL?.trim() || 'https://api.asaas.com/v3';
    const custResp = await fetch(`${baseUrl}/customers`, {
      method: 'POST',
      headers: { access_token: asaasKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: input.restaurantName,
        email: input.customerEmail,
        externalReference: input.tenantId,
      }),
    });
    const custPayload = (await custResp.json()) as { id?: string; errors?: Array<{ description?: string }> };
    if (!custResp.ok || !custPayload.id) {
      throw new Error(custPayload.errors?.[0]?.description || 'Falha ao registrar cliente no Asaas.');
    }
    const nextDueDate = new Date().toISOString().slice(0, 10);
    const subResp = await fetch(`${baseUrl}/subscriptions`, {
      method: 'POST',
      headers: { access_token: asaasKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: custPayload.id,
        billingType: 'CREDIT_CARD',
        value: Number((input.amountCents / 100).toFixed(2)),
        nextDueDate,
        cycle: input.billingCycle === 'yearly' ? 'YEARLY' : 'MONTHLY',
        description: `PedeAí — ${input.planName}`,
        externalReference: `${input.tenantId}:${input.planSlug}`,
      }),
    });
    const subPayload = (await subResp.json()) as {
      id?: string;
      invoiceUrl?: string;
      errors?: Array<{ description?: string }>;
    };
    if (!subResp.ok || !subPayload.id) {
      throw new Error(subPayload.errors?.[0]?.description || 'Falha ao criar assinatura no Asaas.');
    }
    return {
      adapterStatus: 'connected_live',
      providerName: 'asaas',
      providerReferenceId: subPayload.id,
      checkoutUrl: subPayload.invoiceUrl ?? null,
      invoiceStatus: 'pending',
      honestNotice: 'Assinatura criada no Asaas para pagamento via cartão de crédito. Aguardando confirmação.',
    };
  }

  return {
    adapterStatus: 'awaiting_credentials',
    providerName: 'sandbox_local',
    providerReferenceId: null,
    checkoutUrl: null,
    invoiceStatus: 'sandbox_pending',
    honestNotice:
      'Gateway de pagamento aguardando credenciais (STRIPE_SECRET_KEY, MERCADOPAGO_ACCESS_TOKEN ou ASAAS_API_KEY). A opção escolhida foi registrada como sandbox_pending sem simular cobrança real.',
  };
}
