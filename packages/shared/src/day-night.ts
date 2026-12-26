import { SHANGHAI_OFFSET_MS } from './festival.js';

export type TimeOfDayMode = 'auto' | 'day' | 'dusk' | 'night';
export type DayPeriod = 'dawn' | 'day' | 'dusk' | 'night' | 'late_night';

export interface DayNightWeights {
  readonly dawn: number;
  readonly day: number;
  readonly dusk: number;
  readonly night: number;
  readonly lateNight: number;
}

export interface DayNightState {
  readonly hour: number;
  readonly period: DayPeriod;
  readonly weights: DayNightWeights;
  readonly daylight: number;
  readonly duskGlow: number;
  readonly nightFactor: number;
  readonly calmFactor: number;
  readonly sunElevation: number;
  readonly sunAzimuth: number;
}

export const TIME_OF_DAY_MODES: readonly TimeOfDayMode[] = [
  'auto',
  'day',
  'dusk',
  'night',
] as const;

export const TIME_OF_DAY_MODE_HOURS: Readonly<Record<Exclude<TimeOfDayMode, 'auto'>, number>> = {
  day: 12.0,
  dusk: 17.75,
  night: 21.0,
};

export const DAY_PERIOD_LABELS: Readonly<Record<DayPeriod, string>> = {
  dawn: '清晨',
  day: '白天',
  dusk: '傍晚',
  night: '夜晚',
  late_night: '深夜',
};

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function wrapHour(hour: number): number {
  if (!Number.isFinite(hour)) return TIME_OF_DAY_MODE_HOURS.night;
  const mod = hour % 24;
  return mod < 0 ? mod + 24 : mod;
}

export function isValidTimeOfDayMode(raw: unknown): raw is TimeOfDayMode {
  return raw === 'auto' || raw === 'day' || raw === 'dusk' || raw === 'night';
}

/**
 * Returns fractional hour in [0, 24).
 * Uses visitor local timezone for real time and Asia/Shanghai when simTime is active
 * so preview/test URLs render identically across UTC+8 dev hosts and UTC CI runners.
 */
export function getTimeOfDayHour(
  nowMs: number,
  options: { readonly useShanghaiTimezone?: boolean } = {},
): number {
  const safeMs = Number.isFinite(nowMs) ? nowMs : 0;
  if (options.useShanghaiTimezone) {
    const shifted = new Date(safeMs + SHANGHAI_OFFSET_MS);
    return (
      shifted.getUTCHours() +
      shifted.getUTCMinutes() / 60 +
      shifted.getUTCSeconds() / 3600 +
      shifted.getUTCMilliseconds() / 3_600_000
    );
  }
  const local = new Date(safeMs);
  return (
    local.getHours() +
    local.getMinutes() / 60 +
    local.getSeconds() / 3600 +
    local.getMilliseconds() / 3_600_000
  );
}

export function resolveEffectiveHour(mode: TimeOfDayMode, autoHour: number): number {
  if (mode === 'auto') return wrapHour(autoHour);
  return TIME_OF_DAY_MODE_HOURS[mode];
}

function dominantPeriod(w: DayNightWeights): DayPeriod {
  let best: DayPeriod = 'night';
  let max = w.night;
  if (w.dusk > max) {
    best = 'dusk';
    max = w.dusk;
  }
  if (w.dawn > max) {
    best = 'dawn';
    max = w.dawn;
  }
  if (w.day > max) {
    best = 'day';
    max = w.day;
  }
  if (w.lateNight > max) {
    best = 'late_night';
  }
  return best;
}

/**
 * Evaluates smooth, cyclic 24-hour day-night weights and derived atmosphere scalars.
 * In [20:00, 23:00] (including manual 'night' at 21:00), weights.night is strictly 1
 * and all other weights are strictly 0 so the v2.1 night baseline remains identical.
 */
export function getDayNightState(rawHour: number): DayNightState {
  const hour = wrapHour(rawHour);

  let dawn = 0;
  let day = 0;
  let dusk = 0;
  let night = 0;
  let lateNight = 0;

  if (hour < 5.0) {
    lateNight = 1;
  } else if (hour < 6.0) {
    const t = smoothstep(5.0, 6.0, hour);
    lateNight = 1 - t;
    dawn = t;
  } else if (hour < 7.0) {
    dawn = 1;
  } else if (hour < 8.0) {
    const t = smoothstep(7.0, 8.0, hour);
    dawn = 1 - t;
    day = t;
  } else if (hour < 16.0) {
    day = 1;
  } else if (hour < 17.0) {
    const t = smoothstep(16.0, 17.0, hour);
    day = 1 - t;
    dusk = t;
  } else if (hour < 18.5) {
    dusk = 1;
  } else if (hour < 20.0) {
    const t = smoothstep(18.5, 20.0, hour);
    dusk = 1 - t;
    night = t;
  } else if (hour <= 23.0) {
    night = 1;
  } else {
    const t = smoothstep(23.0, 24.0, hour);
    night = 1 - t;
    lateNight = t;
  }

  const weights: DayNightWeights = { dawn, day, dusk, night, lateNight };
  const period = dominantPeriod(weights);
  const daylight = clamp01(day + dawn * 0.44 + dusk * 0.34);
  const duskGlow = clamp01(dusk + dawn * 0.42);
  const nightFactor = clamp01(night + lateNight + dusk * 0.42 + dawn * 0.36);
  const calmFactor = clamp01(lateNight);
  const sunElevation = Math.max(-0.45, Math.min(0.6, Math.sin(((hour - 6) / 12) * Math.PI) * 0.58));
  const sunAzimuth = ((hour - 12) / 12) * Math.PI;

  return {
    hour,
    period,
    weights,
    daylight,
    duskGlow,
    nightFactor,
    calmFactor,
    sunElevation,
    sunAzimuth,
  };
}
