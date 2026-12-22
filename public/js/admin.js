// Admin console: ornaments, letters, cabin password, and quiz editor.
// Every string that comes from the server is written with textContent or input value.
import { icon } from './icons.js?v=20261220b';

const $ = (id) => document.getElementById(id);
const tokenInput = $('token');
const msg = $('msg');
const list = $('list');
const settingsBox = $('settings');
const TYPE_LABEL = { ball: '彩球', star: '星星', bell: '铃铛', snowflake: '雪花', gift: '礼物盒', candy: '拐杖糖', photo: '相框' };
const PHOTO_URL_RE = /^\/api\/photos\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
const COLOR_LABEL = { red: '圣诞红', gold: '香槟金', silver: '银白', blue: '冰蓝', pink: '樱粉', green: '松绿', purple: '紫晶', white: '珍珠白' };
const OPT_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const DEFAULT_OPT_IDS = ['a', 'b', 'c', 'd', 'e', 'f'];
const MAX_QUESTIONS = 20;

let tab = 'ornaments';
let cache = { ornaments: [], letters: [], cabinConfigured: false, quiz: { passScore: 5, questions: [] } };
let quizDraft = { passScore: 5, questions: [] };
let settingsRefs = null;

function token() { return sessionStorage.getItem('xtree-admin') || ''; }
function headers(json = false) {
  const h = { 'x-admin-token': token() };
  if (json) h['Content-Type'] = 'application/json';
  return h;
}
function fmtTime(iso) { return new Date(iso).toLocaleString('zh-CN', { hour12: false }); }
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text; // textContent: XSS-safe
  return e;
}
function tag(parent, cls, label) { parent.appendChild(el('span', 'tag ' + cls, label)); }
function iconButton(cls, name, label) {
  const b = el('button', cls);
  b.type = 'button';
  b.appendChild(icon(name));
  b.appendChild(el('span', null, label));
  return b;
}
function setFeedback(node, text, kind = '') {
  if (!node) return;
  node.textContent = text || '';
  node.className = 'inline-msg' + (kind ? ' ' + kind : '');
}
function cloneQuiz(q) {
  const questions = Array.isArray(q && q.questions) ? q.questions.map((item, i) => ({
    id: typeof item.id === 'string' && item.id ? item.id : `q${i + 1}`,
    text: typeof item.text === 'string' ? item.text : '',
    options: Array.isArray(item.options) ? item.options.map((o, j) => ({
      id: typeof o.id === 'string' && o.id ? o.id : (DEFAULT_OPT_IDS[j] || `o${j + 1}`),
      text: typeof o.text === 'string' ? o.text : '',
    })) : [],
    answer: typeof item.answer === 'string' ? item.answer : '',
  })) : [];
  const rawPass = q && Number.isInteger(q.passScore) ? q.passScore : Math.ceil(Math.max(1, questions.length) / 2);
  const passScore = questions.length ? Math.min(questions.length, Math.max(1, rawPass)) : 1;
  return { passScore, questions };
}
function nextQuestionId(questions) {
  const used = new Set(questions.map((q) => q.id));
  let n = questions.length + 1;
  while (used.has(`q${n}`)) n++;
  return `q${n}`;
}
function makeBlankQuestion(questions) {
  return {
    id: nextQuestionId(questions),
    text: '',
    options: [0, 1, 2, 3].map((j) => ({ id: DEFAULT_OPT_IDS[j], text: '' })),
    answer: 'a',
  };
}

function render() {
  $('tabOrnaments').className = 'tab' + (tab === 'ornaments' ? ' active' : '');
  $('tabLetters').className = 'tab' + (tab === 'letters' ? ' active' : '');
  $('tabSettings').className = 'tab' + (tab === 'settings' ? ' active' : '');
  $('stats').textContent =
    `共 ${cache.ornaments.length} 个装饰 · 信箱里 ${cache.letters.length} 封信`;
  if (tab === 'settings') {
    list.classList.add('is-hidden');
    settingsBox.classList.remove('is-hidden');
    ensureSettingsView();
    syncCabinStatus();
    renderQuizEditor();
    return;
  }
  settingsBox.classList.add('is-hidden');
  list.classList.remove('is-hidden');
  list.textContent = '';
  if (tab === 'ornaments') renderOrnaments(); else renderLetters();
}

