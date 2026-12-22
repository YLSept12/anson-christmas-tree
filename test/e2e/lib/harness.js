'use strict';
// Shared e2e harness: temp server + CDP page helpers.
// Polling-based waits only (no bare sleep) so tests are stable on slow CI.
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launchChrome, closeChrome } = require('./cdp');

const ROOT = path.join(__dirname, '..', '..', '..');
const SHOTS_DIR = path.join(ROOT, 'test-shots');
const CABIN_PIN = '246810';

function quizFile() {
  const real = path.join(ROOT, 'config', 'quiz.json');
  return fs.existsSync(real) ? real : path.join(ROOT, 'config', 'quiz.example.json');
}

// Legal ornament fixtures for the temp server's data dir (must pass publicView).
// Includes the system welcome ornament so the tree looks like production.
const FIXTURE_TYPES = ['ball', 'star', 'bell', 'snowflake', 'gift', 'candy'];
const FIXTURE_COLORS = ['red', 'gold', 'silver', 'blue', 'pink', 'green', 'purple', 'white'];
function makeOrnamentFixtures(count = 25) {
  const list = [{
    id: 'welcome-santa', type: 'star', color: 'gold', theta: 0.6, height: 0.62, radius: 0.98,
    blessing: '圣诞快乐！先答对关于我的问题，再把装饰挂上树吧。',
    anonymous: false, name: '圣诞老人', score: null, system: true,
    deviceId: 'system', createdAt: new Date(Date.UTC(2026, 11, 1, 0, 0, 0)).toISOString(),
  }];
  for (let i = 1; i < count; i++) {
    const anonymous = i % 3 === 0;
    list.push({
      id: 'fixture-ornament-' + i,
      type: FIXTURE_TYPES[i % FIXTURE_TYPES.length],
      color: FIXTURE_COLORS[i % FIXTURE_COLORS.length],
      theta: (i * 0.83) % (Math.PI * 2),
      height: 0.15 + (i % 8) * 0.09,
      radius: 1.05,
      anonymous,
      name: anonymous ? null : '测试朋友' + i,
      score: 10,
      system: false,
      deviceId: 'fixture-device-' + i,
      createdAt: new Date(Date.UTC(2026, 11, 1, 0, 0, i)).toISOString(),
    });
  }
  return list.slice(0, Math.max(0, count));
}

function writeSeed(dataDir, seed) {
  if (!seed) return;
  fs.mkdirSync(dataDir, { recursive: true });
  if (Array.isArray(seed.ornaments)) {
    fs.writeFileSync(path.join(dataDir, 'ornaments.json'), JSON.stringify(seed.ornaments, null, 2));
  }
  if (Array.isArray(seed.letters)) {
    fs.writeFileSync(path.join(dataDir, 'letters.json'), JSON.stringify(seed.letters, null, 2));
  }
}

