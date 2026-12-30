import {
  type AdminGingerbreadListResponse,
  ERROR_CODES,
  MAX_GINGERBREAD_BLESSING_LEN,
  MAX_GINGERBREAD_NAME_LEN,
  MAX_GINGERBREAD_YEAR,
  MAX_JSON_BODY_BYTES,
  MIN_GINGERBREAD_YEAR,
  adminGingerbreadUpsertSchema,
} from '@anson-tree/shared';
import { Hono } from 'hono';
import type { ServerConfig } from '../config.js';
import { hasSensitive, stripText } from '../domain/text.js';
import { toAdminAnnualGingerbread } from '../domain/views.js';
import { requireAdmin } from '../http/admin-session.js';
import { readJsonBodyLimited } from '../http/body.js';
import { csrfGuard } from '../http/csrf.js';
import type { AdminStore } from '../infra/admin-store.js';
import type { SseHub } from '../infra/sse.js';
import type { AppStore } from '../infra/store.js';

const YEAR_PARAM_RE = /^\d{4}$/;

export interface GingerbreadRouteDeps {
  readonly store: AppStore;
  readonly adminStore: AdminStore;
  readonly config: ServerConfig;
  readonly sseHub: SseHub;
  readonly now: () => number;
}

export function createGingerbreadRoute(deps: GingerbreadRouteDeps): Hono {
  const { store, adminStore, config, sseHub, now } = deps;
  const router = new Hono();

  router.use('/api/admin/gingerbread', csrfGuard(config));
  router.use('/api/admin/gingerbread/*', csrfGuard(config));
  router.use('/api/admin/gingerbread', requireAdmin(adminStore, now));
  router.use('/api/admin/gingerbread/*', requireAdmin(adminStore, now));

  router.get('/api/admin/gingerbread', (c) => {
    c.header('Cache-Control', 'no-store');
    const items = store.annualGingerbread.list().map(toAdminAnnualGingerbread);
    const payload: AdminGingerbreadListResponse = { items };
    return c.json(payload, 200);
  });

  router.put('/api/admin/gingerbread', async (c) => {
    c.header('Cache-Control', 'no-store');
    const raw = await readJsonBodyLimited(c, MAX_JSON_BODY_BYTES);
    if (!raw.ok) {
      return c.json(
        {
          error: raw.error,
          code: raw.status === 413 ? ERROR_CODES.PAYLOAD_TOO_LARGE : ERROR_CODES.BAD_REQUEST,
        },
        raw.status,
      );
    }

    const parsed = adminGingerbreadUpsertSchema.safeParse(raw.data);
    if (!parsed.success) {
      return c.json(
        {
          error: '年度姜饼人配置格式有误，请检查年份、名字、围巾颜色与祝福语长度。',
          code: ERROR_CODES.VALIDATION_ERROR,
        },
        400,
      );
    }

    const name = stripText(parsed.data.name);
    const blessing = stripText(parsed.data.blessing);
    if (!name || name.length > MAX_GINGERBREAD_NAME_LEN) {
      return c.json(
        {
          error: `名字需为 1–${MAX_GINGERBREAD_NAME_LEN} 个字。`,
          code: ERROR_CODES.VALIDATION_ERROR,
        },
        400,
      );
    }
    if (!blessing || blessing.length > MAX_GINGERBREAD_BLESSING_LEN) {
      return c.json(
        {
          error: `祝福语需为 1–${MAX_GINGERBREAD_BLESSING_LEN} 个字。`,
          code: ERROR_CODES.VALIDATION_ERROR,
        },
        400,
      );
    }
    if (hasSensitive(name) || hasSensitive(blessing)) {
      return c.json(
        {
          error: '内容里包含不太合适的词，换个说法吧。',
          code: ERROR_CODES.VALIDATION_ERROR,
        },
        400,
      );
    }

    const saved = store.annualGingerbread.upsert({
      year: parsed.data.year,
      name,
      scarfColor: parsed.data.scarfColor,
      blessing,
      enabled: parsed.data.enabled,
      updatedAt: new Date(now()).toISOString(),
    });
    sseHub.broadcast({ type: 'gingerbread:updated' });
    return c.json({ ok: true, item: toAdminAnnualGingerbread(saved) }, 200);
  });

  router.delete('/api/admin/gingerbread/:year', (c) => {
    c.header('Cache-Control', 'no-store');
    const yearRaw = c.req.param('year') ?? '';
    if (!YEAR_PARAM_RE.test(yearRaw)) {
      return c.json({ error: '年份格式不对。', code: ERROR_CODES.VALIDATION_ERROR }, 400);
    }
    const year = Number.parseInt(yearRaw, 10);
    if (!Number.isInteger(year) || year < MIN_GINGERBREAD_YEAR || year > MAX_GINGERBREAD_YEAR) {
      return c.json(
        {
          error: `年份需在 ${MIN_GINGERBREAD_YEAR}–${MAX_GINGERBREAD_YEAR} 之间。`,
          code: ERROR_CODES.VALIDATION_ERROR,
        },
        400,
      );
    }

    if (!store.annualGingerbread.deleteByYear(year)) {
      return c.json({ error: '没找到这一年的姜饼人配置。', code: ERROR_CODES.NOT_FOUND }, 404);
    }
    sseHub.broadcast({ type: 'gingerbread:updated' });
    return c.json({ ok: true, year }, 200);
  });

  return router;
}
