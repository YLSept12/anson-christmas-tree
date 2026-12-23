import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const BASELINE_DIR = path.join(ROOT, 'tests', 'baselines', 'v1');

const VIEWPORTS = [
  { width: 360, height: 640, isMobile: true, file: 'main-360x640.png' },
  { width: 390, height: 844, isMobile: true, file: 'main-390x844.png' },
  { width: 1280, height: 800, isMobile: false, file: 'main-1280x800.png' },
];

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

function detectChromeChannel() {
  return CHROME_CANDIDATES.some((p) => fs.existsSync(p)) ? 'chrome' : undefined;
}

function getFreePort() {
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

async function startV1Server(port) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-v1-baseline-'));
  const realQuiz = path.join(ROOT, 'config', 'quiz.json');
  const quizFile = fs.existsSync(realQuiz)
    ? realQuiz
    : path.join(ROOT, 'config', 'quiz.example.json');
  const cabinHash = crypto.createHash('sha256').update('246810').digest('hex');

  const proc = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      DATA_DIR: dataDir,
      ADMIN_TOKEN: 'baseline-admin-token',
      CABIN_PASSWORD_HASH: cabinHash,
      QUIZ_FILE: quizFile,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let errLog = '';
  proc.stderr.on('data', (chunk) => {
    errLog += chunk.toString();
    if (errLog.length > 4000) errLog = errLog.slice(-4000);
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 15_000;
  let up = false;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) {
        up = true;
        break;
      }
    } catch {
      // retry until server listens
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!up) {
    proc.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
    throw new Error(`v1 server failed to start: ${errLog}`);
  }

  return {
    baseUrl,
    async stop() {
      if (!proc.killed) {
        proc.kill();
        await new Promise((r) => {
          const timer = setTimeout(r, 1000);
          proc.once('exit', () => {
            clearTimeout(timer);
            r();
          });
        });
      }
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

async function waitForStableScene(page, loadedAssets) {
  await page.waitForFunction(() => Boolean(window.__xtree?.scene?.ready === true), {
    timeout: 45_000,
  });

  // Wait for key async 3D bundles to finish downloading and decoding.
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (
      loadedAssets.has('/assets/t7-meshes.json') &&
      loadedAssets.has('/assets/clearing-props.glb')
    ) {
      break;
    }
    await new Promise((r) => setTimeout(r, 120));
  }

  // Enter the scene via the real entry button so entry mode finishes cleanly.
  const enterBtn = page.locator('#enterBtn');
  if (await enterBtn.isVisible()) {
    await enterBtn.click();
  }
  await page.waitForFunction(
    () => {
      const entry = document.getElementById('entry');
      return !entry || entry.classList.contains('hidden');
    },
    { timeout: 10_000 },
  );

  // Lock the settled hero angle so baseline shots are deterministic across frame rates.
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const sc = window.__xtree?.scene;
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

async function main() {
  fs.mkdirSync(BASELINE_DIR, { recursive: true });
  const port = await getFreePort();
  const server = await startV1Server(port);
  const channel = detectChromeChannel();
  let browser;
  try {
    browser = await chromium.launch({
      ...(channel ? { channel } : {}),
      headless: true,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
      ],
    });

    for (const vp of VIEWPORTS) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: 1,
        isMobile: vp.isMobile,
        hasTouch: vp.isMobile,
      });
      const page = await context.newPage();
      const loadedAssets = new Set();
      page.on('response', (res) => {
        try {
          const u = new URL(res.url());
          if (res.status() === 200 && u.pathname.startsWith('/assets/')) {
            loadedAssets.add(u.pathname);
          }
        } catch {
          // ignore non-URL responses
        }
      });

      await page.goto(server.baseUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await waitForStableScene(page, loadedAssets);

      const outPath = path.join(BASELINE_DIR, vp.file);
      await page.screenshot({ path: outPath, fullPage: false });
      console.log(
        `Saved ${path.relative(ROOT, outPath)} (assets: ${[...loadedAssets].sort().join(', ')})`,
      );
      await context.close();
    }
  } finally {
    if (browser) await browser.close();
    await server.stop();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
