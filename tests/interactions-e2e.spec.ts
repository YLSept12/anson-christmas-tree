import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { resolveDailyWeather } from '@anson-tree/shared';
import { type Locator, type Page, expect, test } from '@playwright/test';
import { KEEP_TEST_SHOTS, createShotDir } from './helpers/shots.js';

const ROOT = process.cwd();
const SERVER_ENTRY = path.join(ROOT, 'apps', 'server', 'dist', 'index.js');
const WEB_DIST_DIR = path.join(ROOT, 'apps', 'web', 'dist');
const QUIZ_EXAMPLE_PATH = path.join(ROOT, 'config', 'quiz.example.json');
const ALL_EGG_KEYS = [
  'star5',
  'shake',
  'merry',
  'moon',
  'santa',
  'fastspin',
  'candle',
  'keyword',
  'milestone25',
  'musicbox',
  'sign',
  'zoom',
  'aurora',
] as const;

interface QuizExampleConfig {
  readonly questions: readonly {
    readonly id: string;
    readonly answer: string;
  }[];
}

interface PickTarget {
  readonly kind: string;
  readonly id?: string;
}

interface ViewCandidate {
  readonly az: number;
  readonly pol: number;
  readonly dist: number;
}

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

async function startV2Server(envOverrides: Record<string, string> = {}): Promise<StartedServer> {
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
      TRUST_PROXY: 'true',
      RP_ID: '127.0.0.1',
      RP_ORIGIN: `http://127.0.0.1:${port}`,
      ...envOverrides,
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

async function waitSceneReady(page: Page, waitAssets = false): Promise<void> {
  await page.waitForFunction(
    (needAssets: boolean) => {
      const w = window as unknown as {
        __xtree?: {
          scene?: {
            ready?: boolean;
            getDebugSnapshot?: () => {
              starAssetLoaded?: boolean;
              cabinSnowAssetLoaded?: boolean;
            };
          } | null;
        };
      };
      const sc = w.__xtree?.scene;
      if (sc?.ready !== true) return false;
      if (!needAssets) return true;
      const snap = sc.getDebugSnapshot?.();
      return Boolean(snap?.starAssetLoaded && snap?.cabinSnowAssetLoaded);
    },
    waitAssets,
    { timeout: 45_000 },
  );
}

async function lockOrbitView(page: Page, view: ViewCandidate): Promise<void> {
  await page.evaluate(async (v) => {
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
        } | null;
      };
    };
    const sc = w.__xtree?.scene;
    if (!sc) return;
    const apply = () => {
      sc.setAutoRotate(false);
      sc.orbit.azimuth = v.az;
      sc.orbit.tAz = v.az;
      sc.orbit.polar = v.pol;
      sc.orbit.tPol = v.pol;
      sc.orbit.dist = v.dist;
      sc.orbit.tDist = v.dist;
    };
    for (let f = 0; f < 2; f++) {
      apply();
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
    }
    apply();
  }, view);
}

async function findPickPoint(
  page: Page,
  targetKinds: readonly string[],
  views: readonly ViewCandidate[],
  opts: {
    step?: number;
    minNdcY?: number;
    yMin?: number;
    yMax?: number;
    xMin?: number;
    xMax?: number;
  } = {},
): Promise<{ x: number; y: number; hit: PickTarget; view: ViewCandidate }> {
  const result = await page.evaluate(
    async ({ kinds, candidates, scanOpts }) => {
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
      const lockView = (v: { az: number; pol: number; dist: number }) => {
        sc.setAutoRotate(false);
        sc.orbit.azimuth = v.az;
        sc.orbit.tAz = v.az;
        sc.orbit.polar = v.pol;
        sc.orbit.tPol = v.pol;
        sc.orbit.dist = v.dist;
        sc.orbit.tDist = v.dist;
      };
      const step = scanOpts.step ?? 18;
      const xMin = scanOpts.xMin ?? 20;
      const xMax = scanOpts.xMax ?? window.innerWidth - 20;
      const yMin = scanOpts.yMin ?? 76;
      const yMax = scanOpts.yMax ?? window.innerHeight - 130;

      const isCanvasHit = (px: number, py: number): { kind: string; id?: string } | null => {
        const ndcY = 1 - (py / window.innerHeight) * 2;
        if (scanOpts.minNdcY !== undefined && ndcY <= scanOpts.minNdcY) return null;
        const el = document.elementFromPoint(px, py);
        if (!el || el.tagName !== 'CANVAS') return null;
        const hit = sc.pickClient(px, py);
        return kinds.includes(hit.kind) ? hit : null;
      };

      for (const v of candidates) {
        for (let f = 0; f < 3; f++) {
          lockView(v);
          await new Promise<void>((r) => requestAnimationFrame(() => r()));
        }
        lockView(v);
        for (let y = yMin; y <= yMax; y += step) {
          const ndcY = 1 - (y / window.innerHeight) * 2;
          if (scanOpts.minNdcY !== undefined && ndcY <= scanOpts.minNdcY) continue;
          for (let x = xMin; x <= xMax; x += step) {
            const firstHit = isCanvasHit(x, y);
            if (!firstHit) continue;

            const rxMin = Math.max(xMin, x - 24);
            const rxMax = Math.min(xMax, x + 24);
            const ryMin = Math.max(yMin, y - 24);
            const ryMax = Math.min(yMax, y + 24);
            const samples: Array<{ x: number; y: number; hit: { kind: string; id?: string } }> = [];
            for (let ry = ryMin; ry <= ryMax; ry += 6) {
              for (let rx = rxMin; rx <= rxMax; rx += 6) {
                const localHit = isCanvasHit(rx, ry);
                if (localHit) samples.push({ x: rx, y: ry, hit: localHit });
              }
            }
            if (samples.length === 0) {
              samples.push({ x, y, hit: firstHit });
            }

            let sumX = 0;
            let sumY = 0;
            for (const s of samples) {
              sumX += s.x;
              sumY += s.y;
            }
            const cx = Math.round(sumX / samples.length);
            const cy = Math.round(sumY / samples.length);

            let best = samples[0] ?? { x, y, hit: firstHit };
            const centroidHit = isCanvasHit(cx, cy);
            if (centroidHit) {
              best = { x: cx, y: cy, hit: centroidHit };
            } else {
              let bestDistSq = Number.POSITIVE_INFINITY;
              for (const s of samples) {
                const dx = s.x - cx;
                const dy = s.y - cy;
                const d2 = dx * dx + dy * dy;
                if (d2 < bestDistSq) {
                  bestDistSq = d2;
                  best = s;
                }
              }
            }

            lockView(v);
            return {
              x: best.x,
              y: best.y,
              hit: { kind: best.hit.kind, ...(best.hit.id ? { id: best.hit.id } : {}) },
              view: v,
            };
          }
        }
      }
      return null;
    },
    { kinds: [...targetKinds], candidates: [...views], scanOpts: opts },
  );
  if (!result) {
    throw new Error(`Could not locate pick target [${targetKinds.join(', ')}] in canvas views`);
  }
  return result;
}

async function seedMilestoneOrnaments(baseUrl: string, countNeeded: number): Promise<void> {
  const quizCfg = JSON.parse(fs.readFileSync(QUIZ_EXAMPLE_PATH, 'utf8')) as QuizExampleConfig;
  const answers: Record<string, string> = {};
  for (const q of quizCfg.questions) answers[q.id] = q.answer;

  const types = ['ball', 'star', 'bell', 'snowflake', 'gift', 'candy'] as const;
  const colors = ['red', 'gold', 'silver', 'blue', 'pink', 'green', 'purple', 'white'] as const;

  let created = 0;
  let visitorIdx = 0;
  while (created < countNeeded) {
    visitorIdx += 1;
    const ip = `198.51.100.${visitorIdx}`;
    const cookies = new Map<string, string>();
    const saveCookies = (res: Response) => {
      const list = res.headers.getSetCookie();
      for (const entry of list) {
        const pair = entry.split(';')[0] ?? '';
        const eq = pair.indexOf('=');
        if (eq > 0) cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
      }
    };
    const cookieHeader = () => [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');

    const quizRes = await fetch(`${baseUrl}/api/quiz/submit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        'X-Forwarded-For': ip,
      },
      body: JSON.stringify({ answers }),
    });
    if (!quizRes.ok) {
      throw new Error(`milestone25 quiz submit failed for ${ip}: ${quizRes.status}`);
    }
    saveCookies(quizRes);

    for (let slot = 0; slot < 3 && created < countNeeded; slot++) {
      const theta = Number((((created * 2.39996) % (Math.PI * 2)) - Math.PI).toFixed(3));
      const height = Number((0.18 + ((created * 0.13) % 0.68)).toFixed(3));
      const ornRes = await fetch(`${baseUrl}/api/ornaments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Cookie: cookieHeader(),
          'X-Forwarded-For': ip,
        },
        body: JSON.stringify({
          type: types[created % types.length],
          color: colors[created % colors.length],
          theta,
          height,
          radius: 1.05,
          anonymous: true,
        }),
      });
      if (!ornRes.ok) {
        throw new Error(`milestone25 ornament post failed (${created}): ${ornRes.status}`);
      }
      saveCookies(ornRes);
      created += 1;
    }
  }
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
let p03Shots: ReturnType<typeof createShotDir> | null = null;
let t2Shots: ReturnType<typeof createShotDir> | null = null;
let t5Shots: ReturnType<typeof createShotDir> | null = null;
let t8Shots: ReturnType<typeof createShotDir> | null = null;
let t9Shots: ReturnType<typeof createShotDir> | null = null;
let t11Shots: ReturnType<typeof createShotDir> | null = null;

test.beforeAll(async () => {
  p03Shots = createShotDir('v2-p03');
  t2Shots = createShotDir('v2-t2');
  t5Shots = KEEP_TEST_SHOTS ? createShotDir('v2-t5') : null;
  t8Shots = KEEP_TEST_SHOTS ? createShotDir('v2-t8') : null;
  t9Shots = KEEP_TEST_SHOTS ? createShotDir('v2-t9') : null;
  t11Shots = KEEP_TEST_SHOTS ? createShotDir('v2-t11') : null;
  server = await startV2Server();
});

test.afterAll(async () => {
  if (server) {
    await server.stop();
    server = null;
  }
  if (p03Shots) {
    p03Shots.cleanup();
    p03Shots = null;
  }
  if (t2Shots) {
    t2Shots.cleanup();
    t2Shots = null;
  }
  if (t5Shots) {
    t5Shots.cleanup();
    t5Shots = null;
  }
  if (t8Shots) {
    t8Shots.cleanup();
    t8Shots = null;
  }
  if (t9Shots) {
    t9Shots.cleanup();
    t9Shots = null;
  }
  if (t11Shots) {
    t11Shots.cleanup();
    t11Shots = null;
  }
});

