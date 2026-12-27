import type {
  ModifierRecord,
  ProductRecord,
  ProductVariantRecord,
  RestaurantKnowledge,
} from './types.js';
import { compactText, normalizeText, similarityScore, tokenize } from './text-utils.js';

export interface ResolvedProductMatch {
  status: 'matched' | 'ambiguous' | 'unavailable' | 'not_found';
  product?: ProductRecord;
  variant?: ProductVariantRecord | null;
  modifiers: ModifierRecord[];
  removedIngredients: string[];
  notes: string | null;
  candidates: ProductRecord[];
  alternatives: ProductRecord[];
  score: number;
}

const SIZE_ALIASES: Record<string, string[]> = {
  pequena: ['pequena', 'pequeno', 'p', 'mini', 'individual'],
  media: ['media', 'medio', 'm', 'padrao', 'normal'],
  grande: ['grande', 'g', 'familia', 'gg', 'extra grande', 'gigante'],
};

export function extractRemovedIngredients(normClause: string): string[] {
  const removed: string[] = [];
  const regex = /\b(?:sem|tira(?:\s+[oa]s?)?|retira(?:r)?(?:\s+[oa]s?)?|tirar(?:\s+[oa]s?)?)\s+([a-z]+(?:\s+[a-z]+)?)/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(normClause)) !== null) {
    const raw = m[1].trim();
    // Parar antes de conectivos de adição/entrega/pagamento
    const cleaned = raw
      .replace(/\b(e|com|mais|pix|cartao|dinheiro|entrega|retirada)\b.*$/i, '')
      .trim();
    if (cleaned.length >= 2 && !['nada', 'obs', 'observacao', 'troco'].includes(cleaned)) {
      removed.push(cleaned);
    }
  }
  return Array.from(new Set(removed));
}

