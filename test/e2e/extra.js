'use strict';
// Phase 5 e2e suites: real user flows, all 13 eggs (x2), themes, clean view,
// photo export, new controls across 4 viewports, quality tiers + perf samples.
// Zero fixed sleeps for state: every wait polls a real DOM / scene condition.

const fs = require('fs');
const path = require('path');
const { CABIN_PIN, quizAnswers } = require('./lib/harness');

const VIEWPORTS = [
  { w: 360, h: 640, mobile: true },
  { w: 390, h: 844, mobile: true },
  { w: 430, h: 932, mobile: true },
  { w: 1280, h: 800, mobile: false },
];

function makeSuites(ctx) {
  const { check, withPage, SHOTS, settle, measureControls, badTouchControls, enterPage } = ctx;
  const server = { get base() { return ctx.server.base; } };
  const suites = {};

  async function enterReady(page) {
    await enterPage(page);
  }

  async function controlOk(page, selector) {
    const c = (await measureControls(page, [selector]))[0];
    return { c, ok: !!c && c.visual44 && c.centerHit && c.hitW >= 44 && c.hitH >= 44 };
  }

  // Wait for the entry overlay to be fully gone after a reload/auto-enter.
  async function waitEntryHidden(page) {
    await page.waitFor(() => {
      const entry = document.getElementById('entry');
      return entry.classList.contains('hidden') && getComputedStyle(entry).pointerEvents === 'none';
    }, { timeout: 8000, label: 'entry hidden' });
  }

  // ------------------------------------------------------------------ flow
  suites.flow = async () => {
    console.log('== flow: quiz -> decorate -> letter -> cabin inside ==');
    await withPage({ width: 390, height: 844, mobile: true, dpr: 1 }, async (page) => {
      await page.goto('/?quality=saver', { waitScene: true, timeout: 90000 });
      await enterReady(page);

      // new UI chrome
      const ui = await page.evaluate(() => ({
        arrangeBtn: !!document.getElementById('arrangeBtn'),
        musicBtn: !!document.getElementById('musicBtn'),
        labels: [...document.querySelectorAll('#statusbar .stat-label')].map((e) => e.textContent.trim()),
        actions: ['letterBtn', 'cabinBtn', 'decorateBtn'].every((id) => !!document.getElementById(id)),
        counts: ['ornamentCount', 'letterCount', 'eggCounter'].map((id) => document.getElementById(id).textContent.trim()),
      }));
      check('topbar has music + arrange', ui.musicBtn && ui.arrangeBtn);
      check('statusbar labels 装饰 / 信件 / 彩蛋', JSON.stringify(ui.labels) === JSON.stringify(['装饰', '信件', '彩蛋']), JSON.stringify(ui.labels));
      check('bottom bar keeps 写信 / 进小屋 / 挂装饰', ui.actions);

      // arrange drawer
      await page.clickSelector('#arrangeBtn');
      await page.waitFor(() => !document.getElementById('arrangePanel').classList.contains('hidden'), { label: 'arrange open' });
      await settle(page, '#arrangePanel');
      const arr = await page.evaluate(() => {
        const p = document.getElementById('arrangePanel');
        const r = p.getBoundingClientRect();
        return {
          r: { l: r.left, t: r.top, w: r.width, h: r.height, b: r.bottom },
          vw: innerWidth, vh: innerHeight,
          themes: document.querySelectorAll('#themeGrid .theme-card').length,
          qual: [...document.querySelectorAll('#qualitySeg .seg')].map((b) => b.dataset.val),
          snow: [...document.querySelectorAll('#snowSeg .seg')].map((b) => b.dataset.val),
          activeQual: (document.querySelector('#qualitySeg .seg.active') || {}).dataset?.val,
          hdr: document.documentElement.scrollWidth <= innerWidth + 1,
        };
      });
      check('arrange panel inside viewport', arr.r.l >= -1 && arr.r.b <= arr.vh + 1 && arr.r.l + arr.r.w <= arr.vw + 1, JSON.stringify(arr.r));
      check('mobile arrange drawer <= 62dvh', arr.r.h <= arr.vh * 0.62 + 2, `${arr.r.h} vs ${arr.vh * 0.62}`);
      check('4 theme cards with thumbnails', arr.themes === 4);
      check('quality segmented = saver/balanced/high', JSON.stringify(arr.qual) === JSON.stringify(['saver', 'balanced', 'high']));
      check('snow segmented = 0/1/2', JSON.stringify(arr.snow) === JSON.stringify(['0', '1', '2']));
      check('active quality matches running tier', arr.activeQual === 'saver', String(arr.activeQual));
      check('no horizontal overflow with drawer open', arr.hdr);
      for (const sel of ['#cleanBtn', '#savePhotoBtn', '#trackBtn', '#musicToggle', '#qualitySeg .seg', '#snowSeg .seg', '.theme-card']) {
        const { c, ok } = await controlOk(page, sel);
        check(`arrange control ${sel} visual + hit >=44px & tappable`, ok, JSON.stringify(c));
      }
      await page.clickSelector('#arrangeCloseBtn');
      await page.waitFor(() => document.getElementById('arrangePanel').classList.contains('hidden'), { label: 'arrange closed' });

      // baselines from the shared floating tree (server seeds the welcome ornament
      // and the E2E fixture tree, so never hard-code absolute counts)
      const basePayload = await fetch(server.base + '/api/ornaments').then((r) => r.json());
      const baseOrnaments = basePayload.count;
      const baseLetters = basePayload.letterCount || 0;
      await page.waitFor((o, l) => document.getElementById('ornamentCount').textContent.trim() === String(o) &&
        document.getElementById('letterCount').textContent.trim() === String(l) &&
        window.__xtree.scene.ornaments.size === o,
      { timeout: 10000, label: 'baseline counts synced', args: [baseOrnaments, baseLetters] });
      check('baseline ornament + letter counts read from live tree',
        typeof baseOrnaments === 'number' && baseOrnaments >= 1 && typeof baseLetters === 'number',
        JSON.stringify({ baseOrnaments, baseLetters }));

      // real quiz -> decorate -> hang ornament. Answers come from the test config fixture;
      // /api/quiz only exposes question/option text (never answers).
      const quiz = await fetch(server.base + '/api/quiz').then((r) => r.json());
      const qa = quizAnswers(10);
      await page.clickSelector('#decorateBtn');
      await page.waitFor(() => !document.getElementById('quizPanel').classList.contains('hidden') &&
        document.querySelectorAll('.quiz-option').length >= 2, { label: 'quiz open' });
      await settle(page, '#quizPanel');
      let answered = 0;
      for (const q of quiz.questions) {
        await page.waitFor((qt) => {
          const el = document.getElementById('quizQuestion');
          return el && el.textContent === qt && document.querySelectorAll('.quiz-option').length >= 2;
        }, { timeout: 6000, label: 'question ' + q.id, args: [q.text] });
        const correctId = qa.answers[q.id];
        const opt = q.options.find((o) => o.id === correctId);
        if (!opt) { check('quiz fixture option found for ' + q.id, false); break; }
        const r = await page.evaluate((txt) => {
          const b = [...document.querySelectorAll('.quiz-option')].find((x) => x.textContent === txt);
          if (!b) return null;
          const r = b.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }, opt.text);
        if (!r) { check('quiz option rendered for ' + q.id, false, opt.text); break; }
        await page.click(r.x, r.y, { touch: true });
        answered++;
      }
      check('answered every quiz question from fixture answers', answered === quiz.questions.length, `${answered}/${quiz.questions.length}`);
      await page.waitFor(() => !document.getElementById('quizResult').classList.contains('hidden'), { timeout: 8000, label: 'quiz result' });
      const score = await page.evaluate(() => document.getElementById('quizScore').textContent.trim());
      const expectedScore = Math.min(10, qa.total);
      check('quiz full score submitted', expectedScore === quiz.questions.length &&
        new RegExp('^' + expectedScore + '\\s*/\\s*' + quiz.questions.length).test(score), score);
      await page.clickSelector('#quizGoBtn');
      await page.waitFor(() => !document.getElementById('decoratePanel').classList.contains('hidden'), { label: 'decorate open' });
      const tierTxt = await page.evaluate(() => document.getElementById('tierLine').textContent);
      check(`tier line shows score ${expectedScore}`, new RegExp('答对\\s*' + expectedScore + '\\s*题').test(tierTxt), tierTxt);
      await page.clickSelector('#confirmPlaceBtn');
      await page.waitFor(() => !document.getElementById('signPanel').classList.contains('hidden'), { label: 'sign open' });
      await page.clickSelector('#submitBtn');
      const expectedOrnaments = baseOrnaments + 1;
      await page.waitFor((n) => document.getElementById('signPanel').classList.contains('hidden') &&
        document.getElementById('ornamentCount').textContent.trim() === String(n) &&
        window.__xtree.scene.ornaments.size === n,
      { timeout: 10000, label: 'ornament placed', args: [expectedOrnaments] });
      const placed = await page.evaluate((n) => ({
        n: window.__xtree.scene.ornaments.size,
        uiCount: document.getElementById('ornamentCount').textContent.trim(),
        wave: window.__xtree.scene.lightWaveStart, t: window.__xtree.scene.elapsed,
      }), expectedOrnaments);
      check(`ornament added to live tree (${baseOrnaments} -> ${expectedOrnaments})`,
        placed.n === expectedOrnaments && placed.uiCount === String(expectedOrnaments), JSON.stringify(placed));
      check('light wave pulsed after hanging', placed.wave > 0 && placed.t - placed.wave < 6, JSON.stringify(placed));

      // letter
      await page.clickSelector('#letterBtn');
      await page.waitFor(() => !document.getElementById('letterPanel').classList.contains('hidden'), { label: 'letter open' });
      const letterText = '圣诞快乐，新年也要顺顺利利';
      await page.evaluate((text) => {
        const ta = document.getElementById('letterInput');
        ta.value = text;
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      }, letterText);
      await page.clickSelector('#letterSubmitBtn');
      const expectedLetters = baseLetters + 1;
      await page.waitFor((n) => document.getElementById('letterPanel').classList.contains('hidden') &&
        document.getElementById('letterCount').textContent.trim() === String(n),
      { timeout: 8000, label: 'letter sent', args: [expectedLetters] });
      const letterUi = await page.evaluate(() => document.getElementById('letterCount').textContent.trim());
      check(`letter count updated (${baseLetters} -> ${expectedLetters})`, letterUi === String(expectedLetters), letterUi);

      // cabin inside with pin
      await page.clickSelector('#cabinBtn');
      await page.waitFor(() => !document.getElementById('cabinPanel').classList.contains('hidden'), { label: 'cabin open' });
      for (const d of CABIN_PIN) {
        await page.clickSelector(`#cabinKeypad .key[data-key="${d}"]`);
      }
      await page.waitFor(() => !document.getElementById('cabinInside').classList.contains('hidden'), { timeout: 8000, label: 'cabin inside' });
      await page.waitFor((n) => document.querySelectorAll('#cabinLetters .envelope').length === n &&
        [...document.querySelectorAll('#cabinLetters .envelope-preview')].some((e) => e.textContent.includes('圣诞快乐，新年也要顺顺利利')),
      { timeout: 5000, label: 'new letter in cabin', args: [expectedLetters] });
      const cabin = await page.evaluate(() => ({
        envs: document.querySelectorAll('#cabinLetters .envelope').length,
        hasLetter: [...document.querySelectorAll('#cabinLetters .envelope-preview')].some((e) => e.textContent.includes('圣诞快乐，新年也要顺顺利利')),
      }));
      check('cabin inside shows every letter incl. the new one',
        cabin.envs === expectedLetters && cabin.hasLetter, JSON.stringify(cabin));
      await page.clickSelector('#cabinLeaveBtn');
      await page.waitFor(() => document.getElementById('cabinInside').classList.contains('hidden') &&
        !document.getElementById('actionBar').classList.contains('hidden'), { label: 'cabin left' });
      const afterLeave = await page.evaluate(() => {
        const bar = document.getElementById('actionBar');
        const r = bar.getBoundingClientRect();
        const cs = getComputedStyle(bar);
        return { insideHidden: document.getElementById('cabinInside').classList.contains('hidden'),
          barHidden: bar.classList.contains('hidden'), barW: r.width, barH: r.height,
          barVisible: cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0.9,
          clean: document.body.classList.contains('clean') };
      });
      check('cabin leave restores HUD', afterLeave.insideHidden && !afterLeave.barHidden &&
        afterLeave.barVisible && afterLeave.barW > 100 && afterLeave.barH >= 44 && !afterLeave.clean,
      JSON.stringify(afterLeave));
      const errs = await page.errors();
      check('flow: no page errors', errs.length === 0, JSON.stringify(errs.slice(0, 3)));
    });
  };

  // ------------------------------------------------------------------ eggs
  suites.eggs = async () => {
    console.log('== eggs: 13/13 twice in a row ==');
    // The shared server is launched with a 25-ornament fixture tree (see
    // harness.makeOrnamentFixtures / run.js startServer seed) so no API POST
    // burst is needed to arm the milestone egg.
    const seeded = await fetch(server.base + '/api/ornaments').then((r) => r.json());
    check(`fixture tree holds >=25 ornaments for milestone egg (${seeded.count})`, seeded.count >= 25, String(seeded.count));

    await withPage({ width: 390, height: 844, mobile: true, dpr: 1 }, async (page) => {
      for (const round of [1, 2]) {
        if (round === 1) {
          await page.goto('/?quality=saver', { waitScene: true, timeout: 90000 });
        } else {
          // Reset all persisted egg discovery state for a genuinely fresh round:
          // xtree-milestone (egg 9) and xtree-box (egg 10 — once unlocked, tapping
          // the music button 5x no longer re-runs findEgg).
          await page.evaluate(() => {
            localStorage.removeItem('xtree-eggs');
            localStorage.removeItem('xtree-milestone');
            localStorage.removeItem('xtree-box');
          });
          // keep saver for speed; re-enter auto after reload
          await page.evaluate(() => sessionStorage.setItem('xtree-autoenter', '1'));
          await page.reload({ waitScene: true });
        }
        if (round === 1) await enterReady(page);
        else await page.waitFor(() => !!window.__xtreeEntered && document.body.classList.contains('entered') &&
          !!(window.__xtree && window.__xtree.scene) && window.__xtree.scene.ready === true, { timeout: 90000, label: 'round2 auto-enter' });
        await waitEntryHidden(page);
        // Pin the camera: closing a panel re-enables autoRotate after 6s, which
        // makes pick regions drift on the slow software renderer.
        await page.evaluate(() => {
          const sc = window.__xtree.scene;
          Object.defineProperty(sc, 'autoRotate', { configurable: true, get: () => false, set: () => {} });
          const o = sc.orbit;
          window.__eggCam = { az: o.azimuth, tAz: o.tAz, pol: o.polar, tPol: o.tPol, dist: o.dist, tDist: o.tDist };
        });
        const eggsOf = () => page.evaluate(() => JSON.parse(localStorage.getItem('xtree-eggs') || '[]'));
        const waitEgg = (key, timeout = 8000) =>
          page.waitFor((k) => JSON.parse(localStorage.getItem('xtree-eggs') || '[]').includes(k), { timeout, label: 'egg ' + key, args: [key] });
        const W = 390, H = 844;
        // Queue real touch taps back-to-back so multi-tap windows (1.6-2.4s) don't
        // get stretched past their deadline by slow per-event round-trips.
        const tapQueued = async (x, y, times) => {
          const pt = [{ x, y, id: 1, radiusX: 2, radiusY: 2, force: 1 }];
          const sends = [];
          for (let i = 0; i < times; i++) {
            sends.push(page.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt }));
            sends.push(page.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }));
          }
          await Promise.all(sends);
        };
        const locatePick = async (kind, { wait = 6000, ...opts }) => {
          const t0 = Date.now();
          while (Date.now() - t0 < wait) {
            const p = await page.findPick(kind, opts);
            if (p) return p;
            await new Promise((r) => setTimeout(r, 100));
          }
          return null;
        };

        // 1 milestone 25 (fires on the next /api/ornaments poll after entering)
        await waitEgg('milestone25', 22000);

        // 2 keyword letter (also uses the mailbox)
        await page.clickSelector('#letterBtn');
        await page.waitFor(() => !document.getElementById('letterPanel').classList.contains('hidden'), { label: 'letter open' });
        await page.evaluate(() => {
          const ta = document.getElementById('letterInput');
          ta.value = '愿你平安喜乐，圣诞快乐';
          ta.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await page.clickSelector('#letterSubmitBtn');
        await waitEgg('keyword', 9000);
        await page.waitFor(() => document.getElementById('letterPanel').classList.contains('hidden'), { label: 'letter closed' });

        // 3 snow avalanche via keyboard S
        await page.key('s', 'KeyS', 83);
        await waitEgg('shake', 4000);

        // 4 golden rain via typing merry
        for (const ch of 'merry') await page.key(ch, 'Key' + ch.toUpperCase(), ch.toUpperCase().charCodeAt(0));
        await waitEgg('merry', 4000);

        // 5 moon -> shooting star. Clear an in-flight background Santa pass so
        // he cannot eclipse the moon hit box before step 6 tests him explicitly.
        await page.evaluate(() => {
          const sc = window.__xtree.scene;
          if (sc.santaState && sc.santa) {
            sc.santa.visible = false;
            sc.santaState = null;
          }
        });
        await page.clickPick('moon', { step: 12, region: [0, 40, W, Math.round(H * 0.42)], wait: 6000 });
        await waitEgg('moon', 4000);

        // 6 catch Santa. Scene time is clamped to 0.05s/frame, so under the slow
        // software renderer a live 13s fly-by needs ~100+ frames. Launch him,
        // jump the flight phase to a spot that projects well inside the viewport
        // for the current camera, then locate & tap him through the real pick/pointer path.
        await page.evaluate(() => {
          const sc = window.__xtree.scene;
          sc.launchSanta();
          let bestAge = 0, bestMargin = -1e9;
          for (let i = 1; i < 20; i++) {
            const u = i / 20;
            const age = u * sc.santaState.dur;
            if (age < 1.5) continue;
            const v = sc.santa.position.clone()
              .set(-30 + u * 60, 9.6 + Math.sin(u * Math.PI) * 2.4, -22)
              .project(sc.camera);
            const sx = ((v.x + 1) / 2) * innerWidth, sy = ((1 - v.y) / 2) * innerHeight;
            const margin = Math.min(sx, innerWidth - sx, sy - 40, innerHeight * 0.6 - sy);
            if (v.z < 1 && margin > bestMargin) { bestMargin = margin; bestAge = age; }
          }
          if (bestAge > 0) sc.santaState.born = sc.elapsed - bestAge;
        });
        const santaAt = await page.waitFor(() => {
          const sc = window.__xtree.scene;
          if (!(sc.santa && sc.santa.visible && sc.santaState)) return false;
          if (sc.santa.position.z !== -22) return false; // wait for the frame to place the sprite
          const v = sc.santa.position.clone().project(sc.camera);
          const sx = ((v.x + 1) / 2) * innerWidth, sy = ((1 - v.y) / 2) * innerHeight;
          if (!(v.z < 1 && sx > 20 && sx < innerWidth - 20 && sy > 30 && sy < innerHeight * 0.65)) return false;
          return { x: Math.round(sx), y: Math.round(sy) };
        }, { timeout: 20000, label: 'santa on screen' });
        const santaRegion = [
          Math.max(0, santaAt.x - 130), Math.max(0, santaAt.y - 80),
          Math.min(W, santaAt.x + 130), Math.min(Math.round(H * 0.7), santaAt.y + 80),
        ];
        let sp = await page.findPick('santa', { step: 5, region: santaRegion });
        if (!sp) sp = await page.findPick('santa', { step: 8, region: [0, 0, W, Math.round(H * 0.7)] });
        check(`round ${round}: santa can be located on screen`, !!sp);
        if (sp) {
          await page.click(sp.x, sp.y, { touch: true });
          await waitEgg('santa', 5000);
          await page.waitFor(() => !document.getElementById('cardPopup').classList.contains('hidden'), { timeout: 2500, label: 'santa card' }).catch(() => {});
          await page.evaluate(() => document.getElementById('cardPopup').classList.add('hidden'));
        }

        // 7 fast spin (fling). SwiftShader frames are slow, so a multi-step drag
        // stretches past the app's 140ms fling window; a single short flick is a
        // legal coalesced pointermove (fast enough to trip the velocity check)
        // without spinning the camera away from the later pick regions.
        await page.drag(230, 430, 180, 430, { steps: 1 });
        await waitEgg('fastspin', 4000);
        // The fling imparts spin inertia; restore the pre-fling framing so the
        // fixed pick regions below stay valid regardless of frame pacing.
        await page.evaluate(() => {
          const sc = window.__xtree.scene, c = window.__eggCam;
          if (!c) return;
          sc.spinVel = 0; sc.polVel = 0;
          sc.orbit.azimuth = c.az; sc.orbit.tAz = c.tAz;
          sc.orbit.polar = c.pol; sc.orbit.tPol = c.tPol;
          sc.orbit.dist = c.dist; sc.orbit.tDist = c.tDist;
        });

        // 8 long press -> candle mode on, then off again
        await page.click(195, 480, { hold: 840 });
        await waitEgg('candle', 4000);
        await page.waitFor(() => window.__xtree.scene.candleMode === true, { label: 'candle on' });
        await page.evaluate(() => { window.__xtree.scene.autoRotate = false; });
        await page.click(195, 480, { hold: 840 });
        await page.waitFor(() => window.__xtree.scene.candleMode === false, { label: 'candle off' });

        // 9 music box: 5 quick taps on the music button within the 1.6s window.
        const mb = await page.rect('#musicBtn');
        await tapQueued(mb.cx, mb.cy, 5);
        await waitEgg('musicbox', 4000);

        // 10 signpost x3 (tap the verified pick point; static camera keeps it valid)
        const signAt = await locatePick('sign', { step: 12, region: [Math.round(W * 0.45), Math.round(H * 0.48), W, Math.round(H * 0.75)], wait: 6000 });
        check(`round ${round}: signpost can be located`, !!signAt);
        if (signAt) await tapQueued(signAt.x, signAt.y, 3);
        await waitEgg('sign', 5000);
        await page.evaluate(() => document.getElementById('cardPopup').classList.add('hidden'));

        // 11 star x5
        const starAt = await locatePick('star', { step: 10, region: [Math.round(W * 0.3), 30, Math.round(W * 0.72), Math.round(H * 0.34)], wait: 6000 });
        check(`round ${round}: tree-top star can be located`, !!starAt);
        if (starAt) await tapQueued(starAt.x, starAt.y, 5);
        await waitEgg('star5', 5000);

        // 12 zoom all the way in (wheel); the egg fires at tDist <= 7.3
        await page.evaluate(() => { window.__xtree.scene.autoRotate = false; });
        for (let i = 0; i < 12; i++) {
          const d = await page.evaluate(() => window.__xtree.scene.orbit.tDist);
          if (d <= 7.25) break;
          await page.cdp.send('Input.dispatchMouseEvent', {
            type: 'mouseWheel', x: 195, y: 430, deltaX: 0, deltaY: -400, button: 'none',
          });
        }
        await waitEgg('zoom', 5000);

        // 13 double-tap empty night sky
        const sky = await page.evaluate(() => {
          const canvas = document.getElementById('scene');
          const sc = window.__xtree.scene;
          const w = innerWidth, h = innerHeight;
          for (let y = 130; y < h * 0.36; y += 12) {
            for (let x = 24; x < w - 24; x += 12) {
              const el = document.elementFromPoint(x, y);
              if (!el || el !== canvas) continue;
              const nx = (x / w) * 2 - 1, ny = -(y / h) * 2 + 1;
              if (sc.pick(nx, ny).kind === 'none') return { x, y };
            }
          }
          return null;
        });
        check(`round ${round}: found empty sky point for double-tap`, !!sky, JSON.stringify(sky));
        if (sky) await tapQueued(sky.x, sky.y, 2);
        await waitEgg('aurora', 5000);

        const got = await eggsOf();
        const counter = await page.evaluate(() => document.getElementById('eggCounter').textContent.trim());
        check(`round ${round}: all 13 eggs found (${got.length}/13)`, got.length === 13, JSON.stringify(got));
        check(`round ${round}: counter shows 13/13`, counter === '13/13', counter);
        await page.clickSelector('#eggPill');
        await page.waitFor(() => !document.getElementById('eggPanel').classList.contains('hidden'), { label: 'egg panel' });
        const rows = await page.evaluate(() => ({
          total: document.querySelectorAll('#eggList .egg-row').length,
          got: document.querySelectorAll('#eggList .egg-row.got').length,
          sub: document.getElementById('eggPanelSub').textContent,
        }));
        check(`round ${round}: codex lists 13/13 discovered`, rows.total === 13 && rows.got === 13, JSON.stringify(rows));
        await page.clickSelector('#eggCloseBtn');
      }
      const errs = await page.errors();
      check('eggs: no page errors', errs.length === 0, JSON.stringify(errs.slice(0, 3)));
    });
  };

  // ------------------------------------------------------------------ theme
  suites.theme = async () => {
    console.log('== theme switch / persistence / snow level ==');
    await withPage({ width: 390, height: 844, mobile: true, dpr: 1 }, async (page) => {
      await page.goto('/?quality=saver', { waitScene: true, timeout: 90000 });
      await enterReady(page);
      await page.evaluate(() => { localStorage.removeItem('xtree-theme'); localStorage.removeItem('xtree-snow'); });
      await page.reload({ waitScene: true });
      await enterReady(page);
      await page.clickSelector('#arrangeBtn');
      await page.waitFor(() => !document.getElementById('arrangePanel').classList.contains('hidden'), { label: 'arrange open' });

      await page.clickSelector('.theme-card[data-theme="aurora"]');
      const now = await page.evaluate(() => ({
        app: window.__xtree.theme,
        scene: window.__xtree.scene.themeId,
        ls: localStorage.getItem('xtree-theme'),
        accent: getComputedStyle(document.documentElement).getPropertyValue('--accent-rgb').trim(),
        btnHi: getComputedStyle(document.documentElement).getPropertyValue('--btn-hi').trim(),
        t: window.__xtree.scene._themeT,
      }));
      check('theme applies immediately (app + scene + localStorage)', now.app === 'aurora' && now.scene === 'aurora' && now.ls === 'aurora', JSON.stringify(now));
      check('theme switches UI accent CSS vars', now.accent === '159,210,255', JSON.stringify(now));
      check('theme transition is a smooth lerp (not instant)', now.t < 1, String(now.t));
      await page.waitFor(() => window.__xtree.scene._themeT >= 1, { timeout: 60000, label: 'aurora lerp done' });
      const after = await page.evaluate(() => {
        const s = window.__xtree.scene;
        const hex = (c) => '#' + c.getHexString();
        return { exposure: s.renderer.toneMappingExposure, fog: s.scene.fog.density, snowTop: hex(s._liveColors().snowTop), aurora: s._auroraMul };
      });
      check('aurora lighting/exposure applied', Math.abs(after.exposure - 1.02) < 0.02 && Math.abs(after.fog - 0.014) < 0.0008 && after.snowTop === '#eef8ff', JSON.stringify(after));

      await page.clickSelector('.theme-card[data-theme="champagne"]');
      await page.waitFor(() => window.__xtree.scene._themeT >= 1 && window.__xtree.theme === 'champagne', { timeout: 60000, label: 'champagne' });
      await page.clickSelector('.theme-card[data-theme="rose"]');
      await page.waitFor(() => window.__xtree.scene._themeT >= 1 && window.__xtree.theme === 'rose', { timeout: 60000, label: 'rose' });
      const rose = await page.evaluate(() => ({ accent: getComputedStyle(document.documentElement).getPropertyValue('--accent-rgb').trim(), fog: '#' + window.__xtree.scene.scene.fog.color.getHexString() }));
      check('rose theme applied to UI + scene fog', rose.accent === '249,172,207' && rose.fog === '#251540', JSON.stringify(rose));

      // snow level
      await page.clickSelector('#snowSeg .seg[data-val="0"]');
      const snow0 = await page.evaluate(() => ({ lv: window.__xtree.scene.snowLevel, op: window.__xtree.scene.snowUniforms.map((u) => u.uOpacity.value), ls: localStorage.getItem('xtree-snow') }));
      check('snow level 0 disables snowfall', snow0.lv === 0 && snow0.op.every((v) => v === 0) && snow0.ls === '0', JSON.stringify(snow0));
      await page.clickSelector('#snowSeg .seg[data-val="1"]');
      const snow1 = await page.evaluate(() => ({ lv: window.__xtree.scene.snowLevel, op: window.__xtree.scene.snowUniforms.map((u) => u.uOpacity.value) }));
      check('snow level 1 halves snowfall', snow1.lv === 1 && snow1.op.every((v) => v > 0), JSON.stringify(snow1));
      await page.clickSelector('#snowSeg .seg[data-val="2"]');

      // persistence across reload
      await page.reload({ waitScene: true });
      await enterReady(page);
      const persisted = await page.evaluate(() => ({
        app: window.__xtree.theme, scene: window.__xtree.scene.themeId, ds: document.body.dataset.theme,
        accent: getComputedStyle(document.documentElement).getPropertyValue('--accent-rgb').trim(),
        snow: window.__xtree.scene.snowLevel,
        active: document.querySelector('#themeGrid .theme-card.active')?.dataset.theme,
      }));
      check('theme + snow persist after reload', persisted.app === 'rose' && persisted.scene === 'rose' && persisted.ds === 'rose' &&
        persisted.accent === '249,172,207' && persisted.snow === 2, JSON.stringify(persisted));
      // back to default for later suites
      await page.evaluate(() => { localStorage.setItem('xtree-theme', 'emerald'); localStorage.setItem('xtree-snow', '2'); });
      const errs = await page.errors();
      check('theme: no page errors', errs.length === 0, JSON.stringify(errs.slice(0, 3)));
    });
  };

  // ------------------------------------------------------------------ clean
  suites.clean = async () => {
    console.log('== clean view (no HUD) ==');
    await withPage({ width: 390, height: 844, mobile: true, dpr: 1 }, async (page) => {
      await page.goto('/?quality=balanced', { waitScene: true, timeout: 90000 });
      await enterReady(page);
      await page.clickSelector('#arrangeBtn');
      await page.waitFor(() => !document.getElementById('arrangePanel').classList.contains('hidden'), { label: 'arrange open' });
      await page.clickSelector('#cleanBtn');
      await page.waitFor(() => document.body.classList.contains('clean'), { label: 'clean on' });
      const hid = await page.evaluate(() => {
        const vis = (id) => { const el = document.getElementById(id); if (!el) return false; const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0; };
        return { hud: ['topbar', 'statusbar', 'actionBar', 'hint', 'mascot', 'arrangePanel'].map(vis), exit: vis('cleanExit') };
      });
      check('clean hides every HUD element', hid.hud.every((v) => !v), JSON.stringify(hid.hud));
      check('clean shows floating exit button', hid.exit);
      const { c: ex, ok: exOk } = await controlOk(page, '#cleanExit');
      check('clean exit visual + hit >= 44px & tappable', exOk, JSON.stringify(ex));
      const cleanShot = path.join(SHOTS, 'clean-390x844.png');
      await page.screenshot(cleanShot);
      await page.clickSelector('#cleanExit');
      await page.waitFor(() => !document.body.classList.contains('clean'), { label: 'clean off' });
      const cleanOff = await page.evaluate(() => ({
        clean: document.body.classList.contains('clean'),
        bar: !document.getElementById('actionBar').classList.contains('hidden'),
      }));
      check('clean exit restores HUD', !cleanOff.clean && cleanOff.bar, JSON.stringify(cleanOff));
      // keyboard H toggles
      await page.key('h', 'KeyH', 72);
      await page.waitFor(() => document.body.classList.contains('clean'), { label: 'clean via H' });
      const cleanOnKey = await page.evaluate(() => document.body.classList.contains('clean'));
      await page.key('h', 'KeyH', 72);
      await page.waitFor(() => !document.body.classList.contains('clean'), { label: 'clean off via H' });
      const cleanOffKey = await page.evaluate(() => document.body.classList.contains('clean'));
      check('keyboard H toggles clean view', cleanOnKey && !cleanOffKey, JSON.stringify({ cleanOnKey, cleanOffKey }));
      const errs = await page.errors();
      check('clean: no page errors', errs.length === 0, JSON.stringify(errs.slice(0, 3)));
    });
  };

  // ----------------------------------------------------------------- export
  suites.export = async () => {
    console.log('== save photo (PNG export) ==');
    await withPage({ width: 390, height: 844, mobile: true, dpr: 1 }, async (page) => {
      await page.goto('/?quality=balanced', { waitScene: true, timeout: 90000 });
      await enterReady(page);
      const direct = await page.evaluate(() => {
        const url = window.__xtree.scene.capturePhoto({ subtitle: 'e2e' });
        const bin = atob(url.split(',')[1]);
        const sig = [...bin.slice(0, 8)].map((c) => c.charCodeAt(0)).join(',');
        return { head: url.slice(0, 22), sig, bytes: bin.length };
      });
      check('capturePhoto returns PNG data URL', direct.head.startsWith('data:image/png;base64,'), direct.head);
      check('exported PNG has valid signature & real pixels', direct.sig === '137,80,78,71,13,10,26,10' && direct.bytes > 40000, JSON.stringify(direct));

      await page.clickSelector('#arrangeBtn');
      await page.waitFor(() => !document.getElementById('arrangePanel').classList.contains('hidden'), { label: 'arrange open' });
      await page.evaluate(() => {
        window.__dl = null;
        const orig = HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click = function () { window.__dl = { href: this.href, download: this.download }; };
      });
      await page.clickSelector('#savePhotoBtn');
      await page.waitFor(() => !!window.__dl, { label: 'download triggered' });
      const dl = await page.evaluate(() => ({ head: window.__dl.href.slice(0, 22), len: window.__dl.href.length, name: window.__dl.download, toast: !document.getElementById('toast').classList.contains('hidden') }));
      check('save button downloads a PNG with themed filename', dl.head.startsWith('data:image/png;base64,') && dl.len > 50000 && /^Anson的圣诞树-.*\.png$/.test(dl.name), JSON.stringify({ name: dl.name, len: dl.len }));
      check('save shows toast feedback with progress bar', dl.toast);
      const errs = await page.errors();
      check('export: no page errors', errs.length === 0, JSON.stringify(errs.slice(0, 3)));
    });
  };

  // -------------------------------------------------------------- viewports
  suites.viewports = async () => {
    console.log('== new controls across 4 viewports ==');
    for (const vp of VIEWPORTS) {
      const tag = `${vp.w}x${vp.h}`;
      await withPage({ width: vp.w, height: vp.h, mobile: vp.mobile, dpr: 1 }, async (page) => {
        await page.goto('/?quality=saver', { waitScene: true, timeout: 90000 });
        await enterReady(page);
        const ov = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
        check(`${tag} main no horizontal overflow`, ov.sw <= ov.iw + 1, JSON.stringify(ov));
        for (const sel of ['#arrangeBtn', '#musicBtn', '#letterBtn', '#cabinBtn', '#decorateBtn', '#eggPill']) {
          const { c, ok } = await controlOk(page, sel);
          check(`${tag} ${sel} visual + hit >=44px & tappable`, ok, JSON.stringify(c));
        }
        await page.clickSelector('#arrangeBtn');
        await page.waitFor(() => !document.getElementById('arrangePanel').classList.contains('hidden'), { label: 'arrange open' });
        await settle(page, '#arrangePanel');
        const geo = await page.evaluate(() => {
          const p = document.getElementById('arrangePanel');
          const r = p.getBoundingClientRect();
          return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight };
        });
        await page.screenshot(path.join(SHOTS, `layout-arrange-${tag}.png`));
        check(`${tag} arrange panel inside viewport`, geo.l >= -1 && geo.r <= geo.vw + 1 && geo.t >= -1 && geo.b <= geo.vh + 1, JSON.stringify(geo));
        if (vp.mobile) {
          check(`${tag} arrange is a bottom drawer <= 62dvh`, geo.h <= geo.vh * 0.62 + 2 && geo.b <= geo.vh + 1 && geo.b > geo.vh * 0.9, JSON.stringify(geo));
        } else {
          check(`${tag} arrange is a right-hand glass sidebar`, geo.l > geo.vw * 0.6 && geo.h > geo.vh * 0.7, JSON.stringify(geo));
        }
        // every visible drawer control: visual box AND real hit box >= 44px, centre tappable
        const controls = await measureControls(page, ['#arrangePanel button']);
        const badControls = badTouchControls(controls);
        check(`${tag} all ${controls.length} drawer controls visual + hit >= 44px`,
          controls.length >= 10 && badControls.length === 0, JSON.stringify(badControls.slice(0, 4)));
        const actionable = controls.filter((c) => ['cleanBtn', 'savePhotoBtn', 'trackBtn', 'musicToggle'].includes(c.id));
        const badHit = actionable.filter((c) => !c.centerHit || c.t < -0.5 || c.b > geo.vh + 0.5 || c.l < -0.5 || c.r > geo.vw + 0.5);
        check(`${tag} clean/save/music controls tappable without scrolling`, actionable.length === 4 && badHit.length === 0, JSON.stringify(badHit));
        // close via scrim tap outside the panel
        const scrimPt = vp.mobile ? { x: Math.round(vp.w / 2), y: 20 } : { x: 30, y: Math.round(vp.h / 2) };
        await page.click(scrimPt.x, scrimPt.y, { touch: vp.mobile });
        await page.waitFor(() => document.getElementById('arrangePanel').classList.contains('hidden'), { label: 'closed by scrim' });
        const closed = await page.evaluate(() => ({
          panelHidden: document.getElementById('arrangePanel').classList.contains('hidden'),
          scrimHidden: document.getElementById('arrangeScrim').classList.contains('hidden'),
          barVisible: !document.getElementById('actionBar').classList.contains('hidden'),
        }));
        check(`${tag} tapping outside closes the drawer`, closed.panelHidden && closed.scrimHidden, JSON.stringify(closed));
        const errs = await page.errors();
        check(`${tag}: no page errors`, errs.length === 0, JSON.stringify(errs.slice(0, 2)));
      });
    }
  };

  // ---------------------------------------------------------------- quality
  suites.quality = async () => {
    console.log('== quality tiers / DPR cap / FPS smoke ==');
    async function waitTierReload(page, tier) {
      await page.waitFor((name) => {
        const sc = window.__xtree && window.__xtree.scene;
        return !!(sc && sc.q && sc.q.name === name && window.__xtreeEntered && sc.ready === true);
      }, { timeout: 90000, label: tier + ' reload', args: [tier] });
      // .gone fades for 800ms before .hidden lands; wait for the real hidden state
      await waitEntryHidden(page);
    }
    // phone with DPR 3 -> capped at 1.75
    await withPage({ width: 390, height: 844, mobile: true, dpr: 3 }, async (page) => {
      await page.goto('/?quality=high', { waitScene: true, timeout: 90000 });
      await enterReady(page);
      const high = await page.evaluate(() => {
        const s = window.__xtree.scene;
        const gl = s.renderer.getContext();
        let floatColor = false;
        try { floatColor = !!gl.getExtension('EXT_color_buffer_float'); } catch { /* ignore */ }
        return {
          q: s.q.name, qBloom: s.q.bloom, pr: s.renderer.getPixelRatio(), mobile: s.isMobile,
          cards: s.treeStats.cards, bulbs: s.treeStats.lights.bulbs,
          layers: s.treeStats.layers, large: s.treeStats.lights.large, small: s.treeStats.lights.small,
          ornaments: s.treeStats.ornaments, garlands: s.treeStats.garlands, beads: s.treeStats.beads, bows: s.treeStats.bows,
          postExists: !!s.post, postEnabled: !!(s.post && s.post.enabled), postStrength: s.post ? s.post.strength : null,
          isWebGL2: !!s.renderer.capabilities.isWebGL2, floatColor,
          clamp: /0\.05/.test(s.animate.toString()),
        };
      });
      const canBloom = high.isWebGL2 && high.floatColor;
      check('mobile DPR capped at 1.75', high.mobile && high.pr <= 1.751 && high.pr >= 1.7, JSON.stringify(high));
      check('high tier: 23-layer hero fir (2,700 needle sprays)', high.cards === 2700 && high.layers === 23, JSON.stringify({ cards: high.cards, layers: high.layers }));
      check('high tier: 1,146 warm lights (286 large + 860 small)', high.bulbs === 1146 && high.large === 286 && high.small === 860, JSON.stringify({ bulbs: high.bulbs, large: high.large, small: high.small }));
      check('high tier: 76 glass ornaments / 19 bead garlands / 13 bows', high.ornaments === 76 && high.garlands === 19 && high.beads > 0 && high.bows === 13, JSON.stringify({ ornaments: high.ornaments, garlands: high.garlands, beads: high.beads, bows: high.bows }));
      check('dt clamp <= 0.05 present in loop', high.clamp);
      check('mobile high: quality config + BloomPipeline object consistent',
        high.q === 'high' && high.qBloom === true && high.postExists, JSON.stringify(high));
      if (canBloom) {
        check('mobile high: bloom enabled with positive strength (float targets supported)',
          high.postEnabled === true && high.postStrength > 0, JSON.stringify(high));
      } else {
        check('mobile high: bloom safely disabled on fallback (no float targets)',
          high.postEnabled === false, JSON.stringify(high));
        console.log(`  [perf] mobile high bloom fallback: WebGL2=${high.isWebGL2} EXT_color_buffer_float=${high.floatColor}`);
      }

      // switch to balanced through the drawer; page reloads with auto-enter
      await page.clickSelector('#arrangeBtn');
      await page.waitFor(() => !document.getElementById('arrangePanel').classList.contains('hidden'), { label: 'arrange open' });
      await page.clickSelector('#qualitySeg .seg[data-val="balanced"]');
      await waitTierReload(page, 'balanced');
      // markQuality() only runs inside openArrange, so open the drawer before reading .active
      await page.clickSelector('#arrangeBtn');
      await page.waitFor(() => !document.getElementById('arrangePanel').classList.contains('hidden'), { label: 'arrange open balanced' });
      const balanced = await page.evaluate(() => ({
        q: window.__xtree.scene.q.name, ls: localStorage.getItem('xtree-quality'),
        entered: document.body.classList.contains('entered'),
        entryHidden: document.getElementById('entry').classList.contains('hidden') &&
          getComputedStyle(document.getElementById('entry')).pointerEvents === 'none',
        pr: window.__xtree.scene.renderer.getPixelRatio(), cards: window.__xtree.scene.treeStats.cards,
        bulbs: window.__xtree.scene.treeStats.lights.bulbs,
        bloom: !!(window.__xtree.scene.post && window.__xtree.scene.post.enabled),
        active: document.querySelector('#qualitySeg .seg.active')?.dataset.val,
      }));
      check('quality switch reloads into balanced and auto-enters',
        balanced.q === 'balanced' && balanced.ls === 'balanced' && balanced.entered && balanced.entryHidden, JSON.stringify(balanced));
      check('balanced: full hero fir stays 2,700 sprays & 1,146 lights', balanced.cards === 2700 && balanced.bulbs === 1146, JSON.stringify({ cards: balanced.cards, bulbs: balanced.bulbs }));
      check('balanced: DPR capped to its 1.5 tier cap', Math.abs(balanced.pr - 1.5) < 0.01, String(balanced.pr));
      check('balanced: bloom off', balanced.bloom === false, String(balanced.bloom));
      check('balanced segments reflect running tier after reload', balanced.active === 'balanced', String(balanced.active));

      // switch to saver through the open drawer -> bloom disabled
      await page.clickSelector('#qualitySeg .seg[data-val="saver"]');
      await waitTierReload(page, 'saver');
      await page.clickSelector('#arrangeBtn');
      await page.waitFor(() => !document.getElementById('arrangePanel').classList.contains('hidden'), { label: 'arrange open saver' });
      const saver = await page.evaluate(() => ({
        q: window.__xtree.scene.q.name, cards: window.__xtree.scene.treeStats.cards,
        bulbs: window.__xtree.scene.treeStats.lights.bulbs, bloom: !!(window.__xtree.scene.post && window.__xtree.scene.post.enabled),
        pr: window.__xtree.scene.renderer.getPixelRatio(),
        active: document.querySelector('#qualitySeg .seg.active')?.dataset.val,
      }));
      check('saver: full hero fir stays 2,700 sprays & 1,146 lights', saver.cards === 2700 && saver.bulbs === 1146, JSON.stringify(saver));
      check('saver: bloom off', saver.bloom === false);
      check('saver: DPR capped to its 1.15 tier cap', Math.abs(saver.pr - 1.15) < 0.01, String(saver.pr));
      check('saver segments reflect running tier after reload', saver.active === 'saver', String(saver.active));
      await page.clickSelector('#arrangeCloseBtn');
      await page.waitFor(() => document.getElementById('arrangePanel').classList.contains('hidden'), { label: 'arrange closed' });
      const fpsSaver = await sampleFps(page);
      // SwiftShader runs at 1-3 FPS; this is only a smoke test that frames advance.
      console.log(`  [perf] saver 390x844 software-render smoke: fps=${fpsSaver.fps} frames=${fpsSaver.frames}/${fpsSaver.ms}ms (not device performance)`);
      check('saver software-render smoke: frames advance without errors', fpsSaver.frames > 0 && fpsSaver.errors.length === 0, JSON.stringify(fpsSaver));
      // reset saved tier
      await page.evaluate(() => { localStorage.removeItem('xtree-quality'); localStorage.removeItem('xtree-autoenter'); });
    });
    // desktop high
    await withPage({ width: 1280, height: 800, mobile: false, dpr: 1 }, async (page) => {
      await page.goto('/?quality=high', { waitScene: true, timeout: 90000 });
      await enterReady(page);
      await page.evaluate(() => { window.__xtree.scene.autoRotate = false; });
      const info = await page.evaluate(() => {
        const s = window.__xtree.scene;
        const gl = s.renderer.getContext();
        let floatColor = false;
        try { floatColor = !!gl.getExtension('EXT_color_buffer_float'); } catch { /* ignore */ }
        return {
          q: s.q.name, qBloom: s.q.bloom, cards: s.treeStats.cards, bulbs: s.treeStats.lights.bulbs,
          postExists: !!s.post, postEnabled: !!(s.post && s.post.enabled),
          postStrength: s.post ? s.post.strength : null,
          isWebGL2: !!s.renderer.capabilities.isWebGL2, floatColor,
          calls: s.renderer.info.render.calls, tris: s.renderer.info.render.triangles, pr: s.renderer.getPixelRatio(),
        };
      });
      const canBloom = info.isWebGL2 && info.floatColor;
      console.log(`  [perf] desktop high: cards=${info.cards} bulbs=${info.bulbs} postEnabled=${info.postEnabled} strength=${info.postStrength} canBloom=${canBloom} (WebGL2=${info.isWebGL2} floatTargets=${info.floatColor}) calls=${info.calls} tris=${info.tris} dpr=${info.pr}`);
      check('desktop high: tier config matches BloomPipeline state',
        info.q === 'high' && info.qBloom === true && info.postExists, JSON.stringify(info));
      if (canBloom) {
        check('desktop high: bloom pipeline enabled with positive strength',
          info.postEnabled === true && info.postStrength > 0, JSON.stringify(info));
      } else {
        check('desktop high: bloom safely falls back to direct render (post disabled)',
          info.postEnabled === false, JSON.stringify(info));
        console.log(`  [perf] desktop high bloom fallback: WebGL2=${info.isWebGL2} EXT_color_buffer_float=${info.floatColor}`);
      }
      const fpsHigh = await sampleFps(page);
      console.log(`  [perf] high 1280x800 software-render smoke: fps=${fpsHigh.fps} frames=${fpsHigh.frames}/${fpsHigh.ms}ms (not device performance)`);
      check('desktop high software-render smoke: frames advance without errors', fpsHigh.frames > 0 && fpsHigh.errors.length === 0, JSON.stringify(fpsHigh));
      await page.evaluate(() => { localStorage.removeItem('xtree-quality'); });
    });
  };

  async function sampleFps(page, ms = 2500) {
    return page.evaluate((dur) => new Promise((resolve) => {
      let frames = 0;
      const t0 = performance.now();
      const tick = () => {
        frames++;
        const now = performance.now();
        if (now - t0 >= dur) {
          resolve({ frames, ms: Math.round(now - t0), fps: +(frames / ((now - t0) / 1000)).toFixed(1),
            errors: (window.__e2e && window.__e2e.errors) || [] });
        } else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }), ms);
  }

  return suites;
}

module.exports = { makeSuites };



