/**
 * Agrupador (Debouncer) de mensagens consecutivas enviadas rapidamente pelo mesmo cliente.
 * Exemplo:
 *   "Quero um lanche"
 *   "de bacon"
 *   "e uma coca"
 * -> Agrupado em: "Quero um lanche de bacon e uma coca"
 */
export interface BufferedInboundMessage {
  tenantId: string;
  customerPhone: string;
  customerName: string;
  text: string;
  externalMessageId?: string;
}

interface PendingBucket {
  messages: BufferedInboundMessage[];
  timer: NodeJS.Timeout;
}

export class MessageDebouncer {
  private buckets = new Map<string, PendingBucket>();

  enqueue(
    msg: BufferedInboundMessage,
    windowMs: number,
    onFlush: (combined: BufferedInboundMessage, externalIds: string[]) => Promise<void>
  ): void {
    const key = `${msg.tenantId}:${msg.customerPhone}`;
    const existing = this.buckets.get(key);
    if (existing) {
      clearTimeout(existing.timer);
      existing.messages.push(msg);
    } else {
      this.buckets.set(key, { messages: [msg], timer: null as unknown as NodeJS.Timeout });
    }

    const bucket = this.buckets.get(key)!;
    const delay = Math.max(0, windowMs);

    const flush = async () => {
      this.buckets.delete(key);
      const combinedText = bucket.messages.map((m) => m.text.trim()).filter(Boolean).join(' ');
      const externalIds = bucket.messages
        .map((m) => m.externalMessageId)
        .filter((id): id is string => Boolean(id));
      const last = bucket.messages[bucket.messages.length - 1];
      await onFlush(
        {
          tenantId: last.tenantId,
          customerPhone: last.customerPhone,
          customerName: last.customerName,
          text: combinedText,
          externalMessageId: externalIds.join('|') || undefined,
        },
        externalIds
      );
    };

    if (delay === 0) {
      void flush();
      return;
    }

    bucket.timer = setTimeout(() => {
      void flush();
    }, delay);
  }

  flushAllNow(): void {
    for (const bucket of this.buckets.values()) {
      clearTimeout(bucket.timer);
    }
    this.buckets.clear();
  }
}