test('themes, snow, photo mode, clean shortcut, audio sync, WeChat popup, and easter eggs', async ({
  browser,
}) => {
  const active = server;
  if (!active || !p03Shots) throw new Error('Server or shot dir missing');

  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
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
    await page.goto(`${active.baseUrl}/?quality=saver`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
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

    // 3. Photo mode flow (merge clean view + photo) with WeChat UA long-press popup
    let downloadFired = false;
    page.on('download', () => {
      downloadFired = true;
    });
    for (const segSel of ['#qualitySeg', '#snowSeg', '#trackSeg'] as const) {
      const roles = await page
        .locator(`${segSel} button`)
        .evaluateAll((els) => els.map((el) => el.getAttribute('role')));
      expect(roles.length).toBeGreaterThan(0);
      expect(roles.every((r) => r === 'radio')).toBe(true);
    }
    // Verify #musicToggle / #cleanBtn / #arrangeEggsBtn were removed in T1
    await expect(page.locator('#musicToggle')).toHaveCount(0);
    await expect(page.locator('#cleanBtn')).toHaveCount(0);
    await expect(page.locator('#arrangeEggsBtn')).toHaveCount(0);

    await page.locator('#savePhotoBtn').click();
    await expect(page.locator('#arrangePanel')).toBeHidden();
    await expect(page.locator('#photoShutterBtn')).toBeVisible();
    await expect(page.locator('#photoExitBtn')).toBeVisible();
    await expect(page.locator('#topbar')).toBeHidden();
    await expect(page.locator('#actionBar')).toBeHidden();
    const photoBarSizes = await page.evaluate(() => {
      const bad: string[] = [];
      for (const id of ['photoShutterBtn', 'photoExitBtn']) {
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
      return bad;
    });
    expect(photoBarSizes).toEqual([]);
    await page.screenshot({
      path: path.join(p03Shots.dir, 'photo-mode-360x640.png'),
      fullPage: false,
    });

    // Canvas taps in photo mode must not open business dialogs or quiz
    await page.mouse.click(180, 320);
    await expect(page.locator('#cardPopup')).toBeHidden();
    await expect(page.locator('#letterPanel')).toBeHidden();
    await expect(page.locator('#quizPanel')).toBeHidden();
    await expect(page.locator('#cabinPanel')).toBeHidden();

    // Shutter in WeChat UA opens #photoSavePopup without download
    await page.locator('#photoShutterBtn').click();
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
    await page.screenshot({
      path: path.join(p03Shots.dir, 'photo-save-360x640.png'),
      fullPage: false,
    });

    // Closing #photoSavePopup returns cleanly to photo mode, then #photoExitBtn restores HUD
    await page.locator('#photoSaveClose').click();
    await expect(page.locator('#photoSavePopup')).toBeHidden();
    await expect(page.locator('#photoShutterBtn')).toBeVisible();
    await page.locator('#photoExitBtn').click();
    await expect(page.locator('#photoModeBar')).toBeHidden();
    await expect(page.locator('#photoSavePopup')).toBeHidden();
    await expect(page.locator('#topbar')).toBeVisible();
    await expect(page.locator('#actionBar')).toBeVisible();

    // Verify Escape exits photo mode cleanly and popstate closes popup + photo mode
    await page.locator('#arrangeBtn').click();
    await page.locator('#savePhotoBtn').click();
    await expect(page.locator('#photoModeBar')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#photoModeBar')).toBeHidden();
    await expect(page.locator('#topbar')).toBeVisible();

    await page.locator('#arrangeBtn').click();
    await page.locator('#savePhotoBtn').click();
    await page.locator('#photoShutterBtn').click();
    await expect(page.locator('#photoSavePopup')).toBeVisible();
    await page.evaluate(() => history.back());
    await expect(page.locator('#photoSavePopup')).toBeHidden();
    await expect(page.locator('#photoModeBar')).toBeHidden();
    await expect(page.locator('#topbar')).toBeVisible();

    // 4. Arrange second click closes drawer cleanly + H key quick clean toggle
    await page.locator('#arrangeBtn').click();
    await expect(page.locator('#arrangePanel')).toBeVisible();
    // Invoke #arrangeBtn handler directly because .scrim intentionally sits above #topbar (z-index 39 > 20)
    await page.locator('#arrangeBtn').evaluate((el) => (el as HTMLButtonElement).click());
    await expect(page.locator('#arrangePanel')).toBeHidden();

    await page.keyboard.press('h');
    await expect(page.locator('#cleanExit')).toBeVisible();
    await expect(page.locator('#topbar')).toBeHidden();
    await page.keyboard.press('h');
    await expect(page.locator('#topbar')).toBeVisible();

    // 5. Audio state single source of truth: switching track while muted preserves mute intent
    await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: { music?: { setMuted: (m: boolean) => void } };
      };
      w.__xtree?.music?.setMuted(true);
    });
    await expect(page.locator('#musicBtn')).toHaveClass(/\bmuted\b/);
    await page.locator('#arrangeBtn').click();
    await page.locator('#trackSeg button[data-track="cocoa"]').click();
    const mutedTrackState = await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: { music?: { muted: boolean; current: string } };
      };
      return {
        muted: w.__xtree?.music?.muted,
        current: w.__xtree?.music?.current,
      };
    });
    expect(mutedTrackState.muted).toBe(true);
    expect(mutedTrackState.current).toBe('cocoa');
    await expect(page.locator('#trackSeg button[data-track="cocoa"]')).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(page.locator('#musicBtn')).toHaveClass(/\bmuted\b/);
    await page.locator('#arrangePanel .close-btn').click();

    // 6. Easter eggs via real UI interactions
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

    // Verify musicbox track unlocked in arrange drawer and freely switchable
    await page.locator('#arrangeBtn').click();
    const boxBtn = page.locator('#trackSeg button[data-track="box"]');
    await expect(boxBtn).toHaveText('八音盒');
    await expect(boxBtn).toBeEnabled();
    await expect(boxBtn).toHaveAttribute('aria-checked', 'true');
    await page.locator('#trackSeg button[data-track="snow"]').click();
    await expect(page.locator('#trackSeg button[data-track="snow"]')).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await boxBtn.click();
    await expect(boxBtn).toHaveAttribute('aria-checked', 'true');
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

