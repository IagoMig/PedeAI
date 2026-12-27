import { describe, it, expect } from 'vitest';
import { compileTicket, getColumnsForWidth } from '../../apps/print-bridge/src/escpos.js';
import { calculateBackoffMs, SpoolQueue } from '../../apps/print-bridge/src/spool-queue.js';

describe('PedeAí Print Bridge — ESC/POS & SQLite Spool Queue', () => {
  it('maps paper widths to exact column counts (58mm -> 32, 80mm -> 48)', () => {
    expect(getColumnsForWidth(58)).toBe(32);
    expect(getColumnsForWidth(80)).toBe(48);
  });

  it('compiles 80mm payment receipt with mandatory non-fiscal disclaimer and ESC/POS init bytes', () => {
    const compiled = compileTicket({
      ticketType: 'payment_receipt',
      paperWidthMm: 80,
      restaurantName: 'Cantina Bordô',
      orderNumber: 105,
      customerName: 'Marina Silva',
      items: [{ name: 'Burger Bordô', quantity: 2, unitPriceCents: 3890, lineTotalCents: 7780 }],
      subtotalCents: 7780,
      totalCents: 7780,
      paymentMethod: 'pix',
    });
    expect(compiled.columns).toBe(48);
    expect(compiled.binary[0]).toBe(0x1b);
    expect(compiled.binary[1]).toBe(0x40);
    expect(compiled.text).toContain('CONFERÊNCIA — NÃO É DOCUMENTO FISCAL');
    expect(compiled.text).toContain('Burger Bordô');
  });

  it('compiles 58mm reprint ticket clearly marked as reprint', () => {
    const compiled = compileTicket({
      ticketType: 'reprint',
      paperWidthMm: 58,
      orderNumber: 42,
      isReprint: true,
      items: [{ name: 'Pizza Margherita', quantity: 1 }],
    });
    expect(compiled.columns).toBe(32);
    expect(compiled.text).toContain('REIMPRESSO');
  });

  it('deduplicates jobs by idempotencyKey and computes exponential backoff', () => {
    expect(calculateBackoffMs(1)).toBe(5000);
    expect(calculateBackoffMs(2)).toBe(10000);
    expect(calculateBackoffMs(3)).toBe(20000);
    expect(calculateBackoffMs(20)).toBeLessThanOrEqual(5 * 60_000);

    const queue = new SpoolQueue(':memory:');
    const first = queue.enqueue({
      idempotencyKey: 'job-idem-1',
      ticketType: 'kitchen',
      paperWidthMm: 80,
      payload: { ticketType: 'kitchen', orderNumber: 10, items: [{ name: 'Item A', quantity: 1 }] },
    });
    const duplicate = queue.enqueue({
      idempotencyKey: 'job-idem-1',
      ticketType: 'kitchen',
      paperWidthMm: 80,
      payload: { ticketType: 'kitchen', orderNumber: 10, items: [{ name: 'Item A', quantity: 1 }] },
    });
    expect(first.inserted).toBe(true);
    expect(duplicate.inserted).toBe(false);
    expect(duplicate.job.id).toBe(first.job.id);
    queue.close();
  });
});
