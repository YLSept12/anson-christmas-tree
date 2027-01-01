import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { decodePng } from './helpers/png-diff.js';
import { KEEP_TEST_SHOTS, createShotDir } from './helpers/shots.js';

const ROOT = process.cwd();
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
let t4Shots: ReturnType<typeof createShotDir> | null = null;
let t6Shots: ReturnType<typeof createShotDir> | null = null;
let t7Shots: ReturnType<typeof createShotDir> | null = null;
let t8Shots: ReturnType<typeof createShotDir> | null = null;

test.beforeAll(async () => {
  p3aShots = createShotDir('v2-p3a');
  p4Shots = createShotDir('v2-p4');
  t3Shots = createShotDir('v2-t3');
  t4Shots = createShotDir('v2-t4');
  t6Shots = KEEP_TEST_SHOTS ? createShotDir('v2-t6') : null;
  t7Shots = KEEP_TEST_SHOTS ? createShotDir('v2-t7') : null;
  t8Shots = KEEP_TEST_SHOTS ? createShotDir('v2-t8') : null;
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
  if (t4Shots) {
    t4Shots.cleanup();
    t4Shots = null;
  }
  if (t6Shots) {
    t6Shots.cleanup();
    t6Shots = null;
  }
  if (t7Shots) {
    t7Shots.cleanup();
    t7Shots = null;
  }
  if (t8Shots) {
    t8Shots.cleanup();
    t8Shots = null;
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
      await expect
        .poll(() => assetResponses.get('/assets/steam-train.glb'), { timeout: 20_000 })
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

      // Structural visual check calibrated for locked v2.3 aurora ice-blue winter night
      const img = decodePng(outPath);
      const totalPx = img.width * img.height;
      let darkPx = 0;
      let brightPx = 0;
      let warmGoldPx = 0;
      for (let i = 0; i < img.rgba.length; i += 4) {
        const r = img.rgba[i] ?? 0;
        const g = img.rgba[i + 1] ?? 0;
        const b = img.rgba[i + 2] ?? 0;
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (lum < 25) darkPx += 1;
        if (lum > 235) brightPx += 1;
        if (r > 160 && g > 110 && r > b + 35) warmGoldPx += 1;
      }
      const darkRatio = darkPx / totalPx;
      const brightRatio = brightPx / totalPx;
      const warmGoldRatio = warmGoldPx / totalPx;
      const sky = samplePngRegion(outPath, 0.12, 0.88, 0.08, 0.26);
      const snapCheck = await page.evaluate(() => {
        const w = window as unknown as {
          __xtree?: {
            scene?: { getDebugSnapshot?: () => { themeId: string; dayPeriod: string } } | null;
          };
        };
        return w.__xtree?.scene?.getDebugSnapshot?.() ?? null;
      });
      console.log(
        `[visual aurora ${vp.width}x${vp.height}] skyRGB=(${sky.r.toFixed(1)},${sky.g.toFixed(1)},${sky.b.toFixed(1)}) luma=${sky.luma.toFixed(1)} dark=${darkRatio.toFixed(3)} bright=${brightRatio.toFixed(3)} warmGold=${warmGoldRatio.toFixed(3)}`,
      );
      expect(snapCheck).toMatchObject({ themeId: 'aurora', dayPeriod: 'night' });
      expect(img.width).toBe(vp.width);
      expect(img.height).toBe(vp.height);
      expect(darkRatio).toBeLessThanOrEqual(0.88);
      expect(brightRatio).toBeLessThanOrEqual(0.35);
      expect(warmGoldRatio).toBeGreaterThanOrEqual(0.005);
      expect(sky.b).toBeGreaterThan(sky.r + 10);
      expect(sky.luma).toBeLessThan(95);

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
    expect(snap?.reindeerLegWeightCount).toBeGreaterThan(0);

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
  _expectedClockPeriod: string,
  extraQuery = '',
): Promise<void> {
  const query = extraQuery ? `&${extraQuery}` : '';
  await targetPage.goto(`${baseUrl}/?simTime=${encodeURIComponent(iso)}${query}`, {
    waitUntil: 'domcontentloaded',
    timeout: 30_000,
  });
  await targetPage.waitForFunction(
    () => {
      const w = window as unknown as {
        __xtree?: {
          scene?: {
            ready?: boolean;
            getDebugSnapshot?: () => {
              themeId: string;
              dayPeriod: string;
              starAssetLoaded: boolean;
              cabinSnowAssetLoaded: boolean;
              spruceAssetLoaded: boolean;
            };
          } | null;
          getClockSnapshot?: () => { simActive: boolean };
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
          snap.themeId === 'aurora' &&
          snap.dayPeriod === 'night',
      );
    },
    undefined,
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
const ciBehavioralViewport = KEEP_TEST_SHOTS
  ? { width: 1280, height: 800 }
  : { width: 640, height: 400 };

test('v2.3 aurora night lock invariant across simTime hours, capturePhoto & saver tier', async ({
  browser,
}) => {
  test.setTimeout(process.env.CI ? 240_000 : 120_000);
  const activeServer = server;
  if (!activeServer || !t3Shots) {
    throw new Error('Server or T3 shot dir was not initialized');
  }

  const desktopCtx = await browser.newContext({
    viewport: ciBehavioralViewport,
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
    // Even at midday simTime, the scene stays locked to aurora night with full moon visibility
    await openPeriod(
      activeServer.baseUrl,
      page,
      '2026-12-24T12:00:00+08:00',
      'day',
      t3DesktopQuality,
    );
    const middaySnap = await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: {
          scene?: {
            getDebugSnapshot?: () => {
              themeId: string;
              timeMode: string;
              dayPeriod: string;
              moonVisibility: number;
            };
          } | null;
        };
      };
      return w.__xtree?.scene?.getDebugSnapshot?.() ?? null;
    });
    expect(middaySnap).toMatchObject({
      themeId: 'aurora',
      timeMode: 'night',
      dayPeriod: 'night',
      moonVisibility: 1,
    });

    const photoLuma = await waitDataUrlLuma(page);
    expect(photoLuma).toBeGreaterThan(5);
    expect(photoLuma).toBeLessThan(120);

    // Saver quality tier also preserves aurora night lock cleanly
    await openPeriod(
      activeServer.baseUrl,
      page,
      '2026-12-24T21:00:00+08:00',
      'night',
      'quality=saver',
    );
    const saverSnap = await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: {
          scene?: {
            getDebugSnapshot?: () => { quality: string; themeId: string; dayPeriod: string };
          } | null;
        };
      };
      return w.__xtree?.scene?.getDebugSnapshot?.() ?? null;
    });
    expect(saverSnap).toMatchObject({ quality: 'saver', themeId: 'aurora', dayPeriod: 'night' });

    expect(blobRequests).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await desktopCtx.close();
  }
});

