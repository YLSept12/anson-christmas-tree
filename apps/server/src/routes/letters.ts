import crypto from 'node:crypto';
import {
  type CreateLetterResponse,
  ERROR_CODES,
  MAX_JSON_BODY_BYTES,
  MAX_LETTER,
  MAX_LETTERS_PER_DEVICE,
  MAX_LETTERS_TOTAL,
  type PublicLettersCountResponse,
} from '@anson-tree/shared';
import { Hono } from 'hono';
import type { ServerConfig } from '../config.js';
import { cleanLetter, hasSensitive, parseAttribution } from '../domain/text.js';
import { readJsonBodyLimited } from '../http/body.js';
import { getClientIp } from '../http/client-ip.js';
import { csrfGuard } from '../http/csrf.js';
import { resolveVisitor } from '../http/visitor-cookie.js';
import type { RateLimiter } from '../infra/limiter.js';
import type { SseHub } from '../infra/sse.js';
import type { AppStore } from '../infra/store.js';

export interface LettersRouteDeps {
  readonly store: AppStore;
  readonly config: ServerConfig;
  readonly sseHub: SseHub;
  readonly postLimiter: RateLimiter;
  readonly now: () => number;
}

export function createLettersRoute({
  store,
  config,
  sseHub,
  postLimiter,
  now,
}: LettersRouteDeps): Hono {
  const router = new Hono();

  router.get('/api/letters', (c) => {
    c.header('Cache-Control', 'no-store');
    const payload: PublicLettersCountResponse = { count: store.letters.count() };
    return c.json(payload, 200);
  });

  router.post('/api/letters', csrfGuard(config), async (c) => {
    c.header('Cache-Control', 'no-store');
    if (postLimiter.isLimited(getClientIp(c, config))) {
      return c.json({ error: '太快啦，稍等一会儿再寄信吧。', code: ERROR_CODES.RATE_LIMITED }, 429);
    }

    const body = await readJsonBodyLimited(c, MAX_JSON_BODY_BYTES);
    if (!body.ok) {
      return c.json(
        {
          error: body.error,
          code: body.status === 413 ? ERROR_CODES.PAYLOAD_TOO_LARGE : ERROR_CODES.BAD_REQUEST,
        },
        body.status,
      );
    }

    const obj =
      body.data && typeof body.data === 'object' && !Array.isArray(body.data)
        ? (body.data as Record<string, unknown>)
        : {};

    const textRaw = typeof obj.text === 'string' ? obj.text : '';
    if (textRaw.length > MAX_LETTER * 2) {
      return c.json(
        { error: `一封信最多 ${MAX_LETTER} 个字哦。`, code: ERROR_CODES.VALIDATION_ERROR },
        400,
      );
    }

    const text = cleanLetter(textRaw, MAX_LETTER);
    if (!text) {
      return c.json({ error: '写点什么再寄出吧。', code: ERROR_CODES.VALIDATION_ERROR }, 400);
    }
    if (hasSensitive(text)) {
      return c.json(
        { error: '信里有不太合适的词，改一改再寄吧。', code: ERROR_CODES.VALIDATION_ERROR },
        400,
      );
    }

    const attribution = parseAttribution({
      anonymous: obj.anonymous !== false,
      name: typeof obj.name === 'string' ? obj.name : undefined,
    });
    if ('error' in attribution) {
      return c.json({ error: attribution.error, code: ERROR_CODES.VALIDATION_ERROR }, 400);
    }

    const { deviceHash } = resolveVisitor(c, store, config);
    const mine = store.letters.countByDeviceHash(deviceHash);
    if (mine >= MAX_LETTERS_PER_DEVICE) {
      return c.json(
        { error: '你已经寄了很多封啦，留点机会给别人吧。', code: ERROR_CODES.FORBIDDEN },
        403,
      );
    }
    if (store.letters.count() >= MAX_LETTERS_TOTAL) {
      return c.json({ error: '信箱已经塞满啦，谢谢大家！', code: ERROR_CODES.FORBIDDEN }, 403);
    }

    store.letters.insert({
      id: crypto.randomUUID(),
      deviceHash,
      text,
      anonymous: attribution.anonymous,
      name: attribution.name,
      createdAt: new Date(now()).toISOString(),
    });

    const nextCount = store.letters.count();
    sseHub.broadcast({ type: 'letter:created', count: nextCount });

    const payload: CreateLetterResponse = { ok: true, count: nextCount };
    return c.json(payload, 201);
  });

  return router;
}
