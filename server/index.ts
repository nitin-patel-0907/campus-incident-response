import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import cors from 'cors';
import path from 'path';
import { loadServerConfig } from './config/env';
import { apiErrorHandler } from './middleware/errorHandler';
import { createHealthRouter } from './routes/healthRoutes';
import { createTrackingRouter } from './routes/trackingRoutes';
import { createAiRouter } from './routes/aiRoutes';
import { createAdminRouter, type AdminRouterOptions } from './routes/adminRoutes';

export { verifyTrackingCodeHash } from './services/trackingService';

export interface CreateAppOptions {
  enableStaticOrVite?: boolean;
  appCheckEnforced?: boolean;
  adminRouterOptions?: AdminRouterOptions;
}

export async function createApp(options: CreateAppOptions = {}) {
  const config = loadServerConfig();
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(
    cors((req, callback) => {
      const origin = req.header('Origin');
      if (!origin) {
        return callback(null, { origin: false });
      }
      const normalizedOrigin = origin.replace(/\/+$/, '');
      const host = req.header('X-Forwarded-Host') || req.header('Host') || '';
      const sameHostOrigin = host ? `https://${host}` : '';
      const sameHttpHostOrigin = host ? `http://${host}` : '';

      if (
        config.allowedOrigins.has(normalizedOrigin) ||
        (sameHostOrigin && normalizedOrigin === sameHostOrigin) ||
        (sameHttpHostOrigin && normalizedOrigin === sameHttpHostOrigin)
      ) {
        return callback(null, { origin: normalizedOrigin, credentials: false });
      }

      return callback(null, { origin: false });
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // Minimal security headers for API and HTML responses
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(createHealthRouter());
  app.use(createTrackingRouter({ appCheckEnforced: options.appCheckEnforced }));
  app.use(createAiRouter({ appCheckEnforced: options.appCheckEnforced }));
  app.use(createAdminRouter(options.adminRouterOptions));

  app.use('/api', apiErrorHandler);

  if (options.enableStaticOrVite !== false) {
    if (!config.isProduction) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      // Serve strictly the public client bundle — never dist/server or sourcemaps
      const clientDistPath = path.join(process.cwd(), 'dist', 'client');
      app.use(express.static(clientDistPath, { dotfiles: 'deny' }));
      app.use((req: Request, res: Response) => {
        if (req.path.startsWith('/api/')) {
          return res.status(404).json({ error: 'API endpoint not found' });
        }
        return res.sendFile(path.join(clientDistPath, 'index.html'));
      });
    }
  }

  return app;
}

async function startServer() {
  const config = loadServerConfig();
  const app = await createApp({ enableStaticOrVite: true });

  app.listen(config.port, '0.0.0.0', () => {
    console.log(`AI Campus Incident Response Server running on http://0.0.0.0:${config.port}`);
  });
}

function isExecutedDirectly(): boolean {
  const entry = process.argv[1] || '';
  return (
    entry.endsWith('/server/index.ts') ||
    entry.endsWith('\\server\\index.ts') ||
    entry.endsWith('/server.cjs') ||
    entry.endsWith('\\server.cjs')
  );
}

if (isExecutedDirectly()) {
  startServer().catch((err) => {
    console.error('Fatal server startup error:', err instanceof Error ? err.name : 'UnknownError');
    process.exit(1);
  });
}