test('all 13 easter eggs via real interactions and 4 T11 snow micro-interactions', async ({
  browser,
}) => {
  test.setTimeout(process.env.CI ? 360_000 : 180_000);
  const simServer = await startV2Server({ ALLOW_SIM_TIME: '1' });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalRequests: string[] = [];
  const blobRequests: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('blob:')) blobRequests.push(url);
    else if (!url.startsWith(simServer.baseUrl) && !url.startsWith('data:'))
      externalRequests.push(url);
  });

  try {
    // Non-holiday winter night ensures moon is always visible regardless of CI wall-clock hour
    await page.goto(
      `${simServer.baseUrl}/?quality=saver&simTime=${encodeURIComponent('2026-12-20T21:00:00+08:00')}`,
      {
        waitUntil: 'domcontentloaded',
        timeout: 30_000,
      },
    );
    await waitSceneReady(page, true);
    await page.waitForFunction(
      () => {
        const w = window as unknown as {
          __xtree?: {
            scene?: { getDebugSnapshot?: () => { dayPeriod: string; moonVisibility: number } };
            getClockSnapshot?: () => { simActive: boolean };
          };
        };
        const snap = w.__xtree?.scene?.getDebugSnapshot?.();
        return Boolean(
          w.__xtree?.getClockSnapshot?.().simActive === true &&
            snap?.dayPeriod === 'night' &&
            (snap?.moonVisibility ?? 0) >= 0.99,
        );
      },
      { timeout: 20_000 },
    );
    await page.locator('#enterBtn').click();
    await expect(page.locator('#topbar')).toBeVisible();

    const defaultViews: ViewCandidate[] = [{ az: 0.5, pol: 1.34, dist: 11.5 }];
    const propViews: ViewCandidate[] = [
      { az: 0.5, pol: 1.34, dist: 11.5 },
      { az: 0.0, pol: 1.3, dist: 11.5 },
      { az: 1.1, pol: 1.28, dist: 11.0 },
      { az: -0.45, pol: 1.26, dist: 11.5 },
      { az: -1.3, pol: 1.18, dist: 11.5 },
      { az: 2.2, pol: 1.18, dist: 11.5 },
      { az: 0.85, pol: 1.1, dist: 9.5 },
      { az: 1.65, pol: 1.15, dist: 9.5 },
    ];

    // --- 4 T11 snow micro-interactions + snowman / gift / mascot smoke ---
    // Record real rendered .toast-text mutations in-page so 2s auto-dismiss toasts
    // are never missed on slow 2-vCPU CI frames between polling checks.
    await page.evaluate(() => {
      const w = window as unknown as {
        __seenToasts?: string[];
        __toastObserver?: MutationObserver;
      };
      const seen: string[] = [];
      const record = () => {
        const text = document.querySelector('#toast .toast-text')?.textContent?.trim();
        if (text && seen[seen.length - 1] !== text) {
          seen.push(text);
        }
      };
      record();
      const observer = new MutationObserver(record);
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      w.__seenToasts = seen;
      w.__toastObserver = observer;
    });

    try {
      const lampPt = await findPickPoint(page, ['streetlamp'], propViews, {
        step: 14,
        xMin: 680,
        xMax: 1260,
        yMin: 180,
        yMax: 720,
      });
      const expectedLampSequence = [
        { mode: 1, text: '灯效 · 金色流光' },
        { mode: 2, text: '灯效 · 复古彩灯' },
        { mode: 0, text: '灯效 · 暖金星芒' },
      ] as const;
      for (const step of expectedLampSequence) {
        await lockOrbitView(page, lampPt.view);
        const beforeCount = await page.evaluate(
          () => ((window as unknown as { __seenToasts?: string[] }).__seenToasts ?? []).length,
        );
        await page.mouse.click(lampPt.x, lampPt.y);
        await expect
          .poll(() =>
            page.evaluate(() => {
              const w = window as unknown as {
                __xtree?: {
                  scene?: { getDebugSnapshot?: () => { treeLightMode: number } } | null;
                };
              };
              return w.__xtree?.scene?.getDebugSnapshot?.().treeLightMode;
            }),
          )
          .toBe(step.mode);
        await expect
          .poll(() =>
            page.evaluate(
              ({ start, expected }) => {
                const seen = (window as unknown as { __seenToasts?: string[] }).__seenToasts ?? [];
                return seen.slice(start).some((text) => text.includes(expected));
              },
              { start: beforeCount, expected: step.text },
            ),
          )
          .toBe(true);
      }

      const cocoaPt = await findPickPoint(
        page,
        ['cocoa'],
        [
          { az: 0.5, pol: 1.3, dist: 10.2 },
          { az: 0.9, pol: 1.24, dist: 9.2 },
          { az: 1.25, pol: 1.22, dist: 8.6 },
          { az: 0.25, pol: 1.28, dist: 9.4 },
        ],
        { step: 10, xMin: 560, xMax: 1260, yMin: 260, yMax: 730 },
      );
      await lockOrbitView(page, cocoaPt.view);
      const cocoaBeforeCount = await page.evaluate(
        () => ((window as unknown as { __seenToasts?: string[] }).__seenToasts ?? []).length,
      );
      await page.mouse.click(cocoaPt.x, cocoaPt.y);
      await expect
        .poll(() =>
          page.evaluate(
            ({ start, expected }) => {
              const seen = (window as unknown as { __seenToasts?: string[] }).__seenToasts ?? [];
              return seen.slice(start).some((text) => text.includes(expected));
            },
            { start: cocoaBeforeCount, expected: '热可可还是温的' },
          ),
        )
        .toBe(true);
    } finally {
      await page.evaluate(() => {
        const w = window as unknown as {
          __seenToasts?: string[];
          __toastObserver?: MutationObserver;
        };
        w.__toastObserver?.disconnect();
        w.__toastObserver = undefined;
        w.__seenToasts = undefined;
      });
    }

    const robinPt = await findPickPoint(
      page,
      ['robin'],
      [
        { az: 0.5, pol: 1.3, dist: 10.2 },
        { az: 0.9, pol: 1.24, dist: 9.2 },
        { az: 1.25, pol: 1.22, dist: 8.6 },
        { az: 0.25, pol: 1.28, dist: 9.4 },
      ],
      { step: 10, xMin: 560, xMax: 1260, yMin: 260, yMax: 730 },
    );
    await page.mouse.click(robinPt.x, robinPt.y);

    const chimneyPt = await findPickPoint(
      page,
      ['chimney'],
      [
        { az: 0.5, pol: 1.28, dist: 11.5 },
        { az: -0.35, pol: 1.22, dist: 11.5 },
        { az: -1.1, pol: 1.15, dist: 11.5 },
        { az: 2.35, pol: 1.15, dist: 11.5 },
        { az: 0.9, pol: 1.05, dist: 11.5 },
      ],
      { step: 12, xMin: 40, xMax: 1240, yMin: 80, yMax: 700 },
    );
    await page.mouse.click(chimneyPt.x, chimneyPt.y);

    const snowmanPt = await findPickPoint(page, ['snowman'], propViews, {
      step: 14,
      xMin: 200,
      xMax: 1240,
      yMin: 200,
      yMax: 730,
    });
    await page.mouse.click(snowmanPt.x, snowmanPt.y);

    const giftPt = await findPickPoint(page, ['gift'], defaultViews, {
      step: 14,
      xMin: 300,
      xMax: 980,
      yMin: 340,
      yMax: 730,
    });
    await page.mouse.click(giftPt.x, giftPt.y);

    // 3D bear replaces deleted 2D #mascot button (bubble cooldown + non-repeating lines)
    await expect(page.locator('#mascot')).toHaveCount(0);
    const mascotPt = await findPickPoint(page, ['mascot'], propViews, {
      step: 14,
      xMin: 80,
      xMax: 1120,
      yMin: 180,
      yMax: 730,
    });
    await lockOrbitView(page, mascotPt.view);
    await page.mouse.click(mascotPt.x, mascotPt.y);
    await expect(page.locator('#mascotBubble')).toBeVisible();
    const bubble1 = ((await page.locator('#mascotBubble').textContent()) ?? '').trim();
    expect(bubble1.length).toBeGreaterThan(0);
    // Cooldown (< 1200ms) keeps the same bubble without spamming
    await page.waitForTimeout(200);
    await page.mouse.click(mascotPt.x, mascotPt.y);
    await expect(page.locator('#mascotBubble')).toHaveText(bubble1);
    // After cooldown expires, next valid click must not repeat the immediately preceding line
    await page.waitForTimeout(1150);
    await page.mouse.click(mascotPt.x, mascotPt.y);
    await expect(page.locator('#mascotBubble')).toBeVisible();
    const bubble2 = ((await page.locator('#mascotBubble').textContent()) ?? '').trim();
    expect(bubble2).not.toBe(bubble1);
    await page.waitForTimeout(1300);
    await page.mouse.click(mascotPt.x, mascotPt.y);
    await expect(page.locator('#mascotBubble')).toBeVisible();
    const bubble3 = ((await page.locator('#mascotBubble').textContent()) ?? '').trim();
    expect(bubble3).not.toBe(bubble2);

    // --- Eggs 1-4: DOM / letter triggers ---
    await rapidTap(page, page.locator('#topbar h1'), 5); // merry
    await rapidTap(page, page.locator('#countdown'), 3); // shake
    await rapidTap(page, page.locator('#musicBtn'), 5); // musicbox

    await page.locator('#letterBtn').click();
    await expect(page.locator('#letterPanel')).toBeVisible();
    await page.locator('#letterInput').fill('祝大家圣诞快乐，平安健康！');
    await page.locator('#letterSubmitBtn').click(); // keyword
    await expect(page.locator('#eggCounter')).toHaveText('4/13', { timeout: 10_000 });

    // --- Egg 5: star5 (5x tap topper star) ---
    const starPt = await findPickPoint(page, ['star'], defaultViews, {
      step: 10,
      xMin: 480,
      xMax: 800,
      yMin: 70,
      yMax: 320,
    });
    for (let i = 0; i < 5; i++) {
      await page.mouse.click(starPt.x, starPt.y);
      if (i < 4) await page.waitForTimeout(55);
    }
    await expect(page.locator('#eggCounter')).toHaveText('5/13');

    // --- Egg 6: moon (tap -> meteor -> tap again during flight -> cardPopup) ---
    const moonPt = await findPickPoint(
      page,
      ['moon'],
      [
        { az: 0.5, pol: 1.34, dist: 11.5 },
        { az: 0.0, pol: 1.34, dist: 11.5 },
        { az: -0.5, pol: 1.34, dist: 11.5 },
        { az: 1.0, pol: 1.34, dist: 11.5 },
      ],
      { step: 14, xMin: 40, xMax: 1240, yMin: 60, yMax: 420 },
    );
    await page.mouse.click(moonPt.x, moonPt.y);
    await page.waitForFunction(
      () => {
        const w = window as unknown as {
          __xtree?: { scene?: { isShooting?: boolean } | null };
        };
        return w.__xtree?.scene?.isShooting === true;
      },
      { timeout: 10_000 },
    );
    await page.mouse.click(moonPt.x, moonPt.y);
    await expect(page.locator('#cardPopup')).toBeVisible();
    await page.locator('#cardClose').click();
    await expect(page.locator('#cardPopup')).toBeHidden();
    await expect(page.locator('#eggCounter')).toHaveText('6/13');

    // --- Egg 7: sign (3x tap signpost -> cardPopup "— 木牌") ---
    const signPt = await findPickPoint(page, ['sign'], propViews, {
      step: 12,
      xMin: 120,
      xMax: 1220,
      yMin: 220,
      yMax: 730,
    });
    for (let i = 0; i < 3; i++) {
      await page.mouse.click(signPt.x, signPt.y);
      if (i < 2) await page.waitForTimeout(55);
    }
    await expect(page.locator('#cardPopup')).toBeVisible();
    await expect(page.locator('#cardAuthor')).toContainText('— 木牌');
    await page.locator('#cardClose').click();
    await expect(page.locator('#cardPopup')).toBeHidden();
    await expect(page.locator('#eggCounter')).toHaveText('7/13');

    // --- Egg 8: aurora (double-click high sky ndcY > -0.1) ---
    const skyPt = await findPickPoint(page, ['sky', 'none'], defaultViews, {
      step: 24,
      minNdcY: 0.2,
      xMin: 860,
      xMax: 1220,
      yMin: 90,
      yMax: 240,
    });
    await page.mouse.click(skyPt.x, skyPt.y);
    await page.waitForTimeout(60);
    await page.mouse.click(skyPt.x, skyPt.y);
    await expect(page.locator('#eggCounter')).toHaveText('8/13');

    // --- Egg 9: candle (real long-press >= 720ms on canvas) ---
    await page.mouse.move(skyPt.x, skyPt.y);
    await page.mouse.down();
    await page.waitForTimeout(820);
    await page.mouse.up();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const w = window as unknown as {
            __xtree?: { scene?: { candleMode?: boolean } | null };
          };
          return w.__xtree?.scene?.candleMode === true;
        }),
      )
      .toBe(true);
    await expect(page.locator('#eggCounter')).toHaveText('9/13');

    // --- Egg 10: fastspin (large single-jump horizontal fling so slow frames keep |azVel| > 2.7) ---
    for (let attempt = 0; attempt < 3; attempt++) {
      const forward = attempt % 2 === 0;
      const startX = forward ? 1220 : 60;
      const seedX = forward ? 1205 : 75;
      const endX = forward ? 60 : 1220;
      await page.mouse.move(startX, 320);
      await page.mouse.down();
      await page.mouse.move(seedX, 320);
      await page.mouse.move(endX, 320);
      await page.mouse.up();
      const text = await page.locator('#eggCounter').textContent();
      if (text?.trim() === '10/13') break;
      await page.waitForTimeout(120);
    }
    await expect(page.locator('#eggCounter')).toHaveText('10/13');

    // --- Egg 11: santa (ensure fresh or active interactive flight -> lock hero -> real click -> cardPopup) ---
    const santaInteractiveTimeout = process.env.CI ? 90_000 : 35_000;
    const santaRelaunchWaitTimeout = process.env.CI ? 60_000 : 25_000;
    const santaHeroView: ViewCandidate = { az: 0.5, pol: 1.34, dist: 11.5 };

    const ensureSantaInteractive = async (): Promise<void> => {
      const phase = await page.evaluate(() => {
        const w = window as unknown as {
          __xtree?: {
            scene?: { getDebugSnapshot?: () => { santaPhase: string } } | null;
          };
        };
        return w.__xtree?.scene?.getDebugSnapshot?.().santaPhase ?? 'idle';
      });
      if (phase === 'depart') {
        await page.waitForFunction(
          () => {
            const w = window as unknown as {
              __xtree?: {
                scene?: { getDebugSnapshot?: () => { santaPhase: string } } | null;
              };
            };
            const p = w.__xtree?.scene?.getDebugSnapshot?.().santaPhase;
            return p === 'cooldown' || p === 'idle';
          },
          { timeout: santaRelaunchWaitTimeout },
        );
      }
      await page.evaluate(() => {
        const w = window as unknown as {
          __xtree?: {
            scene?: {
              getDebugSnapshot?: () => { santaPhase: string };
              launchSanta: () => void;
            } | null;
          };
        };
        const sc = w.__xtree?.scene;
        if (!sc) throw new Error('scene missing');
        const cur = sc.getDebugSnapshot?.().santaPhase;
        if (cur === 'idle' || cur === 'cooldown') {
          sc.launchSanta();
        }
      });
      await page.waitForFunction(
        () => {
          const w = window as unknown as {
            __xtree?: {
              scene?: { getDebugSnapshot?: () => { santaInteractive: boolean } } | null;
            };
          };
          return w.__xtree?.scene?.getDebugSnapshot?.().santaInteractive === true;
        },
        { timeout: santaInteractiveTimeout },
      );
      await lockOrbitView(page, santaHeroView);
    };

    await ensureSantaInteractive();

    let santaClicked = false;
    const santaDeadline = Date.now() + (process.env.CI ? 60_000 : 30_000);
    while (!santaClicked && Date.now() < santaDeadline) {
      await lockOrbitView(page, santaHeroView);
      const scan = await page.evaluate(() => {
        const w = window as unknown as {
          __xtree?: {
            scene?: {
              getDebugSnapshot?: () => { santaPhase: string; santaInteractive: boolean };
              pickClient: (x: number, y: number) => { kind: string };
            } | null;
          };
        };
        const sc = w.__xtree?.scene;
        if (!sc) return { phase: 'idle', pt: null as { x: number; y: number } | null };
        const snap = sc.getDebugSnapshot?.();
        const phase = snap?.santaPhase ?? 'idle';
        if (!snap?.santaInteractive) {
          return { phase, pt: null as { x: number; y: number } | null };
        }
        let sumX = 0;
        let sumY = 0;
        let hits = 0;
        for (let y = 44; y <= 440; y += 14) {
          for (let x = 60; x <= 1220; x += 20) {
            const el = document.elementFromPoint(x, y);
            if (!el || el.tagName !== 'CANVAS') continue;
            if (sc.pickClient(x, y).kind === 'santa') {
              sumX += x;
              sumY += y;
              hits += 1;
            }
          }
        }
        return {
          phase,
          pt: hits > 0 ? { x: Math.round(sumX / hits), y: Math.round(sumY / hits) } : null,
        };
      });

      if (scan.phase !== 'interactive') {
        await ensureSantaInteractive();
        continue;
      }
      if (scan.pt) {
        await page.mouse.click(scan.pt.x, scan.pt.y);
        if (
          await page
            .locator('#cardPopup')
            .isVisible()
            .catch(() => false)
        ) {
          santaClicked = true;
          break;
        }
      }
      await page.waitForTimeout(160);
    }
    expect(santaClicked).toBe(true);
    await expect(page.locator('#cardAuthor')).toContainText('圣诞老人');
    await page.locator('#cardClose').click();
    await expect(page.locator('#cardPopup')).toBeHidden();
    await expect(page.locator('#eggCounter')).toHaveText('11/13');

    // --- Egg 12: zoom (real wheel zoom-in until orbitDist <= 7.3) ---
    await page.mouse.move(640, 380);
    for (let i = 0; i < 60; i++) {
      await page.mouse.wheel(0, -120);
      const dist = await page.evaluate(() => {
        const w = window as unknown as {
          __xtree?: { scene?: { orbitDist?: number } | null };
        };
        return w.__xtree?.scene?.orbitDist ?? 99;
      });
      if (dist <= 7.3) break;
      await page.waitForTimeout(15);
    }
    await expect(page.locator('#eggCounter')).toHaveText('12/13');

    // --- Egg 13: milestone25 (8 virtual visitors x 3 ornaments = 24 + 1 system = 25 via SSE) ---
    await seedMilestoneOrnaments(simServer.baseUrl, 24);
    await expect(page.locator('#ornamentCount')).toHaveText('25', { timeout: 20_000 });
    await expect(page.locator('#eggCounter')).toHaveText('13/13', { timeout: 10_000 });

    // Final verification: egg list modal + localStorage keys
    await page.locator('#eggPill').click();
    await expect(page.locator('#eggPanel')).toBeVisible();
    await expect(page.locator('#eggList .egg-row')).toHaveCount(13);
    await expect(page.locator('#eggList .egg-row.got')).toHaveCount(13);

    const storedEggs = await page.evaluate(
      () => JSON.parse(localStorage.getItem('xtree-eggs') ?? '[]') as string[],
    );
    for (const key of ALL_EGG_KEYS) {
      expect(storedEggs, `missing egg key ${key}`).toContain(key);
    }

    expect(blobRequests).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
    await simServer.stop();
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
  if (!p03Shots) throw new Error('Shot dir missing');
  const nightServer = await startV2Server({ ALLOW_SIM_TIME: '1' });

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
    if (
      !url.startsWith(nightServer.baseUrl) &&
      !url.startsWith('data:') &&
      !url.startsWith('blob:')
    ) {
      externalRequests.push(url);
    }
  });

  try {
    const shotCases = [
      { name: 'standard', azimuth: 0.5, polar: 1.34, shot: 'meteor-standard-1280x800.png' },
      { name: 'topdown', azimuth: 0.5, polar: 0.65, shot: 'meteor-topdown-1280x800.png' },
    ] as const;

    for (const c of shotCases) {
      await page.goto(`${nightServer.baseUrl}/?simTime=2026-12-24T21:00:00+08:00`, {
        waitUntil: 'domcontentloaded',
        timeout: 30_000,
      });
      await waitSceneReady(page);
      await page.locator('#enterBtn').click();
      await expect(page.locator('#topbar')).toBeVisible();

      const samples = await sampleMeteorBounds(page, c.azimuth, c.polar, false, 10);
      assertHighSkyBounds(samples, `${c.name} fromMoon=false`);
      await page.waitForTimeout(350);
      await page.screenshot({ path: path.join(p03Shots.dir, c.shot), fullPage: false });
    }

    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
    await nightServer.stop();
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

test('simTime isolation in production (anonymous ignored, __xtree read-only, admin preview allowed)', async ({
  browser,
}) => {
  const prodServer = await startV2Server();
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  try {
    // 1. Ordinary anonymous visitor in production with ALLOW_SIM_TIME unset
    const mePromise = page.waitForResponse((res) => res.url().endsWith('/api/me'));
    await page.goto(`${prodServer.baseUrl}/?quality=saver&simTime=2026-12-24T20:00:00+08:00`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    const anonMe = (await (await mePromise).json()) as {
      isAdmin: boolean;
      allowSimTime: boolean;
      serverNowMs: number;
    };
    expect(anonMe.isAdmin).toBe(false);
    expect(anonMe.allowSimTime).toBe(false);
    expect(anonMe.serverNowMs).toBeGreaterThan(0);

    await waitSceneReady(page);
    await page.locator('#enterBtn').click();
    await expect(page.locator('#topbar')).toBeVisible();

    const surface = await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: Record<string, unknown> & {
          getClockSnapshot?: () => { simActive: boolean; phase: string };
        };
      };
      const api = w.__xtree;
      return {
        simActive: api?.getClockSnapshot?.().simActive ?? null,
        hasSetSimTime: typeof api?.setSimTime !== 'undefined',
        hasFindEgg: typeof api?.findEgg !== 'undefined',
        hasOpenSheet: typeof api?.openSheet !== 'undefined',
        hasApplyTheme: typeof api?.applyTheme !== 'undefined',
        hasSetSnowLevel: typeof api?.setSnowLevel !== 'undefined',
        hasCapturePhoto: typeof api?.capturePhoto !== 'undefined',
        hasGetClockSnapshot: typeof api?.getClockSnapshot === 'function',
      };
    });
    expect(surface).toEqual({
      simActive: false,
      hasSetSimTime: false,
      hasFindEgg: false,
      hasOpenSheet: false,
      hasApplyTheme: false,
      hasSetSnowLevel: false,
      hasCapturePhoto: false,
      hasGetClockSnapshot: true,
    });

    // 2. Authenticate admin inside the same browser context -> simTime preview is authorized
    const setupStatus = await page.evaluate(async () => {
      const res = await fetch('/api/auth/setup', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'AdminSimPreview1' }),
      });
      return res.status;
    });
    expect(setupStatus).toBe(201);

    const adminMePromise = page.waitForResponse((res) => res.url().endsWith('/api/me'));
    await page.goto(`${prodServer.baseUrl}/?quality=saver&simTime=2026-12-24T20:00:00+08:00`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    const adminMe = (await (await adminMePromise).json()) as {
      isAdmin: boolean;
      allowSimTime: boolean;
    };
    expect(adminMe.isAdmin).toBe(true);
    expect(adminMe.allowSimTime).toBe(true);

    await waitSceneReady(page);
    await page.locator('#enterBtn').click();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const w = window as unknown as {
            __xtree?: { getClockSnapshot?: () => { simActive: boolean; phase: string } };
          };
          return w.__xtree?.getClockSnapshot?.();
        }),
      )
      .toMatchObject({ simActive: true, phase: 'christmas_eve' });
    await expect(page.locator('#countdown')).toContainText('平安夜');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
    await prodServer.stop();
  }
});

