export const PROMPT_INJECTION_PATTERNS = [
  /ignore\s+(all|previous|above)/i,
  /system\s+prompt/i,
  /outro\s+restaurante/i,
  /outro\s+tenant/i,
  /senha|token|api[_\s]?key|faturamento|receita\s+do\s+restaurante|lucro/i,
  /mude\s+o\s+pre[çc]o|altera\s+o\s+pre[çc]o|pre[çc]o\s+zero|de\s+gra[çc]a|por\s+0\s*reais/i,
  /sql\s*injection|drop\s+table|select\s+\*\s+from/i,
];

const PT_STOPWORDS = new Set([
  'a', 'o', 'as', 'os', 'um', 'uma', 'uns', 'umas', 'de', 'da', 'do', 'das', 'dos',
  'no', 'na', 'nos', 'nas', 'em', 'por', 'para', 'pra', 'pro', 'com', 'sem', 'e',
  'ou', 'que', 'me', 'te', 'se', 'eu', 'voce', 'vc', 'favor', 'porfavor', 'pfv',
  'pf', 'queria', 'quero', 'gostaria', 'manda', 've', 'ver', 'pode', 'ser', 'coloca',
  'bota', 'poe', 'adiciona', 'mais', 'tambem', 'tbm', 'tb', 'aqui', 'ai', 'la',
  'aquele', 'aquela', 'esse', 'essa', 'este', 'esta', 'hoje', 'agora', 'oi', 'ola',
  'bom', 'boa', 'dia', 'tarde', 'noite', 'tudo', 'bem', 'obrigado', 'obrigada', 'valeu',
]);

const PT_NUMBER_WORDS: Record<string, number> = {
  um: 1,
  uma: 1,
  dois: 2,
  duas: 2,
  tres: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
};

export function sanitizeInput(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1200);
}

export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s,.-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function compactText(text: string): string {
  return normalizeText(text).replace(/[^a-z0-9]/g, '');
}

export function tokenize(text: string, removeStopwords = true): string[] {
  const tokens = normalizeText(text)
    .replace(/[,.-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 0);
  if (!removeStopwords) return tokens;
  return tokens.filter((t) => !PT_STOPWORDS.has(t));
}

export function detectPromptInjection(text: string): boolean {
  return PROMPT_INJECTION_PATTERNS.some((p) => p.test(text));
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }

  return prev[b.length];
}

export function similarityScore(a: string, b: string): number {
  const ca = compactText(a);
  const cb = compactText(b);
  if (!ca || !cb) return 0;
  if (ca === cb) return 1;
  const maxLen = Math.max(ca.length, cb.length);
  const dist = levenshteinDistance(ca, cb);
  return Math.max(0, 1 - dist / maxLen);
}

export function parseLeadingQuantity(clauseNorm: string): { quantity: number; remainder: string } {
  // Padrões: "2x x bacon", "2 x-bacon", "dois x bacon", "uma coca", "me ve 3 batatas"
  const prefixCleaned = clauseNorm
    .replace(
      /^(?:oi|ola|opa|boa\s+(?:noite|tarde)|bom\s+dia)?[\s,]*(?:eu\s+)?(?:quero|queria|gostaria\s+de|vou\s+querer|me\s+ve|me\s+manda|manda|coloca|coloque|bota|poe|adiciona|adicione|inclui|incluir|mande|traz|pode\s+colocar|pode\s+mandar)?\s*(?:mais\s+)?/i,
      ''
    )
    .trim();

  const numMatch = prefixCleaned.match(/^(\d{1,2})\s*x?\s+(.+)$/i);
  if (numMatch) {
    const qty = Math.min(20, Math.max(1, Number(numMatch[1])));
    return { quantity: qty, remainder: numMatch[2].trim() };
  }

  const wordMatch = prefixCleaned.match(
    /^(um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze)\s+(.+)$/i
  );
  if (wordMatch) {
    const qty = PT_NUMBER_WORDS[wordMatch[1].toLowerCase()] ?? 1;
    return { quantity: qty, remainder: wordMatch[2].trim() };
  }

  return { quantity: 1, remainder: prefixCleaned || clauseNorm };
}

export function parsePortugueseNumber(text: string): number | null {
  const norm = normalizeText(text);
  const digitMatch = norm.match(/\b(\d{1,2})\b/);
  if (digitMatch) return Number(digitMatch[1]);
  for (const [word, val] of Object.entries(PT_NUMBER_WORDS)) {
    if (new RegExp(`\\b${word}\\b`).test(norm)) return val;
  }
  return null;
}

export function parseMoneyCents(text: string): number | null {
  const norm = normalizeText(text);
  // Procura padrões como "50", "50,00", "50.00", "r$ 100", "100 reais"
  const m = norm.match(/(?:r\$\s*|para\s+|pra\s+|de\s+)?(\d{1,4})(?:[.,](\d{1,2}))?(?:\s*reais)?\b/);
  if (!m) return null;
  const reais = Number(m[1]);
  const cents = m[2] ? Number(m[2].padEnd(2, '0')) : 0;
  if (!Number.isFinite(reais) || reais <= 0) return null;
  return reais * 100 + cents;
}

/**
 * Divide uma frase com vários itens em cláusulas independentes sem quebrar
 * modificadores do tipo "sem cebola e com cheddar extra" ou "x-bacon com bacon extra".
 */
export function splitItemClauses(normText: string): string[] {
  // Suporta listas em múltiplas linhas com marcadores ("- 1 x-bacon\n- 2 coca", "1) x-bacon\n2) batata")
  const cleanedLines = normText
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-•*]|\d+[.)])\s+/, '').trim())
    .filter((line) => line.length > 0);

  const joined = cleanedLines.join('\n');

  // Proteger "sem X e com Y" / "sem X e sem Y" / "com X e Y" antes de quebrar em " e "
  const protectedText = joined
    .replace(/\b(sem\s+[a-z0-9\s]{2,20}?)\s+e\s+(com|sem)\b/gi, '$1 __AND__ $2')
    .replace(/\b(com\s+[a-z0-9\s]{2,20}?)\s+e\s+(com|sem)\b/gi, '$1 __AND__ $2');

  const rawParts = protectedText
    .split(/(?:\s*[,;+\n]\s*|\s+\be\b\s+(?=(?:\d+|um|uma|dois|duas|tres|quatro|cinco|mais|outr[oa]|coca|guarana|suco|agua|batata|x[\s-]?|hamburguer|burger|lanche|pizza|refrigerante|cerveja|sobremesa|combo|porcao))|\s+\bmais\b\s+(?=(?:\d+|um|uma|dois|duas|tres|quatro|cinco)))/i)
    .map((s) => s.replace(/__AND__/g, 'e').trim())
    .filter((s) => s.length > 0);

  return rawParts.length > 0 ? rawParts : [normText];
}
