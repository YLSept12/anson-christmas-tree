export const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;
const MIN_SIM_YEAR = 2000;
const MAX_SIM_YEAR = 2100;

export type FestivalPhase = 'off_season' | 'december_countdown' | 'christmas_eve' | 'christmas_day';

export interface FestivalRemaining {
  readonly totalMs: number;
  readonly days: number;
  readonly hours: number;
  readonly minutes: number;
  readonly seconds: number;
}

export interface FestivalClockState {
  readonly nowMs: number;
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
  readonly dateKey: string;
  readonly phase: FestivalPhase;
  readonly targetYear: number;
  readonly targetMs: number;
  readonly remaining: FestivalRemaining;
  readonly isHolidayWindow: boolean;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function shanghaiYear(ms: number): number {
  return new Date(ms + SHANGHAI_OFFSET_MS).getUTCFullYear();
}

function isInAllowedYearRange(ms: number): boolean {
  if (!Number.isFinite(ms)) return false;
  const year = shanghaiYear(ms);
  return year >= MIN_SIM_YEAR && year <= MAX_SIM_YEAR;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

/**
 * Pure festival clock evaluated strictly in Asia/Shanghai (UTC+8, no DST).
 * Never depends on the caller's OS or browser local timezone.
 */
export function getFestivalClockState(nowMs: number): FestivalClockState {
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : 0;
  const shifted = new Date(safeNowMs + SHANGHAI_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const second = shifted.getUTCSeconds();
  const dateKey = `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;

  let phase: FestivalPhase;
  let targetYear: number;
  if (month === 12 && day === 25) {
    phase = 'christmas_day';
    targetYear = year;
  } else if (month === 12 && day === 24) {
    phase = 'christmas_eve';
    targetYear = year;
  } else if (month === 12 && day >= 1 && day <= 23) {
    phase = 'december_countdown';
    targetYear = year;
  } else if (month === 12 && day >= 26) {
    phase = 'off_season';
    targetYear = year + 1;
  } else {
    phase = 'off_season';
    targetYear = year;
  }

  const targetMs = Date.UTC(targetYear, 11, 25, 0, 0, 0) - SHANGHAI_OFFSET_MS;

  let remaining: FestivalRemaining;
  if (phase === 'christmas_day') {
    remaining = { totalMs: 0, days: 0, hours: 0, minutes: 0, seconds: 0 };
  } else {
    const totalMs = Math.max(0, targetMs - safeNowMs);
    const totalSeconds = Math.floor(totalMs / 1000);
    const days = Math.floor(totalSeconds / (DAY_MS / 1000));
    const hours = Math.floor((totalSeconds % (DAY_MS / 1000)) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    remaining = { totalMs, days, hours, minutes, seconds };
  }

  return {
    nowMs: safeNowMs,
    year,
    month,
    day,
    hour,
    minute,
    second,
    dateKey,
    phase,
    targetYear,
    targetMs,
    remaining,
    isHolidayWindow: phase === 'christmas_eve' || phase === 'christmas_day',
  };
}

const ISO_SIM_TIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?)?$/i;

/**
 * Parse a `?simTime=` query value (ISO-8601 string or millisecond timestamp)
 * constrained to Asia/Shanghai years 2000-2100. Returns null for invalid input.
 */
export function parseSimTimeParam(raw: string | null | undefined): number | null {
  if (typeof raw !== 'string') return null;
  let trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^-?\d+$/.test(trimmed)) {
    const ms = Number(trimmed);
    if (!Number.isSafeInteger(ms) || !isInAllowedYearRange(ms)) return null;
    return ms;
  }

  // URLSearchParams decodes unencoded '+' in '+08:00' query strings as a space.
  trimmed = trimmed.replace(/([T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?) (\d{2}:\d{2})$/, '$1+$2');

  const match = ISO_SIM_TIME_RE.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = match[4] !== undefined ? Number(match[4]) : 0;
  const minute = match[5] !== undefined ? Number(match[5]) : 0;
  const second = match[6] !== undefined ? Number(match[6]) : 0;
  const msPart = match[7] !== undefined ? Number(match[7].padEnd(3, '0')) : 0;
  const tz = match[8];

  if (!isValidCalendarDate(year, month, day)) return null;
  if (hour > 23 || minute > 59 || second > 59 || msPart > 999) return null;

  let offsetMs = SHANGHAI_OFFSET_MS;
  if (tz) {
    if (tz.toUpperCase() === 'Z') {
      offsetMs = 0;
    } else {
      const sign = tz[0] === '-' ? -1 : 1;
      const offH = Number(tz.slice(1, 3));
      const offM = Number(tz.slice(4, 6));
      if (offH > 23 || offM > 59) return null;
      offsetMs = sign * (offH * 60 + offM) * 60_000;
    }
  }

  const parsedMs = Date.UTC(year, month - 1, day, hour, minute, second, msPart) - offsetMs;
  if (!isInAllowedYearRange(parsedMs)) return null;
  return parsedMs;
}
