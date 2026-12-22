// Main app: UI, shared-ornament sync, placement flow, easter eggs.
import { ChristmasScene } from './scene/index.js';
import { ORNAMENT_TYPES, ORNAMENT_COLORS } from './ornaments.js';
import { MusicEngine, TRACK_NAMES } from './music.js';
import { icon, setIcon, renderText } from './icons.js';
import { THEMES, THEME_IDS, themeById } from './themes.js';

const $ = (id) => document.getElementById(id);
const HINT_BROWSE = '拖动旋转 · 点挂饰 · 点信箱 · 点小屋';
// Hidden inputs keep focus in some browsers; blur them so a closed panel can
// never keep a soft keyboard alive or swallow hardware shortcuts.
function blurTyping() {
  const a = document.activeElement;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) a.blur();
}

// Easter eggs. One definition per key, so the counter can never drift from
// the number of eggs that actually exist; old localStorage keys stay valid.
const EGG_DEFS = [
  { key: 'star5', name: '点亮树顶星', hint: '连着点树顶的星星 5 次' },
  { key: 'shake', name: '雪崩', hint: '摇一摇手机，或三连点倒计时 / 按 S' },
  { key: 'merry', name: '金币雨', hint: '连点左上标题 5 次，或键盘敲 merry' },
  { key: 'moon', name: '流星与愿望', hint: '点月亮看流星，流星飞的时候再点一次' },
  { key: 'santa', name: '抓到圣诞老人', hint: '等圣诞老人划过月亮时点他' },
  { key: 'fastspin', name: '转太快啦', hint: '用力甩动画面' },
  { key: 'candle', name: '烛光模式', hint: '长按画面' },
  { key: 'keyword', name: '信里的暗号', hint: '在信里写下一个和圣诞有关的词' },
  { key: 'milestone25', name: '第 25 个装饰', hint: '树上挂满 25 个装饰' },
  { key: 'musicbox', name: '八音盒', hint: '快速连点音乐按钮 5 次' },
  { key: 'sign', name: '木牌祝福', hint: '点三下木牌' },
  { key: 'zoom', name: '凑近看星星', hint: '把镜头拉到最近' },
  { key: 'aurora', name: '极光为你亮起', hint: '双击夜空' },
];
const EGG_TOTAL = EGG_DEFS.length;
const EGG_KEYS = new Set(EGG_DEFS.map((e) => e.key));

let scene = null;
try {
  scene = new ChristmasScene($('scene'));
  scene.animate();
} catch (err) {
  console.error('WebGL init failed', err);
  $('webglFallback').classList.remove('hidden');
  $('entry').classList.add('hidden');
}
const music = new MusicEngine();

// ---------- theme + snow preference (device-local, purely visual) ----------
function loadTheme() {
  try {
    const id = localStorage.getItem('xtree-theme');
    return THEME_IDS.includes(id) ? themeById(id) : THEMES[0];
  } catch { return THEMES[0]; }
}
function loadSnowLevel() {
  try {
    const v = parseInt(localStorage.getItem('xtree-snow'), 10);
    return (v === 0 || v === 1 || v === 2) ? v : 2;
  } catch { return 2; }
}
let currentTheme = loadTheme();
let snowLevel = loadSnowLevel();
function applyThemeUI(theme) {
  const root = document.documentElement;
  Object.entries(theme.ui).forEach(([k, v]) => root.style.setProperty(k, v));
  document.body.dataset.theme = theme.id;
}
applyThemeUI(currentTheme);
if (scene) {
  scene.setTheme(currentTheme.id, { instant: true });
  scene.setSnowLevel(snowLevel);
  // sustained low FPS: step down one quality tier (persisted, auto-enters after reload).
  // Never reload mid-interaction: wait until drawers/panels/clean view are closed.
  scene.onLowFps = (cur) => {
    const order = ['high', 'balanced', 'saver'];
    const i = order.indexOf(cur);
    if (i < 0 || i >= order.length - 1) return;
    const next = order[i + 1];
    const stepDown = () => {
      if (mode !== 'browse' || arrangeOpen || cleanActive ||
          !document.getElementById('cardPopup').classList.contains('hidden') ||
          !document.getElementById('photoSavePopup').classList.contains('hidden') ||
          !document.getElementById('eggPanel').classList.contains('hidden')) {
        setTimeout(stepDown, 1500);
        return;
      }
      switchQuality(next, { force: true });
    };
    stepDown();
  };
}
// the loading line under the entry card fades only once shaders are compiled and a frame is up
(function waitSceneReady() {
  const el = $('entryLoading');
  if (!el) return;
  if (!scene) { el.classList.add('done'); return; }
  const tick = () => {
    if (!scene.ready) { requestAnimationFrame(tick); return; }
    el.classList.add('done');
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 800);
  };
  tick();
})();

window.__xtree = {
  get scene() { return scene; },
  music,
  THEMES: THEME_IDS,
  applyTheme: (id, opts) => applyTheme(id, opts),
  setSnowLevel: (lv) => setSnowLevel(lv),
  capturePhoto: (opts) => (scene ? scene.capturePhoto(opts) : null),
  get theme() { return currentTheme.id; },
}; // debug/testing handle, no secrets

// ---------- persistent local state ----------
function getDeviceId() {
  let id = localStorage.getItem('xtree-device');
  if (!id) {
    id = (crypto.randomUUID ? crypto.randomUUID()
      : 'dev-' + Date.now() + '-' + Math.random().toString(36).slice(2));
    localStorage.setItem('xtree-device', id);
  }
  return id;
}
const deviceId = getDeviceId();

const foundEggs = new Set(
  JSON.parse(localStorage.getItem('xtree-eggs') || '[]').filter((k) => EGG_KEYS.has(k)));
function saveEggs() { localStorage.setItem('xtree-eggs', JSON.stringify([...foundEggs])); }
function updateEggCounter() {
  $('eggCounter').textContent = `${foundEggs.size}/${EGG_TOTAL}`;
}
function eggChime(fresh) {
  if (!music.ctx || music.muted) return;
  const t = music.ctx.currentTime;
  if (fresh) [72, 76, 79, 84].forEach((n, i) => music.bell(n, t + i * 0.09, 0.22, 1.6));
  else music.bell(84, t, 0.12, 1.0);
}
function findEgg(key, toastText) {
  if (!EGG_KEYS.has(key)) return;
  if (!foundEggs.has(key)) {
    foundEggs.add(key);
    saveEggs();
    updateEggCounter();
    const pill = $('eggPill');
    pill.classList.remove('pop'); void pill.offsetWidth; pill.classList.add('pop');
    eggChime(true);
    if (navigator.vibrate) navigator.vibrate([18, 40, 18]);
    const tail = `新彩蛋 ${foundEggs.size}/${EGG_TOTAL}`;
    toast(toastText ? `${toastText}（${tail}）` : tail, 3200);
    if (foundEggs.size === EGG_TOTAL) {
      setTimeout(() => {
        toast('彩蛋全收集！圣诞老人说你今年很乖', 4200);
        if (scene) { scene.fireworks(); scene.rainbowWave(); }
        eggChime(true);
      }, 2400);
    }
  } else if (toastText) {
    toast(toastText);
    eggChime(false);
  }
}
updateEggCounter();

// ---------- easter-egg collection panel ----------
function renderEggPanel() {
  const list = $('eggList');
  list.textContent = '';
  EGG_DEFS.forEach((def) => {
    const got = foundEggs.has(def.key);
    const row = document.createElement('li');
    row.className = 'egg-row' + (got ? ' got' : '');
    row.appendChild(icon(got ? 'sparkle' : 'lock'));
    const body = document.createElement('div');
    const name = document.createElement('b');
    name.textContent = got ? def.name : '还没发现';
    const hint = document.createElement('span');
    hint.textContent = def.hint;
    body.appendChild(name); body.appendChild(hint);
    row.appendChild(body);
    list.appendChild(row);
  });
  $('eggPanelSub').textContent = `已发现 ${foundEggs.size} / ${EGG_TOTAL} 个彩蛋`;
}
function openEggPanel() {
  renderEggPanel();
  $('eggScrim').classList.remove('hidden');
  $('eggPanel').classList.remove('hidden');
  if (music.ctx && !music.muted) music.bell(79, music.ctx.currentTime, 0.1, 0.9);
}
function closeEggPanel() {
  $('eggScrim').classList.add('hidden');
  $('eggPanel').classList.add('hidden');
}
$('eggPill').addEventListener('click', openEggPanel);
$('eggCloseBtn').addEventListener('click', closeEggPanel);
$('eggScrim').addEventListener('click', closeEggPanel);

let toastTimer = null;
const OVERLAY_IDS = ['arrangePanel', 'quizPanel', 'decoratePanel', 'signPanel', 'letterPanel',
  'cabinPanel', 'cabinInside', 'eggPanel', 'cardPopup', 'photoSavePopup'];