export function extractRequestedModifiers(
  normClause: string,
  product: ProductRecord
): { matched: ModifierRecord[]; unmatchedRequests: string[] } {
  const matched: ModifierRecord[] = [];
  const unmatchedRequests: string[] = [];

  if (product.modifiers.length === 0) {
    // Ainda verificar se o usuário pediu "com X extra" / "adicional de X"
    const extraMatch = normClause.match(/\b(?:com|adiciona(?:r)?|adicional\s+de|extra)\s+([a-z0-9\s]{2,25})/);
    if (extraMatch && /\b(extra|adicional|dobro|mais)\b/.test(normClause)) {
      unmatchedRequests.push(extraMatch[1].trim());
    }
    return { matched, unmatchedRequests };
  }

  // Verificar menção positiva (não precedida de "sem ") a cada adicional do produto
  for (const mod of product.modifiers) {
    const modNorm = normalizeText(mod.name);
    const modTokens = tokenize(mod.name, true);
    const negativePattern = new RegExp(`\\bsem\\s+${modNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
    if (negativePattern.test(normClause)) continue;

    const exactHit = normClause.includes(modNorm);
    const tokenHit =
      modTokens.length > 0 &&
      modTokens.every((t) => t.length >= 3 && normClause.includes(t)) &&
      /\b(com|extra|adicional|add|mais|coloca|bota|queijo|cheddar|bacon|molho|borda)\b/.test(normClause);

    if (exactHit || tokenHit) {
      if (!matched.some((x) => x.id === mod.id)) {
        matched.push(mod);
      }
    }
  }

  return { matched, unmatchedRequests };
}

export function extractVariant(
  normClause: string,
  product: ProductRecord
): ProductVariantRecord | null {
  if (product.variants.length === 0) return null;

  for (const v of product.variants) {
    const vNorm = normalizeText(v.name);
    if (normClause.includes(vNorm)) return v;

    // Verificar aliases de tamanho (pequena, média, grande)
    for (const [canonical, aliases] of Object.entries(SIZE_ALIASES)) {
      if (vNorm.includes(canonical) || aliases.some((a) => vNorm === a)) {
        if (aliases.some((a) => new RegExp(`\\b${a}\\b`).test(normClause))) {
          return v;
        }
      }
    }
  }

  return product.variants.find((v) => v.isDefault) ?? null;
}

function stripModifierPhrasesForProductSearch(normClause: string): string {
  return normClause
    .replace(/\b(?:sem|retira(?:r)?|tira(?:r)?)\s+[a-z]+(?:\s+[a-z]+)?/gi, ' ')
    .replace(/\b(?:com|adicional\s+de)\s+[a-z]+\s*(?:extra|adicional)?/gi, ' ')
    .replace(/\b(extra|adicional|por\s+favor|pfv|pf|pra\s+entrega|para\s+entrega|retirada|no\s+pix|pix|dinheiro|cartao)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreProductCandidate(queryNorm: string, product: ProductRecord): number {
  const cleanQuery = stripModifierPhrasesForProductSearch(queryNorm);
  if (!cleanQuery) return 0;

  const qCompact = compactText(cleanQuery);
  const qTokens = tokenize(cleanQuery, true);
  if (qCompact.length < 2) return 0;

  const pNorm = normalizeText(product.name);
  const pCompact = compactText(product.name);
  const pTokens = tokenize(product.name, true);

  let best = 0;

  // 1. Correspondência exata ou compacta ("xbacon" == "X-Bacon", "cocazero" == "Coca-Cola Zero")
  if (qCompact === pCompact || cleanQuery === pNorm) {
    best = Math.max(best, 1.0);
  } else if (cleanQuery.includes(pNorm) || (pCompact.length >= 4 && qCompact.includes(pCompact))) {
    best = Math.max(best, 0.96);
  }

  // 2. Sinônimos aprovados do produto
  for (const syn of product.synonyms) {
    const sNorm = normalizeText(syn);
    const sCompact = compactText(syn);
    if (cleanQuery === sNorm || qCompact === sCompact) {
      best = Math.max(best, 0.99);
    } else if (cleanQuery.includes(sNorm) || (sCompact.length >= 3 && qCompact.includes(sCompact))) {
      best = Math.max(best, 0.93);
    } else if (sCompact.length >= 4 && similarityScore(qCompact, sCompact) >= 0.82) {
      best = Math.max(best, 0.86);
    }
  }

  // 3. Correspondência por tokens (ex: "coca zero" -> "Coca-Cola Zero", "batata grande" -> "Batata Frita")
  if (qTokens.length > 0 && pTokens.length > 0) {
    let matchedQTokens = 0;
    let matchedPTokens = 0;

    for (const qt of qTokens) {
      if (qt.length < 2) continue;
      // Ignorar palavras de tamanho ao calcular match do nome base se produto tem variantes
      const isSizeWord = Object.values(SIZE_ALIASES).some((arr) => arr.includes(qt));
      if (isSizeWord && product.variants.length > 0) continue;

      const hit = pTokens.some(
        (pt) =>
          pt === qt ||
          (qt.length >= 3 && pt.startsWith(qt)) ||
          (pt.length >= 4 && qt.length >= 4 && similarityScore(qt, pt) >= 0.78)
      );
      if (hit) matchedQTokens += 1;
    }

    for (const pt of pTokens) {
      if (pt.length < 2) continue;
      const hit = qTokens.some(
        (qt) =>
          qt === pt ||
          (qt.length >= 3 && pt.startsWith(qt)) ||
          (pt.length >= 4 && qt.length >= 4 && similarityScore(qt, pt) >= 0.78)
      );
      if (hit) matchedPTokens += 1;
    }

    const effectiveQCount = qTokens.filter(
      (qt) => !(product.variants.length > 0 && Object.values(SIZE_ALIASES).some((arr) => arr.includes(qt)))
    ).length;

    if (matchedQTokens > 0 && effectiveQCount > 0) {
      const qCoverage = matchedQTokens / effectiveQCount;
      const pCoverage = matchedPTokens / pTokens.length;
      const tokenScore = qCoverage * 0.65 + pCoverage * 0.35;
      // Se o cliente escreveu apenas um subconjunto (ex: "bacon"), pCoverage fica menor (0.5 vs 0.33),
      // permitindo detectar ambiguidade entre X-Bacon, X-Bacon Especial e X-Bacon Duplo!
      best = Math.max(best, Math.min(0.92, tokenScore));
    }
  }

  // 4. Similaridade fuzzy compacta (ex: "cocazero" vs "cocacolazero", "xbancon" vs "xbacon")
  const sim = similarityScore(qCompact, pCompact);
  if (sim >= 0.72) {
    best = Math.max(best, sim * 0.92);
  }

  // 5. Compact substring com tokens fundidos (ex: "cocazero" -> tokens "coca" + "zero" presentes em "coca cola zero")
  if (best < 0.75 && pTokens.length >= 2) {
    const pFirstLast = compactText(`${pTokens[0]}${pTokens[pTokens.length - 1]}`);
    if (qCompact === pFirstLast || (pFirstLast.length >= 5 && similarityScore(qCompact, pFirstLast) >= 0.85)) {
      best = Math.max(best, 0.91);
    }
  }

  return best;
}

export function resolveProductFromClause(
  clauseNorm: string,
  knowledge: RestaurantKnowledge,
  options?: { restrictToProducts?: ProductRecord[] }
): ResolvedProductMatch {
  const pool = options?.restrictToProducts ?? knowledge.products;
  if (pool.length === 0) {
    return {
      status: 'not_found',
      modifiers: [],
      removedIngredients: [],
      notes: null,
      candidates: [],
      alternatives: [],
      score: 0,
    };
  }

  const scored = pool
    .map((product) => ({
      product,
      score: scoreProductCandidate(clauseNorm, product),
    }))
    .filter((s) => s.score >= 0.56)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return {
      status: 'not_found',
      modifiers: [],
      removedIngredients: [],
      notes: null,
      candidates: [],
      alternatives: [],
      score: 0,
    };
  }

  const top = scored[0];
  const activeScored = scored.filter(
    (s) =>
      s.product.availabilityStatus === 'active' &&
      (s.product.availableChannels.length === 0 || s.product.availableChannels.includes('whatsapp_ai'))
  );

  // Se o melhor match absoluto está indisponível e não há match exato ativo equivalente
  if (
    top.product.availabilityStatus !== 'active' &&
    (!activeScored[0] || top.score - activeScored[0].score >= 0.12)
  ) {
    const sameCat = knowledge.activeProducts.filter(
      (p) => p.categoryId && p.categoryId === top.product.categoryId
    );
    const alternatives = (sameCat.length > 0 ? sameCat : knowledge.activeProducts).slice(0, 3);
    return {
      status: 'unavailable',
      product: top.product,
      modifiers: [],
      removedIngredients: [],
      notes: null,
      candidates: [],
      alternatives,
      score: top.score,
    };
  }

  if (activeScored.length === 0) {
    return {
      status: 'not_found',
      modifiers: [],
      removedIngredients: [],
      notes: null,
      candidates: [],
      alternatives: [],
      score: 0,
    };
  }

  const bestActive = activeScored[0];

  // Verificar ambiguidade: se o usuário deu um termo genérico (ex: "bacon" ou "hamburguer")
  // e existem múltiplos produtos ativos com pontuação próxima (e não houve match exato >= 0.96)
  const cleanQ = stripModifierPhrasesForProductSearch(clauseNorm);
  const qNormExact = normalizeText(cleanQ);
  const isExactWinner =
    bestActive.score >= 0.96 ||
    normalizeText(bestActive.product.name) === qNormExact ||
    compactText(bestActive.product.name) === compactText(qNormExact);

  if (!isExactWinner && activeScored.length >= 2) {
    const closeCandidates = activeScored
      .filter((s) => bestActive.score - s.score <= 0.16 && s.score >= 0.56)
      .slice(0, 4);

    if (closeCandidates.length >= 2) {
      return {
        status: 'ambiguous',
        modifiers: [],
        removedIngredients: extractRemovedIngredients(clauseNorm),
        notes: null,
        candidates: closeCandidates.map((c) => c.product),
        alternatives: [],
        score: bestActive.score,
      };
    }
  }

  const chosen = bestActive.product;
  const variant = extractVariant(clauseNorm, chosen);
  const { matched: modifiers } = extractRequestedModifiers(clauseNorm, chosen);
  const removedIngredients = extractRemovedIngredients(clauseNorm);

  return {
    status: 'matched',
    product: chosen,
    variant,
    modifiers,
    removedIngredients,
    notes: removedIngredients.length > 0 ? `Sem ${removedIngredients.join(', ')}` : null,
    candidates: [chosen],
    alternatives: [],
    score: bestActive.score,
  };
}