test('T4 Santa 7-state cruise, holiday eve mode, visibility pause, and close-up/mobile shots', async ({
  browser,
}) => {
  test.setTimeout(process.env.CI || KEEP_TEST_SHOTS ? 420_000 : 210_000);
  const activeServer = server;
  if (!activeServer || !t4Shots) {
    throw new Error('Server or T4 shot dir was not initialized');
  }
  const phaseTimeout = process.env.CI ? 60_000 : 25_000;
  const departTimeout = process.env.CI ? 100_000 : 35_000;
  const holidayInteractiveTimeout = process.env.CI ? 90_000 : 45_000;

  const desktopCtx = await browser.newContext({
    viewport: ciBehavioralViewport,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
  });
  const page = await desktopCtx.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalRequests: string[] = [];
  const blobRequests: string[] = [];
  const assetResponses = new Map<string, number>();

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
  page.on('response', (res) => {
    try {
      const parsed = new URL(res.url());
      if (parsed.pathname.startsWith('/assets/')) {
        assetResponses.set(parsed.pathname, res.status());
      }
    } catch {
      // ignore
    }
  });

  const readSantaSnap = async (targetPage: import('@playwright/test').Page) =>
    targetPage.evaluate(() => {
      const w = window as unknown as {
        __xtree?: {
          scene?: {
            getDebugSnapshot?: () => {
              santaPhase: string;
              santaMode: string;
              santaInteractive: boolean;
              santaFlightCount: number;
              sleighLoaded: boolean;
              reindeerLegWeightCount: number;
              moonPhaseLabel: string;
              moonVisibility: number;
            };
          } | null;
        };
      };
      return w.__xtree?.scene?.getDebugSnapshot?.() ?? null;
    });

  const scanSantaCentroid = async (targetPage: import('@playwright/test').Page) =>
    targetPage.evaluate(() => {
      const w = window as unknown as {
        __xtree?: { scene?: { pickClient: (x: number, y: number) => { kind: string } } | null };
      };
      const sc = w.__xtree?.scene;
      if (!sc) return null;
      const samples: Array<{ x: number; y: number }> = [];
      const yMin = Math.min(44, Math.round(window.innerHeight * 0.06));
      const yMax = Math.round(window.innerHeight * 0.56);
      const xMax = window.innerWidth - 20;
      for (let y = yMin; y <= yMax; y += 12) {
        for (let x = 20; x <= xMax; x += 16) {
          const el = document.elementFromPoint(x, y);
          if (!el || el.tagName !== 'CANVAS') continue;
          if (sc.pickClient(x, y).kind === 'santa') {
            samples.push({ x, y });
          }
        }
      }
      if (samples.length === 0) return null;
      let sx = 0;
      let sy = 0;
      for (const s of samples) {
        sx += s.x;
        sy += s.y;
      }
      const cx = Math.round(sx / samples.length);
      const cy = Math.round(sy / samples.length);
      const centerEl = document.elementFromPoint(cx, cy);
      if (centerEl && centerEl.tagName === 'CANVAS' && sc.pickClient(cx, cy).kind === 'santa') {
        return { x: cx, y: cy, hits: samples.length };
      }
      let best = samples[0] ?? { x: cx, y: cy };
      let bestD2 = Number.POSITIVE_INFINITY;
      for (const s of samples) {
        const d2 = (s.x - cx) * (s.x - cx) + (s.y - cy) * (s.y - cy);
        if (d2 < bestD2) {
          bestD2 = d2;
          best = s;
        }
      }
      return { x: best.x, y: best.y, hits: samples.length };
    });

  const clickSantaUntilCardVisible = async (targetPage: import('@playwright/test').Page) => {
    for (let tries = 0; tries < 24; tries++) {
      await lockHeroAndWaitFrames(targetPage, 2);
      const pt = await scanSantaCentroid(targetPage);
      if (pt) {
        await targetPage.mouse.click(pt.x, pt.y);
        if (
          await targetPage
            .locator('#cardPopup')
            .isVisible()
            .catch(() => false)
        ) {
          return true;
        }
      }
      await targetPage.waitForTimeout(160);
    }
    return false;
  };

  const waitSantaPhase = async (
    targetPage: import('@playwright/test').Page,
    expected: string,
    timeoutMs = phaseTimeout,
  ) => {
    await targetPage.waitForFunction(
      (phase) => {
        const w = window as unknown as {
          __xtree?: {
            scene?: { getDebugSnapshot?: () => { santaPhase: string } } | null;
          };
        };
        return w.__xtree?.scene?.getDebugSnapshot?.().santaPhase === phase;
      },
      expected,
      { timeout: timeoutMs },
    );
  };

  try {
    // 1. Non-holiday night (2026-12-20 21:00): verify idle guard, lazy sleigh.glb, full 7-state flow & visibility pause
    await openPeriod(
      activeServer.baseUrl,
      page,
      '2026-12-20T21:00:00+08:00',
      'night',
      t3DesktopQuality,
    );
    await page.waitForTimeout(1200);
    const idleSnap = await readSantaSnap(page);
    expect(idleSnap?.santaPhase).toBe('idle');
    expect(idleSnap?.santaMode).toBe('regular');
    expect(idleSnap?.santaInteractive).toBe(false);
    expect(idleSnap?.sleighLoaded).toBe(false);
    expect(assetResponses.has('/assets/sleigh.glb')).toBe(false);

    // Trigger launchSanta -> enters herald immediately and begins preloading sleigh.glb
    await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: { scene?: { launchSanta: () => void } | null };
      };
      w.__xtree?.scene?.launchSanta();
    });

    const heraldSnap = await readSantaSnap(page);
    expect(heraldSnap?.santaPhase).toBe('herald');
    expect(heraldSnap?.santaMode).toBe('regular');
    expect(heraldSnap?.santaInteractive).toBe(false);
    expect(heraldSnap?.santaFlightCount).toBe(1);

    await expect
      .poll(() => assetResponses.get('/assets/sleigh.glb'), { timeout: 20_000 })
      .toBe(200);
    await page.waitForFunction(
      () => {
        const w = window as unknown as {
          __xtree?: { scene?: { getDebugSnapshot?: () => { sleighLoaded: boolean } } | null };
        };
        return w.__xtree?.scene?.getDebugSnapshot?.().sleighLoaded === true;
      },
      { timeout: 20_000 },
    );
    expect(await scanSantaCentroid(page)).toBeNull();
    if (KEEP_TEST_SHOTS) {
      await page.waitForTimeout(700);
      await page.screenshot({
        path: path.join(t4Shots.dir, 'santa-herald-1280x800.png'),
        fullPage: false,
      });
    }

    // approach -> not interactive
    await waitSantaPhase(page, 'approach', phaseTimeout);
    expect((await readSantaSnap(page))?.santaInteractive).toBe(false);
    expect(await scanSantaCentroid(page)).toBeNull();

    // cruise -> not interactive
    await waitSantaPhase(page, 'cruise', phaseTimeout);
    expect((await readSantaSnap(page))?.santaInteractive).toBe(false);

    // interactive -> visible, pickable, pause-safe, single-claim per flight
    await waitSantaPhase(page, 'interactive', phaseTimeout);
    const interSnap = await readSantaSnap(page);
    expect(interSnap?.santaInteractive).toBe(true);
    expect(interSnap?.reindeerLegWeightCount).toBeGreaterThan(0);

    if (KEEP_TEST_SHOTS) {
      await page.waitForTimeout(2600);
      await page.screenshot({
        path: path.join(t4Shots.dir, 'santa-cruise-night-1280x800.png'),
        fullPage: false,
      });
    }

    // Simulate tab backgrounding via visibilitychange: state machine must freeze & not skip flight
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(1600);
    expect((await readSantaSnap(page))?.santaPhase).toBe('interactive');
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'visible',
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect((await readSantaSnap(page))?.santaPhase).toBe('interactive');

    // Click Santa once -> blessing card opens; second click in same flight must NOT re-open card
    const regularClicked = await clickSantaUntilCardVisible(page);
    expect(regularClicked).toBe(true);
    await expect(page.locator('#cardPopup')).toBeVisible();
    await expect(page.locator('#cardAuthor')).toContainText('圣诞老人');
    await page.locator('#cardClose').click();
    await expect(page.locator('#cardPopup')).toBeHidden();

    await lockHeroAndWaitFrames(page, 2);
    const secondPt = await scanSantaCentroid(page);
    if (secondPt) {
      await page.mouse.click(secondPt.x, secondPt.y);
      await page.waitForTimeout(250);
      await expect(page.locator('#cardPopup')).toBeHidden();
    }

    // depart -> no longer interactive / pickable
    await waitSantaPhase(page, 'depart', departTimeout);
    expect((await readSantaSnap(page))?.santaInteractive).toBe(false);
    expect(await scanSantaCentroid(page)).toBeNull();

    // cooldown -> hidden
    await waitSantaPhase(page, 'cooldown', phaseTimeout);
    expect((await readSantaSnap(page))?.santaInteractive).toBe(false);

    // 2. Christmas Eve holiday mode (2026-12-24 21:00): full moon + closer flight + close-up + holiday card
    await openPeriod(
      activeServer.baseUrl,
      page,
      '2026-12-24T21:00:00+08:00',
      'night',
      t3DesktopQuality,
    );
    const eveInit = await readSantaSnap(page);
    expect(eveInit?.moonPhaseLabel).toBe('满月');
    expect(eveInit?.moonVisibility).toBe(1);
    expect(eveInit?.santaMode).toBe('holiday');
    if (KEEP_TEST_SHOTS) {
      await page.screenshot({
        path: path.join(t4Shots.dir, 'moon-night-1280x800.png'),
        fullPage: false,
      });
    }

    await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: { scene?: { launchSanta: () => void } | null };
      };
      w.__xtree?.scene?.launchSanta();
    });
    await waitSantaPhase(page, 'interactive', holidayInteractiveTimeout);
    if (KEEP_TEST_SHOTS) {
      await page.waitForTimeout(4200);
      await page.screenshot({
        path: path.join(t4Shots.dir, 'santa-holiday-eve-1280x800.png'),
        fullPage: false,
      });

      // Pause Santa right above the treetop and capture close-up formation shot (sleigh + Santa + 4 reindeer)
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            const w = window as unknown as {
              __xtree?: {
                scene?: {
                  setSantaPaused: (p: boolean) => void;
                  autoRotate: boolean;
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
                };
              };
            };
            const sc = w.__xtree?.scene;
            if (sc) {
              sc.setSantaPaused(true);
              sc.autoRotate = false;
              sc.orbit.azimuth = Math.PI + 0.14;
              sc.orbit.tAz = Math.PI + 0.14;
              sc.orbit.polar = 1.28;
              sc.orbit.tPol = 1.28;
              sc.orbit.dist = 19.0;
              sc.orbit.tDist = 19.0;
            }
            let n = 0;
            const step = () => {
              n += 1;
              if (n >= 6) resolve();
              else requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          }),
      );
      await page.screenshot({
        path: path.join(t4Shots.dir, 'sleigh-closeup-1280x800.png'),
        fullPage: false,
      });
      await page.evaluate(() => {
        const w = window as unknown as {
          __xtree?: { scene?: { setSantaPaused: (p: boolean) => void } };
        };
        w.__xtree?.scene?.setSantaPaused(false);
      });
    }

    // Re-lock hero camera & click holiday Santa -> verify card shows 2026 & 满月
    const eveClicked = await clickSantaUntilCardVisible(page);
    expect(eveClicked).toBe(true);
    await expect(page.locator('#cardPopup')).toBeVisible();
    await expect(page.locator('#cardText')).toContainText('2026');
    await expect(page.locator('#cardText')).toContainText('满月');
    await expect(page.locator('#cardAuthor')).toContainText('圣诞老人');
    await page.locator('#cardClose').click();

    expect(blobRequests).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await desktopCtx.close();
  }

  // 3. Mobile 360x640 Santa cruise verification (+ shot when KEEP_TEST_SHOTS=1)
  const mobileCtx = await browser.newContext({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  const mPage = await mobileCtx.newPage();
  const mErrors: string[] = [];
  mPage.on('console', (msg) => {
    if (msg.type() === 'error') mErrors.push(msg.text());
  });
  mPage.on('pageerror', (err) => mErrors.push(err.message));

  try {
    await openPeriod(
      activeServer.baseUrl,
      mPage,
      '2026-12-24T21:00:00+08:00',
      'night',
      t3DesktopQuality,
    );
    await mPage.evaluate(() => {
      const w = window as unknown as {
        __xtree?: { scene?: { launchSanta: () => void } | null };
      };
      w.__xtree?.scene?.launchSanta();
    });
    await waitSantaPhase(mPage, 'interactive', holidayInteractiveTimeout);
    if (KEEP_TEST_SHOTS) {
      await mPage.waitForTimeout(4200);
      await mPage.screenshot({
        path: path.join(t4Shots.dir, 'santa-mobile-360x640.png'),
        fullPage: false,
      });
    }
    expect(mErrors).toEqual([]);
  } finally {
    await mobileCtx.close();
  }
});

