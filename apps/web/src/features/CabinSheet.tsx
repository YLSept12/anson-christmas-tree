import { useEffect, useRef, useState } from 'preact/hooks';
import { fetchCabinLetters } from '../core/api.js';
import { formatBeijingTime } from '../core/interactions.js';
import {
  activeSheet,
  cabinError,
  cabinLetters,
  cabinLoading,
  closeSheet,
  getMusic,
  openSheet,
  showToast,
} from '../core/store.js';
import { Icon } from '../ui/Icons.js';
import { PinPad } from '../ui/PinPad.js';
import { Sheet } from '../ui/Sheet.js';

const LIGHT_SLOTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export function CabinSheet() {
  const sheet = activeSheet.value;
  const [pin, setPin] = useState('');
  const [shaking, setShaking] = useState(false);
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(new Set());
  const shakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSubmitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (sheet === 'cabin') {
      setPin('');
      cabinError.value = null;
    }
    return () => {
      if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current);
      if (autoSubmitTimerRef.current) clearTimeout(autoSubmitTimerRef.current);
    };
  }, [sheet]);

  const submitPin = async (pinValue: string) => {
    if (submittingRef.current) return;
    if (pinValue.length !== 6) {
      cabinError.value = '密码是六位数哦。';
      return;
    }
    submittingRef.current = true;
    cabinLoading.value = true;
    cabinError.value = null;
    try {
      const res = await fetchCabinLetters(pinValue);
      cabinLetters.value = res.letters;
      setPin('');
      setOpenIds(new Set());
      openSheet('cabinInside');
      const music = getMusic();
      if (music?.ctx && !music.muted && music.ctx.state === 'running') {
        music.chimeGliss(music.ctx.currentTime);
      }
      showToast('欢迎回家');
    } catch (err) {
      cabinError.value = err instanceof Error ? err.message : '门没打开，稍后再试。';
      setPin('');
      setShaking(false);
      requestAnimationFrame(() => setShaking(true));
      if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current);
      shakeTimerRef.current = setTimeout(() => setShaking(false), 480);
      if (navigator.vibrate) navigator.vibrate([60, 40, 60]);
    } finally {
      submittingRef.current = false;
      cabinLoading.value = false;
    }
  };

  const handlePinChange = (next: string) => {
    const clean = next.replace(/\D/g, '').slice(0, 6);
    setPin(clean);
    cabinError.value = null;
    if (autoSubmitTimerRef.current) {
      clearTimeout(autoSubmitTimerRef.current);
      autoSubmitTimerRef.current = null;
    }
    if (clean.length === 6) {
      autoSubmitTimerRef.current = setTimeout(() => {
        void submitPin(clean);
      }, 180);
    }
  };

  const handleClose = () => {
    if (autoSubmitTimerRef.current) {
      clearTimeout(autoSubmitTimerRef.current);
      autoSubmitTimerRef.current = null;
    }
    setPin('');
    closeSheet();
  };

  if (sheet === 'cabin') {
    const loading = cabinLoading.value;
    const err = cabinError.value;
    return (
      <Sheet
        id="cabinPanel"
        ariaLabel="Anson的小屋"
        title="Anson的小屋"
        titleIcon="home"
        className={shaking ? 'cabin-sheet shake' : 'cabin-sheet'}
        onClose={handleClose}
      >
        <PinPad
          value={pin}
          disabled={loading}
          onChange={handlePinChange}
          onSubmit={() => void submitPin(pin)}
          onEscape={handleClose}
        />
        <div class="sheet-actions">
          <button id="cabinCancelBtn" class="btn btn-ghost" type="button" onClick={handleClose}>
            先不进去了
          </button>
          <button
            id="cabinEnterBtn"
            class="btn btn-primary"
            type="button"
            disabled={loading}
            onClick={() => void submitPin(pin)}
          >
            {loading ? '正在开门…' : '开门进屋'}
          </button>
        </div>
        {err ? (
          <p id="cabinError" class="form-error" role="alert">
            {err}
          </p>
        ) : null}
      </Sheet>
    );
  }

  if (sheet === 'cabinInside') {
    const sorted = [...cabinLetters.value].sort((a, b) =>
      String(b.createdAt).localeCompare(String(a.createdAt)),
    );

    const toggleLetter = (id: string) => {
      const next = new Set(openIds);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
        const music = getMusic();
        if (music?.ctx && !music.muted && music.ctx.state === 'running') {
          music.bell(88, music.ctx.currentTime, 0.1, 0.9);
        }
      }
      setOpenIds(next);
    };

    return (
      <dialog
        id="cabinInside"
        open
        class="cabin-inside"
        aria-modal="true"
        aria-label="小屋里的信"
        onClick={(e) => {
          if (e.target === e.currentTarget) handleClose();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') handleClose();
        }}
      >
        <div class="cabin-room">
          <div class="cabin-lights" aria-hidden="true">
            {LIGHT_SLOTS.map((idx) => (
              <i key={idx} />
            ))}
          </div>
          <div class="sheet-head cabin-room-head">
            <h2>
              <Icon name="fire" className="ic-title" />
              小屋里 · 信件
            </h2>
            <button
              id="cabinLeaveBtn"
              class="close-btn"
              type="button"
              aria-label="出屋"
              onClick={handleClose}
            >
              <Icon name="close" />
            </button>
          </div>
          <p id="cabinInsideSub" class="cabin-inside-sub">
            {sorted.length ? `壁炉边收着 ${sorted.length} 封信` : '壁炉烧得正暖'}
          </p>
          <div id="cabinLetters" class="cabin-letters">
            {sorted.length === 0 ? (
              <div class="cabin-empty">桌上还没有信，把链接发给朋友吧</div>
            ) : (
              sorted.map((letter) => {
                const isOpen = openIds.has(letter.id);
                return (
                  <button
                    key={letter.id}
                    type="button"
                    class={isOpen ? 'envelope open' : 'envelope'}
                    onClick={() => toggleLetter(letter.id)}
                  >
                    <div class="envelope-top">
                      <span class="envelope-from">
                        <Icon name="mail" />
                        {letter.anonymous || !letter.name ? '一位神秘朋友' : letter.name}
                      </span>
                      <span class="envelope-time">{formatBeijingTime(letter.createdAt)}</span>
                    </div>
                    <div class="envelope-preview">{letter.text}</div>
                    <div class="envelope-hint">{isOpen ? '点一下收起' : '点开读信'}</div>
                  </button>
                );
              })
            )}
          </div>
          <button
            id="cabinLeaveBtn2"
            class="btn btn-ghost cabin-leave"
            type="button"
            onClick={handleClose}
          >
            <Icon name="door" />
            <span>出屋回雪地</span>
          </button>
        </div>
      </dialog>
    );
  }

  return null;
}
