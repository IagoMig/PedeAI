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

  it('reconhece perfeitamente cardápio de lanchonete com 6 categorias e descrições em CAIXA ALTA com vírgulas', () => {
    const lanchoneteText = `
HAMBÚRGUER PADRÃO
X-Bacon 15,90
HAMBÚRGUER, PRESUNTO, MUÇARELA E BACON
X-Salada 16,90
ALFACE, TOMATE, HAMBÚRGUER, PRESUNTO, MUÇARELA E BACON
X-Tudo 17,90
HAMBÚRGUER, PRESUNTO, MUÇARELA, SALADA, SALSICHA E OVO
X- Completo 24,90
2 HAMBÚRGUERES, PRESUNTO, MUÇARELA, SALADA, SALSICHA E OVO
HAMBÚRGUER ARTESANAL 150GR
X-Bacon 22,90
HAMBÚRGUER,PRESUNTO,MUÇARELA E BACON
X-Salada 20,90
ALFACE, TOMATE, HAMBÚRGUER, PRESUNTO, MUÇARELA E BACON
LANCHES COM FILÉ
Filé bacon 17,90
FILÉ, BACON, MUÇARELA E SALADA
Filé Completo 28,90
DOBRO DE FILÉ, PRESUNTO, MUÇARELA, SALADA, SALSICHA, OVO E MILHO
LANCHES COM FRANGO
Frango bacon 15,90
FRANGO, BACON, MUÇARELA E SALADA
LANCHES COM LOMBO
Lombo bacon 15,90
LOMBO, BACON, MUÇARELA E SALADA
ACOMPANHAMENTOS E BEBIDAS
Batata frita pequena 8,90
Refrigerante lata 3,90
Molho da casa 1,90
    `;

    const res = parseMenuText(lanchoneteText);
    expect(res.categories.map((c) => c.name)).toEqual([
      'Hambúrguer Padrão',
      'Hambúrguer Artesanal 150gr',
      'Lanches Com Filé',
      'Lanches Com Frango',
      'Lanches Com Lombo',
      'Acompanhamentos E Bebidas',
    ]);
    expect(res.items).toHaveLength(13);
    expect(res.items[0].categoryName).toBe('Hambúrguer Padrão');
    expect(res.items[0].name).toBe('X-Bacon');
    expect(res.items[0].priceCents).toBe(1590);
    expect(res.items[0].description).toBe('Hambúrguer, presunto, muçarela e bacon');

    const artesanal = res.items.find(
      (i) => i.categoryName === 'Hambúrguer Artesanal 150gr' && i.name === 'X-Bacon'
    );
    expect(artesanal?.priceCents).toBe(2290);

    const fileCompleto = res.items.find((i) => i.name === 'Filé Completo');
    expect(fileCompleto?.categoryName).toBe('Lanches Com Filé');
    expect(fileCompleto?.description).toMatch(/Dobro de filé/i);

    const refri = res.items.find((i) => i.name === 'Refrigerante lata');
    expect(refri?.categoryName).toBe('Acompanhamentos E Bebidas');
    expect(refri?.priceCents).toBe(390);
  });
});
