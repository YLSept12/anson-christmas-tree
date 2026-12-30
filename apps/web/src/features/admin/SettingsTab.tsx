import {
  type AdminAnnualGingerbread,
  type AdminPasskeyInfo,
  GINGERBREAD_SCARF_META,
  type GingerbreadScarfColor,
  MAX_GINGERBREAD_BLESSING_LEN,
  MAX_GINGERBREAD_NAME_LEN,
  MAX_GINGERBREAD_YEAR,
  MIN_GINGERBREAD_YEAR,
  type QuizConfig,
  type QuizQuestion,
  WEATHER_KINDS,
  WEATHER_PRESETS,
  getFestivalClockState,
  quizConfigSchema,
} from '@anson-tree/shared';
import { startRegistration } from '@simplewebauthn/browser';
import { useState } from 'preact/hooks';
import {
  beginPasskeyRegister,
  deleteAdminGingerbread,
  deletePasskey,
  saveAdminCabin,
  saveAdminGingerbread,
  saveAdminQuiz,
  verifyPasskeyRegister,
} from '../../core/admin-api.js';
import { Icon } from '../../ui/Icons.js';
import { formatAdminTime, supportsPasskeys } from './helpers.js';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;

interface SettingsTabProps {
  readonly passkeys: readonly AdminPasskeyInfo[];
  readonly cabinConfigured: boolean;
  readonly quiz: QuizConfig;
  readonly gingerbreadItems: readonly AdminAnnualGingerbread[];
  readonly onPasskeysChanged: () => Promise<void>;
  readonly onCabinChanged: (configured: boolean) => void;
  readonly onQuizChanged: (quiz: QuizConfig) => void;
  readonly onGingerbreadChanged: (items: readonly AdminAnnualGingerbread[]) => void;
}

function makeOptionId(index: number): string {
  return (LETTERS[index] ?? String(index + 1)).toLowerCase();
}

function cloneQuiz(cfg: QuizConfig): QuizConfig {
  return {
    passScore: cfg.passScore,
    questions: cfg.questions.map((q) => ({
      id: q.id,
      text: q.text,
      answer: q.answer,
      options: q.options.map((o) => ({ id: o.id, text: o.text })),
    })),
  };
}

