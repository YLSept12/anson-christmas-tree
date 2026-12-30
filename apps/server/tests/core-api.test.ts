import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEVICE_COOKIE_NAME,
  ERROR_CODES,
  MAX_PHOTO_BYTES,
  QUIZ_COOKIE_NAME,
  SERVER_VERSION,
  publicOrnamentsResponseSchema,
  publicQuizResponseSchema,
  visitorMeResponseSchema,
} from '@anson-tree/shared';
import type { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseConfig } from '../src/config.js';
import { sha256Hex } from '../src/domain/crypto.js';
import { type DatabaseHandle, migrateDatabase, openDatabase } from '../src/infra/db.js';
import { createPhotoStorage } from '../src/infra/photos.js';
import { type SseHub, createSseHub } from '../src/infra/sse.js';
import { createAppStore } from '../src/infra/store.js';

const QUIZ_FILE_PATH = path.resolve(process.cwd(), 'config', 'quiz.example.json');
const QUIZ_EXAMPLE = JSON.parse(fs.readFileSync(QUIZ_FILE_PATH, 'utf8')) as {
  passScore: number;
  questions: Array<{ id: string; answer: string; options: Array<{ id: string }> }>;
};

const VALID_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const VALID_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const VALID_WEBP = new Uint8Array(
  Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 \x00\x00\x00\x00', 'latin1'),
);

