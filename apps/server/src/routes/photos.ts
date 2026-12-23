import { ERROR_CODES } from '@anson-tree/shared';
import { type Context, Hono } from 'hono';
import type { PhotoStorage } from '../infra/photos.js';

export function createPhotosRoute(photoStorage: PhotoStorage): Hono {
  const router = new Hono();

  async function servePhoto(c: Context, isHead: boolean) {
    const rawName = c.req.param('file') ?? '';
    let filename: string;
    try {
      filename = decodeURIComponent(rawName);
    } catch {
      return c.json({ error: 'Invalid photo filename', code: ERROR_CODES.BAD_REQUEST }, 400);
    }

    const resolved = photoStorage.resolveSafe(filename);
    if (!resolved.ok) {
      if (resolved.reason === 'invalid') {
        return c.json({ error: 'Invalid photo filename', code: ERROR_CODES.BAD_REQUEST }, 400);
      }
      if (resolved.reason === 'forbidden') {
        return c.json({ error: 'Forbidden', code: ERROR_CODES.FORBIDDEN }, 403);
      }
      return c.json({ error: 'Photo not found', code: ERROR_CODES.NOT_FOUND }, 404);
    }

    c.header('Content-Type', resolved.mime);
    c.header('Content-Disposition', 'inline');
    c.header('Cache-Control', 'public, max-age=31536000, immutable');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Content-Length', String(resolved.size));

    if (isHead) {
      return c.body(null, 200);
    }

    const bytes = await photoStorage.readBytes(resolved.filePath);
    return c.body(new Uint8Array(bytes), 200);
  }

  router.get('/api/photos/:file', (c) => servePhoto(c, false));
  router.on('HEAD', '/api/photos/:file', (c) => servePhoto(c, true));

  return router;
}
