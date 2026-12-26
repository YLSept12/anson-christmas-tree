import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { comparePngStructure, decodePng } from './helpers/png-diff.js';
import { KEEP_TEST_SHOTS, createShotDir } from './helpers/shots.js';

const ROOT = process.cwd();
const BASELINES_DIR = path.join(ROOT, 'tests', 'baselines', 'v1');
const SERVER_ENTRY = path.join(ROOT, 'apps', 'server', 'dist', 'index.js');
const WEB_DIST_DIR = path.join(ROOT, 'apps', 'web', 'dist');
const FIRST_LOAD_MAX_REQUESTS = 60;
// Soft guard raised to 3.0 MiB in T3 to keep headroom for the day-night atmosphere composer & shared module.
const FIRST_LOAD_MAX_BYTES = 3 * 1024 * 1024;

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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-v2-smoke-'));
  const proc: ChildProcess = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      NODE_ENV: 'production',
      DATA_DIR: dataDir,
      WEB_DIST_DIR,
      RP_ID: '127.0.0.1',
      RP_ORIGIN: `http://127.0.0.1:${port}`,
      ALLOW_SIM_TIME: '1',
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

const VIEWPORTS = [
  { width: 360, height: 640, isMobile: true, file: 'main-360x640.png' },
  { width: 390, height: 844, isMobile: true, file: 'main-390x844.png' },
  { width: 1280, height: 800, isMobile: false, file: 'main-1280x800.png' },
] as const;

let server: StartedServer | null = null;
let p3aShots: ReturnType<typeof createShotDir> | null = null;
let p4Shots: ReturnType<typeof createShotDir> | null = null;
let t3Shots: ReturnType<typeof createShotDir> | null = null;
let t35Shots: ReturnType<typeof createShotDir> | null = null;
let t36Shots: ReturnType<typeof createShotDir> | null = null;

test.beforeAll(async () => {
  p3aShots = createShotDir('v2-p3a');
  p4Shots = createShotDir('v2-p4');
  t3Shots = createShotDir('v2-t3');
  t35Shots = createShotDir('v2-t35');
  t36Shots = KEEP_TEST_SHOTS ? createShotDir('v2-t36') : null;
  server = await startV2Server();
});

test.afterAll(async () => {
  if (server) {
    await server.stop();
    server = null;
  }
  if (p3aShots) {
    p3aShots.cleanup();
    p3aShots = null;
  }
  if (p4Shots) {
    p4Shots.cleanup();
    p4Shots = null;
  }
  if (t3Shots) {
    t3Shots.cleanup();
    t3Shots = null;
  }
  if (t35Shots) {
    t35Shots.cleanup();
    t35Shots = null;
  }
  if (t36Shots) {
    t36Shots.cleanup();
    t36Shots = null;
  }
});

