import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from '../src/server/app.js';
import { db } from '../src/server/db/index.js';
import { ensureEmbeddedWhatsAppRuntime } from '../src/server/modules/whatsapp/worker.js';

const app = createApp();
let initPromise: Promise<void> | null = null;

function ensureInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = db
      .init()
      .then(() => {
        ensureEmbeddedWhatsAppRuntime();
      })
      .catch((err) => {
        initPromise = null;
        throw err;
      });
  }
  return initPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  await ensureInitialized();
  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
