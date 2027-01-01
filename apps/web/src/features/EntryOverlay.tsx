import { animate } from 'motion';
import { useEffect, useRef, useState } from 'preact/hooks';
import { entered, loadProgress, sceneReady, webglFailed } from '../core/store.js';
import { Icon } from '../ui/Icons.js';
import { NumberFlow } from '../ui/NumberFlow.js';
import { SPRING_SNAPPY, prefersReducedMotion } from '../ui/motion.js';

interface EntryOverlayProps {
  readonly onEnter: () => void;
}

export function EntryOverlay({ onEnter }: EntryOverlayProps) {
  const [exiting, setExiting] = useState(false);
  const [loadingFaded, setLoadingFaded] = useState(false);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const ready = sceneReady.value;

  useEffect(() => {
    if (!ready) {
      setLoadingFaded(false);
      return;
    }
    const timer = setTimeout(() => setLoadingFaded(true), 950);
    return () => clearTimeout(timer);
  }, [ready]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, []);

  if (webglFailed.value) {
    return (
      <div id="webglFallback" class="overlay">
        <div class="entry-card entry-glass">
          <h1>换个浏览器试试</h1>
          <p>你的浏览器暂时不支持 3D 显示，换个浏览器打开，或者更新一下微信。</p>
        </div>
      </div>
    );
  }

  if (entered.value && !exiting) return null;

  const pct = ready ? 100 : Math.max(0, Math.min(99, loadProgress.value));

  const handleEnterClick = () => {
    if (exiting || entered.value) return;
    if (prefersReducedMotion()) {
      onEnter();
      return;
    }
    setExiting(true);
    onEnter();
    const overlayEl = overlayRef.current;
    const cardEl = cardRef.current;
    if (cardEl) {
      animate(cardEl, { scale: [1, 0.94], opacity: [1, 0] }, SPRING_SNAPPY);
    }
    if (overlayEl) {
      animate(overlayEl, { opacity: [1, 0] }, { duration: 0.28, ease: [0.22, 1, 0.36, 1] });
    }
    exitTimerRef.current = setTimeout(() => {
      exitTimerRef.current = null;
      setExiting(false);
    }, 300);
  };

  return (
    <div
      ref={overlayRef}
      id="entry"
      class={exiting ? 'overlay is-exiting' : 'overlay'}
      aria-hidden={exiting || undefined}
    >
      <div
        ref={cardRef}
        class={ready ? 'entry-card entry-glass is-ready' : 'entry-card entry-glass'}
      >
        <div class="entry-emblem" aria-hidden="true">
          <span class="entry-emblem-halo" />
          <Icon name="egg" className="entry-emblem-ic" />
        </div>
        <p class="entry-kicker font-en-display">Merry Christmas</p>
        <h1>Anson的圣诞树</h1>
        <button
          id="enterBtn"
          class={
            ready ? 'btn btn-primary btn-lg btn-beam is-ready' : 'btn btn-primary btn-lg btn-beam'
          }
          type="button"
          onClick={handleEnterClick}
        >
          <span class="btn-beam-ring" aria-hidden="true" />
          <Icon name="egg" />
          <span>进入圣诞树</span>
        </button>
        {/* Fixed-height status slot prevents any button shift when loading indicator fades (Δ <= 1px) */}
        <div class="entry-status">
          <div
            id="entryLoading"
            class={loadingFaded ? 'entry-loading done' : 'entry-loading'}
            aria-live="polite"
          >
            <span class="entry-loading-track" aria-hidden="true">
              <span class="entry-loading-fill" style={{ width: `${pct}%` }} />
            </span>
            <span class="entry-loading-pct">
              <NumberFlow value={pct} pad={2} suffix="%" />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