for (const vp of VIEWPORTS) {
  test(`v2 scene smoke & baseline shot (${vp.width}x${vp.height})`, async ({ browser }) => {
    const activeServer = server;
    if (!activeServer || !p3aShots) {
      throw new Error('Server or shot dir was not initialized');
    }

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
    const blobRequests: string[] = [];
    const failedRequests: string[] = [];
    const errorStatuses: string[] = [];
    const assetResponses = new Map<string, number>();
    const budgetPending: Promise<number>[] = [];
    let firstLoadRequests = 0;

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });
    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith('blob:')) {
        blobRequests.push(url);
      } else if (!url.startsWith(activeServer.baseUrl) && !url.startsWith('data:')) {
        externalRequests.push(url);
      }
    });
    page.on('requestfailed', (req) => {
      failedRequests.push(`${req.url()} (${req.failure()?.errorText ?? 'unknown'})`);
      console.log(
        `[browser requestfailed] ${req.url()} (${req.failure()?.errorText ?? 'unknown'})`,
      );
    });
    page.on('response', (res) => {
      const url = res.url();
      try {
        const parsed = new URL(url);
        if (parsed.pathname.startsWith('/assets/')) {
          assetResponses.set(parsed.pathname, res.status());
        }
        const ct = res.headers()['content-type'] ?? '';
        const isSse = parsed.pathname === '/api/events' || ct.includes('text/event-stream');
        if (!url.startsWith('data:')) {
          firstLoadRequests += 1;
          if (res.status() >= 400) {
            errorStatuses.push(`${res.status()} ${url}`);
          }
          if (!isSse) {
            budgetPending.push(
              res
                .body()
                .then((buf) => buf.byteLength)
                .catch(() => Number.parseInt(res.headers()['content-length'] ?? '0', 10) || 0),
            );
          }
        }
      } catch {
        // ignore non-URL responses
      }
    });

    try {
      const response = await page.goto(
        `${activeServer.baseUrl}/?simTime=2026-12-24T21:00:00+08:00`,
        {
          waitUntil: 'domcontentloaded',
          timeout: 30_000,
        },
      );
      expect(response?.status()).toBe(200);

      await page.waitForFunction(
        () => {
          const w = window as unknown as {
            __xtree?: {
              scene?: {
                ready?: boolean;
                ornamentCount?: number;
                getDebugSnapshot?: () => { dayPeriod: string };
              } | null;
              getClockSnapshot?: () => { simActive: boolean };
            };
          };
          return Boolean(
            w.__xtree?.scene?.ready === true &&
              (w.__xtree.scene.ornamentCount ?? 0) >= 1 &&
              w.__xtree.getClockSnapshot?.().simActive === true &&
              w.__xtree.scene.getDebugSnapshot?.().dayPeriod === 'night',
          );
        },
        { timeout: 45_000 },
      );

      // Wait for primary 3D assets to finish downloading and mounting.
      await expect
        .poll(() => assetResponses.get('/assets/t7-sculpted.glb'), { timeout: 20_000 })
        .toBe(200);
      await expect
        .poll(() => assetResponses.get('/assets/clearing-props.glb'), { timeout: 20_000 })
        .toBe(200);
      await expect
        .poll(() => assetResponses.get('/assets/winter-spruces.glb'), { timeout: 20_000 })
        .toBe(200);
      await page.waitForFunction(
        () => {
          const w = window as unknown as {
            __xtree?: {
              scene?: {
                getDebugSnapshot?: () => {
                  starAssetLoaded: boolean;
                  cabinSnowAssetLoaded: boolean;
                  spruceAssetLoaded: boolean;
                };
              } | null;
            };
          };
          const snap = w.__xtree?.scene?.getDebugSnapshot?.();
          return Boolean(
            snap?.starAssetLoaded === true &&
              snap?.cabinSnowAssetLoaded === true &&
              snap?.spruceAssetLoaded === true,
          );
        },
        { timeout: 20_000 },
      );

      // Lock the settled hero angle matching capture-v1-baseline.mjs.
      const snapshot = await page.evaluate(
        () =>
          new Promise<{
            ready: boolean;
            ornamentCount: number;
            disposed: boolean;
          }>((resolve) => {
            const w = window as unknown as {
              __xtree?: {
                scene?: {
                  ready: boolean;
                  ornamentCount: number;
                  disposed: boolean;
                  autoRotate: boolean;
                  orbit: {
                    tAz: number;
                    azimuth: number;
                    polar: number;
                    tPol: number;
                    dist: number;
                    tDist: number;
                  };
                  viewTargetY: number;
                  tViewTargetY: number;
                  entryProgress: number;
                  entryStar: number;
                  treeLightUniforms?: { uIgnite: { value: number } };
                };
              };
            };
            const sc = w.__xtree?.scene;
            if (sc) {
              sc.autoRotate = false;
              sc.orbit.tAz = 0.5;
              sc.orbit.azimuth = 0.5;
              sc.orbit.polar = sc.orbit.tPol;
              sc.orbit.dist = sc.orbit.tDist;
              sc.viewTargetY = sc.tViewTargetY;
              if (sc.treeLightUniforms) sc.treeLightUniforms.uIgnite.value = 1;
              sc.entryProgress = 1;
              sc.entryStar = 1;
            }
            let frames = 0;
            const step = () => {
              frames += 1;
              if (frames >= 6) {
                resolve({
                  ready: Boolean(sc?.ready),
                  ornamentCount: sc?.ornamentCount ?? 0,
                  disposed: Boolean(sc?.disposed),
                });
              } else {
                requestAnimationFrame(step);
              }
            };
            requestAnimationFrame(step);
          }),
      );

      expect(snapshot.ready).toBe(true);
      expect(snapshot.ornamentCount).toBeGreaterThanOrEqual(1);
      expect(snapshot.disposed).toBe(false);

      // Verify lazy-loading invariant: sleigh.glb must NOT be fetched on first load.
      expect(assetResponses.has('/assets/sleigh.glb')).toBe(false);

      // Enforce mobile first-load network budget on 390x844 (before dismissing entry overlay)
      if (vp.width === 390 && vp.height === 844) {
        const firstLoadReqCount = firstLoadRequests;
        const sizes = await Promise.all([...budgetPending]);
        const firstLoadBytes = sizes.reduce((sum, n) => sum + n, 0);
        console.log(
          `[budget 390x844] requests=${firstLoadReqCount}/${FIRST_LOAD_MAX_REQUESTS}, bytes=${firstLoadBytes}/${FIRST_LOAD_MAX_BYTES} (${(firstLoadBytes / 1024 / 1024).toFixed(2)} MiB)`,
        );
        expect(firstLoadReqCount).toBeLessThanOrEqual(FIRST_LOAD_MAX_REQUESTS);
        expect(firstLoadBytes).toBeLessThanOrEqual(FIRST_LOAD_MAX_BYTES);
        expect(failedRequests).toEqual([]);
        expect(errorStatuses).toEqual([]);
      }

      // Dismiss entry overlay so baseline shot matches tests/baselines/v1/main-*.png
      const enterBtn = page.locator('#enterBtn');
      if (await enterBtn.isVisible().catch(() => false)) {
        await enterBtn.click();
        await expect(page.locator('#topbar')).toBeVisible();
        await page.waitForTimeout(350);
        await page.evaluate(
          () =>
            new Promise<void>((resolve) => {
              const w = window as unknown as {
                __xtree?: {
                  scene?: {
                    autoRotate: boolean;
                    orbit: {
                      tAz: number;
                      azimuth: number;
                      polar: number;
                      tPol: number;
                      dist: number;
                      tDist: number;
                    };
                    viewTargetY: number;
                    tViewTargetY: number;
                    entryProgress: number;
                    entryStar: number;
                    treeLightUniforms?: { uIgnite: { value: number } };
                  };
                };
              };
              const sc = w.__xtree?.scene;
              if (sc) {
                sc.autoRotate = false;
                sc.orbit.tAz = 0.5;
                sc.orbit.azimuth = 0.5;
                sc.orbit.polar = sc.orbit.tPol;
                sc.orbit.dist = sc.orbit.tDist;
                sc.viewTargetY = sc.tViewTargetY;
                if (sc.treeLightUniforms) sc.treeLightUniforms.uIgnite.value = 1;
                sc.entryProgress = 1;
                sc.entryStar = 1;
              }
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

      const outPath = path.join(p3aShots.dir, vp.file);
      await page.screenshot({ path: outPath, fullPage: false });

      // Cross-platform structural baseline check (grid downsampled RGB MAE + luminance sanity)
      const baselinePath = path.join(BASELINES_DIR, vp.file);
      const diff = comparePngStructure(baselinePath, outPath, 48);
      console.log(
        `[visual ${vp.width}x${vp.height}] maeRgb=${diff.maeRgb.toFixed(2)} maxCell=${diff.maxCellDiff.toFixed(2)} dark=${diff.actualDarkRatio.toFixed(3)}(base=${diff.baselineDarkRatio.toFixed(3)}) bright=${diff.actualBrightRatio.toFixed(3)} warmGold=${diff.actualWarmGoldRatio.toFixed(3)}`,
      );
      expect(diff.width).toBe(vp.width);
      expect(diff.height).toBe(vp.height);
      expect(diff.maeRgb).toBeLessThanOrEqual(18);
      expect(diff.actualDarkRatio).toBeLessThanOrEqual(0.9);
      expect(Math.abs(diff.actualDarkRatio - diff.baselineDarkRatio)).toBeLessThanOrEqual(0.25);
      expect(diff.actualBrightRatio).toBeLessThanOrEqual(0.35);
      expect(diff.actualWarmGoldRatio).toBeGreaterThanOrEqual(0.005);

      // Trigger timed effects then dispose immediately to ensure timer guards hold cleanly.
      const disposedAfter = await page.evaluate(
        () =>
          new Promise<boolean>((resolve) => {
            const w = window as unknown as {
              __xtree?: {
                scene?: {
                  fireworks: () => void;
                  goldenRain: () => void;
                  dispose: () => void;
                  disposed: boolean;
                } | null;
              };
            };
            const sc = w.__xtree?.scene;
            if (!sc) {
              resolve(false);
              return;
            }
            sc.fireworks();
            sc.goldenRain();
            sc.dispose();
            setTimeout(() => resolve(sc.disposed), 420);
          }),
      );
      expect(disposedAfter).toBe(true);

      expect(blobRequests).toEqual([]);
      expect(externalRequests).toEqual([]);
      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });
}

test('Meshopt GLB assets load under strict CSP including lazy sleigh.glb', async ({ browser }) => {
  const activeServer = server;
  if (!activeServer || !p4Shots) {
    throw new Error('Server or shot dir was not initialized');
  }

  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
  });
  const page = await context.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalRequests: string[] = [];
  const blobRequests: string[] = [];
  const assetResponses = new Map<string, number>();

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
    if (msg.type() === 'warning' || msg.type() === 'error') {
      console.log(`[browser ${msg.type()}] ${msg.text()}`);
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('blob:')) {
      blobRequests.push(url);
    } else if (!url.startsWith(activeServer.baseUrl) && !url.startsWith('data:')) {
      externalRequests.push(url);
    }
  });
  page.on('requestfailed', (req) => {
    console.log(`[browser requestfailed] ${req.url()} (${req.failure()?.errorText ?? 'unknown'})`);
  });
  page.on('response', (res) => {
    try {
      const parsed = new URL(res.url());
      if (parsed.pathname.startsWith('/assets/')) {
        assetResponses.set(parsed.pathname, res.status());
      }
    } catch {
      // ignore non-URL responses
    }
  });

  try {
    const response = await page.goto(activeServer.baseUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    expect(response?.status()).toBe(200);
    const csp = response?.headers()['content-security-policy'] ?? '';
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval'");

    await page.waitForFunction(
      () => {
        const w = window as unknown as {
          __xtree?: {
            scene?: {
              ready?: boolean;
              ornamentCount?: number;
              getDebugSnapshot?: () => { assetsReady: boolean };
            } | null;
          };
        };
        return Boolean(
          w.__xtree?.scene?.ready === true &&
            (w.__xtree.scene.ornamentCount ?? 0) >= 1 &&
            w.__xtree.scene.getDebugSnapshot?.().assetsReady === true,
        );
      },
      { timeout: 45_000 },
    );

    // Dismiss entry overlay so both shots show the unobstructed tree, props, and sky.
    const enterBtn = page.getByRole('button', { name: /进入圣诞树/ });
    if (await enterBtn.isVisible().catch(() => false)) {
      await enterBtn.click();
    }

    await expect
      .poll(() => assetResponses.get('/assets/t7-sculpted.glb'), { timeout: 20_000 })
      .toBe(200);
    await expect
      .poll(() => assetResponses.get('/assets/clearing-props.glb'), { timeout: 20_000 })
      .toBe(200);
    await expect
      .poll(() => assetResponses.get('/assets/winter-spruces.glb'), { timeout: 20_000 })
      .toBe(200);
    await page.waitForFunction(
      () => {
        const w = window as unknown as {
          __xtree?: {
            scene?: {
              getDebugSnapshot?: () => {
                starAssetLoaded: boolean;
                cabinSnowAssetLoaded: boolean;
                spruceAssetLoaded: boolean;
              };
            } | null;
          };
        };
        const snap = w.__xtree?.scene?.getDebugSnapshot?.();
        return Boolean(
          snap?.starAssetLoaded === true &&
            snap?.cabinSnowAssetLoaded === true &&
            snap?.spruceAssetLoaded === true,
        );
      },
      { timeout: 20_000 },
    );
    expect(assetResponses.has('/assets/sleigh.glb')).toBe(false);

    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const w = window as unknown as {
            __xtree?: {
              scene?: {
                autoRotate: boolean;
                orbit: {
                  tAz: number;
                  azimuth: number;
                  polar: number;
                  tPol: number;
                  dist: number;
                  tDist: number;
                };
                viewTargetY: number;
                tViewTargetY: number;
                entryProgress: number;
                entryStar: number;
                treeLightUniforms?: { uIgnite: { value: number } };
              };
            };
          };
          const sc = w.__xtree?.scene;
          if (sc) {
            sc.autoRotate = false;
            sc.orbit.tAz = 0.5;
            sc.orbit.azimuth = 0.5;
            sc.orbit.polar = sc.orbit.tPol;
            sc.orbit.dist = sc.orbit.tDist;
            sc.viewTargetY = sc.tViewTargetY;
            if (sc.treeLightUniforms) sc.treeLightUniforms.uIgnite.value = 1;
            sc.entryProgress = 1;
            sc.entryStar = 1;
          }
          let frames = 0;
          const step = () => {
            frames += 1;
            if (frames >= 8) resolve();
            else requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        }),
    );

    await page.screenshot({
      path: path.join(p4Shots.dir, 'meshopt-scene-1280x800.png'),
      fullPage: false,
    });

    // Trigger lazy Santa sleigh + reindeer GLB decode via MeshoptDecoder.
    await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: { scene?: { launchSanta: () => void } | null };
      };
      w.__xtree?.scene?.launchSanta();
    });

    await expect
      .poll(() => assetResponses.get('/assets/sleigh.glb'), { timeout: 20_000 })
      .toBe(200);

    await page.waitForFunction(
      () => {
        const w = window as unknown as {
          __xtree?: {
            scene?: { getDebugSnapshot?: () => { sleighLoaded: boolean } } | null;
          };
        };
        return w.__xtree?.scene?.getDebugSnapshot?.().sleighLoaded === true;
      },
      { timeout: 20_000 },
    );

    // Verify ReindeerMaster COLOR_0 was decoded by Meshopt and remapped to aLegW.
    const snap = await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: {
          scene?: {
            getDebugSnapshot?: () => {
              sleighLoaded: boolean;
              reindeerLegWeightCount: number;
            };
          } | null;
        };
      };
      return w.__xtree?.scene?.getDebugSnapshot?.() ?? null;
    });

    expect(snap?.sleighLoaded).toBe(true);
    expect(snap?.reindeerLegWeightCount).toBe(3531);

    // Advance flight frames so Santa & reindeer are visibly framed in the night sky.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          let frames = 0;
          const step = () => {
            frames += 1;
            if (frames >= 12) resolve();
            else requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        }),
    );

    await page.screenshot({
      path: path.join(p4Shots.dir, 'meshopt-sleigh-1280x800.png'),
      fullPage: false,
    });

    expect(blobRequests).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('quality tiers high/balanced/saver and remount after dispose', async ({ browser }) => {
  const activeServer = server;
  if (!activeServer) throw new Error('Server was not started');

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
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
    else if (!url.startsWith(activeServer.baseUrl) && !url.startsWith('data:')) {
      externalRequests.push(url);
    }
  });

  try {
    for (const tier of ['high', 'balanced', 'saver'] as const) {
      await page.goto(`${activeServer.baseUrl}/?quality=${tier}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30_000,
      });
      await page.waitForFunction(
        () => {
          const w = window as unknown as {
            __xtree?: {
              scene?: {
                getDebugSnapshot?: () => {
                  ready: boolean;
                  starAssetLoaded: boolean;
                  cabinSnowAssetLoaded: boolean;
                  spruceAssetLoaded: boolean;
                };
              } | null;
            };
          };
          const snap = w.__xtree?.scene?.getDebugSnapshot?.();
          return Boolean(
            snap?.ready === true &&
              snap.starAssetLoaded === true &&
              snap.cabinSnowAssetLoaded === true &&
              snap.spruceAssetLoaded === true,
          );
        },
        { timeout: 45_000 },
      );

      const appliedQuality = await page.evaluate(() => {
        const w = window as unknown as {
          __xtree?: { scene?: { getDebugSnapshot?: () => { quality: string } } | null };
        };
        return w.__xtree?.scene?.getDebugSnapshot?.().quality;
      });
      expect(appliedQuality).toBe(tier);
    }

    // Trigger timed effects + dispose, confirm timers stay silent, then reload cleanly
    const disposed = await page.evaluate(
      () =>
        new Promise<boolean>((resolve) => {
          const w = window as unknown as {
            __xtree?: {
              scene?: {
                fireworks: () => void;
                goldenRain: () => void;
                dispose: () => void;
                disposed: boolean;
              } | null;
            };
          };
          const sc = w.__xtree?.scene;
          if (!sc) {
            resolve(false);
            return;
          }
          sc.fireworks();
          sc.goldenRain();
          sc.dispose();
          setTimeout(() => resolve(sc.disposed), 420);
        }),
    );
    expect(disposed).toBe(true);

    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForFunction(
      () => {
        const w = window as unknown as {
          __xtree?: {
            scene?: {
              getDebugSnapshot?: () => {
                ready: boolean;
                disposed: boolean;
                starAssetLoaded: boolean;
                cabinSnowAssetLoaded: boolean;
                spruceAssetLoaded: boolean;
              };
            } | null;
          };
        };
        const snap = w.__xtree?.scene?.getDebugSnapshot?.();
        return Boolean(
          snap?.ready === true &&
            snap.disposed === false &&
            snap.starAssetLoaded === true &&
            snap.cabinSnowAssetLoaded === true &&
            snap.spruceAssetLoaded === true,
        );
      },
      { timeout: 45_000 },
    );

    expect(blobRequests).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
  }
});

interface RegionStats {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly luma: number;
  readonly warmth: number;
  readonly blownRatio: number;
}

function samplePngRegion(
  pngPath: string,
  x0Frac: number,
  x1Frac: number,
  y0Frac: number,
  y1Frac: number,
): RegionStats {
  const { width, height, rgba } = decodePng(pngPath);
  const x0 = Math.max(0, Math.floor(width * x0Frac));
  const x1 = Math.min(width, Math.max(x0 + 1, Math.floor(width * x1Frac)));
  const y0 = Math.max(0, Math.floor(height * y0Frac));
  const y1 = Math.min(height, Math.max(y0 + 1, Math.floor(height * y1Frac)));
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let blown = 0;
  let n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 4;
      const r = rgba[i] ?? 0;
      const g = rgba[i + 1] ?? 0;
      const b = rgba[i + 2] ?? 0;
      sr += r;
      sg += g;
      sb += b;
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (lum > 246) blown += 1;
      n += 1;
    }
  }
  const r = sr / n;
  const g = sg / n;
  const b = sb / n;
  return {
    r,
    g,
    b,
    luma: 0.2126 * r + 0.7152 * g + 0.0722 * b,
    warmth: (r - b) / Math.max(1, r + g + b),
    blownRatio: blown / n,
  };
}

async function lockHeroAndWaitFrames(
  page: import('@playwright/test').Page,
  frames = 8,
): Promise<void> {
  await page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        const w = window as unknown as {
          __xtree?: {
            scene?: {
              autoRotate: boolean;
              orbit: {
                tAz: number;
                azimuth: number;
                polar: number;
                tPol: number;
                dist: number;
                tDist: number;
              };
              viewTargetY: number;
              tViewTargetY: number;
              entryProgress: number;
              entryStar: number;
              treeLightUniforms?: { uIgnite: { value: number } };
            };
          };
        };
        const sc = w.__xtree?.scene;
        if (sc) {
          sc.autoRotate = false;
          sc.orbit.tAz = 0.5;
          sc.orbit.azimuth = 0.5;
          sc.orbit.polar = sc.orbit.tPol;
          sc.orbit.dist = sc.orbit.tDist;
          sc.viewTargetY = sc.tViewTargetY;
          if (sc.treeLightUniforms) sc.treeLightUniforms.uIgnite.value = 1;
          sc.entryProgress = 1;
          sc.entryStar = 1;
        }
        let n = 0;
        const step = () => {
          n += 1;
          if (n >= count) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    frames,
  );
}

async function waitDataUrlLuma(page: import('@playwright/test').Page): Promise<number> {
  return page.evaluate(async () => {
    const w = window as unknown as {
      __xtree?: {
        scene?: { capturePhoto: (opts?: { title?: string; subtitle?: string }) => string } | null;
      };
    };
    const dataUrl = w.__xtree?.scene?.capturePhoto({
      title: 'Anson的圣诞树',
      subtitle: '昼夜采样',
    });
    if (!dataUrl) throw new Error('capturePhoto returned empty URL');
    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2d context missing');
    ctx.drawImage(img, 0, 0, 96, 128);
    const data = ctx.getImageData(0, 0, 96, 128).data;
    let sum = 0;
    const px = 96 * 128;
    for (let i = 0; i < data.length; i += 4) {
      sum += 0.2126 * (data[i] ?? 0) + 0.7152 * (data[i + 1] ?? 0) + 0.0722 * (data[i + 2] ?? 0);
    }
    return sum / px;
  });
}

async function openPeriod(
  baseUrl: string,
  targetPage: import('@playwright/test').Page,
  iso: string,
  expectedPeriod: string,
  extraQuery = '',
): Promise<void> {
  const query = extraQuery ? `&${extraQuery}` : '';
  await targetPage.goto(`${baseUrl}/?simTime=${encodeURIComponent(iso)}${query}`, {
    waitUntil: 'domcontentloaded',
    timeout: 30_000,
  });
  await targetPage.waitForFunction(
    (period) => {
      const w = window as unknown as {
        __xtree?: {
          scene?: {
            ready?: boolean;
            getDebugSnapshot?: () => {
              dayPeriod: string;
              starAssetLoaded: boolean;
              cabinSnowAssetLoaded: boolean;
              spruceAssetLoaded: boolean;
            };
          } | null;
          getClockSnapshot?: () => { simActive: boolean; dayPeriod: string };
        };
      };
      const snap = w.__xtree?.scene?.getDebugSnapshot?.();
      const clk = w.__xtree?.getClockSnapshot?.();
      return Boolean(
        snap?.ready === true &&
          snap.starAssetLoaded === true &&
          snap.cabinSnowAssetLoaded === true &&
          snap.spruceAssetLoaded === true &&
          clk?.simActive === true &&
          clk.dayPeriod === period &&
          snap.dayPeriod === period,
      );
    },
    expectedPeriod,
    { timeout: 45_000 },
  );
  const enterBtn = targetPage.locator('#enterBtn');
  if (await enterBtn.isVisible().catch(() => false)) {
    await enterBtn.click();
    await expect(targetPage.locator('#topbar')).toBeVisible();
    await targetPage.waitForTimeout(300);
  }
  await lockHeroAndWaitFrames(targetPage, 6);
}

const t3DesktopQuality = process.env.KEEP_TEST_SHOTS === '1' ? '' : 'quality=saver';

test('T3 day-night cycle: 5 desktop periods & capturePhoto', async ({ browser }) => {
  test.setTimeout(process.env.CI ? 360_000 : 240_000);
  const activeServer = server;
  if (!activeServer || !t3Shots) {
    throw new Error('Server or T3 shot dir was not initialized');
  }

  const desktopCtx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
  });
  const page = await desktopCtx.newPage();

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
    else if (!url.startsWith(activeServer.baseUrl) && !url.startsWith('data:')) {
      externalRequests.push(url);
    }
  });

  try {
    const periods = [
      { key: 'dawn', iso: '2026-12-24T06:30:00+08:00', shot: 'dawn-1280x800.png' },
      { key: 'day', iso: '2026-12-24T12:00:00+08:00', shot: 'day-1280x800.png' },
      { key: 'dusk', iso: '2026-12-24T17:45:00+08:00', shot: 'dusk-1280x800.png' },
      { key: 'night', iso: '2026-12-24T21:00:00+08:00', shot: 'night-1280x800.png' },
      { key: 'late_night', iso: '2026-12-24T02:00:00+08:00', shot: 'late-night-1280x800.png' },
    ] as const;

    const stats: Record<string, { sky: RegionStats; snow: RegionStats; full: RegionStats }> = {};
    let dayPhotoLuma = 0;
    let nightPhotoLuma = 0;

    for (const p of periods) {
      await openPeriod(activeServer.baseUrl, page, p.iso, p.key, t3DesktopQuality);
      const outPath = path.join(t3Shots.dir, p.shot);
      await page.screenshot({ path: outPath, fullPage: false });
      const sky = samplePngRegion(outPath, 0.1, 0.9, 0.08, 0.28);
      const snow = samplePngRegion(outPath, 0.12, 0.88, 0.78, 0.93);
      const full = samplePngRegion(outPath, 0, 1, 0, 1);
      stats[p.key] = { sky, snow, full };
      console.log(
        `[T3 ${p.key}] skyLuma=${sky.luma.toFixed(1)} (R=${sky.r.toFixed(1)} G=${sky.g.toFixed(1)} B=${sky.b.toFixed(1)} warm=${sky.warmth.toFixed(3)}) snowLuma=${snow.luma.toFixed(1)} blown=${(snow.blownRatio * 100).toFixed(1)}% fullLuma=${full.luma.toFixed(1)}`,
      );
      if (p.key === 'day') {
        if (t35Shots) {
          fs.copyFileSync(outPath, path.join(t35Shots.dir, 'day-1280x800.png'));
        }
        if (t36Shots) {
          fs.copyFileSync(outPath, path.join(t36Shots.dir, 'day-1280x800.png'));
        }
        dayPhotoLuma = await waitDataUrlLuma(page);
        // Reuse the already-loaded daytime page for the T3.5 foreground spruce closeup
        // (avoids a redundant software-WebGL cold start on CI).
        if (t35Shots) {
          await page.evaluate(
            () =>
              new Promise<void>((resolve) => {
                const w = window as unknown as {
                  __xtree?: {
                    scene?: {
                      autoRotate: boolean;
                      orbit: {
                        tAz: number;
                        azimuth: number;
                        polar: number;
                        tPol: number;
                        dist: number;
                        tDist: number;
                      };
                      viewTargetY: number;
                      tViewTargetY: number;
                    };
                  };
                };
                const sc = w.__xtree?.scene;
                if (sc) {
                  sc.autoRotate = false;
                  sc.orbit.tAz = 1.87;
                  sc.orbit.azimuth = 1.87;
                  sc.orbit.tPol = 1.5;
                  sc.orbit.polar = 1.5;
                  sc.orbit.tDist = 16.4;
                  sc.orbit.dist = 16.4;
                  sc.tViewTargetY = 1.85;
                  sc.viewTargetY = 1.85;
                }
                let n = 0;
                const step = () => {
                  n += 1;
                  if (n >= 8) resolve();
                  else requestAnimationFrame(step);
                };
                requestAnimationFrame(step);
              }),
          );
          await page.screenshot({
            path: path.join(t35Shots.dir, 'spruce-closeup-1280x800.png'),
            fullPage: false,
          });
        }
        // Only when KEEP_TEST_SHOTS=1: reuse the loaded daytime page for T3.6 cabin gable closeups.
        if (t36Shots) {
          const cabinViews = [
            {
              file: 'cabin-left-side-1280x800.png',
              az: 0.14,
              pol: 1.4,
              dist: 9.2,
              targetY: 2.1,
            },
            {
              file: 'cabin-right-side-1280x800.png',
              az: -2.62,
              pol: 1.43,
              dist: 15.2,
              targetY: 1.25,
            },
          ] as const;
          for (const view of cabinViews) {
            await page.evaluate(
              (v) =>
                new Promise<void>((resolve) => {
                  const w = window as unknown as {
                    __xtree?: {
                      scene?: {
                        autoRotate: boolean;
                        orbit: {
                          tAz: number;
                          azimuth: number;
                          polar: number;
                          tPol: number;
                          dist: number;
                          tDist: number;
                        };
                        viewTargetY: number;
                        tViewTargetY: number;
                      };
                    };
                  };
                  const sc = w.__xtree?.scene;
                  if (sc) {
                    sc.autoRotate = false;
                    sc.orbit.tAz = v.az;
                    sc.orbit.azimuth = v.az;
                    sc.orbit.tPol = v.pol;
                    sc.orbit.polar = v.pol;
                    sc.orbit.tDist = v.dist;
                    sc.orbit.dist = v.dist;
                    sc.tViewTargetY = v.targetY;
                    sc.viewTargetY = v.targetY;
                  }
                  let n = 0;
                  const step = () => {
                    n += 1;
                    if (n >= 8) resolve();
                    else requestAnimationFrame(step);
                  };
                  requestAnimationFrame(step);
                }),
              view,
            );
            await page.screenshot({
              path: path.join(t36Shots.dir, view.file),
              fullPage: false,
            });
          }
        }
      } else if (p.key === 'dusk') {
        if (t35Shots) {
          fs.copyFileSync(outPath, path.join(t35Shots.dir, 'dusk-1280x800.png'));
        }
      } else if (p.key === 'night') {
        if (t35Shots) {
          fs.copyFileSync(outPath, path.join(t35Shots.dir, 'night-1280x800.png'));
        }
        if (t36Shots) {
          fs.copyFileSync(outPath, path.join(t36Shots.dir, 'night-1280x800.png'));
        }
        nightPhotoLuma = await waitDataUrlLuma(page);
      }
    }

    const dawn = stats.dawn;
    const day = stats.day;
    const dusk = stats.dusk;
    const night = stats.night;
    const lateNight = stats.late_night;
    if (!dawn || !day || !dusk || !night || !lateNight) {
      throw new Error('Missing period samples');
    }

    // Distinctness & anti-whiteout invariants across all 5 periods
    expect(day.sky.luma).toBeGreaterThan(night.sky.luma + 45);
    expect(day.snow.luma).toBeGreaterThan(night.snow.luma + 20);
    expect(day.snow.blownRatio).toBeLessThan(0.2);
    expect(day.full.blownRatio).toBeLessThan(0.15);
    expect(dusk.sky.warmth).toBeGreaterThan(dawn.sky.warmth + 0.02);
    expect(dusk.sky.warmth).toBeGreaterThan(night.sky.warmth + 0.04);
    expect(dawn.sky.luma).toBeGreaterThan(lateNight.sky.luma + 15);
    expect(day.sky.luma).toBeGreaterThan(dawn.sky.luma + 20);
    expect(lateNight.sky.luma).toBeLessThanOrEqual(night.sky.luma + 2);
    console.log(
      `[T3 capturePhoto] dayLuma=${dayPhotoLuma.toFixed(1)} nightLuma=${nightPhotoLuma.toFixed(1)}`,
    );
    expect(dayPhotoLuma).toBeGreaterThan(nightPhotoLuma + 20);

    expect(blobRequests).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await desktopCtx.close();
  }
});

test('T3 day-night cycle: desktop theme orthogonality & dusk/night UI', async ({ browser }) => {
  test.setTimeout(process.env.CI ? 300_000 : 180_000);
  const activeServer = server;
  if (!activeServer) {
    throw new Error('Server was not started');
  }

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalRequests: string[] = [];
  const blobRequests: string[] = [];

  const desktopCtx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
  });
  const page = await desktopCtx.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('blob:')) blobRequests.push(url);
    else if (!url.startsWith(activeServer.baseUrl) && !url.startsWith('data:')) {
      externalRequests.push(url);
    }
  });

  try {
    // Theme × Time-of-Day orthogonality (4 themes in day, switch to dusk, switch back to night)
    await openPeriod(
      activeServer.baseUrl,
      page,
      '2026-12-24T12:00:00+08:00',
      'day',
      t3DesktopQuality,
    );
    await page.locator('#arrangeBtn').click();
    await expect(page.locator('#arrangePanel')).toBeVisible();
    const themeCards = [
      { id: 'emerald', label: '雪夜翡翠' },
      { id: 'aurora', label: '极光冰蓝' },
      { id: 'champagne', label: '香槟鎏金' },
      { id: 'rose', label: '玫瑰星河' },
    ] as const;
    for (const theme of themeCards) {
      await page.locator('#themeGrid button.theme-card', { hasText: theme.label }).click();
      await expect
        .poll(() =>
          page.evaluate(() => {
            const w = window as unknown as {
              __xtree?: {
                scene?: { getDebugSnapshot?: () => { themeId: string; dayPeriod: string } } | null;
              };
            };
            return w.__xtree?.scene?.getDebugSnapshot?.() ?? null;
          }),
        )
        .toMatchObject({ themeId: theme.id, dayPeriod: 'day' });
    }
    await page.locator('#arrangePanel .close-btn').click();
    await expect(page.locator('#arrangePanel')).toBeHidden();

    // Sample unobstructed settled theme pixels via SceneFacade.setTheme(..., { instant: true })
    // so software-WebGL frame rate never truncates the 2.4s cross-fade mid-transition.
    const themeLumas: Record<string, { r: number; g: number; b: number }> = {};
    for (const theme of themeCards) {
      await page.evaluate((id) => {
        const w = window as unknown as {
          __xtree?: { scene?: { setTheme: (t: string, opts?: { instant?: boolean }) => void } };
        };
        w.__xtree?.scene?.setTheme(id, { instant: true });
      }, theme.id);
      await lockHeroAndWaitFrames(page, 6);
      const shotBuf = await page.screenshot({ fullPage: false });
      const tmp = path.join(os.tmpdir(), `xtree-t3-theme-${theme.id}.png`);
      fs.writeFileSync(tmp, shotBuf);
      const sample = samplePngRegion(tmp, 0.08, 0.35, 0.08, 0.45);
      fs.rmSync(tmp, { force: true });
      themeLumas[theme.id] = { r: sample.r, g: sample.g, b: sample.b };
      console.log(
        `[T3 theme-day ${theme.id}] R=${sample.r.toFixed(1)} G=${sample.g.toFixed(1)} B=${sample.b.toFixed(1)}`,
      );
    }
    const emeraldRgb = themeLumas.emerald;
    const roseRgb = themeLumas.rose;
    expect(emeraldRgb && roseRgb).toBeTruthy();
    if (emeraldRgb && roseRgb) {
      const themeDelta =
        Math.abs(emeraldRgb.r - roseRgb.r) +
        Math.abs(emeraldRgb.g - roseRgb.g) +
        Math.abs(emeraldRgb.b - roseRgb.b);
      console.log(`[T3 theme-day delta emerald↔rose] ${themeDelta.toFixed(1)}`);
      expect(themeDelta).toBeGreaterThan(8);
    }

    // Also verify dusk preserves theme orthogonality and switches cleanly back to night via UI
    await page.locator('#arrangeBtn').click();
    await expect(page.locator('#arrangePanel')).toBeVisible();
    await page.locator('#timeModeSeg button[data-time-mode="dusk"]').click();
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const w = window as unknown as {
              __xtree?: {
                scene?: { getDebugSnapshot?: () => { themeId: string; dayPeriod: string } } | null;
              };
            };
            return w.__xtree?.scene?.getDebugSnapshot?.() ?? null;
          }),
        { timeout: 20_000 },
      )
      .toMatchObject({ themeId: 'rose', dayPeriod: 'dusk' });
    await page.locator('#timeModeSeg button[data-time-mode="night"]').click();
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const w = window as unknown as {
              __xtree?: { scene?: { getDebugSnapshot?: () => { dayPeriod: string } } | null };
            };
            return w.__xtree?.scene?.getDebugSnapshot?.().dayPeriod;
          }),
        { timeout: 20_000 },
      )
      .toBe('night');

    // Simulate visibility wake from background tab
    await page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await lockHeroAndWaitFrames(page, 4);

    expect(blobRequests).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await desktopCtx.close();
  }
});

test('T3 day-night cycle: mobile 360x640 persistence & saver tier', async ({ browser }) => {
  test.setTimeout(process.env.CI ? 300_000 : 180_000);
  const activeServer = server;
  if (!activeServer || !t3Shots) {
    throw new Error('Server or T3 shot dir was not initialized');
  }

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalRequests: string[] = [];
  const blobRequests: string[] = [];

  // Mobile 360x640 shots (day, dusk, arrange drawer) + persistence + saver tier check
  const mobileCtx = await browser.newContext({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  const mPage = await mobileCtx.newPage();
  mPage.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  mPage.on('pageerror', (err) => pageErrors.push(err.message));
  mPage.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('blob:')) blobRequests.push(url);
    else if (!url.startsWith(activeServer.baseUrl) && !url.startsWith('data:')) {
      externalRequests.push(url);
    }
  });

  try {
    await openPeriod(activeServer.baseUrl, mPage, '2026-12-24T12:00:00+08:00', 'day');
    const mobileDayPath = path.join(t3Shots.dir, 'day-360x640.png');
    await mPage.screenshot({ path: mobileDayPath, fullPage: false });
    if (t35Shots) {
      fs.copyFileSync(mobileDayPath, path.join(t35Shots.dir, 'day-360x640.png'));
    }

    await openPeriod(activeServer.baseUrl, mPage, '2026-12-24T17:45:00+08:00', 'dusk');
    await mPage.screenshot({ path: path.join(t3Shots.dir, 'dusk-360x640.png'), fullPage: false });

    await mPage.locator('#arrangeBtn').click();
    await expect(mPage.locator('#arrangePanel')).toBeVisible();
    await mPage.waitForFunction(() => {
      const el = document.getElementById('arrangePanel');
      return el !== null && Number.parseFloat(getComputedStyle(el).opacity) >= 0.99;
    });
    await expect(mPage.locator('#timeModeSeg')).toBeVisible();
    await mPage.screenshot({
      path: path.join(t3Shots.dir, 'arrange-360x640.png'),
      fullPage: false,
    });

    // Switch to manual day mode and verify persistence across reload on a night simTime
    await mPage.locator('#timeModeSeg button[data-time-mode="day"]').click();
    await mPage.waitForTimeout(400);
    const saved = await mPage.evaluate(() => localStorage.getItem('xtree-time-mode'));
    expect(saved).toBe('day');

    await mPage.goto(`${activeServer.baseUrl}/?simTime=2026-12-24T21:00:00+08:00`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    await mPage.waitForFunction(
      () => {
        const w = window as unknown as {
          __xtree?: {
            scene?: {
              getDebugSnapshot?: () => { ready: boolean; timeMode: string; dayPeriod: string };
            } | null;
          };
        };
        const snap = w.__xtree?.scene?.getDebugSnapshot?.();
        return Boolean(snap?.ready === true && snap.timeMode === 'day' && snap.dayPeriod === 'day');
      },
      { timeout: 45_000 },
    );

    // Saver quality tier in daytime still renders clearly bright sky
    await mPage.evaluate(() => localStorage.removeItem('xtree-time-mode'));
    await openPeriod(
      activeServer.baseUrl,
      mPage,
      '2026-12-24T12:00:00+08:00',
      'day',
      'quality=saver',
    );
    const saverTmp = path.join(os.tmpdir(), 'xtree-t3-saver-day.png');
    fs.writeFileSync(saverTmp, await mPage.screenshot({ fullPage: false }));
    const saverSky = samplePngRegion(saverTmp, 0.1, 0.9, 0.08, 0.28);
    fs.rmSync(saverTmp, { force: true });
    console.log(`[T3 saver day] skyLuma=${saverSky.luma.toFixed(1)}`);
    expect(saverSky.luma).toBeGreaterThan(80);

    expect(blobRequests).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await mobileCtx.close();
  }
});
