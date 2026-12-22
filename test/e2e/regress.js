'use strict';
// T1 regression suite: product invariants fixed in T1 must stay fixed.
//  1) entry button never shifts when the loading line fades / is removed
//  2) cabin PIN uses only the on-screen keypad as an input surface (no IME focus)
//  3) 360x640 arrange drawer: key controls reachable without scrolling + all >=44px
//  4) low-FPS step-down waits until the egg panel is closed before reloading
const { CABIN_PIN, quizAnswers } = require('./lib/harness');

function makeSuites(ctx) {
  const { check, withPage, settle, measureControls, badTouchControls, enterPage } = ctx;
  const suites = {};

  async function waitEntryHidden(page) {
    await page.waitFor(() => {
      const entry = document.getElementById('entry');
      return entry.classList.contains('hidden') && getComputedStyle(entry).pointerEvents === 'none';
    }, { timeout: 8000, label: 'entry hidden' });
  }

  async function installCabinAudit(page) {
    await page.evaluate(() => {
      const input = document.getElementById('cabinPinInput');
      window.__pinAudit = { focus: 0, badActive: [], samples: 0 };
      const onFocus = (e) => { if (e.target === input) window.__pinAudit.focus++; };
      document.addEventListener('focusin', onFocus, true);
      input.addEventListener('focus', onFocus);
      window.__pinAudit.timer = setInterval(() => {
        window.__pinAudit.samples++;
        const a = document.activeElement;
        if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) {
          const id = a.id || a.tagName;
          if (!window.__pinAudit.badActive.includes(id)) window.__pinAudit.badActive.push(id);
        }
      }, 20);
    });
  }

  async function readCabinAudit(page) {
    return page.evaluate(() => {
      if (window.__pinAudit && window.__pinAudit.timer) clearInterval(window.__pinAudit.timer);
      const a = document.activeElement;
      return {
        focus: window.__pinAudit.focus,
        badActive: window.__pinAudit.badActive.slice(),
        samples: window.__pinAudit.samples,
        activeTag: a ? a.tagName : null,
        activeId: a ? a.id : null,
      };
    });
  }

  suites.regress = async () => {
    console.log('== regress: T1 invariants ==');

    // ------------------------------------------------ 1. entry button stability
    const probe = `(() => {
      window.__entryProbe = { samples: [] };
      const take = () => {
        const btn = document.getElementById('enterBtn');
        const card = document.querySelector('.entry-card');
        if (!btn || !card) return;
        // skip unstyled parser-phase samples (before CSS applies)
        if (getComputedStyle(card).textAlign !== 'center') return;
        const loading = document.getElementById('entryLoading');
        const br = btn.getBoundingClientRect();
        const cr = card.getBoundingClientRect();
        window.__entryProbe.samples.push({
          ready: document.readyState,
          hasLoading: !!loading,
          loadingDone: !!(loading && loading.classList.contains('done')),
          y: Math.round(br.top * 100) / 100,
          h: Math.round(cr.height * 100) / 100,
        });
        if (window.__entryProbe.samples.length > 1500) clearInterval(window.__entryProbe.timer);
      };
      window.__entryProbe.timer = setInterval(take, 25);
      window.addEventListener('load', take);
    })();`;
    for (const vp of [{ w: 360, h: 640 }, { w: 390, h: 844 }]) {
      const tag = `${vp.w}x${vp.h}`;
      await withPage({ width: vp.w, height: vp.h, mobile: true, dpr: 1 }, async (page, cdp) => {
        await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: probe });
        await page.goto('/?quality=saver', { waitScene: true, timeout: 90000 });
        await page.waitFor(() => !document.getElementById('entryLoading'),
          { timeout: 15000, label: 'entryLoading removed' });
        const data = await page.evaluate(() => {
          const s = window.__entryProbe.samples.filter((x) => x.ready !== 'loading');
          const before = s.filter((x) => x.hasLoading);
          const after = s.filter((x) => !x.hasLoading);
          const doneIdx = s.findIndex((x) => x.hasLoading && x.loadingDone);
          // the fade+removal window: from the loading line's .done state onwards
          // (earlier samples can still see the webfont swap right after load).
          const fade = doneIdx >= 0 ? s.slice(doneIdx) : [];
          const ys = fade.map((x) => x.y), hs = fade.map((x) => x.h);
          return {
            nBefore: before.length, nAfter: after.length,
            lastBeforeDone: before.filter((x) => x.loadingDone).slice(-1)[0] || null,
            lastAfter: after[after.length - 1] || null,
            fadeSamples: fade.length,
            yMin: ys.length ? Math.min(...ys) : null, yMax: ys.length ? Math.max(...ys) : null,
            hMin: hs.length ? Math.min(...hs) : null, hMax: hs.length ? Math.max(...hs) : null,
            sawDone: doneIdx >= 0,
          };
        });
        check(`${tag} entry probe saw loading before & after removal (${data.nBefore}/${data.nAfter})`,
          data.nBefore > 0 && data.nAfter > 0, JSON.stringify(data));
        check(`${tag} loading line faded (.done) before removal`, data.sawDone && !!data.lastBeforeDone, String(data.sawDone));
        if (data.lastBeforeDone && data.lastAfter) {
          check(`${tag} #enterBtn y stable from fade to removal (Δ<=1px)`,
            Math.abs(data.lastAfter.y - data.lastBeforeDone.y) <= 1,
            JSON.stringify({ before: data.lastBeforeDone, after: data.lastAfter }));
          check(`${tag} entry card height unchanged from fade to removal (Δ<=1px)`,
            Math.abs(data.lastAfter.h - data.lastBeforeDone.h) <= 1,
            JSON.stringify({ before: data.lastBeforeDone, after: data.lastAfter }));
        }
        check(`${tag} entry card y does not drift through fade + removal (${data.yMin}..${data.yMax})`,
          data.fadeSamples > 0 && data.yMax - data.yMin <= 1, JSON.stringify({ yMin: data.yMin, yMax: data.yMax, n: data.fadeSamples }));
        check(`${tag} entry card height stable through fade + removal (${data.hMin}..${data.hMax})`,
          data.fadeSamples > 0 && data.hMax - data.hMin <= 1, JSON.stringify({ hMin: data.hMin, hMax: data.hMax, n: data.fadeSamples }));
      });
    }

    // ------------------------------------- 2a. cabin single keyboard (mobile)
    await withPage({ width: 390, height: 844, mobile: true, dpr: 1 }, async (page) => {
      await page.goto('/?quality=saver', { waitScene: true, timeout: 90000 });
      await enterPage(page);
      await installCabinAudit(page);
      const pinMeta = await page.evaluate(() => {
        const i = document.getElementById('cabinPinInput');
        const r = i.getBoundingClientRect();
        const cs = getComputedStyle(i);
        return {
          readOnly: i.readOnly, inputmode: i.getAttribute('inputmode'), tabIndex: i.tabIndex,
          ariaHidden: i.getAttribute('aria-hidden'), pointerEvents: cs.pointerEvents,
          size: `${r.width}x${r.height}`,
        };
      });
      check('cabin PIN input cannot raise an IME (readonly / inputmode=none / tabindex=-1)',
        pinMeta.readOnly && pinMeta.inputmode === 'none' && pinMeta.tabIndex === -1 &&
        pinMeta.ariaHidden === 'true' && pinMeta.pointerEvents === 'none', JSON.stringify(pinMeta));

      await page.clickSelector('#cabinBtn');
      await page.waitFor(() => !document.getElementById('cabinPanel').classList.contains('hidden'), { label: 'cabin open' });
      await settle(page, '#cabinPanel');
      await page.clickSelector('#cabinDots');
      const afterDots = await page.evaluate(() => ({
        tag: document.activeElement && document.activeElement.tagName,
        id: document.activeElement && document.activeElement.id,
        value: document.getElementById('cabinPinInput').value,
      }));
      check('tapping PIN dots never focuses the hidden input',
        afterDots.tag !== 'INPUT' && afterDots.tag !== 'TEXTAREA' && afterDots.value === '', JSON.stringify(afterDots));

      const press = (key) => page.clickSelector(`#cabinKeypad .key[data-key="${key}"]`);
      for (const d of ['1', '2', '3']) await press(d);
      await page.waitFor(() => document.getElementById('cabinPinInput').value === '123', { label: 'pin 123' });
      let pin = await page.evaluate(() => ({
        v: document.getElementById('cabinPinInput').value,
        filled: document.querySelectorAll('#cabinDots i.filled').length,
      }));
      check('on-screen keys update PIN value and dot indicators', pin.v === '123' && pin.filled === 3, JSON.stringify(pin));
      await press('back');
      await page.waitFor(() => document.getElementById('cabinPinInput').value === '12', { label: 'pin back' });
      const afterBack = await page.evaluate(() => document.getElementById('cabinPinInput').value);
      check('on-screen backspace removes one digit', afterBack === '12', afterBack);
      await press('clear');
      await page.waitFor(() => document.getElementById('cabinPinInput').value === '', { label: 'pin clear' });
      pin = await page.evaluate(() => ({
        v: document.getElementById('cabinPinInput').value,
        filled: document.querySelectorAll('#cabinDots i.filled').length,
      }));
      check('on-screen clear empties PIN and dots', pin.v === '' && pin.filled === 0, JSON.stringify(pin));

      // wrong 6 digits -> auto-submit fails, error shown, input reset, still on keypad
      for (let i = 0; i < 6; i++) await press('1');
      await page.waitFor(() => !document.getElementById('cabinError').classList.contains('hidden') &&
        document.getElementById('cabinPinInput').value === '', { timeout: 8000, label: 'wrong pin error' });
      const wrong = await page.evaluate(() => ({
        err: document.getElementById('cabinError').textContent.trim(),
        hidden: document.getElementById('cabinError').classList.contains('hidden'),
        v: document.getElementById('cabinPinInput').value,
        panelOpen: !document.getElementById('cabinPanel').classList.contains('hidden'),
        inside: !document.getElementById('cabinInside').classList.contains('hidden'),
      }));
      check('wrong PIN shows error, clears input and stays on keypad',
        !wrong.hidden && wrong.err.length > 0 && wrong.v === '' && wrong.panelOpen && !wrong.inside, JSON.stringify(wrong));

      // correct PIN typed on the keypad auto-submits into the cabin
      for (const d of CABIN_PIN) await press(d);
      await page.waitFor(() => !document.getElementById('cabinInside').classList.contains('hidden'),
        { timeout: 10000, label: 'cabin inside via keypad' });
      const inside = await page.evaluate(() => ({
        panelHidden: document.getElementById('cabinPanel').classList.contains('hidden'),
        insideVisible: !document.getElementById('cabinInside').classList.contains('hidden'),
        value: document.getElementById('cabinPinInput').value,
      }));
      check('six-digit on-screen PIN auto-submits and opens the cabin',
        inside.panelHidden && inside.insideVisible && inside.value === '', JSON.stringify(inside));
      await page.clickSelector('#cabinLeaveBtn');
      await page.waitFor(() => document.getElementById('cabinInside').classList.contains('hidden') &&
        !document.getElementById('actionBar').classList.contains('hidden'), { label: 'left cabin' });

      const audit = await readCabinAudit(page);
      check('cabin PIN input never received focus (0 focus events)', audit.focus === 0, JSON.stringify(audit));
      check('document.activeElement was never INPUT/TEXTAREA during cabin flow',
        audit.badActive.length === 0 && audit.activeTag !== 'INPUT' && audit.activeTag !== 'TEXTAREA', JSON.stringify(audit));
      check('focus audit sampled the cabin flow', audit.samples > 20, String(audit.samples));
      const errs = await page.errors();
      check('regress cabin mobile: no page errors', errs.length === 0, JSON.stringify(errs.slice(0, 3)));
    });

    // ------------------------------------- 2b. hardware keyboard path (desktop)
    await withPage({ width: 1280, height: 800, mobile: false, dpr: 1 }, async (page) => {
      await page.goto('/?quality=saver', { waitScene: true, timeout: 90000 });
      await enterPage(page);
      await installCabinAudit(page);
      const key = (k, code, kc) => page.key(k, code, kc);
      const openCabin = async () => {
        await page.clickSelector('#cabinBtn');
        await page.waitFor(() => !document.getElementById('cabinPanel').classList.contains('hidden'), { label: 'cabin open' });
        await settle(page, '#cabinPanel');
        await page.clickSelector('#cabinDots'); // focus a plain div, never the input
      };
      await openCabin();

      await key('1', 'Digit1', 49);
      await key('2', 'Digit2', 50);
      await page.waitFor(() => document.getElementById('cabinPinInput').value === '12', { label: 'hw digits' });
      const hwDigits = await page.evaluate(() => document.getElementById('cabinPinInput').value);
      check('hardware digits type into PIN', hwDigits === '12', hwDigits);
      await key('Backspace', 'Backspace', 8);
      await page.waitFor(() => document.getElementById('cabinPinInput').value === '1', { label: 'hw backspace' });
      const hwBack = await page.evaluate(() => document.getElementById('cabinPinInput').value);
      check('hardware Backspace removes one digit', hwBack === '1', hwBack);
      await key('Delete', 'Delete', 46);
      await page.waitFor(() => document.getElementById('cabinPinInput').value === '', { label: 'hw delete' });
      const hwDelete = await page.evaluate(() => document.getElementById('cabinPinInput').value);
      check('hardware Delete clears the PIN', hwDelete === '', hwDelete);

      // Escape closes the cabin door and restores HUD
      await key('1', 'Digit1', 49);
      await page.waitFor(() => document.getElementById('cabinPinInput').value === '1', { label: 'digit before esc' });
      await key('Escape', 'Escape', 27);
      await page.waitFor(() => document.getElementById('cabinPanel').classList.contains('hidden') &&
        !document.getElementById('actionBar').classList.contains('hidden'), { label: 'hw escape' });
      const esc = await page.evaluate(() => {
        const bar = document.getElementById('actionBar');
        const r = bar.getBoundingClientRect();
        return {
          panelHidden: document.getElementById('cabinPanel').classList.contains('hidden'),
          insideHidden: document.getElementById('cabinInside').classList.contains('hidden'),
          barHidden: bar.classList.contains('hidden'), barH: r.height,
          pin: document.getElementById('cabinPinInput').value,
        };
      });
      check('hardware Escape closes cabin and restores HUD',
        esc.panelHidden && esc.insideHidden && !esc.barHidden && esc.barH >= 44 && esc.pin === '', JSON.stringify(esc));

      // reopen: 5 digits + Enter proves the Enter path (shows length error), then 6th digit + Enter opens
      await openCabin();
      for (const [k, code, kc] of [['2', 'Digit2', 50], ['4', 'Digit4', 52], ['6', 'Digit6', 54], ['8', 'Digit8', 56], ['1', 'Digit1', 49]]) {
        await key(k, code, kc);
      }
      await page.waitFor(() => document.getElementById('cabinPinInput').value === '24681', { label: 'hw five digits' });
      await key('Enter', 'Enter', 13);
      await page.waitFor(() => !document.getElementById('cabinError').classList.contains('hidden'), { timeout: 3000, label: 'hw enter short pin' });
      const shortErr = await page.evaluate(() => ({
        err: document.getElementById('cabinError').textContent.trim(),
        panelOpen: !document.getElementById('cabinPanel').classList.contains('hidden'),
      }));
      check('hardware Enter submits the PIN (short PIN shows six-digit error)',
        shortErr.panelOpen && /六位/.test(shortErr.err), JSON.stringify(shortErr));
      await key('0', 'Digit0', 48);
      await page.waitFor((pin) => document.getElementById('cabinPinInput').value === pin,
        { label: 'hw six digits', args: [CABIN_PIN] });
      await key('Enter', 'Enter', 13);
      await page.waitFor(() => !document.getElementById('cabinInside').classList.contains('hidden'),
        { timeout: 10000, label: 'hw enter opens cabin' });
      const inside = await page.evaluate(() => ({
        panelHidden: document.getElementById('cabinPanel').classList.contains('hidden'),
        insideVisible: !document.getElementById('cabinInside').classList.contains('hidden'),
      }));
      check('hardware Enter opens the cabin with the correct six-digit PIN',
        inside.panelHidden && inside.insideVisible, JSON.stringify(inside));
      await page.clickSelector('#cabinLeaveBtn');
      await page.waitFor(() => document.getElementById('cabinInside').classList.contains('hidden') &&
        !document.getElementById('actionBar').classList.contains('hidden'), { label: 'left cabin' });

      const audit = await readCabinAudit(page);
      check('hardware keyboard path never focuses the hidden PIN input', audit.focus === 0, JSON.stringify(audit));
      check('hardware keyboard path never puts focus on INPUT/TEXTAREA',
        audit.badActive.length === 0 && audit.activeTag !== 'INPUT' && audit.activeTag !== 'TEXTAREA', JSON.stringify(audit));
      const errs = await page.errors();
      check('regress cabin desktop: no page errors', errs.length === 0, JSON.stringify(errs.slice(0, 3)));
    });

    // -------------------------------------- 3. arrange drawer on 360x640
    await withPage({ width: 360, height: 640, mobile: true, dpr: 1 }, async (page) => {
      await page.goto('/?quality=saver', { waitScene: true, timeout: 90000 });
      await enterPage(page);
      await page.clickSelector('#arrangeBtn');
      await page.waitFor(() => !document.getElementById('arrangePanel').classList.contains('hidden'), { label: 'arrange open' });
      await settle(page, '#arrangePanel');
      const drawer = await page.evaluate(() => {
        const p = document.getElementById('arrangePanel');
        const pr = p.getBoundingClientRect();
        const ids = ['musicToggle', 'trackBtn', 'cleanBtn', 'savePhotoBtn'];
        const controls = ids.map((id) => {
          const el = document.getElementById(id);
          const r = el.getBoundingClientRect();
          const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
          const top = document.elementFromPoint(cx, cy);
          return {
            id, w: r.width, h: r.height, l: r.left, t: r.top, r: r.right, b: r.bottom,
            inPanel: r.left >= pr.left - 0.5 && r.right <= pr.right + 0.5 && r.top >= pr.top - 0.5 && r.bottom <= pr.bottom + 0.5,
            inViewport: r.left >= -0.5 && r.right <= innerWidth + 0.5 && r.top >= -0.5 && r.bottom <= innerHeight + 0.5,
            centerHit: !!(top && (top === el || el.contains(top))),
          };
        });
        return {
          panel: { l: pr.left, t: pr.top, r: pr.right, b: pr.bottom, w: pr.width, h: pr.height },
          scrollTop: p.scrollTop, scrollH: p.scrollHeight, clientH: p.clientHeight,
          vw: innerWidth, vh: innerHeight, controls,
        };
      });
      check('360x640 arrange panel fits viewport without vertical scroll',
        drawer.panel.l >= -1 && drawer.panel.r <= drawer.vw + 1 && drawer.panel.t >= -1 &&
        drawer.panel.b <= drawer.vh + 1 && drawer.scrollTop === 0 && drawer.scrollH <= drawer.clientH + 1,
        JSON.stringify({ panel: drawer.panel, scrollTop: drawer.scrollTop, scrollH: drawer.scrollH, clientH: drawer.clientH }));
      const badReach = drawer.controls.filter((c) => !c.inPanel || !c.inViewport || !c.centerHit || c.w < 44 || c.h < 44);
      check('360x640 arrange key controls reachable without scrolling',
        badReach.length === 0, JSON.stringify(badReach));

      const report = await measureControls(page, ['#arrangePanel button'], { scroll: false });
      const bad = badTouchControls(report);
      const btnCount = await page.evaluate(() => document.querySelectorAll('#arrangePanel button').length);
      check('360x640 arrange exposes all 15 interactive controls',
        btnCount === 15 && report.length === 15, `${btnCount}/${report.length}`);
      check('360x640 all visible drawer controls visual + hit area >=44px',
        bad.length === 0, JSON.stringify(bad.slice(0, 4)));
      const errs = await page.errors();
      check('regress arrange 360x640: no page errors', errs.length === 0, JSON.stringify(errs.slice(0, 3)));
    });

    // ------------------------------------ 4. auto-degrade waits for panel close
    await withPage({ width: 390, height: 844, mobile: true, dpr: 1 }, async (page) => {
      await page.goto('/?quality=high', { waitScene: true, timeout: 120000 });
      await enterPage(page);
      const marker = 't2-degrade-' + Date.now();
      const started = await page.evaluate((token) => {
        window.__degradeMarker = token;
        const s = window.__xtree.scene;
        return { q: s.q.name, hasHandler: typeof s.onLowFps === 'function', ls: localStorage.getItem('xtree-quality') };
      }, marker);
      check('degrade test starts on high tier with onLowFps handler',
        started.q === 'high' && started.hasHandler && started.ls !== 'balanced', JSON.stringify(started));

      await page.clickSelector('#eggPill');
      await page.waitFor(() => !document.getElementById('eggPanel').classList.contains('hidden'), { label: 'egg panel open' });
      await page.evaluate(() => {
        const s = window.__xtree.scene;
        s.onLowFps(s.q.name);
      });
      // Poll for 1.8s: the 1.5s retry timer must keep deferring while the panel is open.
      const held = await page.evaluate((token) => new Promise((resolve) => {
        const t0 = performance.now();
        let samples = 0, intact = true, last = null;
        const tick = () => {
          samples++;
          const sc = window.__xtree && window.__xtree.scene;
          const eggOpen = !document.getElementById('eggPanel').classList.contains('hidden');
          const ok = window.__degradeMarker === token && !!(sc && sc.q && sc.q.name === 'high') && eggOpen;
          if (!ok) intact = false;
          last = {
            marker: window.__degradeMarker || null,
            q: sc && sc.q ? sc.q.name : null,
            eggOpen, entered: !!window.__xtreeEntered,
            ls: localStorage.getItem('xtree-quality'),
          };
          const elapsed = performance.now() - t0;
          if (elapsed >= 1800) resolve({ intact, samples, elapsed: Math.round(elapsed), last });
          else setTimeout(tick, 100);
        };
        tick();
      }), marker);
      // On SwiftShader software rendering, `high` tier takes ~500-800ms per frame,
      // so the 100ms probe may collect fewer than 15 samples inside the 1.8s window.
      check('low-FPS step-down does not reload while egg panel is open (>1.6s)',
        held.intact && held.elapsed > 1600 && held.samples >= 5 &&
        held.last.q === 'high' && held.last.eggOpen && held.last.entered && held.last.ls !== 'balanced',
        JSON.stringify(held));

      // Closing the interactive layer lets the deferred step-down reload into balanced.
      await page.clickSelector('#eggCloseBtn');
      await page.waitFor(() => document.getElementById('eggPanel').classList.contains('hidden'), { label: 'egg panel closed' });
      await page.waitFor(() => {
        const sc = window.__xtree && window.__xtree.scene;
        return !window.__degradeMarker && !!(sc && sc.q && sc.q.name === 'balanced') &&
          sc.ready === true && localStorage.getItem('xtree-quality') === 'balanced';
      }, { timeout: 120000, label: 'degraded to balanced after panel closed' });
      await waitEntryHidden(page);
      const after = await page.evaluate(() => ({
        q: window.__xtree.scene.q.name,
        ls: localStorage.getItem('xtree-quality'),
        entered: !!window.__xtreeEntered,
        marker: window.__degradeMarker || null,
        eggHidden: document.getElementById('eggPanel').classList.contains('hidden'),
        entryHidden: document.getElementById('entry').classList.contains('hidden'),
      }));
      check('closing the panel lets low-FPS step-down reload into balanced',
        after.q === 'balanced' && after.ls === 'balanced' && after.entered &&
        after.marker === null && after.eggHidden && after.entryHidden, JSON.stringify(after));
      const errs = await page.errors();
      check('regress degrade: no page errors', errs.length === 0, JSON.stringify(errs.slice(0, 3)));
      // leave this profile clean regardless of future in-page reuse
      await page.evaluate(() => {
        localStorage.removeItem('xtree-quality');
        localStorage.removeItem('xtree-autoenter');
        sessionStorage.clear();
      });
    });

    // ------------------------------------ 5. T10: photo frame upload, hang & card popup
    await withPage({ width: 390, height: 844, mobile: true, dpr: 1 }, async (page) => {
      await page.goto('/?quality=saver', { waitScene: true, timeout: 90000 });
      await enterPage(page);
      // Issue a valid quiz token through the real quiz submit endpoint using fixture answers
      const qa = quizAnswers(10);
      const tokenOk = await page.evaluate(async (answers) => {
        const dev = localStorage.getItem('xtree-device');
        const res = await fetch('/api/quiz/submit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deviceId: dev, answers }),
        });
        const data = await res.json();
        if (!res.ok || !data.passed) return false;
        localStorage.setItem('xtree-quiz', JSON.stringify({
          token: data.token, score: data.score,
          maxHeight: data.maxHeight, tierLabel: data.tierLabel,
          expiresAt: data.expiresAt,
        }));
        return true;
      }, qa.answers);
      check('T10 real quiz token issued for photo upload', tokenOk === true);

      await page.clickSelector('#decorateBtn');
      await page.waitFor(() => !document.getElementById('decoratePanel').classList.contains('hidden'),
        { label: 'decorate open for photo' });
      await settle(page, '#decoratePanel');
      await page.clickSelector('#decorateModeSeg .seg[data-val="photo"]');
      await page.waitFor(() => !document.getElementById('photoPickerBox').classList.contains('hidden') &&
        document.getElementById('ornamentTypes').classList.contains('hidden'), { label: 'photo mode active' });
      const beforePick = await page.evaluate(() => ({
        confirmDisabled: document.getElementById('confirmPlaceBtn').disabled,
        scrollH: document.getElementById('decoratePanel').scrollHeight,
        clientH: document.getElementById('decoratePanel').clientHeight,
      }));
      check('T10 photo mode disables confirm before choosing photo and stays scroll-free',
        beforePick.confirmDisabled && beforePick.scrollH <= beforePick.clientH + 1, JSON.stringify(beforePick));

      // Inject a generated PNG image into the hidden file input via DataTransfer
      await page.evaluate(async () => {
        const c = document.createElement('canvas');
        c.width = 480; c.height = 360; // non-square to verify 1:1 center-crop
        const g = c.getContext('2d');
        const grad = g.createLinearGradient(0, 0, 480, 360);
        grad.addColorStop(0, '#c42b37');
        grad.addColorStop(0.5, '#f6d893');
        grad.addColorStop(1, '#2e7d4f');
        g.fillStyle = grad;
        g.fillRect(0, 0, 480, 360);
        g.fillStyle = '#fffaf0';
        g.beginPath(); g.arc(240, 180, 88, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#b3282f';
        g.font = 'bold 42px sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('2026', 240, 180);
        const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
        const file = new File([blob], 'xmas-e2e.png', { type: 'image/png' });
        const dt = new DataTransfer();
        dt.items.add(file);
        const input = document.getElementById('photoFileInput');
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await page.waitFor(() => {
        const img = document.getElementById('photoPreviewImg');
        return img && !img.classList.contains('hidden') && img.complete && img.naturalWidth > 0 &&
          !document.getElementById('confirmPlaceBtn').disabled;
      }, { timeout: 8000, label: 'photo preview ready' });
      const pickInfo = await page.evaluate(() => {
        const btn = document.getElementById('photoPickBtn');
        const r = btn.getBoundingClientRect();
        return {
          text: btn.textContent.trim(),
          w: r.width, h: r.height,
          hasPreviewOnTree: !!(window.__xtree.scene.preview && window.__xtree.scene.preview.userData.type === 'photo'),
        };
      });
      check('T10 photo preview renders, button updates and >=44px, 3D preview active',
        pickInfo.text.includes('换一张') && pickInfo.w >= 44 && pickInfo.h >= 44 && pickInfo.hasPreviewOnTree,
        JSON.stringify(pickInfo));

      await page.clickSelector('#confirmPlaceBtn');
      await page.waitFor(() => !document.getElementById('signPanel').classList.contains('hidden'), { label: 'sign open' });
      await page.clickSelector('#submitBtn');
      await page.waitFor(() => document.getElementById('signPanel').classList.contains('hidden'),
        { timeout: 10000, label: 'photo ornament submitted' });
      const photoOrn = await page.evaluate(async () => {
        const r = await fetch('/api/ornaments', { cache: 'no-store' });
        const data = await r.json();
        return data.ornaments.find((o) => o.type === 'photo' && /^\/api\/photos\/[0-9a-f-]{36}\.jpg$/.test(o.photoUrl || '')) || null;
      });
      check('T10 photo ornament persisted with JPEG photoUrl', !!photoOrn, JSON.stringify(photoOrn));
      if (photoOrn) {
        const imgCheck = await page.evaluate(async (url) => {
          const r = await fetch(url);
          return {
            status: r.status,
            type: r.headers.get('content-type'),
            nosniff: r.headers.get('x-content-type-options'),
          };
        }, photoOrn.photoUrl);
        check('T10 /api/photos returns 200 image/jpeg with nosniff',
          imgCheck.status === 200 && imgCheck.type === 'image/jpeg' && imgCheck.nosniff === 'nosniff',
          JSON.stringify(imgCheck));

        // Wait for the pop-in animation and photo texture to settle, then rotate
        // the camera to face the frame and click it to open #cardPopup.
        await page.waitFor((id) => {
          const g = window.__xtree.scene.ornaments.get(id);
          return g && g.scale.x >= (g.userData.baseScale || 1) * 0.95 &&
            g.userData.ownedTextures && g.userData.ownedTextures.length > 0;
        }, { timeout: 15000, label: 'photo ornament settled', args: [photoOrn.id] });
        await page.evaluate((theta) => {
          const sc = window.__xtree.scene;
          const az = Math.PI / 2 - theta;
          sc.autoRotate = false;
          sc.orbit.tAz = sc.orbit.azimuth = az;
          sc.orbit.tPol = sc.orbit.polar = 1.32;
          sc.orbit.tDist = sc.orbit.dist = 9.0;
        }, photoOrn.theta);
        await new Promise((r) => setTimeout(r, 400));
        await page.clickPick('ornament', { id: photoOrn.id, step: 6, wait: 8000, touch: false });
        await page.waitFor(() => {
          const pop = document.getElementById('cardPopup');
          const wrap = document.getElementById('cardPhotoWrap');
          const img = document.getElementById('cardPhoto');
          return pop && !pop.classList.contains('hidden') && wrap && !wrap.classList.contains('hidden') &&
            img && img.complete && img.naturalWidth > 0;
        }, { timeout: 8000, label: 'photo card popup shown' });
        const cardInfo = await page.evaluate(() => {
          const card = document.querySelector('#cardPopup .card').getBoundingClientRect();
          const img = document.getElementById('cardPhoto');
          return {
            w: img.naturalWidth, h: img.naturalHeight,
            inView: card.top >= -1 && card.bottom <= innerHeight + 1 && card.left >= -1 && card.right <= innerWidth + 1,
            ornHidden: document.getElementById('cardOrnament').classList.contains('hidden'),
          };
        });
        check('T10 clicking 3D photo frame opens #cardPopup with real photo inside viewport',
          cardInfo.w > 0 && cardInfo.h > 0 && cardInfo.inView && cardInfo.ornHidden, JSON.stringify(cardInfo));
        await page.clickSelector('#cardClose');
      }
      const errs = await page.errors();
      check('T10 photo frame flow: no page errors', errs.length === 0, JSON.stringify(errs.slice(0, 3)));
    });

    // ------------------------------------ 6. T11: right clearing props & micro-interactions
    await withPage({ width: 1280, height: 800, mobile: false, dpr: 1 }, async (page) => {
      await page.goto('/?quality=balanced', { waitScene: true, timeout: 90000 });
      await enterPage(page);
      await page.waitFor(() => {
        const s = window.__xtree && window.__xtree.scene;
        return !!(s && s.rightVignetteLoaded && s.streetlampAssetLoaded && s.robinAssetLoaded && s.fenceAssetLoaded);
      }, { timeout: 25000, label: 'T11 clearing GLB assets loaded' });

      const assets = await page.evaluate(() => {
        const s = window.__xtree.scene;
        return {
          rightVignette: !!s.rightVignetteLoaded,
          streetlamp: !!s.streetlampAssetLoaded,
          robin: !!s.robinAssetLoaded,
          fence: !!s.fenceAssetLoaded,
          lightMode0: s.treeLightMode,
        };
      });
      check('T11 clearing GLB assets loaded cleanly with default treeLightMode=0',
        assets.rightVignette && assets.streetlamp && assets.robin && assets.fence && assets.lightMode0 === 0,
        JSON.stringify(assets));

      // Wait until the entry overlay fade finishes and pointer events reach the canvas.
      await waitEntryHidden(page);

      // Frame the right-side clearing (bench, cocoa, robin, streetlamp) clearly
      await page.evaluate(() => new Promise((resolve) => {
        const s = window.__xtree.scene;
        s.autoRotate = false;
        s.orbit.tAz = s.orbit.azimuth = 0.25;
        s.orbit.tPol = s.orbit.polar = 1.32;
        s.orbit.tDist = s.orbit.dist = 13.0;
        s.tViewTargetY = s.viewTargetY = 1.5;
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }));

      // Streetlamp click cycles treeLightMode 0 -> 1 -> 2 -> 0
      const lampSeq = [];
      for (let i = 0; i < 3; i++) {
        const expectedMode = (i + 1) % 3;
        await page.clickPick('streetlamp', { step: 8, wait: 8000, touch: false });
        await page.waitFor((m) => window.__xtree.scene.treeLightMode === m &&
          window.__xtree.scene.streetlampPulseT >= 0 &&
          /灯效/.test(document.getElementById('toast').textContent),
        { timeout: 6000, label: 'streetlamp mode ' + expectedMode, args: [expectedMode] }).catch(() => {});
        const st = await page.evaluate(() => ({
          mode: window.__xtree.scene.treeLightMode,
          pulseT: window.__xtree.scene.streetlampPulseT,
          toast: document.getElementById('toast').textContent.trim(),
        }));
        lampSeq.push(st);
      }
      check('T11 clicking streetlamp cycles treeLightMode 0->1->2->0 with pulse & toast',
        lampSeq.map((x) => x.mode).join(',') === '1,2,0' &&
        lampSeq.every((x) => x.pulseT >= 0 && /灯效/.test(x.toast)),
        JSON.stringify(lampSeq));

      // Hot cocoa mug click triggers hop + steam boost + toast
      await page.clickPick('cocoa', { step: 6, wait: 8000, touch: false });
      await new Promise((r) => setTimeout(r, 150));
      const cocoa = await page.evaluate(() => {
        const s = window.__xtree.scene;
        return {
          hopT: s.cocoaHopT,
          boost: s.cocoaSteamBoostUntil > s.elapsed,
          toast: document.getElementById('toast').textContent.trim(),
        };
      });
      check('T11 clicking cocoa mug triggers hop, steam boost and warm toast',
        cocoa.hopT >= 0 && cocoa.boost && /热可可/.test(cocoa.toast),
        JSON.stringify(cocoa));

      // Robin click triggers hop + wing flutter
      await page.clickPick('robin', { step: 6, wait: 8000, touch: false });
      await new Promise((r) => setTimeout(r, 150));
      const robin = await page.evaluate(() => {
        const s = window.__xtree.scene;
        return {
          hopT: s.robinHopT,
          hasWings: !!(s.robinWingL && s.robinWingR && s.robinHead),
        };
      });
      check('T11 clicking robin triggers hop & wing pivots are mounted',
        robin.hopT >= 0 && robin.hasWings,
        JSON.stringify(robin));

      // Frame cabin and verify chimney top hits 'chimney' while body still hits 'cabin'
      await page.evaluate(() => new Promise((resolve) => {
        const s = window.__xtree.scene;
        s.orbit.tAz = s.orbit.azimuth = 1.05;
        s.orbit.tPol = s.orbit.polar = 1.30;
        s.orbit.tDist = s.orbit.dist = 15.0;
        s.tViewTargetY = s.viewTargetY = 2.0;
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }));
      await page.clickPick('chimney', { step: 6, wait: 8000, touch: false });
      await new Promise((r) => setTimeout(r, 150));
      const chim = await page.evaluate(() => {
        const s = window.__xtree.scene;
        return {
          stoked: s.chimneyEmberUntil > s.elapsed,
          cabinHidden: document.getElementById('cabinPanel').classList.contains('hidden'),
        };
      });
      check('T11 clicking chimney flue stokes embers without opening cabin password door',
        chim.stoked && chim.cabinHidden,
        JSON.stringify(chim));

      const errs = await page.errors();
      check('T11 clearing interactions: no page errors', errs.length === 0, JSON.stringify(errs.slice(0, 3)));
    });
  };

  return suites;
}

module.exports = { makeSuites };
