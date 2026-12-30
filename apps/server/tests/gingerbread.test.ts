import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ERROR_CODES,
  adminGingerbreadListResponseSchema,
  visitorMeResponseSchema,
} from '@anson-tree/shared';
import Database from 'better-sqlite3';
import type { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseConfig } from '../src/config.js';
import { type DatabaseHandle, migrateDatabase, openDatabase } from '../src/infra/db.js';
import { createSseHub } from '../src/infra/sse.js';
import { createAppStore } from '../src/infra/store.js';

const QUIZ_FILE_PATH = path.resolve(process.cwd(), 'config', 'quiz.example.json');
const MIGRATIONS_DIR = path.resolve(process.cwd(), 'apps', 'server', 'src', 'migrations');

const SHANGHAI_DEC23_2026 = Date.parse('2026-12-23T21:00:00+08:00');
const SHANGHAI_DEC24_2026 = Date.parse('2026-12-24T21:00:00+08:00');
const SHANGHAI_DEC25_2026 = Date.parse('2026-12-25T20:00:00+08:00');

class CookieJar {
  private readonly cookies = new Map<string, string>();

  updateFrom(res: Response): void {
    const headerList =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : (() => {
            const single = res.headers.get('set-cookie');
            return single ? [single] : [];
          })();
    for (const line of headerList) {
      const pair = line.split(';')[0] ?? '';
      const eqIdx = pair.indexOf('=');
      if (eqIdx <= 0) continue;
      this.cookies.set(pair.slice(0, eqIdx).trim(), pair.slice(eqIdx + 1).trim());
    }
  }

