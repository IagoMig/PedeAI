import { extractText } from 'unpdf';
import { parseBRLToCents } from '../../../shared/utils.js';

export interface ExtractedMenuCategory {
  name: string;
}

export interface ExtractedMenuItem {
  categoryName: string;
  name: string;
  description: string;
  priceCents: number;
  confidence: 'high' | 'medium' | 'low';
  isCombo: boolean;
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

export async function extractMenuFromPdfBuffer(buffer: Buffer): Promise<ExtractedMenuResult> {
  const uint8 = new Uint8Array(buffer);
  const { text } = await extractText(uint8, { mergePages: true });
  const rawText = Array.isArray(text) ? text.join('\n') : String(text ?? '');
  return parseMenuText(rawText);
}

export function parseMenuText(rawText: string): ExtractedMenuResult {
  const normalized = rawText.replace(/\r/g, '').trim();
  const warnings: string[] = [];

  if (!normalized || normalized.length < 10) {
    return {
      providerMode: 'heuristic_local',
      rawTextPreview: normalized,
      categories: [],
      items: [],
      warnings: [
        'Pouco texto extraído do PDF. Caso seja uma imagem escaneada, cadastre os itens manualmente ou envie um PDF pesquisável.',
      ],
    };
  }

  // Parser determinístico brasileiro (não inventa preços ou descrições ausentes!)
  const lines = normalized
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 1);

  const categoriesSet = new Set<string>();
  const items: ExtractedMenuItem[] = [];
  let currentCategory = 'Cardápio';

  const priceRegex = /(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*,\d{2})/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Ignorar rodapés/números de página óbvios
    if (/^(página|page|\d+\s*\/\s*\d+)$/i.test(line)) continue;

    // Detectar linha de categoria: sem preço, curta, maiúscula ou prefixada com seção
    const hasPrice = priceRegex.test(line);
    const isLikelyCategory =
      !hasPrice &&
      line.length >= 3 &&
      line.length <= 42 &&
      (line === line.toUpperCase() || /^(entradas|pratos|burgers|hamb[úu]rgueres|pizzas|bebidas|sobremesas|combos|por[çc][õo]es|lanches|massas|saladas|adicionais|drinks|sucos|cervejas)/i.test(line)) &&
      !/[.!?]$/.test(line);

    if (isLikelyCategory) {
      const formatted = line
        .toLowerCase()
        .replace(/(^|\s)\S/g, (c) => c.toUpperCase());
      currentCategory = formatted;
      categoriesSet.add(formatted);
      continue;
    }

    if (hasPrice) {
      const match = line.match(priceRegex)!;
      const priceCents = parseBRLToCents(match[1]);
      let titlePart = line.replace(match[0], '').replace(/[-–—.•·]+$/g, '').trim();
      titlePart = titlePart.replace(/R\$\s*$/i, '').trim();

      let description = '';
      if (titlePart.includes(' - ')) {
        const parts = titlePart.split(' - ');
        titlePart = parts[0].trim();
        description = parts.slice(1).join(' - ').trim();
      } else if (i + 1 < lines.length && !priceRegex.test(lines[i + 1]) && lines[i + 1].length > 10) {
        const nextLine = lines[i + 1];
        const nextIsCat = nextLine === nextLine.toUpperCase() && nextLine.length < 35;
        if (!nextIsCat) {
          description = nextLine;
          i += 1;
        }
      }

      if (!titlePart) {
        // Caso o nome esteja na linha anterior
        if (i > 0 && !priceRegex.test(lines[i - 1])) {
          titlePart = lines[i - 1];
        } else {
          warnings.push(`Linha com preço sem nome identificado: "${line}"`);
          continue;
        }
      }

      const isCombo = /\bcombo\b/i.test(titlePart) || /\bcombo\b/i.test(description);
      const confidence: 'high' | 'medium' | 'low' =
        priceCents > 0 && titlePart.length >= 3 && titlePart.length <= 70
          ? description
            ? 'high'
            : 'medium'
          : 'low';

      categoriesSet.add(currentCategory);
      items.push({
        categoryName: currentCategory,
        name: titlePart.slice(0, 100),
        description: description.slice(0, 400),
        priceCents,
        confidence,
        isCombo,
        needsReview: confidence !== 'high',
      });
    }
  }

  if (items.length === 0) {
    warnings.push('Nenhum preço no padrão R$ XX,XX foi reconhecido automaticamente. Revise o texto abaixo.');
  } else {
    const lowCount = items.filter((it) => it.needsReview).length;
    if (lowCount > 0) {
      warnings.push(`${lowCount} item(ns) marcados para revisão antes da publicação.`);
    }
  }

  return {
    providerMode: 'heuristic_local',
    rawTextPreview: normalized.slice(0, 4000),
    categories: Array.from(categoriesSet).map((name) => ({ name })),
    items,
    warnings,
  };
}
