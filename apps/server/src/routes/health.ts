import { type ApiErrorResponse, ERROR_CODES } from '@anson-tree/shared';
import { Hono } from 'hono';
import { buildHealthPayload } from '../domain/health.js';
import type { DatabaseHandle } from '../infra/db.js';

export function createHealthRoute(db: DatabaseHandle): Hono {
  const router = new Hono();

  router.get('/api/health', (c) => {
    c.header('Cache-Control', 'no-store');
    if (!db.ping()) {
      const payload: ApiErrorResponse = {
        error: 'Database unavailable',
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
      };
      return c.json(payload, 503);
    }
    return c.json(buildHealthPayload(), 200);
  });

  return router;
}
