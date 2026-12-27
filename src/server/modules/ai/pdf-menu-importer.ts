import { extractText, getDocumentProxy } from 'unpdf';
import { parseBRLToCents } from '../../../shared/utils.js';

export interface ExtractedMenuCategory {
  name: string;
}

export interface ExtractedMenuVariant {
  name: string;
  priceCents: number;
}

export interface ExtractedMenuItem {
  categoryName: string;
  name: string;
  description: string;
  priceCents: number;
  confidence: 'high' | 'medium' | 'low';
  isCombo: boolean;
  variants?: ExtractedMenuVariant[];
  modifiersHint?: string[];
  needsReview: boolean;
}

export interface ExtractedMenuResult {
  providerMode: 'gemini_live' | 'openai_live' | 'heuristic_local';
  rawTextPreview: string;
  categories: ExtractedMenuCategory[];
  items: ExtractedMenuItem[];
  warnings: string[];
}

// Palavras-chave que frequentemente iniciam títulos de categoria em cardápios brasileiros
const CATEGORY_PREFIX_REGEX =
  /^(?:entradas?|entradinhas?|petiscos?|aperitivos?|pratos?|executivos?|marmitas?|marmitex|refei[çc][õo]es|burgers?|hamb[úu]rguer(?:es)?|artesana(?:is|l)|smash|lanches?|sandu[íi]ches?|hot\s*dogs?|cachorro\s*quente|pizzas?|calzones?|esfihas?|bordas?|past[ée]is?|salgados?|por[çc][õo]es?|acompanhamentos?|batatas?|massas?|risotos?|saladas?|sopas?|caldos?|carnes?|churrasco|espetinhos?|grelhados?|frangos?|peixes?|frutos\s+do\s+mar|sushi|sashimis?|temakis?|niguiris?|nigiris?|hossomakis?|uramakis?|hot\s*rolls?|hots?|combinados?|combos?|yakisobas?|pokes?|gyozas?|guiozas?|harumakis?|sunomono|ceviches?|japas?|orienta(?:l|is)|a[çc]a[íi]s?|sorvetes?|milkshakes?|sobremesas?|doces?|bolos?|tortas?|pudins?|promo[çc][õo]es?|ofertas?|kits?|bebidas?|refrigerantes?|sucos?|cervejas?|chopps?|drinks?|coquet[ée]is?|vinhos?|doses?|[áa]guas?|caf[ée]s?|ch[áa]s?|adicionais?|extras?|molhos?|opcionais?)\b/i;

/**
 * Normaliza fontes decorativas/fora do padrão comuns em PDFs (Canva, Illustrator, Corel, Figma):
 * - NFKC converte símbolos matemáticos estilizados (𝐁𝐮𝐫𝐠𝐞𝐫𝐬 -> Burgers), fullwidth e ligaduras (ﬁ -> fi)
 * - Remove caracteres invisíveis / zero-width / controle
 * - Colapsa palavras com espaçamento entre letras ("B E B I D A S" -> "BEBIDAS", "R $ 2 9 , 9 0" -> "R$ 29,90")
 */
export function normalizeDecorativeText(raw: string): string {
  let s = raw
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/[•●▪▸►◆❖★☆➤➔➜]/g, ' • ')
    .replace(/[–—−]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\r/g, '');

  // Corrigir "R $" ou "R$ 2 9 , 9 0" comuns em fontes com kerning aberto
  s = s.replace(/R\s+\$/gi, 'R$');
  s = s.replace(/(\d)\s+([.,])\s+(\d)/g, '$1$2$3');
  s = s.replace(/([.,]\d)\s+(\d)\b/g, '$1$2');
  s = s.replace(/R\$\s*(\d)\s+(\d)/gi, 'R$ $1$2');

  // Colapsar palavras com espaçamento letra-a-letra em cada linha (ex: "C O M B I N A D O S")
  s = s
    .split('\n')
    .map((line) => collapseSpacedLetters(line))
    .join('\n');

  return s;
}