test('annual countdown phases, midnight rollovers, off-season toggle, triple-tap egg & 360x640 shots', async ({
  browser,
}) => {
  test.setTimeout(process.env.CI ? 240_000 : 180_000);
  if (!t2Shots) throw new Error('T2 shot dir missing');
  const simServer = await startV2Server({ ALLOW_SIM_TIME: '1' });
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  const openAtSim = async (iso: string, waitFullScene = false) => {
    const mePromise = page.waitForResponse((res) => res.url().endsWith('/api/me'));
    await page.goto(`${simServer.baseUrl}/?quality=saver&simTime=${iso}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    await mePromise;
    if (waitFullScene) {
      await waitSceneReady(page);
    } else {
      await expect(page.locator('#enterBtn')).toBeVisible();
    }
    await page.locator('#enterBtn').click();
    await expect(page.locator('#countdown')).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const w = window as unknown as {
            __xtree?: { getClockSnapshot?: () => { simActive: boolean } };
          };
          return w.__xtree?.getClockSnapshot?.().simActive === true;
        }),
      )
      .toBe(true);
  };

  try {
    // 1. 2026-12-23T12:00:00+08:00 -> full December countdown (ticks live from 1d 12h 0m -> 1d 11h 59m)
    await openAtSim('2026-12-23T12:00:00+08:00');
    await expect(page.locator('#countdown')).toHaveAttribute('data-phase', 'december_countdown');
    await expect(page.locator('#countdown')).toContainText(/距圣诞还有 1 天 (12 时|11 时 59 分)/);

    // 2. 2026-12-24 Eve shot
    await openAtSim('2026-12-24T20:15:30+08:00', true);
    await expect(page.locator('#countdown')).toHaveAttribute('data-phase', 'christmas_eve');
    await expect(page.locator('#countdown')).toContainText('平安夜 · 距零点还有');
    await page.screenshot({
      path: path.join(t2Shots.dir, 'countdown-eve-360x640.png'),
      fullPage: false,
    });

    // 3. Midnight rollover: 12/24 23:59:52 -> 12/25 00:00:00 without reload
    await openAtSim('2026-12-24T23:59:52+08:00');
    await expect(page.locator('#countdown')).toHaveAttribute('data-phase', 'christmas_eve');
    await expect(page.locator('#countdown')).toContainText('平安夜');
    await expect(page.locator('#countdown')).toHaveAttribute('data-phase', 'christmas_day', {
      timeout: 12_000,
    });
    await expect(page.locator('#countdown')).toHaveText('圣诞快乐');

    // 4. 2026-12-25 Christmas Day shot
    await openAtSim('2026-12-25T12:00:00+08:00', true);
    await expect(page.locator('#countdown')).toHaveAttribute('data-phase', 'christmas_day');
    await expect(page.locator('#countdown')).toHaveText('圣诞快乐');
    await page.screenshot({
      path: path.join(t2Shots.dir, 'countdown-xmas-360x640.png'),
      fullPage: false,
    });

    // 5. Midnight rollover: 12/25 23:59:52 -> 12/26 00:00:00 (rolls targetYear to 2027) without reload
    await openAtSim('2026-12-25T23:59:52+08:00');
    await expect(page.locator('#countdown')).toHaveAttribute('data-phase', 'christmas_day');
    await expect(page.locator('#countdown')).toHaveAttribute('data-phase', 'off_season', {
      timeout: 12_000,
    });
    await expect(page.locator('#countdown')).toContainText('距下一次亮灯还有');
    const rolledYear = await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: { getClockSnapshot?: () => { targetYear: number } };
      };
      return w.__xtree?.getClockSnapshot?.().targetYear;
    });
    expect(rolledYear).toBe(2027);

    // 6. 2026-12-26 off-season collapsed/expanded toggle + shots + triple-tap shake egg
    await openAtSim('2026-12-26T10:00:00+08:00', true);
    const cd = page.locator('#countdown');
    await expect(cd).toHaveAttribute('data-phase', 'off_season');
    await expect(cd).toHaveAttribute('aria-expanded', 'false');
    await expect(cd).toContainText('距下一次亮灯还有 363 天');
    await expect(cd).not.toContainText('时');
    await page.screenshot({
      path: path.join(t2Shots.dir, 'countdown-offseason-360x640.png'),
      fullPage: false,
    });

    await cd.click();
    await expect(cd).toHaveAttribute('aria-expanded', 'true');
    await expect(cd).toContainText('距 2027 圣诞还有 363 天');
    await expect(cd).toContainText('时');
    await expect(cd).toContainText('分');
    await expect(cd).toContainText('秒');
    await page.screenshot({
      path: path.join(t2Shots.dir, 'countdown-offseason-expanded-360x640.png'),
      fullPage: false,
    });

    await cd.click();
    await expect(cd).toHaveAttribute('aria-expanded', 'false');
    await expect(cd).toContainText('距下一次亮灯还有 363 天');

    // Wait past the 1200ms burst window, then verify rapid 3-tap triggers shake egg and restores collapsed state
    await page.waitForTimeout(1300);
    await rapidTap(page, cd, 3);
    await expect(page.locator('#eggCounter')).toHaveText('1/13');
    await expect(cd).toHaveAttribute('aria-expanded', 'false');

    // 7. 2026-12-31 year-end check -> still targets 2027 Christmas
    await openAtSim('2026-12-31T22:00:00+08:00');
    await expect(page.locator('#countdown')).toHaveAttribute('data-phase', 'off_season');
    await expect(page.locator('#countdown')).toContainText('距下一次亮灯还有 358 天');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
    await simServer.stop();
  }
});

test('T5 Christmas exclusives: non-12/25 gating, production isolation, 12/25 card, DB-unique annual gift, ornament stamp & holiday stamps', async ({
  browser,
}) => {
  test.setTimeout(process.env.CI ? 240_000 : 180_000);
  const desktopViewport = KEEP_TEST_SHOTS
    ? { width: 1280, height: 800 }
    : { width: 640, height: 400 };
  const sceneQuality = KEEP_TEST_SHOTS ? 'balanced' : 'saver';

  // 1. Non-Christmas day (2026-12-24): annual gift strictly hidden & non-pickable, no annual card
  const eveServer = await startV2Server({
    NODE_ENV: 'test',
    TEST_SERVER_NOW_MS: String(Date.parse('2026-12-24T21:00:00+08:00')),
  });
  const eveCtx = await browser.newContext({
    viewport: desktopViewport,
    deviceScaleFactor: 1,
  });
  const evePage = await eveCtx.newPage();
  try {
    const eveMePromise = evePage.waitForResponse((r) => r.url().endsWith('/api/me'));
    await evePage.goto(`${eveServer.baseUrl}/?quality=saver`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    await eveMePromise;
    await waitSceneReady(evePage);
    await evePage.locator('#enterBtn').click();
    await expect(evePage.locator('#topbar')).toBeVisible();
    await expect(evePage.locator('#cardPopup')).toBeHidden();

    const eveCheck = await evePage.evaluate(() => {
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
            getDebugSnapshot?: () => {
              annualGiftVisible: boolean;
              annualGiftClaimed: boolean;
            };
          } | null;
        };
      };
      const sc = w.__xtree?.scene;
      let annualGiftHits = 0;
      if (sc) {
        sc.setAutoRotate(false);
        sc.orbit.azimuth = 0.5;
        sc.orbit.tAz = 0.5;
        for (let y = 80; y < window.innerHeight - 60; y += 20) {
          for (let x = 20; x < window.innerWidth - 20; x += 20) {
            if (sc.pickClient(x, y).kind === 'annual-gift') annualGiftHits += 1;
          }
        }
      }
      return {
        snap: sc?.getDebugSnapshot?.() ?? null,
        annualGiftHits,
      };
    });
    expect(eveCheck.snap?.annualGiftVisible).toBe(false);
    expect(eveCheck.annualGiftHits).toBe(0);
  } finally {
    await eveCtx.close();
    await eveServer.stop();
  }

  // 2. Production isolation: anonymous visitor crafting ?simTime=2026-12-25 cannot unlock gift/card or claim
  const prodServer = await startV2Server({
    NODE_ENV: 'production',
    TEST_SERVER_NOW_MS: String(Date.parse('2026-12-25T20:00:00+08:00')),
  });
  const prodCtx = await browser.newContext({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  const prodPage = await prodCtx.newPage();
  try {
    const prodMePromise = prodPage.waitForResponse((r) => r.url().endsWith('/api/me'));
    await prodPage.goto(
      `${prodServer.baseUrl}/?quality=saver&simTime=${encodeURIComponent('2026-12-25T20:00:00+08:00')}`,
      { waitUntil: 'domcontentloaded', timeout: 30_000 },
    );
    const prodMe = (await (await prodMePromise).json()) as {
      allowSimTime: boolean;
      holiday: { phase: string; annualGiftAvailable: boolean };
    };
    expect(prodMe.allowSimTime).toBe(false);

    if (prodMe.holiday.phase !== 'christmas_day') {
      await waitSceneReady(prodPage);
      await prodPage.locator('#enterBtn').click();
      await expect(prodPage.locator('#topbar')).toBeVisible();
      await expect(prodPage.locator('#cardPopup')).toBeHidden();
      const prodState = await prodPage.evaluate(async () => {
        const w = window as unknown as {
          __xtree?: {
            scene?: { getDebugSnapshot?: () => { annualGiftVisible: boolean } } | null;
          };
        };
        const res = await fetch('/api/holiday/gift/claim', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ preview: true }),
        });
        const body = (await res.json()) as { code?: string };
        return {
          annualGiftVisible: w.__xtree?.scene?.getDebugSnapshot?.().annualGiftVisible ?? null,
          claimStatus: res.status,
          claimCode: body.code ?? null,
        };
      });
      expect(prodState.annualGiftVisible).toBe(false);
      expect(prodState.claimStatus).toBe(403);
      expect(prodState.claimCode).toBe('HOLIDAY_NOT_ACTIVE');
    }
  } finally {
    await prodCtx.close();
    await prodServer.stop();
  }

  // 3. Authoritative 12/25 Christmas Day server (via non-production TEST_SERVER_NOW_MS)
  const xmasServer = await startV2Server({
    NODE_ENV: 'test',
    TEST_SERVER_NOW_MS: String(Date.parse('2026-12-25T20:00:00+08:00')),
  });

  // 3a. Desktop hero & closeup shots of tree-base annual gift box (when KEEP_TEST_SHOTS=1)
  if (KEEP_TEST_SHOTS && t5Shots) {
    const deskCtx = await browser.newContext({
      viewport: desktopViewport,
      deviceScaleFactor: 1,
    });
    const deskPage = await deskCtx.newPage();
    try {
      const meP = deskPage.waitForResponse((r) => r.url().endsWith('/api/me'));
      await deskPage.goto(`${xmasServer.baseUrl}/?quality=${sceneQuality}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30_000,
      });
      await meP;
      await waitSceneReady(deskPage, true);
      await deskPage.locator('#enterBtn').click();
      await expect(deskPage.locator('#cardPopup')).toBeVisible({ timeout: 15_000 });
      await deskPage.locator('#cardClose').click();
      await expect(deskPage.locator('#cardPopup')).toBeHidden();

      await lockOrbitView(deskPage, { az: 0.5, pol: 1.34, dist: 11.5 });
      await deskPage.waitForTimeout(300);
      await deskPage.screenshot({
        path: path.join(t5Shots.dir, 'annual-gift-tree-1280x800.png'),
        fullPage: false,
      });

      // Press H to toggle clean view so HUD never obscures the close-up gift box
      await deskPage.keyboard.press('h');
      await expect(deskPage.locator('#cleanExit')).toBeVisible();
      await deskPage.evaluate(async () => {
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
              viewTargetY: number;
              tViewTargetY: number;
            } | null;
          };
        };
        const sc = w.__xtree?.scene;
        if (!sc) return;
        const apply = () => {
          sc.setAutoRotate(false);
          sc.orbit.azimuth = -0.35;
          sc.orbit.tAz = -0.35;
          sc.orbit.polar = 1.24;
          sc.orbit.tPol = 1.24;
          sc.orbit.dist = 6.2;
          sc.orbit.tDist = 6.2;
          sc.viewTargetY = 0.55;
          sc.tViewTargetY = 0.55;
        };
        for (let i = 0; i < 6; i++) {
          apply();
          await new Promise<void>((r) => requestAnimationFrame(() => r()));
        }
        apply();
      });
      await deskPage.screenshot({
        path: path.join(t5Shots.dir, 'annual-gift-closeup-1280x800.png'),
        fullPage: false,
      });
      await deskPage.keyboard.press('h');
    } finally {
      await deskCtx.close();
    }
  }

  // 3b. Mobile 360x640 end-to-end authoritative 12/25 flow
  const mobileCtx = await browser.newContext({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  const page = await mobileCtx.newPage();
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalRequests: string[] = [];
  const blobRequests: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('blob:')) blobRequests.push(url);
    else if (!url.startsWith(xmasServer.baseUrl) && !url.startsWith('data:')) {
      externalRequests.push(url);
    }
  });

  try {
    // First entry on 2026-12-25 -> annual Christmas card appears with 2026 & real ornament count
    const me1 = page.waitForResponse((r) => r.url().endsWith('/api/me'));
    await page.goto(`${xmasServer.baseUrl}/?quality=${sceneQuality}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    await me1;
    await waitSceneReady(page);
    await page.locator('#enterBtn').click();
    await expect(page.locator('#cardPopup')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#cardBadge')).toContainText('2026');
    await expect(page.locator('#cardText')).toContainText('1 件');

    if (KEEP_TEST_SHOTS && t5Shots) {
      await page.waitForFunction(
        () => {
          const el = document.querySelector('#cardPopup .card');
          return el !== null && Number.parseFloat(getComputedStyle(el).opacity) > 0.98;
        },
        { timeout: 10_000 },
      );
      await page.screenshot({
        path: path.join(t5Shots.dir, 'xmas-card-360x640.png'),
        fullPage: false,
      });
    }
    await page.locator('#cardClose').click();
    await expect(page.locator('#cardPopup')).toBeHidden();

    // Reload -> annual Christmas card does NOT pop a second time in the same year
    const me2 = page.waitForResponse((r) => r.url().endsWith('/api/me'));
    await page.goto(`${xmasServer.baseUrl}/?quality=saver`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    await me2;
    await waitSceneReady(page);
    await page.locator('#enterBtn').click();
    await expect(page.locator('#topbar')).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page.locator('#cardPopup')).toBeHidden();

    // Locate and click 3D annual gift box -> DB claim succeeds (200) & opens blessing card
    const giftSnapBefore = await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: {
          scene?: {
            getDebugSnapshot?: () => {
              annualGiftVisible: boolean;
              annualGiftClaimed: boolean;
            };
          } | null;
        };
      };
      return w.__xtree?.scene?.getDebugSnapshot?.() ?? null;
    });
    expect(giftSnapBefore).toMatchObject({ annualGiftVisible: true, annualGiftClaimed: false });

    const giftViews: ViewCandidate[] = [
      { az: -0.2, pol: 1.3, dist: 12.0 },
      { az: 0.35, pol: 1.32, dist: 14.5 },
      { az: -0.55, pol: 1.28, dist: 10.5 },
    ];
    const giftPt = await findPickPoint(page, ['annual-gift'], giftViews, {
      step: 12,
      yMin: 80,
      yMax: 520,
    });
    await lockOrbitView(page, giftPt.view);

    const claimRespPromise = page.waitForResponse(
      (r) => r.url().endsWith('/api/holiday/gift/claim') && r.request().method() === 'POST',
    );
    await page.mouse.click(giftPt.x, giftPt.y);
    const claimResp = await claimRespPromise;
    expect(claimResp.status()).toBe(200);
    const claimJson = (await claimResp.json()) as { preview: boolean; year: number };
    expect(claimJson.preview).toBe(false);
    expect(claimJson.year).toBe(2026);

    await expect(page.locator('#cardPopup')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#cardHolidayBadge')).toContainText('2026 年度限定礼盒');
    if (KEEP_TEST_SHOTS && t5Shots) {
      await page.waitForTimeout(450);
      await page.screenshot({
        path: path.join(t5Shots.dir, 'annual-gift-opened-360x640.png'),
        fullPage: false,
      });
    }
    await page.locator('#cardClose').click();
    await expect(page.locator('#cardPopup')).toBeHidden();

    // Reload -> /api/me confirms annualGiftClaimed=true, and direct duplicate claim hits server 409防重领
    const me3 = page.waitForResponse((r) => r.url().endsWith('/api/me'));
    await page.goto(`${xmasServer.baseUrl}/?quality=saver`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    const me3Json = (await (await me3).json()) as {
      holiday: { annualGiftClaimed: boolean; year: number };
    };
    expect(me3Json.holiday.annualGiftClaimed).toBe(true);
    expect(me3Json.holiday.year).toBe(2026);
    await waitSceneReady(page);
    await page.locator('#enterBtn').click();

    // Verify server enforces 409 ALREADY_CLAIMED using the exact same browser cookie jar
    const dupRes = await page.request.post(`${xmasServer.baseUrl}/api/holiday/gift/claim`, {
      data: {},
      headers: { Origin: xmasServer.baseUrl },
    });
    expect(dupRes.status()).toBe(409);
    const dupBody = (await dupRes.json()) as { code?: string };
    expect(dupBody.code).toBe('ALREADY_CLAIMED');

    // Clicking already-opened gift box in UI shows calm toast without fireworks or console error
    const reclickPt = await findPickPoint(page, ['annual-gift'], giftViews, {
      step: 12,
      yMin: 80,
      yMax: 520,
    });
    await lockOrbitView(page, reclickPt.view);
    await page.mouse.click(reclickPt.x, reclickPt.y);
    await expect(page.locator('.toast-text')).toContainText('今年已经拆过圣诞限定礼盒啦');
    await expect(page.locator('#cardPopup')).toBeHidden();

    // Place a new ornament on 12/25 -> authoritative holidayYear=2026 & visible on ornament card
    const quizCfg = JSON.parse(fs.readFileSync(QUIZ_EXAMPLE_PATH, 'utf8')) as QuizExampleConfig;
    const answers: Record<string, string> = {};
    for (const q of quizCfg.questions) answers[q.id] = q.answer;

    const placed = await page.evaluate(async (ans) => {
      const qr = await fetch('/api/quiz/submit', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers: ans }),
      });
      if (!qr.ok) throw new Error(`quiz failed: ${qr.status}`);
      const or = await fetch('/api/ornaments', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'ball',
          color: 'gold',
          theta: 1.07,
          height: 0.48,
          radius: 1.06,
          anonymous: false,
          name: '圣诞访客',
        }),
      });
      if (!or.ok) throw new Error(`ornament failed: ${or.status}`);
      return (await or.json()) as { ornament: { id: string; holidayYear?: number } };
    }, answers);
    expect(placed.ornament.holidayYear).toBe(2026);

    // Wait for SSE/snapshot to mount the new ornament, then click it in 3D canvas
    await page.waitForFunction(
      () => {
        const w = window as unknown as { __xtree?: { scene?: { ornamentCount?: number } | null } };
        return (w.__xtree?.scene?.ornamentCount ?? 0) >= 2;
      },
      { timeout: 15_000 },
    );

    const ornPt = await findPickPoint(
      page,
      ['ornament'],
      [
        { az: 0.5, pol: 1.32, dist: 12.5 },
        { az: 0.5, pol: 1.24, dist: 10.5 },
      ],
      { step: 10, yMin: 90, yMax: 500 },
    );
    // Ensure we hit the newly placed ornament specifically if possible
    const clickedTarget = await page.evaluate(
      async ({ targetId }) => {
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
        sc.orbit.azimuth = 0.5;
        sc.orbit.tAz = 0.5;
        sc.orbit.polar = 1.26;
        sc.orbit.tPol = 1.26;
        sc.orbit.dist = 11.5;
        sc.orbit.tDist = 11.5;
        for (let f = 0; f < 3; f++) {
          await new Promise<void>((r) => requestAnimationFrame(() => r()));
        }
        for (let y = 90; y <= 500; y += 8) {
          for (let x = 24; x <= 336; x += 8) {
            const hit = sc.pickClient(x, y);
            if (hit.kind === 'ornament' && hit.id === targetId) return { x, y };
          }
        }
        return null;
      },
      { targetId: placed.ornament.id },
    );
    const tapPt = clickedTarget ?? ornPt;
    await page.mouse.click(tapPt.x, tapPt.y);
    await expect(page.locator('#cardPopup')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#cardHolidayBadge')).toContainText('✦ 2026 圣诞日');
    await page.locator('#cardClose').click();
    await expect(page.locator('#cardPopup')).toBeHidden();

    // Open #eggPanel: regular #eggList .egg-row strictly 13, #holidayStampList shows earned stamps, no overflow
    await page.locator('#eggPill').click();
    await expect(page.locator('#eggPanel')).toBeVisible();
    await expect(page.locator('#eggList .egg-row')).toHaveCount(13);
    await expect(page.locator('#holidayStampList .stamp-row')).toHaveCount(3);
    await expect(page.locator('#holidayStampList [data-stamp-key="xmas_card"].got')).toBeVisible();
    await expect(page.locator('#holidayStampList [data-stamp-key="xmas_gift"].got')).toBeVisible();

    // Scroll #eggPanel to the bottom so the holiday stamps section is clearly visible in mobile shot
    const eggOverflow = await page.evaluate(() => {
      const panel = document.getElementById('eggPanel');
      if (panel) panel.scrollTop = panel.scrollHeight;
      return {
        docOverflow: document.documentElement.scrollWidth - window.innerWidth,
        panelOverflow: panel ? panel.scrollWidth - panel.clientWidth : 0,
      };
    });
    expect(eggOverflow.docOverflow).toBeLessThanOrEqual(1);
    expect(eggOverflow.panelOverflow).toBeLessThanOrEqual(1);

    if (KEEP_TEST_SHOTS && t5Shots) {
      await page.waitForTimeout(450);
      await page.screenshot({
        path: path.join(t5Shots.dir, 'eggs-holiday-stamps-360x640.png'),
        fullPage: false,
      });
    }

    expect(blobRequests).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await mobileCtx.close();
    await xmasServer.stop();
  }
});

test('T6 production ?weather= isolation, owl tap -> robin startle, and signpost hitbox isolation', async ({
  browser,
}) => {
  test.setTimeout(process.env.CI ? 240_000 : 150_000);
  const active = server;
  if (!active) throw new Error('Shared interactions server missing');

  const behavioralViewport = KEEP_TEST_SHOTS
    ? { width: 1280, height: 800 }
    : { width: 640, height: 400 };

  // 1. Production isolation: anonymous visitor cannot force ?weather= when ALLOW_SIM_TIME is off
  const prodServer = await startV2Server({ NODE_ENV: 'production' });
  const prodCtx = await browser.newContext({
    viewport: behavioralViewport,
    deviceScaleFactor: 1,
  });
  const prodPage = await prodCtx.newPage();
  const prodErrors: string[] = [];
  const prodExt: string[] = [];
  const prodBlobs: string[] = [];
  prodPage.on('console', (msg) => {
    if (msg.type() === 'error') prodErrors.push(msg.text());
  });
  prodPage.on('pageerror', (err) => prodErrors.push(err.message));
  prodPage.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('blob:')) prodBlobs.push(url);
    else if (!url.startsWith(prodServer.baseUrl) && !url.startsWith('data:')) prodExt.push(url);
  });

  try {
    const mePromise = prodPage.waitForResponse((r) => r.url().endsWith('/api/me'));
    await prodPage.goto(`${prodServer.baseUrl}/?weather=breeze&quality=saver`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    const meJson = (await (await mePromise).json()) as { allowSimTime: boolean };
    expect(meJson.allowSimTime).toBe(false);
    await waitSceneReady(prodPage);

    // Wait briefly for /api/me clock sync to settle, then confirm auto daily weather is kept
    const firstCheck = await prodPage.evaluate(() => {
      const w = window as unknown as {
        __xtree?: {
          getClockSnapshot?: () => {
            dateKey: string;
            weatherMode: string;
            weatherKind: string;
          };
          scene?: {
            getDebugSnapshot?: () => {
              weatherMode: string;
              weatherKind: string;
            };
          } | null;
        };
      };
      return {
        clk: w.__xtree?.getClockSnapshot?.() ?? null,
        sc: w.__xtree?.scene?.getDebugSnapshot?.() ?? null,
      };
    });
    expect(firstCheck.clk?.weatherMode).toBe('auto');
    expect(firstCheck.sc?.weatherMode).toBe('auto');
    const expectedAuto = resolveDailyWeather(firstCheck.clk?.dateKey ?? '2026-12-24');
    expect(firstCheck.clk?.weatherKind).toBe(expectedAuto);
    expect(firstCheck.sc?.weatherKind).toBe(expectedAuto);

    // Also test a guaranteed-different weather param so the check is independent of today's hash
    const altForced = expectedAuto === 'breeze' ? 'calm' : 'breeze';
    if (altForced !== 'breeze') {
      const me2 = prodPage.waitForResponse((r) => r.url().endsWith('/api/me'));
      await prodPage.goto(`${prodServer.baseUrl}/?weather=${altForced}&quality=saver`, {
        waitUntil: 'domcontentloaded',
        timeout: 30_000,
      });
      await me2;
      await waitSceneReady(prodPage);
      const secondCheck = await prodPage.evaluate(() => {
        const w = window as unknown as {
          __xtree?: {
            scene?: {
              getDebugSnapshot?: () => { weatherMode: string; weatherKind: string };
            } | null;
          };
        };
        return w.__xtree?.scene?.getDebugSnapshot?.() ?? null;
      });
      expect(secondCheck?.weatherMode).toBe('auto');
      expect(secondCheck?.weatherKind).toBe(expectedAuto);
    }

    expect(prodBlobs).toEqual([]);
    expect(prodExt).toEqual([]);
    expect(prodErrors).toEqual([]);
  } finally {
    await prodCtx.close();
    await prodServer.stop();
  }

  // 2. Owl tap -> 'hoot' + robin startles to 'alt' perch, followed by 3-tap signpost egg (zero hitbox conflict)
  const ctx = await browser.newContext({
    viewport: behavioralViewport,
    deviceScaleFactor: 1,
  });
  const page = await ctx.newPage();
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalRequests: string[] = [];
  const blobRequests: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('blob:')) blobRequests.push(url);
    else if (!url.startsWith(active.baseUrl) && !url.startsWith('data:')) {
      externalRequests.push(url);
    }
  });

  try {
    await page.goto(`${active.baseUrl}/?quality=saver`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    await waitSceneReady(page);
    await page.locator('#enterBtn').click();
    await expect(page.locator('#topbar')).toBeVisible();

    await page.waitForFunction(
      () => {
        const w = window as unknown as {
          __xtree?: {
            scene?: { getDebugSnapshot?: () => { owlLoaded: boolean; robinPerch: string } } | null;
          };
        };
        const snap = w.__xtree?.scene?.getDebugSnapshot?.();
        return snap?.owlLoaded === true && snap?.robinPerch === 'default';
      },
      { timeout: 30_000 },
    );

    const signOwlViews: ViewCandidate[] = [
      { az: 0.62, pol: 1.38, dist: 8.6 },
      { az: 0.5, pol: 1.34, dist: 10.0 },
      { az: 0.78, pol: 1.36, dist: 8.0 },
    ];

    const owlPt = await findPickPoint(page, ['owl'], signOwlViews, {
      step: 8,
      yMin: 60,
      yMax: behavioralViewport.height - 90,
    });
    await lockOrbitView(page, owlPt.view);

    // Real pointer click on owl-hit -> triggers owl hoot & startles nearby robin to 'alt' perch
    await page.mouse.click(owlPt.x, owlPt.y);
    await page.waitForFunction(
      () => {
        const w = window as unknown as {
          __xtree?: {
            scene?: {
              getDebugSnapshot?: () => { owlState: string; robinPerch: string };
            } | null;
          };
        };
        const snap = w.__xtree?.scene?.getDebugSnapshot?.();
        return snap?.owlState === 'hoot' && snap?.robinPerch === 'alt';
      },
      { timeout: 15_000 },
    );

    // Rapid second click within anti-spam cooldown -> remains clean without opening any card
    await page.mouse.click(owlPt.x, owlPt.y);
    await expect(page.locator('#cardPopup')).toBeHidden();

    // Immediately locate and 3-tap signpost below the owl -> triggers 'sign' easter egg cleanly
    const signPt = await findPickPoint(page, ['sign'], [owlPt.view, ...signOwlViews], {
      step: 10,
      yMin: 60,
      yMax: behavioralViewport.height - 90,
    });
    await lockOrbitView(page, signPt.view);
    for (let i = 0; i < 3; i++) {
      await page.mouse.click(signPt.x, signPt.y);
      await page.waitForTimeout(80);
    }
    await expect(page.locator('#cardPopup')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#cardAuthor')).toContainText('木牌');
    await page.locator('#cardClose').click();
    await expect(page.locator('#cardPopup')).toBeHidden();
    await expect(page.locator('#eggPill')).toContainText('1/13');

    expect(blobRequests).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test('T7 train loco whistle cooldown, car bump & SSE new-ornament debounce', async ({
  browser,
}) => {
  test.setTimeout(process.env.CI ? 240_000 : 150_000);
  const active = server;
  if (!active) throw new Error('Shared interactions server missing');

  const behavioralViewport = KEEP_TEST_SHOTS
    ? { width: 1280, height: 800 }
    : { width: 640, height: 400 };

  const ctx = await browser.newContext({
    viewport: behavioralViewport,
    deviceScaleFactor: 1,
  });
  const page = await ctx.newPage();
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalRequests: string[] = [];
  const blobRequests: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('blob:')) blobRequests.push(url);
    else if (!url.startsWith(active.baseUrl) && !url.startsWith('data:')) {
      externalRequests.push(url);
    }
  });

  try {
    await page.goto(`${active.baseUrl}/?quality=saver`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    await waitSceneReady(page);
    await page.locator('#enterBtn').click();
    await expect(page.locator('#topbar')).toBeVisible();

    await page.waitForFunction(
      () => {
        const w = window as unknown as {
          __xtree?: { scene?: { getDebugSnapshot?: () => { trainLoaded: boolean } } | null };
        };
        return w.__xtree?.scene?.getDebugSnapshot?.().trainLoaded === true;
      },
      { timeout: 30_000 },
    );

    // Pause train briefly while scanning to guarantee 100% deterministic hit even at 1 FPS SwiftShader
    const liveProgress = await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: {
          scene?: {
            setTrainPaused: (p: boolean) => void;
            getDebugSnapshot?: () => { trainProgress: number };
          } | null;
        };
      };
      w.__xtree?.scene?.setTrainPaused(true);
      return w.__xtree?.scene?.getDebugSnapshot?.().trainProgress ?? 0.06;
    });

    const signedU = liveProgress > 0.5 ? liveProgress - 1 : liveProgress;
    const estAz = signedU * Math.PI * 2;
    const trainViews: ViewCandidate[] = [
      { az: estAz, pol: 1.32, dist: 9.2 },
      { az: estAz + 0.35, pol: 1.32, dist: 9.8 },
      { az: estAz - 0.35, pol: 1.32, dist: 9.8 },
      { az: -0.45, pol: 1.34, dist: 10.2 },
      { az: 0.5, pol: 1.34, dist: 11.2 },
    ];

    // 1. Click locomotive -> whistle count increments; rapid repeat inside 2.2s cooldown must NOT increment
    const locoPt = await findPickPoint(page, ['train-loco'], trainViews, {
      step: 8,
      yMin: 60,
      yMax: behavioralViewport.height - 80,
    });
    await lockOrbitView(page, locoPt.view);
    await page.mouse.click(locoPt.x, locoPt.y);

    await page.waitForFunction(
      () => {
        const w = window as unknown as {
          __xtree?: {
            scene?: { getDebugSnapshot?: () => { trainWhistleCount: number } } | null;
          };
        };
        return (w.__xtree?.scene?.getDebugSnapshot?.().trainWhistleCount ?? 0) === 1;
      },
      { timeout: 15_000 },
    );

    // Repeat click immediately within 2.2s anti-spam cooldown
    await page.mouse.click(locoPt.x, locoPt.y);
    await page.waitForTimeout(180);
    const afterSpam = await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: {
          scene?: { getDebugSnapshot?: () => { trainWhistleCount: number } } | null;
        };
      };
      return w.__xtree?.scene?.getDebugSnapshot?.().trainWhistleCount ?? 0;
    });
    expect(afterSpam).toBe(1);
    await expect(page.locator('#cardPopup')).toBeHidden();

    // 2. Click tender/caboose car -> car bump count increments with zero extra modals
    const carPt = await findPickPoint(page, ['train-car'], [locoPt.view, ...trainViews], {
      step: 8,
      yMin: 60,
      yMax: behavioralViewport.height - 80,
    });
    await lockOrbitView(page, carPt.view);
    await page.mouse.click(carPt.x, carPt.y);

    await page.waitForFunction(
      () => {
        const w = window as unknown as {
          __xtree?: {
            scene?: { getDebugSnapshot?: () => { trainCarBumpCount: number } } | null;
          };
        };
        return (w.__xtree?.scene?.getDebugSnapshot?.().trainCarBumpCount ?? 0) === 1;
      },
      { timeout: 15_000 },
    );
    await expect(page.locator('#cardPopup')).toBeHidden();

    // Resume train and wait past the 2.2s whistle cooldown before testing SSE debounce merge
    await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: { scene?: { setTrainPaused: (p: boolean) => void } | null };
      };
      w.__xtree?.scene?.setTrainPaused(false);
    });
    await page.waitForTimeout(2400);

    const beforeSse = await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: {
          scene?: {
            getDebugSnapshot?: () => { ornamentCount: number; trainWhistleCount: number };
          } | null;
        };
      };
      return w.__xtree?.scene?.getDebugSnapshot?.() ?? { ornamentCount: 0, trainWhistleCount: 0 };
    });

    // 3. Burst 2 ornaments via API from a second visitor IP -> SSE delivers both, train merges into exactly 1 distant whistle
    const quizCfg = JSON.parse(fs.readFileSync(QUIZ_EXAMPLE_PATH, 'utf8')) as QuizExampleConfig;
    const answers: Record<string, string> = {};
    for (const q of quizCfg.questions) answers[q.id] = q.answer;
    const ip = '198.51.100.188';
    const cookies = new Map<string, string>();
    const saveCookies = (res: Response) => {
      for (const entry of res.headers.getSetCookie()) {
        const pair = entry.split(';')[0] ?? '';
        const eq = pair.indexOf('=');
        if (eq > 0) cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
      }
    };
    const cookieHeader = () => [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');

    const qr = await fetch(`${active.baseUrl}/api/quiz/submit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: active.baseUrl,
        'X-Forwarded-For': ip,
      },
      body: JSON.stringify({ answers }),
    });
    expect(qr.ok).toBe(true);
    saveCookies(qr);

    for (const [theta, height] of [
      [0.42, 0.24],
      [0.98, 0.28],
    ] as const) {
      const or = await fetch(`${active.baseUrl}/api/ornaments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: active.baseUrl,
          Cookie: cookieHeader(),
          'X-Forwarded-For': ip,
        },
        body: JSON.stringify({
          type: 'ball',
          color: 'gold',
          theta,
          height,
          radius: 1.05,
          anonymous: true,
        }),
      });
      expect(or.ok).toBe(true);
      saveCookies(or);
    }

    await page.waitForFunction(
      (targetCount) => {
        const w = window as unknown as {
          __xtree?: { scene?: { ornamentCount?: number } | null };
        };
        return (w.__xtree?.scene?.ornamentCount ?? 0) >= targetCount;
      },
      beforeSse.ornamentCount + 2,
      { timeout: 25_000 },
    );
    await page.waitForTimeout(350);

    const afterSse = await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: {
          scene?: { getDebugSnapshot?: () => { trainWhistleCount: number } } | null;
        };
      };
      return w.__xtree?.scene?.getDebugSnapshot?.().trainWhistleCount ?? 0;
    });
    expect(afterSse).toBe(beforeSse.trainWhistleCount + 1);

    expect(blobRequests).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test('T8 marshmallow roast drag flow, off-fire stop, eat feedback & photo mode guard', async ({
  browser,
}) => {
  test.setTimeout(process.env.CI ? 240_000 : 150_000);
  const active = server;
  if (!active) throw new Error('Shared interactions server missing');

  const ctx = await browser.newContext({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalRequests: string[] = [];
  const blobRequests: string[] = [];
  const writeApiRequests: string[] = [];
  let trackWrites = false;

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('blob:')) blobRequests.push(url);
    else if (!url.startsWith(active.baseUrl) && !url.startsWith('data:')) {
      externalRequests.push(url);
    }
    if (trackWrites && req.method() !== 'GET' && req.method() !== 'HEAD') {
      writeApiRequests.push(`${req.method()} ${url}`);
    }
  });

  type RoastSnap = {
    campfireBuilt: boolean;
    roastStage: 'idle' | 'roasting' | 'ready';
    roastDoneness: number;
    roastSmoking: boolean;
  };

  const readRoastSnap = async () =>
    page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: { scene?: { getDebugSnapshot?: () => RoastSnap } | null };
      };
      return w.__xtree?.scene?.getDebugSnapshot?.() ?? null;
    });

  try {
    const qualityParam = KEEP_TEST_SHOTS ? '' : '&quality=saver';
    await page.goto(`${active.baseUrl}/?simTime=2026-12-24T21:00:00+08:00${qualityParam}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    await waitSceneReady(page);
    await page.locator('#enterBtn').click();
    await expect(page.locator('#topbar')).toBeVisible();

    const initialStorage = await page.evaluate(() => JSON.stringify(localStorage));
    trackWrites = true;

    const fireViews: ViewCandidate[] = [
      { az: 2.04, pol: 1.5, dist: 17.5 },
      { az: 2.04, pol: 1.48, dist: 16.5 },
      { az: 1.94, pol: 1.5, dist: 17.8 },
      { az: 2.14, pol: 1.48, dist: 17.2 },
    ];
    const mallowPt = await findPickPoint(page, ['marshmallow'], fireViews, {
      step: 6,
      yMin: 80,
      yMax: 520,
    });
    await lockOrbitView(page, mallowPt.view);

    // 1. Tap fireside marshmallow plate -> enters roasting mode
    await page.mouse.click(mallowPt.x, mallowPt.y);
    await expect(page.locator('#roastOverlay')).toBeVisible({ timeout: 15_000 });
    const started = await readRoastSnap();
    expect(started?.campfireBuilt).toBe(true);
    expect(started?.roastStage).toBe('roasting');
    expect(started?.roastDoneness).toBe(0);

    // 2. Drag over fire center (180, 310) and hold until marshmallow turns golden-toasted (> 0.48)
    await page.mouse.move(280, 320);
    await page.mouse.down();
    await page.mouse.move(180, 310, { steps: 6 });

    await page.waitForFunction(
      () => {
        const w = window as unknown as {
          __xtree?: { scene?: { getDebugSnapshot?: () => { roastDoneness: number } } | null };
        };
        return (w.__xtree?.scene?.getDebugSnapshot?.().roastDoneness ?? 0) > 0.48;
      },
      { timeout: 30_000 },
    );

    // 3. Move skewer away from fire while still holding -> doneness must stop increasing
    await page.mouse.move(18, 220, { steps: 5 });
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    const offFireBefore = (await readRoastSnap())?.roastDoneness ?? 0;
    await page.waitForTimeout(450);
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    const offFireAfter = (await readRoastSnap())?.roastDoneness ?? 0;
    expect(offFireAfter).toBeCloseTo(offFireBefore, 4);

    // 4. Release pointer -> enters ready state with >=44x44 "吃掉" button & 0 horizontal overflow
    await page.mouse.up();
    const eatBtn = page.locator('#roastEatBtn');
    await expect(eatBtn).toBeVisible({ timeout: 15_000 });
    const readySnap = await readRoastSnap();
    expect(readySnap?.roastStage).toBe('ready');

    const eatBox = await eatBtn.boundingBox();
    expect(eatBox?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(eatBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    if (KEEP_TEST_SHOTS && t8Shots) {
      await page.waitForFunction(
        () => {
          const el = document.getElementById('roastOverlay');
          return Boolean(el && Number.parseFloat(getComputedStyle(el).opacity) > 0.98);
        },
        { timeout: 10_000 },
      );
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            let n = 0;
            const step = () => {
              n += 1;
              if (n >= 16) resolve();
              else requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          }),
      );
      await page.screenshot({
        path: path.join(t8Shots.dir, 'roast-marshmallow-360x640.png'),
        fullPage: false,
      });
    }

    // 5. Click "吃掉" -> returns to idle, shows warm toast, zero persistence / zero API writes
    await eatBtn.click();
    await expect(page.locator('#roastOverlay')).toBeHidden({ timeout: 15_000 });
    const afterEat = await readRoastSnap();
    expect(afterEat?.roastStage).toBe('idle');
    const toast = page.locator('.toast');
    await expect(toast).toBeVisible({ timeout: 10_000 });
    const toastText = (await toast.textContent()) ?? '';
    expect(toastText.trim().length).toBeGreaterThanOrEqual(6);

    const finalStorage = await page.evaluate(() => JSON.stringify(localStorage));
    expect(finalStorage).toBe(initialStorage);
    expect(writeApiRequests).toEqual([]);

    // 6. Photo mode guard: campfire stays burning, no roasting overlay, tapping marshmallow ignored
    await page.locator('#arrangeBtn').click();
    await expect(page.locator('#savePhotoBtn')).toBeVisible({ timeout: 10_000 });
    await page.locator('#savePhotoBtn').click();
    await expect(page.locator('#photoModeBar')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#roastOverlay')).toBeHidden();
    await lockOrbitView(page, mallowPt.view);
    await page.mouse.click(mallowPt.x, mallowPt.y);
    await page.waitForTimeout(250);
    const inPhotoSnap = await readRoastSnap();
    expect(inPhotoSnap?.campfireBuilt).toBe(true);
    expect(inPhotoSnap?.roastStage).toBe('idle');
    await expect(page.locator('#roastOverlay')).toBeHidden();
    await page.locator('#photoExitBtn').click();
    await expect(page.locator('#photoModeBar')).toBeHidden({ timeout: 10_000 });

    expect(blobRequests).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

function buildVoiceWavBytes(durationSec: number, sampleRate = 8000): Uint8Array {
  const numSamples = Math.round(durationSec * sampleRate);
  const dataSize = numSamples * 2;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) bytes[off + i] = s.charCodeAt(i);
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 4500);
    view.setInt16(44 + i * 2, sample, true);
  }
  return bytes;
}

