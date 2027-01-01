import { animate, stagger } from 'motion';

export const SPRING_SNAPPY = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 30,
  mass: 0.8,
};

export const SPRING_SOFT = {
  type: 'spring' as const,
  stiffness: 290,
  damping: 26,
  mass: 0.9,
};

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Spring entrance animation using hardware-accelerated y / scale / opacity.
 * Containers are centered via inset/margin-inline:auto so transform never collides.
 */
export function animateSpringIn(
  el: HTMLElement | null,
  options: { readonly y?: number; readonly scale?: number } = {},
): (() => void) | undefined {
  if (!el || prefersReducedMotion()) return undefined;
  const y = options.y ?? 16;
  const scale = options.scale ?? 0.97;
  const controls = animate(
    el,
    {
      opacity: [0, 1],
      y: [y, 0],
      scale: [scale, 1],
    },
    SPRING_SOFT,
  );
  return () => controls.stop();
}

/**
 * Staggered spring entrance for gallery cards inside a container.
 */
export function animateStaggerCards(
  container: HTMLElement | null,
  selector = '.gallery-card',
): (() => void) | undefined {
  if (!container || prefersReducedMotion()) return undefined;
  const items = Array.from(container.querySelectorAll<HTMLElement>(selector));
  if (items.length === 0) return undefined;
  const controls = animate(
    items,
    {
      opacity: [0, 1],
      y: [12, 0],
      scale: [0.97, 1],
    },
    {
      ...SPRING_SOFT,
      delay: stagger(0.024, { startDelay: 0.02 }),
    },
  );
  return () => controls.stop();
}

/**
 * Subtle tactile spring rebound for buttons/icon circles on click/tap.
 */
export function animateSpringTap(el: HTMLElement | null): void {
  if (!el || prefersReducedMotion()) return;
  animate(el, { scale: [0.93, 1] }, SPRING_SNAPPY);
}

/**
 * React-Bits inspired pointer-tracking icy spotlight on desktop hover cards.
 * Uses CSS custom properties (--mx, --my) and cleans up cleanly via AbortController.
 */
export function bindCardSpotlight(
  container: HTMLElement | null,
  selector = '.gallery-card',
): () => void {
  if (!container || typeof window === 'undefined') return () => {};
  if (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) {
    return () => {};
  }

  const ac = new AbortController();
  let activeCard: HTMLElement | null = null;

  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const target = e.target instanceof Element ? e.target.closest<HTMLElement>(selector) : null;
    if (activeCard && activeCard !== target) {
      activeCard.classList.remove('is-spot');
    }
    activeCard = target;
    if (!target) return;
    const rect = target.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    target.style.setProperty('--mx', `${x.toFixed(1)}px`);
    target.style.setProperty('--my', `${y.toFixed(1)}px`);
    target.classList.add('is-spot');
  };

  const onLeave = () => {
    if (activeCard) {
      activeCard.classList.remove('is-spot');
      activeCard = null;
    }
  };

  container.addEventListener('pointermove', onMove, { passive: true, signal: ac.signal });
  container.addEventListener('pointerleave', onLeave, { passive: true, signal: ac.signal });

  return () => {
    onLeave();
    ac.abort();
  };
}
