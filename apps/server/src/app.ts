import { Hono } from 'hono';
import type { ServerConfig } from './config.js';
import { createErrorHandler, notFoundHandler, securityHeaders } from './http/middleware.js';
import type { DatabaseHandle } from './infra/db.js';
import { createHealthRoute } from './routes/health.js';

export interface AppDependencies {
  readonly db: DatabaseHandle;
  readonly config: ServerConfig;
}

export function createApp({ db, config }: AppDependencies): Hono {
  const app = new Hono();

  app.use('*', securityHeaders());
  app.onError(createErrorHandler(config.isProduction));
  app.notFound(notFoundHandler);

  app.route('/', createHealthRoute(db));

  return app;
}
