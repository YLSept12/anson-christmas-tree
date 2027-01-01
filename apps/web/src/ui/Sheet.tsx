import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { Icon } from './Icons.js';
import { animateSpringIn, animateSpringTap } from './motion.js';

interface SheetProps {
  readonly id: string;
  readonly ariaLabel: string;
  readonly title: string;
  readonly titleIcon: string;
  readonly className?: string;
  readonly scrimId?: string;
  readonly showScrim?: boolean;
  readonly headerExtra?: ComponentChildren;
  readonly onClose: () => void;
  readonly children: ComponentChildren;
}

export function Sheet({
  id,
  ariaLabel,
  title,
  titleIcon,
  className = '',
  scrimId,
  showScrim = false,
  headerExtra,
  onClose,
  children,
}: SheetProps) {
  const sheetRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    return animateSpringIn(sheetRef.current, { y: 20, scale: 0.97 });
  }, []);

  return (
    <>
      {showScrim ? (
        <button id={scrimId} type="button" class="scrim" aria-label="关闭弹层" onClick={onClose} />
      ) : null}
      <section ref={sheetRef} id={id} class={`sheet ${className}`.trim()} aria-label={ariaLabel}>
        <div class="sheet-head">
          <h2>
            <Icon name={titleIcon} className="ic-title" />
            {title}
          </h2>
          {headerExtra}
          <button
            class="close-btn"
            type="button"
            aria-label="关闭"
            onClick={(e) => {
              animateSpringTap(e.currentTarget);
              onClose();
            }}
          >
            <Icon name="close" />
          </button>
        </div>
        {children}
      </section>
    </>
  );
}
