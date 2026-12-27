import { describe, it, expect } from 'vitest';
import {
  normalizeDecorativeText,
  parseMenuText,
} from '../../src/server/modules/ai/pdf-menu-importer.js';

describe('Leitor Inteligente de PDF de Cardápio (fontes estilizadas, categorias, variantes e multi-coluna)', () => {
  it('normaliza fontes decorativas Unicode (NFKC) e palavras com letras espaçadas', () => {
    const raw = '𝐂 𝐎 𝐌 𝐁 𝐈 𝐍 𝐀 𝐃 𝐎 𝐒\nH O T   R O L L   R $ 2 9 , 9 0';
    const norm = normalizeDecorativeText(raw);
    expect(norm).toContain('COMBINADOS');
    expect(norm).toContain('R$ 29,90');
  });

  it('extrai categorias japonesas, produtos com preços variados (R$ XX, R$ XX.XX, XX,XX), descrições e 2 colunas', () => {
    const sample = `
𝐂𝐎𝐌𝐁𝐈𝐍𝐀𝐃𝐎𝐒
Combinado Salmão 20 peças — R$ 69,90
8 sashimi, 4 niguiri, 8 uramaki filadélfia

T E M A K I S
Temaki Salmão Completo R$ 28   Temaki Camarão Empanado R$ 32.50

Hot Rolls
Hot Filadélfia 10 un - Salmão, cream cheese e cebolinha 26,00

BEBIDAS
Coca-Cola Lata 350ml R$ 7,00
Suco Natural P R$ 9,00 | G R$ 14,00
    `;

    const res = parseMenuText(sample);
    const catNames = res.categories.map((c) => c.name);
    expect(catNames).toContain('Combinados');
    expect(catNames).toContain('Temakis');
    expect(catNames).toContain('Hot Rolls');
    expect(catNames).toContain('Bebidas');

    expect(res.items.length).toBeGreaterThanOrEqual(6);

    const comb = res.items.find((i) => i.name.includes('Combinado Salmão'));
    expect(comb?.priceCents).toBe(6990);
    expect(comb?.isCombo).toBe(true);
    expect(comb?.description).toMatch(/sashimi/i);

    const temaki1 = res.items.find((i) => i.name.includes('Temaki Salmão'));
    const temaki2 = res.items.find((i) => i.name.includes('Temaki Camarão'));
    expect(temaki1?.priceCents).toBe(2800);
    expect(temaki2?.priceCents).toBe(3250);

    const suco = res.items.find((i) => i.name.includes('Suco Natural'));
    expect(suco?.variants).toHaveLength(2);
    expect(suco?.variants?.[0].priceCents).toBe(900);
    expect(suco?.variants?.[1].priceCents).toBe(1400);
  });
});
