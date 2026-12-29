import type { SceneFacade, ScenePickResult } from '../scene/types.js';

export interface GestureHandlers {
  readonly isActive: () => boolean;
  readonly isBrowseMode: () => boolean;
  readonly isRoasting?: () => boolean;
  readonly onRoastPointer?: (ndcX: number, ndcY: number, dragging: boolean) => void;
  readonly onRoastRelease?: () => void;
  readonly onTap: (hit: ScenePickResult, clientX: number, clientY: number, ndcY: number) => void;
  readonly onLongPress: () => void;
  readonly onFastSpin: () => void;
  readonly onZoom: (targetDist: number) => void;
  readonly onInteractionEnd: () => void;
  readonly onInteractionStart: () => void;
}

/**
 * Pure imperative pointer/wheel/drag/pinch controller for the WebGL canvas.
 * Runs strictly outside Preact and tears down cleanly via AbortController.
 */
export function attachCanvasGestures(
  canvas: HTMLCanvasElement,
  scene: SceneFacade,
  handlers: GestureHandlers,
  signal: AbortSignal,
): void {
  const pointers = new Map<number, { x: number; y: number }>();
  let downInfo: { x: number; y: number; at: number; moved: number } | null = null;
  let roastDraggingPointerId: number | null = null;
  let pinchDist = 0;
  let lastMoveAt = 0;
  let lastGazeAt = 0;
  const fling = { t0: 0, t1: 0, az: 0, pol: 0 };

  const clientToNdc = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * 2 - 1,
      y: -((clientY - rect.top) / rect.height) * 2 + 1,
    };
  };

  canvas.addEventListener(
    'pointerdown',
    (e: PointerEvent) => {
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore in-app browser capture failures
      }
      if (handlers.isRoasting?.()) {
        roastDraggingPointerId = e.pointerId;
        const ndc = clientToNdc(e.clientX, e.clientY);
        if (ndc) {
          handlers.onRoastPointer?.(ndc.x, ndc.y, true);
        }
        return;
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const vals = [...pointers.values()];
        const a = vals[0];
        const b = vals[1];
        if (a && b) {
          pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
        }
      }
      downInfo = { x: e.clientX, y: e.clientY, at: performance.now(), moved: 0 };
      lastMoveAt = 0;
      scene.setAutoRotate(false);
      handlers.onInteractionStart();
    },
    { signal },
  );

  canvas.addEventListener(
    'pointermove',
    (e: PointerEvent) => {
      if (handlers.isRoasting?.()) {
        if (roastDraggingPointerId === e.pointerId) {
          const ndc = clientToNdc(e.clientX, e.clientY);
          if (ndc) {
            handlers.onRoastPointer?.(ndc.x, ndc.y, true);
          }
        }
        return;
      }
      const now = performance.now();
      if (now - lastGazeAt >= 32) {
        lastGazeAt = now;
        const rect = canvas.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          scene.setPointerNdc(ndcX, ndcY);
        }
      }
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (downInfo) downInfo.moved += Math.abs(dx) + Math.abs(dy);

      if (pointers.size === 2) {
        const vals = [...pointers.values()];
        const a = vals[0];
        const b = vals[1];
        if (a && b) {
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (pinchDist > 0 && d > 0) {
            scene.zoomBy(pinchDist / d);
          }
          pinchDist = d;
          handlers.onZoom(scene.orbitDist);
        }
        return;
      }

      if (downInfo && downInfo.moved > 6) {
        const dAz = -dx * 0.0052;
        const dPol = -dy * 0.0022;
        scene.rotateBy(dAz, dPol);
        const now = performance.now();
        if (!lastMoveAt) {
          fling.t0 = now;
          fling.az = 0;
          fling.pol = 0;
        } else if (now - lastMoveAt > 140) {
          fling.t0 = lastMoveAt;
          fling.az = 0;
          fling.pol = 0;
        }
        fling.az += dAz;
        fling.pol += dPol;
        fling.t1 = now;
        lastMoveAt = now;
      }
    },
    { signal },
  );

  const endPointer = (e: PointerEvent): void => {
    if (roastDraggingPointerId === e.pointerId) {
      roastDraggingPointerId = null;
      if (handlers.isRoasting?.()) {
        handlers.onRoastRelease?.();
      }
      return;
    }
    if (handlers.isRoasting?.()) {
      pointers.delete(e.pointerId);
      downInfo = null;
      return;
    }
    const wasDown = downInfo;
    pointers.delete(e.pointerId);
    if (pointers.size > 0) return;
    downInfo = null;
    handlers.onInteractionEnd();

    if (!handlers.isActive()) return;

    const moved = wasDown ? wasDown.moved : 999;
    let held = wasDown ? e.timeStamp - wasDown.at : 0;
    if (wasDown && e.timeStamp > 1e12) {
      held = performance.now() - wasDown.at;
    }

    if (
      e.type !== 'pointercancel' &&
      wasDown &&
      moved < 12 &&
      held >= 720 &&
      handlers.isBrowseMode()
    ) {
      handlers.onLongPress();
      return;
    }

    if (moved > 30 && lastMoveAt) {
      const span = Math.max(16, fling.t1 - fling.t0);
      const azVel = (fling.az / span) * 1000;
      const polVel = (fling.pol / span) * 1000;
      if (Math.abs(azVel) > 0.6) {
        scene.addSpinVelocity(azVel, 0);
        if (Math.abs(azVel) > 2.7) {
          handlers.onFastSpin();
        }
      }
      if (Math.abs(polVel) > 0.25) {
        scene.addSpinVelocity(0, polVel);
      }
    }

    lastMoveAt = 0;
    fling.az = 0;
    fling.pol = 0;

    if (moved > 18) return;

    const rect = canvas.getBoundingClientRect();
    const ndcY = rect.height > 0 ? -((e.clientY - rect.top) / rect.height) * 2 + 1 : 0;
    const hit = scene.pickClient(e.clientX, e.clientY);
    handlers.onTap(hit, e.clientX, e.clientY, ndcY);
  };

  canvas.addEventListener('pointerup', endPointer, { signal });
  canvas.addEventListener('pointercancel', endPointer, { signal });

  canvas.addEventListener(
    'wheel',
    (e: WheelEvent) => {
      e.preventDefault();
      if (handlers.isRoasting?.()) return;
      const step = Math.max(-120, Math.min(120, e.deltaY)) * 0.0012;
      scene.zoomBy(Math.exp(step));
      handlers.onZoom(scene.orbitDist);
    },
    { passive: false, signal },
  );
}
