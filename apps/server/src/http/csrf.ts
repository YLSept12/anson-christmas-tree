import { ERROR_CODES } from '@anson-tree/shared';
import type { MiddlewareHandler } from 'hono';
import type { ServerConfig } from '../config.js';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'DELETE', 'PATCH']);

export function csrfGuard(config: ServerConfig): MiddlewareHandler {
  const allowedOrigins = new Set(config.rpOrigins);

  return async (c, next) => {
    if (!STATE_CHANGING_METHODS.has(c.req.method.toUpperCase())) {
      await next();
      return;
    }

    const fetchSite = c.req.header('sec-fetch-site')?.trim().toLowerCase();
    if (fetchSite === 'cross-site') {
      return c.json({ error: 'Cross-site request blocked', code: ERROR_CODES.FORBIDDEN }, 403);
    }

    const originHeader = c.req.header('origin');
    if (originHeader) {
      let parsedOrigin: string;
      let selfOrigin: string;
      try {
        parsedOrigin = new URL(originHeader).origin;
        selfOrigin = new URL(c.req.url).origin;
      } catch {
        return c.json({ error: 'Invalid origin', code: ERROR_CODES.FORBIDDEN }, 403);
      }

      if (parsedOrigin !== selfOrigin && !allowedOrigins.has(parsedOrigin)) {
        return c.json({ error: 'Origin not allowed', code: ERROR_CODES.FORBIDDEN }, 403);
      }
    }

    await next();
  };
}