  header(): string {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

async function reqJson(
  app: Hono,
  url: string,
  init: { method?: string; body?: unknown; jar?: CookieJar; headers?: Record<string, string> } = {},
): Promise<Response> {
  const headers: Record<string, string> = { ...(init.headers ?? {}) };
  if (init.jar?.header()) {
    headers.cookie = init.jar.header();
  }
  if (init.body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  const res = await app.request(url, {
    method: init.method ?? 'GET',
    headers,
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  init.jar?.updateFrom(res);
  return res;
}

function createHarness(initialNowMs: number, envOverrides: NodeJS.ProcessEnv = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-gingerbread-'));
  let nowMs = initialNowMs;
  const now = () => nowMs;
  const config = parseConfig({
    NODE_ENV: 'test',
    DATA_DIR: tmpDir,
    QUIZ_FILE: QUIZ_FILE_PATH,
    ...envOverrides,
  });
  const db: DatabaseHandle = openDatabase(config.dbPath);
  migrateDatabase(db);
  const store = createAppStore(db, config);
  const sseHub = createSseHub(0);
  const broadcasted: string[] = [];
  const unsubscribe = sseHub.subscribe({
    send(chunk) {
      broadcasted.push(chunk);
    },
    close() {},
  });
  const app = createApp({ db, config, store, sseHub, now });

  return {
    tmpDir,
    db,
    store,
    app,
    broadcasted,
    setNow(nextMs: number) {
      nowMs = nextMs;
    },
    cleanup() {
      unsubscribe();
      sseHub.closeAll();
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

async function setupAdmin(app: Hono, jar: CookieJar): Promise<void> {
  const res = await reqJson(app, 'http://localhost/api/auth/setup', {
    method: 'POST',
    jar,
    headers: { origin: 'http://localhost' },
    body: { password: 'GingerAdminPassword123' },
  });
  expect(res.status).toBe(201);
}

describe('T11 annual gingerbread backend CRUD, SSE & authoritative date gating', () => {
  it('enforces admin auth + CSRF, validates fields, saves/updates/deletes and broadcasts minimal SSE', async () => {
    const h = createHarness(SHANGHAI_DEC24_2026);
    try {
      // Unauthenticated rejected
      const unauthGet = await reqJson(h.app, 'http://localhost/api/admin/gingerbread');
      expect(unauthGet.status).toBe(401);

      const adminJar = new CookieJar();
      await setupAdmin(h.app, adminJar);

      // Cross-origin CSRF rejected
      const badCsrf = await reqJson(h.app, 'http://localhost/api/admin/gingerbread', {
        method: 'PUT',
        jar: adminJar,
        headers: { origin: 'https://evil.example' },
        body: {
          year: 2026,
          name: '姜糖',
          scarfColor: 'crimson',
          blessing: '愿你开心',
          enabled: true,
        },
      });
      expect(badCsrf.status).toBe(403);

      // Validation errors: bad year, overlong name, sensitive word
      const badYear = await reqJson(h.app, 'http://localhost/api/admin/gingerbread', {
        method: 'PUT',
        jar: adminJar,
        headers: { origin: 'http://localhost' },
        body: {
          year: 1999,
          name: '姜糖',
          scarfColor: 'crimson',
          blessing: '圣诞快乐',
          enabled: true,
        },
      });
      expect(badYear.status).toBe(400);

      const tooLong = await reqJson(h.app, 'http://localhost/api/admin/gingerbread', {
        method: 'PUT',
        jar: adminJar,
        headers: { origin: 'http://localhost' },
        body: {
          year: 2026,
          name: '名字实在太长超过十二个字了',
          scarfColor: 'gold',
          blessing: '圣诞快乐',
          enabled: true,
        },
      });
      expect(tooLong.status).toBe(400);

      const sensitive = await reqJson(h.app, 'http://localhost/api/admin/gingerbread', {
        method: 'PUT',
        jar: adminJar,
        headers: { origin: 'http://localhost' },
        body: {
          year: 2026,
          name: '姜糖',
          scarfColor: 'gold',
          blessing: '请不要去死吧',
          enabled: true,
        },
      });
      expect(sensitive.status).toBe(400);

      // Valid create + update
      const createRes = await reqJson(h.app, 'http://localhost/api/admin/gingerbread', {
        method: 'PUT',
        jar: adminJar,
        headers: { origin: 'http://localhost' },
        body: {
          year: 2026,
          name: '小肉桂',
          scarfColor: 'gold',
          blessing: '今年辛苦了，喝杯热的早点休息。',
          enabled: true,
        },
      });
      expect(createRes.status).toBe(200);
      expect(createRes.headers.get('cache-control')).toContain('no-store');

      // Broadcast check: zero sensitive fields
      expect(h.broadcasted.length).toBe(1);
      expect(h.broadcasted[0]).toContain('event: gingerbread:updated');
      expect(h.broadcasted[0]).toContain('{"type":"gingerbread:updated"}');
      expect(h.broadcasted[0]).not.toContain('小肉桂');

      const listRes = await reqJson(h.app, 'http://localhost/api/admin/gingerbread', {
        jar: adminJar,
      });
      expect(listRes.status).toBe(200);
      const listParsed = adminGingerbreadListResponseSchema.parse(await listRes.json());
      expect(listParsed.items).toHaveLength(1);
      expect(listParsed.items[0]?.name).toBe('小肉桂');

      // Delete invalid year rejected
      const delBad = await reqJson(h.app, 'http://localhost/api/admin/gingerbread/abc', {
        method: 'DELETE',
        jar: adminJar,
        headers: { origin: 'http://localhost' },
      });
      expect(delBad.status).toBe(400);

      // Delete valid year succeeds + broadcasts
      const delOk = await reqJson(h.app, 'http://localhost/api/admin/gingerbread/2026', {
        method: 'DELETE',
        jar: adminJar,
        headers: { origin: 'http://localhost' },
      });
      expect(delOk.status).toBe(200);
      expect(h.broadcasted.length).toBe(2);

      // Deleting again returns 404
      const delMissing = await reqJson(h.app, 'http://localhost/api/admin/gingerbread/2026', {
        method: 'DELETE',
        jar: adminJar,
        headers: { origin: 'http://localhost' },
      });
      expect(delMissing.status).toBe(404);
      const missingJson = (await delMissing.json()) as { code?: string };
      expect(missingJson.code).toBe(ERROR_CODES.NOT_FOUND);
    } finally {
      h.cleanup();
    }
  });

  it('strictly gates current-year draft before 12/24 in production even with external simTime, and exposes on 12/24–25', async () => {
    const h = createHarness(SHANGHAI_DEC23_2026, { NODE_ENV: 'production' });
    try {
      const adminJar = new CookieJar();
      await setupAdmin(h.app, adminJar);

      // Seed 2025 past enabled, 2026 current enabled, 2027 future enabled
      for (const item of [
        {
          year: 2025,
          name: '去年的小糖',
          scarfColor: 'pine',
          blessing: '去年的冬天也很暖。',
          enabled: true,
        },
        {
          year: 2026,
          name: '今年的小姜',
          scarfColor: 'crimson',
          blessing: '平安夜见，带了热饼干。',
          enabled: true,
        },
        {
          year: 2027,
          name: '明年的草稿',
          scarfColor: 'ice',
          blessing: '未来草稿绝不泄露。',
          enabled: true,
        },
      ]) {
        const res = await reqJson(h.app, 'http://localhost/api/admin/gingerbread', {
          method: 'PUT',
          jar: adminJar,
          headers: { origin: 'http://localhost' },
          body: item,
        });
        expect(res.status).toBe(200);
      }

      // Ordinary visitor on 12/23 trying to spoof simTime via query & header
      const visitorJar = new CookieJar();
      const me23Res = await reqJson(
        h.app,
        'http://localhost/api/me?simTime=2026-12-24T21:00:00+08:00',
        {
          jar: visitorJar,
          headers: { 'x-preview-sim-time': '2026-12-25T20:00:00+08:00' },
        },
      );
      expect(me23Res.status).toBe(200);
      const me23 = visitorMeResponseSchema.parse(await me23Res.json());
      expect(me23.annualGingerbread).toBeNull();
      expect(me23.annualGingerbreadArchive.map((x) => x.year)).toEqual([2025]);

      // Admin preview on 12/23 CAN preview 12/24
      const adminPreviewRes = await reqJson(h.app, 'http://localhost/api/me', {
        jar: adminJar,
        headers: { 'x-preview-sim-time': '2026-12-24T21:00:00+08:00' },
      });
      const adminPreview = visitorMeResponseSchema.parse(await adminPreviewRes.json());
      expect(adminPreview.annualGingerbread?.year).toBe(2026);
      expect(adminPreview.annualGingerbreadArchive.map((x) => x.year)).toEqual([2026, 2025]);

      // Advance authoritative clock to 12/24 -> ordinary visitor receives 2026 + 2025 (never 2027)
      h.setNow(SHANGHAI_DEC24_2026);
      const me24 = visitorMeResponseSchema.parse(
        await (await reqJson(h.app, 'http://localhost/api/me', { jar: visitorJar })).json(),
      );
      expect(me24.annualGingerbread?.year).toBe(2026);
      expect(me24.annualGingerbread?.name).toBe('今年的小姜');
      expect(me24.annualGingerbreadArchive.map((x) => x.year)).toEqual([2026, 2025]);

      // Advance to 12/25 -> still visible
      h.setNow(SHANGHAI_DEC25_2026);
      const me25 = visitorMeResponseSchema.parse(
        await (await reqJson(h.app, 'http://localhost/api/me', { jar: visitorJar })).json(),
      );
      expect(me25.annualGingerbread?.year).toBe(2026);

      // Disable 2026 -> hidden immediately
      const disableRes = await reqJson(h.app, 'http://localhost/api/admin/gingerbread', {
        method: 'PUT',
        jar: adminJar,
        headers: { origin: 'http://localhost' },
        body: {
          year: 2026,
          name: '今年的小姜',
          scarfColor: 'crimson',
          blessing: '平安夜见，带了热饼干。',
          enabled: false,
        },
      });
      expect(disableRes.status).toBe(200);

      const meDisabled = visitorMeResponseSchema.parse(
        await (await reqJson(h.app, 'http://localhost/api/me', { jar: visitorJar })).json(),
      );
      expect(meDisabled.annualGingerbread).toBeNull();
      expect(meDisabled.annualGingerbreadArchive.map((x) => x.year)).toEqual([2025]);
    } finally {
      h.cleanup();
    }
  });

  it('migrates an existing 0005 SQLite database to 0006 idempotently without data loss', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-mig-0006-'));
    const dbPath = path.join(tmpDir, 'legacy.db');
    try {
      const legacy = new Database(dbPath);
      const sqlFiles = [
        '0001_init.sql',
        '0002_ornaments_fields.sql',
        '0003_admin_auth_fields.sql',
        '0004_holiday_exclusives.sql',
        '0005_voice_capsules.sql',
      ];
      for (const file of sqlFiles) {
        const sqlText = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
        for (const stmt of sqlText.split('--> statement-breakpoint')) {
          const trimmed = stmt.trim();
          if (trimmed) legacy.exec(trimmed);
        }
      }
      // Record 0001–0005 in Drizzle's __drizzle_migrations table matching journal timestamps
      legacy.exec(
        'CREATE TABLE IF NOT EXISTS `__drizzle_migrations` (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)',
      );
      const journal = JSON.parse(
        fs.readFileSync(path.join(MIGRATIONS_DIR, 'meta', '_journal.json'), 'utf8'),
      ) as { entries: Array<{ idx: number; when: number; tag: string }> };
      const ins = legacy.prepare(
        'INSERT INTO `__drizzle_migrations` (hash, created_at) VALUES (?, ?)',
      );
      for (const entry of journal.entries.filter((e) => e.idx <= 4)) {
        ins.run(entry.tag, entry.when);
      }
      legacy.close();

      const handle = openDatabase(dbPath);
      try {
        migrateDatabase(handle);
        migrateDatabase(handle);
        expect(handle.listTables()).toContain('annual_gingerbread');
        expect(handle.listColumns('annual_gingerbread')).toEqual([
          'year',
          'name',
          'scarf_color',
          'blessing',
          'enabled',
          'updated_at',
        ]);
      } finally {
        handle.close();
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
