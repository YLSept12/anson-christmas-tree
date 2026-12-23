import {
  type AdminCabinResponse,
  type AdminExportJson,
  type AdminLettersResponse,
  type AdminOrnamentsResponse,
  type AdminQuizResponse,
  ERROR_CODES,
  MAX_JSON_BODY_BYTES,
  MAX_QUIZ_BODY_BYTES,
  PHOTO_FILE_RE,
  cabinPinSchema,
} from '@anson-tree/shared';
import { Hono } from 'hono';
import type { ServerConfig } from '../config.js';
import { sha256Hex } from '../domain/crypto.js';
import { formatExportCsv } from '../domain/csv.js';
import { validateQuizPayload } from '../domain/text.js';
import { toAdminLetter, toAdminOrnament } from '../domain/views.js';
import { requireAdmin } from '../http/admin-session.js';
import { readJsonBodyLimited } from '../http/body.js';
import { csrfGuard } from '../http/csrf.js';
import type { AdminStore } from '../infra/admin-store.js';
import type { PhotoStorage } from '../infra/photos.js';
import type { SseHub } from '../infra/sse.js';
import type { AppStore } from '../infra/store.js';

export interface AdminRouteDeps {
  readonly store: AppStore;
  readonly adminStore: AdminStore;
  readonly config: ServerConfig;
  readonly photoStorage: PhotoStorage;
  readonly sseHub: SseHub;
  readonly now: () => number;
}

export function createAdminRoute(deps: AdminRouteDeps): Hono {
  const { store, adminStore, config, photoStorage, sseHub, now } = deps;
  const router = new Hono();

  router.use('/api/admin/*', csrfGuard(config));
  router.use('/api/admin/*', requireAdmin(adminStore, now));

  router.get('/api/admin/ornaments', (c) => {
    c.header('Cache-Control', 'no-store');
    const ornaments = store.ornaments.list().map(toAdminOrnament);
    const payload: AdminOrnamentsResponse = { ornaments, count: ornaments.length };
    return c.json(payload, 200);
  });

  router.delete('/api/admin/ornaments/:id', async (c) => {
    c.header('Cache-Control', 'no-store');
    let id: string;
    try {
      id = decodeURIComponent(c.req.param('id') ?? '');
    } catch {
      return c.json({ error: 'Invalid ornament id', code: ERROR_CODES.BAD_REQUEST }, 400);
    }

    const deleted = store.ornaments.deleteById(id);
    if (!deleted) {
      return c.json({ error: '没找到这个装饰。', code: ERROR_CODES.NOT_FOUND }, 404);
    }

    if (deleted.photoFile && PHOTO_FILE_RE.test(deleted.photoFile)) {
      await photoStorage.remove(deleted.photoFile).catch((err: unknown) => {
        console.error('photo unlink failed:', err instanceof Error ? err.message : 'unknown');
      });
    }

    const nextCount = store.ornaments.count();
    sseHub.broadcast({ type: 'ornament:deleted', id, count: nextCount });
    return c.json({ ok: true, count: nextCount }, 200);
  });

  router.get('/api/admin/letters', (c) => {
    c.header('Cache-Control', 'no-store');
    const letters = store.letters.list().map(toAdminLetter);
    const payload: AdminLettersResponse = { letters, count: letters.length };
    return c.json(payload, 200);
  });

  router.delete('/api/admin/letters/:id', (c) => {
    c.header('Cache-Control', 'no-store');
    let id: string;
    try {
      id = decodeURIComponent(c.req.param('id') ?? '');
    } catch {
      return c.json({ error: 'Invalid letter id', code: ERROR_CODES.BAD_REQUEST }, 400);
    }

    if (!store.letters.deleteById(id)) {
      return c.json({ error: '没找到这封信。', code: ERROR_CODES.NOT_FOUND }, 404);
    }

    const nextCount = store.letters.count();
    sseHub.broadcast({ type: 'letter:deleted', count: nextCount });
    return c.json({ ok: true, count: nextCount }, 200);
  });

  router.get('/api/admin/export', (c) => {
    const format = c.req.query('format') ?? 'json';
    const ornaments = store.ornaments.list().map(toAdminOrnament);
    const letters = store.letters.list().map(toAdminLetter);

    c.header('Cache-Control', 'no-store');
    if (format === 'csv') {
      const body = formatExportCsv(ornaments, letters);
      c.header('Content-Type', 'text/csv; charset=utf-8');
      c.header('Content-Disposition', 'attachment; filename="christmas-tree-export.csv"');
      return c.body(body, 200);
    }

    const exportPayload: AdminExportJson = { ornaments, letters };
    c.header('Content-Type', 'application/json; charset=utf-8');
    c.header('Content-Disposition', 'attachment; filename="christmas-tree-export.json"');
    return c.body(JSON.stringify(exportPayload, null, 2), 200);
  });

  router.get('/api/admin/quiz', (c) => {
    c.header('Cache-Control', 'no-store');
    const quiz = store.settings.getQuizConfig();
    const payload: AdminQuizResponse = {
      passScore: quiz.passScore,
      total: quiz.questions.length,
      questions: quiz.questions,
    };
    return c.json(payload, 200);
  });

  router.put('/api/admin/quiz', async (c) => {
    c.header('Cache-Control', 'no-store');
    const raw = await readJsonBodyLimited(c, MAX_QUIZ_BODY_BYTES);
    if (!raw.ok) {
      return c.json(
        {
          error: raw.error,
          code: raw.status === 413 ? ERROR_CODES.PAYLOAD_TOO_LARGE : ERROR_CODES.BAD_REQUEST,
        },
        raw.status,
      );
    }

    const validated = validateQuizPayload(raw.data);
    if ('error' in validated) {
      return c.json({ error: validated.error, code: ERROR_CODES.VALIDATION_ERROR }, 400);
    }

    store.settings.setQuizConfig(validated);
    return c.json(
      {
        ok: true,
        passScore: validated.passScore,
        total: validated.questions.length,
        questions: validated.questions,
      },
      200,
    );
  });

  router.get('/api/admin/cabin', (c) => {
    c.header('Cache-Control', 'no-store');
    const payload: AdminCabinResponse = {
      configured: Boolean(store.settings.getCabinPasswordHash()),
    };
    return c.json(payload, 200);
  });

  router.put('/api/admin/cabin', async (c) => {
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

    const rawPassword =
      raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)
        ? (raw.data as { password?: unknown }).password
        : undefined;

    const parsed = cabinPinSchema.safeParse(rawPassword);
    if (!parsed.success) {
      return c.json(
        { error: '小屋密码必须是 6 位数字。', code: ERROR_CODES.VALIDATION_ERROR },
        400,
      );
    }

    store.settings.setCabinPasswordHash(sha256Hex(parsed.data));
    return c.json({ ok: true, configured: true }, 200);
  });

  return router;
}