function collapseSpacedLetters(line: string): string {
  const trimmed = line.replace(/\s+/g, ' ').trim();
  return trimmed.replace(/(?:^|\s)((?:[\p{L}]\s){3,}[\p{L}])(?=\s|$)/gu, (match, seq: string) => {
    const prefix = match.startsWith(' ') ? ' ' : '';
    return prefix + seq.replace(/\s+/g, '');
  });
}

function parseFlexiblePriceToCents(rawNum: string): number {
  const cleaned = rawNum.replace(/\s+/g, '').replace(/-$/, '');
  if (cleaned.includes(',')) {
    return parseBRLToCents(cleaned);
  }
  if (/^\d+\.\d{2}$/.test(cleaned)) {
    return Math.round(Number(cleaned) * 100);
  }
  if (/^\d{1,4}$/.test(cleaned)) {
    return Number(cleaned) * 100;
  }
  return parseBRLToCents(cleaned);
}

function titleCaseCategory(raw: string): string {
  const cleaned = raw
    .replace(/^__(?:CAT|DESC)__\s*/, '')
    .replace(/^[\s•\-–—:*#]+|[\s•\-–—:*#]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'Cardápio';
  return cleaned
    .toLowerCase()
    .replace(/(^|\s)\S/g, (c) => c.toUpperCase());
}

function formatDescription(raw: string): string {
  const cleaned = raw.replace(/^__(?:CAT|DESC)__\s*/, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const alpha = cleaned.replace(/[^a-zA-ZÀ-ÿ]/g, '');
  // Se a descrição vier toda em CAIXA ALTA, converter para leitura natural (Sentence case)
  if (alpha.length >= 6 && alpha === alpha.toUpperCase()) {
    const lower = cleaned.toLowerCase();
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  }
  return cleaned;
}

interface TextRun {
  str: string;
  x: number;
  width: number;
  y: number;
  height: number;
}

/**
 * Encontra automaticamente o canal (gutter) vertical limpo entre 2 colunas usando as caixas
 * reais `[x, x + width]` dos textos. Funciona mesmo quando preços ficam próximos do centro!
 */
function findTwoColumnSplitX(runs: TextRun[], pageWidth: number): number | null {
  if (runs.length < 12 || pageWidth <= 0) return null;

  const minScan = pageWidth * 0.38;
  const maxScan = pageWidth * 0.62;
  let bestX: number | null = null;
  let bestCrossings = Infinity;

  for (let x = minScan; x <= maxScan; x += 4) {
    let leftCount = 0;
    let rightCount = 0;
    let crossings = 0;

    for (const r of runs) {
      const start = r.x;
      const end = r.x + Math.max(4, r.width);
      if (start < x - 1 && end > x + 1) {
        crossings += 1;
      } else if (end <= x + 1) {
        leftCount += 1;
      } else {
        rightCount += 1;
      }
    }

    if (leftCount >= 6 && rightCount >= 6 && crossings < bestCrossings) {
      bestCrossings = crossings;
      bestX = x;
    }
  }

  // Aceita 2 colunas se quase nenhum texto atravessar a divisória vertical encontrada
  if (bestX !== null && bestCrossings <= Math.max(2, Math.floor(runs.length * 0.04))) {
    return bestX;
  }
  return null;
}

/**
 * Extrai texto estruturado de um PDF usando PDF.js (`getDocumentProxy` do unpdf) preservando
 * coordenadas (X, Y, width) e altura da fonte:
 * - Detecta automaticamente layouts de 2 colunas via gutter real (nunca mistura coluna esquerda e direita)
 * - Ordena cada coluna de cima para baixo e esquerda para direita
 * - Marca descrições em fonte menor com `__DESC__` para nunca confundir ingredientes em CAIXA ALTA com categoria
 */
export async function extractMenuFromPdfBuffer(buffer: Buffer): Promise<ExtractedMenuResult> {
  const uint8 = new Uint8Array(buffer);
  let reconstructedText = '';

  try {
    const pdf = await getDocumentProxy(uint8);
    const pageLines: string[] = [];

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();

      const runs: TextRun[] = [];
      for (const item of content.items as Array<{
        str?: string;
        transform?: number[];
        width?: number;
        height?: number;
      }>) {
        if (!item.str || !item.str.trim() || !item.transform) continue;
        const x = Number(item.transform[4] ?? 0);
        const y = Number(item.transform[5] ?? 0);
        const h = Math.abs(Number(item.height || item.transform[3] || item.transform[0] || 10));
        const w = Math.abs(Number(item.width ?? item.str.length * h * 0.5));
        runs.push({ str: item.str, x, width: w, y, height: h });
      }

      if (runs.length === 0) continue;

      // Calcular altura típica das linhas que possuem preço (títulos de produto)
      const priceRunHeights = runs
        .filter((r) => /\d+[.,]\d{2}/.test(r.str))
        .map((r) => r.height)
        .sort((a, b) => a - b);
      const allHeights = runs.map((r) => r.height).sort((a, b) => a - b);
      const productHeight =
        priceRunHeights.length > 0
          ? priceRunHeights[Math.floor(priceRunHeights.length / 2)]
          : allHeights[Math.floor(allHeights.length / 2)] || 12;

      const splitX = findTwoColumnSplitX(runs, viewport.width);
      const columns =
        splitX !== null
          ? [
              runs.filter((r) => r.x + r.width / 2 < splitX),
              runs.filter((r) => r.x + r.width / 2 >= splitX),
            ]
          : [runs];

      for (const colRuns of columns) {
        const sorted = [...colRuns].sort((a, b) => b.y - a.y || a.x - b.x);
        const lines: Array<{ y: number; maxHeight: number; items: TextRun[] }> = [];

        for (const run of sorted) {
          const tol = Math.max(3.5, Math.min(run.height, productHeight) * 0.45);
          const existing = lines.find((l) => Math.abs(l.y - run.y) <= tol);
          if (existing) {
            existing.items.push(run);
            existing.maxHeight = Math.max(existing.maxHeight, run.height);
          } else {
            lines.push({ y: run.y, maxHeight: run.height, items: [run] });
          }
        }

        // Garantir ordenação de cima para baixo (Y decrescente no PDF)
        lines.sort((a, b) => b.y - a.y);

        for (const line of lines) {
          line.items.sort((a, b) => a.x - b.x);
          const joined = line.items.map((it) => it.str).join(' ').replace(/\s+/g, ' ').trim();
          if (!joined) continue;

          const hasPriceInLine = /\d+[.,]\d{2}/.test(joined) || /R\$/i.test(joined);
          const isClearlySmallDesc =
            !hasPriceInLine &&
            line.maxHeight < productHeight * 0.72 &&
            (joined.includes(',') || joined.length >= 12);

          const isLargeHeader =
            !hasPriceInLine &&
            !joined.includes(',') &&
            line.maxHeight >= productHeight * 1.18 &&
            joined.length >= 3 &&
            joined.length <= 48;

          if (isClearlySmallDesc) {
            pageLines.push(`__DESC__ ${joined}`);
          } else if (isLargeHeader) {
            pageLines.push(`__CAT__ ${joined}`);
          } else {
            pageLines.push(joined);
          }
        }
      }
    }

    reconstructedText = pageLines.join('\n');
  } catch {
    // Fallback para extractText padrão
  }

  if (!reconstructedText || reconstructedText.trim().length < 15) {
    const { text } = await extractText(uint8, { mergePages: false });
    reconstructedText = Array.isArray(text) ? text.join('\n') : String(text ?? '');
  }

  return parseMenuText(reconstructedText);
}

const GLOBAL_PRICE_REGEX = /(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*,\d{2})|R\$\s*(\d{1,4}(?:[.,]\d{2})?)/gi;
const SINGLE_PRICE_REGEX = /(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*,\d{2})|R\$\s*(\d{1,4}(?:[.,]\d{2})?)/i;

const VARIANT_PREFIX_REGEX =
  /\b(pequena|pequeno|media|medio|m[ée]dia|m[ée]dio|grande|gigante|fam[íi]lia|broto|individual|mini|tradicional|duplo|simples|p|m|g|gg|\d{2,4}\s*(?:ml|g|un|unid|p[çc]s?|pe[çc]as?))\b/i;

function looksLikeIngredientDescription(line: string, isMarkedDesc: boolean): boolean {
  if (isMarkedDesc) return true;
  // Descrições de ingredientes quase sempre têm vírgulas listando itens ("PRESUNTO, MUÇARELA E BACON")
  if (line.includes(',')) return true;
  // Ou começam com quantidades/palavras típicas de descrição
  if (/^(?:2\s+|dobro\s+de\s+|cont[ée]m\s+|ingredientes|acompanha\s+|servido\s+com\s+|feito\s+com\s+)/i.test(line)) {
    return true;
  }
  return false;
}

export function parseMenuText(rawText: string): ExtractedMenuResult {
  const normalized = normalizeDecorativeText(rawText).trim();
  const warnings: string[] = [];

  if (!normalized || normalized.length < 8) {
    return {
      providerMode: 'heuristic_local',
      rawTextPreview: normalized,
      categories: [],
      items: [],
      warnings: [
        'Pouco texto extraído do PDF. Caso o PDF seja apenas uma foto/imagem escaneada sem camada de texto, exporte um PDF pesquisável (ex: Canva/Word) ou cole o texto do cardápio.',
      ],
    };
  }

  const rawLines = normalized
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 1);

  const categoriesSet = new Set<string>();
  const items: ExtractedMenuItem[] = [];
  let currentCategory = 'Cardápio';

  for (let i = 0; i < rawLines.length; i++) {
    const rawLine = rawLines[i];
    const isMarkedCategory = rawLine.startsWith('__CAT__');
    const isMarkedDesc = rawLine.startsWith('__DESC__');
    const line = rawLine.replace(/^__(?:CAT|DESC)__\s*/, '').trim();

    if (!line || line.length < 2) continue;

    // Ignorar rodapés, telefones, redes sociais, numeração de página
    if (
      /^(?:p[áa]gina|page|\d+\s*\/\s*\d+|instagram|whatsapp|facebook|@[\w.]+|www\.|http|\(?\d{2}\)?\s*\d{4,5}-?\d{4})$/i.test(
        line
      )
    ) {
      continue;
    }

    const priceMatches = Array.from(line.matchAll(GLOBAL_PRICE_REGEX));
    const hasPrice = priceMatches.length > 0;

    // Se for descrição óbvia (marcada __DESC__ ou contém vírgulas de ingredientes) e já existe item anterior sem descrição, anexa!
    if (!hasPrice && looksLikeIngredientDescription(line, isMarkedDesc)) {
      const prevItem = items[items.length - 1];
      if (prevItem && !prevItem.description) {
        prevItem.description = formatDescription(line).slice(0, 400);
        prevItem.confidence = 'high';
        prevItem.needsReview = false;
      }
      continue;
    }

    // 1. Detectar linha de categoria (nunca com preço, nunca com vírgulas de ingredientes)
    const cleanAlpha = line.replace(/[^a-zA-ZÀ-ÿ\s]/g, '').trim();
    const isAllCapsHeading =
      cleanAlpha.length >= 3 && cleanAlpha === cleanAlpha.toUpperCase() && line.length <= 46;
    const isKnownCategory = CATEGORY_PREFIX_REGEX.test(cleanAlpha) && line.length <= 46;
    const nextLineClean = i + 1 < rawLines.length ? rawLines[i + 1].replace(/^__(?:CAT|DESC)__\s*/, '').trim() : '';
    const nextLineHasPrice = nextLineClean.length > 0 && SINGLE_PRICE_REGEX.test(nextLineClean);
    const nextLineIsPurePrice =
      nextLineHasPrice &&
      nextLineClean.replace(GLOBAL_PRICE_REGEX, '').replace(/[^a-zA-ZÀ-ÿ]/g, '').length < 3;

    const isCategoryLine =
      !hasPrice &&
      !nextLineIsPurePrice &&
      line.length >= 3 &&
      line.length <= 48 &&
      !/[.!?]$/.test(line) &&
      !/^\d+$/.test(line) &&
      (isMarkedCategory ||
        isAllCapsHeading ||
        isKnownCategory ||
        (nextLineHasPrice && line.split(' ').length <= 4));

    if (isCategoryLine) {
      const formatted = titleCaseCategory(line);
      currentCategory = formatted;
      categoriesSet.add(formatted);
      continue;
    }

    // 2. Linha com múltiplos preços: variantes de tamanho OU múltiplos produtos
    if (priceMatches.length >= 2) {
      const segments = splitMultiPriceLine(line, priceMatches);
      const looksLikeVariants =
        segments.length >= 2 &&
        segments.slice(1).every((seg) => seg.label.length <= 18 && VARIANT_PREFIX_REGEX.test(seg.label));

      if (looksLikeVariants) {
        const baseName =
          segments[0].label
            .replace(VARIANT_PREFIX_REGEX, '')
            .replace(/[-–—:|/•]+$/g, '')
            .trim() || segments[0].label;
        const variants: ExtractedMenuVariant[] = segments.map((seg, idx) => {
          const vMatch = seg.label.match(VARIANT_PREFIX_REGEX);
          return {
            name: vMatch ? titleCaseCategory(vMatch[1]) : `Opção ${idx + 1}`,
            priceCents: seg.priceCents,
          };
        });
        const minPrice = Math.min(...variants.map((v) => v.priceCents));
        categoriesSet.add(currentCategory);
        items.push({
          categoryName: currentCategory,
          name: cleanProductName(baseName),
          description: '',
          priceCents: minPrice,
          confidence: 'high',
          isCombo: /\bcombo\b/i.test(baseName),
          variants,
          needsReview: false,
        });
        continue;
      }

      for (const seg of segments) {
        const name = cleanProductName(seg.label);
        if (name.length < 2 || seg.priceCents <= 0) continue;
        categoriesSet.add(currentCategory);
        items.push({
          categoryName: currentCategory,
          name,
          description: '',
          priceCents: seg.priceCents,
          confidence: 'medium',
          isCombo: /\bcombo\b/i.test(name),
          needsReview: false,
        });
      }
      continue;
    }

    // 3. Linha com 1 preço
    if (hasPrice) {
      const m = priceMatches[0];
      const rawPrice = m[1] || m[2] || '';
      const priceCents = parseFlexiblePriceToCents(rawPrice);
      let titlePart = line
        .replace(m[0], '')
        .replace(/[-–—.•·|]+$/g, '')
        .replace(/R\$\s*$/i, '')
        .trim();

      let description = '';

      if (titlePart.includes(' - ')) {
        const parts = titlePart.split(' - ');
        titlePart = parts[0].trim();
        description = parts.slice(1).join(' - ').trim();
      } else if (titlePart.includes(': ') && titlePart.indexOf(': ') < 40) {
        const idx = titlePart.indexOf(': ');
        description = titlePart.slice(idx + 2).trim();
        titlePart = titlePart.slice(0, idx).trim();
      }

      if (!titlePart || titlePart.length < 2) {
        if (i > 0) {
          const prevClean = rawLines[i - 1].replace(/^__(?:CAT|DESC)__\s*/, '').trim();
          if (!SINGLE_PRICE_REGEX.test(prevClean) && prevClean.length >= 2) {
            titlePart = prevClean;
          }
        }
      }

      // Verificar se a próxima linha é descrição do item (inclusive descrições em CAIXA ALTA com vírgulas!)
      if (!description && i + 1 < rawLines.length) {
        const nextRaw = rawLines[i + 1];
        const nextIsMarkedDesc = nextRaw.startsWith('__DESC__');
        const nextIsMarkedCat = nextRaw.startsWith('__CAT__');
        const nextClean = nextRaw.replace(/^__(?:CAT|DESC)__\s*/, '').trim();
        const nextAlpha = nextClean.replace(/[^a-zA-ZÀ-ÿ\s]/g, '').trim();
        const nextHasPrice = SINGLE_PRICE_REGEX.test(nextClean);
        const nextIsDesc = looksLikeIngredientDescription(nextClean, nextIsMarkedDesc);
        const nextIsCat =
          !nextIsDesc &&
          (nextIsMarkedCat ||
            (nextAlpha.length >= 3 && nextAlpha === nextAlpha.toUpperCase() && nextClean.length <= 44) ||
            (CATEGORY_PREFIX_REGEX.test(nextAlpha) && nextClean.length <= 44));

        if (!nextHasPrice && !nextIsCat && nextClean.length >= 6 && nextClean.length <= 280) {
          description = formatDescription(nextClean);
          i += 1;
        }
      }

      const finalName = cleanProductName(titlePart);
      if (!finalName || finalName.length < 2) {
        warnings.push(`Linha com preço sem nome identificado: "${line}"`);
        continue;
      }

      const isCombo =
        /\b(combo|combinado)\b/i.test(finalName) || /\b(combo|combinado)\b/i.test(description);
      const confidence: 'high' | 'medium' | 'low' =
        priceCents > 0 && finalName.length >= 3 && finalName.length <= 80
          ? description
            ? 'high'
            : 'medium'
          : 'low';

      categoriesSet.add(currentCategory);
      items.push({
        categoryName: currentCategory,
        name: finalName.slice(0, 110),
        description: description.slice(0, 400),
        priceCents,
        confidence,
        isCombo,
        needsReview: confidence === 'low',
      });
    }
  }

  if (items.length === 0) {
    warnings.push(
      'Nenhum item com preço foi reconhecido automaticamente. Verifique se o PDF possui texto selecionável ou cole o texto do cardápio abaixo.'
    );
  } else {
    const reviewCount = items.filter((it) => it.needsReview).length;
    if (reviewCount > 0) {
      warnings.push(`${reviewCount} item(ns) marcados para revisão rápida antes da publicação.`);
    }
  }

  return {
    providerMode: 'heuristic_local',
    rawTextPreview: normalized.replace(/^__(?:CAT|DESC)__\s*/gm, '').slice(0, 4000),
    categories: Array.from(categoriesSet).map((name) => ({ name })),
    items,
    warnings,
  };
}

function cleanProductName(raw: string): string {
  return raw
    .replace(/^\s*(?:\d+[.)-]?\s+|[-•*]+\s+)/, '')
    .replace(/[-–—.•·:|/]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitMultiPriceLine(
  line: string,
  matches: RegExpMatchArray[]
): Array<{ label: string; priceCents: number }> {
  const result: Array<{ label: string; priceCents: number }> = [];
  let lastEnd = 0;
  for (const m of matches) {
    const start = m.index ?? 0;
    const label = line.slice(lastEnd, start).replace(/^[\s|/,;-]+|[\s|/,;-]+$/g, '').trim();
    const rawNum = m[1] || m[2] || '';
    const priceCents = parseFlexiblePriceToCents(rawNum);
    result.push({ label, priceCents });
    lastEnd = start + m[0].length;
  }
  return result;
}
