import { createApp } from './app.js';
import { db } from './db/index.js';
import { logger } from './lib/logger.js';
import { ensureEmbeddedWhatsAppRuntime } from './modules/whatsapp/worker.js';

const PORT = Number(process.env.PORT ?? 3000);

async function bootstrap() {
  await db.init();
  ensureEmbeddedWhatsAppRuntime();
  const app = createApp();
  app.listen(PORT, '0.0.0.0', () => {
    logger.info('PedeAí server running', {
      url: `http://localhost:${PORT}`,
      databaseEngine: db.getEngineName(),
      whatsappCloudEngine: 'active',
    });
  });
}

bootstrap().catch((err) => {
  logger.error('Fatal startup error', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