function toast(text, ms = 2600) {
  const el = $('toast');
  el.textContent = '';
  const overlayOpen = OVERLAY_IDS.some((id) => {
    const node = $(id);
    return node && !node.classList.contains('hidden');
  });
  el.classList.toggle('toast-top', overlayOpen);
  // leading glyph: pick a fitting line icon, then let renderText swap inline emoji too
  const lead = /信箱|信/.test(text) ? 'mail'
    : /小屋|回家/.test(text) ? 'home'
      : /装饰|挂/.test(text) ? 'tree'
        : /照片/.test(text) ? 'camera'
          : /BGM|八音盒|音乐/.test(text) ? 'music'
            : /烛光/.test(text) ? 'candle'
              : /雪崩|雪/.test(text) ? 'snowflake'
                : /流星|月亮/.test(text) ? 'moon'
                  : /星星|树顶/.test(text) ? 'star'
                    : 'sparkle';
  el.appendChild(icon(lead, 'ic toast-ic'));
  const body = document.createElement('div');
  body.className = 'toast-body';
  const span = document.createElement('span');
  span.className = 'toast-text';
  renderText(span, text); // emoji -> sprite icons, text stays text nodes
  const bar = document.createElement('span');
  bar.className = 'toast-bar';
  bar.style.setProperty('--toast-ms', `${ms}ms`);
  body.appendChild(span); body.appendChild(bar);
  el.appendChild(body);
  el.classList.remove('hidden');
  document.body.classList.add('toasting');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add('hidden');
    document.body.classList.remove('toasting');
  }, ms);
}
// a short rising chime when something is hung on the tree
function hangSound() {
  if (!music.ctx || music.muted) return;
  const t = music.ctx.currentTime;
  [84, 88, 91].forEach((n, i) => music.bell(n, t + i * 0.07, 0.14, 1.1));
}

// The hint is a teaching line, not permanent chrome: it fades after a while
// so the scene keeps the stage. The countdown starts after the hint has
// actually painted, so a slow first frame can never hide it before it is read.
let hintTimer = null, hintSeq = 0;
function showHint(text, ms = 12000) {
  const el = $('hint');
  el.textContent = text;
  el.classList.remove('is-faded');
  clearTimeout(hintTimer);
  const seq = ++hintSeq;
  if (ms > 0) {
    requestAnimationFrame(() => {
      if (seq !== hintSeq) return;
      hintTimer = setTimeout(() => el.classList.add('is-faded'), ms);
    });
  }
}
// Soft UI tick: every choice answers with a sound, never a silent tap.
function uiTick(midi = 81, vel = 0.1) {
  if (music.ctx && !music.muted) music.bell(midi, music.ctx.currentTime, vel, 0.55);
}

// ---------- arrange drawer: themes / quality / snow / music / clean / photo ----------
let arrangeOpen = false;

function applyTheme(id, { instant = false, silent = false } = {}) {
  const theme = themeById(id);
  if (!theme) return null;
  currentTheme = theme;
  try { localStorage.setItem('xtree-theme', theme.id); } catch { /* private mode */ }
  applyThemeUI(theme);
  if (scene) scene.setTheme(theme.id, { instant });
  renderThemeGrid();
  if (!silent) uiTick(83, 0.12);
  return theme.id;
}

function renderThemeGrid() {
  const grid = $('themeGrid');
  if (!grid) return;
  grid.textContent = '';
  THEMES.forEach((theme) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'theme-card' + (theme.id === currentTheme.id ? ' active' : '');
    b.dataset.theme = theme.id;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(theme.id === currentTheme.id));
    b.setAttribute('aria-label', `${theme.name}：${theme.sub}`);
    const thumb = document.createElement('span');
    thumb.className = 'theme-thumb';
    thumb.style.setProperty('--thumb', theme.thumb);
    const name = document.createElement('b');
    name.textContent = theme.name;
    const sub = document.createElement('span');
    sub.className = 'theme-sub';
    sub.textContent = theme.sub;
    b.appendChild(thumb); b.appendChild(name); b.appendChild(sub);
    b.addEventListener('click', () => {
      if (theme.id === currentTheme.id) return;
      applyTheme(theme.id);
    });
    grid.appendChild(b);
  });
}

function setSnowLevel(lv) {
  const v = (lv === 0 || lv === 1 || lv === 2) ? lv : 2;
  snowLevel = v;
  try { localStorage.setItem('xtree-snow', String(v)); } catch { /* ignore */ }
  if (scene) scene.setSnowLevel(v);
  const seg = $('snowSeg');
  if (seg) seg.querySelectorAll('.seg').forEach((x) => x.classList.toggle('active', Number(x.dataset.val) === v));
  return v;
}

function markQuality() {
  const seg = $('qualitySeg');
  if (!seg) return;
  const cur = scene && scene.q ? scene.q.name : null;
  seg.querySelectorAll('.seg').forEach((x) => x.classList.toggle('active', x.dataset.val === cur));
}

function switchQuality(val, { force = false } = {}) {
  if (!val || (!force && scene && scene.q && scene.q.name === val)) return;
  try { localStorage.setItem('xtree-quality', val); } catch { /* ignore */ }
  try { sessionStorage.setItem('xtree-autoenter', '1'); } catch { /* ignore */ }
  uiTick(79, 0.12);
  const url = new URL(location.href);
  url.searchParams.delete('quality');
  setTimeout(() => { location.href = url.toString(); }, 180);
}

function openArrange() {
  if (!entered) return;
  if (mode !== 'browse') closePanels();
  arrangeOpen = true;
  renderThemeGrid();
  markQuality();
  setSnowLevel(snowLevel);
  $('arrangeScrim').classList.remove('hidden');
  $('arrangePanel').classList.remove('hidden');
  updateMusicBtn();
  uiTick(81, 0.1);
}
function closeArrange() {
  if (!arrangeOpen) return;
  arrangeOpen = false;
  $('arrangePanel').classList.add('hidden');
  $('arrangeScrim').classList.add('hidden');
}
function toggleArrange() {
  if (arrangeOpen) closeArrange(); else openArrange();
}

let cleanActive = false;
function enterClean() {
  if (!entered) return;
  if (mode !== 'browse') closePanels();
  closeArrange();
  cleanActive = true;
  document.body.classList.add('clean');
  uiTick(84, 0.08);
}
function exitClean() {
  if (!cleanActive) return;
  cleanActive = false;
  document.body.classList.remove('clean');
  uiTick(76, 0.08);
}
function setClean(on) { if (on) enterClean(); else exitClean(); }