async function startServer({ port = 34611, env = {}, seed = null } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-e2e-data-'));
  writeSeed(dataDir, seed);
  const hash = crypto.createHash('sha256').update(CABIN_PIN).digest('hex');
  const proc = spawn('node', ['server.js'], {
    cwd: ROOT,
    env: {
      ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir,
      ADMIN_TOKEN: 'e2e-admin-token', CABIN_PASSWORD_HASH: hash,
      QUIZ_FILE: quizFile(), ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let errLog = '';
  proc.stderr.on('data', (d) => { errLog += d.toString(); if (errLog.length > 8000) errLog = errLog.slice(-4000); });
  const base = `http://127.0.0.1:${port}`;
  const t0 = Date.now();
  let up = false;
  while (Date.now() - t0 < 12000) {
    try { const r = await fetch(base + '/api/health'); if (r.ok) { up = true; break; } } catch {}
    await new Promise((r) => setTimeout(r, 80));
  }
  if (!up) { try { proc.kill(); } catch {} throw new Error('server did not start: ' + errLog); }
  return {
    base, port, proc, dataDir,
    async stop() {
      try { proc.kill(); } catch {}
      await new Promise((r) => setTimeout(r, 150));
      try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch {}
    },
  };
}

function quizAnswers(score) {
  const cfg = JSON.parse(fs.readFileSync(quizFile(), 'utf8'));
  const answers = {};
  cfg.questions.forEach((q, i) => {
    answers[q.id] = i < score ? q.answer : q.options.find((o) => o.id !== q.answer).id;
  });
  return { answers, total: cfg.questions.length, passScore: cfg.passScore };
}

class Page {
  constructor(cdp, base) {
    this.cdp = cdp;
    this.base = base;
    this.dpr = 1;
    this.mobile = true;
  }

  async setViewport(width, height, { mobile = true, dpr = 1 } = {}) {
    this.width = width; this.height = height; this.mobile = mobile; this.dpr = dpr;
    await this.cdp.send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: dpr, mobile,
      screenWidth: width, screenHeight: height,
    });
    await this.cdp.send('Emulation.setTouchEmulationEnabled', { enabled: !!mobile, maxTouchPoints: mobile ? 5 : 1 });
  }

  async goto(urlPath = '/', { waitScene = true, timeout = 30000 } = {}) {
    const loadP = this.cdp.once('Page.loadEventFired');
    await this.cdp.send('Page.navigate', { url: this.base + urlPath });
    await Promise.race([loadP, new Promise((r) => setTimeout(r, 8000))]);
    if (waitScene) {
      await this.waitFor(() => !!(window.__xtree && window.__xtree.scene && window.__xtree.scene.ready === true), { timeout, label: 'scene ready' });
      await this.waitFor(() => !!window.__xtreeEntered, { timeout: 2500, label: 'entry' }).catch(() => {});
    }
  }

  async reload(opts) {
    const loadP = this.cdp.once('Page.loadEventFired');
    await this.cdp.send('Page.reload', { ignoreCache: true });
    await Promise.race([loadP, new Promise((r) => setTimeout(r, 8000))]);
    if (opts && opts.waitScene !== false) {
      await this.waitFor(() => !!(window.__xtree && window.__xtree.scene && window.__xtree.scene.ready === true), { timeout: 30000, label: 'scene ready' });
    }
  }

  async evaluate(fn, ...args) {
    const expr = `(${fn.toString()})(${args.map((a) => JSON.stringify(a)).join(',')})`;
    const res = await this.cdp.send('Runtime.evaluate', {
      expression: expr, awaitPromise: true, returnByValue: true, userGesture: true,
    });
    if (res.exceptionDetails) {
      const d = res.exceptionDetails;
      throw new Error('page eval failed: ' + ((d.exception && (d.exception.description || d.exception.value)) || d.text));
    }
    return res.result ? res.result.value : undefined;
  }

  async waitFor(fn, { timeout = 8000, interval = 60, label = 'condition', args = [] } = {}) {
    const t0 = Date.now();
    let last;
    while (Date.now() - t0 < timeout) {
      try {
        const v = await this.evaluate(fn, ...args);
        if (v) return v;
        last = v;
      } catch (e) { last = e.message; }
      await new Promise((r) => setTimeout(r, interval));
    }
    throw new Error(`waitFor timeout (${label}) after ${timeout}ms, last=${JSON.stringify(last)}`);
  }

  async rect(selector) {
    return this.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2,
        visible: cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0 };
    }, selector);
  }

  async mouse(type, x, y, extra = {}) {
    await this.cdp.send('Input.dispatchMouseEvent', {
      type, x, y, button: 'left', buttons: type === 'mouseMoved' ? 0 : 1, clickCount: 1, ...extra,
    });
  }

  async click(x, y, { touch = this.mobile, hold = 0 } = {}) {
    if (touch) {
      const pt = [{ x, y, id: 1, radiusX: 2, radiusY: 2, force: 1 }];
      await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt });
      if (hold) await new Promise((r) => setTimeout(r, hold));
      await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await this.mouse('mouseMoved', x, y);
      await this.mouse('mousePressed', x, y);
      if (hold) await new Promise((r) => setTimeout(r, hold));
      await this.mouse('mouseReleased', x, y);
    }
  }

  async drag(x1, y1, x2, y2, { steps = 10, touch = this.mobile } = {}) {
    if (touch) {
      const mk = (x, y) => [{ x, y, id: 1, radiusX: 2, radiusY: 2, force: 1 }];
      await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: mk(x1, y1) });
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: mk(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t) });
        await new Promise((r) => setTimeout(r, 12));
      }
      await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await this.mouse('mouseMoved', x1, y1);
      await this.mouse('mousePressed', x1, y1);
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        await this.mouse('mouseMoved', x1 + (x2 - x1) * t, y1 + (y2 - y1) * t);
        await new Promise((r) => setTimeout(r, 12));
      }
      await this.mouse('mouseReleased', x2, y2);
    }
  }

  async key(key, code, keyCode) {
    await this.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode || 0, nativeVirtualKeyCode: keyCode || 0 });
    await this.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode || 0, nativeVirtualKeyCode: keyCode || 0 });
  }

  async clickSelector(selector, { timeout = 5000, touch = this.mobile } = {}) {
    await this.waitFor((sel) => {
      const el = document.querySelector(sel);
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!(r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !el.disabled)) return false;
      // wait for finite CSS animations on the control or its panel to finish, so
      // coordinates measured now cannot drift before the tap (SwiftShader frames are slow)
      let node = el;
      while (node && node.nodeType === 1) {
        if (typeof node.getAnimations === 'function') {
          const busy = node.getAnimations().some((a) => {
            if (a.playState !== 'running') return false;
            const timing = a.effect && a.effect.getComputedTiming && a.effect.getComputedTiming();
            return !(timing && timing.iterations === Infinity);
          });
          if (busy) return false;
        }
        node = node.parentElement;
      }
      // bring the control inside its scroll container (e.g. the arrange drawer) before measuring
      if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) {
        try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch { /* old engines */ }
        return false;
      }
      return true;
    }, { timeout, label: selector, args: [selector] });
    const r = await this.rect(selector);
    await this.click(r.cx, r.cy, { touch });
    return r;
  }

  // Scan the canvas for clickable points whose scene pick matches `kind`
  // (optionally `id`) and return the centroid of that hit region.
  async findPick(kind, { id = null, step = 8, maxPoints = 4000, region = null } = {}) {
    return this.evaluate((kind, id, step, maxPoints, region) => {
      const canvas = document.getElementById('scene') || document.querySelector('canvas');
      const sc = window.__xtree && window.__xtree.scene;
      if (!canvas || !sc) return null;
      const r = canvas.getBoundingClientRect();
      const x0 = region ? Math.max(r.left + 2, region[0]) : Math.max(0, r.left + 2);
      const y0 = region ? Math.max(r.top + 2, region[1]) : Math.max(0, r.top + 2);
      const x1 = region ? Math.min(window.innerWidth, r.right, region[2]) : Math.min(window.innerWidth, r.right) - 2;
      const y1 = region ? Math.min(window.innerHeight, r.bottom, region[3]) : Math.min(window.innerHeight, r.bottom) - 2;
      const pts = [];
      let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
      for (let y = y0; y < y1; y += step) {
        for (let x = x0; x < x1; x += step) {
          const el = document.elementFromPoint(x, y);
          if (!el || (el !== canvas && el.tagName !== 'CANVAS')) continue;
          const nx = ((x - r.left) / r.width) * 2 - 1;
          const ny = -((y - r.top) / r.height) * 2 + 1;
          let hit;
          try { hit = sc.pick(nx, ny); } catch { continue; }
          if (!hit || hit.kind !== kind) continue;
          if (id != null && hit.id !== id) continue;
          pts.push({ x, y });
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
          if (pts.length >= maxPoints) break;
        }
        if (pts.length >= maxPoints) break;
      }
      if (!pts.length) return null;
      let sx = 0, sy = 0;
      for (const p of pts) { sx += p.x; sy += p.y; }
      const cx = sx / pts.length, cy = sy / pts.length;
      // Snap to the sampled point closest to the centroid so the click is on a verified hit cell.
      let best = pts[0], bd = 1e9;
      for (const p of pts) { const d = (p.x - cx) ** 2 + (p.y - cy) ** 2; if (d < bd) { bd = d; best = p; } }
      return { x: best.x, y: best.y, cx, cy, count: pts.length, minX, minY, maxX, maxY };
    }, kind, id, step, maxPoints, region);
  }

  // Always re-locate the target right before clicking (never reuse a stale point).
  async clickPick(kind, { id = null, step = 8, wait = 5000, touch = this.mobile, prefer = 'centroid', region = null } = {}) {
    const t0 = Date.now();
    let p = null;
    while (Date.now() - t0 < wait) {
      p = await this.findPick(kind, { id, step, region });
      if (p) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    if (!p) throw new Error(`clickPick: no hit region for ${kind}${id ? '#' + id : ''}`);
    const x = prefer === 'top' ? (p.minX + p.maxX) / 2 : p.x;
    const y = prefer === 'top' ? p.minY + Math.min(12, (p.maxY - p.minY) * 0.25) : p.y;
    await this.click(x, y, { touch });
    return { x, y, region: p };
  }

  async screenshot(file, { clip } = {}) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const params = { format: 'png', fromSurface: true, captureBeyondViewport: false };
    if (clip) params.clip = { ...clip, scale: 1 };
    const { data } = await this.cdp.send('Page.captureScreenshot', params);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    return file;
  }

  async errors() {
    try {
      return await this.evaluate(() => (window.__e2e && window.__e2e.errors) || []);
    } catch { return []; }
  }
}

