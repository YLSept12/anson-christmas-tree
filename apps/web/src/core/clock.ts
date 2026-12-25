import {
  type FestivalClockState,
  type FestivalPhase,
  getFestivalClockState,
  parseSimTimeParam,
} from '@anson-tree/shared';
import { signal } from '@preact/signals';

export interface ClockSnapshot {
  readonly nowMs: number;
  readonly phase: FestivalPhase;
  readonly dateKey: string;
  readonly targetYear: number;
  readonly days: number;
  readonly hours: number;
  readonly minutes: number;
  readonly seconds: number;
  readonly simActive: boolean;
}

function readSimTimeFromLocation(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    return parseSimTimeParam(new URLSearchParams(window.location.search).get('simTime'));
  } catch {
    return null;
  }
}

const rawSimTimeMs = readSimTimeFromLocation();
let serverOffsetMs = 0;
let simActive = Boolean(import.meta.env.DEV && rawSimTimeMs !== null);
let simBaseMs = simActive && rawSimTimeMs !== null ? rawSimTimeMs : 0;
let simAnchorPerf = simActive && typeof performance !== 'undefined' ? performance.now() : 0;

export function getNowMs(): number {
  if (simActive) {
    return simBaseMs + (performance.now() - simAnchorPerf);
  }
  return Date.now() + serverOffsetMs;
}

export function getFestivalClock(): FestivalClockState {
  return getFestivalClockState(getNowMs());
}

export const festivalClock = signal<FestivalClockState>(getFestivalClock());
export const clockSimActive = signal<boolean>(simActive);

export function refreshClock(): FestivalClockState {
  const next = getFestivalClock();
  festivalClock.value = next;
  clockSimActive.value = simActive;
  return next;
}

/**
 * Calibrate client clock offset from authoritative server time and gate `?simTime=`
 * behind dev mode or server-verified preview permission (admin / ALLOW_SIM_TIME).
 */
export function syncClockFromServer(serverNowMs: number, allowSimTime: boolean): void {
  if (Number.isFinite(serverNowMs)) {
    serverOffsetMs = serverNowMs - Date.now();
  }
  const canSim = Boolean(import.meta.env.DEV || allowSimTime);
  if (rawSimTimeMs !== null && canSim) {
    if (!simActive) {
      simActive = true;
      simBaseMs = rawSimTimeMs;
      simAnchorPerf = performance.now();
    }
  } else {
    simActive = false;
  }
  refreshClock();
}

export function getClockSnapshot(): ClockSnapshot {
  const state = getFestivalClock();
  return {
    nowMs: state.nowMs,
    phase: state.phase,
    dateKey: state.dateKey,
    targetYear: state.targetYear,
    days: state.remaining.days,
    hours: state.remaining.hours,
    minutes: state.remaining.minutes,
    seconds: state.remaining.seconds,
    simActive,
  };
}

export function startClockSync(signal: AbortSignal): void {
  refreshClock();
  const timer = setInterval(refreshClock, 1000);
  const handleVisibility = () => {
    if (document.visibilityState === 'visible') {
      refreshClock();
    }
  };
  document.addEventListener('visibilitychange', handleVisibility, { signal });
  signal.addEventListener(
    'abort',
    () => {
      clearInterval(timer);
    },
    { once: true },
  );
}
