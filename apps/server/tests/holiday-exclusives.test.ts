import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ERROR_CODES,
  annualGiftClaimResponseSchema,
  publicOrnamentsResponseSchema,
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
const QUIZ_EXAMPLE = JSON.parse(fs.readFileSync(QUIZ_FILE_PATH, 'utf8')) as {
  questions: Array<{ id: string; answer: string }>;
};

const SHANGHAI_DEC20_2026 = Date.parse('2026-12-20T20:00:00+08:00');
const SHANGHAI_DEC24_2026 = Date.parse('2026-12-24T21:00:00+08:00');
const SHANGHAI_DEC25_2026 = Date.parse('2026-12-25T20:00:00+08:00');
const SHANGHAI_DEC25_2027 = Date.parse('2027-12-25T20:00:00+08:00');

function fullScoreAnswers(): Record<string, string> {
  const answers: Record<string, string> = {};
  for (const q of QUIZ_EXAMPLE.questions) {
    answers[q.id] = q.answer;
  }
  return answers;
}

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

function createClockHarness(initialNowMs: number, envOverrides: NodeJS.ProcessEnv = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-holiday-'));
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
  const app = createApp({ db, config, store, sseHub, now });

  return {
    tmpDir,
    db,
    store,
    app,
    setNow(nextMs: number) {
      nowMs = nextMs;
    },
    cleanup() {
      sseHub.closeAll();
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

describe('T5 Christmas exclusives (authoritative dates, holidayYear, annual gift DB uniqueness)', () => {
  it('blocks gift claim and omits holidayYear on non-Christmas days (12/20 and 12/24)', async () => {
    const h = createClockHarness(SHANGHAI_DEC20_2026);
    try {
      const jar = new CookieJar();
      const me20 = visitorMeResponseSchema.parse(
        await (await reqJson(h.app, '/api/me', { jar })).json(),
      );
      expect(me20.holiday).toEqual({
        phase: 'december_countdown',
        year: 2026,
        annualGiftAvailable: false,
        annualGiftClaimed: false,
        claimedRewardId: null,
      });

      const claim20 = await reqJson(h.app, '/api/holiday/gift/claim', {
        method: 'POST',
        jar,
        body: {},
      });
      expect(claim20.status).toBe(403);
      expect(await claim20.json()).toMatchObject({ code: ERROR_CODES.HOLIDAY_NOT_ACTIVE });

      // Even on 12/24 Christmas Eve, annual gift is still locked until 12/25
      h.setNow(SHANGHAI_DEC24_2026);
      const me24 = visitorMeResponseSchema.parse(
        await (await reqJson(h.app, '/api/me', { jar })).json(),
      );
      expect(me24.holiday.phase).toBe('christmas_eve');
      expect(me24.holiday.annualGiftAvailable).toBe(false);

      const claim24 = await reqJson(h.app, '/api/holiday/gift/claim', {
        method: 'POST',
        jar,
        body: {},
      });
      expect(claim24.status).toBe(403);
      expect(await claim24.json()).toMatchObject({ code: ERROR_CODES.HOLIDAY_NOT_ACTIVE });

      // Client cannot forge holidayYear on non-Christmas days
      await reqJson(h.app, '/api/quiz/submit', {
        method: 'POST',
        jar,
        body: { answers: fullScoreAnswers() },
      });
      const ornRes = await reqJson(h.app, '/api/ornaments', {
        method: 'POST',
        jar,
        body: {
          type: 'ball',
          color: 'gold',
          theta: 0.4,
          height: 0.5,
          holidayYear: 2026,
        },
      });
      expect(ornRes.status).toBe(201);
      const ornJson = (await ornRes.json()) as { ornament: { id: string; holidayYear?: number } };
      expect(ornJson.ornament.holidayYear).toBeUndefined();
      expect(h.store.ornaments.findById(ornJson.ornament.id)?.holidayYear).toBeNull();
    } finally {
      h.cleanup();
    }
  });

  it('rejects anonymous preview in production and allows admin preview without DB write', async () => {
    const h = createClockHarness(SHANGHAI_DEC20_2026, { NODE_ENV: 'production' });
    try {
      const anonJar = new CookieJar();
      const anonPreview = await reqJson(h.app, '/api/holiday/gift/claim', {
        method: 'POST',
        jar: anonJar,
        body: { preview: true },
      });
      expect(anonPreview.status).toBe(403);
      expect(await anonPreview.json()).toMatchObject({ code: ERROR_CODES.HOLIDAY_NOT_ACTIVE });
      expect(h.store.holidayGifts.count()).toBe(0);

      // Admin setup + authenticated session can preview without writing annual_gift_claims
      const adminJar = new CookieJar();
      const setupRes = await reqJson(h.app, '/api/auth/setup', {
        method: 'POST',
        jar: adminJar,
        body: { password: 'AdminHolidayPreview!2026' },
      });
      expect(setupRes.status).toBe(201);

      const adminPreview = await reqJson(h.app, '/api/holiday/gift/claim', {
        method: 'POST',
        jar: adminJar,
        body: { preview: true },
      });
      expect(adminPreview.status).toBe(200);
      const previewPayload = annualGiftClaimResponseSchema.parse(await adminPreview.json());
      expect(previewPayload.preview).toBe(true);
      expect(previewPayload.year).toBe(2026);
      expect(h.store.holidayGifts.count()).toBe(0);

      // Cross-site request to gift claim is blocked by CSRF guard
      const crossSite = await reqJson(h.app, '/api/holiday/gift/claim', {
        method: 'POST',
        jar: adminJar,
        headers: { 'sec-fetch-site': 'cross-site' },
        body: { preview: true },
      });
      expect(crossSite.status).toBe(403);
      expect(await crossSite.json()).toMatchObject({ code: ERROR_CODES.FORBIDDEN });
    } finally {
      h.cleanup();
    }
  });

  it('stamps authoritative holidayYear on 12/25 ornaments and enforces DB UNIQUE(device_hash, year) on annual gift claims', async () => {
    const h = createClockHarness(SHANGHAI_DEC25_2026, { NODE_ENV: 'production' });
    try {
      const deviceA = new CookieJar();
      const deviceB = new CookieJar();

      // Device A on 2026-12-25: /api/me reports available & unclaimed
      const meBefore = visitorMeResponseSchema.parse(
        await (await reqJson(h.app, '/api/me', { jar: deviceA })).json(),
      );
      expect(meBefore.holiday).toEqual({
        phase: 'christmas_day',
        year: 2026,
        annualGiftAvailable: true,
        annualGiftClaimed: false,
        claimedRewardId: null,
      });

      // Ornament placed on 2026-12-25 gets authoritative holidayYear=2026 regardless of client input
      await reqJson(h.app, '/api/quiz/submit', {
        method: 'POST',
        jar: deviceA,
        body: { answers: fullScoreAnswers() },
      });
      const ornRes = await reqJson(h.app, '/api/ornaments', {
        method: 'POST',
        jar: deviceA,
        body: {
          type: 'star',
          color: 'gold',
          theta: 1.2,
          height: 0.6,
          holidayYear: 1999,
        },
      });
      expect(ornRes.status).toBe(201);
      const created = (await ornRes.json()) as { ornament: { id: string; holidayYear?: number } };
      expect(created.ornament.holidayYear).toBe(2026);

      const listRes = await reqJson(h.app, '/api/ornaments');
      const listParsed = publicOrnamentsResponseSchema.parse(await listRes.json());
      const listed = listParsed.ornaments.find((o) => o.id === created.ornament.id);
      expect(listed?.holidayYear).toBe(2026);

      // Device A claims 2026 annual gift -> 200 persisted
      const firstClaim = await reqJson(h.app, '/api/holiday/gift/claim', {
        method: 'POST',
        jar: deviceA,
        body: {},
      });
      expect(firstClaim.status).toBe(200);
      const firstBody = annualGiftClaimResponseSchema.parse(await firstClaim.json());
      expect(firstBody.preview).toBe(false);
      expect(firstBody.year).toBe(2026);
      expect(h.store.holidayGifts.count()).toBe(1);

      // /api/me reflects claimed state without leaking deviceHash
      const meAfterText = await (await reqJson(h.app, '/api/me', { jar: deviceA })).text();
      expect(meAfterText).not.toContain('deviceHash');
      const meAfter = visitorMeResponseSchema.parse(JSON.parse(meAfterText));
      expect(meAfter.holiday).toEqual({
        phase: 'christmas_day',
        year: 2026,
        annualGiftAvailable: true,
        annualGiftClaimed: true,
        claimedRewardId: firstBody.rewardId,
      });

      // Second claim from Device A in same year -> 409 ALREADY_CLAIMED, original reward intact
      const dupClaim = await reqJson(h.app, '/api/holiday/gift/claim', {
        method: 'POST',
        jar: deviceA,
        body: {},
      });
      expect(dupClaim.status).toBe(409);
      expect(await dupClaim.json()).toMatchObject({
        code: ERROR_CODES.ALREADY_CLAIMED,
        year: 2026,
        rewardId: firstBody.rewardId,
      });
      expect(h.store.holidayGifts.count()).toBe(1);

      // Distinct Device B can claim its own 2026 gift
      const deviceBClaim = await reqJson(h.app, '/api/holiday/gift/claim', {
        method: 'POST',
        jar: deviceB,
        body: {},
      });
      expect(deviceBClaim.status).toBe(200);
      expect(h.store.holidayGifts.count()).toBe(2);

      // Next year (2027-12-25): Device A can claim again for 2027
      h.setNow(SHANGHAI_DEC25_2027);
      const nextYearMe = visitorMeResponseSchema.parse(
        await (await reqJson(h.app, '/api/me', { jar: deviceA })).json(),
      );
      expect(nextYearMe.holiday).toEqual({
        phase: 'christmas_day',
        year: 2027,
        annualGiftAvailable: true,
        annualGiftClaimed: false,
        claimedRewardId: null,
      });

      const nextYearClaim = await reqJson(h.app, '/api/holiday/gift/claim', {
        method: 'POST',
        jar: deviceA,
        body: {},
      });
      expect(nextYearClaim.status).toBe(200);
      const nextYearBody = annualGiftClaimResponseSchema.parse(await nextYearClaim.json());
      expect(nextYearBody.year).toBe(2027);
      expect(h.store.holidayGifts.count()).toBe(3);
    } finally {
      h.cleanup();
    }
  });

  it('upgrades a pre-0004 database cleanly and enforces the SQLite UNIQUE(device_hash, year) index', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-mig-0004-'));
    const dbPath = path.join(tmpDir, 'legacy.db');
    try {
      // Simulate an existing DB migrated only through 0003
      const raw = new Database(dbPath);
      const migDir = path.resolve(process.cwd(), 'apps', 'server', 'src', 'migrations');
      const runMigrationSql = (file: string) => {
        const sqlText = fs.readFileSync(path.join(migDir, file), 'utf8');
        for (const stmt of sqlText.split('--> statement-breakpoint')) {
          const trimmed = stmt.trim();
          if (trimmed) raw.exec(trimmed);
        }
      };
      runMigrationSql('0001_init.sql');
      runMigrationSql('0002_ornaments_fields.sql');
      runMigrationSql('0003_admin_auth_fields.sql');
      raw.exec(`
        CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (
          id SERIAL PRIMARY KEY,
          hash text NOT NULL,
          created_at numeric
        );
      `);
      raw.exec(`
        INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES
          ('pre-0001', 1766476800000),
          ('pre-0002', 1766512800000),
          ('pre-0003', 1766516400000);
      `);
      raw.exec(`
        INSERT INTO ornaments (id, device_hash, type, color, height, angle, radius, anonymous, system, created_at)
        VALUES ('existing-orn', 'dev-legacy', 'ball', 'red', 0.4, 1.0, 1.0, 1, 0, '2026-12-20T00:00:00.000Z');
      `);
      raw.close();

      // Open with Drizzle handle and run migrateDatabase twice (idempotent)
      const handle = openDatabase(dbPath);
      try {
        migrateDatabase(handle);
        migrateDatabase(handle);

        expect(handle.listTables()).toContain('annual_gift_claims');
        expect(handle.listColumns('ornaments')).toContain('holiday_year');

        // Verify legacy ornament preserved with null holiday_year
        const store = createAppStore(
          handle,
          parseConfig({ NODE_ENV: 'test', DATA_DIR: tmpDir, QUIZ_FILE: QUIZ_FILE_PATH }),
        );
        const legacy = store.ornaments.findById('existing-orn');
        expect(legacy?.id).toBe('existing-orn');
        expect(legacy?.holidayYear).toBeNull();

        // Direct SQLite constraint verification on (device_hash, year)
        const check = new Database(dbPath);
        try {
          check
            .prepare(
              'INSERT INTO annual_gift_claims (id, device_hash, year, reward_id, claimed_at) VALUES (?, ?, ?, ?, ?)',
            )
            .run('c1', 'hash-unique', 2026, 'winter-lantern', '2026-12-25T12:00:00.000Z');
          expect(() =>
            check
              .prepare(
                'INSERT INTO annual_gift_claims (id, device_hash, year, reward_id, claimed_at) VALUES (?, ?, ?, ?, ?)',
              )
              .run('c2', 'hash-unique', 2026, 'pine-wish', '2026-12-25T12:01:00.000Z'),
          ).toThrow(/UNIQUE constraint failed/);
        } finally {
          check.close();
        }
      } finally {
        handle.close();
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
