import { type ChildProcess, spawn } from 'node:child_process';
import crypto from 'node:crypto';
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
const TEST_CABIN_PIN = '246810';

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
  const cabinFile = path.join(dataDir, 'cabin.json');
  fs.writeFileSync(
    cabinFile,
    JSON.stringify({
      passwordHash: crypto.createHash('sha256').update(TEST_CABIN_PIN).digest('hex'),
    }),
  );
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
      CABIN_FILE: cabinFile,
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
let shotHandle: ReturnType<typeof createShotDir> | null = null;
let v23ShotHandle: ReturnType<typeof createShotDir> | null = null;

test.beforeAll(async () => {
  shotHandle = createShotDir('v2-p3b');
  v23ShotHandle = KEEP_TEST_SHOTS ? createShotDir('v23-01') : null;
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
  if (v23ShotHandle) {
    v23ShotHandle.cleanup();
    v23ShotHandle = null;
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

      if (KEEP_TEST_SHOTS && v23ShotHandle && vp.width === 1280 && vp.height === 800) {
        await page.screenshot({
          path: path.join(v23ShotHandle.dir, 'entry-loading-1280x800.png'),
          fullPage: false,
        });
      }

      await page.locator('#enterBtn').click();
      await expect(page.locator('#topbar')).toBeVisible();
      await expect(page.locator('#actionBar')).toBeVisible();
      await expect(page.locator('#countdown')).toHaveAttribute(
        'data-phase',
        /^(off_season|december_countdown|christmas_eve|christmas_day)$/,
      );

      // v2.3 minimal aurora HUD: locked aurora night, no arrange drawer, 2 pure-icon top buttons, 2 bottom action buttons
      await expect(page.locator('#mascot')).toHaveCount(0);
      await expect(page.locator('#cabinBtn')).toHaveCount(0);
      await expect(page.locator('#arrangeBtn')).toHaveCount(0);
      await expect(page.locator('#arrangePanel')).toHaveCount(0);
      await expect(page.locator('#topbar .top-actions button')).toHaveCount(2);
      await expect(page.locator('#musicBtn')).toBeVisible();
      await expect(page.locator('#photoBtn')).toBeVisible();
      await expect(page.locator('#musicBtn')).toHaveText('');
      await expect(page.locator('#photoBtn')).toHaveText('');
      await expect(page.locator('#actionBar button')).toHaveCount(2);
      await expect(page.locator('#letterBtn')).toBeVisible();
      await expect(page.locator('#decorateBtn')).toBeVisible();

      const atmosphere = await page.evaluate(() => {
        const w = window as unknown as {
          __xtree?: {
            theme?: string;
            THEMES?: readonly string[];
            scene?: { getDebugSnapshot?: () => { themeId: string; dayPeriod: string } } | null;
          };
        };
        const snap = w.__xtree?.scene?.getDebugSnapshot?.();
        return {
          bodyTheme: document.body.dataset.theme,
          xtreeTheme: w.__xtree?.theme,
          themes: w.__xtree?.THEMES ?? [],
          sceneTheme: snap?.themeId,
          dayPeriod: snap?.dayPeriod,
        };
      });
      expect(atmosphere).toEqual({
        bodyTheme: 'aurora',
        xtreeTheme: 'aurora',
        themes: ['aurora'],
        sceneTheme: 'aurora',
        dayPeriod: 'night',
      });

      // No horizontal overflow
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);

      // Every visible interactive HUD control >= 44x44 CSS px
      const undersized = await page.evaluate(() => {
        const selectors = ['#topbar button', '#statusbar button', '#actionBar button'];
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
      if (vp.shot && shotHandle) {
        await page.screenshot({ path: path.join(shotHandle.dir, vp.shot), fullPage: false });
      }
      if (KEEP_TEST_SHOTS && v23ShotHandle) {
        if (vp.width === 1280 && vp.height === 800) {
          await page.screenshot({
            path: path.join(v23ShotHandle.dir, 'hud-aurora-desktop-1280x800.png'),
            fullPage: false,
          });
        } else if (vp.width === 360 && vp.height === 640) {
          await page.screenshot({
            path: path.join(v23ShotHandle.dir, 'hud-aurora-mobile-360x640.png'),
            fullPage: false,
          });
        }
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

test('360x640 minimal HUD, direct photo mode, cabin PinPad, letter input, quiz->decorate->photo->SSE flow', async ({
  browser,
}) => {
  test.setTimeout(process.env.CI ? 240_000 : 120_000);
  const active = server;
  if (!active || !shotHandle) throw new Error('Server or shot dir missing');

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
    await page.goto(`${active.baseUrl}/?quality=saver`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    await waitSceneReady(page);

    await page.locator('#enterBtn').click();
    await expect(page.locator('#ornamentCount')).toHaveText('1');

    // 1. Minimal HUD: no arrange drawer; #photoBtn directly enters pure-icon photo mode
    await expect(page.locator('#arrangeBtn')).toHaveCount(0);
    await expect(page.locator('#arrangePanel')).toHaveCount(0);
    await page.locator('#photoBtn').click();
    await expect(page.locator('#photoModeBar')).toBeVisible();
    await expect(page.locator('#photoExitBtn')).toBeVisible();
    await expect(page.locator('#photoShutterBtn')).toBeVisible();
    await expect(page.locator('#photoExitBtn')).toHaveText('');
    await expect(page.locator('#photoShutterBtn')).toHaveText('');
    await expect(page.locator('#topbar')).toBeHidden();
    await expect(page.locator('#actionBar')).toBeHidden();
    const photoCheck = await page.evaluate(() => {
      const bad: string[] = [];
      for (const id of ['photoExitBtn', 'photoShutterBtn']) {
        const el = document.getElementById(id);
        if (!el) {
          bad.push(`missing ${id}`);
          continue;
        }
        const r = el.getBoundingClientRect();
        if (r.width < 43.9 || r.height < 43.9) {
          bad.push(`${id}: ${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
        }
      }
      return {
        noHorizOverflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
        bad,
      };
    });
    expect(photoCheck.noHorizOverflow).toBe(true);
    expect(photoCheck.bad).toEqual([]);
    await page.locator('#photoExitBtn').click();
    await expect(page.locator('#photoModeBar')).toBeHidden();
    await expect(page.locator('#topbar')).toBeVisible();

    // 2. Cabin entry via 3D cabin door/window hit zone (no #cabinBtn)
    await expect(page.locator('#cabinBtn')).toHaveCount(0);
    const findCabinPoint = async (preferred: readonly string[]) =>
      page.evaluate(async (kinds) => {
        const w = window as unknown as {
          __xtree?: {
            scene?: {
              setAutoRotate: (on: boolean) => void;
              orbit: {
                azimuth: number;
                tAz: number;
                polar: number;
                tPol: number;
                dist: number;
                tDist: number;
              };
              pickClient: (x: number, y: number) => { kind: string };
            } | null;
          };
        };
        const sc = w.__xtree?.scene;
        if (!sc) return null;
        const views = [
          { az: 0.5, pol: 1.32, dist: 15.8 },
          { az: -0.2, pol: 1.28, dist: 14.5 },
          { az: -0.75, pol: 1.24, dist: 13.5 },
          { az: 1.05, pol: 1.26, dist: 14.0 },
        ];
        const scan = async (matchKinds: readonly string[]) => {
          for (const v of views) {
            sc.setAutoRotate(false);
            sc.orbit.azimuth = v.az;
            sc.orbit.tAz = v.az;
            sc.orbit.polar = v.pol;
            sc.orbit.tPol = v.pol;
            sc.orbit.dist = v.dist;
            sc.orbit.tDist = v.dist;
            for (let f = 0; f < 3; f++) {
              await new Promise<void>((r) => requestAnimationFrame(() => r()));
            }
            for (let y = 90; y <= window.innerHeight - 140; y += 10) {
              for (let x = 16; x <= window.innerWidth - 16; x += 10) {
                const el = document.elementFromPoint(x, y);
                if (!el || el.tagName !== 'CANVAS') continue;
                const hit = sc.pickClient(x, y);
                if (matchKinds.includes(hit.kind)) {
                  return { x, y, kind: hit.kind, dist: v.dist };
                }
              }
            }
          }
          return null;
        };
        return (await scan(kinds)) ?? (await scan(['cabin-door', 'cabin-window', 'cabin']));
      }, preferred);

    // Ensure both door and window hit zones are reachable on 360x640 mobile viewport
    const doorPt = await findCabinPoint(['cabin-door']);
    expect(doorPt).not.toBeNull();
    expect(doorPt?.kind).toBe('cabin-door');
    const windowPt = await findCabinPoint(['cabin-window']);
    expect(windowPt).not.toBeNull();
    expect(windowPt?.kind).toBe('cabin-window');

    // Escape during the 360ms focus delay cancels opening & restores orbit
    const preCancelDist = await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: {
          scene?: { getDebugSnapshot?: () => { orbit: { tDist: number } } } | null;
        };
      };
      return w.__xtree?.scene?.getDebugSnapshot?.().orbit.tDist ?? 0;
    });
    if (doorPt) {
      await page.mouse.click(doorPt.x, doorPt.y);
      await page.waitForTimeout(80);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(450);
    }
    await expect(page.locator('#cabinPanel')).toBeHidden();
    const afterCancelSnap = await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: {
          scene?: {
            getDebugSnapshot?: () => { autoRotate: boolean; orbit: { tDist: number } };
          } | null;
        };
      };
      return w.__xtree?.scene?.getDebugSnapshot?.() ?? null;
    });
    expect(afterCancelSnap?.autoRotate).toBe(true);
    if (afterCancelSnap) {
      expect(Math.abs(afterCancelSnap.orbit.tDist - preCancelDist)).toBeLessThanOrEqual(0.5);
    }

    // Re-locate and click cabin door -> focus -> PinPad opens (no focusable <input>)
    const cabinDoorForOpen = await findCabinPoint(['cabin-door', 'cabin-window']);
    expect(cabinDoorForOpen).not.toBeNull();
    if (cabinDoorForOpen) {
      await page.mouse.click(cabinDoorForOpen.x, cabinDoorForOpen.y);
    }
    await expect(page.locator('#cabinPanel')).toBeVisible({ timeout: 5_000 });
    await page.waitForFunction(() => {
      const el = document.getElementById('cabinPanel');
      return el !== null && Number.parseFloat(getComputedStyle(el).opacity) >= 0.99;
    });
    const cabinCheck = await page.evaluate(() => {
      const panel = document.getElementById('cabinPanel');
      const inputs = panel ? panel.querySelectorAll('input, textarea').length : -1;
      const activeTag = document.activeElement?.tagName ?? '';
      return { inputs, activeTag };
    });
    expect(cabinCheck.inputs).toBe(0);
    expect(cabinCheck.activeTag).not.toBe('INPUT');
    expect(cabinCheck.activeTag).not.toBe('TEXTAREA');
    await page.screenshot({
      path: path.join(shotHandle.dir, 'cabin-pin-360x640.png'),
      fullPage: false,
    });

    for (let i = 0; i < 6; i++) {
      await page.locator('#cabinKeypad button[data-key="0"]').click();
    }
    await expect(page.locator('#cabinError')).toBeVisible();
    await expect(page.locator('#cabinPanel')).toBeVisible();
    await page.locator('#cabinCancelBtn').click();
    await expect(page.locator('#cabinPanel')).toBeHidden();
    const afterCabinCancel = await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: { scene?: { getDebugSnapshot?: () => { autoRotate: boolean } } | null };
      };
      return w.__xtree?.scene?.getDebugSnapshot?.().autoRotate ?? false;
    });
    expect(afterCabinCancel).toBe(true);

    // 3. Letter input: clean unlined background + write 1 named letter for cabin envelope test
    await page.locator('#letterBtn').click();
    await expect(page.locator('#letterPanel')).toBeVisible();
    const bgImage = await page
      .locator('#letterInput')
      .evaluate((el) => getComputedStyle(el).backgroundImage);
    expect(bgImage).toBe('none');
    await page.locator('#letterInput').fill('写给树主人的冬夜测试信！');
    await page.locator('#letterIdentitySeg button', { hasText: '实名' }).click();
    await page.locator('#letterNameInput').fill('小林');
    await page.locator('#letterSubmitBtn').click();
    await expect(page.locator('#letterCount')).toHaveText('1', { timeout: 10_000 });

    // Re-open cabin via 3D cabin window, enter correct 6-digit PIN via UI keypad, open envelope & leave cabin
    const cabinWinForOpen = await findCabinPoint(['cabin-window', 'cabin-door']);
    expect(cabinWinForOpen).not.toBeNull();
    if (cabinWinForOpen) {
      await page.mouse.click(cabinWinForOpen.x, cabinWinForOpen.y);
    }
    await expect(page.locator('#cabinPanel')).toBeVisible({ timeout: 5_000 });
    for (const digit of TEST_CABIN_PIN) {
      await page.locator(`#cabinKeypad button[data-key="${digit}"]`).click();
    }
    await expect(page.locator('#cabinInside')).toBeVisible({ timeout: 10_000 });
    const firstEnvelope = page.locator('#cabinLetters .envelope').first();
    await expect(firstEnvelope).toBeVisible();
    await firstEnvelope.click();
    await expect(firstEnvelope).toHaveClass(/\bopen\b/);
    await expect(firstEnvelope).toContainText('冬夜测试信');
    await expect(firstEnvelope).toContainText('小林');
    await page.locator('#cabinLeaveBtn2').click();
    await expect(page.locator('#cabinInside')).toBeHidden();
    const afterLeaveAutoRotate = await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: { scene?: { getDebugSnapshot?: () => { autoRotate: boolean } } | null };
      };
      return w.__xtree?.scene?.getDebugSnapshot?.().autoRotate ?? false;
    });
    expect(afterLeaveAutoRotate).toBe(true);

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
    await page.screenshot({
      path: path.join(shotHandle.dir, 'decorate-360x640.png'),
      fullPage: false,
    });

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

    // 7. Hang 1 named photo ornament (multipart/form-data), verify SSE, then click it in 3D -> #cardPopup
    const photoAuthor = '小相框';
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
    await page.locator('#identitySeg button', { hasText: '实名' }).click();
    await page.locator('#nameInput').fill(photoAuthor);
    await page.locator('#submitBtn').click();
    await expect(page.locator('#ornamentCount')).toHaveText('3');
    await expect
      .poll(() => sse.events.some((e) => e.type === 'ornament:created' && e.count === 3), {
        timeout: 10_000,
      })
      .toBe(true);

    const photoEvent = [...sse.events]
      .reverse()
      .find((e) => e.type === 'ornament:created' && e.count === 3 && Boolean(e.ornamentId));
    expect(photoEvent?.ornamentId).toBeTruthy();
    const photoOrnamentId = photoEvent?.ornamentId ?? '';

    const ornListRes = await fetch(`${active.baseUrl}/api/ornaments`);
    expect(ornListRes.ok).toBe(true);
    const ornList = (await ornListRes.json()) as {
      ornaments?: { id: string; theta: number }[];
    };
    const photoTheta = ornList.ornaments?.find((o) => o.id === photoOrnamentId)?.theta ?? null;

    const photoPt = await page.evaluate(
      async ({ targetId, theta }) => {
        const w = window as unknown as {
          __xtree?: {
            scene?: {
              setAutoRotate: (on: boolean) => void;
              orbit: {
                azimuth: number;
                tAz: number;
                polar: number;
                tPol: number;
                dist: number;
                tDist: number;
              };
              pickClient: (x: number, y: number) => { kind: string; id?: string };
            } | null;
          };
        };
        const sc = w.__xtree?.scene;
        if (!sc) return null;
        sc.setAutoRotate(false);
        sc.orbit.polar = 1.28;
        sc.orbit.tPol = 1.28;
        sc.orbit.dist = 9.5;
        sc.orbit.tDist = 9.5;

        const targetAz = theta !== null ? Math.PI / 2 - theta : 0;
        const primaryAzs = [targetAz, targetAz + 0.25, targetAz - 0.25];
        const fallbackAzs = [0, 1, 2, 3, 4, 5].map((i) => (i / 6) * Math.PI * 2);
        const cx = Math.round(window.innerWidth / 2);
        const xBands: [number, number][] = [
          [Math.max(24, cx - 54), Math.min(window.innerWidth - 24, cx + 54)],
          [24, window.innerWidth - 24],
        ];

        const scan = async (azList: number[], bands: [number, number][]) => {
          for (const az of azList) {
            sc.orbit.azimuth = az;
            sc.orbit.tAz = az;
            for (let f = 0; f < 3; f++) {
              await new Promise<void>((r) => requestAnimationFrame(() => r()));
            }
            for (const [xStart, xEnd] of bands) {
              for (let y = 90; y <= window.innerHeight - 140; y += 12) {
                for (let x = xStart; x <= xEnd; x += 12) {
                  const el = document.elementFromPoint(x, y);
                  if (!el || el.tagName !== 'CANVAS') continue;
                  const hit = sc.pickClient(x, y);
                  if (hit.kind === 'ornament' && hit.id === targetId) {
                    return { x, y };
                  }
                }
              }
            }
          }
          return null;
        };

        return (await scan(primaryAzs, [xBands[0]])) ?? (await scan(fallbackAzs, xBands));
      },
      { targetId: photoOrnamentId, theta: photoTheta },
    );
    expect(photoPt).not.toBeNull();
    if (photoPt) {
      await page.mouse.click(photoPt.x, photoPt.y);
      await expect(page.locator('#cardPopup')).toBeVisible();
      await expect(page.locator('#cardPhoto')).toBeVisible();
      const photoLoaded = await page
        .locator('#cardPhoto')
        .evaluate(async (img: HTMLImageElement) => {
          if (!img.complete) {
            await new Promise((resolve) => {
              img.addEventListener('load', resolve, { once: true });
              img.addEventListener('error', resolve, { once: true });
            });
          }
          return img.naturalWidth > 0;
        });
      expect(photoLoaded).toBe(true);
      await expect(page.locator('#cardText')).toContainText(photoAuthor);
      await expect(page.locator('#cardBadge')).toContainText(photoAuthor);
      await page.locator('#cardClose').click();
      await expect(page.locator('#cardPopup')).toBeHidden();
    }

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

    const wrongPin401s = consoleErrors.filter((m) => m.includes('401 (Unauthorized)'));
    const unexpectedConsoleErrors = consoleErrors.filter((m) => !m.includes('401 (Unauthorized)'));
    expect(wrongPin401s).toHaveLength(1);
    expect(unexpectedConsoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    sse.close();
    await contextA.close();
  }
});

test('v2.3 modern hand-drawn egg gallery: mobile 2-col & desktop multi-col cards, lightbox, keyword copy, stamps & annual residents', async ({
  browser,
}) => {
  test.setTimeout(process.env.CI ? 240_000 : 120_000);
  const active = server;
  if (!active) throw new Error('Server missing');

  const qualityQuery = KEEP_TEST_SHOTS ? '' : '?quality=saver';
  const seedScript = () => {
    localStorage.setItem('xtree-eggs', JSON.stringify(['star5', 'moon', 'keyword', 'aurora']));
    localStorage.setItem('xtree-holiday-stamps', JSON.stringify({ xmas_card: 2026 }));
  };

  // 1. Mobile 360x640 2-column hand-drawn card gallery walkthrough
  const mobileCtx = await browser.newContext({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  await mobileCtx.addInitScript(seedScript);
  const page = await mobileCtx.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalRequests: string[] = [];
  const blobRequests: string[] = [];
  const legacyBookRequests: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('request', (req) => {
    const url = req.url();
    if (url.includes('/assets/book/')) legacyBookRequests.push(url);
    if (url.startsWith('blob:')) blobRequests.push(url);
    else if (!url.startsWith(active.baseUrl) && !url.startsWith('data:')) {
      externalRequests.push(url);
    }
  });

  try {
    await page.goto(`${active.baseUrl}/${qualityQuery}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    await waitSceneReady(page);
    await page.locator('#enterBtn').click();
    await expect(page.locator('#eggCounter')).toHaveText('4/13');

    await page.locator('#eggPill').click();
    const panel = page.locator('#eggPanel');
    await expect(panel).toBeVisible();
    await expect(page.locator('#eggPanelSub')).toHaveText('4 / 13');

    // Preserves all 13 egg cards + 3 holiday stamps + annual residents slot + updated keyword hint
    await expect(page.locator('#eggList .egg-row')).toHaveCount(13);
    await expect(page.locator('#eggList .egg-row.got')).toHaveCount(4);
    await expect(page.locator('#holidayStampList .stamp-row')).toHaveCount(3);
    await expect(page.locator('#holidayStampList [data-stamp-key="xmas_card"].got')).toBeVisible();
    await expect(page.locator('[data-appendix-slot="annual-residents"]')).toBeVisible();

    const keywordRow = page.locator('#eggList .egg-row[data-egg-key="keyword"]');
    await expect(keywordRow).toContainText('信里有些词，树主人看到会特别开心');
    await expect(keywordRow).not.toContainText('和圣诞有关的词');

    // Audit 2-column grid, zero horizontal overflow, >=44x44 controls
    await page.waitForFunction(() => {
      const el = document.getElementById('eggPanel');
      return el !== null && Number.parseFloat(getComputedStyle(el).opacity) > 0.98;
    });
    const mobileAudit = await page.evaluate(() => {
      const el = document.getElementById('eggPanel');
      const grid = document.getElementById('eggList');
      const bad: string[] = [];
      if (el) {
        for (const btn of el.querySelectorAll('button')) {
          const r = btn.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          if (r.width < 43.9 || r.height < 43.9) {
            bad.push(
              `${btn.id || btn.textContent?.trim()}: ${r.width.toFixed(1)}x${r.height.toFixed(1)}`,
            );
          }
        }
      }
      const colCount = grid
        ? getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length
        : 0;
      return {
        colCount,
        docOverflow: document.documentElement.scrollWidth - window.innerWidth,
        panelOverflow: el ? el.scrollWidth - el.clientWidth : 0,
        bad,
      };
    });
    expect(mobileAudit.colCount).toBe(2);
    expect(mobileAudit.docOverflow).toBeLessThanOrEqual(0);
    expect(mobileAudit.panelOverflow).toBeLessThanOrEqual(0);
    expect(mobileAudit.bad).toEqual([]);

    // Click discovered card -> opens lightweight preview lightbox; Escape closes preview only
    await page.locator('#eggList .egg-row[data-egg-key="star5"] button').click();
    await expect(page.locator('#eggPreviewLightbox')).toBeVisible();
    await expect(page.locator('#eggPreviewLightbox .gallery-lightbox-title')).toHaveText(
      '点亮树顶星',
    );
    await page.keyboard.press('Escape');
    await expect(page.locator('#eggPreviewLightbox')).toBeHidden();
    await expect(panel).toBeVisible();

    if (KEEP_TEST_SHOTS && v23ShotHandle) {
      // Scroll to show the bottom hand-drawn egg cards together with 岁时限定 & 年度姜饼人
      await page.evaluate(() => {
        const scroller = document.querySelector('#eggPanel .gallery-scroll');
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
      });
      await page.waitForFunction(() => {
        const imgs = Array.from(document.querySelectorAll<HTMLImageElement>('#eggPanel img'));
        return imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth > 0);
      });
      await page.waitForTimeout(150);
      await page.screenshot({
        path: path.join(v23ShotHandle.dir, 'gallery-mobile-360x640.png'),
        fullPage: false,
      });
    }

    // Second Escape closes gallery panel cleanly, counter unchanged
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(page.locator('#eggCounter')).toHaveText('4/13');

    expect(legacyBookRequests).toEqual([]);
    expect(blobRequests).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await mobileCtx.close();
  }

  // 2. Desktop multi-column hand-drawn card gallery (1280x800 when capturing shots, 820x640 in CI)
  const deskCtx = await browser.newContext({
    viewport: KEEP_TEST_SHOTS ? { width: 1280, height: 800 } : { width: 820, height: 640 },
    deviceScaleFactor: 1,
  });
  await deskCtx.addInitScript(seedScript);
  const deskPage = await deskCtx.newPage();

  const deskConsoleErrors: string[] = [];
  const deskPageErrors: string[] = [];
  const deskExternal: string[] = [];
  const deskBlobs: string[] = [];
  deskPage.on('console', (msg) => {
    if (msg.type() === 'error') deskConsoleErrors.push(msg.text());
  });
  deskPage.on('pageerror', (err) => deskPageErrors.push(err.message));
  deskPage.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('blob:')) deskBlobs.push(url);
    else if (!url.startsWith(active.baseUrl) && !url.startsWith('data:')) {
      deskExternal.push(url);
    }
  });

  try {
    await deskPage.goto(`${active.baseUrl}/${qualityQuery}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    await waitSceneReady(deskPage);
    await deskPage.locator('#enterBtn').click();
    await deskPage.locator('#eggPill').click();

    const deskPanel = deskPage.locator('#eggPanel');
    await expect(deskPanel).toBeVisible();
    await expect(deskPage.locator('#eggList .egg-row')).toHaveCount(13);
    await expect(deskPage.locator('#holidayStampList .stamp-row')).toHaveCount(3);
    await expect(deskPage.locator('[data-appendix-slot="annual-residents"]')).toBeVisible();

    const deskCols = await deskPage.evaluate(() => {
      const grid = document.getElementById('eggList');
      return grid ? getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length : 0;
    });
    expect(deskCols).toBeGreaterThanOrEqual(3);

    if (KEEP_TEST_SHOTS && v23ShotHandle) {
      await deskPage.waitForFunction(() => {
        const el = document.getElementById('eggPanel');
        const imgs = Array.from(document.querySelectorAll<HTMLImageElement>('#eggPanel img'));
        return (
          el !== null &&
          Number.parseFloat(getComputedStyle(el).opacity) >= 0.99 &&
          imgs.length > 0 &&
          imgs.every((img) => img.complete && img.naturalWidth > 0)
        );
      });
      await deskPage.screenshot({
        path: path.join(v23ShotHandle.dir, 'gallery-desktop-1280x800.png'),
        fullPage: false,
      });
    }

    await deskPage.locator('#eggList .egg-row[data-egg-key="moon"] button').click();
    await expect(deskPage.locator('#eggPreviewLightbox')).toBeVisible();
    await expect(deskPage.locator('#eggPreviewLightbox .gallery-lightbox-title')).toHaveText(
      '流星与愿望',
    );
    await deskPage.locator('#eggPreviewClose').click();
    await expect(deskPage.locator('#eggPreviewLightbox')).toBeHidden();
    await deskPage.locator('#eggPanelClose').click();
    await expect(deskPanel).toBeHidden();

    expect(deskBlobs).toEqual([]);
    expect(deskExternal).toEqual([]);
    expect(deskConsoleErrors).toEqual([]);
    expect(deskPageErrors).toEqual([]);
  } finally {
    await deskCtx.close();
  }
});
