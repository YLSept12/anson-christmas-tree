'use strict';
/**
 * 一起装饰这棵圣诞树 v2 — shared 3D Christmas tree server.
 * Zero npm dependencies: built-in http/fs/crypto only.
 *
 * Privacy contract:
 *  - Quiz questions/answers live in config/quiz.json (outside public/);
 *    answers are NEVER sent to clients. Passing the quiz issues an
 *    HMAC-signed, expiring token bound to deviceId+score+maxHeight;
 *    ornament placement height is enforced server-side against the tier.
 *  - Letters (mailbox) are readable ONLY by admin, or by the owner
 *    entering the cabin with its 6-digit password (POST /api/cabin/letters;
 *    only a SHA-256 hash is stored, in config/cabin.json or the
 *    CABIN_PASSWORD_HASH env var — never plaintext). Public API exposes
 *    only the letter count — never letter text or author names.
 *  - Letter text is never written to logs.
 *  - Admin token comes only from process.env.ADMIN_TOKEN.
 *  - Quiz HMAC secret comes from process.env.QUIZ_SECRET, or a random
 *    secret generated once and persisted in DATA_DIR/.quiz-secret.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'ornaments.json');
const PHOTOS_DIR = path.join(DATA_DIR, 'photos');
const LETTERS_FILE = path.join(DATA_DIR, 'letters.json');
const SECRET_FILE = path.join(DATA_DIR, '.quiz-secret');
const PUBLIC_DIR = path.join(__dirname, 'public');
const QUIZ_FILE = process.env.QUIZ_FILE || path.join(__dirname, 'config', 'quiz.json');
const CABIN_FILE = process.env.CABIN_FILE || path.join(__dirname, 'config', 'cabin.json');
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';

const MAX_BODY = 16 * 1024;          // 16 KB JSON body limit
const MAX_QUIZ_BODY = 64 * 1024;     // 64 KB JSON body limit for admin quiz updates
const MAX_ORNAMENT_BODY = 450 * 1024; // 450 KB JSON body limit for photo ornaments
const MAX_PHOTO_BYTES = 256 * 1024;  // 256 KB decoded image byte limit
const MAX_LETTER = 500;              // chars
const MAX_NAME = 20;                 // chars
const MAX_PER_DEVICE = 3;            // ornaments per device
const MAX_LETTERS_PER_DEVICE = 10;
const MAX_TOTAL = 2000;              // hard cap so the tree/DB stay sane
const MAX_LETTERS_TOTAL = 5000;
const IP_WINDOW_MS = 60 * 1000;
const IP_MAX_POSTS = 10;             // ornament/letter posts per IP per minute
const QUIZ_WINDOW_MS = 60 * 60 * 1000;
const QUIZ_MAX_SUBMITS = 10;         // quiz submits per IP+device per hour
const CABIN_WINDOW_MS = 60 * 60 * 1000;
const CABIN_MAX_ATTEMPTS = 10;       // cabin password attempts per IP per hour
const TOKEN_TTL_MS = 30 * 60 * 1000; // quiz pass token lifetime

const ORNAMENT_TYPES = ['ball', 'star', 'bell', 'snowflake', 'gift', 'candy', 'photo'];
const ORNAMENT_COLORS = ['red', 'gold', 'silver', 'blue', 'pink', 'green', 'purple', 'white'];
const PHOTO_FILE_RE = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;
const PHOTO_MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

// Score -> highest normalized tree height (0 bottom .. 1 top) allowed.
// At least 5/10 correct may decorate; higher score hangs higher.
const HEIGHT_TIERS = { 5: 0.30, 6: 0.42, 7: 0.55, 8: 0.70, 9: 0.85, 10: 1.00 };
const TIER_LABELS = {
  5: '下层', 6: '中下层', 7: '中层', 8: '中上层', 9: '上层', 10: '树顶附近',
};
function tierForScore(score) {
  if (!Number.isInteger(score) || score < 0) return null;
  const total = quiz.questions.length || 10;
  if (score > total) return null;
  if (total === 10) {
    if (HEIGHT_TIERS[score] != null) {
      return { score, maxHeight: HEIGHT_TIERS[score], label: TIER_LABELS[score] };
    }
    if (score >= quiz.passScore) {
      return { score, maxHeight: HEIGHT_TIERS[5], label: TIER_LABELS[5] };
    }
    return null;
  }
  const scaled = Math.min(10, Math.max(5, Math.round((score / total) * 10)));
  return { score, maxHeight: HEIGHT_TIERS[scaled], label: TIER_LABELS[scaled] };
}

// Small built-in sensitive-word list (substring match, case-insensitive).
// Deliberately short: block obvious abuse, keep false positives low.
const SENSITIVE = [
  '傻逼', '操你', '草泥马', '去死', '贱人', '婊子', '王八蛋', '滚蛋',
  'fuck', 'shit', 'bitch', 'nigger', 'porn', 'casino', '赌博网站', '代开发票',
  '加微信赚钱', '刷单', '裸聊', '色情', '毒品', '枪支',
];

// ---------- quiz config (server-side only) ----------
let quiz = { passScore: 5, questions: [] };
function loadQuiz() {
  try {
    const parsed = JSON.parse(fs.readFileSync(QUIZ_FILE, 'utf8'));
    if (parsed && Array.isArray(parsed.questions) && parsed.questions.length) {
      quiz = parsed;
      if (!Number.isInteger(quiz.passScore)) {
        quiz.passScore = Math.ceil(quiz.questions.length / 2);
      }
    }
  } catch (err) {
    console.error('Failed to load quiz config:', err.message);
  }
}

// ---------- cabin password (hash only, never plaintext) ----------
// Prefer CABIN_FILE over env so updates made in /admin persist across restarts.
let cabinPasswordHash = '';
function loadCabin() {
  cabinPasswordHash = '';
  try {
    if (fs.existsSync(CABIN_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CABIN_FILE, 'utf8'));
      const h = String((parsed && parsed.passwordHash) || '').trim().toLowerCase();
      if (/^[0-9a-f]{64}$/.test(h)) {
        cabinPasswordHash = h;
        return;
      }
    }
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('Failed to load cabin config:', err.message);
  }
  const envHash = (process.env.CABIN_PASSWORD_HASH || '').trim().toLowerCase();
  if (/^[0-9a-f]{64}$/.test(envHash)) cabinPasswordHash = envHash;
}
function cabinPasswordOk(password) {
  if (!cabinPasswordHash || typeof password !== 'string' || !password) return false;
  const digest = crypto.createHash('sha256').update(password).digest('hex');
  return timingSafeEqual(digest, cabinPasswordHash);
}

// ---------- quiz token secret ----------
let quizSecret = process.env.QUIZ_SECRET || '';
function loadSecret() {
  if (quizSecret) return;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(SECRET_FILE)) {
      quizSecret = fs.readFileSync(SECRET_FILE, 'utf8').trim();
    }
    if (!quizSecret) {
      quizSecret = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(SECRET_FILE, quizSecret, { encoding: 'utf8', mode: 0o600 });
    }
  } catch (err) {
    // Fall back to an ephemeral secret: tokens just won't survive restart.
    console.error('Quiz secret persistence failed:', err.message);
    quizSecret = crypto.randomBytes(32).toString('hex');
  }
}

function signQuizToken(deviceId, score, maxHeight) {
  const payload = {
    d: deviceId, s: score, h: maxHeight,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', quizSecret).update(body).digest('base64url');
  return { token: body + '.' + sig, expiresAt: payload.exp };
}

function verifyQuizToken(token, deviceId) {
  if (typeof token !== 'string' || token.length > 512) return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac('sha256', quizSecret).update(body).digest('base64url');
  if (!timingSafeEqual(sig, expected)) return null;
  let payload;
  try { payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); }
  catch { return null; }
  if (!payload || payload.d !== deviceId) return null;
  if (typeof payload.exp !== 'number' || payload.exp < Date.now()) return null;
  const tier = tierForScore(payload.s);
  if (!tier || payload.h !== tier.maxHeight) return null;
  return tier;
}

// ---------- data store ----------
let ornaments = [];
let letters = [];
const writeQueues = new Map(); // file -> promise chain

function seedIfEmpty() {
  if (ornaments.length > 0) return;
  ornaments.push({
    id: 'welcome-santa',
    type: 'star',
    color: 'gold',
    theta: 0.6,
    height: 0.62,
    radius: 0.98,
    blessing: '圣诞快乐！先答对关于我的问题，再把装饰挂上树吧。',
    anonymous: false,
    name: '圣诞老人',
    score: null,
    system: true,
    deviceId: 'system',
    createdAt: new Date().toISOString(),
  });
  persist(DATA_FILE, () => ornaments);
}

function loadJsonArray(file) {
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (err) {
    console.error('Failed to load', path.basename(file), err.message);
  }
  return [];
}

function loadData() {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch {}
  loadSecret();
  loadQuiz();
  loadCabin();
  ornaments = loadJsonArray(DATA_FILE);
  letters = loadJsonArray(LETTERS_FILE);
  seedIfEmpty();
}

function persist(file, getData) {
  // Serialize writes per file; atomic via temp file + rename.
  const snapshot = JSON.stringify(getData(), null, 2);
  const prev = writeQueues.get(file) || Promise.resolve();
  const next = prev.then(() => new Promise((resolve) => {
    const tmp = file + '.tmp-' + crypto.randomBytes(4).toString('hex');
    fs.writeFile(tmp, snapshot, 'utf8', (err) => {
      if (err) { console.error('persist write failed:', err.message); return resolve(); }
      fs.rename(tmp, file, (err2) => {
        if (err2) console.error('persist rename failed:', err2.message);
        resolve();
      });
    });
  }));
  writeQueues.set(file, next);
  return next;
}
const persistOrnaments = () => persist(DATA_FILE, () => ornaments);
const persistLetters = () => persist(LETTERS_FILE, () => letters);

async function writeConfigAtomic(file, data, mode) {
  // Serialized atomic write that surfaces disk errors so callers never swap
  // in-memory state ahead of persistence.
  const snapshot = JSON.stringify(data, null, 2);
  const prev = writeQueues.get(file) || Promise.resolve();
  let writeErr = null;
  const next = prev.then(async () => {
    const tmp = file + '.tmp-' + crypto.randomBytes(4).toString('hex');
    try {
      await fs.promises.mkdir(path.dirname(file), { recursive: true });
      await fs.promises.writeFile(tmp, snapshot, { encoding: 'utf8', mode });
      await fs.promises.chmod(tmp, mode).catch(() => {});
      await fs.promises.rename(tmp, file);
    } catch (err) {
      writeErr = err;
      await fs.promises.unlink(tmp).catch(() => {});
    }
  });
  writeQueues.set(file, next);
  await next;
  if (writeErr) throw writeErr;
}

// ---------- views ----------
function publicView(o) {
  // The ONLY ornament shape public clients ever receive: decoration +
  // attribution + quiz score. No blessing text (letters replaced it),
  // except the system welcome ornament's greeting.
  const view = {
    id: o.id,
    type: o.type,
    color: o.color,
    theta: o.theta,
    height: o.height,
    radius: o.radius,
    anonymous: !!o.anonymous,
    name: o.anonymous ? null : (o.name || null),
    score: typeof o.score === 'number' ? o.score : null,
    system: !!o.system,
    createdAt: o.createdAt,
  };
  if (o.system && o.blessing) view.blessing = o.blessing;
  if (o.type === 'photo' && o.photoFile && PHOTO_FILE_RE.test(o.photoFile)) {
    view.photoUrl = '/api/photos/' + o.photoFile;
  }
  return view;
}

function adminOrnamentView(o) {
  const view = {
    id: o.id, type: o.type, color: o.color,
    theta: o.theta, height: o.height, radius: o.radius,
    anonymous: !!o.anonymous,
    name: o.anonymous ? null : (o.name || null),
    score: typeof o.score === 'number' ? o.score : null,
    system: !!o.system,
    blessing: o.blessing || null, // legacy v1 ornaments only
    createdAt: o.createdAt,
  };
  if (o.type === 'photo' && o.photoFile && PHOTO_FILE_RE.test(o.photoFile)) {
    view.photoUrl = '/api/photos/' + o.photoFile;
  }
  return view;
}

function adminLetterView(l) {
  return {
    id: l.id, text: l.text,
    anonymous: !!l.anonymous,
    name: l.anonymous ? null : (l.name || null),
    createdAt: l.createdAt,
  };
}

// ---------- helpers ----------
function stripText(s) {
  if (typeof s !== 'string') return '';
  // Strip control chars + zero-width, collapse whitespace, trim.
  return s.replace(/[\u0000-\u001f\u007f\u200b-\u200f\ufeff]/g, ' ')
          .replace(/\s+/g, ' ').trim();
}

function cleanText(s, max) {
  return stripText(s).slice(0, max);
}

function cleanLetter(s, max) {
  if (typeof s !== 'string') return '';
  // Like cleanText but keeps paragraph breaks.
  return s.replace(/\r\n?/g, '\n')
          .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\ufeff]/g, ' ')
          .replace(/[ \t]+/g, ' ')
          .replace(/\n{3,}/g, '\n\n')
          .trim().slice(0, max);
}

function hasSensitive(s) {
  const lower = s.toLowerCase();
  return SENSITIVE.some((w) => lower.includes(w.toLowerCase()));
}

function isFiniteNum(n) { return typeof n === 'number' && Number.isFinite(n); }

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Generic sliding-window rate limiter: key -> [timestamps]
function makeLimiter(windowMs, max) {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
    arr.push(now);
    hits.set(key, arr);
    if (hits.size > 5000) hits.clear(); // crude memory guard
    return arr.length > max;
  };
}
const ipRateLimited = makeLimiter(IP_WINDOW_MS, IP_MAX_POSTS);
const quizRateLimited = makeLimiter(QUIZ_WINDOW_MS, QUIZ_MAX_SUBMITS);
const cabinRateLimited = makeLimiter(CABIN_WINDOW_MS, CABIN_MAX_ATTEMPTS);

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length) return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

function timingSafeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function isAdmin(req) {
  if (!ADMIN_TOKEN) return false; // admin disabled until token configured
  const header = req.headers['x-admin-token'];
  if (typeof header === 'string' && timingSafeEqual(header, ADMIN_TOKEN)) return true;
  const auth = req.headers['authorization'];
  if (typeof auth === 'string' && auth.startsWith('Bearer ') &&
      timingSafeEqual(auth.slice(7), ADMIN_TOKEN)) return true;
  return false;
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
  // Everything the page needs (scripts, fonts, three.js) is self-hosted:
  // no CDN, no inline script/style, so 'unsafe-inline' is not needed anywhere.
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; " +
    "img-src 'self' data: blob:; media-src 'self'; connect-src 'self' blob:; " +
    "object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'",
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (tooLarge) {
        if (size > maxBytes * 4) req.destroy();
        return;
      }
      if (size > maxBytes) {
        tooLarge = true;
        chunks.length = 0;
        reject(Object.assign(new Error('body too large'), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) return;
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(Object.assign(new Error('invalid json'), { status: 400 }));
      }
    });
    req.on('error', (err) => {
      if (!tooLarge) reject(err);
    });
  });
}

function parseAttribution(body) {
  // Returns { anonymous, name } or { error }.
  const anonymous = body.anonymous !== false; // default anonymous
  if (anonymous) return { anonymous: true, name: null };
  const name = cleanText(body.name, MAX_NAME);
  if (!name) return { error: '实名的话，请填一下名字。' };
  if (hasSensitive(name)) return { error: '这个名字不太合适，换一个吧。' };
  return { anonymous: false, name };
}

function parseDeviceId(body) {
  const deviceId = cleanText(body.deviceId, 64);
  return deviceId && deviceId.length >= 8 ? deviceId : null;
}

// ---------- static files ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
};

// Cache policy. There is no build step and no content hashing, so code and
// markup must always be revalidated (cheap 304s thanks to ETag). Fonts and
// the vendored three.js build never change, so they are immutable.
const IMMUTABLE_EXT = new Set(['.woff2', '.woff', '.ttf']);
const REVALIDATE_EXT = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.glb']);

function cacheHeaderFor(ext, rel) {
  if (IMMUTABLE_EXT.has(ext)) return 'public, max-age=31536000, immutable';
  if (rel.startsWith('/vendor/')) return 'public, max-age=31536000, immutable';
  if (REVALIDATE_EXT.has(ext)) return 'no-cache';
  return 'public, max-age=86400';
}

const gzipCache = new Map();
function serveStatic(req, res, urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath); }
  catch { res.writeHead(400, SECURITY_HEADERS); return res.end('Bad request'); }
  if (rel === '/') rel = '/index.html';
  if (rel === '/admin') rel = '/admin.html';
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, SECURITY_HEADERS); return res.end('Forbidden');
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    const ext = path.extname(filePath).toLowerCase();
    const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
    const lastModified = new Date(stat.mtime).toUTCString();
    const headers = {
      ...SECURITY_HEADERS,
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': cacheHeaderFor(ext, rel),
      ETag: etag,
      'Last-Modified': lastModified,
      Vary: 'Accept-Encoding',
    };
    // Conditional request: same file, no body.
    const inm = req.headers['if-none-match'];
    const ims = req.headers['if-modified-since'];
    const fresh = (typeof inm === 'string' && inm.split(',').some((t) => t.trim() === etag)) ||
      (!inm && typeof ims === 'string' && ims === lastModified);
    if (fresh) { res.writeHead(304, headers); return res.end(); }
    if (req.method === 'HEAD') {
      res.writeHead(200, { ...headers, 'Content-Length': stat.size });
      return res.end();
    }
    const compressible = ['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt'].includes(ext);
    const wantsGzip = compressible && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (wantsGzip) {
      // Pre-compressed cache keyed by path+mtime+size; big win on slow tunnels.
      const key = filePath + ':' + stat.mtimeMs + ':' + stat.size;
      const send = (buf) => {
        res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': buf.length });
        res.end(buf);
      };
      if (gzipCache.has(key)) return send(gzipCache.get(key));
      fs.readFile(filePath, (e, data) => {
        if (e) { res.writeHead(500, SECURITY_HEADERS); return res.end('Error'); }
        zlib.gzip(data, { level: 9 }, (e2, buf) => {
          if (e2) { res.writeHead(200, { ...headers, 'Content-Length': data.length }); return res.end(data); }
          if (gzipCache.size > 64) gzipCache.clear();
          gzipCache.set(key, buf);
          send(buf);
        });
      });
      return;
    }
    res.writeHead(200, { ...headers, 'Content-Length': stat.size });
    fs.createReadStream(filePath).pipe(res);
  });
}

// ---------- quiz API ----------
function handleQuizGet(req, res) {
  // Questions + shuffled options only. Answers never leave the server.
  return sendJson(res, 200, {
    total: quiz.questions.length,
    passScore: quiz.passScore,
    questions: quiz.questions.map((q) => ({
      id: q.id,
      text: q.text,
      options: shuffle(q.options).map((o) => ({ id: o.id, text: o.text })),
    })),
  });
}

async function handleQuizSubmit(req, res) {
  let body;
  try { body = await readJsonBody(req); }
  catch (e) { return sendJson(res, e.status || 400, { error: '请求格式不对。' }); }
  const deviceId = parseDeviceId(body);
  if (!deviceId) return sendJson(res, 400, { error: '设备标识缺失，请刷新页面重试。' });
  if (quizRateLimited(clientIp(req) + '|' + deviceId)) {
    return sendJson(res, 429, { error: '答题太频繁啦，休息一会儿再来挑战。' });
  }
  const answers = (body.answers && typeof body.answers === 'object') ? body.answers : {};
  let score = 0;
  for (const q of quiz.questions) {
    if (answers[q.id] === q.answer) score++;
  }
  const tier = tierForScore(score);
  const passed = score >= quiz.passScore && !!tier;
  const out = {
    score, total: quiz.questions.length, passScore: quiz.passScore, passed,
  };
  if (passed) {
    const { token, expiresAt } = signQuizToken(deviceId, score, tier.maxHeight);
    out.maxHeight = tier.maxHeight;
    out.tierLabel = tier.label;
    out.token = token;
    out.expiresAt = expiresAt;
  }
  return sendJson(res, 200, out);
}

function detectImageFormat(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function decodePhotoData(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { error: '请先选择一张相片。', status: 400 };
  }
  let b64 = raw.trim();
  if (b64.startsWith('data:')) {
    const m = b64.match(/^data:image\/[a-zA-Z0-9.+-]+;base64,([\s\S]*)$/i);
    if (!m) return { error: '相片格式不对，请上传 JPEG、PNG 或 WebP 图片。', status: 400 };
    b64 = m[1];
  }
  b64 = b64.replace(/\s+/g, '');
  if (!b64 || b64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) {
    return { error: '相片数据损坏，请重新选择。', status: 400 };
  }
  const buf = Buffer.from(b64, 'base64');
  if (!buf.length) return { error: '相片为空，请重新选择。', status: 400 };
  if (buf.length > MAX_PHOTO_BYTES) {
    return { error: '相片太大啦（上限 256 KB），换一张再试试吧。', status: 413 };
  }
  const fmt = detectImageFormat(buf);
  if (!fmt) {
    return { error: '只支持真实的 JPEG、PNG 或 WebP 图片。', status: 400 };
  }
  return { buf, ext: fmt.ext, mime: fmt.mime };
}

async function writePhotoAtomic(filename, buf) {
  await fs.promises.mkdir(PHOTOS_DIR, { recursive: true });
  const target = path.join(PHOTOS_DIR, filename);
  const tmp = target + '.tmp-' + crypto.randomBytes(4).toString('hex');
  try {
    await fs.promises.writeFile(tmp, buf);
    await fs.promises.rename(tmp, target);
  } catch (err) {
    await fs.promises.unlink(tmp).catch(() => {});
    throw err;
  }
}

function servePhoto(req, res, encodedName) {
  let filename;
  try { filename = decodeURIComponent(encodedName); }
  catch { return sendJson(res, 400, { error: 'Invalid photo filename' }); }
  if (!PHOTO_FILE_RE.test(filename)) {
    return sendJson(res, 400, { error: 'Invalid photo filename' });
  }
  const baseDir = path.resolve(PHOTOS_DIR);
  const filePath = path.resolve(path.join(baseDir, filename));
  if (!filePath.startsWith(baseDir + path.sep)) {
    return sendJson(res, 403, { error: 'Forbidden' });
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      return sendJson(res, 404, { error: 'Photo not found' });
    }
    const ext = filename.split('.').pop();
    const headers = {
      ...SECURITY_HEADERS,
      'Content-Type': PHOTO_MIME[ext] || 'application/octet-stream',
      'Content-Disposition': 'inline',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Length': stat.size,
    };
    if (req.method === 'HEAD') {
      res.writeHead(200, headers);
      return res.end();
    }
    res.writeHead(200, headers);
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
      if (!res.headersSent) sendJson(res, 500, { error: 'Photo read failed' });
      else res.destroy();
    });
    stream.pipe(res);
  });
}

// ---------- ornaments API ----------
async function handleCreateOrnament(req, res) {
  if (ipRateLimited(clientIp(req))) {
    return sendJson(res, 429, { error: '太快啦，稍等一会儿再挂吧。' });
  }
  let body;
  try { body = await readJsonBody(req, MAX_ORNAMENT_BODY); }
  catch (e) { return sendJson(res, e.status || 400, { error: '请求格式不对。' }); }

  const deviceId = parseDeviceId(body);
  if (!deviceId) return sendJson(res, 400, { error: '设备标识缺失，请刷新页面重试。' });

  // Quiz gate: a valid signed pass token is required to decorate.
  const tier = verifyQuizToken(body.quizToken, deviceId);
  if (!tier) {
    return sendJson(res, 403, {
      error: '先答对关于树主人的问题（答对 5 道以上）才能装饰哦。',
      code: 'quiz_required',
    });
  }

  const type = ORNAMENT_TYPES.includes(body.type) ? body.type : null;
  const color = ORNAMENT_COLORS.includes(body.color) ? body.color : 'red';
  if (!type) return sendJson(res, 400, { error: '请选择一种装饰。' });

  // Position: theta (radians around trunk), height 0..1 (bottom..top),
  // radius factor 0.8..1.15 relative to foliage surface at that height.
  let { theta, height, radius } = body;
  if (!isFiniteNum(theta) || !isFiniteNum(height) || !isFiniteNum(radius)) {
    return sendJson(res, 400, { error: '请先把装饰挂到树上。' });
  }
  theta = ((theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  height = Math.min(0.97, Math.max(0.03, height));
  radius = Math.min(1.15, Math.max(0.8, radius));

  // Height tier enforcement (server-side, regardless of UI).
  if (height > tier.maxHeight + 0.001) {
    return sendJson(res, 403, {
      error: `你答对了 ${tier.score} 题，可以挂到${tier.label}。想挂更高，再答一次冲高分吧！`,
      code: 'height_tier',
      maxHeight: tier.maxHeight,
      tierLabel: tier.label,
    });
  }

  const attribution = parseAttribution(body);
  if (attribution.error) return sendJson(res, 400, { error: attribution.error });

  const mine = ornaments.filter((o) => o.deviceId === deviceId).length;
  if (mine >= MAX_PER_DEVICE) {
    return sendJson(res, 403, { error: `每个人最多挂 ${MAX_PER_DEVICE} 个装饰，你的已经挂满啦。` });
  }
  if (ornaments.length >= MAX_TOTAL) {
    return sendJson(res, 403, { error: '这棵树已经挂满啦，谢谢大家！' });
  }

  const id = crypto.randomUUID();
  let photoFile = null;
  if (type === 'photo') {
    const decoded = decodePhotoData(body.photoData);
    if (decoded.error) {
      return sendJson(res, decoded.status || 400, { error: decoded.error });
    }
    photoFile = `${id}.${decoded.ext}`;
    try {
      await writePhotoAtomic(photoFile, decoded.buf);
    } catch (err) {
      console.error('photo write failed:', err.message);
      return sendJson(res, 500, { error: '相片保存失败，稍后再试。' });
    }
  }

  const ornament = {
    id,
    type, color, theta, height, radius,
    anonymous: attribution.anonymous, name: attribution.name,
    score: tier.score,
    system: false, deviceId,
    createdAt: new Date().toISOString(),
  };
  if (photoFile) ornament.photoFile = photoFile;
  ornaments.push(ornament);
  await persistOrnaments();
  return sendJson(res, 201, { ornament: publicView(ornament), count: ornaments.length });
}

// ---------- letters API ----------
async function handleCreateLetter(req, res) {
  if (ipRateLimited(clientIp(req))) {
    return sendJson(res, 429, { error: '太快啦，稍等一会儿再寄信吧。' });
  }
  let body;
  try { body = await readJsonBody(req); }
  catch (e) { return sendJson(res, e.status || 400, { error: '请求格式不对。' }); }

  const deviceId = parseDeviceId(body);
  if (!deviceId) return sendJson(res, 400, { error: '设备标识缺失，请刷新页面重试。' });

  const textRaw = typeof body.text === 'string' ? body.text : '';
  if (textRaw.length > MAX_LETTER * 2) {
    return sendJson(res, 400, { error: `一封信最多 ${MAX_LETTER} 个字哦。` });
  }
  const text = cleanLetter(textRaw, MAX_LETTER);
  if (!text) return sendJson(res, 400, { error: '写点什么再寄出吧。' });
  if (hasSensitive(text)) {
    return sendJson(res, 400, { error: '信里有不太合适的词，改一改再寄吧。' });
  }
  const attribution = parseAttribution(body);
  if (attribution.error) return sendJson(res, 400, { error: attribution.error });

  const mine = letters.filter((l) => l.deviceId === deviceId).length;
  if (mine >= MAX_LETTERS_PER_DEVICE) {
    return sendJson(res, 403, { error: '你已经寄了很多封啦，留点机会给别人吧。' });
  }
  if (letters.length >= MAX_LETTERS_TOTAL) {
    return sendJson(res, 403, { error: '信箱已经塞满啦，谢谢大家！' });
  }

  const letter = {
    id: crypto.randomUUID(),
    text,
    anonymous: attribution.anonymous, name: attribution.name,
    deviceId,
    createdAt: new Date().toISOString(),
  };
  letters.push(letter);
  await persistLetters();
  // Respond with count only — letter content is never echoed publicly.
  return sendJson(res, 201, { ok: true, count: letters.length });
}

// ---------- cabin API (owner enters the cabin to read letters) ----------
async function handleCabinLetters(req, res) {
  if (!cabinPasswordHash) {
    return sendJson(res, 503, { error: '小屋的门锁还没装好。' });
  }
  if (cabinRateLimited(clientIp(req))) {
    return sendJson(res, 429, { error: '试的次数太多啦，门锁歇一会儿，过阵子再来。' });
  }
  let body;
  try { body = await readJsonBody(req); }
  catch (e) { return sendJson(res, e.status || 400, { error: '请求格式不对。' }); }
  if (!cabinPasswordOk(body.password)) {
    return sendJson(res, 401, { error: '密码不对，门没打开。再想想？' });
  }
  return sendJson(res, 200, { letters: letters.map(adminLetterView), count: letters.length });
}

// ---------- admin API ----------
function csvEscape(v) {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function validateQuizPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: '题库数据格式不对。' };
  }
  const rawQuestions = body.questions;
  if (!Array.isArray(rawQuestions) || rawQuestions.length < 1 || rawQuestions.length > 20) {
    return { error: '题库需包含 1 到 20 道题。' };
  }
  const usedQIds = new Set();
  const questions = [];
  for (let i = 0; i < rawQuestions.length; i++) {
    const q = rawQuestions[i];
    if (!q || typeof q !== 'object' || Array.isArray(q)) {
      return { error: `第 ${i + 1} 题格式不对。` };
    }
    const text = stripText(q.text);
    if (!text) return { error: `第 ${i + 1} 题的题干不能为空。` };
    if (text.length > 120) return { error: `第 ${i + 1} 题的题干不能超过 120 字。` };

    let qId = (typeof q.id === 'string' ? q.id : '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
    if (!qId || usedQIds.has(qId)) {
      let n = i + 1;
      qId = `q${n}`;
      while (usedQIds.has(qId)) { n++; qId = `q${n}`; }
    }
    usedQIds.add(qId);

    if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 6) {
      return { error: `第 ${i + 1} 题需包含 2 到 6 个选项。` };
    }
    const usedOptIds = new Set();
    const options = [];
    for (let j = 0; j < q.options.length; j++) {
      const o = q.options[j];
      if (!o || typeof o !== 'object' || Array.isArray(o)) {
        return { error: `第 ${i + 1} 题第 ${j + 1} 个选项格式不对。` };
      }
      const optText = stripText(o.text);
      if (!optText) return { error: `第 ${i + 1} 题第 ${j + 1} 个选项不能为空。` };
      if (optText.length > 60) return { error: `第 ${i + 1} 题第 ${j + 1} 个选项不能超过 60 字。` };
      const rawOptId = (typeof o.id === 'string' ? o.id : '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
      const optId = rawOptId || String.fromCharCode(97 + j);
      if (!optId || usedOptIds.has(optId)) {
        return { error: `第 ${i + 1} 题存在重复的选项标识，请检查。` };
      }
      usedOptIds.add(optId);
      options.push({ id: optId, text: optText });
    }
    const answer = typeof q.answer === 'string' ? q.answer : '';
    if (!answer || !usedOptIds.has(answer)) {
      return { error: `第 ${i + 1} 题的正确答案必须匹配某个选项。` };
    }
    questions.push({ id: qId, text, options, answer });
  }
  let passScore;
  if (body.passScore === undefined || body.passScore === null || body.passScore === '') {
    passScore = Math.ceil(questions.length / 2);
  } else if (!Number.isInteger(body.passScore) || body.passScore < 1 || body.passScore > questions.length) {
    return { error: `及格题数必须是 1 到 ${questions.length} 之间的整数。` };
  } else {
    passScore = body.passScore;
  }
  return { passScore, questions };
}

async function handleAdmin(req, res, url) {
  if (!ADMIN_TOKEN) return sendJson(res, 503, { error: 'ADMIN_TOKEN 未配置，管理功能未启用。' });
  if (!isAdmin(req)) return sendJson(res, 401, { error: '管理口令不正确。' });

  if (req.method === 'GET' && url.pathname === '/api/admin/quiz') {
    return sendJson(res, 200, {
      passScore: quiz.passScore,
      total: quiz.questions.length,
      questions: quiz.questions,
    });
  }
  if (req.method === 'PUT' && url.pathname === '/api/admin/quiz') {
    let body;
    try { body = await readJsonBody(req, MAX_QUIZ_BODY); }
    catch (e) { return sendJson(res, e.status || 400, { error: '请求格式不对。' }); }
    const validated = validateQuizPayload(body);
    if (validated.error) return sendJson(res, 400, { error: validated.error });
    const nextQuiz = { passScore: validated.passScore, questions: validated.questions };
    try {
      await writeConfigAtomic(QUIZ_FILE, nextQuiz, 0o640);
    } catch (err) {
      console.error('quiz config write failed:', err.message);
      return sendJson(res, 500, { error: '题库保存失败，请稍后再试。' });
    }
    quiz = nextQuiz;
    return sendJson(res, 200, {
      ok: true,
      passScore: quiz.passScore,
      total: quiz.questions.length,
      questions: quiz.questions,
    });
  }
  if (req.method === 'GET' && url.pathname === '/api/admin/cabin') {
    return sendJson(res, 200, { configured: Boolean(cabinPasswordHash) });
  }
  if (req.method === 'PUT' && url.pathname === '/api/admin/cabin') {
    let body;
    try { body = await readJsonBody(req); }
    catch (e) { return sendJson(res, e.status || 400, { error: '请求格式不对。' }); }
    if (typeof body.password !== 'string' || !/^\d{6}$/.test(body.password)) {
      return sendJson(res, 400, { error: '小屋密码必须是 6 位数字。' });
    }
    const hash = crypto.createHash('sha256').update(body.password).digest('hex');
    try {
      await writeConfigAtomic(CABIN_FILE, { passwordHash: hash }, 0o600);
    } catch (err) {
      console.error('cabin config write failed:', err.message);
      return sendJson(res, 500, { error: '小屋密码保存失败，请稍后再试。' });
    }
    cabinPasswordHash = hash;
    return sendJson(res, 200, { ok: true, configured: true });
  }

  if (req.method === 'GET' && url.pathname === '/api/admin/ornaments') {
    return sendJson(res, 200, { ornaments: ornaments.map(adminOrnamentView), count: ornaments.length });
  }
  if (req.method === 'GET' && url.pathname === '/api/admin/letters') {
    return sendJson(res, 200, { letters: letters.map(adminLetterView), count: letters.length });
  }
  if (req.method === 'GET' && url.pathname === '/api/admin/export') {
    const format = url.searchParams.get('format') || 'json';
    if (format === 'csv') {
      const head = 'kind,id,type,color,score,anonymous,name,text,createdAt\n';
      const ornRows = ornaments.map((o) => [
        'ornament', o.id, o.type, o.color,
        typeof o.score === 'number' ? o.score : '',
        o.anonymous, o.anonymous ? '' : (o.name || ''), o.blessing || '', o.createdAt,
      ].map(csvEscape).join(','));
      const letterRows = letters.map((l) => [
        'letter', l.id, '', '', '',
        l.anonymous, l.anonymous ? '' : (l.name || ''), l.text, l.createdAt,
      ].map(csvEscape).join(','));
      const body = '\uFEFF' + head + [...ornRows, ...letterRows].join('\n');
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="christmas-tree-export.csv"',
        'Cache-Control': 'no-store',
      });
      return res.end(body);
    }
    const body = JSON.stringify({
      ornaments: ornaments.map(adminOrnamentView),
      letters: letters.map(adminLetterView),
    }, null, 2);
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="christmas-tree-export.json"',
      'Cache-Control': 'no-store',
    });
    return res.end(body);
  }
  const delOrn = url.pathname.match(/^\/api\/admin\/ornaments\/([^/]+)$/);
  if (req.method === 'DELETE' && delOrn) {
    const id = decodeURIComponent(delOrn[1]);
    const target = ornaments.find((o) => o.id === id);
    if (!target) return sendJson(res, 404, { error: '没找到这个装饰。' });
    ornaments = ornaments.filter((o) => o.id !== id);
    await persistOrnaments();
    if (target.photoFile && PHOTO_FILE_RE.test(target.photoFile)) {
      await fs.promises.unlink(path.join(PHOTOS_DIR, target.photoFile)).catch((err) => {
        if (err.code !== 'ENOENT') console.error('photo unlink failed:', err.message);
      });
    }
    return sendJson(res, 200, { ok: true, count: ornaments.length });
  }
  const delLetter = url.pathname.match(/^\/api\/admin\/letters\/([^/]+)$/);
  if (req.method === 'DELETE' && delLetter) {
    const id = decodeURIComponent(delLetter[1]);
    const before = letters.length;
    letters = letters.filter((l) => l.id !== id);
    if (letters.length === before) return sendJson(res, 404, { error: '没找到这封信。' });
    await persistLetters();
    return sendJson(res, 200, { ok: true, count: letters.length });
  }
  return sendJson(res, 404, { error: 'Not found' });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    if (p === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, count: ornaments.length, letterCount: letters.length });
    }
    if (p === '/api/ornaments' && req.method === 'GET') {
      return sendJson(res, 200, {
        ornaments: ornaments.map(publicView),
        count: ornaments.length,
        letterCount: letters.length,
      });
    }
    if (p === '/api/ornaments' && req.method === 'POST') {
      return await handleCreateOrnament(req, res);
    }
    const photoMatch = p.match(/^\/api\/photos\/([^/]+)$/);
    if (photoMatch && (req.method === 'GET' || req.method === 'HEAD')) {
      return servePhoto(req, res, photoMatch[1]);
    }
    if (p === '/api/quiz' && req.method === 'GET') return handleQuizGet(req, res);
    if (p === '/api/quiz/submit' && req.method === 'POST') {
      return await handleQuizSubmit(req, res);
    }
    if (p === '/api/letters' && req.method === 'GET') {
      // Count only. Letter text/names are admin-only, by design.
      return sendJson(res, 200, { count: letters.length });
    }
    if (p === '/api/letters' && req.method === 'POST') {
      return await handleCreateLetter(req, res);
    }
    if (p === '/api/cabin/letters' && req.method === 'POST') {
      return await handleCabinLetters(req, res);
    }
    if (p.startsWith('/api/admin/')) return await handleAdmin(req, res, url);
    if (p.startsWith('/api/')) return sendJson(res, 404, { error: 'Not found' });
    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, p);
    res.writeHead(405, SECURITY_HEADERS); res.end('Method not allowed');
  } catch (err) {
    console.error('request error:', err.message);
    if (!res.headersSent) sendJson(res, 500, { error: '服务器开小差了，稍后再试。' });
  }
});

if (require.main === module) {
  loadData();
  server.listen(PORT, HOST, () => {
    console.log(`Christmas tree listening on http://${HOST}:${PORT} (data: ${DATA_FILE})`);
    if (!ADMIN_TOKEN) console.log('NOTE: ADMIN_TOKEN not set; /admin API disabled.');
  });
}

module.exports = { server, loadData };