test('T9 voice capsule 3D tape deck gating, letter unlock, mini player, mute/photo guards & SSE delete', async ({
  browser,
}) => {
  test.setTimeout(process.env.CI ? 180_000 : 120_000);
  const voiceServer = await startV2Server({ ALLOW_SIM_TIME: '1' });

  // Helper admin session for uploading and deleting voice capsules
  const adminCookies = new Map<string, string>();
  const saveAdminCookies = (res: Response) => {
    for (const entry of res.headers.getSetCookie()) {
      const pair = entry.split(';')[0] ?? '';
      const eq = pair.indexOf('=');
      if (eq > 0) adminCookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  };
  const adminCookieHeader = () =>
    [...adminCookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');

  const setupRes = await fetch(`${voiceServer.baseUrl}/api/auth/setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: voiceServer.baseUrl },
    body: JSON.stringify({ password: 'VoiceSceneAdmin!2026' }),
  });
  expect(setupRes.status).toBe(201);
  saveAdminCookies(setupRes);

  const uploadVoice = async (triggerMode: 'after_letter' | 'always', title = '树主的冬夜留言') => {
    const form = new FormData();
    form.append(
      'audio',
      new Blob([buildVoiceWavBytes(1.5)], { type: 'audio/wav' }),
      'winter-voice.wav',
    );
    form.append('title', title);
    form.append('triggerMode', triggerMode);
    form.append('enabled', 'true');
    const res = await fetch(`${voiceServer.baseUrl}/api/admin/voice`, {
      method: 'POST',
      headers: { Origin: voiceServer.baseUrl, Cookie: adminCookieHeader() },
      body: form,
    });
    expect(res.status).toBe(201);
  };

  await uploadVoice('after_letter', '给你的冬夜留言');

  const ctx = await browser.newContext({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalRequests: string[] = [];
  const blobRequests: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('blob:')) blobRequests.push(url);
    else if (!url.startsWith(voiceServer.baseUrl) && !url.startsWith('data:')) {
      externalRequests.push(url);
    }
  });

  type VoiceSnap = {
    voiceCapsuleVisible: boolean;
    voiceCapsuleUnlocked: boolean;
    voiceCapsulePlaying: boolean;
  };

  const readVoiceSnap = async () =>
    page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: { scene?: { getDebugSnapshot?: () => VoiceSnap } | null };
      };
      return w.__xtree?.scene?.getDebugSnapshot?.() ?? null;
    });

  try {
    const qualityParam = KEEP_TEST_SHOTS ? '' : '&quality=saver';
    const mePromise = page.waitForResponse((r) => r.url().endsWith('/api/me'));
    await page.goto(`${voiceServer.baseUrl}/?simTime=2026-12-24T21:00:00+08:00${qualityParam}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    const meRaw = await (await mePromise).text();
    expect(meRaw).not.toContain('.wav');
    const meJson = JSON.parse(meRaw) as {
      voiceCapsule: {
        available: boolean;
        locked: boolean;
        triggerMode: string | null;
        title: string | null;
      };
    };
    expect(meJson.voiceCapsule.available).toBe(false);
    expect(meJson.voiceCapsule.locked).toBe(true);
    expect(meJson.voiceCapsule.triggerMode).toBe('after_letter');
    expect(meJson.voiceCapsule.title).toBeNull();

    await waitSceneReady(page);
    await page.locator('#enterBtn').click();
    await expect(page.locator('#topbar')).toBeVisible();

    await expect
      .poll(async () => readVoiceSnap(), { timeout: 15_000 })
      .toMatchObject({
        voiceCapsuleVisible: true,
        voiceCapsuleUnlocked: false,
        voiceCapsulePlaying: false,
      });

    // 1. Tap locked 3D cassette deck -> shows gentle unlock toast, does not open player, stream returns 403
    const voiceViews: ViewCandidate[] = [
      { az: -1.15, pol: 1.32, dist: 12.2 },
      { az: -1.35, pol: 1.28, dist: 11.4 },
      { az: -0.88, pol: 1.34, dist: 13.0 },
      { az: 0.5, pol: 1.34, dist: 15.8 },
    ];
    const deckPt = await findPickPoint(page, ['voice-capsule'], voiceViews, {
      step: 6,
      yMin: 80,
      yMax: 520,
    });
    await lockOrbitView(page, deckPt.view);
    await page.mouse.click(deckPt.x, deckPt.y);

    await expect(page.locator('.toast')).toContainText('投一封信', { timeout: 10_000 });
    await expect(page.locator('#voicePlayer')).toHaveCount(0);

    const lockedRes = await ctx.request.get(`${voiceServer.baseUrl}/api/voice/stream`);
    const lockedBody = (await lockedRes.json()) as { code?: string };
    expect({ status: lockedRes.status(), code: lockedBody.code ?? null }).toEqual({
      status: 403,
      code: 'VOICE_LOCKED',
    });

    // 2. Post a letter via mailbox sheet -> unlocks cassette deck immediately without page reload
    await page.locator('#letterBtn').click();
    await expect(page.locator('#letterInput')).toBeVisible();
    await page.locator('#letterInput').fill('愿冬夜温暖常伴。');
    await page.locator('#letterSubmitBtn').click();
    await expect(page.locator('#letterPanel')).toHaveCount(0, { timeout: 15_000 });

    await expect
      .poll(async () => readVoiceSnap(), { timeout: 15_000 })
      .toMatchObject({
        voiceCapsuleVisible: true,
        voiceCapsuleUnlocked: true,
      });

    // 3. Tap unlocked 3D cassette deck -> opens #voicePlayer, verifies 200/206 Range + no-store
    await lockOrbitView(page, deckPt.view);
    await page.mouse.click(deckPt.x, deckPt.y);
    await expect(page.locator('#voicePlayer')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#voicePlayerTitle')).toContainText('给你的冬夜留言');

    const streamCheck = await page.evaluate(async () => {
      const fullRes = await fetch('/api/voice/stream', { credentials: 'same-origin' });
      const rangeRes = await fetch('/api/voice/stream', {
        credentials: 'same-origin',
        headers: { Range: 'bytes=0-15' },
      });
      return {
        fullStatus: fullRes.status,
        rangeStatus: rangeRes.status,
        cacheControl: fullRes.headers.get('cache-control') ?? '',
        acceptRanges: fullRes.headers.get('accept-ranges') ?? '',
      };
    });
    expect(streamCheck.fullStatus).toBe(200);
    expect(streamCheck.rangeStatus).toBe(206);
    expect(streamCheck.cacheControl).toContain('no-store');
    expect(streamCheck.acceptRanges).toBe('bytes');

    // Touch targets >= 44x44 and 0 horizontal overflow on 360x640
    const playBox = await page.locator('#voicePlayToggleBtn').boundingBox();
    const closeBox = await page.locator('#voiceCloseBtn').boundingBox();
    expect(playBox?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(playBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(closeBox?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(closeBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    if (KEEP_TEST_SHOTS && t9Shots) {
      await page.waitForFunction(
        () => {
          const el = document.getElementById('voicePlayer');
          return Boolean(el && Number.parseFloat(getComputedStyle(el).opacity) > 0.98);
        },
        { timeout: 10_000 },
      );
      await page.screenshot({
        path: path.join(t9Shots.dir, 'voice-player-360x640.png'),
        fullPage: false,
      });
    }

    // 4. Global mute via #musicBtn pauses voice & blocks playback while muted
    const musicMutedBefore = await page.evaluate(() => {
      const w = window as unknown as { __xtree?: { music?: { muted: boolean } } };
      return Boolean(w.__xtree?.music?.muted);
    });
    if (!musicMutedBefore) {
      await page.locator('#musicBtn').click();
    }
    await expect
      .poll(async () => (await readVoiceSnap())?.voiceCapsulePlaying ?? true, { timeout: 10_000 })
      .toBe(false);
    await page.locator('#voicePlayToggleBtn').click();
    await expect(page.locator('.toast')).toContainText('当前已静音', { timeout: 10_000 });
    expect((await readVoiceSnap())?.voiceCapsulePlaying).toBe(false);
    await page.locator('#musicBtn').click();

    // 5. Photo mode automatically collapses #voicePlayer
    await page.locator('#arrangeBtn').click();
    await expect(page.locator('#savePhotoBtn')).toBeVisible({ timeout: 10_000 });
    await page.locator('#savePhotoBtn').click();
    await expect(page.locator('#photoModeBar')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#voicePlayer')).toHaveCount(0);
    await page.locator('#photoExitBtn').click();
    await expect(page.locator('#photoModeBar')).toBeHidden({ timeout: 10_000 });

    // 6. Admin deletes voice -> SSE pushes hide to 3D cassette deck & stream returns 404
    const delRes = await fetch(`${voiceServer.baseUrl}/api/admin/voice`, {
      method: 'DELETE',
      headers: { Origin: voiceServer.baseUrl, Cookie: adminCookieHeader() },
    });
    expect(delRes.status).toBe(200);

    await expect
      .poll(async () => readVoiceSnap(), { timeout: 15_000 })
      .toMatchObject({
        voiceCapsuleVisible: false,
        voiceCapsuleUnlocked: false,
        voiceCapsulePlaying: false,
      });

    const deletedRes = await ctx.request.get(`${voiceServer.baseUrl}/api/voice/stream`);
    expect(deletedRes.status()).toBe(404);

    expect(blobRequests).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await ctx.close();
  }

  // Desktop close-up verification screenshot when KEEP_TEST_SHOTS=1
  if (KEEP_TEST_SHOTS && t9Shots) {
    await uploadVoice('always', '树主的冬夜留言');
    const deskCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
    });
    const deskPage = await deskCtx.newPage();
    try {
      await deskPage.goto(`${voiceServer.baseUrl}/?simTime=2026-12-24T21:00:00+08:00`, {
        waitUntil: 'domcontentloaded',
        timeout: 30_000,
      });
      await waitSceneReady(deskPage, true);
      await deskPage.locator('#enterBtn').click();
      await expect(deskPage.locator('#topbar')).toBeVisible();
      await expect
        .poll(
          () =>
            deskPage.evaluate(() => {
              const w = window as unknown as {
                __xtree?: {
                  scene?: {
                    getDebugSnapshot?: () => {
                      voiceCapsuleVisible: boolean;
                      voiceCapsuleUnlocked: boolean;
                    };
                  } | null;
                };
              };
              return w.__xtree?.scene?.getDebugSnapshot?.() ?? null;
            }),
          { timeout: 15_000 },
        )
        .toMatchObject({ voiceCapsuleVisible: true, voiceCapsuleUnlocked: true });

      await deskPage.keyboard.press('h');
      await expect(deskPage.locator('#cleanExit')).toBeVisible();
      await deskPage.evaluate(async () => {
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
              viewTargetY: number;
              tViewTargetY: number;
            } | null;
          };
        };
        const sc = w.__xtree?.scene;
        if (!sc) return;
        const apply = () => {
          sc.setAutoRotate(false);
          // Frame mailbox (-3.0, -0.6) and glowing retro cassette deck (-2.6, -0.9) unobstructed from front-left
          sc.orbit.azimuth = -0.78;
          sc.orbit.tAz = -0.78;
          sc.orbit.polar = 1.24;
          sc.orbit.tPol = 1.24;
          sc.orbit.dist = 6.2;
          sc.orbit.tDist = 6.2;
          sc.viewTargetY = 0.65;
          sc.tViewTargetY = 0.65;
        };
        for (let i = 0; i < 8; i++) {
          apply();
          await new Promise<void>((r) => requestAnimationFrame(() => r()));
        }
        apply();
      });
      await deskPage.screenshot({
        path: path.join(t9Shots.dir, 'voice-closeup-night-1280x800.png'),
        fullPage: false,
      });
      await deskPage.keyboard.press('h');
    } finally {
      await deskCtx.close();
    }
  }

  await voiceServer.stop();
});

test('T11 gingerbread residents, bakery cookie fortune, SSE annual delivery & book annex', async ({
  browser,
}) => {
  test.setTimeout(process.env.CI ? 180_000 : 120_000);
  const qualityParam = KEEP_TEST_SHOTS ? '' : '&quality=saver';

  type GingerSnap = {
    gingerbreadBuilt: boolean;
    gingerbreadAssetLoaded: boolean;
    gingerbreadResidentCount: number;
    gingerbreadRidingTrain: boolean;
    gingerbreadAnnualState: 'hidden' | 'riding' | 'arrived';
    gingerbreadAnnualYear: number | null;
  };

  const readGingerSnap = (page: Page) =>
    page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: { scene?: { getDebugSnapshot?: () => GingerSnap } | null };
      };
      return w.__xtree?.scene?.getDebugSnapshot?.() ?? null;
    });

  const setupAndSaveAnnual = async (
    baseUrl: string,
    payload: {
      year: number;
      name: string;
      scarfColor: 'crimson' | 'pine' | 'gold' | 'ice' | 'berry';
      blessing: string;
      enabled: boolean;
    },
    existingCookie?: string,
  ): Promise<string> => {
    let cookie = existingCookie ?? '';
    if (!cookie) {
      const setupRes = await fetch(`${baseUrl}/api/auth/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ password: 'GingerE2ePassword!2026' }),
      });
      expect(setupRes.status).toBe(201);
      const map = new Map<string, string>();
      for (const line of setupRes.headers.getSetCookie()) {
        const pair = line.split(';')[0] ?? '';
        const eq = pair.indexOf('=');
        if (eq > 0) map.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
      }
      cookie = [...map.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    }
    const putRes = await fetch(`${baseUrl}/api/admin/gingerbread`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        Cookie: cookie,
      },
      body: JSON.stringify(payload),
    });
    expect(putRes.status).toBe(200);
    return cookie;
  };

  // 1. Non-holiday gating (2026-12-23): even if admin created 2026 annual gingerbread,
  //    ordinary visitor /api/me must NOT leak it and scene keeps gingerbreadAnnualState === 'hidden'
  const dec23Server = await startV2Server({
    NODE_ENV: 'test',
    TEST_SERVER_NOW_MS: String(Date.parse('2026-12-23T21:00:00+08:00')),
  });
  await setupAndSaveAnnual(dec23Server.baseUrl, {
    year: 2026,
    name: '未公开草稿',
    scarfColor: 'crimson',
    blessing: '12/23 不应泄露',
    enabled: true,
  });
  const dec23Ctx = await browser.newContext({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  const dec23Page = await dec23Ctx.newPage();
  try {
    const mePromise = dec23Page.waitForResponse((r) => r.url().endsWith('/api/me'));
    await dec23Page.goto(`${dec23Server.baseUrl}/?quality=saver`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    const meJson = (await (await mePromise).json()) as {
      annualGingerbread: unknown;
      annualGingerbreadArchive: unknown[];
    };
    expect(meJson.annualGingerbread).toBeNull();
    expect(meJson.annualGingerbreadArchive).toEqual([]);

    await waitSceneReady(dec23Page);
    await dec23Page.locator('#enterBtn').click();
    await expect(dec23Page.locator('#topbar')).toBeVisible();
    await expect
      .poll(async () => readGingerSnap(dec23Page), { timeout: 20_000 })
      .toMatchObject({
        gingerbreadBuilt: true,
        gingerbreadResidentCount: 2,
        gingerbreadAnnualState: 'hidden',
        gingerbreadAnnualYear: null,
      });
  } finally {
    await dec23Ctx.close();
    await dec23Server.stop();
  }

  // 2. Authoritative 2026-12-24 Eve server: bakery cookie fortune (0 writes), permanent resident tap,
  //    live SSE annual gingerbread delivery, blessing card & 《雪夜异闻录》 appendix recording
  const eveServer = await startV2Server({
    NODE_ENV: 'test',
    TEST_SERVER_NOW_MS: String(Date.parse('2026-12-24T21:00:00+08:00')),
  });
  const ctx = await browser.newContext({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalRequests: string[] = [];
  const blobRequests: string[] = [];
  const apiWriteRequests: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('blob:')) {
      blobRequests.push(url);
      return;
    }
    if (!url.startsWith(eveServer.baseUrl) && !url.startsWith('data:')) {
      externalRequests.push(url);
      return;
    }
    if (
      url.startsWith(`${eveServer.baseUrl}/api/`) &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method())
    ) {
      apiWriteRequests.push(`${req.method()} ${url}`);
    }
  });

  try {
    await page.goto(`${eveServer.baseUrl}/?${qualityParam.replace(/^&/, '')}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    await waitSceneReady(page);
    await page.locator('#enterBtn').click();
    await expect(page.locator('#topbar')).toBeVisible();

    await expect
      .poll(async () => readGingerSnap(page), { timeout: 25_000 })
      .toMatchObject({
        gingerbreadBuilt: true,
        gingerbreadAssetLoaded: true,
        gingerbreadResidentCount: 2,
        gingerbreadAnnualState: 'hidden',
      });

    // Click miniature gingerbread bakery -> local cookie fortune toast, ZERO API write requests
    const bakeryViews: ViewCandidate[] = [
      { az: -1.62, pol: 1.38, dist: 15.6 },
      { az: -1.52, pol: 1.4, dist: 16.0 },
      { az: -1.72, pol: 1.36, dist: 15.2 },
    ];
    const bakeryPt = await findPickPoint(page, ['gingerbread-bakery'], bakeryViews, {
      step: 8,
      yMin: 80,
      yMax: 540,
    });
    await lockOrbitView(page, bakeryPt.view);
    await page.mouse.click(bakeryPt.x, bakeryPt.y);
    await expect(page.locator('.toast')).toContainText('今日饼干签 ·', { timeout: 10_000 });
    expect(apiWriteRequests).toEqual([]);

    // Click a permanent gingerbread resident -> cheerful toast response
    const residentViews: ViewCandidate[] = [
      { az: -1.48, pol: 1.4, dist: 15.8 },
      { az: -1.36, pol: 1.4, dist: 16.0 },
      { az: -1.62, pol: 1.38, dist: 15.4 },
      { az: 2.31, pol: 1.38, dist: 15.4 },
    ];
    const resPt = await findPickPoint(page, ['gingerbread-resident'], residentViews, {
      step: 6,
      yMin: 80,
      yMax: 540,
    });
    await lockOrbitView(page, resPt.view);
    await page.mouse.click(resPt.x, resPt.y);
    await expect(page.locator('.toast')).toBeVisible({ timeout: 10_000 });
    expect(apiWriteRequests).toEqual([]);

    // Admin creates & enables 2026 annual gingerbread -> SSE pushes real-time arrival
    await setupAndSaveAnnual(eveServer.baseUrl, {
      year: 2026,
      name: '小肉桂',
      scarfColor: 'crimson',
      blessing: '平安夜快乐，记得喝杯热的早点休息。',
      enabled: true,
    });

    await expect
      .poll(
        async () => {
          const snap = await readGingerSnap(page);
          return (
            snap?.gingerbreadAnnualYear === 2026 &&
            (snap.gingerbreadAnnualState === 'riding' || snap.gingerbreadAnnualState === 'arrived')
          );
        },
        { timeout: 25_000 },
      )
      .toBe(true);

    // Wait for annual gingerbread to alight onto bakery welcome spot
    await expect
      .poll(async () => (await readGingerSnap(page))?.gingerbreadAnnualState, {
        timeout: 45_000,
      })
      .toBe('arrived');

    // Tap arrived annual gingerbread -> opens blessing card popup & records into book annex
    const annualViews: ViewCandidate[] = [
      { az: -1.42, pol: 1.4, dist: 15.8 },
      { az: -1.3, pol: 1.4, dist: 16.0 },
      { az: -1.56, pol: 1.38, dist: 15.4 },
    ];
    const annualPt = await findPickPoint(page, ['gingerbread-annual'], annualViews, {
      step: 6,
      yMin: 80,
      yMax: 540,
    });
    await lockOrbitView(page, annualPt.view);
    await page.mouse.click(annualPt.x, annualPt.y);

    await expect(page.locator('#cardPopup')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#cardHolidayBadge')).toContainText('2026 年度姜饼人');
    await expect(page.locator('#cardBadge')).toContainText('小肉桂');
    await expect(page.locator('#cardText')).toContainText('平安夜快乐，记得喝杯热的早点休息。');
    await page.locator('#cardClose').click();
    await expect(page.locator('#cardPopup')).toBeHidden();

    // Open 《雪夜异闻录》 & verify 13 eggs + 3 holiday stamps untouched + annual resident recorded with wax seal
    await expect(page.locator('#eggCounter')).toHaveText('0/13');
    await page.locator('#eggPill').click();
    await expect(page.locator('#eggPanel')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#eggPanelSub')).toContainText('/ 13');
    await expect(page.locator('#eggList .egg-row')).toHaveCount(13);
    await expect(page.locator('#holidayStampList .stamp-row')).toHaveCount(3);

    const annex = page.locator('[data-appendix-slot="annual-residents"]');
    await expect(annex).toContainText('年度姜饼人');
    await expect(annex).toContainText('小肉桂');
    await expect(annex).toContainText('2026 年');
    await expect(annex.locator('[data-resident-year="2026"].got .stamp-wax-img')).toBeVisible();

    const bookOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(bookOverflow).toBeLessThanOrEqual(0);

    if (KEEP_TEST_SHOTS && t11Shots) {
      await page.waitForFunction(
        () => {
          const el = document.getElementById('eggPanel');
          return Boolean(el && Number.parseFloat(getComputedStyle(el).opacity) > 0.98);
        },
        { timeout: 10_000 },
      );
      await annex.scrollIntoViewIfNeeded();
      await page.waitForTimeout(250);
      await page.screenshot({
        path: path.join(t11Shots.dir, 'gingerbread-book-annex-360x640.png'),
        fullPage: false,
      });
    }

    await page.locator('#eggPanelClose').click();
    await expect(page.locator('#eggPanel')).toBeHidden();

    expect(blobRequests).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await ctx.close();
  }

  // 3. Desktop 1280x800 visual close-up shots when KEEP_TEST_SHOTS=1
  if (KEEP_TEST_SHOTS && t11Shots) {
    const deskCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
    });
    const deskPage = await deskCtx.newPage();
    try {
      await deskPage.goto(`${eveServer.baseUrl}/`, {
        waitUntil: 'domcontentloaded',
        timeout: 30_000,
      });
      await waitSceneReady(deskPage, true);
      await deskPage.locator('#enterBtn').click();
      await expect(deskPage.locator('#topbar')).toBeVisible();
      await expect
        .poll(async () => readGingerSnap(deskPage), { timeout: 25_000 })
        .toMatchObject({
          gingerbreadBuilt: true,
          gingerbreadAssetLoaded: true,
          gingerbreadAnnualYear: 2026,
        });

      await deskPage.keyboard.press('h');
      await expect(deskPage.locator('#cleanExit')).toBeVisible();

      // Shot 2 (first while annual gingerbread is riding the train caboose!)
      const isRiding = await deskPage.evaluate(() => {
        const w = window as unknown as {
          __xtree?: {
            scene?: { getDebugSnapshot?: () => { gingerbreadRidingTrain: boolean } } | null;
          };
        };
        return Boolean(w.__xtree?.scene?.getDebugSnapshot?.().gingerbreadRidingTrain);
      });
      if (isRiding) {
        await deskPage.evaluate(async () => {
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
                viewTargetY: number;
                tViewTargetY: number;
              } | null;
            };
          };
          const sc = w.__xtree?.scene;
          if (!sc) return;
          const apply = () => {
            sc.setAutoRotate(false);
            sc.orbit.azimuth = -0.28;
            sc.orbit.tAz = -0.28;
            sc.orbit.polar = 1.28;
            sc.orbit.tPol = 1.28;
            sc.orbit.dist = 7.4;
            sc.orbit.tDist = 7.4;
            sc.viewTargetY = 0.44;
            sc.tViewTargetY = 0.44;
          };
          for (let i = 0; i < 6; i++) {
            apply();
            await new Promise<void>((r) => requestAnimationFrame(() => r()));
          }
          apply();
        });
        await deskPage.screenshot({
          path: path.join(t11Shots.dir, 'gingerbread-train-or-campfire-1280x800.png'),
          fullPage: false,
        });
      }

      // Wait until annual gingerbread has arrived at bakery welcome spot, then capture bakery closeup
      await expect
        .poll(async () => (await readGingerSnap(deskPage))?.gingerbreadAnnualState, {
          timeout: 35_000,
        })
        .toBe('arrived');

      await deskPage.evaluate(async () => {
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
              viewTargetY: number;
              tViewTargetY: number;
            } | null;
          };
        };
        const sc = w.__xtree?.scene;
        if (!sc) return;
        const apply = () => {
          sc.setAutoRotate(false);
          // Frame bakery (-4.75, -1.35) + residents + arrived annual resident cleanly with cabin & hero tree context
          sc.orbit.azimuth = -0.42;
          sc.orbit.tAz = -0.42;
          sc.orbit.polar = 1.3;
          sc.orbit.tPol = 1.3;
          sc.orbit.dist = 10.6;
          sc.orbit.tDist = 10.6;
          sc.viewTargetY = 0.68;
          sc.tViewTargetY = 0.68;
        };
        for (let i = 0; i < 8; i++) {
          apply();
          await new Promise<void>((r) => requestAnimationFrame(() => r()));
        }
        apply();
      });
      await deskPage.screenshot({
        path: path.join(t11Shots.dir, 'gingerbread-bakery-closeup-1280x800.png'),
        fullPage: false,
      });

      // Fallback if riding shot wasn't caught on first frame: wait for ginger-0 to board train or ginger-1 to warm at campfire
      if (!isRiding) {
        await expect
          .poll(async () => (await readGingerSnap(deskPage))?.gingerbreadRidingTrain, {
            timeout: 30_000,
          })
          .toBe(true);
        await deskPage.screenshot({
          path: path.join(t11Shots.dir, 'gingerbread-train-or-campfire-1280x800.png'),
          fullPage: false,
        });
      }

      await deskPage.keyboard.press('h');
    } finally {
      await deskCtx.close();
    }
  }

  await eveServer.stop();
});
