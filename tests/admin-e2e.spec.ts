import { type ChildProcess, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createShotDir } from './helpers/shots.js';

const ROOT = process.cwd();
const SERVER_ENTRY = path.join(ROOT, 'apps', 'server', 'dist', 'index.js');
const WEB_DIST_DIR = path.join(ROOT, 'apps', 'web', 'dist');
const QUIZ_EXAMPLE_PATH = path.join(ROOT, 'config', 'quiz.example.json');

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function decodeBase32(input: string): Buffer {
  const clean = input.replace(/=+$/g, '').replace(/\s+/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 0xff);
    }
  }
  return Buffer.from(out);
}

function generateTotp(secretBase32: string, timestampMs = Date.now()): string {
  const step = Math.floor(timestampMs / 30_000);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const key = decodeBase32(secretBase32);
  const digest = crypto.createHmac('sha1', key).update(counter).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  const bin =
    (((digest[offset] ?? 0) & 0x7f) << 24) |
    (((digest[offset + 1] ?? 0) & 0xff) << 16) |
    (((digest[offset + 2] ?? 0) & 0xff) << 8) |
    ((digest[offset + 3] ?? 0) & 0xff);
  return String(bin % 1_000_000).padStart(6, '0');
}

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

interface StartedServer {
  readonly baseUrl: string;
  readonly stop: () => Promise<void>;
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close(() => reject(new Error('Could not determine free port')));
        return;
      }
      const { port } = addr;
      server.close(() => resolve(port));
    });
  });
}

