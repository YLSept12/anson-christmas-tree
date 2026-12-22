'use strict';
// Zero-dependency Chrome DevTools Protocol client (Node 22 global WebSocket).
// Used by the e2e suite so the repo never needs playwright/puppeteer.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

function findChrome() {
  const cands = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const c of cands) if (fs.existsSync(c)) return c;
  throw new Error('Chrome not found. Set CHROME_PATH to your Chrome executable.');
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString());
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        const arr = this.listeners.get(msg.method);
        if (arr) for (const fn of arr) fn(msg.params);
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  once(method) {
    return new Promise((resolve) => {
      const fn = (p) => { this.off(method, fn); resolve(p); };
      this.on(method, fn);
    });
  }
  off(method, fn) {
    const arr = this.listeners.get(method);
    if (!arr) return;
    const i = arr.indexOf(fn);
    if (i >= 0) arr.splice(i, 1);
  }
  send(method, params = {}, timeoutMs = 60000) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      let timer = null;
      const done = (fn, val) => {
        if (timer) clearTimeout(timer);
        this.pending.delete(id);
        fn(val);
      };
      this.pending.set(id, {
        resolve: (v) => done(resolve, v),
        reject: (e) => done(reject, e),
      });
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(`CDP timeout (${timeoutMs}ms): ${method}`));
        }, timeoutMs);
      }
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() { try { this.ws.close(); } catch {} }
}

async function launchChrome({ width = 390, height = 844, port = 0 } = {}) {
  const chrome = findChrome();
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-e2e-chrome-'));
  const args = [
    '--headless=new', '--remote-debugging-port=' + port,
    '--user-data-dir=' + userDir,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--disable-background-networking', '--disable-sync', '--disable-translate',
    '--hide-scrollbars', '--mute-audio', '--autoplay-policy=no-user-gesture-required',
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
    '--window-size=' + width + ',' + height, 'about:blank',
  ];
  const proc = spawn(chrome, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', (d) => { stderr += d.toString(); if (stderr.length > 20000) stderr = stderr.slice(-10000); });
  // Chrome prints "DevTools listening on ws://..." once the browser endpoint is up.
  const browserWs = await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('Chrome did not start:\n' + stderr)), 25000);
    const scan = (chunk) => {
      const m = /DevTools listening on (ws:\/\/[^\s]+)/.exec(chunk);
      if (m) { clearTimeout(to); resolve(m[1]); }
    };
    scan(stderr);
    proc.stderr.on('data', (d) => scan(stderr));
    proc.on('exit', (code) => { clearTimeout(to); reject(new Error('Chrome exited early (' + code + '):\n' + stderr)); });
  });
  const httpBase = browserWs.replace(/^ws:\/\//, 'http://').replace(/\/devtools\/browser\/.*$/, '');
  // Create a fresh page target through the HTTP endpoint.
  const created = await (await fetch(httpBase + '/json/new?about:blank', { method: 'PUT' })).json();
  const ws = new WebSocket(created.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('CDP websocket failed')), { once: true });
  });
  const cdp = new CDP(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  const logs = [];
  cdp.on('Runtime.consoleAPICalled', (p) => {
    const text = (p.args || []).map((a) => a.value !== undefined ? String(a.value) : (a.description || '')).join(' ');
    logs.push({ type: p.type, text });
    if (logs.length > 400) logs.shift();
  });
  cdp.on('Runtime.exceptionThrown', (p) => {
    const d = p.exceptionDetails || {};
    logs.push({ type: 'exception', text: (d.exception && (d.exception.description || d.exception.value)) || d.text || 'exception' });
  });
  cdp.on('Log.entryAdded', (p) => {
    if (p.entry && p.entry.level === 'error') logs.push({ type: 'log-error', text: p.entry.text + ' ' + (p.entry.url || '') });
  });
  cdp.logs = logs;
  cdp.browserWs = browserWs;
  cdp.proc = proc;
  cdp.userDir = userDir;
  cdp.width = width; cdp.height = height;
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__e2e = { errors: [] };
      window.addEventListener('error', (e) => window.__e2e.errors.push(String(e.message || e.error)));
      window.addEventListener('unhandledrejection', (e) => window.__e2e.errors.push('unhandledrejection: ' + String(e.reason && (e.reason.stack || e.reason.message) || e.reason)));`,
  });
  return cdp;
}

async function closeChrome(cdp) {
  try { cdp.close(); } catch {}
  try { cdp.proc.kill(); } catch {}
  // Chrome may hold files briefly on Windows; best-effort cleanup.
  for (let i = 0; i < 6; i++) {
    try { fs.rmSync(cdp.userDir, { recursive: true, force: true }); break; }
    catch { await new Promise((r) => setTimeout(r, 250)); }
  }
}

module.exports = { CDP, launchChrome, closeChrome, findChrome };