import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { comparePngStructure } from './helpers/png-diff.js';
import { createShotDir } from './helpers/shots.js';

const ROOT = process.cwd();
const BASELINES_DIR = path.join(ROOT, 'tests', 'baselines', 'v1');
const SERVER_ENTRY = path.join(ROOT, 'apps', 'server', 'dist', 'index.js');
const WEB_DIST_DIR = path.join(ROOT, 'apps', 'web', 'dist');
const FIRST_LOAD_MAX_REQUESTS = 60;
const FIRST_LOAD_MAX_BYTES = Math.round(2.2 * 1024 * 1024);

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

test.beforeAll(async () => {
  p3aShots = createShotDir('v2-p3a');
  p4Shots = createShotDir('v2-p4');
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
      const response = await page.goto(activeServer.baseUrl, {
        waitUntil: 'domcontentloaded',
        timeout: 30_000,
      });
      expect(response?.status()).toBe(200);

      await page.waitForFunction(
        () => {
          const w = window as unknown as {
            __xtree?: { scene?: { ready?: boolean; ornamentCount?: number } | null };
          };
          return Boolean(
            w.__xtree?.scene?.ready === true && (w.__xtree.scene.ornamentCount ?? 0) >= 1,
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
      await page.waitForFunction(
        () => {
          const w = window as unknown as {
            __xtree?: {
              scene?: {
                getDebugSnapshot?: () => {
                  starAssetLoaded: boolean;
                  cabinSnowAssetLoaded: boolean;
                };
              } | null;
            };
          };
          const snap = w.__xtree?.scene?.getDebugSnapshot?.();
          return Boolean(snap?.starAssetLoaded === true && snap?.cabinSnowAssetLoaded === true);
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
    await page.waitForFunction(
      () => {
        const w = window as unknown as {
          __xtree?: {
            scene?: {
              getDebugSnapshot?: () => {
                starAssetLoaded: boolean;
                cabinSnowAssetLoaded: boolean;
              };
            } | null;
          };
        };
        const snap = w.__xtree?.scene?.getDebugSnapshot?.();
        return Boolean(snap?.starAssetLoaded === true && snap?.cabinSnowAssetLoaded === true);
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
                };
              } | null;
            };
          };
          const snap = w.__xtree?.scene?.getDebugSnapshot?.();
          return Boolean(
            snap?.ready === true &&
              snap.starAssetLoaded === true &&
              snap.cabinSnowAssetLoaded === true,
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
              };
            } | null;
          };
        };
        const snap = w.__xtree?.scene?.getDebugSnapshot?.();
        return Boolean(
          snap?.ready === true &&
            snap.disposed === false &&
            snap.starAssetLoaded === true &&
            snap.cabinSnowAssetLoaded === true,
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