async function startV2Server(options: { hostName?: string } = {}): Promise<StartedServer> {
  const hostName = options.hostName ?? '127.0.0.1';
  const port = await getFreePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-v2-admin-e2e-'));
  const proc: ChildProcess = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      NODE_ENV: 'production',
      DATA_DIR: dataDir,
      WEB_DIST_DIR,
      QUIZ_FILE: QUIZ_EXAMPLE_PATH,
      RP_ID: hostName,
      RP_ORIGIN: `http://${hostName}:${port}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let errLog = '';
  proc.stderr?.on('data', (chunk: Buffer) => {
    errLog += chunk.toString();
    if (errLog.length > 4000) errLog = errLog.slice(-4000);
  });

  const baseUrl = `http://${hostName}:${port}`;
  const deadline = Date.now() + 15_000;
  let ready = false;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (res.ok) {
        ready = true;
        break;
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 100));
  }

  if (!ready) {
    proc.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
    throw new Error(`v2 server failed to start: ${errLog}`);
  }

  return {
    baseUrl,
    async stop() {
      if (!proc.killed) {
        proc.kill();
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 1500);
          proc.once('exit', () => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

let server: StartedServer | null = null;
let shotHandle: ReturnType<typeof createShotDir> | null = null;

test.beforeAll(async () => {
  shotHandle = createShotDir('v2-p3c');
  server = await startV2Server();
});

test.afterAll(async () => {
  if (server) {
    await server.stop();
    server = null;
  }
  if (shotHandle) {
    shotHandle.cleanup();
    shotHandle = null;
  }
});

test('admin setup, QR canvas, cabin/quiz sync, photo delete, logout, WeChat login & recovery code', async ({
  browser,
}) => {
  const active = server;
  if (!active || !shotHandle) throw new Error('Server or shot dir missing');

  // Seed 1 visitor letter + 1 photo ornament via public APIs (cookie jar via browser context)
  const seedCtx = await browser.newContext();
  const seedPage = await seedCtx.newPage();
  const quizCfg = JSON.parse(fs.readFileSync(QUIZ_EXAMPLE_PATH, 'utf8')) as {
    questions: { id: string; answer: string }[];
  };
  const answers: Record<string, string> = {};
  for (const q of quizCfg.questions) answers[q.id] = q.answer;

  await seedPage.goto(`${active.baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
  const seeded = await seedPage.evaluate(
    async ({ answersMap, pngBase64 }) => {
      const letterRes = await fetch('/api/letters', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: '圣诞快乐！这是给树主人的秘密来信。',
          anonymous: false,
          name: '小红',
        }),
      });
      if (!letterRes.ok) throw new Error(`letter failed: ${letterRes.status}`);

      const quizRes = await fetch('/api/quiz/submit', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers: answersMap }),
      });
      if (!quizRes.ok) throw new Error(`quiz failed: ${quizRes.status}`);

      const raw = atob(pngBase64);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const form = new FormData();
      form.append('type', 'photo');
      form.append('color', 'gold');
      form.append('theta', '1.2');
      form.append('height', '0.5');
      form.append('radius', '1.05');
      form.append('anonymous', 'false');
      form.append('name', '测试相框');
      form.append('photo', new Blob([bytes], { type: 'image/png' }), 'test.png');
      const ornRes = await fetch('/api/ornaments', {
        method: 'POST',
        credentials: 'same-origin',
        body: form,
      });
      if (!ornRes.ok) throw new Error(`ornament failed: ${ornRes.status}`);
      const ornJson = (await ornRes.json()) as {
        ornament: { id: string; photoUrl: string };
      };
      const photoRes = await fetch(ornJson.ornament.photoUrl);
      return {
        ornamentId: ornJson.ornament.id,
        photoUrl: ornJson.ornament.photoUrl,
        photoStatus: photoRes.status,
      };
    },
    { answersMap: answers, pngBase64: TINY_PNG_BASE64 },
  );
  expect(seeded.photoStatus).toBe(200);
  await seedCtx.close();

  // Mobile 360x640 admin walkthrough
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalRequests: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('request', (req) => {
    const url = req.url();
    if (!url.startsWith(active.baseUrl) && !url.startsWith('data:') && !url.startsWith('blob:')) {
      externalRequests.push(url);
    }
  });

  try {
    await page.goto(`${active.baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#setupPanel')).toBeVisible();
    await expect(page.locator('#setupSecret')).toBeVisible();

    // Check QR canvas is rendered & non-empty
    const qrCheck = await page.evaluate(() => {
      const canvas = document.querySelector('.qr-canvas') as HTMLCanvasElement | null;
      if (!canvas) return { ok: false, width: 0, height: 0, darkPixels: 0 };
      const ctx = canvas.getContext('2d');
      if (!ctx) return { ok: false, width: canvas.width, height: canvas.height, darkPixels: 0 };
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let darkPixels = 0;
      for (let i = 0; i < data.length; i += 4) {
        if ((data[i] ?? 255) < 80) darkPixels += 1;
      }
      return { ok: darkPixels > 50, width: canvas.width, height: canvas.height, darkPixels };
    });
    expect(qrCheck.ok).toBe(true);

    // Check mobile layout overflow, >=44px controls, >=16px inputs
    const layoutCheck = await page.evaluate(() => {
      const overflow = document.documentElement.scrollWidth - window.innerWidth;
      const smallButtons: string[] = [];
      for (const el of document.querySelectorAll('button, a.btn')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.width < 43.9 || r.height < 43.9) {
          smallButtons.push(
            `${el.id || el.textContent?.trim()}: ${r.width.toFixed(1)}x${r.height.toFixed(1)}`,
          );
        }
      }
      const smallInputs: string[] = [];
      for (const el of document.querySelectorAll(
        'input[type="text"], input[type="password"], input[type="number"], textarea',
      )) {
        const fs = Number.parseFloat(getComputedStyle(el).fontSize);
        if (fs < 15.9) smallInputs.push(`${el.id}: ${fs}px`);
      }
      return { overflow, smallButtons, smallInputs };
    });
    expect(layoutCheck.overflow).toBeLessThanOrEqual(1);
    expect(layoutCheck.smallButtons).toEqual([]);
    expect(layoutCheck.smallInputs).toEqual([]);

    await page.screenshot({
      path: path.join(shotHandle.dir, 'admin-setup-360x640.png'),
      fullPage: true,
    });

    // Weak password rejected
    const secret = (await page.locator('#setupSecret').textContent())?.trim() ?? '';
    await page.locator('#setupPassword').fill('short');
    await page.locator('#setupConfirmPassword').fill('short');
    await page.locator('#setupTotp').fill(generateTotp(secret));
    await page.locator('#setupSubmitBtn').click();
    await expect(page.locator('#setupError')).toContainText('10 位');

    // Valid setup completes & displays 8 recovery codes
    const adminPassword = 'WinterNightStrongPass!2026';
    await page.locator('#setupPassword').fill(adminPassword);
    await page.locator('#setupConfirmPassword').fill(adminPassword);
    await page.locator('#setupTotp').fill(generateTotp(secret));
    await page.locator('#setupSubmitBtn').click();
    await expect(page.locator('#recoveryPanel')).toBeVisible();
    const recoveryCodes = await page.locator('#recoveryCodes .recovery-code').allTextContents();
    expect(recoveryCodes).toHaveLength(8);

    await page.locator('#recoverySavedCheck').check();
    await page.locator('#enterDashboardBtn').click();
    await expect(page.locator('#adminDashboard')).toBeVisible();

    // Ornaments tab: verify photo thumbnail loaded cleanly
    const thumbLocator = page.locator('.orn-photo-thumb');
    await expect(thumbLocator).toBeVisible();
    const thumbOk = await thumbLocator.evaluate(async (img: HTMLImageElement) => {
      if (!img.complete) {
        await new Promise((resolve) => {
          img.addEventListener('load', resolve, { once: true });
          img.addEventListener('error', resolve, { once: true });
        });
      }
      return img.naturalWidth > 0;
    });
    expect(thumbOk).toBe(true);
    await page.screenshot({
      path: path.join(shotHandle.dir, 'admin-ornaments-360x640.png'),
      fullPage: true,
    });

    // Settings tab: screenshot + update cabin PIN (654321) + custom 3-question quiz
    await page.locator('#tabSettings').click();
    await expect(page.locator('#settingsPanel')).toBeVisible();
    await page.screenshot({
      path: path.join(shotHandle.dir, 'admin-settings-360x640.png'),
      fullPage: true,
      clip: { x: 0, y: 0, width: 360, height: 920 },
    });

    await page.locator('#cabinPinSettingInput').fill('654321');
    await page.locator('#saveCabinPinBtn').click();
    await expect(page.locator('#cabinSettingMsg')).toContainText('已更新');

    const customQuiz = {
      passScore: 2,
      questions: [
        {
          id: 'c1',
          text: '自定义问题 1',
          options: [
            { id: 'a', text: '选项 A1' },
            { id: 'b', text: '选项 B1' },
          ],
          answer: 'a',
        },
        {
          id: 'c2',
          text: '自定义问题 2',
          options: [
            { id: 'a', text: '选项 A2' },
            { id: 'b', text: '选项 B2' },
          ],
          answer: 'b',
        },
        {
          id: 'c3',
          text: '自定义问题 3',
          options: [
            { id: 'a', text: '选项 A3' },
            { id: 'b', text: '选项 B3' },
          ],
          answer: 'a',
        },
      ],
    };
    await page.locator('.quiz-json summary').click();
    await page.locator('#quizJsonInput').fill(JSON.stringify(customQuiz));
    await page.locator('.quiz-json-actions button', { hasText: '导入到编辑器' }).click();
    await page.locator('#saveQuizBtn').click();
    await expect(page.locator('#quizSettingMsg')).toContainText('共 3 题');

    // Verify cabin PIN 654321 reads letter & /api/quiz reflects 3 questions without answer leak
    const syncVerify = await page.evaluate(async () => {
      const cabinRes = await fetch('/api/cabin/letters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: '654321' }),
      });
      const cabinJson = (await cabinRes.json()) as { letters: { text: string }[] };
      const quizRes = await fetch('/api/quiz');
      const quizJson = (await quizRes.json()) as {
        total: number;
        questions: Record<string, unknown>[];
      };
      return {
        cabinStatus: cabinRes.status,
        hasSeedLetter: cabinJson.letters.some((l) => l.text.includes('秘密来信')),
        quizTotal: quizJson.total,
        hasAnswerLeak: quizJson.questions.some((q) => 'answer' in q),
      };
    });
    expect(syncVerify.cabinStatus).toBe(200);
    expect(syncVerify.hasSeedLetter).toBe(true);
    expect(syncVerify.quizTotal).toBe(3);
    expect(syncVerify.hasAnswerLeak).toBe(false);

    // Delete photo ornament and confirm disk photo now returns 404
    await page.locator('#tabOrnaments').click();
    const targetCard = page.locator(`[data-ornament-id="${seeded.ornamentId}"]`);
    await targetCard.locator('button', { hasText: '删除' }).click();
    await targetCard.locator('button', { hasText: '确认删除' }).click();
    await expect(targetCard).toHaveCount(0);

    const deletedPhotoRes = await fetch(`${active.baseUrl}${seeded.photoUrl}`);
    expect(deletedPhotoRes.status).toBe(404);

    // Logout -> reload -> capture login screenshot
    await page.locator('#adminLogoutBtn').click();
    await expect(page.locator('#loginPanel')).toBeVisible();
    await page.screenshot({
      path: path.join(shotHandle.dir, 'admin-login-360x640.png'),
      fullPage: true,
    });

    // Confirm no external requests / console errors / page errors on mobile admin flow
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);

    // WeChat UA context: passkey button must be hidden, recovery code works ONCE then fails
    const wechatCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 MicroMessenger/8.0.49',
    });
    const wcPage = await wechatCtx.newPage();
    try {
      await wcPage.goto(`${active.baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
      await expect(wcPage.locator('#loginPanel')).toBeVisible();
      await expect(wcPage.locator('#passkeyLoginBtn')).toHaveCount(0);

      const oneTimeCode = recoveryCodes[0]?.trim() ?? '';
      expect(oneTimeCode.length).toBeGreaterThanOrEqual(6);
      await wcPage.locator('#modeRecoveryBtn').click();
      await wcPage.locator('#loginPassword').fill(adminPassword);
      await wcPage.locator('#loginRecovery').fill(oneTimeCode);
      await expect(wcPage.locator('#loginRecovery')).toHaveValue(oneTimeCode);
      await wcPage.locator('#loginSubmitBtn').click();
      await expect(wcPage.locator('#adminDashboard')).toBeVisible();

      // Log out and confirm the same recovery code cannot be reused
      await wcPage.locator('#adminLogoutBtn').click();
      await expect(wcPage.locator('#loginPanel')).toBeVisible();
      await wcPage.locator('#modeRecoveryBtn').click();
      await wcPage.locator('#loginPassword').fill(adminPassword);
      await wcPage.locator('#loginRecovery').fill(oneTimeCode);
      await wcPage.locator('#loginSubmitBtn').click();
      await expect(wcPage.locator('#loginError')).toBeVisible();
    } finally {
      await wechatCtx.close();
    }
  } finally {
    await context.close();
  }
});

test('admin Passkey virtual authenticator register, passwordless login, and unbind', async ({
  browser,
}) => {
  const passkeyServer = await startV2Server({ hostName: 'localhost' });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalRequests: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('request', (req) => {
    const url = req.url();
    if (
      !url.startsWith(passkeyServer.baseUrl) &&
      !url.startsWith('data:') &&
      !url.startsWith('blob:')
    ) {
      externalRequests.push(url);
    }
  });

  try {
    const cdp = await context.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
      },
    });

    await page.goto(`${passkeyServer.baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#setupPanel')).toBeVisible();
    const secret = (await page.locator('#setupSecret').textContent())?.trim() ?? '';
    const adminPassword = 'PasskeyStrongPassword!2026';
    await page.locator('#setupPassword').fill(adminPassword);
    await page.locator('#setupConfirmPassword').fill(adminPassword);
    await page.locator('#setupTotp').fill(generateTotp(secret));
    await page.locator('#setupSubmitBtn').click();

    await expect(page.locator('#recoveryPanel')).toBeVisible();
    await page.locator('#recoverySavedCheck').check();
    await page.locator('#enterDashboardBtn').click();
    await expect(page.locator('#adminDashboard')).toBeVisible();

    // 1. Register virtual Passkey
    await page.locator('#tabSettings').click();
    await expect(page.locator('#passkeyCard')).toBeVisible();
    await page.locator('#passkeyLabelInput').fill('E2E 虚拟设备');
    await page.locator('#registerPasskeyBtn').click();
    await expect(page.locator('#passkeyCard output')).toContainText('通行密钥已绑定');
    await expect(page.locator('#passkeyCard .passkey-name')).toContainText('E2E 虚拟设备');
    await expect(page.locator('#passkeyCard .status-badge')).toContainText('已绑定 1 台');

    // 2. Log out and sign back in passwordlessly with Passkey
    await page.locator('#adminLogoutBtn').click();
    await expect(page.locator('#loginPanel')).toBeVisible();
    await expect(page.locator('#passkeyLoginBtn')).toBeVisible();
    await page.locator('#passkeyLoginBtn').click();
    await expect(page.locator('#adminDashboard')).toBeVisible();

    // 3. Unbind Passkey and verify login button disappears after logout
    await page.locator('#tabSettings').click();
    await page.locator('#passkeyCard .passkey-row button', { hasText: '解绑' }).click();
    await expect(page.locator('#passkeyCard .status-badge')).toContainText('已绑定 0 台');
    await page.locator('#adminLogoutBtn').click();
    await expect(page.locator('#loginPanel')).toBeVisible();
    await expect(page.locator('#passkeyLoginBtn')).toHaveCount(0);

    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
    await passkeyServer.stop();
  }
});
