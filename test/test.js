'use strict';
/* Local integration test v2: quiz gate + height tiers + mailbox letters.
   Spawns server on a test port with temp DATA_DIR; never touches real data. */
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 34567;
const TOKEN = 'test-admin-token-throwaway';
const CABIN_PIN = '123456'; // throwaway test PIN, hash injected via env
const CABIN_HASH = crypto.createHash('sha256').update(CABIN_PIN).digest('hex');
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-test-'));
// config/quiz.json is private (gitignored). A fresh checkout only ships
// quiz.example.json, so the test suite falls back to it in place without
// ever writing the private file into the repo.
const SRC_QUIZ_FILE = (() => {
  const real = path.join(__dirname, '..', 'config', 'quiz.json');
  if (fs.existsSync(real)) return real;
  const example = path.join(__dirname, '..', 'config', 'quiz.example.json');
  console.log('[test] config/quiz.json not found, using config/quiz.example.json');
  return example;
})();
const quizConfig = JSON.parse(fs.readFileSync(SRC_QUIZ_FILE, 'utf8'));
const QUIZ_FILE = path.join(dataDir, 'quiz.json');
const CABIN_FILE = path.join(dataDir, 'cabin.json');
fs.writeFileSync(QUIZ_FILE, JSON.stringify(quizConfig, null, 2), 'utf8');

let passed = 0, failed = 0;
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log(`  PASS ${name}`); }
  else { failed++; console.log(`  FAIL ${name} ${extra}`); }
}

function startServer() {
  const proc = spawn('node', ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, ADMIN_TOKEN: TOKEN,
      CABIN_PASSWORD_HASH: CABIN_HASH, QUIZ_FILE, CABIN_FILE },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stderr.on('data', (d) => process.stderr.write('[server] ' + d));
  return proc;
}
async function waitHealth() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE + '/api/health');
      if (r.ok) return r.json();
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('server did not start');
}
let ipSeq = 0;
async function post(pathname, body) {
  ipSeq++; // simulate distinct visitors so per-IP limits don't mask logic
  const r = await fetch(BASE + pathname, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': `10.0.0.${ipSeq}` },
    body: JSON.stringify(body),
  });
  return { status: r.status, json: await r.json().catch(() => ({})) };
}
const postOrnament = (body) => post('/api/ornaments', body);
const postLetter = (body) => post('/api/letters', body);

function answersWithScore(n) {
  // First n questions correct, the rest deliberately wrong.
  const answers = {};
  quizConfig.questions.forEach((q, i) => {
    answers[q.id] = i < n
      ? q.answer
      : q.options.find((o) => o.id !== q.answer).id;
  });
  return answers;
}
async function submitQuiz(deviceId, n) {
  return post('/api/quiz/submit', { deviceId, answers: answersWithScore(n) });
}

