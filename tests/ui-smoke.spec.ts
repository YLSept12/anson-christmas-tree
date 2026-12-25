import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const ROOT = process.cwd();
const SHOTS_DIR = path.join(ROOT, 'test-shots', 'v2-p3b');
const SERVER_ENTRY = path.join(ROOT, 'apps', 'server', 'dist', 'index.js');
const WEB_DIST_DIR = path.join(ROOT, 'apps', 'web', 'dist');
const QUIZ_EXAMPLE_PATH = path.join(ROOT, 'config', 'quiz.example.json');

interface StartedServer {
  readonly baseUrl: string;
  readonly stop: () => Promise<void>;
}

interface QuizExampleConfig {
  readonly questions: readonly {
    readonly id: string;
    readonly options: readonly { readonly id: string; readonly text: string }[];
    readonly answer: string;
  }[];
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

async function startV2Server(): Promise<StartedServer> {
  const port = await getFreePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-v2-ui-smoke-'));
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
      RP_ID: '127.0.0.1',
      RP_ORIGIN: `http://127.0.0.1:${port}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let errLog = '';
  proc.stderr?.on('data', (chunk: Buffer) => {
    errLog += chunk.toString();
    if (errLog.length > 4000) errLog = errLog.slice(-4000);
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 15_000;
  let ready = false;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) {
        ready = true;
        break;
      }
    } catch {
      // retry until server listens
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

// 1x1 cream PNG encoded in base64 (valid PNG magic bytes for photo upload test)
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function waitSceneReady(page: import('@playwright/test').Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const w = window as unknown as {
        __xtree?: { scene?: { ready?: boolean } | null };
      };
      return w.__xtree?.scene?.ready === true;
    },
    { timeout: 45_000 },
  );
}

async function lockHeroAngle(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const w = window as unknown as {
          __xtree?: {
            scene?: {
              setAutoRotate: (on: boolean) => void;
              getDebugSnapshot: () => unknown;
            };
          };
        };
        w.__xtree?.scene?.setAutoRotate(false);
        let frames = 0;
        const step = () => {
          frames += 1;
          if (frames >= 6) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
  );
}

let server: StartedServer | null = null;

test.beforeAll(async () => {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  server = await startV2Server();
});

test.afterAll(async () => {
  if (server) {
    await server.stop();
    server = null;
  }
});

const VIEWPORTS = [
  { width: 360, height: 640, isMobile: true, shot: 'hud-360x640.png' },
  { width: 390, height: 844, isMobile: true, shot: 'hud-390x844.png' },
  { width: 430, height: 932, isMobile: true, shot: null },
  { width: 1280, height: 800, isMobile: false, shot: 'hud-1280x800.png' },
] as const;

for (const vp of VIEWPORTS) {
  test(`UI layout, touch targets, and stability (${vp.width}x${vp.height})`, async ({
    browser,
  }) => {
    const active = server;
    if (!active) throw new Error('Server missing');

    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: 1,
      isMobile: vp.isMobile,
      hasTouch: vp.isMobile,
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
      await page.goto(active.baseUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      const btnBefore = await page.locator('#enterBtn').boundingBox();
      expect(btnBefore).not.toBeNull();

      await waitSceneReady(page);
      const btnAfter = await page.locator('#enterBtn').boundingBox();
      expect(btnAfter).not.toBeNull();

      // Entry button must not shift when loading indicator fades (Δ <= 1px)
      if (btnBefore && btnAfter) {
        expect(Math.abs(btnAfter.y - btnBefore.y)).toBeLessThanOrEqual(1);
        expect(Math.abs(btnAfter.x - btnBefore.x)).toBeLessThanOrEqual(1);
      }

      await page.locator('#enterBtn').click();
      await expect(page.locator('#topbar')).toBeVisible();
      await expect(page.locator('#actionBar')).toBeVisible();

      // No horizontal overflow
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);

      // Every visible interactive HUD control >= 44x44 CSS px
      const undersized = await page.evaluate(() => {
        const selectors = ['#topbar button', '#statusbar button', '#actionBar button', '#mascot'];
        const bad: string[] = [];
        for (const sel of selectors) {
          for (const el of document.querySelectorAll(sel)) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            if (r.width < 43.9 || r.height < 43.9) {
              bad.push(`${el.id || sel}: ${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
            }
          }
        }
        return bad;
      });
      expect(undersized).toEqual([]);

      await lockHeroAngle(page);
      if (vp.shot) {
        await page.screenshot({ path: path.join(SHOTS_DIR, vp.shot), fullPage: false });
      }

      expect(externalRequests).toEqual([]);
      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });
}