function answersForScore(target: number): Record<string, string> {
  const answers: Record<string, string> = {};
  QUIZ_EXAMPLE.questions.forEach((q, idx) => {
    if (idx < target) {
      answers[q.id] = q.answer;
    } else {
      const wrong = q.options.find((o) => o.id !== q.answer);
      answers[q.id] = wrong?.id ?? 'wrong';
    }
  });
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
      const name = pair.slice(0, eqIdx).trim();
      const value = pair.slice(eqIdx + 1).trim();
      this.cookies.set(name, value);
    }
  }

  get(name: string): string | undefined {
    return this.cookies.get(name);
  }

  set(name: string, value: string): void {
    this.cookies.set(name, value);
  }

  header(): string {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

interface TestHarness {
  readonly tmpDir: string;
  readonly db: DatabaseHandle;
  readonly app: Hono;
  readonly sseHub: SseHub;
  advanceTime(ms: number): void;
  reopen(overrides?: NodeJS.ProcessEnv): { db: DatabaseHandle; app: Hono; sseHub: SseHub };
  cleanup(): void;
}

function createHarness(envOverrides: NodeJS.ProcessEnv = {}): TestHarness {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-core-api-'));
  let nowMs = 1_766_476_800_000;
  const now = () => nowMs;
  const baseEnv: NodeJS.ProcessEnv = {
    NODE_ENV: 'test',
    DATA_DIR: tmpDir,
    QUIZ_FILE: QUIZ_FILE_PATH,
    CABIN_PASSWORD_HASH: sha256Hex('122500'),
    ...envOverrides,
  };
  const config = parseConfig(baseEnv);
  const db = openDatabase(config.dbPath);
  migrateDatabase(db);
  const store = createAppStore(db, config);
  const sseHub = createSseHub(0);
  const app = createApp({ db, config, store, sseHub, now });

  return {
    tmpDir,
    db,
    app,
    sseHub,
    advanceTime(ms: number) {
      nowMs += ms;
    },
    reopen(overrides: NodeJS.ProcessEnv = {}) {
      const nextCfg = parseConfig({ ...baseEnv, ...overrides });
      const nextDb = openDatabase(nextCfg.dbPath);
      migrateDatabase(nextDb);
      const nextSse = createSseHub(0);
      const nextApp = createApp({ db: nextDb, config: nextCfg, sseHub: nextSse, now });
      return { db: nextDb, app: nextApp, sseHub: nextSse };
    },
    cleanup() {
      sseHub.closeAll();
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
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

describe('Core API v2 (quiz, ornaments, multipart photos, letters, cabin, SSE)', () => {
  it('seeds welcome-santa, issues HttpOnly xtree_dev cookie, supports ETag 304, and never leaks deviceId', async () => {
    const h = createHarness();
    try {
      const health = await reqJson(h.app, '/api/health');
      expect(health.status).toBe(200);
      expect(await health.json()).toEqual({
        ok: true,
        version: SERVER_VERSION,
        db: 'ok',
        count: 1,
        letterCount: 0,
      });

      const jar = new CookieJar();
      const meRes = await reqJson(h.app, '/api/me', { jar });
      expect(meRes.status).toBe(200);
      const setCookie = meRes.headers.get('set-cookie') ?? '';
      expect(setCookie).toContain(`${DEVICE_COOKIE_NAME}=`);
      expect(setCookie).toMatch(/HttpOnly/i);
      expect(setCookie).toMatch(/SameSite=Lax/i);

      const meText = await meRes.text();
      expect(meText).not.toContain('deviceId');
      expect(meText).not.toContain('deviceHash');
      const meData = visitorMeResponseSchema.parse(JSON.parse(meText));
      expect(meData).toEqual({
        canDecorate: false,
        maxTier: null,
        remainingQuota: { ornaments: 3, letters: 10 },
        serverNowMs: 1_766_476_800_000,
        isAdmin: false,
        allowSimTime: true,
        holiday: {
          phase: 'december_countdown',
          year: 2025,
          annualGiftAvailable: false,
          annualGiftClaimed: false,
          claimedRewardId: null,
        },
        voiceCapsule: {
          available: false,
          locked: false,
          triggerMode: null,
          title: null,
          durationSec: null,
          version: null,
        },
        annualGingerbread: null,
        annualGingerbreadArchive: [],
      });

      const ornRes = await reqJson(h.app, '/api/ornaments');
      expect(ornRes.status).toBe(200);
      const etag = ornRes.headers.get('etag');
      expect(etag).toBeTruthy();
      const ornData = publicOrnamentsResponseSchema.parse(await ornRes.json());
      expect(ornData.count).toBe(1);
      expect(ornData.ornaments[0]?.id).toBe('welcome-santa');
      expect(ornData.ornaments[0]?.name).toBe('圣诞老人');

      const notMod = await reqJson(h.app, '/api/ornaments', {
        headers: { 'if-none-match': etag ?? '' },
      });
      expect(notMod.status).toBe(304);
      expect(await notMod.text()).toBe('');
    } finally {
      h.cleanup();
    }
  });

  it('serves quiz without answers, enforces tiers via HttpOnly cookie, and rate-limits quiz submits', async () => {
    const h = createHarness();
    try {
      const quizRes = await reqJson(h.app, '/api/quiz');
      expect(quizRes.status).toBe(200);
      const rawQuiz = await quizRes.json();
      expect(publicQuizResponseSchema.parse(rawQuiz).total).toBe(10);
      expect(JSON.stringify(rawQuiz)).not.toContain('"answer"');

      const jar = new CookieJar();
      const failRes = await reqJson(h.app, '/api/quiz/submit', {
        method: 'POST',
        body: { answers: answersForScore(4) },
        jar,
      });
      expect(failRes.status).toBe(200);
      expect(await failRes.json()).toMatchObject({ score: 4, passed: false });
      expect(jar.get(QUIZ_COOKIE_NAME)).toBeUndefined();

      const passRes = await reqJson(h.app, '/api/quiz/submit', {
        method: 'POST',
        body: { answers: answersForScore(6) },
        jar,
      });
      expect(passRes.status).toBe(200);
      const passBody = (await passRes.json()) as Record<string, unknown>;
      expect(passBody).toMatchObject({
        score: 6,
        passed: true,
        maxHeight: 0.42,
        tierLabel: '中下层',
      });
      expect(passBody.token).toBeUndefined();
      expect(jar.get(QUIZ_COOKIE_NAME)).toBeTruthy();

      const meRes = await reqJson(h.app, '/api/me', { jar });
      expect(await meRes.json()).toMatchObject({
        canDecorate: true,
        maxTier: { score: 6, maxHeight: 0.42, label: '中下层' },
      });

      // Height above tier rejected
      const tooHigh = await reqJson(h.app, '/api/ornaments', {
        method: 'POST',
        jar,
        body: { type: 'ball', color: 'red', theta: 0.5, height: 0.9, radius: 1.0 },
      });
      expect(tooHigh.status).toBe(403);
      expect(await tooHigh.json()).toMatchObject({
        code: 'height_tier',
        maxHeight: 0.42,
        tierLabel: '中下层',
      });

      // Cross-device cookie theft rejected
      const attackerJar = new CookieJar();
      await reqJson(h.app, '/api/me', { jar: attackerJar });
      attackerJar.set(QUIZ_COOKIE_NAME, jar.get(QUIZ_COOKIE_NAME) ?? '');
      const stolen = await reqJson(h.app, '/api/ornaments', {
        method: 'POST',
        jar: attackerJar,
        body: { type: 'ball', color: 'red', theta: 0.5, height: 0.2, radius: 1.0 },
      });
      expect(stolen.status).toBe(403);
      expect(await stolen.json()).toMatchObject({ code: 'quiz_required' });

      // Tampered quiz cookie rejected
      const tamperedJar = new CookieJar();
      tamperedJar.set(DEVICE_COOKIE_NAME, jar.get(DEVICE_COOKIE_NAME) ?? '');
      tamperedJar.set(QUIZ_COOKIE_NAME, `${jar.get(QUIZ_COOKIE_NAME) ?? ''}x`);
      const tampered = await reqJson(h.app, '/api/ornaments', {
        method: 'POST',
        jar: tamperedJar,
        body: { type: 'ball', color: 'red', theta: 0.5, height: 0.2, radius: 1.0 },
      });
      expect(tampered.status).toBe(403);
      expect(await tampered.json()).toMatchObject({ code: 'quiz_required' });

      // Quiz submit rate limit (already made 2 submits for jar; next 8 ok, 11th -> 429)
      for (let i = 0; i < 8; i++) {
        const r = await reqJson(h.app, '/api/quiz/submit', {
          method: 'POST',
          jar,
          body: { answers: answersForScore(5) },
        });
        expect(r.status).toBe(200);
      }
      const limited = await reqJson(h.app, '/api/quiz/submit', {
        method: 'POST',
        jar,
        body: { answers: answersForScore(5) },
      });
      expect(limited.status).toBe(429);
    } finally {
      h.cleanup();
    }
  });

  it('enforces ornament validation, attribution, height tiers, and shared 3-per-device cap', async () => {
    const h = createHarness();
    try {
      const jar = new CookieJar();
      await reqJson(h.app, '/api/quiz/submit', {
        method: 'POST',
        jar,
        body: { answers: answersForScore(10) },
      });

      const badType = await reqJson(h.app, '/api/ornaments', {
        method: 'POST',
        jar,
        body: { type: 'unicorn', color: 'red', theta: 0, height: 0.5 },
      });
      expect(badType.status).toBe(400);

      const emptyName = await reqJson(h.app, '/api/ornaments', {
        method: 'POST',
        jar,
        body: { type: 'ball', color: 'red', theta: 0, height: 0.5, anonymous: false, name: '  ' },
      });
      expect(emptyName.status).toBe(400);

      const sensitiveName = await reqJson(h.app, '/api/ornaments', {
        method: 'POST',
        jar,
        body: { type: 'ball', color: 'red', theta: 0, height: 0.5, anonymous: false, name: 'fuck' },
      });
      expect(sensitiveName.status).toBe(400);

      const ok1 = await reqJson(h.app, '/api/ornaments', {
        method: 'POST',
        jar,
        body: { type: 'ball', color: 'gold', theta: -1, height: 0.9, radius: 1.0 },
      });
      expect(ok1.status).toBe(201);
      const b1 = (await ok1.json()) as {
        ornament: { anonymous: boolean; name: null; theta: number };
      };
      expect(b1.ornament.anonymous).toBe(true);
      expect(b1.ornament.name).toBeNull();
      expect(b1.ornament.theta).toBeGreaterThanOrEqual(0);
      expect(b1.ornament.theta).toBeLessThan(Math.PI * 2);

      const ok2 = await reqJson(h.app, '/api/ornaments', {
        method: 'POST',
        jar,
        body: {
          type: 'star',
          color: 'silver',
          theta: 1,
          height: 0.5,
          anonymous: false,
          name: '小红',
        },
      });
      expect(ok2.status).toBe(201);

      const ok3 = await reqJson(h.app, '/api/ornaments', {
        method: 'POST',
        jar,
        body: { type: 'gift', color: 'blue', theta: 2, height: 0.3 },
      });
      expect(ok3.status).toBe(201);

      const capped = await reqJson(h.app, '/api/ornaments', {
        method: 'POST',
        jar,
        body: { type: 'candy', color: 'red', theta: 2.5, height: 0.3 },
      });
      expect(capped.status).toBe(403);
    } finally {
      h.cleanup();
    }
  });

  it('supports multipart photo uploads (JPEG/PNG/WebP), validates magic bytes & size, and blocks traversal', async () => {
    const h = createHarness();
    try {
      const jar = new CookieJar();
      await reqJson(h.app, '/api/quiz/submit', {
        method: 'POST',
        jar,
        body: { answers: answersForScore(10) },
      });

      const makePhotoForm = (bytes: Uint8Array, name: string, mime: string) => {
        const form = new FormData();
        form.set('type', 'photo');
        form.set('color', 'gold');
        form.set('theta', '0.5');
        form.set('height', '0.5');
        form.set('radius', '1.0');
        form.set('anonymous', 'true');
        form.set('photo', new File([new Uint8Array(bytes)], name, { type: mime }));
        return form;
      };

      // Forged SVG disguised as PNG
      const fakeSvg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
      const svgRes = await h.app.request('/api/ornaments', {
        method: 'POST',
        headers: { cookie: jar.header() },
        body: makePhotoForm(fakeSvg, 'fake.png', 'image/png'),
      });
      expect(svgRes.status).toBe(400);

      // Oversized > 256KB photo
      const bigJpeg = new Uint8Array(MAX_PHOTO_BYTES + 1);
      bigJpeg.set(VALID_JPEG);
      const bigRes = await h.app.request('/api/ornaments', {
        method: 'POST',
        headers: { cookie: jar.header() },
        body: makePhotoForm(bigJpeg, 'big.jpg', 'image/jpeg'),
      });
      expect(bigRes.status).toBe(413);

      // Valid JPEG / PNG / WebP share the 3-ornament device cap
      const cases = [
        { bytes: VALID_JPEG, file: 'a.jpg', mime: 'image/jpeg' },
        { bytes: VALID_PNG, file: 'b.png', mime: 'image/png' },
        { bytes: VALID_WEBP, file: 'c.webp', mime: 'image/webp' },
      ];

      let lastPhotoUrl = '';
      for (const sample of cases) {
        const res = await h.app.request('/api/ornaments', {
          method: 'POST',
          headers: { cookie: jar.header() },
          body: makePhotoForm(sample.bytes, sample.file, sample.mime),
        });
        expect(res.status).toBe(201);
        const body = (await res.json()) as { ornament: { photoUrl?: string; photoFile?: string } };
        expect(body.ornament.photoUrl).toMatch(/^\/api\/photos\/[0-9a-f-]{36}\.(jpg|png|webp)$/);
        expect(body.ornament.photoFile).toBeUndefined();

        const getRes = await h.app.request(body.ornament.photoUrl ?? '');
        expect(getRes.status).toBe(200);
        expect(getRes.headers.get('content-type')).toBe(sample.mime);
        expect(getRes.headers.get('x-content-type-options')).toBe('nosniff');
        expect(getRes.headers.get('cache-control')).toContain('immutable');
        const received = new Uint8Array(await getRes.arrayBuffer());
        expect(received).toEqual(sample.bytes);

        const headRes = await h.app.request(body.ornament.photoUrl ?? '', { method: 'HEAD' });
        expect(headRes.status).toBe(200);
        expect(headRes.headers.get('content-length')).toBe(String(sample.bytes.byteLength));
        expect(await headRes.text()).toBe('');

        lastPhotoUrl = body.ornament.photoUrl ?? '';
      }

      // 4th photo ornament hits shared device cap
      const fourth = await h.app.request('/api/ornaments', {
        method: 'POST',
        headers: { cookie: jar.header() },
        body: makePhotoForm(VALID_JPEG, 'd.jpg', 'image/jpeg'),
      });
      expect(fourth.status).toBe(403);

      // Traversal & bad filenames rejected
      expect((await h.app.request('/api/photos/..%2F..%2Fetc%2Fpasswd')).status).toBe(400);
      expect((await h.app.request('/api/photos/not-a-uuid.jpg')).status).toBe(400);

      // Restart persistence verifies ornaments, photos, and quiz cookie stay valid
      const reopened = h.reopen();
      try {
        const persistedPhoto = await reopened.app.request(lastPhotoUrl);
        expect(persistedPhoto.status).toBe(200);
        expect(new Uint8Array(await persistedPhoto.arrayBuffer())).toEqual(VALID_WEBP);

        const meAfterRestart = await reqJson(reopened.app, '/api/me', { jar });
        expect(await meAfterRestart.json()).toMatchObject({
          canDecorate: false,
          maxTier: { score: 10, maxHeight: 1.0, label: '树顶附近' },
          remainingQuota: { ornaments: 0, letters: 10 },
        });
      } finally {
        reopened.sseHub.closeAll();
        reopened.db.close();
      }
    } finally {
      h.cleanup();
    }
  });

  it('protects mailbox letters, enforces cabin PIN rate limits, and handles TRUST_PROXY accurately', async () => {
    const h = createHarness({ TRUST_PROXY: '0' });
    try {
      const secretText = '这是只有树主人能看的秘密信件';
      const l1 = await reqJson(h.app, '/api/letters', {
        method: 'POST',
        body: { text: secretText, anonymous: true },
      });
      expect(l1.status).toBe(201);
      const l1Body = await l1.text();
      expect(l1Body).not.toContain(secretText);
      expect(JSON.parse(l1Body)).toEqual({ ok: true, count: 1 });

      const l2 = await reqJson(h.app, '/api/letters', {
        method: 'POST',
        body: { text: '实名祝福！', anonymous: false, name: '小蓝' },
      });
      expect(l2.status).toBe(201);

      expect(
        (await reqJson(h.app, '/api/letters', { method: 'POST', body: { text: 'fuck' } })).status,
      ).toBe(400);
      expect(
        (await reqJson(h.app, '/api/letters', { method: 'POST', body: { text: 'x'.repeat(1001) } }))
          .status,
      ).toBe(400);
      expect(
        (
          await reqJson(h.app, '/api/letters', {
            method: 'POST',
            body: { text: 'hi', anonymous: false, name: '' },
          })
        ).status,
      ).toBe(400);

      // Public endpoints expose only counts
      expect(await (await reqJson(h.app, '/api/letters')).json()).toEqual({ count: 2 });
      const ornamentsBody = await (await reqJson(h.app, '/api/ornaments')).text();
      expect(ornamentsBody).not.toContain(secretText);
      expect(ornamentsBody).not.toContain('小蓝');

      // Cabin GET returns 404
      expect((await reqJson(h.app, '/api/cabin/letters')).status).toBe(404);

      // Correct cabin password returns letters without deviceId/deviceHash
      const okCabin = await reqJson(h.app, '/api/cabin/letters', {
        method: 'POST',
        body: { password: '122500' },
      });
      expect(okCabin.status).toBe(200);
      const cabinText = await okCabin.text();
      expect(cabinText).toContain(secretText);
      expect(cabinText).not.toContain('deviceId');
      expect(cabinText).not.toContain('deviceHash');

      // TRUST_PROXY=0 ignores spoofed X-Forwarded-For so cabin attempts share the same IP bucket.
      // Preceding successful login cleared failures, so 10 wrong attempts return 401 and the 11th returns 429.
      for (let i = 0; i < 10; i++) {
        const wrong = await reqJson(h.app, '/api/cabin/letters', {
          method: 'POST',
          headers: { 'x-forwarded-for': `203.0.113.${i + 1}` },
          body: { password: '000000' },
        });
        expect(wrong.status).toBe(401);
        expect(await wrong.text()).not.toContain(secretText);
      }
      const blocked = await reqJson(h.app, '/api/cabin/letters', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.99' },
        body: { password: '000000' },
      });
      expect(blocked.status).toBe(429);

      // TRUST_PROXY=1 respects distinct X-Forwarded-For addresses
      const proxied = h.reopen({ TRUST_PROXY: '1' });
      try {
        for (let i = 0; i < 12; i++) {
          const r = await reqJson(proxied.app, '/api/cabin/letters', {
            method: 'POST',
            headers: { 'x-forwarded-for': `198.51.100.${i + 1}` },
            body: { password: '000000' },
          });
          expect(r.status).toBe(401);
        }
      } finally {
        proxied.sseHub.closeAll();
        proxied.db.close();
      }
    } finally {
      h.cleanup();
    }
  });

  it('streams SSE heartbeats and broadcasts privacy-safe events before clean closeAll()', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-sse-'));
    const config = parseConfig({
      NODE_ENV: 'test',
      DATA_DIR: tmpDir,
      QUIZ_FILE: QUIZ_FILE_PATH,
    });
    const db = openDatabase(config.dbPath);
    migrateDatabase(db);
    const sseHub = createSseHub(25);
    const app = createApp({ db, config, sseHub });

    try {
      const sseRes = await app.request('/api/events');
      expect(sseRes.status).toBe(200);
      expect(sseRes.headers.get('content-type')).toContain('text/event-stream');
      expect(sseRes.headers.get('x-accel-buffering')).toBe('no');

      const reader = sseRes.body?.getReader();
      expect(reader).toBeTruthy();
      const decoder = new TextDecoder();
      let received = '';

      const readUntil = async (needle: string) => {
        for (let i = 0; i < 20; i++) {
          if (received.includes(needle)) return;
          const chunk = await reader?.read();
          if (!chunk || chunk.done) break;
          received += decoder.decode(chunk.value, { stream: true });
        }
      };

      await readUntil(': connected');
      await readUntil(': ping');
      expect(received).toContain(': ping');

      const jar = new CookieJar();
      await reqJson(app, '/api/quiz/submit', {
        method: 'POST',
        jar,
        body: { answers: answersForScore(8) },
      });
      await reqJson(app, '/api/ornaments', {
        method: 'POST',
        jar,
        body: { type: 'bell', color: 'gold', theta: 0.4, height: 0.5 },
      });
      await readUntil('event: ornament:created');
      expect(received).toContain('event: ornament:created');

      const secretBody = '绝对不要广播出去的信件正文';
      await reqJson(app, '/api/letters', {
        method: 'POST',
        jar,
        body: { text: secretBody, anonymous: false, name: '保密署名' },
      });
      await readUntil('event: letter:created');
      expect(received).toContain('event: letter:created');
      expect(received).toContain('"count":1');
      expect(received).not.toContain(secretBody);
      expect(received).not.toContain('保密署名');

      sseHub.closeAll();
      expect(sseHub.size).toBe(0);
      const end = await reader?.read();
      expect(end?.done).toBe(true);
    } finally {
      sseHub.closeAll();
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('prevents concurrent photo ornament TOCTOU quota bypass and removes orphan photo files', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-toctou-'));
    const config = parseConfig({
      NODE_ENV: 'test',
      DATA_DIR: tmpDir,
      QUIZ_FILE: QUIZ_FILE_PATH,
    });
    const db = openDatabase(config.dbPath);
    migrateDatabase(db);
    const store = createAppStore(db, config);
    const realPhotoStorage = createPhotoStorage(config.photosDir);
    const sseHub = createSseHub(0);

    let pauseFirstWrite = false;
    let firstWriteDoneResolve: (() => void) | null = null;
    const firstWriteDone = new Promise<void>((resolve) => {
      firstWriteDoneResolve = resolve;
    });
    let releaseFirstWriteResolve: (() => void) | null = null;
    const releaseFirstWrite = new Promise<void>((resolve) => {
      releaseFirstWriteResolve = resolve;
    });

    const photoStorage = {
      ...realPhotoStorage,
      async writeAtomic(filename: string, bytes: Uint8Array): Promise<void> {
        await realPhotoStorage.writeAtomic(filename, bytes);
        if (pauseFirstWrite) {
          pauseFirstWrite = false;
          firstWriteDoneResolve?.();
          await releaseFirstWrite;
        }
      },
    };

    const app = createApp({ db, config, store, photoStorage, sseHub });

    try {
      const jar = new CookieJar();
      await reqJson(app, '/api/quiz/submit', {
        method: 'POST',
        jar,
        body: { answers: answersForScore(10) },
      });

      // Fill 2 of 3 allowed ornaments for this device.
      for (let i = 0; i < 2; i++) {
        const res = await reqJson(app, '/api/ornaments', {
          method: 'POST',
          jar,
          body: { type: 'ball', color: 'gold', theta: i * 0.5, height: 0.4 },
        });
        expect(res.status).toBe(201);
      }

      // Pause the photo upload right after writing bytes to disk, before DB insert.
      pauseFirstWrite = true;
      const form = new FormData();
      form.set('type', 'photo');
      form.set('color', 'red');
      form.set('theta', '1.2');
      form.set('height', '0.5');
      form.set('radius', '1.0');
      form.set('anonymous', 'true');
      form.set('photo', new File([new Uint8Array(VALID_PNG)], 'race.png', { type: 'image/png' }));

      const photoPromise = app.request('/api/ornaments', {
        method: 'POST',
        headers: { cookie: jar.header() },
        body: form,
      });

      await firstWriteDone;
      // While the photo upload is paused post-write, another ornament consumes the 3rd slot.
      const winner = await reqJson(app, '/api/ornaments', {
        method: 'POST',
        jar,
        body: { type: 'star', color: 'silver', theta: 2.0, height: 0.5 },
      });
      expect(winner.status).toBe(201);

      releaseFirstWriteResolve?.();
      const loser = await photoPromise;
      expect(loser.status).toBe(403);
      expect(await loser.json()).toMatchObject({ code: ERROR_CODES.FORBIDDEN });

      // Total ornaments = 1 seeded system + 3 device ornaments = 4, and no orphan photo on disk.
      expect(store.ornaments.count()).toBe(4);
      const diskFiles = fs.existsSync(config.photosDir) ? fs.readdirSync(config.photosDir) : [];
      expect(diskFiles).toEqual([]);
    } finally {
      sseHub.closeAll();
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('uses dynamic quiz.passScore in ornaments error message', async () => {
    const h = createHarness();
    try {
      const store = createAppStore(
        h.db,
        parseConfig({
          NODE_ENV: 'test',
          DATA_DIR: h.tmpDir,
          QUIZ_FILE: QUIZ_FILE_PATH,
        }),
      );
      store.settings.setQuizConfig({
        passScore: 3,
        questions: QUIZ_EXAMPLE.questions.slice(0, 4).map((q) => ({
          id: q.id,
          text: `问题 ${q.id}`,
          options: q.options.map((o) => ({ id: o.id, text: `选项 ${o.id}` })),
          answer: q.answer,
        })),
      });

      const res = await reqJson(h.app, '/api/ornaments', {
        method: 'POST',
        body: { type: 'ball', color: 'red', theta: 0.2, height: 0.4 },
      });
      expect(res.status).toBe(403);
      const body = (await res.json()) as { error: string; code: string };
      expect(body.code).toBe(ERROR_CODES.QUIZ_REQUIRED);
      expect(body.error).toContain('答对 3 道以上');
    } finally {
      h.cleanup();
    }
  });

  it('gates allowSimTime in production unless ALLOW_SIM_TIME is explicitly enabled', async () => {
    const prod = createHarness({ NODE_ENV: 'production' });
    const prodSim = createHarness({ NODE_ENV: 'production', ALLOW_SIM_TIME: '1' });
    try {
      const prodMe = visitorMeResponseSchema.parse(
        await (await reqJson(prod.app, '/api/me')).json(),
      );
      expect(prodMe.isAdmin).toBe(false);
      expect(prodMe.allowSimTime).toBe(false);
      expect(prodMe.serverNowMs).toBe(1_766_476_800_000);

      const simMe = visitorMeResponseSchema.parse(
        await (await reqJson(prodSim.app, '/api/me')).json(),
      );
      expect(simMe.isAdmin).toBe(false);
      expect(simMe.allowSimTime).toBe(true);
    } finally {
      prod.cleanup();
      prodSim.cleanup();
    }
  });

  it('allows 12 consecutive valid cabin unlocks and resets failure count on success', async () => {
    const h = createHarness({ TRUST_PROXY: '0' });
    try {
      for (let i = 0; i < 12; i++) {
        const res = await reqJson(h.app, '/api/cabin/letters', {
          method: 'POST',
          body: { password: '122500' },
        });
        expect(res.status).toBe(200);
      }

      // 9 wrong attempts, then 1 right attempt clears failures, so another 10 wrong attempts still return 401.
      for (let i = 0; i < 9; i++) {
        expect(
          (
            await reqJson(h.app, '/api/cabin/letters', {
              method: 'POST',
              body: { password: '000000' },
            })
          ).status,
        ).toBe(401);
      }
      expect(
        (
          await reqJson(h.app, '/api/cabin/letters', {
            method: 'POST',
            body: { password: '122500' },
          })
        ).status,
      ).toBe(200);
      for (let i = 0; i < 10; i++) {
        expect(
          (
            await reqJson(h.app, '/api/cabin/letters', {
              method: 'POST',
              body: { password: '000000' },
            })
          ).status,
        ).toBe(401);
      }
      expect(
        (
          await reqJson(h.app, '/api/cabin/letters', {
            method: 'POST',
            body: { password: '000000' },
          })
        ).status,
      ).toBe(429);
    } finally {
      h.cleanup();
    }
  });

  it('enforces SSE per-IP and global connection limits and frees slots on cancel', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-sse-cap-'));
    const config = parseConfig({
      NODE_ENV: 'test',
      DATA_DIR: tmpDir,
      QUIZ_FILE: QUIZ_FILE_PATH,
      TRUST_PROXY: '1',
    });
    const db = openDatabase(config.dbPath);
    migrateDatabase(db);
    const sseHub = createSseHub({ heartbeatMs: 0, maxClientsPerIp: 2, maxClientsGlobal: 3 });
    const app = createApp({ db, config, sseHub });

    const openStream = (ip: string) =>
      app.request('/api/events', { headers: { 'x-forwarded-for': ip } });

    try {
      const r1 = await openStream('198.51.100.1');
      const r2 = await openStream('198.51.100.1');
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(sseHub.size).toBe(2);

      // 3rd from same IP rejected with 429.
      const ipLimited = await openStream('198.51.100.1');
      expect(ipLimited.status).toBe(429);
      expect(ipLimited.headers.get('cache-control')).toBe('no-store');
      expect(await ipLimited.json()).toMatchObject({ code: ERROR_CODES.RATE_LIMITED });

      // Another IP takes the 3rd global slot.
      const r3 = await openStream('198.51.100.2');
      expect(r3.status).toBe(200);
      expect(sseHub.size).toBe(3);

      // Global limit rejects a 4th connection from a brand new IP.
      const globalLimited = await openStream('198.51.100.3');
      expect(globalLimited.status).toBe(429);
      expect(await globalLimited.json()).toMatchObject({ code: ERROR_CODES.RATE_LIMITED });

      // Canceling one stream frees both the IP slot and global slot.
      await r1.body?.cancel();
      expect(sseHub.size).toBe(2);
      const r4 = await openStream('198.51.100.1');
      expect(r4.status).toBe(200);
      expect(sseHub.size).toBe(3);

      sseHub.closeAll();
      expect(sseHub.size).toBe(0);
    } finally {
      sseHub.closeAll();
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('blocks cross-site and disallowed Origin requests on all public write endpoints', async () => {
    const h = createHarness();
    try {
      const endpoints: Array<{ url: string; body: unknown }> = [
        { url: '/api/ornaments', body: { type: 'ball', color: 'red', theta: 0.2, height: 0.3 } },
        { url: '/api/letters', body: { text: 'hello' } },
        { url: '/api/quiz/submit', body: { answers: {} } },
        { url: '/api/cabin/letters', body: { password: '122500' } },
      ];

      for (const ep of endpoints) {
        const crossSite = await reqJson(h.app, ep.url, {
          method: 'POST',
          headers: { 'sec-fetch-site': 'cross-site' },
          body: ep.body,
        });
        expect(crossSite.status).toBe(403);
        expect(await crossSite.json()).toMatchObject({ code: ERROR_CODES.FORBIDDEN });

        const evilOrigin = await reqJson(h.app, ep.url, {
          method: 'POST',
          headers: { origin: 'https://evil.example' },
          body: ep.body,
        });
        expect(evilOrigin.status).toBe(403);
        expect(await evilOrigin.json()).toMatchObject({ code: ERROR_CODES.FORBIDDEN });
      }
    } finally {
      h.cleanup();
    }
  });
});
