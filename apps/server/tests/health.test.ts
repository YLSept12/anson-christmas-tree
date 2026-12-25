import { SERVER_VERSION, apiErrorResponseSchema, healthResponseSchema } from '@anson-tree/shared';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseConfig } from '../src/config.js';
import { migrateDatabase, openDatabase } from '../src/infra/db.js';

function setupApp() {
  const config = parseConfig({ NODE_ENV: 'test', DATA_DIR: ':memory:' });
  const db = openDatabase(':memory:');
  migrateDatabase(db);
  const app = createApp({ db, config });
  return { app, db };
}

describe('GET /api/health and security middleware', () => {
  it('returns 200 with valid health payload, seed counts, and strict security headers', async () => {
    const { app, db } = setupApp();
    try {
      const res = await app.request('/api/health');
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('x-frame-options')).toBe('DENY');
      expect(res.headers.get('referrer-policy')).toBe('no-referrer');

      const csp = res.headers.get('content-security-policy') ?? '';
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("'wasm-unsafe-eval'");
      expect(csp).not.toContain("'unsafe-inline'");
      expect(csp).not.toContain("'unsafe-eval'");

      const body = await res.json();
      expect(healthResponseSchema.parse(body)).toEqual({
        ok: true,
        version: SERVER_VERSION,
        db: 'ok',
        count: 1,
        letterCount: 0,
      });
    } finally {
      db.close();
    }
  });

  it('returns 404 JSON for unknown /api/* routes with security headers', async () => {
    const { app, db } = setupApp();
    try {
      const res = await app.request('/api/does-not-exist');
      expect(res.status).toBe(404);
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      const body = await res.json();
      expect(apiErrorResponseSchema.parse(body).code).toBe('NOT_FOUND');
    } finally {
      db.close();
    }
  });

  it('returns 503 when database ping fails', async () => {
    const { app, db } = setupApp();
    db.close();

    const res = await app.request('/api/health');
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(apiErrorResponseSchema.parse(body).code).toBe('SERVICE_UNAVAILABLE');
  });
});
