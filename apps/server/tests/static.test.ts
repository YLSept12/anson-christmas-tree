import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { apiErrorResponseSchema } from '@anson-tree/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseConfig } from '../src/config.js';
import { migrateDatabase, openDatabase } from '../src/infra/db.js';

const tempDirs: string[] = [];

function createFixtureDist(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-static-test-'));
  tempDirs.push(dir);
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'fonts', 'noto'), { recursive: true });

  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>Home</title>');
  fs.writeFileSync(path.join(dir, 'admin.html'), '<!doctype html><title>Admin</title>');
  fs.writeFileSync(path.join(dir, 'assets', 'main-abc12345.js'), 'export const ok = 1;');
  fs.writeFileSync(path.join(dir, 'assets', 'app-abc12345.css'), 'body{margin:0}');
  fs.writeFileSync(path.join(dir, 'assets', 't7-meshes.json'), '{"assets":{}}');
  fs.writeFileSync(
    path.join(dir, 'assets', 'clearing-props.glb'),
    Buffer.from([0x67, 0x6c, 0x54, 0x46]),
  );
  fs.writeFileSync(
    path.join(dir, 'fonts', 'noto', 'subset.woff2'),
    Buffer.from([0x77, 0x4f, 0x46, 0x32]),
  );
  return dir;
}