(async () => {
  let server = startServer();
  try {
    console.log('== health & seed ==');
    const health = await waitHealth();
    check('health ok', health.ok === true);
    check('seed welcome ornament present', health.count === 1, JSON.stringify(health));
    check('letterCount starts 0', health.letterCount === 0);

    console.log('== quiz questions endpoint (no answers leak) ==');
    const quizRes = await fetch(BASE + '/api/quiz');
    const quizText = await quizRes.text();
    const quizJson = JSON.parse(quizText);
    check('quiz returns 10 questions', quizJson.questions.length === 10);
    check('quiz passScore = 5', quizJson.passScore === 5);
    check('quiz payload has NO answer field', !quizText.includes('"answer"'));
    check('each question has 4 options',
      quizJson.questions.every((q) => q.options.length === 4 && q.text));
    const cfgStatic = await fetch(BASE + '/config/quiz.json');
    check('config/quiz.json not served statically', cfgStatic.status === 404);
    const cfgTraversal = await fetch(BASE + '/%2e%2e/config/quiz.json');
    check('config traversal blocked', cfgTraversal.status === 403 || cfgTraversal.status === 404);

    console.log('== quiz submit scoring ==');
    const dev1 = 'device-aaaa-1111';
    const dev2 = 'device-bbbb-2222';
    const fail4 = await submitQuiz(dev1, 4);
    check('4/10 fails', fail4.json.passed === false && fail4.json.score === 4, JSON.stringify(fail4.json));
    check('4/10 gets NO token', !fail4.json.token);
    const pass5 = await submitQuiz(dev1, 5);
    check('5/10 passes, maxHeight = 0.30', pass5.json.passed === true && pass5.json.maxHeight === 0.30, JSON.stringify(pass5.json));
    const pass6 = await submitQuiz(dev1, 6);
    check('6/10 passes', pass6.json.passed === true && pass6.json.score === 6);
    check('6/10 maxHeight = 0.42', pass6.json.maxHeight === 0.42, JSON.stringify(pass6.json));
    check('6/10 gets token', typeof pass6.json.token === 'string' && pass6.json.token.length > 20);
    const pass10 = await submitQuiz(dev2, 10);
    check('10/10 passes, maxHeight = 1', pass10.json.passed === true && pass10.json.maxHeight === 1);
    const token6 = pass6.json.token;
    const token10 = pass10.json.token;

    console.log('== ornament quiz gate + height tier ==');
    const noToken = await postOrnament({
      type: 'ball', color: 'red', theta: 1, height: 0.3, radius: 1.04,
      anonymous: true, deviceId: dev1,
    });
    check('ornament without token rejected 403', noToken.status === 403, JSON.stringify(noToken));
    check('rejection code quiz_required', noToken.json.code === 'quiz_required');
    const tooHigh = await postOrnament({
      type: 'ball', color: 'red', theta: 1, height: 0.9, radius: 1.04,
      anonymous: true, deviceId: dev1, quizToken: token6,
    });
    check('score6 at height 0.9 rejected 403', tooHigh.status === 403, JSON.stringify(tooHigh));
    check('rejection code height_tier', tooHigh.json.code === 'height_tier');
    const mismatch = await postOrnament({
      type: 'ball', color: 'red', theta: 1, height: 0.3, radius: 1.04,
      anonymous: true, deviceId: dev2, quizToken: token6,
    });
    check('token bound to device (mismatch rejected)', mismatch.status === 403);
    const tampered = await postOrnament({
      type: 'ball', color: 'red', theta: 1, height: 0.3, radius: 1.04,
      anonymous: true, deviceId: dev1, quizToken: token6.slice(0, -2) + 'xx',
    });
    check('tampered token rejected', tampered.status === 403);

    console.log('== ornament within tier + attribution ==');
    const anon = await postOrnament({
      type: 'ball', color: 'red', theta: 1.2, height: 0.3, radius: 1.04,
      anonymous: true, deviceId: dev1, quizToken: token6,
    });
    check('score6 within tier created 201', anon.status === 201, JSON.stringify(anon));
    check('anonymous name null', anon.json.ornament.name === null && anon.json.ornament.anonymous === true);
    check('score badge data = 6', anon.json.ornament.score === 6);
    const named = await postOrnament({
      type: 'star', color: 'gold', theta: 3.4, height: 0.97, radius: 1.04,
      anonymous: false, name: '小明', deviceId: dev2, quizToken: token10,
    });
    check('score10 near top created 201', named.status === 201, JSON.stringify(named));
    check('real name shown', named.json.ornament.name === '小明');
    check('score badge data = 10', named.json.ornament.score === 10);

    console.log('== per-device cap (3) ==');
    const second = await postOrnament({
      type: 'bell', color: 'blue', theta: 5, height: 0.2, radius: 1.04,
      anonymous: true, deviceId: dev1, quizToken: token6,
    });
    const third = await postOrnament({
      type: 'bell', color: 'blue', theta: 5.2, height: 0.2, radius: 1.04,
      anonymous: true, deviceId: dev1, quizToken: token6,
    });
    check('2nd+3rd ornament ok', second.status === 201 && third.status === 201);
    const fourth = await postOrnament({
      type: 'bell', color: 'blue', theta: 5.4, height: 0.2, radius: 1.04,
      anonymous: true, deviceId: dev1, quizToken: token6,
    });
    check('4th ornament same device rejected 403', fourth.status === 403);

    console.log('== ornament validation ==');
    const dev3 = 'device-cccc-3333';
    const pass8 = await submitQuiz(dev3, 8);
    check('8/10 maxHeight = 0.70', pass8.json.maxHeight === 0.70);
    const badType = await postOrnament({
      type: 'rocket', color: 'red', theta: 0, height: 0.5, radius: 1,
      anonymous: true, deviceId: dev3, quizToken: pass8.json.token,
    });
    check('bad ornament type rejected 400', badType.status === 400);
    const noName = await postOrnament({
      type: 'ball', color: 'red', theta: 0, height: 0.5, radius: 1,
      anonymous: false, name: '', deviceId: dev3, quizToken: pass8.json.token,
    });
    check('real-name without name rejected 400', noName.status === 400);

    console.log('== mailbox letters ==');
    const LETTER_SECRET = '信箱秘密内容XYZ';
    const LETTER_NAME = '写信人ABC';
    const letterAnon = await postLetter({
      text: LETTER_SECRET, anonymous: true, deviceId: dev1,
    });
    check('anonymous letter created 201', letterAnon.status === 201, JSON.stringify(letterAnon));
    check('letter create response does NOT echo text',
      !JSON.stringify(letterAnon.json).includes(LETTER_SECRET));
    const letterNamed = await postLetter({
      text: '实名信件内容 <script>alert(1)</script> 圣诞快乐',
      anonymous: false, name: LETTER_NAME, deviceId: dev2,
    });
    check('named letter created 201', letterNamed.status === 201);
    check('letter count = 2', letterNamed.json.count === 2);

    const pubLetters = await (await fetch(BASE + '/api/letters')).text();
    check('public letters endpoint is count only',
      JSON.parse(pubLetters).count === 2 && !pubLetters.includes(LETTER_SECRET) &&
      !pubLetters.includes(LETTER_NAME) && !pubLetters.includes('实名信件'));
    const pubOrnText = await (await fetch(BASE + '/api/ornaments')).text();
    const pubOrn = JSON.parse(pubOrnText);
    check('public ornaments expose letterCount', pubOrn.letterCount === 2);
    check('public ornaments contain NO letter text/name',
      !pubOrnText.includes(LETTER_SECRET) && !pubOrnText.includes(LETTER_NAME));
    check('public ornament shows attribution + score',
      pubOrnText.includes('小明') && pubOrn.ornaments.some((o) => o.score === 10));
    const seed = pubOrn.ornaments.find((o) => o.id === 'welcome-santa');
    check('seed shows 圣诞老人, score null',
      !!seed && seed.name === '圣诞老人' && seed.score === null);

    const letterSensitive = await postLetter({
      text: '你这个傻逼', anonymous: true, deviceId: dev3,
    });
    check('sensitive letter rejected 400', letterSensitive.status === 400);
    const letterOversized = await postLetter({
      text: '信'.repeat(1200), anonymous: true, deviceId: dev3,
    });
    check('oversized letter rejected 400', letterOversized.status === 400);
    const letterNoName = await postLetter({
      text: '实名但没填名字', anonymous: false, name: '', deviceId: dev3,
    });
    check('named letter without name rejected 400', letterNoName.status === 400);

    console.log('== admin ==');
    const noTokOrn = await fetch(BASE + '/api/admin/ornaments');
    check('admin ornaments without token -> 401', noTokOrn.status === 401);
    const noTokLetters = await fetch(BASE + '/api/admin/letters');
    check('admin letters without token -> 401', noTokLetters.status === 401);
    const adminLetters = await (await fetch(BASE + '/api/admin/letters',
      { headers: { 'x-admin-token': TOKEN } })).text();
    check('admin sees letter text', adminLetters.includes(LETTER_SECRET));
    check('admin sees letter name', adminLetters.includes(LETTER_NAME));
    const adminOrn = await (await fetch(BASE + '/api/admin/ornaments',
      { headers: { 'x-admin-token': TOKEN } })).json();
    check('admin ornaments include scores',
      adminOrn.ornaments.some((o) => o.score === 6) &&
      adminOrn.ornaments.some((o) => o.score === 10));

    console.log('== cabin password letters ==');
    const cabinGet = await fetch(BASE + '/api/cabin/letters');
    check('cabin GET not allowed (404)', cabinGet.status === 404);
    const cabinWrong = await post('/api/cabin/letters', { password: '000000' });
    check('cabin wrong password -> 401', cabinWrong.status === 401, JSON.stringify(cabinWrong));
    check('cabin wrong password leaks no letter content',
      !JSON.stringify(cabinWrong.json).includes(LETTER_SECRET) &&
      !JSON.stringify(cabinWrong.json).includes(LETTER_NAME));
    const cabinNoPw = await post('/api/cabin/letters', {});
    check('cabin missing password -> 401', cabinNoPw.status === 401);
    const cabinOk = await post('/api/cabin/letters', { password: CABIN_PIN });
    check('cabin correct password -> 200', cabinOk.status === 200, JSON.stringify(cabinOk));
    check('cabin returns letters with text + name',
      cabinOk.json.count === 2 &&
      JSON.stringify(cabinOk.json).includes(LETTER_SECRET) &&
      JSON.stringify(cabinOk.json).includes(LETTER_NAME));
    check('cabin letter shape has no deviceId',
      cabinOk.json.letters.every((l) => !('deviceId' in l)));
    const cabinCfgStatic = await fetch(BASE + '/config/cabin.json');
    check('config/cabin.json not served statically', cabinCfgStatic.status === 404);
    // rate limit: 10 attempts/hour per IP, 11th is 429 (fixed IP)
    let cabinLastStatus = 0, cabinStatuses = [];
    for (let i = 0; i < 11; i++) {
      const r = await fetch(BASE + '/api/cabin/letters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '10.9.9.9' },
        body: JSON.stringify({ password: '000000' }),
      });
      cabinStatuses.push(r.status);
      cabinLastStatus = r.status;
      await r.text();
    }
    check('cabin first 10 attempts -> 401',
      cabinStatuses.slice(0, 10).every((s) => s === 401), cabinStatuses.join(','));
    check('cabin 11th attempt rate-limited 429', cabinLastStatus === 429,
      cabinStatuses.join(','));

    console.log('== export covers both ==');
    const exportJson = await (await fetch(BASE + '/api/admin/export?format=json',
      { headers: { 'x-admin-token': TOKEN } })).text();
    check('JSON export has ornaments + letters',
      exportJson.includes('"ornaments"') && exportJson.includes('"letters"') &&
      exportJson.includes(LETTER_SECRET));
    const exportCsv = await (await fetch(BASE + '/api/admin/export?format=csv',
      { headers: { 'x-admin-token': TOKEN } })).text();
    check('CSV export has ornament + letter rows',
      exportCsv.includes('ornament,') && exportCsv.includes('letter,') &&
      exportCsv.includes(LETTER_SECRET));

    console.log('== static + headers ==');
    const home = await fetch(BASE + '/');
    const homeText = await home.text();
    check('homepage 200 with title', home.status === 200 && homeText.includes('Anson的圣诞树'));
    check('homepage has quiz + mailbox UI',
      homeText.includes('quizPanel') && homeText.includes('letterPanel'));
    check('homepage has cabin door + inside UI',
      homeText.includes('cabinPanel') && homeText.includes('cabinInside') &&
      homeText.includes('Anson的小屋'));
    check('CSP header present', (home.headers.get('content-security-policy') || '').includes("default-src 'self'"));
    check('CSP script-src is self only (no CDN)',
      (home.headers.get('content-security-policy') || '').includes("script-src 'self'") &&
      !(home.headers.get('content-security-policy') || '').includes('jsdelivr'));
    check('CSP has explicit font-src self',
      (home.headers.get('content-security-policy') || '').includes("font-src 'self'"));
    const appJs = await fetch(BASE + '/js/app.js');
    const appEtag = appJs.headers.get('etag');
    check('js served with ETag + no-cache',
      appJs.status === 200 && !!appEtag &&
      (appJs.headers.get('cache-control') || '').includes('no-cache'), appEtag);
    const revalidate = await fetch(BASE + '/js/app.js', { headers: { 'If-None-Match': appEtag } });
    check('conditional js request -> 304', revalidate.status === 304);
    const vendorJs = await fetch(BASE + '/vendor/three.module.min.js');
    check('vendored three.js served locally + immutable',
      vendorJs.status === 200 &&
      (vendorJs.headers.get('cache-control') || '').includes('immutable'));
    const fontRes = await fetch(BASE + '/fonts/great-vibes/great-vibes-latin-400-normal.woff2');
    check('self-hosted font served with immutable cache',
      fontRes.status === 200 &&
      (fontRes.headers.get('cache-control') || '').includes('immutable'));
    const traversal = await fetch(BASE + '/%2e%2e/server.js');
    check('path traversal blocked', traversal.status === 403 || traversal.status === 404);

    console.log('== delete ==');
    const adminLettersJson = JSON.parse(adminLetters);
    const delLetter = await fetch(
      BASE + '/api/admin/letters/' + adminLettersJson.letters[0].id,
      { method: 'DELETE', headers: { 'x-admin-token': TOKEN } });
    check('admin delete letter ok', delLetter.status === 200);
    const afterDelLetter = await (await fetch(BASE + '/api/letters')).json();
    check('letter count after delete = 1', afterDelLetter.count === 1);
    const delOrn = await fetch(BASE + '/api/admin/ornaments/' + third.json.ornament.id, {
      method: 'DELETE', headers: { 'x-admin-token': TOKEN },
    });
    check('admin delete ornament ok', delOrn.status === 200);

    console.log('== persistence across restart ==');
    const countBefore = (await (await fetch(BASE + '/api/health')).json()).count;
    server.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 400));
    server = startServer();
    const health2 = await waitHealth();
    check('ornaments survive restart', health2.count === countBefore,
      `${health2.count} vs ${countBefore}`);
    check('letters survive restart', health2.letterCount === 1);
    const adminLetters2 = await (await fetch(BASE + '/api/admin/letters',
      { headers: { 'x-admin-token': TOKEN } })).text();
    check('surviving letter readable by admin', adminLetters2.includes(LETTER_NAME));
    // Quiz secret persisted in DATA_DIR: pre-restart token still valid.
    const afterRestart = await postOrnament({
      type: 'gift', color: 'pink', theta: 2, height: 0.6, radius: 1.04,
      anonymous: true, deviceId: dev3, quizToken: pass8.json.token,
    });
    check('quiz token still valid after restart', afterRestart.status === 201,
      JSON.stringify(afterRestart));

    console.log('== photo frame ornaments (T10) ==');
    // Minimal real binary payloads for JPEG / PNG / WebP magic-byte verification
    const REAL_PNG = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489' +
      '0000000d49444154789c63f8cfc0f01f00050001ff899941d00000000049454e44ae426082',
      'hex',
    );
    const REAL_JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');
    const REAL_WEBP = Buffer.concat([
      Buffer.from('RIFF', 'ascii'),
      Buffer.from([0x14, 0x00, 0x00, 0x00]),
      Buffer.from('WEBP', 'ascii'),
      Buffer.from('VP8 ', 'ascii'),
      Buffer.from([0x08, 0x00, 0x00, 0x00, 0, 0, 0, 0, 0, 0, 0, 0]),
    ]);
    const devPhoto = 'device-photo-7777';
    const devPhoto2 = 'device-photo-8888';
    const passPhoto10 = await submitQuiz(devPhoto, 10);
    const passPhoto6 = await submitQuiz(devPhoto2, 6);
    const tokPhoto10 = passPhoto10.json.token;
    const tokPhoto6 = passPhoto6.json.token;

    // Gate & height tier enforced for photo type
    const photoNoTok = await postOrnament({
      type: 'photo', color: 'gold', theta: 0.4, height: 0.3, radius: 1.05,
      anonymous: true, deviceId: devPhoto, photoData: `data:image/jpeg;base64,${REAL_JPEG.toString('base64')}`,
    });
    check('photo without quiz token rejected 403', photoNoTok.status === 403);
    const photoTooHigh = await postOrnament({
      type: 'photo', color: 'gold', theta: 0.4, height: 0.85, radius: 1.05,
      anonymous: true, deviceId: devPhoto2, quizToken: tokPhoto6,
      photoData: `data:image/jpeg;base64,${REAL_JPEG.toString('base64')}`,
    });
    check('photo above height tier rejected 403', photoTooHigh.status === 403 && photoTooHigh.json.code === 'height_tier');

    // Invalid / spoofed / missing / oversized payloads rejected
    const photoMissing = await postOrnament({
      type: 'photo', color: 'gold', theta: 0.4, height: 0.3, radius: 1.05,
      anonymous: true, deviceId: devPhoto, quizToken: tokPhoto10,
    });
    check('photo missing photoData rejected 400', photoMissing.status === 400);
    const fakeSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const photoFakeSvg = await postOrnament({
      type: 'photo', color: 'gold', theta: 0.4, height: 0.3, radius: 1.05,
      anonymous: true, deviceId: devPhoto, quizToken: tokPhoto10,
      photoData: `data:image/png;base64,${fakeSvg.toString('base64')}`,
    });
    check('forged SVG disguised as PNG rejected 400', photoFakeSvg.status === 400);
    const photoHtml = await postOrnament({
      type: 'photo', color: 'gold', theta: 0.4, height: 0.3, radius: 1.05,
      anonymous: true, deviceId: devPhoto, quizToken: tokPhoto10,
      photoData: `data:text/html;base64,${Buffer.from('<h1>hi</h1>').toString('base64')}`,
    });
    check('HTML data URI rejected 400', photoHtml.status === 400);
    const bigJpeg = Buffer.concat([REAL_JPEG.subarray(0, 20), Buffer.alloc(260 * 1024, 0x42)]);
    const photoTooBig = await postOrnament({
      type: 'photo', color: 'gold', theta: 0.4, height: 0.3, radius: 1.05,
      anonymous: true, deviceId: devPhoto, quizToken: tokPhoto10,
      photoData: `data:image/jpeg;base64,${bigJpeg.toString('base64')}`,
    });
    check('photo >256KB decoded rejected 413', photoTooBig.status === 413, JSON.stringify(photoTooBig));
    const hugeBody = await postOrnament({
      type: 'photo', color: 'gold', theta: 0.4, height: 0.3, radius: 1.05,
      anonymous: true, deviceId: devPhoto, quizToken: tokPhoto10,
      photoData: 'A'.repeat(460 * 1024),
    });
    check('ornament body >450KB rejected 413', hugeBody.status === 413, JSON.stringify(hugeBody));

    // Valid JPEG, PNG, WebP uploads (also tests per-device cap of 3 shared with ornaments)
    const upJpg = await postOrnament({
      type: 'photo', color: 'gold', theta: 0.5, height: 0.45, radius: 1.06,
      anonymous: false, name: '拍照达人', deviceId: devPhoto, quizToken: tokPhoto10,
      photoData: `data:image/jpeg;base64,${REAL_JPEG.toString('base64')}`,
    });
    check('valid JPEG photo created 201', upJpg.status === 201, JSON.stringify(upJpg));
    check('photoUrl exposed and photoData/photoFile hidden',
      /^\/api\/photos\/[0-9a-f-]{36}\.jpg$/.test(upJpg.json.ornament.photoUrl || '') &&
      !('photoData' in upJpg.json.ornament) && !('photoFile' in upJpg.json.ornament),
      JSON.stringify(upJpg.json.ornament));
    const jpgRes = await fetch(BASE + upJpg.json.ornament.photoUrl);
    const jpgBytes = Buffer.from(await jpgRes.arrayBuffer());
    check('GET photo JPEG 200 + nosniff + immutable + exact bytes',
      jpgRes.status === 200 &&
      jpgRes.headers.get('content-type') === 'image/jpeg' &&
      jpgRes.headers.get('x-content-type-options') === 'nosniff' &&
      (jpgRes.headers.get('cache-control') || '').includes('immutable') &&
      jpgRes.headers.get('content-disposition') === 'inline' &&
      jpgBytes.equals(REAL_JPEG));
    const jpgHead = await fetch(BASE + upJpg.json.ornament.photoUrl, { method: 'HEAD' });
    check('HEAD photo JPEG 200 with exact Content-Length',
      jpgHead.status === 200 && Number(jpgHead.headers.get('content-length')) === REAL_JPEG.length);

    const upPng = await postOrnament({
      type: 'photo', color: 'red', theta: 1.5, height: 0.4, radius: 1.06,
      anonymous: true, deviceId: devPhoto, quizToken: tokPhoto10,
      photoData: `data:image/png;base64,${REAL_PNG.toString('base64')}`,
    });
    check('valid PNG photo created 201', upPng.status === 201 && (upPng.json.ornament.photoUrl || '').endsWith('.png'));
    const pngRes = await fetch(BASE + upPng.json.ornament.photoUrl);
    const pngBytes = Buffer.from(await pngRes.arrayBuffer());
    check('GET photo PNG exact bytes + image/png',
      pngRes.status === 200 && pngRes.headers.get('content-type') === 'image/png' && pngBytes.equals(REAL_PNG));

    const upWebp = await postOrnament({
      type: 'photo', color: 'silver', theta: 2.5, height: 0.5, radius: 1.06,
      anonymous: true, deviceId: devPhoto, quizToken: tokPhoto10,
      photoData: REAL_WEBP.toString('base64'),
    });
    check('valid raw base64 WebP photo created 201', upWebp.status === 201 && (upWebp.json.ornament.photoUrl || '').endsWith('.webp'));
    const photo4th = await postOrnament({
      type: 'ball', color: 'red', theta: 2.8, height: 0.3, radius: 1.04,
      anonymous: true, deviceId: devPhoto, quizToken: tokPhoto10,
    });
    check('4th ornament after 3 photos rejected 403 (shared cap)', photo4th.status === 403);

    // Non-photo ornament ignores photoData and has no photoUrl
    const ballWithPhoto = await postOrnament({
      type: 'ball', color: 'green', theta: 0.9, height: 0.25, radius: 1.04,
      anonymous: true, deviceId: devPhoto2, quizToken: tokPhoto6,
      photoData: `data:image/jpeg;base64,${REAL_JPEG.toString('base64')}`,
    });
    check('non-photo ornament ignores photoData',
      ballWithPhoto.status === 201 && !('photoUrl' in ballWithPhoto.json.ornament));

    // Photo path traversal blocked
    const badPhoto1 = await fetch(BASE + '/api/photos/..%2fserver.js');
    const badPhoto2 = await fetch(BASE + '/api/photos/not-a-uuid.jpg');
    const badPhoto3 = await fetch(BASE + '/api/photos/00000000-0000-0000-0000-000000000000.jpg');
    check('photo path traversal & bad filename rejected',
      (badPhoto1.status === 400 || badPhoto1.status === 403 || badPhoto1.status === 404) &&
      badPhoto2.status === 400 && badPhoto3.status === 404);

    // Admin list & JSON export include photoUrl
    const adminOrnPhoto = await (await fetch(BASE + '/api/admin/ornaments',
      { headers: { 'x-admin-token': TOKEN } })).json();
    check('admin ornaments include photoUrl',
      adminOrnPhoto.ornaments.some((o) => o.id === upJpg.json.ornament.id && o.photoUrl === upJpg.json.ornament.photoUrl));
    const exportJsonPhoto = await (await fetch(BASE + '/api/admin/export?format=json',
      { headers: { 'x-admin-token': TOKEN } })).text();
    check('JSON export includes photoUrl', exportJsonPhoto.includes(upJpg.json.ornament.photoUrl));
    const exportCsvPhoto = await (await fetch(BASE + '/api/admin/export?format=csv',
      { headers: { 'x-admin-token': TOKEN } })).text();
    check('CSV export keeps header compatible',
      exportCsvPhoto.includes('kind,id,type,color,score,anonymous,name,text,createdAt') && exportCsvPhoto.includes(',photo,'));

    // Restart persistence for uploaded photo
    server.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 400));
    server = startServer();
    await waitHealth();
    const afterRestartPhoto = await fetch(BASE + upJpg.json.ornament.photoUrl);
    const afterRestartBytes = Buffer.from(await afterRestartPhoto.arrayBuffer());
    check('uploaded photo survives server restart with exact bytes',
      afterRestartPhoto.status === 200 && afterRestartBytes.equals(REAL_JPEG));

    // Delete cascades to disk file
    const delPhoto = await fetch(BASE + '/api/admin/ornaments/' + upJpg.json.ornament.id, {
      method: 'DELETE', headers: { 'x-admin-token': TOKEN },
    });
    check('admin delete photo ornament 200', delPhoto.status === 200);
    const afterDelPhoto = await fetch(BASE + upJpg.json.ornament.photoUrl);
    check('deleted photo file returns 404 (no orphan)', afterDelPhoto.status === 404);

    console.log('== admin settings: cabin password + quiz editor (T17) ==');
    const adminPut = async (pathname, body, token = TOKEN) => {
      const hdrs = { 'Content-Type': 'application/json' };
      if (token) hdrs['x-admin-token'] = token;
      const r = await fetch(BASE + pathname, {
        method: 'PUT', headers: hdrs, body: JSON.stringify(body),
      });
      return { status: r.status, json: await r.json().catch(() => ({})) };
    };
    const noTokQuizGet = await fetch(BASE + '/api/admin/quiz');
    const noTokQuizPut = await adminPut('/api/admin/quiz', { passScore: 1, questions: [] }, '');
    const noTokCabinGet = await fetch(BASE + '/api/admin/cabin');
    const noTokCabinPut = await adminPut('/api/admin/cabin', { password: '654321' }, '');
    check('admin quiz/cabin unauthenticated -> 401',
      noTokQuizGet.status === 401 && noTokQuizPut.status === 401 &&
      noTokCabinGet.status === 401 && noTokCabinPut.status === 401);

    const badTokenQuiz = await fetch(BASE + '/api/admin/quiz', { headers: { 'x-admin-token': 'wrong' } });
    const badTokenCabin = await fetch(BASE + '/api/admin/cabin', { headers: { 'x-admin-token': 'wrong' } });
    check('admin quiz/cabin wrong token -> 401',
      badTokenQuiz.status === 401 && badTokenCabin.status === 401);

    // Cabin status endpoint never leaks hash or plaintext
    const cabinStatus1 = await fetch(BASE + '/api/admin/cabin', { headers: { 'x-admin-token': TOKEN } });
    const cabinStatus1Text = await cabinStatus1.text();
    check('GET /api/admin/cabin returns configured only',
      cabinStatus1.status === 200 &&
      JSON.parse(cabinStatus1Text).configured === true &&
      !cabinStatus1Text.includes(CABIN_PIN) &&
      !cabinStatus1Text.includes(CABIN_HASH));

    // Invalid cabin passwords rejected 400
    const badPin1 = await adminPut('/api/admin/cabin', { password: '12345' });
    const badPin2 = await adminPut('/api/admin/cabin', { password: '1234567' });
    const badPin3 = await adminPut('/api/admin/cabin', { password: 'abcdef' });
    const badPin4 = await adminPut('/api/admin/cabin', { password: 654321 });
    check('PUT /api/admin/cabin rejects non-6-digit values (400)',
      badPin1.status === 400 && badPin2.status === 400 &&
      badPin3.status === 400 && badPin4.status === 400);

    // Valid cabin password update persists hash only & takes effect immediately
    const NEW_PIN = '654321';
    const NEW_PIN_HASH = crypto.createHash('sha256').update(NEW_PIN).digest('hex');
    const cabinUpdate = await adminPut('/api/admin/cabin', { password: NEW_PIN });
    check('PUT /api/admin/cabin accepts valid 6-digit PIN (200)',
      cabinUpdate.status === 200 && cabinUpdate.json.ok === true && cabinUpdate.json.configured === true);
    const cabinDiskRaw = fs.readFileSync(CABIN_FILE, 'utf8');
    const cabinDisk = JSON.parse(cabinDiskRaw);
    check('cabin.json stores SHA-256 hash only (no plaintext)',
      !cabinDiskRaw.includes(NEW_PIN) &&
      cabinDisk.passwordHash === NEW_PIN_HASH &&
      /^[0-9a-f]{64}$/.test(cabinDisk.passwordHash));
    const oldPinAfter = await post('/api/cabin/letters', { password: CABIN_PIN });
    const newPinLive = await post('/api/cabin/letters', { password: NEW_PIN });
    check('new cabin PIN works immediately without restart (old rejected)',
      oldPinAfter.status === 401 && newPinLive.status === 200 && newPinLive.json.count === 1);

    // Admin quiz GET includes answers
    const adminQuizGet = await (await fetch(BASE + '/api/admin/quiz', {
      headers: { 'x-admin-token': TOKEN },
    })).json();
    check('GET /api/admin/quiz returns full quiz with answers',
      adminQuizGet.total === 10 &&
      adminQuizGet.passScore === 5 &&
      adminQuizGet.questions.every((q) => typeof q.answer === 'string' && q.answer.length > 0));

    // Invalid quiz updates rejected 400 without corrupting live quiz
    const emptyQuiz = await adminPut('/api/admin/quiz', { passScore: 1, questions: [] });
    const badAnswerQuiz = await adminPut('/api/admin/quiz', {
      passScore: 1,
      questions: [{
        id: 'q1', text: '测试题', answer: 'nonexistent',
        options: [{ id: 'a', text: '选项A' }, { id: 'b', text: '选项B' }],
      }],
    });
    const badPassQuizLow = await adminPut('/api/admin/quiz', {
      passScore: 0,
      questions: [{
        id: 'q1', text: '测试题', answer: 'a',
        options: [{ id: 'a', text: '选项A' }, { id: 'b', text: '选项B' }],
      }],
    });
    const badPassQuizHigh = await adminPut('/api/admin/quiz', {
      passScore: 2,
      questions: [{
        id: 'q1', text: '测试题', answer: 'a',
        options: [{ id: 'a', text: '选项A' }, { id: 'b', text: '选项B' }],
      }],
    });
    const badPassQuizFloat = await adminPut('/api/admin/quiz', {
      passScore: 1.5,
      questions: [{
        id: 'q1', text: '测试题', answer: 'a',
        options: [{ id: 'a', text: '选项A' }, { id: 'b', text: '选项B' }],
      }],
    });
    const badOptCountQuiz = await adminPut('/api/admin/quiz', {
      passScore: 1,
      questions: [{
        id: 'q1', text: '测试题', answer: 'a',
        options: [{ id: 'a', text: '只有一项' }],
      }],
    });
    check('PUT /api/admin/quiz rejects empty/bad-answer/bad-passScore/bad-options (400)',
      emptyQuiz.status === 400 && badAnswerQuiz.status === 400 &&
      badPassQuizLow.status === 400 && badPassQuizHigh.status === 400 &&
      badPassQuizFloat.status === 400 && badOptCountQuiz.status === 400);
    const quizStillOld = await (await fetch(BASE + '/api/quiz')).json();
    check('rejected quiz updates leave live quiz intact', quizStillOld.total === 10);

    // Valid quiz update takes effect immediately (3 questions, passScore 2)
    const newQuizPayload = {
      passScore: 2,
      questions: [
        {
          id: 't1', text: '新问题一：圣诞节是几月？', answer: 'b',
          options: [
            { id: 'a', text: '十一月' }, { id: 'b', text: '十二月' },
            { id: 'c', text: '一月' }, { id: 'd', text: '二月' },
          ],
        },
        {
          id: 't2', text: '新问题二：树顶是什么？', answer: 'a',
          options: [
            { id: 'a', text: '星星' }, { id: 'b', text: '雨伞' },
            { id: 'c', text: '南瓜' }, { id: 'd', text: '闹钟' },
          ],
        },
        {
          id: 't3', text: '新问题三：驯鹿拉什么？', answer: 'c',
          options: [
            { id: 'a', text: '潜艇' }, { id: 'b', text: '火车' },
            { id: 'c', text: '雪橇' }, { id: 'd', text: '气球' },
          ],
        },
      ],
    };
    const saveQuizRes = await adminPut('/api/admin/quiz', newQuizPayload);
    check('PUT /api/admin/quiz saves valid 3-question quiz (200)',
      saveQuizRes.status === 200 && saveQuizRes.json.ok === true &&
      saveQuizRes.json.total === 3 && saveQuizRes.json.passScore === 2);

    const liveQuizRes = await fetch(BASE + '/api/quiz');
    const liveQuizText = await liveQuizRes.text();
    const liveQuiz = JSON.parse(liveQuizText);
    check('GET /api/quiz reflects new quiz immediately with NO answer leak',
      liveQuiz.total === 3 && liveQuiz.passScore === 2 &&
      liveQuiz.questions.some((q) => q.text.includes('新问题一')) &&
      !liveQuizText.includes('"answer"'));

    const devNewQuiz = 'device-t17-9999';
    const failNew = await post('/api/quiz/submit', {
      deviceId: devNewQuiz, answers: { t1: 'b', t2: 'b', t3: 'a' },
    });
    const passNew2 = await post('/api/quiz/submit', {
      deviceId: devNewQuiz, answers: { t1: 'b', t2: 'a', t3: 'a' },
    });
    const passNew3 = await post('/api/quiz/submit', {
      deviceId: devNewQuiz, answers: { t1: 'b', t2: 'a', t3: 'c' },
    });
    check('quiz submit scores against new answers immediately',
      failNew.json.passed === false && failNew.json.score === 1 &&
      passNew2.json.passed === true && passNew2.json.score === 2 &&
      typeof passNew2.json.maxHeight === 'number' && typeof passNew2.json.token === 'string' &&
      passNew3.json.passed === true && passNew3.json.maxHeight === 1);

    const ornWithNewQuizTok = await postOrnament({
      type: 'star', color: 'gold', theta: 1.8, height: 0.9, radius: 1.04,
      anonymous: true, deviceId: devNewQuiz, quizToken: passNew3.json.token,
    });
    check('new quiz token unlocks ornament placement (201)', ornWithNewQuizTok.status === 201);

    // Restart server: CABIN_FILE overrides old CABIN_PASSWORD_HASH env var,
    // and updated QUIZ_FILE remains persisted.
    server.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 400));
    server = startServer();
    await waitHealth();

    const oldPinAfterRestart = await post('/api/cabin/letters', { password: CABIN_PIN });
    const newPinAfterRestart = await post('/api/cabin/letters', { password: NEW_PIN });
    check('cabin.json overrides env var after restart',
      oldPinAfterRestart.status === 401 && newPinAfterRestart.status === 200);

    const quizAfterRestart = await (await fetch(BASE + '/api/quiz')).json();
    check('updated quiz persists after server restart',
      quizAfterRestart.total === 3 && quizAfterRestart.passScore === 2 &&
      quizAfterRestart.questions.some((q) => q.id === 't3'));
  } finally {
    server.kill('SIGTERM');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  console.log(`\nRESULT: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
