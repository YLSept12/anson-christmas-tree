'use strict';
/* Zero-dependency browser e2e suite (local Chrome required).
   Usage: node test/e2e/run.js [--only name1,name2] [--port 34611]
   Principles: waits are polled, never fixed sleeps; 3D targets are located by
   scanning scene.pick() for the hit-region centroid and re-located right
   before every click (`clickPick`), so stale coordinates can never cause a
   false pass. Screenshots land in test-shots/ (gitignored). */
const fs = require('fs');
const path = require('path');
const {
  ROOT, SHOTS_DIR, startServer, quizAnswers, makeOrnamentFixtures, Page, launch, closeChrome,
  enterPage, measureControls,
} = require('./lib/harness');

const args = process.argv.slice(2);
function argValue(flag, def) {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
}
const ONLY = argValue('--only', '').split(',').filter(Boolean);
const PORT = parseInt(argValue('--port', '34611'), 10);
const SHOTS = path.join(SHOTS_DIR, 'e2e');

let passed = 0, failed = 0;
const failures = [];
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log(`  PASS ${name}`); }
  else { failed++; failures.push(name); console.log(`  FAIL ${name} ${extra}`); }
}

async function withPage(opts, fn) {
  const cdp = await launch(opts);
  const page = new Page(cdp, server.base);
  page.cdp = cdp;
  try { return await fn(page, cdp); }
  finally {
    const errs = await page.errors().catch(() => []);
    const bad = errs.concat(cdp.logs.filter((l) => l.type === 'exception' || l.type === 'log-error').map((l) => l.text));
    if (bad.length) console.log('  [page errors]', bad.slice(0, 4));
    await closeChrome(cdp);
  }
}

async function enter(page) {
  await enterPage(page);
}

// Wait until CSS animations inside `rootSel` have settled (spring panels scale in).
async function settle(page, rootSel) {
  await page.waitFor((sel) => {
    const root = document.querySelector(sel);
    if (!root) return false;
    if (typeof root.getAnimations !== 'function') return true;
    const anims = root.getAnimations({ subtree: true });
    return anims.every((a) => a.playState === 'finished' || a.playState === 'idle');
  }, { timeout: 2500, label: 'settle ' + rootSel, args: [rootSel] }).catch(() => {});
}

async function seedQuizPass(page, score = 10, maxHeight = 1) {
  await page.evaluate((score, maxHeight) => {
    localStorage.setItem('xtree-quiz', JSON.stringify({
      token: 'e2e-layout-token', score, maxHeight, tierLabel: '树顶附近',
      expiresAt: Date.now() + 3600 * 1000,
    }));
  }, score, maxHeight);
}

// Every visible interactive control must be >=44x44 both visually and in its
// real hit box (elementFromPoint scan), with a tappable centre.
function badTouchControls(report) {
  return report.filter((c) => !c.visual44 || !c.centerHit || c.hitW < 44 || c.hitH < 44);
}

const suites = {};