function deleteButton(what, id, label) {
  const del = iconButton('danger', 'trash', '删除');
  del.addEventListener('click', () => {
    if (!confirm(`确定删除这${label}吗？`)) return;
    fetch(`/api/admin/${what}/${encodeURIComponent(id)}`, { method: 'DELETE', headers: headers() })
      .then((r) => { if (!r.ok) throw new Error('删除失败'); load(); })
      .catch((e) => { msg.textContent = e.message; });
  });
  return del;
}

function renderOrnaments() {
  if (!cache.ornaments.length) { list.textContent = '还没有装饰。'; return; }
  cache.ornaments.slice().reverse().forEach((o) => {
    const card = el('div', 'card');
    card.appendChild(el('div', 'meta',
      `${TYPE_LABEL[o.type] || o.type} · ${COLOR_LABEL[o.color] || o.color}` +
      ` · 高度 ${Math.round(o.height * 100)}% · ${fmtTime(o.createdAt)}`));
    const who = o.anonymous ? '一位神秘朋友' : (o.name || '');
    card.appendChild(el('div', 'text',
      o.system ? (o.blessing || '圣诞老人挂的欢迎装饰')
        : `由 ${who} 挂上${o.blessing ? `（旧版祝福：${o.blessing}）` : ''}`));
    if (o.type === 'photo' && typeof o.photoUrl === 'string' && PHOTO_URL_RE.test(o.photoUrl)) {
      const img = document.createElement('img');
      img.src = o.photoUrl;
      img.alt = '挂饰相片';
      img.width = 76;
      img.height = 76;
      img.loading = 'lazy';
      img.className = 'orn-photo-thumb';
      card.appendChild(img);
    }
    const foot = el('div', 'foot');
    const tags = el('div');
    if (typeof o.score === 'number') tag(tags, 'score', `答对 ${o.score} 题`);
    tag(tags, 'anon', o.anonymous ? '匿名' : `实名：${o.name || ''}`);
    if (o.system) tag(tags, 'sys', '系统欢迎');
    foot.appendChild(tags);
    foot.appendChild(deleteButton('ornaments', o.id, '个装饰'));
    card.appendChild(foot);
    list.appendChild(card);
  });
}

function renderLetters() {
  if (!cache.letters.length) { list.textContent = '信箱还是空的。'; return; }
  cache.letters.slice().reverse().forEach((l) => {
    const card = el('div', 'card');
    const meta = el('div', 'meta');
    meta.appendChild(icon('mail'));
    meta.appendChild(document.createTextNode(fmtTime(l.createdAt)));
    card.appendChild(meta);
    card.appendChild(el('div', 'text', l.text));
    const foot = el('div', 'foot');
    const tags = el('div');
    tag(tags, 'anon', l.anonymous ? '匿名' : `实名：${l.name || ''}`);
    foot.appendChild(tags);
    foot.appendChild(deleteButton('letters', l.id, '封信'));
    card.appendChild(foot);
    list.appendChild(card);
  });
}

