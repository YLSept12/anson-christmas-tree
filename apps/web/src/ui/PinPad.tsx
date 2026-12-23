import { useEffect, useRef } from 'preact/hooks';
import { Icon } from './Icons.js';

interface PinPadProps {
  readonly value: string;
  readonly disabled?: boolean;
  readonly onChange: (nextValue: string) => void;
  readonly onSubmit: () => void;
  readonly onEscape: () => void;
}

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
const SLOT_INDICES = [0, 1, 2, 3, 4, 5] as const;

/**
 * 6-digit custom on-screen PIN pad with zero focusable <input> elements so
 * mobile browsers never summon a second system IME keyboard. Supports full
 * desktop hardware keyboard input (0-9, Backspace, Delete, Enter, Escape).
 */
export function PinPad({ value, disabled = false, onChange, onSubmit, onEscape }: PinPadProps) {
  const valueRef = useRef(value);
  valueRef.current = value;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onSubmitRef = useRef(onSubmit);
  onSubmitRef.current = onSubmit;
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  const applyKeyRef = useRef<(key: string) => boolean>(() => false);
  applyKeyRef.current = (key: string): boolean => {
    if (disabledRef.current) return false;
    const cur = valueRef.current;
    if (key === 'clear') {
      onChangeRef.current('');
      return true;
    }
    if (key === 'back') {
      if (cur.length === 0) return false;
      onChangeRef.current(cur.slice(0, -1));
      return true;
    }
    if (/^\d$/.test(key)) {
      if (cur.length >= 6) return false;
      onChangeRef.current(cur + key);
      return true;
    }
    return false;
  };

  useEffect(() => {
    const controller = new AbortController();
    document.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const key = e.key;
        if (/^\d$/.test(key)) {
          if (applyKeyRef.current(key)) {
            e.preventDefault();
            if (navigator.vibrate) navigator.vibrate(12);
          }
          return;
        }
        if (key === 'Backspace' || key === 'Delete') {
          e.preventDefault();
          if (applyKeyRef.current(key === 'Delete' ? 'clear' : 'back') && navigator.vibrate) {
            navigator.vibrate(12);
          }
          return;
        }
        if (key === 'Enter') {
          const target = e.target;
          if (target instanceof HTMLElement && target.closest('#cabinPanel button')) {
            return;
          }
          e.preventDefault();
          onSubmitRef.current();
          return;
        }
        if (key === 'Escape') {
          e.preventDefault();
          onEscapeRef.current();
        }
      },
      { signal: controller.signal },
    );
    return () => controller.abort();
  }, []);

  const handleTap = (key: string) => {
    if (applyKeyRef.current(key) && navigator.vibrate) {
      navigator.vibrate(12);
    }
  };

  return (
    <>
      <fieldset
        id="cabinDots"
        class="pin-boxes"
        aria-label={`六位数密码，已输入 ${value.length} / 6 位`}
      >
        {SLOT_INDICES.map((idx) => (
          <i key={idx} class={idx < value.length ? 'filled' : ''} />
        ))}
      </fieldset>
      <div id="cabinKeypad" class="keypad" aria-label="数字键盘">
        {DIGITS.map((digit) => (
          <button
            key={digit}
            type="button"
            class="key"
            data-key={digit}
            disabled={disabled}
            onClick={() => handleTap(digit)}
          >
            {digit}
          </button>
        ))}
        <button
          type="button"
          class="key key-fn"
          data-key="clear"
          aria-label="清空"
          disabled={disabled}
          onClick={() => handleTap('clear')}
        >
          清空
        </button>
        <button
          type="button"
          class="key"
          data-key="0"
          disabled={disabled}
          onClick={() => handleTap('0')}
        >
          0
        </button>
        <button
          type="button"
          class="key key-fn"
          data-key="back"
          aria-label="退格"
          disabled={disabled}
          onClick={() => handleTap('back')}
        >
          <Icon name="back" />
        </button>
      </div>
    </>
  );
}