// Click the entry button and wait for the scene, the entered state and the
// fully hidden entry overlay (the .gone fade takes 800ms before .hidden).
async function enterPage(page, { timeout = 90000 } = {}) {
  await page.clickSelector('#enterBtn');
  await page.waitFor(() => !!window.__xtreeEntered && document.body.classList.contains('entered') &&
    !!(window.__xtree && window.__xtree.scene && window.__xtree.scene.ready === true),
  { timeout, label: 'entered + scene ready' });
  await page.waitFor(() => {
    const entry = document.getElementById('entry');
    if (!(entry.classList.contains('hidden') && getComputedStyle(entry).pointerEvents === 'none')) return false;
    // the HUD fades in over 600ms; wait until every visible HUD element is fully
    // opaque so touch-target audits never sample a half-faded control
    return [...document.querySelectorAll('.hidden-until-enter')].every((el) => {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return true;
      return parseFloat(cs.opacity) >= 0.99;
    });
  }, { timeout: 6000, label: 'entry hidden + HUD visible' });
}

// Measure visible interactive controls: visual box (getBoundingClientRect) AND
// real hit box (elementFromPoint scan including pseudo-element extensions).
// `scroll: true` scrolls each control into view first (for panels that may scroll).
async function measureControls(page, selectors, { scroll = false } = {}) {
  return page.evaluate((sels, doScroll) => {
    const isVisible = (el) => {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
      if (cs.pointerEvents === 'none') return false;
      const r = el.getBoundingClientRect();
      return r.width >= 2 && r.height >= 2;
    };
    const measure = (el, sel) => {
      const r0 = el.getBoundingClientRect();
      if (doScroll && (r0.top < 0 || r0.bottom > innerHeight || r0.left < 0 || r0.right > innerWidth)) {
        try { el.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch { /* old engines */ }
      }
      const r = el.getBoundingClientRect();
      const cx = Math.round(r.left + r.width / 2), cy = Math.round(r.top + r.height / 2);
      const inView = cx >= 0 && cy >= 0 && cx < innerWidth && cy < innerHeight;
      const hitInside = (x, y) => {
        const t = document.elementFromPoint(x, y);
        return !!(t && (t === el || el.contains(t)));
      };
      const centerHit = inView && hitInside(cx, cy);
      let top = cy, bottom = cy, left = cx, right = cx;
      if (centerHit) {
        while (top > 0 && cy - (top - 1) <= 40 && hitInside(cx, top - 1)) top--;
        while (bottom < innerHeight - 1 && (bottom + 1) - cy <= 40 && hitInside(cx, bottom + 1)) bottom++;
        while (left > 0 && cx - (left - 1) <= 40 && hitInside(left - 1, cy)) left--;
        while (right < innerWidth - 1 && (right + 1) - cx <= 40 && hitInside(right + 1, cy)) right++;
      }
      return {
        sel,
        id: el.id || '',
        label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24),
        w: +r.width.toFixed(2), h: +r.height.toFixed(2),
        l: +r.left.toFixed(2), t: +r.top.toFixed(2), r: +r.right.toFixed(2), b: +r.bottom.toFixed(2),
        inView, centerHit, hitW: right - left + 1, hitH: bottom - top + 1,
        visual44: r.width >= 44 && r.height >= 44,
      };
    };
    const out = [];
    for (const sel of sels) {
      for (const el of document.querySelectorAll(sel)) {
        if (!isVisible(el)) continue;
        out.push(measure(el, sel));
      }
    }
    return out;
  }, selectors, !!scroll);
}

async function launch({ width = 390, height = 844, mobile = true, dpr = 1 } = {}) {
  const cdp = await launchChrome({ width, height });
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: dpr, mobile, screenWidth: width, screenHeight: height,
  });
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: !!mobile, maxTouchPoints: mobile ? 5 : 1 });
  return cdp;
}

module.exports = {
  ROOT, SHOTS_DIR, CABIN_PIN, startServer, quizFile, quizAnswers, makeOrnamentFixtures,
  Page, launch, closeChrome, enterPage, measureControls,
};