function ensureSettingsView() {
  if (settingsRefs) return;
  settingsBox.textContent = '';

  // Card 1: Cabin 6-digit password
  const cabinCard = el('section', 'card settings-card');
  const cabinHead = el('div', 'card-head');
  cabinHead.appendChild(el('h2', 'section-title', '小屋密码'));
  const cabinStatus = el('span', 'status-badge is-warn', '未设置');
  cabinStatus.id = 'cabinStatus';
  cabinHead.appendChild(cabinStatus);
  cabinCard.appendChild(cabinHead);

  const cabinForm = document.createElement('form');
  cabinForm.className = 'cabin-form';
  cabinForm.noValidate = true;

  const cabinPwInput = document.createElement('input');
  cabinPwInput.id = 'cabinPwInput';
  cabinPwInput.className = 'cabin-input';
  cabinPwInput.type = 'password';
  cabinPwInput.inputMode = 'numeric';
  cabinPwInput.pattern = '[0-9]{6}';
  cabinPwInput.maxLength = 6;
  cabinPwInput.autocomplete = 'new-password';
  cabinPwInput.placeholder = '6 位数字密码';
  cabinPwInput.setAttribute('aria-label', '小屋 6 位数字密码');

  const cabinSaveBtn = el('button', 'btn btn-primary', '保存密码');
  cabinSaveBtn.id = 'cabinSaveBtn';
  cabinSaveBtn.type = 'submit';

  cabinForm.appendChild(cabinPwInput);
  cabinForm.appendChild(cabinSaveBtn);
  cabinCard.appendChild(cabinForm);

  const cabinMsg = el('p', 'inline-msg');
  cabinMsg.id = 'cabinMsg';
  cabinCard.appendChild(cabinMsg);

  cabinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const password = cabinPwInput.value.trim();
    if (!/^\d{6}$/.test(password)) {
      setFeedback(cabinMsg, '小屋密码必须是 6 位数字。', 'err');
      return;
    }
    cabinSaveBtn.disabled = true;
    setFeedback(cabinMsg, '');
    requestJson('/api/admin/cabin', 'PUT', { password })
      .then(() => {
        cache.cabinConfigured = true;
        cabinPwInput.value = '';
        syncCabinStatus();
        setFeedback(cabinMsg, '小屋密码已保存，免重启即时生效。', 'ok');
      })
      .catch((err) => setFeedback(cabinMsg, err.message, 'err'))
      .finally(() => { cabinSaveBtn.disabled = false; });
  });

  // Card 2: Quiz editor
  const quizCard = el('section', 'card settings-card');
  const quizHead = el('div', 'card-head');
  quizHead.appendChild(el('h2', 'section-title', '答题题库'));
  const quizCountBadge = el('span', 'status-badge is-muted', '共 0 题');
  quizCountBadge.id = 'quizCountBadge';
  quizHead.appendChild(quizCountBadge);
  quizCard.appendChild(quizHead);

  const toolbar = el('div', 'quiz-toolbar');
  const passLabel = el('label', 'pass-field');
  passLabel.setAttribute('for', 'quizPassInput');
  passLabel.appendChild(document.createTextNode('及格题数'));
  const passInput = document.createElement('input');
  passInput.id = 'quizPassInput';
  passInput.className = 'quiz-pass-input';
  passInput.type = 'number';
  passInput.inputMode = 'numeric';
  passInput.min = '1';
  passInput.max = String(MAX_QUESTIONS);
  passInput.setAttribute('aria-label', '及格题数');
  passInput.addEventListener('input', () => {
    const val = parseInt(passInput.value, 10);
    quizDraft.passScore = Number.isNaN(val) ? passInput.value : val;
  });
  passLabel.appendChild(passInput);
  toolbar.appendChild(passLabel);

  const actions = el('div', 'quiz-toolbar-actions');
  const addBtn = iconButton('btn btn-ghost', 'plus', '新增一题');
  addBtn.id = 'addQuestionBtn';
  const saveQuizBtn = el('button', 'btn btn-primary', '保存题库');
  saveQuizBtn.id = 'saveQuizBtn';
  saveQuizBtn.type = 'button';
  actions.appendChild(addBtn);
  actions.appendChild(saveQuizBtn);
  toolbar.appendChild(actions);
  quizCard.appendChild(toolbar);

  const quizMsg = el('p', 'inline-msg');
  quizMsg.id = 'quizMsg';
  quizCard.appendChild(quizMsg);

  const quizList = el('div', 'quiz-list');
  quizList.id = 'quizList';
  quizCard.appendChild(quizList);

  // Collapsible JSON import/export
  const details = document.createElement('details');
  details.className = 'quiz-json';
  details.id = 'quizJsonDetails';
  const summary = el('summary', null, 'JSON 批量导入 / 导出');
  details.appendChild(summary);

  const jsonBody = el('div', 'quiz-json-body');
  const jsonArea = document.createElement('textarea');
  jsonArea.id = 'quizJsonArea';
  jsonArea.spellcheck = false;
  jsonArea.placeholder = '粘贴包含 passScore 与 questions 的 JSON';
  jsonArea.setAttribute('aria-label', '题库 JSON');
  jsonBody.appendChild(jsonArea);

  const jsonActions = el('div', 'quiz-json-actions');
  const loadJsonBtn = el('button', 'btn btn-ghost', '载入当前 JSON');
  loadJsonBtn.id = 'loadQuizJsonBtn';
  loadJsonBtn.type = 'button';
  const importJsonBtn = el('button', 'btn btn-ghost', '导入并覆盖列表');
  importJsonBtn.id = 'importQuizJsonBtn';
  importJsonBtn.type = 'button';
  jsonActions.appendChild(loadJsonBtn);
  jsonActions.appendChild(importJsonBtn);
  jsonBody.appendChild(jsonActions);

  const jsonMsg = el('p', 'inline-msg');
  jsonMsg.id = 'quizJsonMsg';
  jsonBody.appendChild(jsonMsg);
  details.appendChild(jsonBody);
  quizCard.appendChild(details);

  addBtn.addEventListener('click', () => {
    if (quizDraft.questions.length >= MAX_QUESTIONS) {
      setFeedback(quizMsg, `最多只能添加 ${MAX_QUESTIONS} 道题。`, 'err');
      return;
    }
    quizDraft.questions.push(makeBlankQuestion(quizDraft.questions));
    setFeedback(quizMsg, '');
    renderQuizEditor();
    const cards = quizList.querySelectorAll('.quiz-q-input');
    if (cards.length) cards[cards.length - 1].focus();
  });

  saveQuizBtn.addEventListener('click', () => {
    const rawPass = parseInt(passInput.value, 10);
    const payload = {
      passScore: Number.isInteger(rawPass) ? rawPass : passInput.value,
      questions: quizDraft.questions,
    };
    saveQuizBtn.disabled = true;
    setFeedback(quizMsg, '');
    requestJson('/api/admin/quiz', 'PUT', payload)
      .then((data) => {
        cache.quiz = cloneQuiz(data);
        quizDraft = cloneQuiz(data);
        renderQuizEditor();
        setFeedback(quizMsg, '题库已保存，免重启即时生效。', 'ok');
      })
      .catch((err) => setFeedback(quizMsg, err.message, 'err'))
      .finally(() => { saveQuizBtn.disabled = false; });
  });

  loadJsonBtn.addEventListener('click', () => {
    const rawPass = parseInt(passInput.value, 10);
    const out = {
      passScore: Number.isInteger(rawPass) ? rawPass : quizDraft.passScore,
      questions: quizDraft.questions,
    };
    jsonArea.value = JSON.stringify(out, null, 2);
    setFeedback(jsonMsg, '已载入当前题库 JSON。', 'ok');
  });

  importJsonBtn.addEventListener('click', () => {
    let parsed;
    try { parsed = JSON.parse(jsonArea.value.trim()); }
    catch { setFeedback(jsonMsg, 'JSON 格式不对，请检查括号与引号。', 'err'); return; }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.questions) ||
        parsed.questions.length < 1 || parsed.questions.length > MAX_QUESTIONS) {
      setFeedback(jsonMsg, `JSON 需包含 1 到 ${MAX_QUESTIONS} 道 questions。`, 'err');
      return;
    }
    quizDraft = cloneQuiz(parsed);
    renderQuizEditor();
    setFeedback(jsonMsg, '已导入到编辑列表，确认无误后点击「保存题库」。', 'ok');
    setFeedback(quizMsg, '');
  });

  settingsBox.appendChild(cabinCard);
  settingsBox.appendChild(quizCard);

  settingsRefs = {
    cabinStatus, cabinPwInput, cabinMsg,
    quizCountBadge, passInput, quizMsg, quizList, jsonArea, jsonMsg,
  };
}

