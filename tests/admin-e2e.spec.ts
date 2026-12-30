import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { KEEP_TEST_SHOTS, createShotDir } from './helpers/shots.js';

const ROOT = process.cwd();
const SERVER_ENTRY = path.join(ROOT, 'apps', 'server', 'dist', 'index.js');
const WEB_DIST_DIR = path.join(ROOT, 'apps', 'web', 'dist');
const QUIZ_EXAMPLE_PATH = path.join(ROOT, 'config', 'quiz.example.json');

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
let t5ShotHandle: ReturnType<typeof createShotDir> | null = null;
let t6ShotHandle: ReturnType<typeof createShotDir> | null = null;
let t9ShotHandle: ReturnType<typeof createShotDir> | null = null;

test.beforeAll(async () => {
  shotHandle = createShotDir('v2-p3c');
  t5ShotHandle = KEEP_TEST_SHOTS ? createShotDir('v2-t5') : null;
  t6ShotHandle = KEEP_TEST_SHOTS ? createShotDir('v2-t6') : null;
  t9ShotHandle = KEEP_TEST_SHOTS ? createShotDir('v2-t9') : null;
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
  if (t5ShotHandle) {
    t5ShotHandle.cleanup();
    t5ShotHandle = null;
  }
  if (t6ShotHandle) {
    t6ShotHandle.cleanup();
    t6ShotHandle = null;
  }
  if (t9ShotHandle) {
    t9ShotHandle.cleanup();
    t9ShotHandle = null;
  }
});

