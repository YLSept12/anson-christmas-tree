import { animate } from 'motion';
import { useEffect, useRef } from 'preact/hooks';
import { SPRING_SNAPPY, prefersReducedMotion } from './motion.js';

interface NumberFlowProps {
  readonly value: number;
  readonly pad?: number;
  readonly suffix?: string;
  readonly className?: string;
}

/**
 * Rolling numeric counter inspired by `number-flow` built natively for Preact + `motion`.
 *
 * Critical DOM invariant: each digit slot contains ONLY the active character as text
 * (the outgoing digit is rendered via CSS `::before { content: attr(data-prev) }`),
 * so `.textContent` always matches the exact visible number (e.g. `'3'` or `'08%'`)
 * with zero leaked `0123456789` reel text in accessibility trees or tests.
 */
export function NumberFlow({ value, pad = 0, suffix = '', className = '' }: NumberFlowProps) {
  const safeVal = Number.isFinite(value) ? Math.trunc(value) : 0;
  const formatted = pad > 0 ? String(Math.max(0, safeVal)).padStart(pad, '0') : String(safeVal);
  const chars = formatted.split('');

  const prevValRef = useRef<number>(safeVal);
  const prevCharsRef = useRef<string[]>(chars);
  const slotRefs = useRef<(HTMLSpanElement | null)[]>([]);

  useEffect(() => {
    const prevVal = prevValRef.current;
    const prevChars = prevCharsRef.current;
    prevValRef.current = safeVal;
    prevCharsRef.current = chars;

    if (prevVal === safeVal || prefersReducedMotion()) return;

    const dir = safeVal > prevVal ? 1 : -1;
    const prevPadded =
      prevChars.length < chars.length
        ? [...Array<string>(chars.length - prevChars.length).fill(''), ...prevChars]
        : prevChars.slice(-chars.length);

    const stops: (() => void)[] = [];
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      const prevCh = prevPadded[i] ?? '';
      if (ch === prevCh) continue;
      const slot = slotRefs.current[i];
      const digitEl = slot?.firstElementChild as HTMLElement | null;
      if (!slot || !digitEl) continue;

      if (prevCh) {
        slot.dataset.prev = prevCh;
        slot.dataset.dir = dir > 0 ? 'up' : 'down';
        slot.classList.remove('is-rolling');
        // Force style flush so the CSS outgoing pseudo-element animation restarts cleanly
        void slot.offsetWidth;
        slot.classList.add('is-rolling');
      }

      const controls = animate(
        digitEl,
        {
          translate: [`0px ${dir > 0 ? '85%' : '-85%'}`, '0px 0px'],
          opacity: [0.15, 1],
        },
        SPRING_SNAPPY,
      );
      stops.push(() => controls.stop());
    }

    return () => {
      for (const stop of stops) stop();
    };
  });

  const cls = className ? `nf-root ${className}` : 'nf-root';

  return (
    <span class={cls}>
      {chars.map((ch, idx) => (
        <span
          // Right-aligned positional key keeps lower digits stable when width changes (e.g. 9 -> 10)
          key={`pos-${chars.length - idx}`}
          ref={(el) => {
            slotRefs.current[idx] = el;
          }}
          class="nf-slot"
        >
          <span class="nf-digit">{ch}</span>
        </span>
      ))}
      {suffix ? <span class="nf-suffix">{suffix}</span> : null}
    </span>
  );
}