function syncCabinStatus() {
  if (!settingsRefs) return;
  const ok = Boolean(cache.cabinConfigured);
  settingsRefs.cabinStatus.textContent = ok ? '已设置' : '未设置';
  settingsRefs.cabinStatus.className = 'status-badge ' + (ok ? 'is-ok' : 'is-warn');
}

function renderQuizEditor() {
  if (!settingsRefs) return;
  const { quizCountBadge, passInput, quizList, quizMsg } = settingsRefs;
  const qs = quizDraft.questions;
  quizCountBadge.textContent = `共 ${qs.length} 题`;
  passInput.max = String(Math.max(1, qs.length));
  passInput.value = String(quizDraft.passScore ?? Math.ceil(Math.max(1, qs.length) / 2));
  quizList.textContent = '';

  qs.forEach((q, i) => {
    const card = el('div', 'quiz-card');
    const head = el('div', 'quiz-card-head');
    head.appendChild(el('span', 'quiz-num', `第 ${i + 1} 题`));
    const delBtn = iconButton('danger', 'trash', '删除');
    delBtn.setAttribute('aria-label', `删除第 ${i + 1} 题`);
    delBtn.addEventListener('click', () => {
      if (qs.length <= 1) {
        setFeedback(quizMsg, '题库至少需要保留 1 道题。', 'err');
        return;
      }
      qs.splice(i, 1);
      if (typeof quizDraft.passScore === 'number' && quizDraft.passScore > qs.length) {
        quizDraft.passScore = qs.length;
      }
      setFeedback(quizMsg, '');
      renderQuizEditor();
    });
    head.appendChild(delBtn);
    card.appendChild(head);

    const qInput = document.createElement('input');
    qInput.className = 'quiz-q-input';
    qInput.type = 'text';
    qInput.maxLength = 120;
    qInput.placeholder = '输入题干';
    qInput.value = q.text || '';
    qInput.setAttribute('aria-label', `第 ${i + 1} 题题干`);
    qInput.addEventListener('input', () => { q.text = qInput.value; });
    card.appendChild(qInput);

    const optsBox = el('div', 'quiz-opts');
    const pickButtons = [];
    q.options.forEach((opt, j) => {
      const letter = OPT_LETTERS[j] || String(j + 1);
      const row = el('div', 'quiz-opt-row');
      const isAns = q.answer === opt.id;
      const pick = el('button', 'opt-pick' + (isAns ? ' is-answer' : ''), letter);
      pick.type = 'button';
      pick.setAttribute('aria-pressed', isAns ? 'true' : 'false');
      pick.setAttribute('aria-label', `将第 ${i + 1} 题选项 ${letter} 设为正确答案`);
      pick.addEventListener('click', () => {
        q.answer = opt.id;
        pickButtons.forEach(({ btn, id }) => {
          const active = id === opt.id;
          btn.className = 'opt-pick' + (active ? ' is-answer' : '');
          btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
      });
      pickButtons.push({ btn: pick, id: opt.id });

      const optInput = document.createElement('input');
      optInput.className = 'quiz-opt-input';
      optInput.type = 'text';
      optInput.maxLength = 60;
      optInput.placeholder = `选项 ${letter}`;
      optInput.value = opt.text || '';
      optInput.setAttribute('aria-label', `第 ${i + 1} 题选项 ${letter}`);
      optInput.addEventListener('input', () => { opt.text = optInput.value; });

      row.appendChild(pick);
      row.appendChild(optInput);
      optsBox.appendChild(row);
    });
    card.appendChild(optsBox);
    quizList.appendChild(card);
  });
}

function requestJson(path, method = 'GET', body) {
  const opts = { method, headers: headers(body !== undefined), cache: 'no-store' };
  if (body !== undefined) opts.body = JSON.stringify(body);
  return fetch(path, opts).then(async (r) => {
    const data = await r.json().catch(() => ({}));
    if (r.status === 401) throw new Error(data.error || '管理口令不正确。');
    if (r.status === 503) throw new Error(data.error || '服务器还没配置 ADMIN_TOKEN。');
    if (!r.ok) throw new Error(data.error || `请求失败（${r.status}）。`);
    return data;
  });
}

function load() {
  msg.textContent = '';
  Promise.all([
    requestJson('/api/admin/ornaments'),
    requestJson('/api/admin/letters'),
    requestJson('/api/admin/cabin'),
    requestJson('/api/admin/quiz'),
  ])
    .then(([ornData, letterData, cabinData, quizData]) => {
      cache.ornaments = ornData.ornaments;
      cache.letters = letterData.letters;
      cache.cabinConfigured = Boolean(cabinData.configured);
      cache.quiz = cloneQuiz(quizData);
      quizDraft = cloneQuiz(quizData);
      $('tools').classList.remove('is-hidden');
      $('tabs').classList.remove('is-hidden');
      render();
    })
    .catch((e) => { msg.textContent = e.message; });
}

function download(format) {
  fetch('/api/admin/export?format=' + format, { headers: headers() })
    .then((r) => { if (!r.ok) throw new Error('导出失败'); return r.blob(); })
    .then((blob) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'christmas-tree-export.' + format;
      a.click();
      URL.revokeObjectURL(a.href);
    })
    .catch((e) => { msg.textContent = e.message; });
}

$('loginBtn').addEventListener('click', () => {
  sessionStorage.setItem('xtree-admin', tokenInput.value.trim());
  load();
});
tokenInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('loginBtn').click(); });
$('refreshBtn').addEventListener('click', load);
$('exportJson').addEventListener('click', () => download('json'));
$('exportCsv').addEventListener('click', () => download('csv'));
$('tabOrnaments').addEventListener('click', () => { tab = 'ornaments'; render(); });
$('tabLetters').addEventListener('click', () => { tab = 'letters'; render(); });
$('tabSettings').addEventListener('click', () => { tab = 'settings'; render(); });
$('logoutBtn').addEventListener('click', () => {
  sessionStorage.removeItem('xtree-admin');
  cache = { ornaments: [], letters: [], cabinConfigured: false, quiz: { passScore: 5, questions: [] } };
  quizDraft = { passScore: 5, questions: [] };
  settingsRefs = null;
  list.textContent = '';
  settingsBox.textContent = '';
  settingsBox.classList.add('is-hidden');
  list.classList.remove('is-hidden');
  $('tools').classList.add('is-hidden');
  $('tabs').classList.add('is-hidden');
});
if (token()) load();
