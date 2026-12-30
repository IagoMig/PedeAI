import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { ZodError } from 'zod';
import { db } from './db/index.js';
import { logger } from './lib/logger.js';
import { attachAuth } from './modules/auth/middleware.js';
import { authRouter } from './modules/auth/routes.js';
import { restaurantsRouter } from './modules/restaurants/routes.js';
import { catalogRouter } from './modules/catalog/routes.js';
import { publicSiteRouter } from './modules/public-site/routes.js';
import { ordersRouter } from './modules/orders/routes.js';
import { whatsappTenantRouter, whatsappWebhookRouter } from './modules/whatsapp/routes.js';
import { printBridgePublicRouter, printingTenantRouter } from './modules/printing/routes.js';
import { deliveryRouter } from './modules/delivery/routes.js';
import { tablesRouter } from './modules/tables/routes.js';
import { posRouter } from './modules/pos/routes.js';
import { kitchenRouter } from './modules/kitchen/routes.js';
import { inventoryRouter } from './modules/inventory/routes.js';
import { crmRouter } from './modules/crm/routes.js';
import { marketingRouter } from './modules/marketing/routes.js';
import { financeRouter } from './modules/finance/routes.js';
import { notificationsRouter } from './modules/notifications/routes.js';
import { subscriptionsRouter } from './modules/subscriptions/routes.js';
import { platformAdminRouter } from './modules/admin/routes.js';
import { superAdminRouter } from './modules/admin/super-admin-routes.js';
import { billingWebhooksRouter } from './modules/admin/billing-webhooks.js';
import { getSystemAdapterCatalog } from './integrations/adapters/index.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Headers de segurança OWASP
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'self';"
    );
    next();
  });

  app.use(
    express.json({
      limit: '4mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
      },
    })
  );
  app.use(cookieParser());

  // Proteção contra cache de sessão/dados autenticados em navegadores e CDNs + rate limiting
  const hits = new Map<string, { count: number; resetAt: number }>();
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Vary', 'Cookie, Authorization');

    if (process.env.NODE_ENV === 'test') {
      next();
      return;
    }
    const ip = req.ip || 'local';
    const now = Date.now();
    const bucket = hits.get(ip);
    if (!bucket || bucket.resetAt < now) {
      hits.set(ip, { count: 1, resetAt: now + 60_000 });
      next();
      return;
    }
    bucket.count += 1;
    if (bucket.count > 600) {
      res.status(429).json({ error: 'Muitas requisições. Tente novamente em instantes.' });
      return;
    }
    next();
  });

  // Uploads estáticos isolados por tenant e ativos públicos de mídia
  const uploadDir = path.resolve(
    process.env.UPLOAD_DIR || (process.env.VERCEL ? '/tmp/pedeai-uploads' : './data/uploads')
  );
  fs.mkdirSync(uploadDir, { recursive: true });
  app.use('/uploads', express.static(uploadDir));

  const publicAssetsDir = path.resolve(process.cwd(), 'public/assets');
  if (fs.existsSync(publicAssetsDir)) {
    app.use('/assets', express.static(publicAssetsDir));
  }

  // Healthcheck e documentação OpenAPI resumida
  app.get('/api/v1/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'pedeai-platform',
      databaseEngine: db.getEngineName(),
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/v1/docs', (_req, res) => {
    res.json({
      openapi: '3.1.0',
      info: { title: 'PedeAí API', version: '1.0.0' },
      servers: [{ url: '/api/v1' }],
      adapters: getSystemAdapterCatalog(),
      endpoints: [
        'POST /auth/signup | /auth/login | /auth/logout | GET /auth/me',
        'GET /public/plans | POST /public/leads | GET /public/stores/:slug | POST /public/stores/:slug/orders',
        'GET /public/table/:qrToken | POST /public/table/:qrToken/orders',
        'GET /tenant/dashboard | GET /tenant/orders | POST /tenant/orders | GET /tenant/events/stream',
        'GET /tenant/catalog | POST /tenant/catalog/import/pdf | POST /tenant/catalog/import/:jobId/publish',
        'GET /tenant/whatsapp/status | POST /tenant/whatsapp/simulator/message',
        'GET /tenant/printing | POST /print-bridge/pair | GET /print-bridge/jobs',
        'GET /tenant/delivery/zones | POST /tenant/delivery/zones/import | POST /tenant/delivery/assign',
        'GET /tenant/tables/overview | GET /tenant/cash/status | POST /tenant/pos/sale | GET /tenant/kds/board',
        'GET /tenant/inventory | GET /tenant/customers | GET /tenant/marketing/overview',
        'GET /tenant/finance/overview | GET /tenant/minha-economia',
        'GET /platform/overview | POST /platform/tenants/:tenantId/support-inspect',
      ],
    });
  });

  // Webhooks e Print Bridge (não usam sessão de cookie de usuário)
  app.use('/api/v1/webhooks/whatsapp', whatsappWebhookRouter);
  app.use('/api/v1/webhooks/billing', billingWebhooksRouter);
  app.use('/api/v1/print-bridge', printBridgePublicRouter);

  // Carrega contexto de sessão autenticada
  app.use('/api/v1', attachAuth);

  // Rotas públicas e de autenticação
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/public', publicSiteRouter);

  // Rotas do tenant (exigem sessão + membership + RBAC + RLS PostgreSQL)
  app.use('/api/v1/tenant', restaurantsRouter);
  app.use('/api/v1/tenant', catalogRouter);
  app.use('/api/v1/tenant', ordersRouter);
  app.use('/api/v1/tenant', whatsappTenantRouter);
  app.use('/api/v1/tenant', printingTenantRouter);
  app.use('/api/v1/tenant', deliveryRouter);
  app.use('/api/v1/tenant', tablesRouter);
  app.use('/api/v1/tenant', posRouter);
  app.use('/api/v1/tenant', kitchenRouter);
  app.use('/api/v1/tenant', inventoryRouter);
  app.use('/api/v1/tenant', crmRouter);
  app.use('/api/v1/tenant', marketingRouter);
  app.use('/api/v1/tenant', financeRouter);
  app.use('/api/v1/tenant', notificationsRouter);
  app.use('/api/v1/tenant', subscriptionsRouter);

  // Console Administrativo da Plataforma SaaS e Super Admin exclusivo do proprietário
  app.use('/api/v1/platform', platformAdminRouter);
  app.use('/api/v1/super-admin', superAdminRouter);

  // Servir build estático do React em produção
  const clientDist = path.resolve(process.cwd(), 'dist/client');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  // Tratamento centralizado de erros
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({
        error: 'Dados inválidos.',
        details: err.errors.map((e) => ({ field: e.path.join('.'), message: e.message })),
      });
      return;
    }
    const msg = err instanceof Error ? err.message : 'Erro interno do servidor.';
    logger.error('Unhandled API error', { error: msg });
    res.status(500).json({ error: process.env.NODE_ENV === 'production' ? 'Erro interno do servidor.' : msg });
  });

  return app;
}
