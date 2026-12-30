import { MAX_LETTER } from '@anson-tree/shared';
import { useEffect, useRef, useState } from 'preact/hooks';
import { createLetter } from '../core/api.js';
import { triggerKeywordEgg } from '../core/interactions.js';
import {
  activeSheet,
  closeSheet,
  getMusic,
  getScene,
  letterCount,
  refreshOrnaments,
  refreshVisitorMe,
  showToast,
} from '../core/store.js';
import { Sheet } from '../ui/Sheet.js';

export function LetterSheet() {
  const isOpen = activeSheet.value === 'letter';
  const [text, setText] = useState('');
  const [anonymous, setAnonymous] = useState(true);
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    const timer = setTimeout(() => {
      if (activeSheet.value === 'letter') {
        textareaRef.current?.focus({ preventScroll: true });
      }
    }, 320);
    return () => clearTimeout(timer);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async () => {
    setError(null);
    const trimmed = text.trim();
    if (!trimmed) {
      setError('写点什么再寄出吧。');
      return;
    }
    const trimmedName = name.trim();
    if (!anonymous && !trimmedName) {
      setError('实名的话，请填一下名字。');
      return;
    }

    setSubmitting(true);
    try {
      const res = await createLetter({
        text: trimmed,
        anonymous,
        ...(trimmedName ? { name: trimmedName } : {}),
      });
      letterCount.value = res.count;
      const scene = getScene();
      scene?.mailboxCelebrate();
      const music = getMusic();
      if (music?.ctx && !music.muted) {
        music.bell(86, music.ctx.currentTime, 0.16, 1.2);
      }
      showToast('信已投进信箱，只有树主人能看到');
      triggerKeywordEgg(trimmed, scene);
      setText('');
      setName('');
      setAnonymous(true);
      closeSheet();
      void refreshOrnaments(false);
      void refreshVisitorMe();
    } catch (err) {
      setError(err instanceof Error ? err.message : '寄失败了，稍后再试。');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet id="letterPanel" ariaLabel="写信" title="寄一封信" titleIcon="mail" onClose={closeSheet}>
      <label class="field">
        <span>
          想对他说的话{' '}
          <em id="letterCharCount">
            {text.length}/{MAX_LETTER}
          </em>
        </span>
        {/* Intentionally clean unlined stationery surface */}
        <textarea
          ref={textareaRef}
          id="letterInput"
          maxLength={MAX_LETTER}
          rows={5}
          value={text}
          onInput={(e) => setText((e.currentTarget as HTMLTextAreaElement).value)}
          placeholder="圣诞快乐！想对你说……"
        />
      </label>

      <div class="toggle-row">
        <span class="toggle-label">署名</span>
        <div class="segmented" id="letterIdentitySeg" role="radiogroup" aria-label="写信署名方式">
          <button
            type="button"
            // biome-ignore lint/a11y/useSemanticElements: segmented control button intentionally uses role="radio" for touch layout
            role="radio"
            class={anonymous ? 'seg active' : 'seg'}
            aria-checked={anonymous}
            onClick={() => setAnonymous(true)}
          >
            匿名
          </button>
          <button
            type="button"
            // biome-ignore lint/a11y/useSemanticElements: segmented control button intentionally uses role="radio" for touch layout
            role="radio"
            class={!anonymous ? 'seg active' : 'seg'}
            aria-checked={!anonymous}
            onClick={() => setAnonymous(false)}
          >
            实名
          </button>
        </div>
      </div>

      {!anonymous ? (
        <label class="field" id="letterNameField">
          <span>你的名字</span>
          <input
            id="letterNameInput"
            type="text"
            maxLength={20}
            value={name}
            onInput={(e) => setName((e.currentTarget as HTMLInputElement).value)}
            placeholder="填名字，只有他能看到"
          />
        </label>
      ) : null}

      <p class="privacy-note">只有树主人能看到信的内容和署名。</p>

      <div class="sheet-actions">
        <button
          id="letterCancelBtn"
          class="btn btn-ghost"
          type="button"
          disabled={submitting}
          onClick={closeSheet}
        >
          先不写了
        </button>
        <button
          id="letterSubmitBtn"
          class="btn btn-primary"
          type="button"
          disabled={submitting}
          onClick={() => void handleSubmit()}
        >
          {submitting ? '正在投递…' : '投进信箱'}
        </button>
      </div>

      {error ? (
        <p id="letterError" class="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </Sheet>
  );
}