// ---------------------------------------------------------------- endpoints
suites.endpoints = async () => {
  console.log('== endpoints / first load ==');
  const home = await fetch(server.base + '/');
  const html = await home.text();
  const csp = home.headers.get('content-security-policy') || '';
  check('homepage 200', home.status === 200);
  check('CSP default-src self + script-src self', csp.includes("default-src 'self'") && csp.includes("script-src 'self'"));
  check('CSP has no unsafe-inline / unsafe-eval', !/unsafe-inline|unsafe-eval/.test(csp));
  check('index.html has no external http(s) resource', !/(src|href)\s*=\s*["']https?:\/\//i.test(html));
  const root = await fetch(server.base + '/api/health').then((r) => r.json());
  check('health ok', root.ok === true);
  // First-load requests + bytes in a real page.
  await withPage({ width: 390, height: 844, mobile: true, dpr: 1 }, async (page, cdp) => {
    await cdp.send('Network.enable');
    const reqs = new Map();
    let bytes = 0;
    cdp.on('Network.requestWillBeSent', (p) => { reqs.set(p.requestId, p.request.url); });
    cdp.on('Network.loadingFinished', (p) => { bytes += p.encodedDataLength || 0; });
    await page.goto('/');
    const urls = [...reqs.values()];
    const external = urls.filter((u) => !u.startsWith(server.base) && !u.startsWith('data:') && !u.startsWith('blob:'));
    check('first load makes zero external requests', external.length === 0, external.join(','));
    check('first load request count sane (' + urls.length + ')', urls.length >= 10 && urls.length <= 75, String(urls.length));
    check('first load transfer under 2.6 MB (' + Math.round(bytes / 1024) + ' KB)', bytes > 100000 && bytes < 2600 * 1024, String(bytes));
    console.log(`  [perf] requests=${urls.length} transfer=${(bytes / 1024).toFixed(1)}KB`);
  });
};

// -------------------------------------------------------------------- fonts
suites.fonts = async () => {
  console.log('== fonts / icons ==');
  await withPage({ width: 390, height: 844, mobile: true, dpr: 1 }, async (page) => {
    await page.goto('/');
    await enter(page);
    const info = await page.evaluate(async () => {
      await document.fonts.ready;
      const fams = ['Great Vibes', 'Noto Serif SC', 'Cormorant Garamond'];
      const loaded = {};
      for (const f of fams) {
        const sample = f === 'Noto Serif SC' ? '圣诞快乐 Anson 2026' : 'Merry Christmas 2026';
        let faces = [];
        try { faces = await document.fonts.load(`16px "${f}"`, sample); } catch { /* reported below */ }
        loaded[f] = {
          matched: faces.length,
          loaded: faces.filter((x) => x.status === 'loaded').length,
          check: document.fonts.check(`16px "${f}"`, sample),
          declared: [...document.fonts].some((x) => x.family.replace(/["']/g, '') === f),
        };
      }
      await document.fonts.ready; // font loads started by load() must settle before status check
      for (let i = 0; i < 100 && document.fonts.status !== 'loaded'; i++) {
        await new Promise((r) => setTimeout(r, 50));
      }
      const families = [...new Set([...document.fonts].map((f) => f.family.replace(/["']/g, '')))];
      const bad = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const re = /\p{Extended_Pictographic}/u;
      while (walker.nextNode()) {
        const n = walker.currentNode;
        const el = n.parentElement;
        if (!el) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue; // only visible text
        if (re.test(n.nodeValue || '')) bad.push((n.nodeValue || '').trim().slice(0, 30));
      }
      const titleFont = getComputedStyle(document.querySelector('#topbar h1') || document.body).fontFamily;
      const displayFont = getComputedStyle(document.querySelector('.entry-kicker') || document.body).fontFamily;
      return { loaded, families, bad, titleFont, displayFont, status: document.fonts.status };
    });
    check('self-hosted families declared: Great Vibes / Noto Serif SC / Cormorant Garamond',
      ['Great Vibes', 'Noto Serif SC', 'Cormorant Garamond'].every((f) => info.families.includes(f)), JSON.stringify(info.families));
    check('no obsolete font families (ZCOOL XiaoWei / Noto Sans SC)',
      !info.families.includes('ZCOOL XiaoWei') && !info.families.includes('Noto Sans SC'), JSON.stringify(info.families));
    const fontsOk = Object.values(info.loaded).every((f) => f.declared && f.matched > 0 && f.loaded > 0 && f.loaded === f.matched);
    check('self-hosted fonts load real FontFace objects', fontsOk, JSON.stringify(info.loaded));
    check('document.fonts loaded', info.status === 'loaded', info.status);
    check('no raw system emoji in visible UI text', info.bad.length === 0, info.bad.join(' | '));
    check('display title uses Great Vibes', /Great Vibes/i.test(info.displayFont), info.displayFont);
    check('heading uses self-hosted Noto Serif SC', /Noto Serif SC/i.test(info.titleFont), info.titleFont);
  });
};

// ------------------------------------------------------------------- layout
const VIEWPORTS = [
  { w: 360, h: 640, mobile: true },
  { w: 390, h: 844, mobile: true },
  { w: 430, h: 932, mobile: true },
  { w: 1280, h: 800, mobile: false },
];

suites.layout = async () => {
  console.log('== layout (4 viewports) ==');
  for (const vp of VIEWPORTS) {
    const tag = `${vp.w}x${vp.h}`;
      await withPage({ width: vp.w, height: vp.h, mobile: vp.mobile, dpr: 1 }, async (page) => {
      await page.goto('/?quality=saver');
      await enter(page);
      await page.screenshot(path.join(SHOTS, `layout-${tag}-main.png`));
      // horizontal overflow
      const ov = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth,
        bsw: document.body.scrollWidth }));
      check(`${tag} no horizontal overflow`, ov.sw <= ov.iw + 1 && ov.bsw <= ov.iw + 1, JSON.stringify(ov));
      const top = await page.rect('#topbar');
      const act = await page.rect('#actionBar');
      check(`${tag} topbar inside viewport`, top && top.x >= -1 && top.x + top.w <= vp.w + 1 && top.y >= -1);
      check(`${tag} action bar inside viewport`, act && act.x >= -1 && act.x + act.w <= vp.w + 1 && act.y + act.h <= vp.h + 1);
      if (act && top) check(`${tag} topbar/actionbar do not overlap`, top.y + top.h <= act.y + 1, `${top.y + top.h} > ${act.y}`);
      // decorate panel with all chips discoverable
      await seedQuizPass(page);
      await page.reload();
      await enter(page);
      await page.clickSelector('#decorateBtn');
      await page.waitFor(() => !document.getElementById('decoratePanel').classList.contains('hidden'), { label: 'decorate panel open' });
      await page.screenshot(path.join(SHOTS, `layout-${tag}-decorate.png`));
      const geo = await page.evaluate(() => {
        const panel = document.getElementById('decoratePanel');
        const pr = panel.getBoundingClientRect();
        const prStyle = getComputedStyle(panel);
        const innerBottom = pr.bottom - parseFloat(prStyle.paddingBottom);
        const types = [...document.querySelectorAll('#ornamentTypes .chip')];
        const colors = [...document.querySelectorAll('#ornamentColors .chip')];
        const all = types.concat(colors);
        const chips = all.map((c) => {
          const r = c.getBoundingClientRect();
          const cs = getComputedStyle(c);
          return { w: r.width, h: r.height, l: r.left, t: r.top, r: r.right, b: r.bottom,
            text: c.textContent.trim(), v: cs.visibility !== 'hidden' && cs.display !== 'none' };
        });
        const btnRects = ['cancelPlaceBtn', 'confirmPlaceBtn'].map((id) => {
          const r = document.getElementById(id).getBoundingClientRect();
          return { id, l: r.left, t: r.top, r: r.right, b: r.bottom, h: r.height };
        });
        return {
          pr: { l: pr.left, t: pr.top, r: pr.right, b: pr.bottom, h: pr.height }, innerBottom,
          nTypes: types.length, nColors: colors.length, chips, btnRects,
          vw: innerWidth, vh: innerHeight,
          scrollH: panel.scrollHeight, clientH: panel.clientHeight,
        };
      });
      check(`${tag} decorate panel inside viewport`, geo.pr.l >= -1 && geo.pr.r <= geo.vw + 1 && geo.pr.t >= -1 && geo.pr.b <= geo.vh + 1, JSON.stringify(geo.pr));
      check(`${tag} 6 type chips + 8 colour chips exist`, geo.nTypes === 6 && geo.nColors === 8, `${geo.nTypes}/${geo.nColors}`);
      const chipOk = (c) => c.v && c.w >= 44 && c.h >= 44 && c.l >= geo.pr.l - 0.5 && c.r <= geo.pr.r + 0.5 &&
        c.t >= geo.pr.t - 0.5 && c.b <= geo.pr.b + 0.5 && c.r <= geo.vw + 0.5;
      const chipsOk = geo.chips.every(chipOk);
      check(`${tag} all 14 chips >=44px fully inside panel (no clipping)`, chipsOk,
        JSON.stringify(geo.chips.filter((c) => !chipOk(c)).slice(0, 3)));
      const btnOk = geo.btnRects.every((b) => b.b <= geo.pr.b + 0.5 && b.t >= geo.pr.t - 0.5 && b.r <= geo.vw + 0.5 && b.b <= geo.vh + 0.5 && b.h >= 44);
      check(`${tag} cancel/confirm buttons visible and not clipped at panel bottom`, btnOk, JSON.stringify(geo.btnRects));
      check(`${tag} panel needs no vertical scroll (content fits)`, geo.scrollH <= geo.clientH + 1, `${geo.scrollH} > ${geo.clientH}`);
      // tap each chip and verify it becomes selected (proves it is reachable)
      const chipsMeta = await page.evaluate(() => {
        const all = [...document.querySelectorAll('#ornamentTypes .chip, #ornamentColors .chip')];
        return all.map((c, i) => { const r = c.getBoundingClientRect(); return { i, x: r.left + r.width / 2, y: r.top + r.height / 2, label: c.textContent.trim() }; });
      });
      let okTaps = 0;
      for (const m of chipsMeta) {
        await page.click(m.x, m.y, { touch: vp.mobile });
        const active = await page.evaluate((i) => {
          const all = [...document.querySelectorAll('#ornamentTypes .chip, #ornamentColors .chip')];
          return all[i].classList.contains('active') && all[i].getAttribute('aria-pressed') === 'true';
        }, m.i);
        if (active) okTaps++;
      }
      check(`${tag} every chip can be tapped & selected (${okTaps}/14)`, okTaps === 14, String(okTaps));
      await page.screenshot(path.join(SHOTS, `layout-${tag}-decorate-selected.png`));
    });
  }
};

// -------------------------------------------------------------------- touch
suites.touch = async () => {
  console.log('== touch targets & input font sizes (360x640) ==');
  const vp = { width: 360, height: 640, mobile: true, dpr: 1 };
  await withPage(vp, async (page) => {
    await page.goto('/?quality=saver');
    await enter(page);
    const assertTouch = async (label, selectors, { scroll = false, min = 1 } = {}) => {
      const report = await measureControls(page, selectors, { scroll });
      const bad = badTouchControls(report);
      const counts = {};
      for (const s of selectors) counts[s] = report.filter((c) => c.sel === s).length;
      check(`${label} visual + hit area >= 44px (${report.length} controls)`,
        report.length >= min && bad.length === 0,
        JSON.stringify({ bad: bad.slice(0, 4), counts }));
      return report;
    };
    const fontSmall = async (selectors) => {
      const bad = [];
      for (const sel of selectors) {
        const fs = await page.evaluate((s) => {
          const el = document.querySelector(s);
          if (!el) return null;
          const cs = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          if (r.width < 2 || r.height < 2 || cs.visibility === 'hidden' || cs.opacity === '0') return null;
          return parseFloat(cs.fontSize);
        }, sel);
        if (fs != null && fs < 16) bad.push({ sel, fs });
      }
      return bad;
    };

    await assertTouch('main-screen controls',
      ['#musicBtn', '#arrangeBtn', '#letterBtn', '#cabinBtn', '#decorateBtn', '#eggPill', '#mascot'], { min: 7 });

    await seedQuizPass(page);
    await page.reload(); await enter(page);

    // decorate panel
    await page.clickSelector('#decorateBtn');
    await page.waitFor(() => !document.getElementById('decoratePanel').classList.contains('hidden'), { label: 'decorate' });
    await settle(page, '#decoratePanel');
    await assertTouch('decorate panel controls',
      ['#decoratePanel button', '#decoratePanel input'], { min: 15 });
    const chipReport = await measureControls(page, ['#decoratePanel .chip']);
    check('decorate panel 14 chips visual + hit area >= 44px',
      chipReport.length === 14 && badTouchControls(chipReport).length === 0,
      JSON.stringify(badTouchControls(chipReport).slice(0, 4)));
    await page.screenshot(path.join(SHOTS, 'touch-decorate-360x640.png'));

    // sign panel via confirm (placement preselected); reveal realname input too
    await page.clickSelector('#confirmPlaceBtn');
    await page.waitFor(() => !document.getElementById('signPanel').classList.contains('hidden'), { label: 'sign panel' });
    await settle(page, '#signPanel');
    await page.clickSelector('#identitySeg .seg[data-val="realname"]');
    await page.waitFor(() => !document.getElementById('nameField').classList.contains('hidden'), { label: 'name field shown' });
    await assertTouch('sign panel controls', ['#signPanel button', '#signPanel input'], { min: 6 });
    check('sign name input font-size >= 16px', (await fontSmall(['#nameInput'])).length === 0, JSON.stringify(await fontSmall(['#nameInput'])));
    // clean state for the next panel: reload (seed pass is still in localStorage)
    await page.reload(); await enter(page);

    // letter panel; reveal realname input too
    await page.clickSelector('#letterBtn');
    await page.waitFor(() => !document.getElementById('letterPanel').classList.contains('hidden'), { label: 'letter panel' });
    await settle(page, '#letterPanel');
    await page.clickSelector('#letterIdentitySeg .seg[data-val="realname"]');
    await page.waitFor(() => !document.getElementById('letterNameField').classList.contains('hidden'), { label: 'letter name shown' });
    await assertTouch('letter panel controls',
      ['#letterPanel button', '#letterPanel input', '#letterPanel textarea'], { min: 7 });
    check('letter inputs font-size >= 16px', (await fontSmall(['#letterInput', '#letterNameInput'])).length === 0,
      JSON.stringify(await fontSmall(['#letterInput', '#letterNameInput'])));
    await page.evaluate(() => document.querySelector('#letterCancelBtn')?.click());

    // cabin panel: every keypad digit/fn key is a real >=44px control (no exemption)
    await page.waitFor(() => document.getElementById('letterPanel').classList.contains('hidden'), { label: 'letter closed' });
    await page.clickSelector('#cabinBtn');
    await page.waitFor(() => !document.getElementById('cabinPanel').classList.contains('hidden'), { label: 'cabin panel' });
    await settle(page, '#cabinPanel');
    const cabinReport = await assertTouch('cabin panel controls incl. keypad',
      ['#cabinPanel button', '#cabinPanel input', '#cabinDots'], { scroll: true, min: 16 });
    const keyReport = cabinReport.filter((c) => c.sel === '#cabinPanel button' && /^([0-9]|清空|退格)$/.test(c.label));
    check('cabin keypad all 12 keys measured', keyReport.length === 12, JSON.stringify(cabinReport.map((c) => c.label)));
    const pinFont = await page.evaluate(() => parseFloat(getComputedStyle(document.getElementById('cabinPinInput')).fontSize));
    check('cabin pin input font-size >= 16px', pinFont >= 16, String(pinFont));
    await page.evaluate(() => document.querySelector('#cabinCancelBtn')?.click());

    // egg panel
    await page.waitFor(() => document.getElementById('cabinPanel').classList.contains('hidden'), { label: 'cabin closed' });
    await page.clickSelector('#eggPill');
    await page.waitFor(() => !document.getElementById('eggPanel').classList.contains('hidden'), { label: 'egg panel' });
    await settle(page, '#eggPanel');
    await assertTouch('egg panel controls', ['#eggPanel button'], { min: 1 });
    await page.evaluate(() => document.querySelector('#eggCloseBtn')?.click());

    // quiz panel
    await page.evaluate(() => localStorage.removeItem('xtree-quiz'));
    await page.reload(); await enter(page);
    await page.clickSelector('#decorateBtn');
    await page.waitFor(() => !document.getElementById('quizPanel').classList.contains('hidden') && document.querySelectorAll('.quiz-option').length === 4, { label: 'quiz open' });
    await settle(page, '#quizPanel');
    await assertTouch('quiz panel controls', ['#quizPanel button'], { scroll: true, min: 5 });
  });
};

// Phase 5 suites: flow / eggs / theme / clean / export / viewports / quality
Object.assign(suites, require('./extra').makeSuites({
  check, withPage, get server() { return server; }, SHOTS, settle, measureControls,
  badTouchControls, enterPage,
}));
// T1 regression suite: entry stability, single-keyboard PIN, 360x640 drawer, deferred degrade
Object.assign(suites, require('./regress').makeSuites({
  check, withPage, get server() { return server; }, SHOTS, settle, measureControls,
  badTouchControls, enterPage,
}));

// --------------------------------------------------------------------- run
let server;
(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  // Seed the shared temp server with a full 25-ornament tree (incl. the system
  // welcome ornament) so the milestone egg is testable without POST bursts.
  server = await startServer({ port: PORT, seed: { ornaments: makeOrnamentFixtures(25) } });
  const names = Object.keys(suites).filter((n) => !ONLY.length || ONLY.includes(n));
  for (const name of names) {
    const t0 = Date.now();
    try { await suites[name](); }
    catch (e) { failed++; failures.push(name + ': ' + e.message); console.log(`  FAIL suite ${name}: ${e && e.stack || e}`); }
    console.log(`  -- ${name} done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
  await server.stop();
  console.log(`\nE2E RESULT: ${passed} passed, ${failed} failed`);
  if (failed) { console.log('Failures:\n  ' + failures.join('\n  ')); process.exit(1); }
})().catch(async (e) => { console.error(e); try { await server.stop(); } catch {} process.exit(1); });