function photoSubtitle() {
  const diff = XMAS - Date.now();
  const days = Math.max(0, Math.floor(diff / 86400000));
  const bits = [];
  if (diff > 0) bits.push(`距圣诞还有 ${days} 天`);
  bits.push(`${ornamentData.size} 个装饰`);
  return bits.join(' · ');
}
function needsPhotoSavePopup() {
  const ua = navigator.userAgent || '';
  const isWeChat = /MicroMessenger/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua) ||
    (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  return isWeChat || isIOS;
}
function openPhotoSavePopup(url) {
  const popup = $('photoSavePopup');
  const img = $('photoSaveImg');
  if (!popup || !img) return;
  img.src = url;
  popup.classList.remove('hidden');
}
function closePhotoSavePopup() {
  const popup = $('photoSavePopup');
  const img = $('photoSaveImg');
  if (popup) popup.classList.add('hidden');
  if (img) img.removeAttribute('src');
}
function savePhoto() {
  if (!scene) return null;
  const url = scene.capturePhoto({ subtitle: photoSubtitle() });
  if (!url) return null;
  const a = document.createElement('a');
  a.href = url;
  a.download = `Anson的圣诞树-${currentTheme.name}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (needsPhotoSavePopup()) openPhotoSavePopup(url);
  toast('照片已保存', 2400);
  if (music.ctx && !music.muted) music.bell(88, music.ctx.currentTime, 0.14, 1.1);
  return url;
}

$('photoSaveClose').addEventListener('click', closePhotoSavePopup);
$('photoSavePopup').addEventListener('click', (e) => {
  if (e.target === $('photoSavePopup')) closePhotoSavePopup();
});

$('arrangeBtn').addEventListener('click', toggleArrange);
$('arrangeCloseBtn').addEventListener('click', closeArrange);
$('arrangeScrim').addEventListener('click', closeArrange);
$('cleanBtn').addEventListener('click', enterClean);
$('cleanExit').addEventListener('click', exitClean);
$('savePhotoBtn').addEventListener('click', savePhoto);
$('musicToggle').addEventListener('click', () => {
  if (!music.playing || (music.ctx && music.ctx.state !== 'running')) {
    if (window.__xtreeUnlockAudio) window.__xtreeUnlockAudio();
    music.setMuted(false);
    music.ensurePlaying().then(updateMusicBtn);
    updateMusicBtn();
    return;
  }
  music.setMuted(!music.muted);
  updateMusicBtn();
  uiTick(76, 0.1);
});
$('qualitySeg').addEventListener('click', (e) => {
  const b = e.target.closest('.seg');
  if (b) switchQuality(b.dataset.val);
});
$('snowSeg').addEventListener('click', (e) => {
  const b = e.target.closest('.seg');
  if (!b) return;
  setSnowLevel(Number(b.dataset.val));
  uiTick(84, 0.08);
});
// ---------- countdown ----------
const XMAS = new Date('2026-12-25T00:00:00+08:00').getTime();function tickCountdown() {
  const el = $('countdown');
  const diff = XMAS - Date.now();
  if (diff <= 0) {
    el.innerHTML = '<b>圣诞快乐！</b>';
    return;
  }
  const d = Math.floor(diff / 86400000);
  const h = Math.floor(diff / 3600000) % 24;
  const m = Math.floor(diff / 60000) % 60;
  const s = Math.floor(diff / 1000) % 60;
  el.innerHTML = `距圣诞还有 <b>${d}</b> 天 <b>${h}</b> 时 <b>${m}</b> 分 <b>${s}</b> 秒`;
}
tickCountdown();
setInterval(tickCountdown, 1000);

// ---------- shared ornaments sync ----------
const ornamentData = new Map();
let knownCount = 0;
let milestoneCelebrated = localStorage.getItem('xtree-milestone') === '1';
let milestoneSeen = false;

async function fetchOrnaments(initial = false) {
  try {
    const res = await fetch('/api/ornaments', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    const seen = new Set();
    data.ornaments.forEach((o) => {
      seen.add(o.id);
      if (!ornamentData.has(o.id)) {
        ornamentData.set(o.id, o);
        if (scene) scene.addOrnament(o, { animate: !initial });
      } else {
        ornamentData.set(o.id, o);
      }
    });
    // removals (admin deleted)
    [...ornamentData.keys()].forEach((id) => {
      if (!seen.has(id)) {
        ornamentData.delete(id);
        if (scene) scene.removeOrnament(id);
      }
    });
    const prev = knownCount;
    knownCount = data.count;
    $('ornamentCount').textContent = String(data.count);
    if (typeof data.letterCount === 'number') {
      $('letterCount').textContent = String(data.letterCount);
    }
    // Easter egg 9: 25-ornament milestone. A tree that is already full when the
    // page opens still celebrates, on the first poll after the visitor enters.
    if (data.count >= 25 && !milestoneCelebrated &&
        document.body.classList.contains('entered') && (prev < 25 || initial || !milestoneSeen)) {
      milestoneSeen = true;
      milestoneCelebrated = true;
      localStorage.setItem('xtree-milestone', '1');
      if (scene) { scene.fireworks(); scene.rainbowWave(); }
      findEgg('milestone25', '第25个装饰达成！整棵树为你们庆祝');
    }
  } catch { /* offline: keep last known state */ }
}
fetchOrnaments(true);
setInterval(() => fetchOrnaments(false), 15000);

// ---------- entry / music ----------
let entered = false;
let musicTapCount = 0, musicTapTimer = null;
let boxUnlocked = localStorage.getItem('xtree-box') === '1';

async function doEnter() {
  if (entered) return;
  entered = true;
  // iOS motion permission for shake egg must fire synchronously inside the tap gesture
  if (typeof DeviceMotionEvent !== 'undefined' &&
      typeof DeviceMotionEvent.requestPermission === 'function') {
    try { Promise.resolve(DeviceMotionEvent.requestPermission()).catch(() => {}); } catch {}
  }
  if (scene) scene.endEntryMode();
  document.body.classList.add('entered');
  $('entry').classList.add('gone');
  setTimeout(() => $('entry').classList.add('hidden'), 800);
  showHint(HINT_BROWSE);
  await music.start('snow');
  updateMusicBtn();
  scheduleSanta(2500);
}
window.__xtreeEnter = doEnter;
// After a quality reload the visitor already tapped "enter": skip the cover.
if (!window.__xtreeEntered && sessionStorage.getItem('xtree-autoenter') === '1') {
  sessionStorage.removeItem('xtree-autoenter');
  window.__xtreeEntered = true;
  document.body.classList.add('entered');
  $('entry').classList.add('gone');
}
if (window.__xtreeEntered) doEnter();
else if (scene) scene.startEntryMode();

function updateMusicBtn() {
  const audible = music.isAudible();
  $('musicBtn').classList.toggle('muted', !audible);
  setIcon($('musicBtn'), audible ? 'music' : 'music-off');
  $('musicBtn').title = audible ? '音乐开着，点一下静音' : '点一下打开音乐';
  $('musicBtn').setAttribute('aria-label', audible ? '静音' : '打开音乐');
  $('trackBtn').textContent = TRACK_NAMES[music.current] || '雪夜柔光';
  const mt = $('musicToggle');
  if (mt) {
    mt.textContent = audible ? '音乐开' : '已静音';
    mt.setAttribute('aria-pressed', String(audible));
  }
}
// Mobile audio safety net: if the entry gesture was lost (module loaded
// late) or iOS/WeChat suspended the context, the next touch anywhere
// resumes/starts BGM. Never overrides an explicit mute.
['pointerdown', 'touchend'].forEach((evt) => {
  window.addEventListener(evt, () => {
    if (!entered || music.muted) return;
    if (!music.isAudible()) {
      if (window.__xtreeUnlockAudio) window.__xtreeUnlockAudio();
      music.ensurePlaying().then(updateMusicBtn);
    }
  }, { passive: true });
});
document.addEventListener('WeixinJSBridgeReady', () => {
  if (entered && !music.muted) music.ensurePlaying().then(updateMusicBtn);
}, false);
$('musicBtn').addEventListener('click', () => {
  // Easter egg 10: tap music button 5x quickly -> unlock music-box track
  musicTapCount++;
  clearTimeout(musicTapTimer);
  musicTapTimer = setTimeout(() => { musicTapCount = 0; }, 1600);
  if (musicTapCount >= 5) {
    musicTapCount = 0;
    if (!boxUnlocked) {
      boxUnlocked = true;
      localStorage.setItem('xtree-box', '1');
      findEgg('musicbox', '解锁隐藏BGM「八音盒」');
    } else {
      toast('八音盒为你而响');
    }
    music.setMuted(false);
    if (window.__xtreeUnlockAudio) window.__xtreeUnlockAudio();
    music.switchTrack('box');
    music.ensurePlaying().then(updateMusicBtn);
    updateMusicBtn();
    return;
  }
  if (!music.playing || (music.ctx && music.ctx.state !== 'running')) {
    // Audio never got going (lost gesture): this tap starts it.
    if (window.__xtreeUnlockAudio) window.__xtreeUnlockAudio();
    music.setMuted(false);
    music.ensurePlaying().then(() => {
      updateMusicBtn();
      if (!music.isAudible()) toast('点一下屏幕任意处，音乐就会响起来');
    });
    updateMusicBtn();
    return;
  }
  music.setMuted(!music.muted);
  updateMusicBtn();
});
$('trackBtn').addEventListener('click', () => {
  const order = boxUnlocked ? ['snow', 'cocoa', 'box'] : ['snow', 'cocoa'];
  const next = order[(order.indexOf(music.current) + 1) % order.length];
  music.setMuted(false);
  if (window.__xtreeUnlockAudio) window.__xtreeUnlockAudio();
  music.switchTrack(next);
  music.ensurePlaying().then(updateMusicBtn);
  updateMusicBtn();
  toast(`BGM：${TRACK_NAMES[next]}`);
});

// ---------- quiz gate ----------
// Score -> highest normalized tree height allowed (mirrors server tiers;
// the server re-checks on submit, this is only for friendly UI).
const TIER_LABELS = { 5: '下层', 6: '中下层', 7: '中层', 8: '中上层', 9: '上层', 10: '树顶附近' };

function loadQuizPass() {
  try {
    const raw = localStorage.getItem('xtree-quiz');
    if (!raw) return null;
    const pass = JSON.parse(raw);
    if (!pass || !pass.token || !pass.expiresAt || pass.expiresAt < Date.now()) {
      localStorage.removeItem('xtree-quiz');
      return null;
    }
    return pass;
  } catch { return null; }
}
let quizPass = loadQuizPass();

let quizState = null; // { questions, idx, answers }

async function openQuiz() {
  mode = 'quiz';
  document.body.classList.remove('decorating');
  if (scene) scene.restoreDecorate();
  $('decoratePanel').classList.add('hidden');
  $('signPanel').classList.add('hidden');
  $('letterPanel').classList.add('hidden');
  $('actionBar').classList.add('hidden');
  $('quizPanel').classList.remove('hidden');
  $('quizResult').classList.add('hidden');
  $('quizBody').classList.remove('hidden');
  $('quizError').classList.add('hidden');
  $('quizQuestion').textContent = '正在出题…';
  $('quizOptions').textContent = '';
  music.setDucked(true);
  try {
    const res = await fetch('/api/quiz', { cache: 'no-store' });
    if (!res.ok) throw new Error('quiz load failed');
    const data = await res.json();
    quizState = { questions: data.questions, idx: 0, answers: {}, passScore: data.passScore };
    renderQuizQuestion();
  } catch {
    $('quizQuestion').textContent = '';
    const err = $('quizError');
    err.textContent = '题目没加载出来，检查一下网络再试。';
    err.classList.remove('hidden');
  }
}

function renderQuizQuestion() {
  const { questions, idx } = quizState;
  const q = questions[idx];
  $('quizProgressText').textContent = `第 ${idx + 1} / ${questions.length} 题`;
  $('quizProgressBar').style.width = `${(idx / questions.length) * 100}%`;
  $('quizQuestion').textContent = q.text;
  const box = $('quizOptions');
  box.textContent = '';
  q.options.forEach((opt) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'quiz-option';
    b.textContent = opt.text;
    b.addEventListener('click', () => {
      box.querySelectorAll('.quiz-option').forEach((x) => x.classList.remove('picked'));
      b.classList.add('picked');
      uiTick(76, 0.12);
      quizState.answers[q.id] = opt.id;
      setTimeout(() => {
        if (quizState.idx < quizState.questions.length - 1) {
          quizState.idx++;
          renderQuizQuestion();
        } else {
          submitQuiz();
        }
      }, 260);
    });
    box.appendChild(b);
  });
}

async function submitQuiz() {
  $('quizProgressBar').style.width = '100%';
  $('quizQuestion').textContent = '正在判卷…';
  $('quizOptions').textContent = '';
  try {
    const res = await fetch('/api/quiz/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId, answers: quizState.answers }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '判卷失败，稍后再试。');
    $('quizBody').classList.add('hidden');
    $('quizResult').classList.remove('hidden');
    $('quizScore').innerHTML = '';
    $('quizScore').appendChild(document.createTextNode(String(data.score)));
    const small = document.createElement('small');
    small.textContent = ` / ${data.total} 题`;
    $('quizScore').appendChild(small);
    const goBtn = $('quizGoBtn');
    if (data.passed) {
      quizPass = {
        token: data.token, score: data.score,
        maxHeight: data.maxHeight, tierLabel: data.tierLabel,
        expiresAt: data.expiresAt,
      };
      localStorage.setItem('xtree-quiz', JSON.stringify(quizPass));
      renderText($('quizResultText'),
        `答对 ${data.score} 题，可挂${data.tierLabel}` +
        (data.score >= 10 ? ' · 就在树顶星星旁' : ''));
      goBtn.classList.remove('hidden');
      if (scene) scene.sparkleAt(0, 0.85, 0.6);
      if (music.ctx && !music.muted) music.chimeGliss(music.ctx.currentTime);
    } else {
      quizPass = loadQuizPass(); // keep any earlier still-valid pass
      $('quizResultText').textContent =
        `答对 ${data.score} 题，还差一点。答对 ${data.passScore} 题以上才能挂装饰，再试一次吧。`;
      goBtn.classList.toggle('hidden', !quizPass);
      if (quizPass) {
        $('quizResultText').textContent += `之前的成绩仍可用：可挂${quizPass.tierLabel}。`;
      }
    }
  } catch (e) {
    $('quizBody').classList.remove('hidden');
    const err = $('quizError');
    err.textContent = e.message || '网络开小差了，检查一下再试。';
    err.classList.remove('hidden');
    renderQuizQuestion();
  }
}
$('quizRetryBtn').addEventListener('click', openQuiz);
$('quizGoBtn').addEventListener('click', () => {
  $('quizPanel').classList.add('hidden');
  music.setDucked(false);
  openDecorate();
});

// ---------- decorate flow ----------
let mode = 'browse'; // browse | quiz | decorate | form | letter
let decorateMode = 'ornament'; // ornament | photo
let selType = 'ball';
let selColor = 'red';
let selPhotoData = null;
let selPhotoBytes = 0;
let placement = null;
const PHOTO_URL_RE = /^\/api\/photos\/[0-9a-f-]{36}\.(jpg|png|webp)$/;

function activeType() { return decorateMode === 'photo' ? 'photo' : selType; }

function dataUrlByteSize(dataUrl) {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return 0;
  const b64 = dataUrl.slice(comma + 1);
  const pad = b64.endsWith('==') ? 2 : (b64.endsWith('=') ? 1 : 0);
  return Math.max(0, Math.floor((b64.length * 3) / 4) - pad);
}

async function decodeImageFile(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      try {
        const bmp = await createImageBitmap(file);
        return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
      } catch { /* fall through to Image */ }
    }
  }
  const url = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('read failed'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('decode failed'));
    el.src = url;
  });
  return { source: img, width: img.naturalWidth || img.width, height: img.naturalHeight || img.height, close: () => {} };
}

async function processPhotoFile(file) {
  const decoded = await decodeImageFile(file);
  try {
    const side = Math.min(decoded.width, decoded.height);
    if (!side || side < 1) throw new Error('invalid image dimensions');
    const sx = (decoded.width - side) / 2;
    const sy = (decoded.height - side) / 2;
    const size = 384;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f4ead4';
    ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(decoded.source, sx, sy, side, side, 0, 0, size, size);
    let dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    let bytes = dataUrlByteSize(dataUrl);
    if (bytes > 160 * 1024) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.68);
      bytes = dataUrlByteSize(dataUrl);
    }
    if (bytes > 250 * 1024) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.55);
      bytes = dataUrlByteSize(dataUrl);
    }
    if (!bytes || bytes > 256 * 1024) throw new Error('compressed image too large');
    return { dataUrl, bytes };
  } finally {
    decoded.close();
  }
}

function syncPhotoPickerUI() {
  const has = !!selPhotoData;
  const img = $('photoPreviewImg');
  const ph = $('photoPreviewIcon');
  const meta = $('photoMeta');
  const btnSpan = $('photoPickBtn').querySelector('span');
  if (has) {
    img.src = selPhotoData;
    img.classList.remove('hidden');
    ph.classList.add('hidden');
    btnSpan.textContent = '换一张';
    meta.textContent = `已就绪 · ${Math.max(1, Math.round(selPhotoBytes / 1024))} KB`;
  } else {
    img.removeAttribute('src');
    img.classList.add('hidden');
    ph.classList.remove('hidden');
    btnSpan.textContent = '选择相片';
    meta.textContent = '1:1 · 自动裁切压缩';
  }
}

function setDecorateMode(next) {
  decorateMode = next === 'photo' ? 'photo' : 'ornament';
  const seg = $('decorateModeSeg');
  if (seg) {
    seg.querySelectorAll('.seg').forEach((b) => {
      const on = b.dataset.val === decorateMode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', String(on));
    });
  }
  const isPhoto = decorateMode === 'photo';
  $('ornamentTypes').classList.toggle('hidden', isPhoto);
  $('photoPickerBox').classList.toggle('hidden', !isPhoto);
  $('ornamentColors').setAttribute('aria-label', isPhoto ? '相框颜色' : '装饰颜色');
  syncPhotoPickerUI();
  refreshPreview();
  updatePlaceUI();
}

function resetPhotoSelection() {
  selPhotoData = null;
  selPhotoBytes = 0;
  const input = $('photoFileInput');
  if (input) input.value = '';
  syncPhotoPickerUI();
}

function buildChips() {
  const typeRow = $('ornamentTypes');
  ORNAMENT_TYPES.forEach((t) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (t.key === selType ? ' active' : '');
    b.appendChild(icon(t.key)); // sprite symbol, same name as the ornament type
    b.appendChild(document.createTextNode(t.label));
    b.setAttribute('aria-pressed', String(t.key === selType));
    b.addEventListener('click', () => {
      selType = t.key;
      typeRow.querySelectorAll('.chip').forEach((c) => {
        c.classList.remove('active'); c.setAttribute('aria-pressed', 'false');
      });
      b.classList.add('active');
      b.setAttribute('aria-pressed', 'true');
      b.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
      uiTick(79, 0.1);
      refreshPreview();
    });
    typeRow.appendChild(b);
  });
  const colorRow = $('ornamentColors');
  ORNAMENT_COLORS.forEach((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (c.key === selColor ? ' active' : '');
    b.setAttribute('aria-label', c.label);
    b.setAttribute('aria-pressed', String(c.key === selColor));
    const sw = document.createElement('span');
    sw.className = 'swatch'; sw.style.background = c.css;
    b.appendChild(sw);
    b.appendChild(document.createTextNode(c.label));
    b.addEventListener('click', () => {
      selColor = c.key;
      colorRow.querySelectorAll('.chip').forEach((x) => {
        x.classList.remove('active'); x.setAttribute('aria-pressed', 'false');
      });
      b.classList.add('active');
      b.setAttribute('aria-pressed', 'true');
      b.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
      uiTick(84, 0.09);
      refreshPreview();
    });
    colorRow.appendChild(b);
  });
}
buildChips();

function refreshPreview() {
  if (!scene || !placement) return;
  if (decorateMode === 'photo') {
    scene.setPreview('photo', selColor, placement.theta, placement.height, placement.radius, {
      photoUrl: selPhotoData || null,
    });
  } else {
    scene.setPreview(selType, selColor, placement.theta, placement.height, placement.radius);
  }
}
// Preselect a free spot facing the camera, so "就挂这里" works the moment the
// panel opens. The user can still tap anywhere on the tree to move it.
function preselectSpot() {
  const maxH = quizPass ? Math.min(0.95, quizPass.maxHeight) : 0.9;
  const az = scene ? scene.orbit.azimuth : 0.5;
  const facing = (((Math.PI / 2 - az) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const taken = [...ornamentData.values()];
  // Portrait decorate framing keeps the full topper + upper tree above the sheet,
  // so keep the auto pick inside that visible band (tier 5 maxH is 0.30).
  const portrait = window.innerWidth < 760 && window.innerHeight > window.innerWidth;
  const lo = portrait ? Math.min(0.30, Math.max(0.14, maxH - 0.01)) : 0.14;
  let fallback = null;
  for (let i = 0; i < 16; i++) {
    const theta = (facing + (Math.random() - 0.5) * 1.5 + Math.PI * 2) % (Math.PI * 2);
    const height = Math.max(lo, Math.min(maxH, lo + Math.random() * (maxH - lo)));
    const spot = { theta, height, radius: 1.06 };
    if (!fallback) fallback = spot;
    const crowded = taken.some((o) => {
      if (typeof o.height !== 'number' || typeof o.theta !== 'number') return false;
      const dTheta = Math.abs(((o.theta - theta + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      return dTheta * 1.1 + Math.abs(o.height - height) * 3.2 < 0.3;
    });
    if (!crowded) return spot;
  }
  return fallback;
}
function updateTierLine() {
  const el = $('tierLine');
  el.textContent = '';
  if (!quizPass) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.appendChild(icon('medal', 'ic ic-inline'));
  const text = document.createElement('span');
  text.className = 'tier-text';
  text.textContent = `答对 ${quizPass.score} 题 · 可挂${quizPass.tierLabel}`;
  el.appendChild(text);
  if (quizPass.score < 10) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = '重答冲更高';
    b.addEventListener('click', openQuiz);
    el.appendChild(b);
  }
}
function openDecorate() {
  uiTick(84, 0.1);
  quizPass = loadQuizPass();
  if (!quizPass) { openQuiz(); return; }
  mode = 'decorate';
  placement = preselectSpot();
  document.body.classList.add('decorating');
  if (scene) { scene.autoRotate = false; scene.frameDecorate(); }
  $('quizPanel').classList.add('hidden');
  $('letterPanel').classList.add('hidden');
  $('decoratePanel').classList.remove('hidden');
  $('actionBar').classList.add('hidden');
  updateTierLine();
  refreshPreview();
  updatePlaceUI();
}
function closePanels() {
  mode = 'browse';
  blurTyping();
  placement = null;
  document.body.classList.remove('decorating');
  if (scene) { scene.clearPreview(); scene.restoreDecorate(); }
  closeEggPanel();
  closeArrange();
  $('decoratePanel').classList.add('hidden');
  $('signPanel').classList.add('hidden');
  $('quizPanel').classList.add('hidden');
  $('letterPanel').classList.add('hidden');
  $('cabinPanel').classList.add('hidden');
  $('cabinInside').classList.add('hidden');
  if (scene) scene.restoreOrbit();
  $('actionBar').classList.remove('hidden');
  showHint(HINT_BROWSE);
  music.setDucked(false);
  scheduleAutoRotateResume();
  uiTick(76, 0.08);
}
function updatePlaceUI() {
  const btn = $('confirmPlaceBtn');
  const hint = $('placeHint');
  if (!placement) {
    btn.disabled = true;
    hint.textContent = '点树选择位置';
    hint.classList.remove('ready');
  } else if (decorateMode === 'photo' && !selPhotoData) {
    btn.disabled = true;
    hint.textContent = '先选一张相片，再挂到树上';
    hint.classList.remove('ready');
  } else {
    btn.disabled = false;
    hint.textContent = '已选好位置 · 点树可调整';
    hint.classList.add('ready');
  }
}
$('decorateBtn').addEventListener('click', openDecorate);
$('cancelPlaceBtn').addEventListener('click', closePanels);
$('confirmPlaceBtn').addEventListener('click', () => {
  if (!placement) return;
  if (decorateMode === 'photo' && !selPhotoData) {
    toast('先选一张相片吧');
    return;
  }
  mode = 'form';
  $('decoratePanel').classList.add('hidden');
  $('signPanel').classList.remove('hidden');
  $('formError').classList.add('hidden');
  music.setDucked(true);
});
$('decorateModeSeg').querySelectorAll('.seg').forEach((b) => {
  b.addEventListener('click', () => {
    setDecorateMode(b.dataset.val);
    uiTick(82, 0.09);
  });
});
$('photoPickBtn').addEventListener('click', () => {
  uiTick(80, 0.08);
  $('photoFileInput').click();
});
$('photoFileInput').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const meta = $('photoMeta');
  meta.textContent = '正在处理相片…';
  try {
    const out = await processPhotoFile(file);
    selPhotoData = out.dataUrl;
    selPhotoBytes = out.bytes;
    syncPhotoPickerUI();
    refreshPreview();
    updatePlaceUI();
    uiTick(86, 0.11);
  } catch {
    syncPhotoPickerUI();
    toast('这张图片没法读取，换一张 JPG/PNG 试试');
  }
});
$('backPlaceBtn').addEventListener('click', () => {
  mode = 'decorate';
  document.body.classList.add('decorating');
  if (scene) scene.frameDecorate();
  $('signPanel').classList.add('hidden');
  $('decoratePanel').classList.remove('hidden');
  music.setDucked(false);
});
document.querySelectorAll('[data-close]').forEach((b) => {
  b.addEventListener('click', closePanels);
});

// segmented toggles
function segValue(id) {
  const active = $(id).querySelector('.seg.active');
  return active ? active.dataset.val : null;
}
function wireSegmented(id, onChange) {
  $(id).querySelectorAll('.seg').forEach((b) => {
    b.addEventListener('click', () => {
      $(id).querySelectorAll('.seg').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      onChange(b.dataset.val);
    });
  });
}
wireSegmented('identitySeg', (v) => {
  $('nameField').classList.toggle('hidden', v !== 'realname');
});
wireSegmented('letterIdentitySeg', (v) => {
  $('letterNameField').classList.toggle('hidden', v !== 'realname');
});

// Easter egg 8: keyword letters (client-side only, checked on the
// author's own device before the letter is posted)
const KEYWORD_EGGS = [
  { words: ['增肌', '肌肉', '蛋白'], msg: '💪 祝你增肌成功，蛋白管够！', fx: 'gold' },
  { words: ['考试', '期末', '高分', '上岸'], msg: '📚 考的都会，蒙的全对！', fx: 'fire' },
  { words: ['发财', '暴富', '有钱'], msg: '🧧 金币雨来啦，财运亨通！', fx: 'gold' },
  { words: ['健康', '平安'], msg: '🍎 平安健康，比什么都重要', fx: 'snow' },
  { words: ['rosé', 'rose', '朴彩英'], msg: '🌹 愿她的歌声陪你过圣诞', fx: 'gold' },
  { words: ['林俊杰', 'jj'], msg: '🎤 愿你抢到心仪的演唱会票', fx: 'fire' },
  { words: ['汤令山', 'gareth'], msg: '🎶 红馆见！', fx: 'fire' },
  { words: ['漫威', '复联', 'marvel'], msg: '🦸 英雄集结，圣诞快乐！', fx: 'fire' },
];
function keywordEgg(text) {
  if (!scene) return;
  const lower = text.toLowerCase();
  const hit = KEYWORD_EGGS.find((k) => k.words.some((w) => lower.includes(w)));
  if (!hit) return;
  setTimeout(() => {
    if (hit.fx === 'gold') scene.goldenRain();
    else if (hit.fx === 'fire') scene.fireworks();
    else scene.snowAvalanche();
    findEgg('keyword', hit.msg);
  }, 650);
}

$('submitBtn').addEventListener('click', async () => {
  const errEl = $('formError');
  const showErr = (t) => { errEl.textContent = t; errEl.classList.remove('hidden'); };
  errEl.classList.add('hidden');
  if (!placement) return showErr('先把装饰挂到树上吧。');
  quizPass = loadQuizPass();
  if (!quizPass) {
    showErr('答题成绩过期啦，重新答一次吧。');
    setTimeout(openQuiz, 900);
    return;
  }
  const anonymous = segValue('identitySeg') !== 'realname';
  const name = anonymous ? null : $('nameInput').value.trim();
  if (!anonymous && !name) return showErr('实名的话，请填一下名字。');

  const chosenType = activeType();
  if (chosenType === 'photo' && !selPhotoData) {
    return showErr('请先选择一张相片。');
  }
  const payload = {
    type: chosenType, color: selColor,
    theta: placement.theta, height: placement.height, radius: placement.radius,
    anonymous, name, deviceId, quizToken: quizPass.token,
  };
  if (chosenType === 'photo') payload.photoData = selPhotoData;

  const btn = $('submitBtn');
  btn.disabled = true; btn.textContent = '正在挂上…';
  try {
    const res = await fetch('/api/ornaments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (data.code === 'quiz_required') {
        localStorage.removeItem('xtree-quiz');
        quizPass = null;
        showErr(data.error || '先答题才能装饰哦。');
        setTimeout(openQuiz, 900);
        return;
      }
      showErr(data.error || '挂失败了，稍后再试。');
      return;
    }
    const o = data.ornament;
    ornamentData.set(o.id, o);
    if (scene) {
      scene.clearPreview();
      scene.addOrnament(o, { animate: true });
      scene.sparkleAt(o.theta, o.height, o.radius);
      if (scene.pulseLights) scene.pulseLights(); // a wave of fairy lights runs up the tree
    }
    hangSound();
    knownCount = data.count;
    $('ornamentCount').textContent = String(data.count);
    if (music.ctx) music.chimeGliss(music.ctx.currentTime);
    if (chosenType === 'photo') {
      resetPhotoSelection();
      setDecorateMode('ornament');
      toast('相框挂上啦！点它可看大图');
    } else {
      toast('挂上啦！去信箱写句话吧');
    }
    closePanels();
    fetchOrnaments(false);
  } catch {
    showErr('网络开小差了，检查一下再试。');
  } finally {
    btn.disabled = false; btn.textContent = '挂上圣诞树';
  }
});

// ---------- mailbox letters ----------
function openLetter() {
  uiTick(84, 0.1);
  mode = 'letter';
  document.body.classList.remove('decorating');
  if (scene) scene.restoreDecorate();
  $('decoratePanel').classList.add('hidden');
  $('signPanel').classList.add('hidden');
  $('quizPanel').classList.add('hidden');
  $('actionBar').classList.add('hidden');
  $('letterPanel').classList.remove('hidden');
  $('letterError').classList.add('hidden');
  music.setDucked(true);
  setTimeout(() => {
    if (mode === 'letter' && !$('letterPanel').classList.contains('hidden')) {
      $('letterInput').focus({ preventScroll: true });
    }
  }, 350);
}
$('letterBtn').addEventListener('click', openLetter);
$('letterCancelBtn').addEventListener('click', closePanels);
$('letterInput').addEventListener('input', (e) => {
  $('letterCharCount').textContent = `${e.target.value.length}/500`;
});

$('letterSubmitBtn').addEventListener('click', async () => {
  const errEl = $('letterError');
  const showErr = (t) => { errEl.textContent = t; errEl.classList.remove('hidden'); };
  errEl.classList.add('hidden');
  const text = $('letterInput').value.trim();
  if (!text) return showErr('写点什么再寄出吧。');
  const anonymous = segValue('letterIdentitySeg') !== 'realname';
  const name = anonymous ? null : $('letterNameInput').value.trim();
  if (!anonymous && !name) return showErr('实名的话，请填一下名字。');

  const btn = $('letterSubmitBtn');
  btn.disabled = true; btn.textContent = '正在投递…';
  try {
    const res = await fetch('/api/letters', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, anonymous, name, deviceId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showErr(data.error || '寄失败了，稍后再试。');
      return;
    }
    if (typeof data.count === 'number') {
      $('letterCount').textContent = String(data.count);
    }
    if (scene) scene.mailboxCelebrate();
    if (music.ctx && !music.muted) music.bell(86, music.ctx.currentTime, 0.16, 1.2);
    toast('信已投进信箱，只有树主人能看到');
    keywordEgg(text);
    $('letterInput').value = '';
    $('letterCharCount').textContent = '0/500';
    closePanels();
    fetchOrnaments(false);
  } catch {
    showErr('网络开小差了，检查一下再试。');
  } finally {
    btn.disabled = false; btn.textContent = '投进信箱';
  }
});

// ---------- cabin (owner enters with password to read letters) ----------
function cabinDotsSync() {
  const n = $('cabinPinInput').value.length;
  [...$('cabinDots').children].forEach((d, i) => d.classList.toggle('filled', i < n));
  $('cabinDots').setAttribute('aria-label', `六位数密码，已输入 ${n} / 6 位`);
}
let cabinOpenTimer = null;
function openCabin() {
  uiTick(84, 0.1);
  mode = 'cabin';
  blurTyping();
  document.body.classList.remove('decorating');
  if (scene) scene.restoreDecorate();
  $('decoratePanel').classList.add('hidden');
  $('signPanel').classList.add('hidden');
  $('quizPanel').classList.add('hidden');
  $('letterPanel').classList.add('hidden');
  $('cabinInside').classList.add('hidden');
  $('actionBar').classList.add('hidden');
  $('cabinError').classList.add('hidden');
  $('cabinPinInput').value = '';
  cabinDotsSync();
  if (scene) scene.focusCabin();
  music.setDucked(true);
  clearTimeout(cabinOpenTimer);
  cabinOpenTimer = setTimeout(() => {
    if (mode === 'cabin') $('cabinPanel').classList.remove('hidden');
  }, 420); // let the camera push in first
}
function closeCabin() {
  clearTimeout(cabinOpenTimer);
  $('cabinPinInput').value = '';
  cabinDotsSync();
  closePanels(); // hides cabin panels, restores orbit + action bar
}
$('cabinBtn').addEventListener('click', openCabin);
$('cabinCloseBtn').addEventListener('click', closeCabin);
$('cabinCancelBtn').addEventListener('click', closeCabin);
$('cabinLeaveBtn').addEventListener('click', closeCabin);
$('cabinLeaveBtn2').addEventListener('click', closeCabin);
$('cabinInside').addEventListener('click', (e) => {
  if (e.target === $('cabinInside')) closeCabin();
});

function formatLetterTime(iso) {
  return beijingTime(iso); // always Beijing time, wherever the phone is
}
function renderCabinLetters(letters) {
  const box = $('cabinLetters');
  box.textContent = '';
  const sorted = letters.slice().sort((a, b) =>
    String(b.createdAt).localeCompare(String(a.createdAt)));
  $('cabinInsideSub').textContent = sorted.length
    ? `壁炉边收着 ${sorted.length} 封信`
    : '壁炉烧得正暖';
  if (!sorted.length) {
    const empty = document.createElement('div');
    empty.className = 'cabin-empty';
    empty.textContent = '桌上还没有信，把链接发给朋友吧';
    box.appendChild(empty);
    return;
  }
  sorted.forEach((l) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'envelope';
    const top = document.createElement('div');
    top.className = 'envelope-top';
    const from = document.createElement('span');
    from.className = 'envelope-from';
    from.appendChild(icon('mail'));
    from.appendChild(document.createTextNode(l.anonymous || !l.name ? '一位神秘朋友' : l.name));
    const time = document.createElement('span');
    time.className = 'envelope-time';
    time.textContent = formatLetterTime(l.createdAt);
    top.appendChild(from); top.appendChild(time);
    const preview = document.createElement('div');
    preview.className = 'envelope-preview';
    preview.textContent = l.text; // textContent = XSS-safe
    const hint = document.createElement('div');
    hint.className = 'envelope-hint';
    hint.textContent = '点开读信';
    card.appendChild(top); card.appendChild(preview); card.appendChild(hint);
    card.addEventListener('click', () => {
      const open = card.classList.toggle('open');
      hint.textContent = open ? '点一下收起' : '点开读信';
      if (open && music.ctx && !music.muted) music.bell(88, music.ctx.currentTime, 0.1, 0.9);
    });
    box.appendChild(card);
  });
}

let cabinSubmitting = false;
async function submitCabinPin() {
  if (cabinSubmitting) return;
  const pin = $('cabinPinInput').value;
  const errEl = $('cabinError');
  if (pin.length !== 6) {
    errEl.textContent = '密码是六位数哦。';
    errEl.classList.remove('hidden');
    return;
  }
  cabinSubmitting = true;
  const btn = $('cabinEnterBtn');
  btn.disabled = true; btn.textContent = '正在开门…';
  try {
    const res = await fetch('/api/cabin/letters', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: pin }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      errEl.textContent = data.error || '门没打开，稍后再试。';
      errEl.classList.remove('hidden');
      const panel = $('cabinPanel');
      panel.classList.remove('shake'); void panel.offsetWidth; panel.classList.add('shake');
      if (navigator.vibrate) navigator.vibrate([60, 40, 60]);
      $('cabinPinInput').value = '';
      cabinDotsSync();
      return;
    }
    errEl.classList.add('hidden');
    $('cabinPinInput').value = '';
    cabinDotsSync();
    $('cabinPanel').classList.add('hidden');
    renderCabinLetters(data.letters || []);
    $('cabinInside').classList.remove('hidden');
    if (music.ctx && !music.muted) music.chimeGliss(music.ctx.currentTime);
    toast('欢迎回家');
  } catch {
    errEl.textContent = '网络开小差了，检查一下再试。';
    errEl.classList.remove('hidden');
  } finally {
    cabinSubmitting = false;
    btn.disabled = false; btn.textContent = '开门进屋';
  }
}
function applyCabinKey(key) {
  const input = $('cabinPinInput');
  let v = input.value;
  if (key === 'clear') v = '';
  else if (key === 'back') v = v.slice(0, -1);
  else if (/^\d$/.test(key)) {
    if (v.length >= 6) return false;
    v += key;
  } else return false;
  input.value = v;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}
$('cabinEnterBtn').addEventListener('click', submitCabinPin);
$('cabinPinInput').addEventListener('input', (e) => {
  e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
  cabinDotsSync();
  $('cabinError').classList.add('hidden');
  if (e.target.value.length === 6) setTimeout(submitCabinPin, 180);
});
// On-screen keypad and hardware keyboard both go through applyCabinKey.
// The hidden input is readonly/inputmode=none and never focused, so phones
// never raise a system IME next to the on-screen keypad.
$('cabinKeypad').addEventListener('click', (e) => {
  const btn = e.target.closest('.key');
  if (!btn) return;
  if (!applyCabinKey(btn.dataset.key)) return;
  if (navigator.vibrate) navigator.vibrate(12);
});
$('cabinDots').addEventListener('click', () => {
  // Focus a plain container, never the input: a div cannot summon an IME.
  const dots = $('cabinDots');
  if (document.activeElement !== dots) dots.focus({ preventScroll: true });
});
document.addEventListener('keydown', (e) => {
  const panel = $('cabinPanel');
  if (!panel || panel.classList.contains('hidden')) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const key = e.key;
  if (/^\d$/.test(key)) {
    if (applyCabinKey(key)) {
      e.preventDefault();
      if (navigator.vibrate) navigator.vibrate(12);
    }
    return;
  }
  if (key === 'Backspace' || key === 'Delete') {
    e.preventDefault();
    if (applyCabinKey(key === 'Delete' ? 'clear' : 'back') && navigator.vibrate) navigator.vibrate(12);
    return;
  }
  if (key === 'Enter') {
    // Let a focused keypad/action button activate normally on Enter.
    if (e.target && e.target.closest && e.target.closest('#cabinPanel button')) return;
    e.preventDefault();
    submitCabinPin();
    return;
  }
  if (key === 'Escape') {
    e.preventDefault();
    closeCabin();
  }
});

// ---------- ornament card ----------
function showCard(iconName, text, author, badge, meta, photoUrl = null) {
  const safePhoto = typeof photoUrl === 'string' && PHOTO_URL_RE.test(photoUrl) ? photoUrl : null;
  const cardEl = $('cardPopup').querySelector('.card');
  const ornEl = $('cardOrnament');
  const photoWrap = $('cardPhotoWrap');
  const photoImg = $('cardPhoto');
  if (safePhoto) {
    ornEl.classList.add('hidden');
    photoImg.src = safePhoto;
    photoWrap.classList.remove('hidden');
    cardEl.classList.add('card-photo-mode');
  } else {
    photoWrap.classList.add('hidden');
    photoImg.removeAttribute('src');
    ornEl.classList.remove('hidden');
    cardEl.classList.remove('card-photo-mode');
    setIcon(ornEl, iconName);
  }
  $('cardText').textContent = text;       // textContent = XSS-safe
  $('cardAuthor').textContent = author;
  const badgeEl = $('cardBadge');
  if (badge) {
    renderText(badgeEl, badge);
    badgeEl.classList.remove('hidden');
  } else {
    badgeEl.classList.add('hidden');
  }
  const metaEl = $('cardMeta');
  if (meta) {
    metaEl.textContent = meta;
    metaEl.classList.remove('hidden');
  } else {
    metaEl.classList.add('hidden');
  }
  $('cardPopup').classList.remove('hidden');
}
function beijingTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(d);
  return parts.replace(/\//g, '月').replace(' ', '日 ');
}
$('cardClose').addEventListener('click', () => $('cardPopup').classList.add('hidden'));
$('cardPopup').addEventListener('click', (e) => {
  if (e.target === $('cardPopup')) $('cardPopup').classList.add('hidden');
});
function openOrnamentCard(id) {
  const o = ornamentData.get(id);
  if (!o) return;
  const who = o.anonymous || !o.name ? '一位神秘朋友' : o.name;
  const isPhoto = o.type === 'photo';
  const typeLabel = isPhoto ? '相框' : ((ORNAMENT_TYPES.find((t) => t.key === o.type) || {}).label || '装饰');
  const colorLabel = (ORNAMENT_COLORS.find((c) => c.key === o.color) || {}).label || '';
  const when = beijingTime(o.createdAt);
  const meta = `${colorLabel}${typeLabel}` + (when ? ` · ${when} 挂上` : '');
  const typeIcon = isPhoto ? 'photo' : (ORNAMENT_TYPES.some((t) => t.key === o.type) ? o.type : 'ball');
  const photoUrl = isPhoto ? o.photoUrl : null;
  if (o.system) {
    showCard(typeIcon, o.blessing || '圣诞快乐！',
      '— 圣诞老人', '🎅 圣诞老人挂的', meta, photoUrl);
  } else if (typeof o.score === 'number') {
    showCard(typeIcon, isPhoto ? `这张相片是 ${who} 挂的` : `这个装饰是 ${who} 挂的`,
      `挂在${TIER_LABELS[o.score] || '树上'} · 想说的话在信箱里`,
      `🏅 ${who} · 答对 ${o.score} 题`, meta, photoUrl);
  } else {
    showCard(typeIcon, isPhoto ? `这张相片是 ${who} 挂的` : `这个装饰是 ${who} 挂的`, '圣诞快乐！',
      `✨ ${who} 挂的`, meta, photoUrl);
  }
  if (music.ctx && !music.muted) music.bell(86, music.ctx.currentTime, 0.12, 1.0);
}

// ---------- mascot ----------
const MASCOT_LINES = [
  '圣诞快乐！答对 5 道以上才能挂装饰，分数越高挂得越高哦',
  '答得越好，装饰挂得越高，满分到树顶！',
  '树旁的红色信箱，点它可以写信',
  '信只有主人能看到，放心写',
  '摇一摇手机试试？',
  '树顶的星星，点它五下看看',
  '月亮今晚好亮，点一下试试',
  '长按圣诞树，有烛光哦',
  '连点左上标题 5 次或敲 merry 会下金币雨',
  '把树转快一点，会有惊喜',
];
let mascotIdx = 0, bubbleTimer = null;
$('mascot').addEventListener('click', () => {
  const m = $('mascot');
  m.classList.remove('hop'); void m.offsetWidth; m.classList.add('hop');
  const bubble = $('mascotBubble');
  bubble.textContent = MASCOT_LINES[mascotIdx % MASCOT_LINES.length];
  mascotIdx++;
  bubble.classList.remove('hidden');
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => bubble.classList.add('hidden'), 3200);
  if (music.ctx && !music.muted) music.bell(88, music.ctx.currentTime, 0.16, 1.1);
});

// ---------- pointer interaction ----------
const canvas = $('scene');
const pointers = new Map();
let downInfo = null;
let pinchDist = 0;
let lastMoveAt = 0, azVel = 0, polVel = 0;
const fling = { t0: 0, t1: 0, az: 0, pol: 0 };
let autoResumeTimer = null;
let starTaps = 0, starTapTimer = null;
let moonTapAt = 0;
let signTaps = 0, signTapTimer = null;
let lastSkyTapAt = 0;

function scheduleAutoRotateResume() {
  clearTimeout(autoResumeTimer);
  autoResumeTimer = setTimeout(() => {
    if (scene && mode === 'browse') scene.autoRotate = true;
  }, 6000);
}
function ndc(e) {
  return {
    x: (e.clientX / window.innerWidth) * 2 - 1,
    y: -(e.clientY / window.innerHeight) * 2 + 1,
  };
}

canvas.addEventListener('pointerdown', (e) => {
  try { canvas.setPointerCapture(e.pointerId); } catch { /* some in-app browsers throw */ }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
  }
  // `at` = when the browser handed us the press. Comparing the release event's
  // timestamp against it measures the real hold, not time spent queued behind a
  // long frame (which would otherwise turn a quick tap into a 720ms hold).
  downInfo = { x: e.clientX, y: e.clientY, at: performance.now(), moved: 0 };
  lastMoveAt = 0;
  if (scene) scene.autoRotate = false;
  clearTimeout(autoResumeTimer);
});

canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId) || !scene) return;
  const prev = pointers.get(e.pointerId);
  const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (downInfo) downInfo.moved += Math.abs(dx) + Math.abs(dy);
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchDist > 0) scene.zoomBy(pinchDist / d);
    pinchDist = d;
    checkZoomEgg();
    return;
  }
  if (downInfo && downInfo.moved > 6) {
    const dAz = -dx * 0.0052;
    const dPol = -dy * 0.0022;
    scene.rotateBy(dAz, dPol);
    // Fling speed is distance over time inside a short window, not a per-event
    // average: browsers coalesce pointer moves, so event count means nothing.
    const now = performance.now();
    if (!lastMoveAt) { fling.t0 = now; fling.az = 0; fling.pol = 0; }
    else if (now - lastMoveAt > 140) { fling.t0 = lastMoveAt; fling.az = 0; fling.pol = 0; }
    fling.az += dAz; fling.pol += dPol; fling.t1 = now;
    lastMoveAt = now;
  }
});

function endPointer(e) {
  const wasDown = downInfo;
  pointers.delete(e.pointerId);
  if (pointers.size > 0) return;
  downInfo = null;
  scheduleAutoRotateResume();
  if (!scene || !entered) return;

  const moved = wasDown ? wasDown.moved : 999;
  // Easter egg 7: long-press -> candlelight mode. The release event timestamp
  // minus the press-handled time measures the real hold; a frame that blocks
  // after pointerdown/cdp round-trips no longer stretches a quick tap into one.
  let held = wasDown ? e.timeStamp - wasDown.at : 0;
  if (wasDown && e.timeStamp > 1e12) held = performance.now() - wasDown.at; // legacy epoch timestamps
  if (e.type !== 'pointercancel' && wasDown && moved < 12 && held >= 720 && mode === 'browse') {
    scene.setCandleMode(!scene.candleMode);
    findEgg('candle', scene.candleMode ? '烛光模式，晚安雪夜' : '灯光恢复啦');
    if (navigator.vibrate) navigator.vibrate(30);
    return;
  }
  // fling / fast spin (Easter egg 6); the vertical fling eases out the same way
  if (moved > 30 && lastMoveAt) {
    const span = Math.max(16, fling.t1 - fling.t0);
    azVel = (fling.az / span) * 1000;
    polVel = (fling.pol / span) * 1000;
    if (Math.abs(azVel) > 0.6) {
      scene.spinVel = azVel;
      if (Math.abs(azVel) > 2.7) {
        scene.snowAvalanche();
        findEgg('fastspin', '转太快啦，雪都飞起来了！');
      }
    }
    if (Math.abs(polVel) > 0.25) scene.polVel = polVel;
  }
  azVel = 0; polVel = 0; lastMoveAt = 0; fling.az = 0; fling.pol = 0;
  if (moved > 18) return; // drag, not tap. No duration cap: input timestamps stretch badly on janky phones; long-press is handled separately.

  const { x, y } = ndc(e);
  const hit = scene.pick(x, y);
  if (mode === 'decorate') {
    if (hit.kind === 'tree') {
      quizPass = loadQuizPass();
      if (quizPass && hit.height > quizPass.maxHeight + 0.001) {
        toast(`你答对了 ${quizPass.score} 题，可以挂到${quizPass.tierLabel}。想挂更高，再答一次冲高分吧！`, 3400);
        return;
      }
      placement = { theta: hit.theta, height: hit.height, radius: hit.radius };
      refreshPreview();
      updatePlaceUI();
      if (music.ctx && !music.muted) music.bell(84, music.ctx.currentTime, 0.12, 0.9);
    } else if (hit.kind === 'ornament') {
      toast('那里已经有装饰啦，换个位置试试');
    } else if (hit.kind === 'mailbox') {
      toast('这是信箱，先把装饰挂好，再来写信吧');
    } else if (hit.kind === 'cabin') {
      toast('这是Anson的小屋，先把装饰挂好吧');
    }
    return;
  }
  if (mode !== 'browse') return;
  switch (hit.kind) {
    case 'ornament':
      openOrnamentCard(hit.id);
      break;
    case 'mailbox':
      openLetter();
      break;
    case 'cabin':
      openCabin();
      break;
    case 'star': {
      // Easter egg 1: tap star 5x
      starTaps++;
      clearTimeout(starTapTimer);
      starTapTimer = setTimeout(() => { starTaps = 0; }, 2200);
      scene.sparkleAt(0, 1.02, 0.3);
      if (music.ctx && !music.muted) music.bell(79 + starTaps * 2, music.ctx.currentTime, 0.18, 1.3);
      if (starTaps >= 5) {
        starTaps = 0;
        scene.sparkleAt(0, 1.02, 0.3);
        scene.fireworks();
        scene.rainbowWave();
        if (scene.pulseLights) scene.pulseLights();
        findEgg('star5', '树顶星星被你点亮啦！');
      }
      break;
    }
    case 'moon': {
      // Easter egg 4: shooting star; tap moon again while it flies -> Santa blessing
      const now = Date.now();
      if (scene.shooting && now - moonTapAt < 2600) {
        showCard('santa', '愿你许下的愿望，都在圣诞夜悄悄实现。', '— 圣诞老人');
        findEgg('moon', '流星听见你的愿望啦');
      } else {
        scene.shootingStar({ fromMoon: true });
        if (music.ctx && !music.muted) {
          const t = music.ctx.currentTime;
          [96, 91, 88, 84].forEach((n, i) => music.bell(n, t + i * 0.065, 0.14, 1.35));
        }
        findEgg('moon', '有流星！再点一下月亮试试');
      }
      moonTapAt = now;
      break;
    }
    case 'santa': {
      // Easter egg 5: tap Santa crossing the moon
      showCard('santa', '被你抓到啦！今晚的礼物有你一份，圣诞快乐！', '— 赶路的圣诞老人');
      scene.goldenRain();
      findEgg('santa', '抓到圣诞老人啦！');
      break;
    }
    case 'mascot':
      // 3D plush bear: wave + same blessing bubble as the DOM mascot
      scene.characterWave();
      $('mascot').click();
      break;
    case 'snowman':
      // purely visual egg: the snowman twirls with a little hop
      if (scene.spinSnowman) scene.spinSnowman();
      if (music.ctx && !music.muted) music.bell(76, music.ctx.currentTime, 0.12, 0.9);
      break;
    case 'gift':
      // purely visual egg: tapped gift box hops under the tree
      if (scene.hopGift) scene.hopGift(hit.index);
      if (music.ctx && !music.muted) music.bell(81, music.ctx.currentTime, 0.12, 0.8);
      break;
    case 'streetlamp': {
      const modeLabels = ['灯效 · 暖金星芒', '灯效 · 金色流光', '灯效 · 复古彩灯'];
      const next = scene.setTreeLightMode(((scene.treeLightMode || 0) + 1) % 3);
      if (scene.triggerStreetlampPulse) scene.triggerStreetlampPulse();
      if (music.playLampSwitch) music.playLampSwitch(next);
      toast(modeLabels[next] || modeLabels[0], 2000);
      break;
    }
    case 'cocoa':
      if (scene.triggerCocoaSteam) scene.triggerCocoaSteam();
      if (music.playCocoaWarm) music.playCocoaWarm();
      toast('热可可还是温的', 2000);
      break;
    case 'robin':
      if (scene.triggerRobinHop) scene.triggerRobinHop();
      if (music.playRobinChirp) music.playRobinChirp();
      break;
    case 'chimney':
      if (scene.triggerChimneyEmbers) scene.triggerChimneyEmbers();
      if (music.playHearthCrackle) music.playHearthCrackle();
      break;
    case 'sign': {
      // Easter egg 11: tap the signpost 3x
      signTaps++;
      clearTimeout(signTapTimer);
      signTapTimer = setTimeout(() => { signTaps = 0; }, 2400);
      scene.nudgeSign();
      if (music.ctx && !music.muted) music.bell(67 + signTaps * 3, music.ctx.currentTime, 0.16, 1.1);
      if (signTaps >= 3) {
        signTaps = 0;
        showCard('sparkle', '愿你每次路过这里，都有人为你留一盏灯。', '— 木牌');
        findEgg('sign', '木牌替你捎了句话');
      }
      break;
    }
    case 'none': {
      // Easter egg 13: double-tap the night sky (upper part of the frame)
      const now = Date.now();
      if (y > -0.1 && now - lastSkyTapAt < 420) {
        lastSkyTapAt = 0;
        scene.flareSky();
        findEgg('aurora', '极光为你亮起');
      } else {
        lastSkyTapAt = now;
      }
      break;
    }
    case 'tree':
      scene.sparkleAt(hit.theta, hit.height, hit.radius);
      break;
    default:
      break;
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
// Easter egg 12: pull the camera all the way in
function checkZoomEgg() {
  if (scene && entered && mode === 'browse' && scene.orbit.tDist <= 7.3) {
    findEgg('zoom', '凑近看，星星在对你眨眼睛');
  }
}
canvas.addEventListener('wheel', (e) => {
  if (!scene) return;
  e.preventDefault();
  // proportional zoom: a mouse notch and a trackpad swipe feel the same
  const step = Math.max(-120, Math.min(120, e.deltaY)) * 0.0012;
  scene.zoomBy(Math.exp(step));
  checkZoomEgg();
}, { passive: false });

function toggleCleanKey() {
  if (!entered) return;
  if (document.body.classList.contains('clean')) exitClean();
  else enterClean();
}

// ---------- keyboard eggs ----------
let keyBuffer = '';
window.addEventListener('keydown', (e) => {
  if (!entered || !scene) return;
  const tag = (document.activeElement || {}).tagName;
  if (tag === 'TEXTAREA' || tag === 'INPUT') return;
  const cabin = document.getElementById('cabinPanel');
  if (cabin && !cabin.classList.contains('hidden')) return;
  const k = e.key.toLowerCase();
  if (k === 'h') { toggleCleanKey(); return; }
  if (k === 'escape') {
    if (!$('photoSavePopup').classList.contains('hidden')) closePhotoSavePopup();
    else if (arrangeOpen) closeArrange();
    return;
  }
  // Easter egg 2 (keyboard path): S -> snow avalanche
  if (k === 's') {
    scene.snowAvalanche();
    findEgg('shake', '雪崩啦！树上的雪都掉下来了');
    return;
  }
  // Easter egg 3: type "merry" -> golden rain
  keyBuffer = (keyBuffer + k).slice(-5);
  if (keyBuffer === 'merry') {
    keyBuffer = '';
    scene.goldenRain();
    findEgg('merry', 'Merry Christmas！金币雨来啦');
  }
});

// Easter egg 2 (device path): shake, plus mobile triple-tap fallback on #countdown
let lastShake = 0, lastAccel = null;
function triggerShakeEgg(msg) {
  const now = Date.now();
  if (now - lastShake <= 3200) return;
  lastShake = now;
  scene.snowAvalanche();
  findEgg('shake', msg);
  if (navigator.vibrate) navigator.vibrate([40, 60, 40]);
}
window.addEventListener('devicemotion', (e) => {
  if (!entered || !scene) return;
  const a = e.accelerationIncludingGravity;
  if (!a) return;
  const ax = a.x || 0, ay = a.y || 0, az = a.z || 0;
  const mag = Math.abs(ax) + Math.abs(ay) + Math.abs(az);
  const delta = lastAccel
    ? Math.abs(ax - lastAccel.x) + Math.abs(ay - lastAccel.y) + Math.abs(az - lastAccel.z)
    : 0;
  lastAccel = { x: ax, y: ay, z: az };
  if (mag > 26 || delta > 16) triggerShakeEgg('摇出雪崩啦！');
});
let countdownTaps = 0, countdownTapTimer = null;
const countdownEl = $('countdown');
if (countdownEl) {
  countdownEl.addEventListener('click', () => {
    if (!entered || !scene) return;
    countdownTaps++;
    clearTimeout(countdownTapTimer);
    countdownTapTimer = setTimeout(() => { countdownTaps = 0; }, 1800);
    if (countdownTaps >= 3) {
      countdownTaps = 0;
      triggerShakeEgg('雪崩啦！树上的雪都掉下来了');
    }
  });
}

// Easter egg 3 (mobile tap path): tap topbar title 5x quickly -> golden rain
let titleTaps = 0, titleTapTimer = null;
const topTitleEl = document.querySelector('#topbar h1');
if (topTitleEl) {
  topTitleEl.addEventListener('click', () => {
    if (!entered || !scene) return;
    titleTaps++;
    clearTimeout(titleTapTimer);
    titleTapTimer = setTimeout(() => { titleTaps = 0; }, 2400);
    if (titleTaps >= 5) {
      titleTaps = 0;
      scene.goldenRain();
      findEgg('merry', 'Merry Christmas！金币雨来啦');
      if (navigator.vibrate) navigator.vibrate([20, 40, 20]);
    }
  });
}

// Easter egg 5 scheduling: Santa periodically crosses the moon
function scheduleSanta(delay) {
  setTimeout(() => {
    if (scene && entered) scene.launchSanta();
    scheduleSanta(28000 + Math.random() * 14000);
  }, delay);
}





