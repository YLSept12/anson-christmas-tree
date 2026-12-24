import { type CabinLettersResponse, ERROR_CODES, MAX_JSON_BODY_BYTES } from '@anson-tree/shared';
import { Hono } from 'hono';
import type { ServerConfig } from '../config.js';
import { cabinPasswordOk } from '../domain/crypto.js';
import { toCabinLetter } from '../domain/views.js';
import { readJsonBodyLimited } from '../http/body.js';
import { getClientIp } from '../http/client-ip.js';
import { csrfGuard } from '../http/csrf.js';
import type { RateLimiter } from '../infra/limiter.js';
import type { AppStore } from '../infra/store.js';

export interface CabinRouteDeps {
  readonly store: AppStore;
  readonly config: ServerConfig;
  readonly cabinLimiter: RateLimiter;
}

export function createCabinRoute({ store, config, cabinLimiter }: CabinRouteDeps): Hono {
  const router = new Hono();

  router.post('/api/cabin/letters', csrfGuard(config), async (c) => {
    c.header('Cache-Control', 'no-store');
    const storedHash = store.settings.getCabinPasswordHash();
    if (!storedHash) {
      return c.json({ error: '小屋的门锁还没装好。', code: ERROR_CODES.SERVICE_UNAVAILABLE }, 503);
    }

    const ip = getClientIp(c, config);
    if (cabinLimiter.isBlocked(ip)) {
      return c.json(
        { error: '试的次数太多啦，门锁歇一会儿，过阵子再来。', code: ERROR_CODES.RATE_LIMITED },
        429,
      );
    }

    const body = await readJsonBodyLimited(c, MAX_JSON_BODY_BYTES);
    if (!body.ok) {
      cabinLimiter.isLimited(ip);
      return c.json(
        {
          error: body.error,
          code: body.status === 413 ? ERROR_CODES.PAYLOAD_TOO_LARGE : ERROR_CODES.BAD_REQUEST,
        },
        body.status,
      );
    }

    const password =
      body.data && typeof body.data === 'object' && !Array.isArray(body.data)
        ? (body.data as { password?: unknown }).password
        : undefined;

    if (!cabinPasswordOk(password, storedHash)) {
      cabinLimiter.isLimited(ip);
      return c.json({ error: '密码不对，门没打开。再想想？', code: ERROR_CODES.UNAUTHORIZED }, 401);
    }

    cabinLimiter.clear(ip);
    const letters = store.letters.list().map(toCabinLetter);
    const payload: CabinLettersResponse = {
      letters,
      count: letters.length,
    };
    return c.json(payload, 200);
  });

  return router;
}