test('admin one-step setup, cabin/quiz sync, photo delete, logout & WeChat password login', async ({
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
    await expect(page.locator('#setupPassword')).toBeVisible();
    await expect(page.locator('#setupConfirmPassword')).toBeVisible();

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

    // Weak 7-char password rejected
    await page.locator('#setupPassword').fill('1234567');
    await page.locator('#setupConfirmPassword').fill('1234567');
    await page.locator('#setupSubmitBtn').click();
    await expect(page.locator('#setupError')).toContainText('8 位');

    // Valid 8+ char password completes one-step setup and enters dashboard directly
    const adminPassword = 'WinterNightStrongPass!2026';
    await page.locator('#setupPassword').fill(adminPassword);
    await page.locator('#setupConfirmPassword').fill(adminPassword);
    await page.locator('#setupSubmitBtn').click();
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

    // Settings tab: verify T5 holiday preview & T6 weather preview + >=44px touch targets + screenshot
    await page.locator('#tabSettings').click();
    await expect(page.locator('#settingsPanel')).toBeVisible();
    await expect(page.locator('#adminHolidayPreview')).toBeVisible();
    await expect(page.locator('#adminWeatherPreview')).toBeVisible();
    const previewChecks = await page.evaluate(() => {
      const overflow = document.documentElement.scrollWidth - window.innerWidth;
      const ids = ['previewEveBtn', 'previewXmasBtn', 'previewNormalBtn'] as const;
      const items = ids.map((id) => {
        const el = document.getElementById(id) as HTMLAnchorElement | null;
        const r = el?.getBoundingClientRect();
        return {
          id,
          href: el?.getAttribute('href') ?? '',
          width: r?.width ?? 0,
          height: r?.height ?? 0,
        };
      });
      const weatherIds = [
        'previewWeatherAutoBtn',
        'previewWeather_snow',
        'previewWeather_calm',
        'previewWeather_breeze',
        'previewWeather_clear_cold',
        'previewWeather_overcast_snow',
      ] as const;
      const weatherItems = weatherIds.map((id) => {
        const el = document.getElementById(id) as HTMLAnchorElement | null;
        const r = el?.getBoundingClientRect();
        return {
          id,
          href: el?.getAttribute('href') ?? '',
          width: r?.width ?? 0,
          height: r?.height ?? 0,
        };
      });
      return { overflow, items, weatherItems };
    });
    expect(previewChecks.overflow).toBeLessThanOrEqual(1);
    for (const item of previewChecks.items) {
      expect(item.width).toBeGreaterThanOrEqual(43.9);
      expect(item.height).toBeGreaterThanOrEqual(43.9);
    }
    expect(previewChecks.items[0]?.href).toContain('simTime=');
    expect(previewChecks.items[0]?.href).toContain('12-24');
    expect(previewChecks.items[1]?.href).toContain('simTime=');
    expect(previewChecks.items[1]?.href).toContain('12-25');
    expect(previewChecks.items[2]?.href).toBe('/');

    for (const wItem of previewChecks.weatherItems) {
      expect(wItem.width).toBeGreaterThanOrEqual(43.9);
      expect(wItem.height).toBeGreaterThanOrEqual(43.9);
    }
    expect(previewChecks.weatherItems[0]?.href).toBe('/');
    expect(previewChecks.weatherItems[1]?.href).toBe('/?weather=snow');
    expect(previewChecks.weatherItems[2]?.href).toBe('/?weather=calm');
    expect(previewChecks.weatherItems[3]?.href).toBe('/?weather=breeze');
    expect(previewChecks.weatherItems[4]?.href).toBe('/?weather=clear_cold');
    expect(previewChecks.weatherItems[5]?.href).toBe('/?weather=overcast_snow');

    if (KEEP_TEST_SHOTS && t5ShotHandle) {
      await page.screenshot({
        path: path.join(t5ShotHandle.dir, 'admin-holiday-preview-360x640.png'),
        fullPage: false,
      });
    }
    if (KEEP_TEST_SHOTS && t6ShotHandle) {
      await page.waitForFunction(
        () => {
          const el = document.getElementById('adminWeatherPreview');
          return el !== null && Number.parseFloat(getComputedStyle(el).opacity) > 0.98;
        },
        { timeout: 10_000 },
      );
      await page.screenshot({
        path: path.join(t6ShotHandle.dir, 'admin-weather-preview-360x640.png'),
        fullPage: false,
      });
    }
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

    // WeChat UA context: passkey button must be hidden, wrong password fails, valid password logs in directly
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

      // Wrong password shows error
      await wcPage.locator('#loginPassword').fill('WrongPassword!999');
      await wcPage.locator('#loginSubmitBtn').click();
      await expect(wcPage.locator('#loginError')).toBeVisible();

      // Correct master password logs directly into dashboard
      await wcPage.locator('#loginPassword').fill(adminPassword);
      await wcPage.locator('#loginSubmitBtn').click();
      await expect(wcPage.locator('#adminDashboard')).toBeVisible();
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
    const adminPassword = 'PasskeyStrongPassword!2026';
    await page.locator('#setupPassword').fill(adminPassword);
    await page.locator('#setupConfirmPassword').fill(adminPassword);
    await page.locator('#setupSubmitBtn').click();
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

function buildTestWavBuffer(durationSec: number, sampleRate = 8000): Buffer {
  const numSamples = Math.round(durationSec * sampleRate);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 4500);
    buf.writeInt16LE(sample, 44 + i * 2);
  }
  return buf;
}

test('T9 admin voice capsule upload validation, preview stream, mode toggle, and cleanup', async ({
  browser,
}) => {
  const voiceServer = await startV2Server();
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
  let allowExpected400 = false;
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const txt = msg.text();
    if (allowExpected400 && txt.includes('400 (Bad Request)')) return;
    consoleErrors.push(txt);
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('request', (req) => {
    const url = req.url();
    if (
      !url.startsWith(voiceServer.baseUrl) &&
      !url.startsWith('data:') &&
      !url.startsWith('blob:')
    ) {
      externalRequests.push(url);
    }
  });

  try {
    await page.goto(`${voiceServer.baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#setupPanel')).toBeVisible();
    const adminPassword = 'VoiceAdminStrongPass!2026';
    await page.locator('#setupPassword').fill(adminPassword);
    await page.locator('#setupConfirmPassword').fill(adminPassword);
    await page.locator('#setupSubmitBtn').click();
    await expect(page.locator('#adminDashboard')).toBeVisible();

    await page.locator('#tabVoice').click();
    await expect(page.locator('#voicePanel')).toBeVisible();

    // 1. Reject >30s real WAV on server with clear error
    allowExpected400 = true;
    await page.locator('#adminVoiceFileInput').setInputFiles({
      name: 'too-long.wav',
      mimeType: 'audio/wav',
      buffer: buildTestWavBuffer(31.0),
    });
    await expect(page.locator('#adminVoiceErr')).toBeVisible();
    await expect(page.locator('#adminVoiceErr')).toContainText('30 秒');
    allowExpected400 = false;
    await expect(page.locator('#adminVoiceManageCard')).toHaveCount(0);

    // 2. Upload valid 1.5s WAV
    await page.locator('#adminVoiceTitleInput').fill('雪夜语音胶囊');
    await page.locator('#adminVoiceFileInput').setInputFiles({
      name: 'greeting.wav',
      mimeType: 'audio/wav',
      buffer: buildTestWavBuffer(1.5),
    });
    await expect(page.locator('#adminVoiceManageCard')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#adminVoiceAudio')).toBeVisible();

    // Verify admin preview stream supports 200 and Range 206
    const streamProbe = await page.evaluate(async () => {
      const fullRes = await fetch('/api/admin/voice/stream', { credentials: 'same-origin' });
      const rangeRes = await fetch('/api/admin/voice/stream', {
        credentials: 'same-origin',
        headers: { Range: 'bytes=0-15' },
      });
      return {
        fullStatus: fullRes.status,
        rangeStatus: rangeRes.status,
        acceptRanges: fullRes.headers.get('accept-ranges'),
        cacheControl: fullRes.headers.get('cache-control'),
        contentRange: rangeRes.headers.get('content-range'),
      };
    });
    expect(streamProbe.fullStatus).toBe(200);
    expect(streamProbe.rangeStatus).toBe(206);
    expect(streamProbe.acceptRanges).toBe('bytes');
    expect(streamProbe.cacheControl).toContain('no-store');
    expect(streamProbe.contentRange).toMatch(/^bytes 0-15\/\d+$/);

    // 3. Toggle trigger mode (after_letter -> always -> after_letter) and enabled switch
    await expect(page.locator('#adminVoiceTriggerSelect')).toHaveAttribute(
      'data-value',
      'after_letter',
    );
    await page.locator('#adminVoiceTriggerSelect button[data-trigger="always"]').click();
    await expect(page.locator('#adminVoiceTriggerSelect')).toHaveAttribute('data-value', 'always');

    await page.locator('#adminVoiceEnabledToggle').click();
    await expect(page.locator('#adminVoiceEnabledToggle')).toHaveAttribute('aria-checked', 'false');
    await page.locator('#adminVoiceEnabledToggle').click();
    await expect(page.locator('#adminVoiceEnabledToggle')).toHaveAttribute('aria-checked', 'true');

    await page.locator('#adminVoiceTriggerSelect button[data-trigger="after_letter"]').click();
    await expect(page.locator('#adminVoiceTriggerSelect')).toHaveAttribute(
      'data-value',
      'after_letter',
    );

    // Mobile 360x640 layout check: zero horizontal overflow, >=44x44 touch targets, >=16px inputs
    const mobileAudit = await page.evaluate(() => {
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
      const titleInput = document.getElementById('adminVoiceTitleInput');
      const inputFontSize = titleInput
        ? Number.parseFloat(getComputedStyle(titleInput).fontSize)
        : 0;
      return { overflow, smallButtons, inputFontSize };
    });
    expect(mobileAudit.overflow).toBeLessThanOrEqual(1);
    expect(mobileAudit.smallButtons).toEqual([]);
    expect(mobileAudit.inputFontSize).toBeGreaterThanOrEqual(16);

    if (KEEP_TEST_SHOTS && t9ShotHandle) {
      await page.screenshot({
        path: path.join(t9ShotHandle.dir, 'admin-voice-360x640.png'),
        fullPage: true,
      });
    }

    // 4. Delete voice capsule and verify stream & admin preview both return 404
    await page.locator('#adminVoiceDeleteBtn').click();
    await page.locator('#adminVoiceConfirmDeleteBtn').click();
    await expect(page.locator('#adminVoiceManageCard')).toHaveCount(0);

    const adminAfterDel = await context.request.get(
      `${voiceServer.baseUrl}/api/admin/voice/stream`,
    );
    const publicAfterDel = await context.request.get(`${voiceServer.baseUrl}/api/voice/stream`);
    expect(adminAfterDel.status()).toBe(404);
    expect(publicAfterDel.status()).toBe(404);

    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
    await voiceServer.stop();
  }
});

test('T11 admin annual gingerbread create, update, toggle, delete, 4-tab invariant & 360x640 mobile layout', async ({
  browser,
}) => {
  const gbServer = await startV2Server();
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
    if (!url.startsWith(gbServer.baseUrl) && !url.startsWith('data:') && !url.startsWith('blob:')) {
      externalRequests.push(url);
    }
  });

  try {
    await page.goto(`${gbServer.baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#setupPanel')).toBeVisible();
    const adminPassword = 'GingerAdminPass!2026';
    await page.locator('#setupPassword').fill(adminPassword);
    await page.locator('#setupConfirmPassword').fill(adminPassword);
    await page.locator('#setupSubmitBtn').click();
    await expect(page.locator('#adminDashboard')).toBeVisible();

    // Admin dashboard remains strictly 4 tabs
    await expect(page.locator('.tabs .tab')).toHaveCount(4);

    await page.locator('#tabSettings').click();
    await expect(page.locator('#adminGingerbreadCard')).toBeVisible();

    // 1. Create 2026 annual gingerbread
    await page.locator('#adminGingerbreadYearInput').fill('2026');
    await page.locator('#adminGingerbreadNameInput').fill('小姜糖');
    await page.locator('#adminGingerbreadScarfSeg button[data-scarf="gold"]').click();
    await expect(page.locator('#adminGingerbreadScarfSeg')).toHaveAttribute('data-value', 'gold');
    await page.locator('#adminGingerbreadBlessingInput').fill('今年辛苦了，喝杯热的早点休息。');
    await page.locator('#adminGingerbreadSaveBtn').click();

    await expect(page.locator('#adminGingerbreadMsg')).toContainText('2026 年年度姜饼人已保存');
    const row2026 = page.locator('#adminGingerbreadList [data-gb-year="2026"]');
    await expect(row2026).toBeVisible();
    await expect(row2026).toContainText('小姜糖');

    // 2. Mobile 360x640 layout check: zero overflow, >=44x44 buttons, >=16px inputs
    const mobileAudit = await page.evaluate(() => {
      const overflow = document.documentElement.scrollWidth - window.innerWidth;
      const card = document.getElementById('adminGingerbreadCard');
      const smallButtons: string[] = [];
      for (const el of card?.querySelectorAll('button') ?? []) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.width < 43.9 || r.height < 43.9) {
          smallButtons.push(
            `${el.id || el.textContent?.trim()}: ${r.width.toFixed(1)}x${r.height.toFixed(1)}`,
          );
        }
      }
      const smallInputs: string[] = [];
      for (const el of card?.querySelectorAll('input, textarea') ?? []) {
        const fs = Number.parseFloat(getComputedStyle(el).fontSize);
        if (fs < 15.9) smallInputs.push(`${el.id}: ${fs}px`);
      }
      return { overflow, smallButtons, smallInputs };
    });
    expect(mobileAudit.overflow).toBeLessThanOrEqual(1);
    expect(mobileAudit.smallButtons).toEqual([]);
    expect(mobileAudit.smallInputs).toEqual([]);

    // 3. Edit + toggle enabled off/on + save update
    await row2026.locator('button', { hasText: '编辑' }).click();
    await page.locator('#adminGingerbreadNameInput').fill('暖冬小肉桂');
    await page.locator('#adminGingerbreadScarfSeg button[data-scarf="crimson"]').click();
    await page.locator('#adminGingerbreadEnabledToggle').click();
    await expect(page.locator('#adminGingerbreadEnabledToggle')).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await page.locator('#adminGingerbreadEnabledToggle').click();
    await expect(page.locator('#adminGingerbreadEnabledToggle')).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.locator('#adminGingerbreadSaveBtn').click();
    await expect(row2026).toContainText('暖冬小肉桂');

    // Verify persistence via GET /api/admin/gingerbread
    const apiCheck = await page.evaluate(async () => {
      const res = await fetch('/api/admin/gingerbread', { credentials: 'same-origin' });
      return (await res.json()) as {
        items: Array<{ year: number; name: string; scarfColor: string; enabled: boolean }>;
      };
    });
    expect(apiCheck.items).toHaveLength(1);
    expect(apiCheck.items[0]).toMatchObject({
      year: 2026,
      name: '暖冬小肉桂',
      scarfColor: 'crimson',
      enabled: true,
    });

    // 4. Delete 2026 annual gingerbread
    await row2026.locator('button[aria-label="删除 2026 年姜饼人"]').click();
    await expect(page.locator('#adminGingerbreadList')).toHaveCount(0);
    await expect(page.locator('#adminGingerbreadMsg')).toContainText('已删除 2026');

    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
    await gbServer.stop();
  }
});