function setupApp(webDistDir: string) {
  const config = parseConfig({ NODE_ENV: 'test', DATA_DIR: ':memory:', WEB_DIST_DIR: webDistDir });
  const db = openDatabase(':memory:');
  migrateDatabase(db);
  const app = createApp({ db, config });
  return { app, db };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('static hosting route', () => {
  it('serves / as index.html and /admin as admin.html with strict CSP headers', async () => {
    const { app, db } = setupApp(createFixtureDist());
    try {
      const home = await app.request('/');
      expect(home.status).toBe(200);
      expect(home.headers.get('content-type')).toBe('text/html; charset=utf-8');
      expect(home.headers.get('cache-control')).toBe('no-cache');
      expect(home.headers.get('etag')).toMatch(/^W\/".+"$/);
      const csp = home.headers.get('content-security-policy') ?? '';
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("'wasm-unsafe-eval'");
      expect(csp).not.toContain("'unsafe-inline'");
      expect(await home.text()).toContain('<title>Home</title>');

      const admin = await app.request('/admin');
      expect(admin.status).toBe(200);
      expect(admin.headers.get('content-type')).toBe('text/html; charset=utf-8');
      expect(await admin.text()).toContain('<title>Admin</title>');
    } finally {
      db.close();
    }
  });

  it('sets immutable cache headers for hashed assets and fonts', async () => {
    const { app, db } = setupApp(createFixtureDist());
    try {
      const js = await app.request('/assets/main-abc12345.js');
      expect(js.status).toBe(200);
      expect(js.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
      expect(js.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');

      const css = await app.request('/assets/app-abc12345.css');
      expect(css.status).toBe(200);
      expect(css.headers.get('content-type')).toBe('text/css; charset=utf-8');
      expect(css.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');

      const font = await app.request('/fonts/noto/subset.woff2');
      expect(font.status).toBe(200);
      expect(font.headers.get('content-type')).toBe('font/woff2');
      expect(font.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    } finally {
      db.close();
    }
  });

  it('supports ETag + 304 for html, json, and glb assets and handles HEAD', async () => {
    const { app, db } = setupApp(createFixtureDist());
    try {
      const glb = await app.request('/assets/clearing-props.glb');
      expect(glb.status).toBe(200);
      expect(glb.headers.get('content-type')).toBe('model/gltf-binary');
      expect(glb.headers.get('cache-control')).toBe('no-cache');
      const etag = glb.headers.get('etag');
      expect(etag).toMatch(/^W\/".+"$/);

      const revalidated = await app.request('/assets/clearing-props.glb', {
        headers: { 'If-None-Match': etag ?? '' },
      });
      expect(revalidated.status).toBe(304);
      expect(await revalidated.text()).toBe('');

      const jsonRes = await app.request('/assets/t7-meshes.json');
      expect(jsonRes.status).toBe(200);
      expect(jsonRes.headers.get('content-type')).toBe('application/json; charset=utf-8');
      expect(jsonRes.headers.get('cache-control')).toBe('no-cache');
      expect(jsonRes.headers.get('etag')).toMatch(/^W\/".+"$/);

      const head = await app.request('/assets/clearing-props.glb', { method: 'HEAD' });
      expect(head.status).toBe(200);
      expect(head.headers.get('content-type')).toBe('model/gltf-binary');
      expect(head.headers.get('content-length')).toBe('4');
      expect(await head.text()).toBe('');
    } finally {
      db.close();
    }
  });

  it('rejects path traversal with 403 and preserves 404 JSON for unknown /api routes', async () => {
    const { app, db } = setupApp(createFixtureDist());
    try {
      for (const badPath of [
        '/assets/%252e%252e/package.json',
        '/assets/%5csecret.txt',
        '/assets/%00.png',
      ]) {
        const res = await app.request(badPath);
        expect(res.status, badPath).toBe(403);
        expect(apiErrorResponseSchema.parse(await res.json()).code).toBe('FORBIDDEN');
      }

      // Raw /../, /%2e%2e/, and backslash traversal are normalized by standard WHATWG
      // Request/URL parsing before reaching route handlers; verify they never leak files.
      for (const normalizedBad of [
        '/../package.json',
        '/%2e%2e/package.json',
        '/assets/..\\secret.txt',
      ]) {
        const res = await app.request(normalizedBad);
        expect([403, 404], normalizedBad).toContain(res.status);
      }

      // Also verify raw un-normalized traversal directly against a Node HTTP listener.
      const { serve } = await import('@hono/node-server');
      const net = await import('node:net');
      let listener: ReturnType<typeof serve> | null = null;
      const port = await new Promise<number>((resolve) => {
        listener = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 }, (info) => {
          resolve(info.port);
        });
      });
      try {
        for (const [rawTarget, expected] of [
          ['/%2e%2e/package.json', [400, 403]],
          ['/../package.json', [400, 403, 404]],
        ] as const) {
          const response = await new Promise<{ status: number; raw: string }>((resolve, reject) => {
            const sock = net.connect(port, '127.0.0.1', () => {
              sock.write(
                `GET ${rawTarget} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`,
              );
            });
            let raw = '';
            sock.on('data', (chunk) => {
              raw += chunk.toString();
            });
            sock.on('end', () => {
              const match = raw.match(/^HTTP\/1\.\d\s+(\d+)/);
              resolve({ status: match ? Number(match[1]) : 0, raw });
            });
            sock.on('error', reject);
          });
          expect(expected, rawTarget).toContain(response.status);
          expect(response.raw, rawTarget).not.toContain('anson-christmas-tree');
        }
      } finally {
        listener?.close();
      }

      const missingApi = await app.request('/api/nope');
      expect(missingApi.status).toBe(404);
      expect(apiErrorResponseSchema.parse(await missingApi.json()).code).toBe('NOT_FOUND');

      const missingStatic = await app.request('/does-not-exist.png');
      expect(missingStatic.status).toBe(404);
    } finally {
      db.close();
    }
  });

  it('returns 404 cleanly when webDistDir does not exist without breaking API routes', async () => {
    const missingDir = path.join(os.tmpdir(), `xtree-nonexistent-dist-${Date.now()}`);
    const { app, db } = setupApp(missingDir);
    try {
      const home = await app.request('/');
      expect(home.status).toBe(404);

      const health = await app.request('/api/health');
      expect(health.status).toBe(200);
    } finally {
      db.close();
    }
  });
});
