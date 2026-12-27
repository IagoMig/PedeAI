import { EventEmitter } from 'node:events';
import type { Response } from 'express';

export interface DomainEvent {
  type: string;
  tenantId: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

class TenantEventBus extends EventEmitter {
  private clients = new Map<string, Set<Response>>();

  subscribe(tenantId: string, res: Response): () => void {
    let set = this.clients.get(tenantId);
    if (!set) {
      set = new Set();
      this.clients.set(tenantId, set);
    }
    set.add(res);
    return () => {
      set?.delete(res);
      if (set && set.size === 0) {
        this.clients.delete(tenantId);
      }
    };
  }

  publish(tenantId: string, type: string, payload: Record<string, unknown>): void {
    const evt: DomainEvent = {
      type,
      tenantId,
      payload,
      createdAt: new Date().toISOString(),
    };
    this.emit(type, evt);
    const listeners = this.clients.get(tenantId);
    if (!listeners || listeners.size === 0) return;
    const chunk = `event: ${type}\ndata: ${JSON.stringify(evt)}\n\n`;
    for (const res of listeners) {
      try {
        res.write(chunk);
      } catch {
        // closed socket cleaned up on close event
      }
    }
  }
}

export const eventBus = new TenantEventBus();
