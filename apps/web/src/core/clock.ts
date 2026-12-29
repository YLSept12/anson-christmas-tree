import {
  type DayNightState,
  type DayPeriod,
  type FestivalClockState,
  type FestivalPhase,
  type WeatherKind,
  type WeatherMode,
  getDayNightState,
  getFestivalClockState,
  getTimeOfDayHour,
  parseSimTimeParam,
  parseWeatherParam,
  resolveDailyWeather,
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
  readonly localHour: number;
  readonly dayPeriod: DayPeriod;
  readonly weatherMode: WeatherMode;
  readonly weatherKind: WeatherKind;
}

export interface ClockSyncResult {
  readonly simChanged: boolean;
  readonly simActivated: boolean;
  readonly weatherChanged: boolean;
}

function readSimTimeFromLocation(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    return parseSimTimeParam(new URLSearchParams(window.location.search).get('simTime'));
  } catch {
    return null;
  }
}

function readWeatherFromLocation(): WeatherKind | null {
  if (typeof window === 'undefined') return null;
  try {
    return parseWeatherParam(new URLSearchParams(window.location.search).get('weather'));
  } catch {
    return null;
  }
}

const rawSimTimeMs = readSimTimeFromLocation();
const rawWeatherParam = readWeatherFromLocation();
let serverOffsetMs = 0;
let simActive = Boolean(import.meta.env.DEV && rawSimTimeMs !== null);
let simBaseMs = simActive && rawSimTimeMs !== null ? rawSimTimeMs : 0;
let simAnchorPerf = simActive && typeof performance !== 'undefined' ? performance.now() : 0;
let weatherOverrideActive = Boolean(import.meta.env.DEV && rawWeatherParam !== null);

export function getNowMs(): number {
  if (simActive) {
    return simBaseMs + (performance.now() - simAnchorPerf);
  }
  return Date.now() + serverOffsetMs;
}

export function getAutoTimeHour(): number {
  return getTimeOfDayHour(getNowMs(), { useShanghaiTimezone: simActive });
}

export function getFestivalClock(): FestivalClockState {
  return getFestivalClockState(getNowMs());
}

export function getAutoDayNightState(): DayNightState {
  return getDayNightState(getAutoTimeHour());
}

export function getWeatherOverride(): WeatherKind | null {
  return weatherOverrideActive ? rawWeatherParam : null;
}

export function getEffectiveWeather(): { readonly mode: WeatherMode; readonly kind: WeatherKind } {
  if (weatherOverrideActive && rawWeatherParam !== null) {
    return { mode: rawWeatherParam, kind: rawWeatherParam };
  }
  return { mode: 'auto', kind: resolveDailyWeather(getFestivalClock().dateKey) };
}

export const festivalClock = signal<FestivalClockState>(getFestivalClock());
export const dayNightClock = signal<DayNightState>(getAutoDayNightState());
export const clockSimActive = signal<boolean>(simActive);
export const weatherPreviewActive = signal<boolean>(weatherOverrideActive);

export function refreshClock(): FestivalClockState {
  const next = getFestivalClock();
  const nextDayNight = getAutoDayNightState();
  festivalClock.value = next;
  dayNightClock.value = nextDayNight;
  clockSimActive.value = simActive;
  weatherPreviewActive.value = weatherOverrideActive;
  return next;
}

/**
 * Calibrate client clock offset from authoritative server time and gate `?simTime=`
 * and `?weather=` behind dev mode or server-verified preview permission (admin / ALLOW_SIM_TIME).
 */
export function syncClockFromServer(serverNowMs: number, allowSimTime: boolean): ClockSyncResult {
  if (Number.isFinite(serverNowMs)) {
    serverOffsetMs = serverNowMs - Date.now();
  }
  const prevSim = simActive;
  const prevWeather = weatherOverrideActive;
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
  weatherOverrideActive = Boolean(rawWeatherParam !== null && canSim);
  refreshClock();
  return {
    simChanged: prevSim !== simActive,
    simActivated: !prevSim && simActive,
    weatherChanged: prevWeather !== weatherOverrideActive,
  };
}

export function getClockSnapshot(): ClockSnapshot {
  const state = getFestivalClock();
  const dn = getAutoDayNightState();
  const weather = getEffectiveWeather();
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
    localHour: dn.hour,
    dayPeriod: dn.period,
    weatherMode: weather.mode,
    weatherKind: weather.kind,
  };
}

export function startClockSync(signal: AbortSignal, onTick?: () => void): void {
  const tick = () => {
    refreshClock();
    onTick?.();
  };
  tick();
  const timer = setInterval(tick, 1000);
  const handleVisibility = () => {
    if (document.visibilityState === 'visible') {
      tick();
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