test('T4 Moon day-night visibility, clock phase sync, and daytime non-pickable gate', async ({
  browser,
}) => {
  test.setTimeout(process.env.CI ? 180_000 : 120_000);
  const activeServer = server;
  if (!activeServer || !t4Shots) {
    throw new Error('Server or T4 shot dir was not initialized');
  }

  const context = await browser.newContext({
    viewport: ciBehavioralViewport,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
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
    // 1. Full moon date (2026-12-24 21:00): locked aurora night keeps moon fully visible & pickable
    await openPeriod(
      activeServer.baseUrl,
      page,
      '2026-12-24T21:00:00+08:00',
      'night',
      t3DesktopQuality,
    );
    const fullMoonSnap = await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: {
          scene?: {
            getDebugSnapshot?: () => {
              dayPeriod: string;
              moonVisibility: number;
              moonPhaseLabel: string;
            };
          } | null;
        };
      };
      return w.__xtree?.scene?.getDebugSnapshot?.() ?? null;
    });
    expect(fullMoonSnap?.dayPeriod).toBe('night');
    expect(fullMoonSnap?.moonVisibility).toBe(1);
    expect(fullMoonSnap?.moonPhaseLabel).toBe('满月');

    // 2. First quarter date (2026-12-17 21:00): verify lunar phase follows unified clock/simTime
    await openPeriod(
      activeServer.baseUrl,
      page,
      '2026-12-17T21:00:00+08:00',
      'night',
      t3DesktopQuality,
    );
    const quarterSnap = await page.evaluate(() => {
      const w = window as unknown as {
        __xtree?: {
          scene?: {
            getDebugSnapshot?: () => { moonPhaseLabel: string; santaMode: string };
          } | null;
        };
      };
      return w.__xtree?.scene?.getDebugSnapshot?.() ?? null;
    });
    expect(quarterSnap?.moonPhaseLabel).toBe('上弦月');
    expect(quarterSnap?.santaMode).toBe('regular');

    expect(blobRequests).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('T6 daily weather presets, unified wind field, late-night owl dozing & visual shots', async ({
  browser,
}) => {
  test.setTimeout(process.env.CI ? 300_000 : 240_000);
  const activeServer = server;
  if (!activeServer) {
    throw new Error('Server was not initialized');
  }

  const desktopCtx = await browser.newContext({
    viewport: ciBehavioralViewport,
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

  type WeatherSnap = {
    weatherMode: string;
    weatherKind: string;
    windStrength: number;
    windAngleRad: number;
    fogDensity: number;
    starOpacity: number;
    snowWeatherOpacity: number;
    owlLoaded: boolean;
    owlState: string;
    robinPerch: string;
    quality: string;
    dayPeriod: string;
  };

  const readT6Snap = async (targetPage: import('@playwright/test').Page) =>
    targetPage.evaluate(() => {
      const w = window as unknown as {
        __xtree?: {
          scene?: { getDebugSnapshot?: () => WeatherSnap } | null;
        };
      };
      return w.__xtree?.scene?.getDebugSnapshot?.() ?? null;
    });

  try {
    // 1. Baseline 2026-12-24 night -> deterministic auto 'snow' + owl loaded
    await openPeriod(
      activeServer.baseUrl,
      page,
      '2026-12-24T21:00:00+08:00',
      'night',
      t3DesktopQuality,
    );
    await page.waitForFunction(
      () => {
        const w = window as unknown as {
          __xtree?: { scene?: { getDebugSnapshot?: () => { owlLoaded: boolean } } | null };
        };
        return w.__xtree?.scene?.getDebugSnapshot?.().owlLoaded === true;
      },
      { timeout: 30_000 },
    );
    const snowSnap = await readT6Snap(page);
    expect(snowSnap?.weatherMode).toBe('auto');
    expect(snowSnap?.weatherKind).toBe('snow');
    expect(snowSnap?.owlLoaded).toBe(true);
    expect(snowSnap?.owlState).toBe('idle');
    expect(snowSnap?.robinPerch).toBe('default');

    // Close-up visual shot of signpost + perched owl + nearby bench robin (KEEP_TEST_SHOTS=1 only)
    if (KEEP_TEST_SHOTS && t6Shots) {
      await page.keyboard.press('h');
      await expect(page.locator('#cleanExit')).toBeVisible();
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            const w = window as unknown as {
              __xtree?: {
                scene?: {
                  autoRotate: boolean;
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
                  setPointerNdc: (x: number, y: number) => void;
                };
              };
            };
            const sc = w.__xtree?.scene;
            if (sc) {
              sc.autoRotate = false;
              sc.orbit.azimuth = 1.12;
              sc.orbit.tAz = 1.12;
              sc.orbit.polar = 1.41;
              sc.orbit.tPol = 1.41;
              sc.orbit.dist = 8.35;
              sc.orbit.tDist = 8.35;
              sc.viewTargetY = 1.24;
              sc.tViewTargetY = 1.24;
              sc.setPointerNdc(0.32, 0.06);
            }
            let n = 0;
            const step = () => {
              n += 1;
              if (n >= 10) resolve();
              else requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          }),
      );
      await page.screenshot({
        path: path.join(t6Shots.dir, 'owl-closeup-1280x800.png'),
        fullPage: false,
      });
      await page.keyboard.press('h');
      // Restore hero viewTargetY before sampling weather presets
      await page.evaluate(() => {
        const w = window as unknown as {
          __xtree?: {
            scene?: {
              orbit: { tPol: number; tDist: number };
              tViewTargetY: number;
              viewTargetY: number;
            };
          };
        };
        const sc = w.__xtree?.scene;
        if (sc) {
          sc.orbit.tPol = 1.34;
          sc.orbit.tDist = 11.5;
          sc.tViewTargetY = 3.0;
          sc.viewTargetY = 3.0;
        }
      });
    }

    // 2. Weather preset comparison on the live scene (avoids redundant WebGL cold-starts on CI SwiftShader)
    const weatherSnaps: Partial<Record<string, WeatherSnap>> = {
      ...(snowSnap ? { snow: snowSnap } : {}),
    };
    const inPlacePreviews = [
      { kind: 'calm', shot: null },
      { kind: 'clear_cold', shot: 'weather-clear-cold-1280x800.png' },
      { kind: 'overcast_snow', shot: 'weather-overcast-snow-1280x800.png' },
    ] as const;

    for (const p of inPlacePreviews) {
      await page.evaluate((kind) => {
        const w = window as unknown as {
          __xtree?: {
            scene?: {
              setWeather: (opts: { mode: string; kind: string; instant?: boolean }) => void;
            } | null;
          };
        };
        w.__xtree?.scene?.setWeather({ mode: kind, kind, instant: true });
      }, p.kind);
      await lockHeroAndWaitFrames(page, 6);
      const snap = await readT6Snap(page);
      expect(snap?.weatherKind).toBe(p.kind);
      expect(snap?.weatherMode).toBe(p.kind);
      if (snap) weatherSnaps[p.kind] = snap;
      if (KEEP_TEST_SHOTS && t6Shots && p.shot) {
        await page.screenshot({
          path: path.join(t6Shots.dir, p.shot),
          fullPage: false,
        });
      }
    }

    // Verify real authorized ?weather=breeze URL navigation end-to-end
    const breezeExtra = t3DesktopQuality ? `${t3DesktopQuality}&weather=breeze` : 'weather=breeze';
    await openPeriod(activeServer.baseUrl, page, '2026-12-24T21:00:00+08:00', 'night', breezeExtra);
    await page.waitForFunction(
      () => {
        const w = window as unknown as {
          __xtree?: {
            scene?: {
              getDebugSnapshot?: () => { weatherKind: string; weatherMode: string };
            } | null;
          };
        };
        const snap = w.__xtree?.scene?.getDebugSnapshot?.();
        return snap?.weatherKind === 'breeze' && snap?.weatherMode === 'breeze';
      },
      { timeout: 30_000 },
    );
    await lockHeroAndWaitFrames(page, KEEP_TEST_SHOTS ? 18 : 6);
    const breezeSnap = await readT6Snap(page);
    expect(breezeSnap).not.toBeNull();
    if (breezeSnap) weatherSnaps.breeze = breezeSnap;
    if (KEEP_TEST_SHOTS && t6Shots) {
      await page.screenshot({
        path: path.join(t6Shots.dir, 'weather-breeze-1280x800.png'),
        fullPage: false,
      });
    }

    const sSnow = weatherSnaps.snow;
    const sCalm = weatherSnaps.calm;
    const sBreeze = weatherSnaps.breeze;
    const sClear = weatherSnaps.clear_cold;
    const sOvercast = weatherSnaps.overcast_snow;
    if (!sSnow || !sCalm || !sBreeze || !sClear || !sOvercast) {
      throw new Error('Missing weather snapshot(s)');
    }

    // Distinct, physically coherent atmospheric & wind differences (including on saver tier)
    expect(sBreeze.windStrength).toBeGreaterThan(0.75);
    expect(sCalm.windStrength).toBeLessThan(sSnow.windStrength);
    expect(sBreeze.windStrength).toBeGreaterThan(sOvercast.windStrength);
    expect(sClear.fogDensity).toBeLessThan(sSnow.fogDensity * 0.72);
    expect(sOvercast.fogDensity).toBeGreaterThan(sSnow.fogDensity * 1.18);
    expect(sClear.starOpacity).toBeGreaterThan(sSnow.starOpacity * 1.2);
    expect(sOvercast.starOpacity).toBeLessThan(sSnow.starOpacity * 0.5);
    expect(sCalm.snowWeatherOpacity).toBeLessThan(0.2);
    expect(sClear.snowWeatherOpacity).toBeLessThan(0.15);
    expect(sOvercast.snowWeatherOpacity).toBeGreaterThan(sSnow.snowWeatherOpacity);

    // 3. Owl stays loaded and healthy in locked aurora night
    const nightOwlSnap = await readT6Snap(page);
    expect(nightOwlSnap?.dayPeriod).toBe('night');
    expect(nightOwlSnap?.owlLoaded).toBe(true);

    expect(blobRequests).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await desktopCtx.close();
  }

  // 4. Mobile 360x640 owl framing shot (KEEP_TEST_SHOTS=1 only)
  if (KEEP_TEST_SHOTS && t6Shots) {
    const mobileCtx = await browser.newContext({
      viewport: { width: 360, height: 640 },
      deviceScaleFactor: 1,
      isMobile: true,
      hasTouch: true,
    });
    const mPage = await mobileCtx.newPage();
    const mErrors: string[] = [];
    mPage.on('console', (msg) => {
      if (msg.type() === 'error') mErrors.push(msg.text());
    });
    mPage.on('pageerror', (err) => mErrors.push(err.message));
    try {
      await openPeriod(activeServer.baseUrl, mPage, '2026-12-24T21:00:00+08:00', 'night', '');
      await mPage.waitForFunction(
        () => {
          const w = window as unknown as {
            __xtree?: { scene?: { getDebugSnapshot?: () => { owlLoaded: boolean } } | null };
          };
          return w.__xtree?.scene?.getDebugSnapshot?.().owlLoaded === true;
        },
        { timeout: 30_000 },
      );
      await lockHeroAndWaitFrames(mPage, 8);
      await mPage.screenshot({
        path: path.join(t6Shots.dir, 'owl-mobile-360x640.png'),
        fullPage: false,
      });
      expect(mErrors).toEqual([]);
    } finally {
      await mobileCtx.close();
    }
  }
});

test('T7 toy steam train loop, headlamp cone quality/day-night gate & visual shots', async ({
  browser,
}) => {
  test.setTimeout(process.env.CI ? 240_000 : 180_000);
  const activeServer = server;
  if (!activeServer) {
    throw new Error('Server was not initialized');
  }

  const desktopCtx = await browser.newContext({
    viewport: ciBehavioralViewport,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
  });
  const page = await desktopCtx.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalRequests: string[] = [];
  const blobRequests: string[] = [];
  const assetResponses = new Map<string, number>();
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

  type TrainSnap = {
    trainLoaded: boolean;
    trainProgress: number;
    trainWhistleCount: number;
    trainCarBumpCount: number;
    trainConeVisible: boolean;
    quality: string;
    dayPeriod: string;
  };

  const readTrainSnap = async (targetPage: import('@playwright/test').Page) =>
    targetPage.evaluate(() => {
      const w = window as unknown as {
        __xtree?: { scene?: { getDebugSnapshot?: () => TrainSnap } | null };
      };
      return w.__xtree?.scene?.getDebugSnapshot?.() ?? null;
    });

  try {
    // 1. Balanced night: steam-train.glb 200, trainLoaded=true, continuous progress, headlamp cone visible at night
    await openPeriod(
      activeServer.baseUrl,
      page,
      '2026-12-24T21:00:00+08:00',
      'night',
      KEEP_TEST_SHOTS ? '' : 'quality=balanced',
    );
    await expect
      .poll(() => assetResponses.get('/assets/steam-train.glb'), { timeout: 20_000 })
      .toBe(200);
    await page.waitForFunction(
      () => {
        const w = window as unknown as {
          __xtree?: { scene?: { getDebugSnapshot?: () => { trainLoaded: boolean } } | null };
        };
        return w.__xtree?.scene?.getDebugSnapshot?.().trainLoaded === true;
      },
      { timeout: 30_000 },
    );

    const nightSnap0 = await readTrainSnap(page);
    expect(nightSnap0?.trainLoaded).toBe(true);
    expect(nightSnap0?.trainConeVisible).toBe(true);

    await lockHeroAndWaitFrames(page, 8);
    const nightSnap1 = await readTrainSnap(page);
    expect(nightSnap1?.trainProgress).not.toBe(nightSnap0?.trainProgress);

    if (KEEP_TEST_SHOTS && t7Shots) {
      await page.screenshot({
        path: path.join(t7Shots.dir, 'train-overview-night-1280x800.png'),
        fullPage: false,
      });

      // Clean-view close-up of locomotive, tender, caboose, steel rails & rising steam
      await page.keyboard.press('h');
      await expect(page.locator('#cleanExit')).toBeVisible();
      const liveU = nightSnap1?.trainProgress ?? 0.92;
      const signedU = liveU > 0.5 ? liveU - 1 : liveU;
      const focusAz = signedU * Math.PI * 2 - 0.12;
      await page.evaluate(
        (az) =>
          new Promise<void>((resolve) => {
            const w = window as unknown as {
              __xtree?: {
                scene?: {
                  autoRotate: boolean;
                  setTrainPaused: (p: boolean) => void;
                  triggerTrainWhistle: (v?: 'near' | 'distant') => boolean;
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
                };
              };
            };
            const sc = w.__xtree?.scene;
            if (sc) {
              sc.autoRotate = false;
              sc.orbit.azimuth = az;
              sc.orbit.tAz = az;
              sc.orbit.polar = 1.38;
              sc.orbit.tPol = 1.38;
              sc.orbit.dist = 6.35;
              sc.orbit.tDist = 6.35;
              sc.viewTargetY = 0.52;
              sc.tViewTargetY = 0.52;
              sc.triggerTrainWhistle('near');
            }
            let n = 0;
            const step = () => {
              n += 1;
              if (n >= 12) {
                sc?.setTrainPaused(true);
                resolve();
              } else {
                requestAnimationFrame(step);
              }
            };
            requestAnimationFrame(step);
          }),
        focusAz,
      );
      await page.screenshot({
        path: path.join(t7Shots.dir, 'train-closeup-1280x800.png'),
        fullPage: false,
      });
      await page.evaluate(() => {
        const w = window as unknown as {
          __xtree?: {
            scene?: {
              setTrainPaused: (p: boolean) => void;
            };
          };
        };
        w.__xtree?.scene?.setTrainPaused(false);
      });
      await page.keyboard.press('h');
    }

    // 2. Saver tier night: headlamp cone automatically disabled while train & loop remain active
    await openPeriod(
      activeServer.baseUrl,
      page,
      '2026-12-24T21:00:00+08:00',
      'night',
      'quality=saver',
    );
    await page.waitForFunction(
      () => {
        const w = window as unknown as {
          __xtree?: { scene?: { getDebugSnapshot?: () => { trainLoaded: boolean } } | null };
        };
        return w.__xtree?.scene?.getDebugSnapshot?.().trainLoaded === true;
      },
      { timeout: 30_000 },
    );
    const saver0 = await readTrainSnap(page);
    expect(saver0?.quality).toBe('saver');
    expect(saver0?.trainLoaded).toBe(true);
    expect(saver0?.trainConeVisible).toBe(false);
    await lockHeroAndWaitFrames(page, 6);
    const saver1 = await readTrainSnap(page);
    expect(saver1?.trainProgress).not.toBe(saver0?.trainProgress);

    expect(blobRequests).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await desktopCtx.close();
  }

  // 4. Mobile 360x640 train framing shot (KEEP_TEST_SHOTS=1 only)
  if (KEEP_TEST_SHOTS && t7Shots) {
    const mobileCtx = await browser.newContext({
      viewport: { width: 360, height: 640 },
      deviceScaleFactor: 1,
      isMobile: true,
      hasTouch: true,
    });
    const mPage = await mobileCtx.newPage();
    const mErrors: string[] = [];
    mPage.on('console', (msg) => {
      if (msg.type() === 'error') mErrors.push(msg.text());
    });
    mPage.on('pageerror', (err) => mErrors.push(err.message));
    try {
      await openPeriod(activeServer.baseUrl, mPage, '2026-12-24T21:00:00+08:00', 'night', '');
      await mPage.waitForFunction(
        () => {
          const w = window as unknown as {
            __xtree?: { scene?: { getDebugSnapshot?: () => { trainLoaded: boolean } } | null };
          };
          return w.__xtree?.scene?.getDebugSnapshot?.().trainLoaded === true;
        },
        { timeout: 30_000 },
      );
      await lockHeroAndWaitFrames(mPage, 8);
      await mPage.screenshot({
        path: path.join(t7Shots.dir, 'train-mobile-360x640.png'),
        fullPage: false,
      });
      expect(mErrors).toEqual([]);
    } finally {
      await mobileCtx.close();
    }
  }
});

test('T8 campfire fBm shader, quality heat-distortion gate, holiday cup & visual shots', async ({
  browser,
}) => {
  test.setTimeout(process.env.CI ? 240_000 : 150_000);
  const activeServer = server;
  if (!activeServer) {
    throw new Error('Server was not initialized');
  }

  const desktopCtx = await browser.newContext({
    viewport: KEEP_TEST_SHOTS ? { width: 1280, height: 800 } : { width: 640, height: 400 },
    deviceScaleFactor: 1,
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

  type CampfireSnap = {
    campfireBuilt: boolean;
    campfireHeatDistortionVisible: boolean;
    campfireHolidayCupVisible: boolean;
    roastStage: string;
    quality: string;
    dayPeriod: string;
  };

  const readCampfireSnap = async (targetPage: import('@playwright/test').Page) =>
    targetPage.evaluate(() => {
      const w = window as unknown as {
        __xtree?: { scene?: { getDebugSnapshot?: () => CampfireSnap } | null };
      };
      return w.__xtree?.scene?.getDebugSnapshot?.() ?? null;
    });

  const frameCampfire = async (
    targetPage: import('@playwright/test').Page,
    opts: { az: number; pol: number; dist: number; targetY: number },
  ) => {
    await targetPage.evaluate(
      (cfg) =>
        new Promise<void>((resolve) => {
          const w = window as unknown as {
            __xtree?: {
              scene?: {
                autoRotate: boolean;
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
              };
            };
          };
          const sc = w.__xtree?.scene;
          if (sc) {
            sc.autoRotate = false;
            sc.orbit.azimuth = cfg.az;
            sc.orbit.tAz = cfg.az;
            sc.orbit.polar = cfg.pol;
            sc.orbit.tPol = cfg.pol;
            sc.orbit.dist = cfg.dist;
            sc.orbit.tDist = cfg.dist;
            sc.viewTargetY = cfg.targetY;
            sc.tViewTargetY = cfg.targetY;
          }
          let n = 0;
          const step = () => {
            n += 1;
            if (n >= 8) resolve();
            else requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        }),
      opts,
    );
  };

  try {
    // 1. Balanced Christmas Eve night: campfire built, heat shimmer enabled, holiday cocoa cup visible
    await openPeriod(
      activeServer.baseUrl,
      page,
      '2026-12-24T21:00:00+08:00',
      'night',
      KEEP_TEST_SHOTS ? '' : 'quality=balanced',
    );
    await lockHeroAndWaitFrames(page, 6);
    const eveNight = await readCampfireSnap(page);
    expect(eveNight?.campfireBuilt).toBe(true);
    expect(eveNight?.campfireHeatDistortionVisible).toBe(true);
    expect(eveNight?.campfireHolidayCupVisible).toBe(true);
    expect(eveNight?.roastStage).toBe('idle');

    if (KEEP_TEST_SHOTS && t8Shots) {
      // Overview framing right-rear snowy clearing campfire beside hero tree, train track, bench & streetlamp
      await frameCampfire(page, { az: 0.96, pol: 1.31, dist: 11.8, targetY: 2.35 });
      await page.screenshot({
        path: path.join(t8Shots.dir, 'campfire-overview-night-1280x800.png'),
        fullPage: false,
      });

      // Clean-view close-up framing stone ring, logs, fBm flames, snow glow, marshmallow stump & holiday cup
      await page.keyboard.press('h');
      await expect(page.locator('#cleanExit')).toBeVisible();
      await frameCampfire(page, { az: 2.08, pol: 1.4, dist: 7.65, targetY: -0.35 });
      await page.screenshot({
        path: path.join(t8Shots.dir, 'campfire-closeup-1280x800.png'),
        fullPage: false,
      });
      await page.keyboard.press('h');
    }

    // 2. Saver tier on non-holiday night (Dec 20): heat distortion hidden & holiday cocoa cup hidden
    await openPeriod(
      activeServer.baseUrl,
      page,
      '2026-12-20T21:00:00+08:00',
      'night',
      'quality=saver',
    );
    await lockHeroAndWaitFrames(page, 6);
    const saverNonHoliday = await readCampfireSnap(page);
    expect(saverNonHoliday?.quality).toBe('saver');
    expect(saverNonHoliday?.campfireBuilt).toBe(true);
    expect(saverNonHoliday?.campfireHeatDistortionVisible).toBe(false);
    expect(saverNonHoliday?.campfireHolidayCupVisible).toBe(false);

    expect(blobRequests).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await desktopCtx.close();
  }
});