export function SettingsTab({
  passkeys,
  cabinConfigured,
  quiz,
  gingerbreadItems,
  onPasskeysChanged,
  onCabinChanged,
  onQuizChanged,
  onGingerbreadChanged,
}: SettingsTabProps) {
  const defaultYear = getFestivalClockState(Date.now()).year;
  const initialCurrent = gingerbreadItems.find((item) => item.year === defaultYear);

  // ---- Annual Gingerbread ----
  const [gbYear, setGbYear] = useState<number>(initialCurrent?.year ?? defaultYear);
  const [gbName, setGbName] = useState<string>(initialCurrent?.name ?? '');
  const [gbScarf, setGbScarf] = useState<GingerbreadScarfColor>(
    initialCurrent?.scarfColor ?? 'crimson',
  );
  const [gbBlessing, setGbBlessing] = useState<string>(initialCurrent?.blessing ?? '');
  const [gbEnabled, setGbEnabled] = useState<boolean>(initialCurrent?.enabled ?? true);
  const [gbBusy, setGbBusy] = useState(false);
  const [gbMsg, setGbMsg] = useState<{ text: string; err: boolean } | null>(null);

  // ---- Passkey ----
  const canPasskey = supportsPasskeys();
  const [pkLabel, setPkLabel] = useState('');
  const [pkBusy, setPkBusy] = useState(false);
  const [pkMsg, setPkMsg] = useState<{ text: string; err: boolean } | null>(null);

  // ---- Cabin PIN ----
  const [cabinPin, setCabinPin] = useState('');
  const [cabinBusy, setCabinBusy] = useState(false);
  const [cabinMsg, setCabinMsg] = useState<{ text: string; err: boolean } | null>(null);

  // ---- Quiz editor ----
  const [draft, setDraft] = useState<QuizConfig>(() => cloneQuiz(quiz));
  const [jsonText, setJsonText] = useState(() => JSON.stringify(quiz, null, 2));
  const [quizBusy, setQuizBusy] = useState(false);
  const [quizMsg, setQuizMsg] = useState<{ text: string; err: boolean } | null>(null);

  const handleRegisterPasskey = async () => {
    setPkMsg(null);
    setPkBusy(true);
    try {
      const { challengeId, options } = await beginPasskeyRegister();
      const response = await startRegistration({ optionsJSON: options });
      await verifyPasskeyRegister({
        challengeId,
        label: pkLabel.trim() || undefined,
        response,
      });
      setPkLabel('');
      await onPasskeysChanged();
      setPkMsg({ text: '通行密钥已绑定。', err: false });
    } catch (err) {
      setPkMsg({
        text: err instanceof Error ? err.message : '绑定通行密钥失败。',
        err: true,
      });
    } finally {
      setPkBusy(false);
    }
  };

  const handleDeletePasskey = async (id: string) => {
    setPkMsg(null);
    setPkBusy(true);
    try {
      await deletePasskey(id);
      await onPasskeysChanged();
      setPkMsg({ text: '已解绑该通行密钥。', err: false });
    } catch (err) {
      setPkMsg({
        text: err instanceof Error ? err.message : '解绑失败。',
        err: true,
      });
    } finally {
      setPkBusy(false);
    }
  };

  const handleSaveCabin = async (e: Event) => {
    e.preventDefault();
    setCabinMsg(null);
    const clean = cabinPin.replace(/\D/g, '');
    if (clean.length !== 6) {
      setCabinMsg({ text: '小屋密码必须是 6 位数字。', err: true });
      return;
    }
    setCabinBusy(true);
    try {
      const res = await saveAdminCabin(clean);
      setCabinPin('');
      onCabinChanged(res.configured);
      setCabinMsg({ text: '小屋密码已更新并即时生效。', err: false });
    } catch (err) {
      setCabinMsg({
        text: err instanceof Error ? err.message : '保存小屋密码失败。',
        err: true,
      });
    } finally {
      setCabinBusy(false);
    }
  };

  const updateDraft = (next: QuizConfig) => {
    setDraft(next);
    setJsonText(JSON.stringify(next, null, 2));
    setQuizMsg(null);
  };

  const handleAddQuestion = () => {
    const nextIdx = draft.questions.length + 1;
    const newQuestion: QuizQuestion = {
      id: `q-${Date.now().toString(36)}-${nextIdx}`,
      text: '',
      options: [
        { id: 'a', text: '' },
        { id: 'b', text: '' },
        { id: 'c', text: '' },
        { id: 'd', text: '' },
      ],
      answer: 'a',
    };
    updateDraft({
      ...draft,
      questions: [...draft.questions, newQuestion],
    });
  };

  const handleRemoveQuestion = (qIndex: number) => {
    if (draft.questions.length <= 1) {
      setQuizMsg({ text: '题库至少需要保留 1 道题。', err: true });
      return;
    }
    const questions = draft.questions.filter((_, i) => i !== qIndex);
    updateDraft({
      passScore: Math.min(draft.passScore, questions.length),
      questions,
    });
  };

  const handleQuestionText = (qIndex: number, text: string) => {
    const questions = draft.questions.map((q, i) => (i === qIndex ? { ...q, text } : q));
    updateDraft({ ...draft, questions });
  };

  const handleOptionText = (qIndex: number, oIndex: number, text: string) => {
    const questions = draft.questions.map((q, i) => {
      if (i !== qIndex) return q;
      const options = q.options.map((o, j) => (j === oIndex ? { ...o, text } : o));
      return { ...q, options };
    });
    updateDraft({ ...draft, questions });
  };

  const handleSelectAnswer = (qIndex: number, optionId: string) => {
    const questions = draft.questions.map((q, i) =>
      i === qIndex ? { ...q, answer: optionId } : q,
    );
    updateDraft({ ...draft, questions });
  };

  const handleAddOption = (qIndex: number) => {
    const questions = draft.questions.map((q, i) => {
      if (i !== qIndex || q.options.length >= 6) return q;
      const used = new Set(q.options.map((o) => o.id));
      let nextId = makeOptionId(q.options.length);
      let k = 0;
      while (used.has(nextId)) {
        nextId = makeOptionId(k++);
      }
      return { ...q, options: [...q.options, { id: nextId, text: '' }] };
    });
    updateDraft({ ...draft, questions });
  };

  const handleRemoveOption = (qIndex: number, oIndex: number) => {
    const questions = draft.questions.map((q, i) => {
      if (i !== qIndex || q.options.length <= 2) return q;
      const removed = q.options[oIndex];
      const options = q.options.filter((_, j) => j !== oIndex);
      const answer = removed && q.answer === removed.id ? (options[0]?.id ?? 'a') : q.answer;
      return { ...q, options, answer };
    });
    updateDraft({ ...draft, questions });
  };

  const handleApplyJson = () => {
    setQuizMsg(null);
    try {
      const raw: unknown = JSON.parse(jsonText);
      const parsed = quizConfigSchema.safeParse(raw);
      if (!parsed.success) {
        setQuizMsg({ text: 'JSON 题库格式不合法，请检查字段与答案 ID。', err: true });
        return;
      }
      updateDraft(parsed.data);
      setQuizMsg({ text: '已导入 JSON 到编辑器，点击「保存题库」生效。', err: false });
    } catch {
      setQuizMsg({ text: 'JSON 解析失败，请检查语法。', err: true });
    }
  };

  const handleSaveQuiz = async () => {
    setQuizMsg(null);
    const parsed = quizConfigSchema.safeParse(draft);
    if (!parsed.success) {
      setQuizMsg({ text: '请确保每道题题干与选项非空、且及格题数不超过总题数。', err: true });
      return;
    }
    setQuizBusy(true);
    try {
      const saved = await saveAdminQuiz(parsed.data);
      const next: QuizConfig = {
        passScore: saved.passScore,
        questions: saved.questions,
      };
      onQuizChanged(next);
      setDraft(cloneQuiz(next));
      setJsonText(JSON.stringify(next, null, 2));
      setQuizMsg({
        text: `题库已保存（共 ${saved.total} 题，及格 ${saved.passScore} 题）。`,
        err: false,
      });
    } catch (err) {
      setQuizMsg({
        text: err instanceof Error ? err.message : '保存题库失败。',
        err: true,
      });
    } finally {
      setQuizBusy(false);
    }
  };

  const previewYear = defaultYear;
  const eveSimHref = `/?simTime=${encodeURIComponent(`${previewYear}-12-24T21:00:00+08:00`)}`;
  const xmasSimHref = `/?simTime=${encodeURIComponent(`${previewYear}-12-25T20:00:00+08:00`)}`;

  const handleLoadGingerbread = (item: AdminAnnualGingerbread) => {
    setGbYear(item.year);
    setGbName(item.name);
    setGbScarf(item.scarfColor);
    setGbBlessing(item.blessing);
    setGbEnabled(item.enabled);
    setGbMsg(null);
  };

  const handleSaveGingerbread = async (e: Event) => {
    e.preventDefault();
    setGbMsg(null);
    const name = gbName.trim();
    const blessing = gbBlessing.trim();
    if (
      !Number.isInteger(gbYear) ||
      gbYear < MIN_GINGERBREAD_YEAR ||
      gbYear > MAX_GINGERBREAD_YEAR
    ) {
      setGbMsg({
        text: `年份需在 ${MIN_GINGERBREAD_YEAR}–${MAX_GINGERBREAD_YEAR} 之间。`,
        err: true,
      });
      return;
    }
    if (!name || name.length > MAX_GINGERBREAD_NAME_LEN) {
      setGbMsg({ text: `请填写 1–${MAX_GINGERBREAD_NAME_LEN} 字的名字。`, err: true });
      return;
    }
    if (!blessing || blessing.length > MAX_GINGERBREAD_BLESSING_LEN) {
      setGbMsg({ text: `请填写 1–${MAX_GINGERBREAD_BLESSING_LEN} 字的祝福语。`, err: true });
      return;
    }
    setGbBusy(true);
    try {
      const saved = await saveAdminGingerbread({
        year: gbYear,
        name,
        scarfColor: gbScarf,
        blessing,
        enabled: gbEnabled,
      });
      const next = [...gingerbreadItems.filter((item) => item.year !== saved.year), saved].sort(
        (a, b) => b.year - a.year,
      );
      onGingerbreadChanged(next);
      setGbMsg({ text: `${saved.year} 年年度姜饼人已保存。`, err: false });
    } catch (err) {
      setGbMsg({
        text: err instanceof Error ? err.message : '保存年度姜饼人失败。',
        err: true,
      });
    } finally {
      setGbBusy(false);
    }
  };

  const handleDeleteGingerbread = async (year: number) => {
    setGbMsg(null);
    setGbBusy(true);
    try {
      await deleteAdminGingerbread(year);
      onGingerbreadChanged(gingerbreadItems.filter((item) => item.year !== year));
      setGbMsg({ text: `已删除 ${year} 年年度姜饼人。`, err: false });
    } catch (err) {
      setGbMsg({
        text: err instanceof Error ? err.message : '删除年度姜饼人失败。',
        err: true,
      });
    } finally {
      setGbBusy(false);
    }
  };

  return (
    <div id="settingsPanel">
      {/* 0. Holiday mode preview (admin-only) */}
      <section class="panel" id="adminHolidayPreview" aria-label="节日模式预览">
        <div class="panel-head">
          <h2 class="panel-title">
            <Icon name="sparkle" />
            节日模式预览 · 仅管理员
          </h2>
          <span class="status-badge is-warn">预览不落库</span>
        </div>

        <div class="preview-actions">
          <a id="previewEveBtn" class="btn btn-ghost btn-sm preview-link-btn" href={eveSimHref}>
            <Icon name="moon" />
            <span>预览 12/24 平安夜</span>
          </a>
          <a id="previewXmasBtn" class="btn btn-primary btn-sm preview-link-btn" href={xmasSimHref}>
            <Icon name="gift" />
            <span>预览 12/25 圣诞日</span>
          </a>
          <a id="previewNormalBtn" class="btn btn-ghost btn-sm preview-link-btn" href="/">
            <Icon name="refresh" />
            <span>回到正常时间</span>
          </a>
        </div>

        <div class="preview-sub" id="adminWeatherPreview" aria-label="日常天气预览">
          <div class="preview-sub-head">
            <Icon name="snowflake" />
            <span>日常天气预览</span>
          </div>
          <div class="preview-weather-grid">
            <a id="previewWeatherAutoBtn" class="btn btn-ghost btn-sm preview-weather-btn" href="/">
              自动
            </a>
            {WEATHER_KINDS.map((kind) => (
              <a
                key={kind}
                id={`previewWeather_${kind}`}
                class="btn btn-ghost btn-sm preview-weather-btn"
                href={`/?weather=${kind}`}
              >
                {WEATHER_PRESETS[kind].label}
              </a>
            ))}
          </div>
        </div>
      </section>

      {/* 0.5 Annual Gingerbread Resident */}
      <section class="panel" id="adminGingerbreadCard" aria-label="年度姜饼人">
        <div class="panel-head">
          <h2 class="panel-title">
            <Icon name="sparkle" />
            年度姜饼人
          </h2>
          <span
            class={gingerbreadItems.length > 0 ? 'status-badge is-ok' : 'status-badge is-muted'}
          >
            已配置 {gingerbreadItems.length} 年
          </span>
        </div>

        <form class="gb-form" onSubmit={(e) => void handleSaveGingerbread(e)}>
          <div class="gb-row-two">
            <label class="field gb-year-field">
              <span class="field-label">年份</span>
              <input
                id="adminGingerbreadYearInput"
                type="number"
                min={MIN_GINGERBREAD_YEAR}
                max={MAX_GINGERBREAD_YEAR}
                value={gbYear}
                onInput={(e) => {
                  const v = Number.parseInt((e.currentTarget as HTMLInputElement).value, 10);
                  if (Number.isFinite(v)) setGbYear(v);
                }}
              />
            </label>
            <label class="field gb-name-field">
              <span class="field-label">名字（最多 {MAX_GINGERBREAD_NAME_LEN} 字）</span>
              <input
                id="adminGingerbreadNameInput"
                type="text"
                maxLength={MAX_GINGERBREAD_NAME_LEN}
                value={gbName}
                placeholder="如：小肉桂"
                onInput={(e) => setGbName((e.currentTarget as HTMLInputElement).value)}
              />
            </label>
          </div>

          <div class="field">
            <span class="field-label">围巾颜色</span>
            <fieldset
              id="adminGingerbreadScarfSeg"
              class="gb-scarf-grid"
              aria-label="围巾颜色"
              data-value={gbScarf}
            >
              {GINGERBREAD_SCARF_META.map((meta) => {
                const active = gbScarf === meta.key;
                return (
                  <button
                    key={meta.key}
                    type="button"
                    data-scarf={meta.key}
                    aria-pressed={active}
                    class={active ? 'gb-scarf-btn active' : 'gb-scarf-btn'}
                    onClick={() => setGbScarf(meta.key)}
                  >
                    <span class="gb-scarf-swatch" style={{ backgroundColor: meta.hex }} />
                    <span>{meta.label}</span>
                  </button>
                );
              })}
            </fieldset>
          </div>

          <label class="field">
            <span class="field-label">祝福语（最多 {MAX_GINGERBREAD_BLESSING_LEN} 字）</span>
            <textarea
              id="adminGingerbreadBlessingInput"
              class="gb-blessing-input"
              maxLength={MAX_GINGERBREAD_BLESSING_LEN}
              rows={2}
              value={gbBlessing}
              placeholder="12/24–25 小火车送达后对访客说的话"
              onInput={(e) => setGbBlessing((e.currentTarget as HTMLTextAreaElement).value)}
            />
          </label>

          <div class="gb-actions">
            <button
              id="adminGingerbreadEnabledToggle"
              type="button"
              role="switch"
              aria-checked={gbEnabled}
              class={
                gbEnabled
                  ? 'btn btn-ghost btn-sm gb-toggle-btn is-on'
                  : 'btn btn-ghost btn-sm gb-toggle-btn'
              }
              onClick={() => setGbEnabled((prev) => !prev)}
            >
              <span>{gbEnabled ? '已启用（12/24–25 亮相）' : '已停用'}</span>
            </button>
            <button
              id="adminGingerbreadSaveBtn"
              type="submit"
              class="btn btn-primary btn-sm"
              disabled={gbBusy}
            >
              {gbBusy ? '保存中…' : '保存年度姜饼人'}
            </button>
          </div>
        </form>

        {gbMsg ? (
          <output id="adminGingerbreadMsg" class={gbMsg.err ? 'msg msg-err' : 'msg msg-ok'}>
            {gbMsg.text}
          </output>
        ) : null}

        {gingerbreadItems.length > 0 ? (
          <div id="adminGingerbreadList" class="gb-list">
            {gingerbreadItems.map((item) => {
              const meta = GINGERBREAD_SCARF_META.find((m) => m.key === item.scarfColor);
              return (
                <div key={item.year} class="gb-item-row" data-gb-year={item.year}>
                  <div class="gb-item-main">
                    <div class="gb-item-head">
                      <span class="gb-item-year">{item.year}</span>
                      <span
                        class="gb-scarf-swatch"
                        style={{ backgroundColor: meta?.hex ?? '#8e242c' }}
                      />
                      <b class="gb-item-name">{item.name}</b>
                      <span class={item.enabled ? 'status-badge is-ok' : 'status-badge is-muted'}>
                        {item.enabled ? '启用' : '停用'}
                      </span>
                    </div>
                    <p class="gb-item-blessing">{item.blessing}</p>
                  </div>
                  <div class="row-actions">
                    <button
                      type="button"
                      class="btn btn-ghost btn-sm"
                      disabled={gbBusy}
                      onClick={() => handleLoadGingerbread(item)}
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      class="btn btn-danger btn-sm"
                      aria-label={`删除 ${item.year} 年姜饼人`}
                      disabled={gbBusy}
                      onClick={() => void handleDeleteGingerbread(item.year)}
                    >
                      <Icon name="trash" />
                      <span>删除</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </section>

      {/* 1. Passkey management */}
      <section class="panel" id="passkeyCard" aria-label="通行密钥管理">
        <div class="panel-head">
          <h2 class="panel-title">
            <Icon name="key" />
            通行密钥
          </h2>
          <span class={passkeys.length > 0 ? 'status-badge is-ok' : 'status-badge is-muted'}>
            已绑定 {passkeys.length} 台
          </span>
        </div>

        {passkeys.length > 0 ? (
          <div class="passkey-list">
            {passkeys.map((pk) => (
              <div key={pk.id} class="passkey-row">
                <div class="passkey-info">
                  <div class="passkey-name">{pk.label || '未命名设备'}</div>
                  <div class="passkey-date">{formatAdminTime(pk.createdAt)}</div>
                </div>
                <button
                  type="button"
                  class="btn btn-danger btn-sm"
                  disabled={pkBusy}
                  onClick={() => void handleDeletePasskey(pk.id)}
                >
                  <Icon name="trash" />
                  <span>解绑</span>
                </button>
              </div>
            ))}
          </div>
        ) : null}

        {canPasskey ? (
          <div class="inline-form">
            <input
              id="passkeyLabelInput"
              type="text"
              maxLength={48}
              value={pkLabel}
              onInput={(e) => setPkLabel((e.currentTarget as HTMLInputElement).value)}
              placeholder="设备名称（如：我的手机）"
              aria-label="设备名称"
            />
            <button
              id="registerPasskeyBtn"
              type="button"
              class="btn btn-primary btn-sm"
              disabled={pkBusy}
              onClick={() => void handleRegisterPasskey()}
            >
              <Icon name="plus" />
              <span>{pkBusy ? '绑定中…' : '绑定新通行密钥'}</span>
            </button>
          </div>
        ) : (
          <p class="msg msg-muted">当前浏览器不支持通行密钥，仍可使用主密码登录。</p>
        )}

        {pkMsg ? (
          <output class={pkMsg.err ? 'msg msg-err' : 'msg msg-ok'}>{pkMsg.text}</output>
        ) : null}
      </section>

      {/* 2. Cabin 6-digit PIN */}
      <section class="panel" id="cabinCard" aria-label="小屋密码">
        <div class="panel-head">
          <h2 class="panel-title">
            <Icon name="home" />
            小屋 6 位密码
          </h2>
          <span class={cabinConfigured ? 'status-badge is-ok' : 'status-badge is-warn'}>
            {cabinConfigured ? '已设置' : '未设置'}
          </span>
        </div>

        <form class="inline-form" onSubmit={(e) => void handleSaveCabin(e)}>
          <input
            id="cabinPinSettingInput"
            type="text"
            inputMode="numeric"
            maxLength={6}
            value={cabinPin}
            onInput={(e) =>
              setCabinPin(
                (e.currentTarget as HTMLInputElement).value.replace(/\D/g, '').slice(0, 6),
              )
            }
            placeholder="输入新的 6 位数字密码"
            aria-label="小屋 6 位密码"
          />
          <button
            id="saveCabinPinBtn"
            type="submit"
            class="btn btn-primary btn-sm"
            disabled={cabinBusy}
          >
            {cabinBusy ? '保存中…' : '保存密码'}
          </button>
        </form>

        {cabinMsg ? (
          <output class={cabinMsg.err ? 'msg msg-err' : 'msg msg-ok'} id="cabinSettingMsg">
            {cabinMsg.text}
          </output>
        ) : null}
      </section>

      {/* 3. Visual Quiz Editor */}
      <section class="panel" id="quizEditorCard" aria-label="题库编辑器">
        <div class="panel-head">
          <h2 class="panel-title">
            <Icon name="book" />
            题库编辑
          </h2>
          <span class="status-badge is-ok">共 {draft.questions.length} 题</span>
        </div>

        <div class="quiz-toolbar">
          <label class="pass-field">
            <span>及格题数</span>
            <input
              id="quizPassScoreInput"
              class="quiz-pass-input"
              type="number"
              min={1}
              max={Math.max(1, draft.questions.length)}
              value={draft.passScore}
              onInput={(e) => {
                const raw = Number.parseInt((e.currentTarget as HTMLInputElement).value, 10);
                if (Number.isFinite(raw)) {
                  updateDraft({
                    ...draft,
                    passScore: Math.max(1, Math.min(draft.questions.length, raw)),
                  });
                }
              }}
            />
          </label>
          <div class="quiz-toolbar-actions">
            <button
              id="addQuestionBtn"
              type="button"
              class="btn btn-ghost btn-sm"
              onClick={handleAddQuestion}
            >
              <Icon name="plus" />
              <span>新增题目</span>
            </button>
            <button
              id="saveQuizBtn"
              type="button"
              class="btn btn-primary btn-sm"
              disabled={quizBusy}
              onClick={() => void handleSaveQuiz()}
            >
              {quizBusy ? '保存中…' : '保存题库'}
            </button>
          </div>
        </div>

        <div class="quiz-list">
          {draft.questions.map((q, qIdx) => (
            <div key={q.id} class="quiz-card">
              <div class="quiz-card-head">
                <span class="quiz-num">第 {qIdx + 1} 题</span>
                <div class="row-actions">
                  {q.options.length < 6 ? (
                    <button
                      type="button"
                      class="btn btn-ghost btn-sm"
                      aria-label="新增选项"
                      onClick={() => handleAddOption(qIdx)}
                    >
                      <Icon name="plus" />
                      <span>选项</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    class="btn btn-danger btn-sm"
                    aria-label={`删除第 ${qIdx + 1} 题`}
                    onClick={() => handleRemoveQuestion(qIdx)}
                  >
                    <Icon name="trash" />
                  </button>
                </div>
              </div>

              <input
                type="text"
                maxLength={120}
                value={q.text}
                placeholder="输入题干"
                aria-label={`第 ${qIdx + 1} 题题干`}
                onInput={(e) =>
                  handleQuestionText(qIdx, (e.currentTarget as HTMLInputElement).value)
                }
              />

              <div class="quiz-opts">
                {q.options.map((opt, oIdx) => {
                  const isAnswer = q.answer === opt.id;
                  const label = LETTERS[oIdx] ?? String(oIdx + 1);
                  return (
                    <div key={opt.id} class="quiz-opt-row">
                      <button
                        type="button"
                        class={isAnswer ? 'opt-pick is-answer' : 'opt-pick'}
                        aria-pressed={isAnswer}
                        aria-label={`设为正确答案 ${label}`}
                        onClick={() => handleSelectAnswer(qIdx, opt.id)}
                      >
                        {label}
                      </button>
                      <input
                        type="text"
                        maxLength={60}
                        value={opt.text}
                        placeholder={`选项 ${label}`}
                        aria-label={`第 ${qIdx + 1} 题选项 ${label}`}
                        onInput={(e) =>
                          handleOptionText(qIdx, oIdx, (e.currentTarget as HTMLInputElement).value)
                        }
                      />
                      {q.options.length > 2 ? (
                        <button
                          type="button"
                          class="btn btn-danger btn-sm"
                          aria-label={`删除选项 ${label}`}
                          onClick={() => handleRemoveOption(qIdx, oIdx)}
                        >
                          <Icon name="close" />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <details class="quiz-json">
          <summary>JSON 批量导入 / 导出</summary>
          <div class="quiz-json-body">
            <textarea
              id="quizJsonInput"
              value={jsonText}
              onInput={(e) => setJsonText((e.currentTarget as HTMLTextAreaElement).value)}
              aria-label="题库 JSON"
            />
            <div class="quiz-json-actions">
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                onClick={() => setJsonText(JSON.stringify(draft, null, 2))}
              >
                从编辑器导出
              </button>
              <button type="button" class="btn btn-primary btn-sm" onClick={handleApplyJson}>
                导入到编辑器
              </button>
            </div>
          </div>
        </details>

        {quizMsg ? (
          <output class={quizMsg.err ? 'msg msg-err' : 'msg msg-ok'} id="quizSettingMsg">
            {quizMsg.text}
          </output>
        ) : null}
      </section>
    </div>
  );
}
