import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ADMIN_SESSION_COOKIE_NAME,
  ERROR_CODES,
  adminCabinResponseSchema,
  adminExportJsonSchema,
  adminLettersResponseSchema,
  adminOrnamentsResponseSchema,
  adminPasskeyInfoSchema,
  adminQuizResponseSchema,
  adminSetupBeginResponseSchema,
  adminSetupCompleteResponseSchema,
  authStatusResponseSchema,
} from '@anson-tree/shared';
import type { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { runAdminReset } from '../src/cli/admin-reset.js';
import { parseConfig } from '../src/config.js';
import { sha256Hex } from '../src/domain/crypto.js';
import { generateTotpCode } from '../src/domain/totp.js';
import { createAdminStore } from '../src/infra/admin-store.js';
import { type DatabaseHandle, migrateDatabase, openDatabase } from '../src/infra/db.js';
import { type SseHub, createSseHub } from '../src/infra/sse.js';
import type { WebAuthnService } from '../src/infra/webauthn.js';

const QUIZ_FILE_PATH = path.resolve(process.cwd(), 'config', 'quiz.example.json');
const QUIZ_EXAMPLE = JSON.parse(fs.readFileSync(QUIZ_FILE_PATH, 'utf8')) as {
  questions: Array<{ id: string; answer: string }>;
};
const VALID_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

class CookieJar {
  private readonly cookies = new Map<string, string>();

  updateFrom(res: Response): void {
    const list =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : (() => {
            const single = res.headers.get('set-cookie');
            return single ? [single] : [];
          })();
    for (const line of list) {
      const pair = line.split(';')[0] ?? '';
      const eqIdx = pair.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = pair.slice(0, eqIdx).trim();
      const value = pair.slice(eqIdx + 1).trim();
      if (value === '' || /Max-Age=0\b/i.test(line)) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }

  get(name: string): string | undefined {
    return this.cookies.get(name);
  }

  header(): string {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

function createFakeWebAuthn(): WebAuthnService {
  let seq = 0;
  return {
    async createRegistrationOptions({ rpID, rpName, existingCredentials }) {
      seq++;
      return {
        challenge: `reg-chal-${seq}`,
        rp: { name: rpName, id: rpID },
        user: { id: 'admin-id', name: 'admin', displayName: 'Tree Owner' },
        pubKeyCredParams: [{ alg: -7, type: 'public-key' }],
        excludeCredentials: existingCredentials.map((c) => ({ id: c.credentialId })),
      };
    },
    async verifyRegistration({ response, expectedChallenge }) {
      const r = response as {
        id: string;
        challenge: string;
        publicKey: string;
        transports?: string[];
      };
      if (r.challenge !== expectedChallenge) return { verified: false };
      return {
        verified: true,
        credentialId: r.id,
        publicKeyBase64Url: r.publicKey,
        counter: 0,
        transports: r.transports ?? ['internal'],
      };
    },
    async createAuthenticationOptions({ rpID, allowCredentials }) {
      seq++;
      return {
        challenge: `auth-chal-${seq}`,
        rpId: rpID,
        allowCredentials: allowCredentials.map((c) => ({ id: c.credentialId })),
      };
    },
    async verifyAuthentication({ response, expectedChallenge, passkey }) {
      const r = response as { id: string; challenge: string; newCounter: number };
      if (r.challenge !== expectedChallenge || r.id !== passkey.credentialId) {
        return { verified: false };
      }
      return {
        verified: true,
        credentialId: passkey.credentialId,
        newCounter: r.newCounter,
      };
    },
  };
}

function createHarness() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-admin-'));
  let nowMs = 1_766_476_800_000;
  const now = () => nowMs;
  const baseEnv: NodeJS.ProcessEnv = {
    NODE_ENV: 'test',
    DATA_DIR: tmpDir,
    QUIZ_FILE: QUIZ_FILE_PATH,
    CABIN_PASSWORD_HASH: sha256Hex('111111'),
    RP_ID: 'localhost',
    RP_ORIGIN: 'http://localhost:3000,http://localhost:5173',
  };
  const config = parseConfig(baseEnv);
  const db = openDatabase(config.dbPath);
  migrateDatabase(db);
  const sseHub = createSseHub(0);
  const webAuthn = createFakeWebAuthn();
  const app = createApp({ db, config, sseHub, webAuthn, now });

  return {
    tmpDir,
    dbPath: config.dbPath,
    db,
    app,
    sseHub,
    now: () => nowMs,
    advance(ms: number) {
      nowMs += ms;
    },
    reopen(overrides: NodeJS.ProcessEnv = {}): { db: DatabaseHandle; app: Hono; sseHub: SseHub } {
      const nextCfg = parseConfig({ ...baseEnv, ...overrides });
      const nextDb = openDatabase(nextCfg.dbPath);
      migrateDatabase(nextDb);
      const nextSse = createSseHub(0);
      const nextApp = createApp({ db: nextDb, config: nextCfg, sseHub: nextSse, webAuthn, now });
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
  if (init.jar?.header()) headers.cookie = init.jar.header();
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  const res = await app.request(url, {
    method: init.method ?? 'GET',
    headers,
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  init.jar?.updateFrom(res);
  return res;
}

describe('Admin authentication suite + CSRF + admin:reset', () => {
  it('completes setup wizard, enforces TOTP replay protection, recovery codes, rate limiting, Passkeys, CSRF, and reset CLI', async () => {
    const h = createHarness();
    try {
      // Unauthenticated checks
      const status0 = await reqJson(h.app, '/api/auth/status');
      expect(authStatusResponseSchema.parse(await status0.json())).toEqual({
        initialized: false,
        authenticated: false,
        passkeyCount: 0,
        hasTotp: false,
      });

      for (const ep of [
        '/api/admin/ornaments',
        '/api/admin/letters',
        '/api/admin/quiz',
        '/api/admin/cabin',
        '/api/admin/export',
        '/api/auth/passkeys',
      ]) {
        expect((await reqJson(h.app, ep)).status).toBe(401);
      }

      // CSRF protection on state-changing auth/admin routes
      expect(
        (
          await reqJson(h.app, '/api/auth/setup/begin', {
            method: 'POST',
            headers: { origin: 'https://evil.example' },
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await reqJson(h.app, '/api/auth/setup/begin', {
            method: 'POST',
            headers: { 'sec-fetch-site': 'cross-site' },
          })
        ).status,
      ).toBe(403);

      // Begin setup
      const beginRes = await reqJson(h.app, '/api/auth/setup/begin', { method: 'POST' });
      expect(beginRes.status).toBe(200);
      const begin = adminSetupBeginResponseSchema.parse(await beginRes.json());

      // Weak password rejected
      const weakRes = await reqJson(h.app, '/api/auth/setup/complete', {
        method: 'POST',
        body: {
          setupToken: begin.setupToken,
          password: 'short',
          totpCode: generateTotpCode(begin.totpSecret, h.now()),
        },
      });
      expect(weakRes.status).toBe(400);

      // Setup token is single-use: re-issue before valid complete
      const begin2 = adminSetupBeginResponseSchema.parse(
        await (await reqJson(h.app, '/api/auth/setup/begin', { method: 'POST' })).json(),
      );
      const adminJar = new CookieJar();
      const masterPassword = 'SuperStrongPassword!2026';
      const setupCode = generateTotpCode(begin2.totpSecret, h.now());
      const completeRes = await reqJson(h.app, '/api/auth/setup/complete', {
        method: 'POST',
        jar: adminJar,
        body: { setupToken: begin2.setupToken, password: masterPassword, totpCode: setupCode },
      });
      expect(completeRes.status).toBe(201);
      const setCookie = completeRes.headers.get('set-cookie') ?? '';
      expect(setCookie).toContain(`${ADMIN_SESSION_COOKIE_NAME}=`);
      expect(setCookie).toMatch(/HttpOnly/i);
      expect(setCookie).toMatch(/SameSite=Strict/i);
      const { recoveryCodes } = adminSetupCompleteResponseSchema.parse(await completeRes.json());
      expect(recoveryCodes).toHaveLength(8);

      // Verify DB stores password hash (scrypt) and never plaintext
      const rawAdminStore = createAdminStore(h.db);
      const creds = rawAdminStore.getCredentials();
      expect(creds?.passwordHash?.startsWith('scrypt$')).toBe(true);
      expect(creds?.passwordHash).not.toContain(masterPassword);

      // Re-running setup returns 409 Conflict
      expect((await reqJson(h.app, '/api/auth/setup/begin', { method: 'POST' })).status).toBe(409);
      expect(
        (
          await reqJson(h.app, '/api/auth/setup/complete', {
            method: 'POST',
            body: { setupToken: 'x', password: masterPassword, totpCode: '123456' },
          })
        ).status,
      ).toBe(409);

      // Logout invalidates session immediately
      expect(
        (await reqJson(h.app, '/api/auth/logout', { method: 'POST', jar: adminJar })).status,
      ).toBe(200);
      expect((await reqJson(h.app, '/api/admin/ornaments', { jar: adminJar })).status).toBe(401);

      // Same-step TOTP replay blocked
      const replayRes = await reqJson(h.app, '/api/auth/login', {
        method: 'POST',
        body: { password: masterPassword, totpCode: setupCode },
      });
      expect(replayRes.status).toBe(401);

      // Next 30s step TOTP login succeeds
      h.advance(31_000);
      const nextTotp = generateTotpCode(begin2.totpSecret, h.now());
      const loginOk = await reqJson(h.app, '/api/auth/login', {
        method: 'POST',
        jar: adminJar,
        body: { password: masterPassword, totpCode: nextTotp },
      });
      expect(loginOk.status).toBe(200);

      // Register 2 Passkeys (phone + laptop) and verify publicKey never leaks
      for (const item of [
        { id: 'pk-phone', label: 'iPhone', publicKey: 'pub-phone-secret' },
        { id: 'pk-laptop', label: 'MacBook', publicKey: 'pub-laptop-secret' },
      ]) {
        const optsRes = await reqJson(h.app, '/api/auth/passkey/register/options', {
          method: 'POST',
          jar: adminJar,
        });
        expect(optsRes.status).toBe(200);
        const { challengeId, options } = (await optsRes.json()) as {
          challengeId: string;
          options: { challenge: string };
        };
        const verRes = await reqJson(h.app, '/api/auth/passkey/register/verify', {
          method: 'POST',
          jar: adminJar,
          body: {
            challengeId,
            label: item.label,
            response: {
              id: item.id,
              challenge: options.challenge,
              publicKey: item.publicKey,
              transports: ['internal'],
            },
          },
        });
        expect(verRes.status).toBe(201);
      }

      const listPkRes = await reqJson(h.app, '/api/auth/passkeys', { jar: adminJar });
      expect(listPkRes.status).toBe(200);
      const listPkText = await listPkRes.text();
      expect(listPkText).not.toContain('publicKey');
      expect(listPkText).not.toContain('pub-phone-secret');
      const { passkeys } = JSON.parse(listPkText) as { passkeys: unknown[] };
      expect(passkeys).toHaveLength(2);
      for (const pk of passkeys) {
        expect(adminPasskeyInfoSchema.safeParse(pk).success).toBe(true);
      }

      // Passkey login increments counter and sets session
      const pkLoginOpts = (await (
        await reqJson(h.app, '/api/auth/passkey/login/options', { method: 'POST' })
      ).json()) as { challengeId: string; options: { challenge: string } };
      const pkJar = new CookieJar();
      const pkLoginVer = await reqJson(h.app, '/api/auth/passkey/login/verify', {
        method: 'POST',
        jar: pkJar,
        body: {
          challengeId: pkLoginOpts.challengeId,
          response: { id: 'pk-phone', challenge: pkLoginOpts.options.challenge, newCounter: 1 },
        },
      });
      expect(pkLoginVer.status).toBe(200);
      expect(rawAdminStore.findPasskey('pk-phone')?.counter).toBe(1);
      expect((await reqJson(h.app, '/api/admin/ornaments', { jar: pkJar })).status).toBe(200);

      // Delete 1 passkey
      expect(
        (await reqJson(h.app, '/api/auth/passkeys/pk-laptop', { method: 'DELETE', jar: pkJar }))
          .status,
      ).toBe(200);
      expect(rawAdminStore.countPasskeys()).toBe(1);

      // Recovery code single-use login
      const recJar = new CookieJar();
      const code0 = recoveryCodes[0] ?? '';
      const recLogin1 = await reqJson(h.app, '/api/auth/login', {
        method: 'POST',
        jar: recJar,
        body: { password: masterPassword, recoveryCode: code0.toLowerCase().replace('-', ' ') },
      });
      expect(recLogin1.status).toBe(200);
      expect((await recLogin1.json()) as { remainingRecoveryCodes: number }).toEqual({
        ok: true,
        remainingRecoveryCodes: 7,
      });

      const recLogin2 = await reqJson(h.app, '/api/auth/login', {
        method: 'POST',
        body: { password: masterPassword, recoveryCode: code0 },
      });
      expect(recLogin2.status).toBe(401);

      // Rate limit after 5 failed attempts (1 already occurred above: recLogin2)
      for (let i = 0; i < 4; i++) {
        expect(
          (
            await reqJson(h.app, '/api/auth/login', {
              method: 'POST',
              body: { password: 'wrong', totpCode: '000000' },
            })
          ).status,
        ).toBe(401);
      }
      expect(
        (
          await reqJson(h.app, '/api/auth/login', {
            method: 'POST',
            body: { password: 'wrong', totpCode: '000000' },
          })
        ).status,
      ).toBe(429);

      // Add business data, then run admin:reset CLI -> auth tables cleared, business data intact
      await reqJson(h.app, '/api/letters', {
        method: 'POST',
        body: { text: '不能被重置删除的信件', anonymous: false, name: '朋友' },
      });
      await reqJson(h.app, '/api/admin/cabin', {
        method: 'PUT',
        jar: pkJar,
        body: { password: '654321' },
      });

      const summary = runAdminReset(h.dbPath);
      expect(summary.credentialsDeleted).toBe(1);
      expect(summary.passkeysDeleted).toBe(1);
      expect(summary.recoveryCodesDeleted).toBe(8);
      expect(summary.sessionsDeleted).toBeGreaterThanOrEqual(2);

      const postResetStatus = await reqJson(h.app, '/api/auth/status', { jar: pkJar });
      expect(await postResetStatus.json()).toEqual({
        initialized: false,
        authenticated: false,
        passkeyCount: 0,
        hasTotp: false,
      });

      // Business data survives admin:reset
      expect(await (await reqJson(h.app, '/api/letters')).json()).toEqual({ count: 1 });
      const cabinCheck = await reqJson(h.app, '/api/cabin/letters', {
        method: 'POST',
        body: { password: '654321' },
      });
      expect(cabinCheck.status).toBe(200);
      expect(await cabinCheck.text()).toContain('不能被重置删除的信件');
    } finally {
      h.cleanup();
    }
  });

  it('implements all 7 admin endpoints with photo unlink, SSE deletes, export BOM/JSON, and hot-reloaded quiz/cabin', async () => {
    const h = createHarness();
    try {
      // Complete admin setup
      const begin = adminSetupBeginResponseSchema.parse(
        await (await reqJson(h.app, '/api/auth/setup/begin', { method: 'POST' })).json(),
      );
      const adminJar = new CookieJar();
      await reqJson(h.app, '/api/auth/setup/complete', {
        method: 'POST',
        jar: adminJar,
        body: {
          setupToken: begin.setupToken,
          password: 'AdminPassword!123',
          totpCode: generateTotpCode(begin.totpSecret, h.now()),
        },
      });

      // Visitor submits quiz (10/10) and uploads a photo ornament + letter
      const visitorJar = new CookieJar();
      const answers: Record<string, string> = {};
      for (const q of QUIZ_EXAMPLE.questions) answers[q.id] = q.answer;
      await reqJson(h.app, '/api/quiz/submit', {
        method: 'POST',
        jar: visitorJar,
        body: { answers },
      });

      const form = new FormData();
      form.set('type', 'photo');
      form.set('color', 'gold');
      form.set('theta', '0.3');
      form.set('height', '0.6');
      form.set('radius', '1.0');
      form.set('anonymous', 'false');
      form.set('name', '摄影师');
      form.set('photo', new File([new Uint8Array(VALID_PNG)], 'shot.png', { type: 'image/png' }));
      const uploadRes = await h.app.request('/api/ornaments', {
        method: 'POST',
        headers: { cookie: visitorJar.header() },
        body: form,
      });
      expect(uploadRes.status).toBe(201);
      const uploaded = (await uploadRes.json()) as { ornament: { id: string; photoUrl: string } };

      await reqJson(h.app, '/api/letters', {
        method: 'POST',
        jar: visitorJar,
        body: { text: '秘密信件内容', anonymous: false, name: '写信人' },
      });

      // Admin GET ornaments / letters
      const ornsRes = await reqJson(h.app, '/api/admin/ornaments', { jar: adminJar });
      const ornsData = adminOrnamentsResponseSchema.parse(await ornsRes.json());
      expect(ornsData.count).toBe(2);
      expect(ornsData.ornaments.find((o) => o.id === uploaded.ornament.id)?.photoUrl).toBe(
        uploaded.ornament.photoUrl,
      );

      const lettersRes = await reqJson(h.app, '/api/admin/letters', { jar: adminJar });
      const lettersText = await lettersRes.text();
      expect(lettersText).not.toContain('deviceHash');
      const lettersData = adminLettersResponseSchema.parse(JSON.parse(lettersText));
      expect(lettersData.count).toBe(1);
      expect(lettersData.letters[0]?.text).toBe('秘密信件内容');

      // Export JSON and CSV
      const jsonExport = adminExportJsonSchema.parse(
        await (await reqJson(h.app, '/api/admin/export?format=json', { jar: adminJar })).json(),
      );
      expect(jsonExport.ornaments.some((o) => o.photoUrl === uploaded.ornament.photoUrl)).toBe(
        true,
      );
      expect(jsonExport.letters[0]?.text).toBe('秘密信件内容');

      const csvRes = await reqJson(h.app, '/api/admin/export?format=csv', { jar: adminJar });
      expect(csvRes.headers.get('cache-control')).toBe('no-store');
      expect(csvRes.headers.get('content-disposition')).toContain('christmas-tree-export.csv');
      const csvBytes = new Uint8Array(await csvRes.arrayBuffer());
      expect(Array.from(csvBytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
      const csvText = new TextDecoder('utf-8', { ignoreBOM: true }).decode(csvBytes);
      expect(
        csvText.startsWith('\uFEFFkind,id,type,color,score,anonymous,name,text,createdAt\n'),
      ).toBe(true);
      expect(csvText).toContain('秘密信件内容');
      expect(csvText).toContain('摄影师');

      // Subscribe SSE to verify delete events (and zero letter content leak)
      const sseEvents: string[] = [];
      const unsubscribe = h.sseHub.subscribe({
        send(chunk) {
          sseEvents.push(chunk);
        },
        close() {},
      });

      // Delete photo ornament -> removes DB row + unlinks disk file + SSE broadcast
      expect(
        (
          await reqJson(h.app, `/api/admin/ornaments/${uploaded.ornament.id}`, {
            method: 'DELETE',
            jar: adminJar,
          })
        ).status,
      ).toBe(200);
      expect((await h.app.request(uploaded.ornament.photoUrl)).status).toBe(404);
      expect(sseEvents.some((e) => e.includes('event: ornament:deleted'))).toBe(true);

      // Delete letter -> SSE letter:deleted carries count only
      const letterId = lettersData.letters[0]?.id ?? '';
      expect(
        (
          await reqJson(h.app, `/api/admin/letters/${letterId}`, {
            method: 'DELETE',
            jar: adminJar,
          })
        ).status,
      ).toBe(200);
      const delEvent = sseEvents.find((e) => e.includes('event: letter:deleted')) ?? '';
      expect(delEvent).toContain('"count":0');
      expect(delEvent).not.toContain('秘密信件内容');
      unsubscribe();

      // Cabin password hot update + invalid rejection
      expect(
        adminCabinResponseSchema.parse(
          await (await reqJson(h.app, '/api/admin/cabin', { jar: adminJar })).json(),
        ),
      ).toEqual({ configured: true });
      expect(
        (
          await reqJson(h.app, '/api/admin/cabin', {
            method: 'PUT',
            jar: adminJar,
            body: { password: '12345' },
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await reqJson(h.app, '/api/admin/cabin', {
            method: 'PUT',
            jar: adminJar,
            body: { password: '246810' },
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await reqJson(h.app, '/api/cabin/letters', {
            method: 'POST',
            body: { password: '111111' },
          })
        ).status,
      ).toBe(401);
      expect(
        (
          await reqJson(h.app, '/api/cabin/letters', {
            method: 'POST',
            body: { password: '246810' },
          })
        ).status,
      ).toBe(200);

      // Quiz hot update + invalid payload leaves live quiz intact
      const curQuiz = adminQuizResponseSchema.parse(
        await (await reqJson(h.app, '/api/admin/quiz', { jar: adminJar })).json(),
      );
      expect(curQuiz.total).toBe(10);

      expect(
        (
          await reqJson(h.app, '/api/admin/quiz', {
            method: 'PUT',
            jar: adminJar,
            body: { questions: [] },
          })
        ).status,
      ).toBe(400);
      expect(
        (
          (await reqJson(h.app, '/api/admin/quiz', { jar: adminJar }).then((r) => r.json())) as {
            total: number;
          }
        ).total,
      ).toBe(10);

      const newQuiz = {
        passScore: 2,
        questions: [
          {
            id: 'n1',
            text: '新问题1',
            options: [
              { id: 'a', text: 'A' },
              { id: 'b', text: 'B' },
            ],
            answer: 'b',
          },
          {
            id: 'n2',
            text: '新问题2',
            options: [
              { id: 'c', text: 'C' },
              { id: 'd', text: 'D' },
            ],
            answer: 'c',
          },
          {
            id: 'n3',
            text: '新问题3',
            options: [
              { id: 'e', text: 'E' },
              { id: 'f', text: 'F' },
            ],
            answer: 'f',
          },
        ],
      };
      expect(
        (await reqJson(h.app, '/api/admin/quiz', { method: 'PUT', jar: adminJar, body: newQuiz }))
          .status,
      ).toBe(200);

      const pubQuiz = await (await reqJson(h.app, '/api/quiz')).json();
      expect(pubQuiz).toMatchObject({ total: 3, passScore: 2 });
      expect(JSON.stringify(pubQuiz)).not.toContain('"answer"');

      // New answers pass immediately & unlock ornament placement
      const v2Jar = new CookieJar();
      const subRes = await reqJson(h.app, '/api/quiz/submit', {
        method: 'POST',
        jar: v2Jar,
        body: { answers: { n1: 'b', n2: 'c', n3: 'f' } },
      });
      expect(await subRes.json()).toMatchObject({
        score: 3,
        total: 3,
        passed: true,
        maxHeight: 1.0,
      });
      expect(
        (
          await reqJson(h.app, '/api/ornaments', {
            method: 'POST',
            jar: v2Jar,
            body: { type: 'star', color: 'gold', theta: 0.2, height: 0.8 },
          })
        ).status,
      ).toBe(201);

      // Restart persistence check for updated quiz and cabin PIN (overriding env var)
      const reopened = h.reopen({ CABIN_PASSWORD_HASH: sha256Hex('999999') });
      try {
        expect(
          (
            await reqJson(reopened.app, '/api/cabin/letters', {
              method: 'POST',
              body: { password: '246810' },
            })
          ).status,
        ).toBe(200);
        expect(
          (
            await reqJson(reopened.app, '/api/cabin/letters', {
              method: 'POST',
              body: { password: '999999' },
            })
          ).status,
        ).toBe(401);
        expect(await (await reqJson(reopened.app, '/api/quiz')).json()).toMatchObject({
          total: 3,
          passScore: 2,
        });
      } finally {
        reopened.sseHub.closeAll();
        reopened.db.close();
      }
    } finally {
      h.cleanup();
    }
  });

  it('keeps setupToken valid after wrong TOTP, blocks brute-force, handles malformed passkey id, and purges expired sessions on login', async () => {
    const h = createHarness();
    try {
      const begin = adminSetupBeginResponseSchema.parse(
        await (await reqJson(h.app, '/api/auth/setup/begin', { method: 'POST' })).json(),
      );
      const validCode = generateTotpCode(begin.totpSecret, h.now());
      const wrongCode = validCode === '000000' ? '111111' : '000000';
      const masterPassword = 'SetupRetryPassword!2026';

      // Wrong TOTP fails with 400 but preserves setupToken for retry.
      const wrongRes = await reqJson(h.app, '/api/auth/setup/complete', {
        method: 'POST',
        body: { setupToken: begin.setupToken, password: masterPassword, totpCode: wrongCode },
      });
      expect(wrongRes.status).toBe(400);

      // Retrying with the exact same setupToken and correct TOTP succeeds.
      const adminJar = new CookieJar();
      const okRes = await reqJson(h.app, '/api/auth/setup/complete', {
        method: 'POST',
        jar: adminJar,
        body: { setupToken: begin.setupToken, password: masterPassword, totpCode: validCode },
      });
      expect(okRes.status).toBe(201);

      // Reusing the same setupToken after completion is rejected.
      const reuseRes = await reqJson(h.app, '/api/auth/setup/complete', {
        method: 'POST',
        body: { setupToken: begin.setupToken, password: masterPassword, totpCode: validCode },
      });
      expect(reuseRes.status).toBe(409);

      // Malformed percent-encoding in DELETE /api/auth/passkeys/:id returns 400 instead of 500.
      const badDelete = await reqJson(h.app, '/api/auth/passkeys/%E0%A4%A', {
        method: 'DELETE',
        jar: adminJar,
      });
      expect(badDelete.status).toBe(400);
      expect(await badDelete.json()).toMatchObject({ code: ERROR_CODES.BAD_REQUEST });

      // Seed expired and active sessions, then verify login purges only expired sessions.
      const adminStore = createAdminStore(h.db);
      const nowIso = new Date(h.now()).toISOString();
      const pastIso = new Date(h.now() - 60_000).toISOString();
      const futureIso = new Date(h.now() + 60 * 60_000).toISOString();
      adminStore.createSession({
        rawToken: 'expired-token-1',
        createdAt: pastIso,
        expiresAt: pastIso,
        userAgent: 'expired-agent',
      });
      adminStore.createSession({
        rawToken: 'expired-token-2',
        createdAt: pastIso,
        expiresAt: nowIso,
        userAgent: 'expired-agent-2',
      });
      adminStore.createSession({
        rawToken: 'active-token-keep',
        createdAt: nowIso,
        expiresAt: futureIso,
        userAgent: 'active-agent',
      });

      h.advance(31_000);
      const nextCode = generateTotpCode(begin.totpSecret, h.now());
      const loginRes = await reqJson(h.app, '/api/auth/login', {
        method: 'POST',
        body: { password: masterPassword, totpCode: nextCode },
      });
      expect(loginRes.status).toBe(200);

      expect(adminStore.purgeExpiredSessions(new Date(h.now()).toISOString())).toBe(0);
      expect(
        adminStore.findValidSession('active-token-keep', new Date(h.now()).toISOString()),
      ).not.toBeNull();
    } finally {
      h.cleanup();
    }
  });

  it('rate-limits repeated wrong TOTP guesses during setup/complete', async () => {
    const h = createHarness();
    try {
      const begin = adminSetupBeginResponseSchema.parse(
        await (await reqJson(h.app, '/api/auth/setup/begin', { method: 'POST' })).json(),
      );
      const validCode = generateTotpCode(begin.totpSecret, h.now());
      const wrongCode = validCode === '000000' ? '111111' : '000000';
      for (let i = 0; i < 5; i++) {
        const res = await reqJson(h.app, '/api/auth/setup/complete', {
          method: 'POST',
          body: {
            setupToken: begin.setupToken,
            password: 'StrongPassword!123',
            totpCode: wrongCode,
          },
        });
        expect(res.status).toBe(400);
      }
      const blocked = await reqJson(h.app, '/api/auth/setup/complete', {
        method: 'POST',
        body: {
          setupToken: begin.setupToken,
          password: 'StrongPassword!123',
          totpCode: validCode,
        },
      });
      expect(blocked.status).toBe(429);
    } finally {
      h.cleanup();
    }
  });
});
