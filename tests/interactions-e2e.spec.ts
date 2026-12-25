import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { type Locator, type Page, expect, test } from '@playwright/test';

const ROOT = process.cwd();
const SERVER_ENTRY = path.join(ROOT, 'apps', 'server', 'dist', 'index.js');
const WEB_DIST_DIR = path.join(ROOT, 'apps', 'web', 'dist');
const QUIZ_EXAMPLE_PATH = path.join(ROOT, 'config', 'quiz.example.json');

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

async function startV2Server(): Promise<StartedServer> {
  const port = await getFreePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-v2-interactions-'));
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

async function waitSceneReady(page: Page): Promise<void> {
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

async function rapidTap(page: Page, locator: Locator, times: number): Promise<void> {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  if (!box) throw new Error('Target element has no bounding box');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  for (let i = 0; i < times; i++) {
    await page.mouse.click(cx, cy);
    if (i < times - 1) await page.waitForTimeout(40);
  }
}

let server: StartedServer | null = null;

test.beforeAll(async () => {
  server = await startV2Server();
});

test.afterAll(async () => {
  if (server) {
    await server.stop();
    server = null;
  }
});

test('themes, snow, clean view, WeChat photo popup, and easter eggs', async ({ browser }) => {
  const active = server;
  if (!active) throw new Error('Server missing');

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 MicroMessenger/8.0.49',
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
    await waitSceneReady(page);
    await page.locator('#enterBtn').click();
    await expect(page.locator('#topbar')).toBeVisible();

    // 1. Themes switch & persist
    await page.locator('#arrangeBtn').click();
    await expect(page.locator('#arrangePanel')).toBeVisible();
    for (const [label, expectedId] of [
      ['极光冰蓝', 'aurora'],
      ['香槟鎏金', 'champagne'],
      ['玫瑰星河', 'rose'],
      ['雪夜翡翠', 'emerald'],
    ] as const) {
      await page.locator('#themeGrid button', { hasText: label }).click();
      const state = await page.evaluate(() => ({
        attr: document.body.dataset.theme,
        saved: localStorage.getItem('xtree-theme'),
        theme: (window as unknown as { __xtree?: { theme?: string } }).__xtree?.theme,
      }));
      expect(state.attr).toBe(expectedId);
      expect(state.saved).toBe(expectedId);
      expect(state.theme).toBe(expectedId);
    }

    // 2. Snow level (0 / 1 / 2)
    for (const [label, lv] of [
      ['无', '0'],
      ['小雪', '1'],
      ['大雪', '2'],
    ] as const) {
      await page.locator('#snowSeg button', { hasText: label }).click();
      const savedSnow = await page.evaluate(() => localStorage.getItem('xtree-snow'));
      expect(savedSnow).toBe(lv);
    }

    // 3. WeChat UA photo export opens long-press fallback popup without premature download/toast
    let downloadFired = false;
    page.on('download', () => {
      downloadFired = true;
    });
    await page.locator('#savePhotoBtn').click();
    await expect(page.locator('#photoSavePopup')).toBeVisible();
    await expect(page.locator('.toast-text')).toContainText('长按图片即可保存');
    expect(downloadFired).toBe(false);
    const photoSaveChecks = await page.locator('#photoSaveImg').evaluate(async (el) => {
      const computed = getComputedStyle(el);
      const hrefs = Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
        .map((l) => (l as HTMLLinkElement).href)
        .filter(Boolean);
      const cssTexts = await Promise.all(hrefs.map((h) => fetch(h).then((r) => r.text())));
      const hasTouchCalloutRule = cssTexts.some((css) =>
        /(#photoSaveImg|\.photo-save-frame\s+img)\s*\{[^}]*-webkit-touch-callout\s*:\s*default/.test(
          css,
        ),
      );
      return {
        userSelect: computed.userSelect,
        computedCallout: computed.getPropertyValue('-webkit-touch-callout'),
        hasTouchCalloutRule,
      };
    });
    expect(photoSaveChecks.userSelect).toBe('auto');
    expect(
      photoSaveChecks.computedCallout === 'default' || photoSaveChecks.hasTouchCalloutRule,
    ).toBe(true);
    await page.locator('#photoSaveClose').click();
    await expect(page.locator('#photoSavePopup')).toBeHidden();

    // 4. Clean mode enter & exit + #arrangeBtn second click closes drawer cleanly
    await page.locator('#arrangeBtn').click();
    await expect(page.locator('#arrangePanel')).toBeVisible();
    for (const segSel of ['#qualitySeg', '#snowSeg'] as const) {
      const roles = await page
        .locator(`${segSel} button`)
        .evaluateAll((els) => els.map((el) => el.getAttribute('role')));
      expect(roles.length).toBeGreaterThan(0);
      expect(roles.every((r) => r === 'radio')).toBe(true);
    }
    // Invoke #arrangeBtn handler directly because .scrim intentionally sits above #topbar (z-index 39 > 20)
    await page.locator('#arrangeBtn').evaluate((el) => (el as HTMLButtonElement).click());
    await expect(page.locator('#arrangePanel')).toBeHidden();

    await page.locator('#arrangeBtn').click();
    await page.locator('#cleanBtn').click();
    await expect(page.locator('#cleanExit')).toBeVisible();
    await expect(page.locator('#topbar')).toBeHidden();
    await page.locator('#cleanExit').click();
    await expect(page.locator('#topbar')).toBeVisible();

    // 5. Easter eggs via real UI interactions
    // Title 5x -> merry
    const title = page.locator('#topbar h1');
    await rapidTap(page, title, 5);
    await expect(page.locator('#eggCounter')).toHaveText('1/13');

    // Countdown 3x -> shake
    const countdown = page.locator('#countdown');
    await rapidTap(page, countdown, 3);
    await expect(page.locator('#eggCounter')).toHaveText('2/13');

    // Music button 5x -> musicbox
    const musicBtn = page.locator('#musicBtn');
    await rapidTap(page, musicBtn, 5);
    await expect(page.locator('#eggCounter')).toHaveText('3/13');

    // Verify musicbox track unlocked in arrange drawer
    await page.locator('#arrangeBtn').click();
    await expect(page.locator('#trackBtn')).toHaveText('八音盒');
    await page.locator('#arrangePanel .close-btn').click();

    // Keyword letter egg -> keyword (+ radio role check on letter identity group)
    await page.locator('#letterBtn').click();
    await expect(page.locator('#letterPanel')).toBeVisible();
    const letterRoles = await page
      .locator('#letterIdentitySeg button')
      .evaluateAll((els) => els.map((el) => el.getAttribute('role')));
    expect(letterRoles).toEqual(['radio', 'radio']);
    await page.locator('#letterInput').fill('祝大家圣诞快乐，平安健康！');
    await page.locator('#letterSubmitBtn').click();
    await expect(page.locator('#eggCounter')).toHaveText('4/13', { timeout: 10_000 });

    // Confirm localStorage persistence + exact 13 items in #eggPanel
    const storedEggs = await page.evaluate(
      () => JSON.parse(localStorage.getItem('xtree-eggs') ?? '[]') as string[],
    );
    expect(storedEggs).toContain('merry');
    expect(storedEggs).toContain('shake');
    expect(storedEggs).toContain('musicbox');
    expect(storedEggs).toContain('keyword');

    await page.locator('#eggPill').click();
    await expect(page.locator('#eggPanel')).toBeVisible();
    await expect(page.locator('#eggList .egg-row')).toHaveCount(13);
    await expect(page.locator('#eggList .egg-row.got')).toHaveCount(4);

    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
  }
});

async function sampleMeteorBounds(
  page: Page,
  az: number,
  pol: number,
  fromMoon: boolean,
  frames = 10,
): Promise<Array<{ startY: number; endY: number; headY: number }>> {
  return page.evaluate(
    async ({ azimuth, polar, fm, sampleFrames }) => {
      const w = window as unknown as {
        __xtree?: {
          scene?: {
            setAutoRotate: (on: boolean) => void;
            orbit: { azimuth: number; tAz: number; polar: number; tPol: number };
            shootingStar: (opts?: Record<string, unknown>) => void;
            getDebugSnapshot: () => {
              shootingBounds: { startY: number; endY: number; headY: number } | null;
            };
          } | null;
        };
      };
      const s = w.__xtree?.scene;
      if (!s) throw new Error('scene missing');
      s.setAutoRotate(false);
      s.orbit.azimuth = azimuth;
      s.orbit.tAz = azimuth;
      s.orbit.polar = polar;
      s.orbit.tPol = polar;
      for (let i = 0; i < 3; i++) {
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
      }
      s.shootingStar(fm ? { fromMoon: true } : {});
      const samples: Array<{ startY: number; endY: number; headY: number }> = [];
      for (let i = 0; i < sampleFrames; i++) {
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
        const b = s.getDebugSnapshot().shootingBounds;
        if (b) samples.push(b);
      }
      return samples;
    },
    { azimuth: az, polar: pol, fm: fromMoon, sampleFrames: frames },
  );
}

function assertHighSkyBounds(
  samples: Array<{ startY: number; endY: number; headY: number }>,
  label: string,
): void {
  expect(samples.length, label).toBeGreaterThan(0);
  for (const b of samples) {
    expect(b.startY, `${label} startY`).toBeGreaterThanOrEqual(12.5);
    expect(b.endY, `${label} endY`).toBeGreaterThanOrEqual(9.0);
    expect(b.startY, `${label} slope`).toBeGreaterThan(b.endY);
    expect(b.headY, `${label} headY`).toBeGreaterThanOrEqual(9.0);
  }
}

test('shooting star standard and top-down screenshots stay high in the sky', async ({
  browser,
}) => {
  const active = server;
  if (!active) throw new Error('Server missing');

  const shotsDir = path.join(ROOT, 'test-shots', 'v2-p03');
  fs.mkdirSync(shotsDir, { recursive: true });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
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
    const shotCases = [
      { name: 'standard', azimuth: 0.5, polar: 1.34, shot: 'meteor-standard-1280x800.png' },
      { name: 'topdown', azimuth: 0.5, polar: 0.65, shot: 'meteor-topdown-1280x800.png' },
    ] as const;

    for (const c of shotCases) {
      await page.goto(active.baseUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await waitSceneReady(page);
      await page.locator('#enterBtn').click();
      await expect(page.locator('#topbar')).toBeVisible();

      const samples = await sampleMeteorBounds(page, c.azimuth, c.polar, false, 10);
      assertHighSkyBounds(samples, `${c.name} fromMoon=false`);
      await page.waitForTimeout(350);
      await page.screenshot({ path: path.join(shotsDir, c.shot), fullPage: false });
    }

    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('shooting star fromMoon and back-topdown stay high in the sky', async ({ browser }) => {
  const active = server;
  if (!active) throw new Error('Server missing');

  // Same 16:10 aspect at saver tier avoids redundant bloom/shadow shader compiles in software WebGL.
  const context = await browser.newContext({
    viewport: { width: 640, height: 400 },
    deviceScaleFactor: 1,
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
    const matrix = [
      { name: 'standard', azimuth: 0.5, polar: 1.34, fromMoon: true },
      { name: 'topdown', azimuth: 0.5, polar: 0.65, fromMoon: true },
      { name: 'back-topdown', azimuth: Math.PI + 0.5, polar: 0.72, fromMoon: false },
      { name: 'back-topdown', azimuth: Math.PI + 0.5, polar: 0.72, fromMoon: true },
    ] as const;

    for (const c of matrix) {
      await page.goto(`${active.baseUrl}/?quality=saver`, {
        waitUntil: 'domcontentloaded',
        timeout: 30_000,
      });
      await waitSceneReady(page);
      await page.locator('#enterBtn').click();
      await expect(page.locator('#topbar')).toBeVisible();

      const samples = await sampleMeteorBounds(page, c.azimuth, c.polar, c.fromMoon, 8);
      assertHighSkyBounds(samples, `${c.name} fromMoon=${c.fromMoon}`);
    }

    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
  }
});