async function openSseCollector(baseUrl: string): Promise<{
  readonly events: { type: string; count?: number; ornamentId?: string }[];
  readonly close: () => void;
}> {
  const controller = new AbortController();
  const events: { type: string; count?: number; ornamentId?: string }[] = [];
  const res = await fetch(`${baseUrl}/api/events`, {
    headers: { Accept: 'text/event-stream' },
    signal: controller.signal,
  });
  if (!res.ok || !res.body) {
    throw new Error(`SSE connect failed: ${res.status}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let currentEvent = '';
  void (async () => {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (line.startsWith('event:')) {
            currentEvent = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            try {
              const parsed = JSON.parse(line.slice(5).trim()) as {
                type?: string;
                count?: number;
                ornament?: { id?: string };
              };
              events.push({
                type: parsed.type ?? currentEvent,
                ...(parsed.count !== undefined ? { count: parsed.count } : {}),
                ...(parsed.ornament?.id ? { ornamentId: parsed.ornament.id } : {}),
              });
            } catch {
              // ignore heartbeat/comment lines
            }
          }
        }
      }
    } catch {
      // aborted on cleanup
    }
  })();
  return {
    events,
    close: () => controller.abort(),
  };
}

test('360x640 arrange drawer, cabin PinPad, letter input, quiz->decorate->photo->SSE flow', async ({
  browser,
}) => {
  const active = server;
  if (!active) throw new Error('Server missing');

  const quizCfg = JSON.parse(fs.readFileSync(QUIZ_EXAMPLE_PATH, 'utf8')) as QuizExampleConfig;
  const contextA = await browser.newContext({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  const page = await contextA.newPage();
  const sse = await openSseCollector(active.baseUrl);

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  try {
    await page.goto(active.baseUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await waitSceneReady(page);

    await page.locator('#enterBtn').click();
    await expect(page.locator('#ornamentCount')).toHaveText('1');

    // 1. Arrange drawer: single-screen fit on 360x640 + >=44px controls
    await page.locator('#arrangeBtn').click();
    await expect(page.locator('#arrangePanel')).toBeVisible();
    await page.waitForFunction(() => {
      const el = document.getElementById('arrangePanel');
      return el !== null && Number.parseFloat(getComputedStyle(el).opacity) >= 0.99;
    });
    const arrangeCheck = await page.evaluate(() => {
      const panel = document.getElementById('arrangePanel');
      if (!panel) return { noScroll: false, bad: ['missing panel'], opacity: 0 };
      const bad: string[] = [];
      for (const btn of panel.querySelectorAll('button')) {
        const r = btn.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.width < 43.9 || r.height < 43.9) {
          bad.push(
            `${btn.id || btn.textContent?.trim()}: ${r.width.toFixed(1)}x${r.height.toFixed(1)}`,
          );
        }
      }
      return {
        noScroll: panel.scrollHeight <= panel.clientHeight + 2,
        bad,
        opacity: Number.parseFloat(getComputedStyle(panel).opacity),
      };
    });
    expect(arrangeCheck.noScroll).toBe(true);
    expect(arrangeCheck.bad).toEqual([]);
    expect(arrangeCheck.opacity).toBeGreaterThanOrEqual(0.99);
    await page.screenshot({ path: path.join(SHOTS_DIR, 'arrange-360x640.png'), fullPage: false });
    await page.locator('#arrangePanel .close-btn').click();

    // 2. Cabin PIN pad: no focusable <input> (single keyboard guarantee)
    await page.locator('#cabinBtn').click();
    await expect(page.locator('#cabinPanel')).toBeVisible();
    const cabinCheck = await page.evaluate(() => {
      const panel = document.getElementById('cabinPanel');
      const inputs = panel ? panel.querySelectorAll('input, textarea').length : -1;
      const activeTag = document.activeElement?.tagName ?? '';
      return { inputs, activeTag };
    });
    expect(cabinCheck.inputs).toBe(0);
    expect(cabinCheck.activeTag).not.toBe('INPUT');
    expect(cabinCheck.activeTag).not.toBe('TEXTAREA');
    await page.screenshot({ path: path.join(SHOTS_DIR, 'cabin-pin-360x640.png'), fullPage: false });
    await page.locator('#cabinCancelBtn').click();

    // 3. Letter input: clean unlined background
    await page.locator('#letterBtn').click();
    await expect(page.locator('#letterPanel')).toBeVisible();
    const bgImage = await page
      .locator('#letterInput')
      .evaluate((el) => getComputedStyle(el).backgroundImage);
    expect(bgImage).toBe('none');
    await page.locator('#letterCancelBtn').click();

    // 4. Quiz gate -> HttpOnly cookie -> /api/me canDecorate: true (no quizToken/deviceId in localStorage)
    await page.locator('#decorateBtn').click();
    await expect(page.locator('#quizPanel')).toBeVisible();
    for (const q of quizCfg.questions) {
      const answerOpt = q.options.find((o) => o.id === q.answer);
      expect(answerOpt).toBeTruthy();
      await expect(page.locator('#quizQuestion')).not.toHaveText('');
      await page.locator('#quizOptions .quiz-option', { hasText: answerOpt?.text ?? '' }).click();
      await page.waitForTimeout(260);
    }
    await expect(page.locator('#quizGoBtn')).toBeVisible();

    const storageAndMe = await page.evaluate(async () => {
      const meRes = await fetch('/api/me', { credentials: 'same-origin' });
      const me = (await meRes.json()) as { canDecorate: boolean };
      return {
        canDecorate: me.canDecorate,
        hasDeviceId: localStorage.getItem('xtree-device') !== null,
        hasQuizToken: localStorage.getItem('xtree-quiz') !== null,
      };
    });
    expect(storageAndMe.canDecorate).toBe(true);
    expect(storageAndMe.hasDeviceId).toBe(false);
    expect(storageAndMe.hasQuizToken).toBe(false);

    // 5. Decorate drawer: dual-mode equal height + single-screen fit + >=44px chips
    await page.locator('#quizGoBtn').click();
    await expect(page.locator('#decoratePanel')).toBeVisible();
    await page.waitForFunction(() => {
      const el = document.getElementById('decoratePanel');
      return el !== null && Number.parseFloat(getComputedStyle(el).opacity) >= 0.99;
    });

    const ornamentBox = await page.locator('#decoratePanel').boundingBox();
    expect(ornamentBox).not.toBeNull();
    const decorateCheck = await page.evaluate(() => {
      const panel = document.getElementById('decoratePanel');
      if (!panel) return { noScroll: false, bad: ['missing panel'] };
      const bad: string[] = [];
      for (const btn of panel.querySelectorAll('button')) {
        const r = btn.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.width < 43.9 || r.height < 43.9) {
          bad.push(`${btn.textContent?.trim()}: ${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
        }
      }
      return {
        noScroll: panel.scrollHeight <= panel.clientHeight + 2,
        bad,
      };
    });
    expect(decorateCheck.noScroll).toBe(true);
    expect(decorateCheck.bad).toEqual([]);
    await page.screenshot({ path: path.join(SHOTS_DIR, 'decorate-360x640.png'), fullPage: false });

    // Verify radio roles on decorate mode segmented buttons
    const modeRoles = await page
      .locator('#decorateModeSeg button')
      .evaluateAll((els) => els.map((el) => el.getAttribute('role')));
    expect(modeRoles).toEqual(['radio', 'radio']);

    // Switch to photo mode and verify height stays equal (Δ <= 2px)
    await page.locator('#decorateModeSeg button', { hasText: '相框' }).click();
    await expect(page.locator('#photoPickerBox')).toBeVisible();
    const photoBox = await page.locator('#decoratePanel').boundingBox();
    expect(photoBox).not.toBeNull();
    if (ornamentBox && photoBox) {
      expect(Math.abs(photoBox.height - ornamentBox.height)).toBeLessThanOrEqual(2);
    }

    // 6. Hang 1 standard ornament (JSON) and verify SSE pushes ornament:created (count=2)
    await page.locator('#decorateModeSeg button', { hasText: '挂饰' }).click();
    await page.locator('#confirmPlaceBtn').click();
    await expect(page.locator('#signPanel')).toBeVisible();
    const identityRoles = await page
      .locator('#identitySeg button')
      .evaluateAll((els) => els.map((el) => el.getAttribute('role')));
    expect(identityRoles).toEqual(['radio', 'radio']);
    await page.locator('#submitBtn').click();
    await expect(page.locator('#ornamentCount')).toHaveText('2');
    await expect
      .poll(() => sse.events.some((e) => e.type === 'ornament:created' && e.count === 2), {
        timeout: 10_000,
      })
      .toBe(true);

    // 7. Hang 1 photo ornament (multipart/form-data) and verify SSE pushes ornament:created (count=3)
    await page.locator('#decorateBtn').click();
    await expect(page.locator('#decoratePanel')).toBeVisible();
    await page.locator('#decorateModeSeg button', { hasText: '相框' }).click();
    await page.locator('#photoFileInput').setInputFiles({
      name: 'test.png',
      mimeType: 'image/png',
      buffer: Buffer.from(TINY_PNG_BASE64, 'base64'),
    });
    await expect(page.locator('#photoPreviewImg')).toBeVisible();
    await expect(page.locator('#confirmPlaceBtn')).toBeEnabled();
    await page.locator('#confirmPlaceBtn').click();
    await expect(page.locator('#signPanel')).toBeVisible();
    await page.locator('#submitBtn').click();
    await expect(page.locator('#ornamentCount')).toHaveText('3');
    await expect
      .poll(() => sse.events.some((e) => e.type === 'ornament:created' && e.count === 3), {
        timeout: 10_000,
      })
      .toBe(true);

    // 8. Hang 3rd user ornament (fills 3-per-device cap -> total count=4), then verify #decorateBtn blocks quiz loop
    await page.locator('#decorateBtn').click();
    await expect(page.locator('#decoratePanel')).toBeVisible();
    await page.locator('#decorateModeSeg button', { hasText: '挂饰' }).click();
    await page.locator('#confirmPlaceBtn').click();
    await expect(page.locator('#signPanel')).toBeVisible();
    await page.locator('#submitBtn').click();
    await expect(page.locator('#ornamentCount')).toHaveText('4');
    await expect
      .poll(
        async () =>
          page.evaluate(async () => {
            const res = await fetch('/api/me', { credentials: 'same-origin' });
            const me = (await res.json()) as { remainingQuota: { ornaments: number } };
            return me.remainingQuota.ornaments;
          }),
        { timeout: 10_000 },
      )
      .toBe(0);

    await page.locator('#decorateBtn').click();
    await expect(page.locator('#quizPanel')).toBeHidden();
    await expect(page.locator('#decoratePanel')).toBeHidden();
    await expect(page.locator('.toast-text')).toContainText('已经挂满');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    sse.close();
    await contextA.close();
  }
});
