import {
  type HolidayStampKey,
  MAX_GINGERBREAD_YEAR,
  MIN_GINGERBREAD_YEAR,
  type TimeOfDayMode,
  isHolidayStampKey,
  isValidTimeOfDayMode,
} from '@anson-tree/shared';
import type { QualityTier, SnowLevel, ThemeId } from '../scene/types.js';
import { THEMES, THEME_IDS } from '../theme/themes.js';
import { EGG_KEYS } from './constants.js';

// Only device-local visual preferences live in Web Storage.
// Never store visitor deviceId, quiz tokens, or credentials here.
const KEY_THEME = 'xtree-theme';
const KEY_TIME_MODE = 'xtree-time-mode';
const KEY_SNOW = 'xtree-snow';
const KEY_QUALITY = 'xtree-quality';
const KEY_EGGS = 'xtree-eggs';
const KEY_BOX = 'xtree-box';
const KEY_MILESTONE = 'xtree-milestone';
const KEY_AUTOENTER = 'xtree-autoenter';
const KEY_XMAS_CARD_YEAR = 'xtree-xmas-card-year';
const KEY_HOLIDAY_STAMPS = 'xtree-holiday-stamps';
const KEY_ANNUAL_RESIDENTS = 'xtree-annual-residents';

export type HolidayStampMap = Partial<Record<HolidayStampKey, number>>;

export function loadThemeId(): ThemeId {
  try {
    const raw = localStorage.getItem(KEY_THEME);
    if (raw && THEME_IDS.includes(raw as ThemeId)) {
      return raw as ThemeId;
    }
  } catch {
    // Ignore storage errors in private browsing
  }
  return THEMES[0].id;
}

export function saveThemeId(id: ThemeId): void {
  try {
    localStorage.setItem(KEY_THEME, id);
  } catch {
    // Ignore storage errors
  }
}

export function loadTimeMode(): TimeOfDayMode {
  try {
    const raw = localStorage.getItem(KEY_TIME_MODE);
    if (isValidTimeOfDayMode(raw)) {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return 'auto';
}

export function saveTimeMode(mode: TimeOfDayMode): void {
  try {
    localStorage.setItem(KEY_TIME_MODE, mode);
  } catch {
    // Ignore storage errors
  }
}

export function loadSnowLevel(): SnowLevel {
  try {
    const raw = Number.parseInt(localStorage.getItem(KEY_SNOW) ?? '', 10);
    if (raw === 0 || raw === 1 || raw === 2) {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return 2;
}

export function saveSnowLevel(level: SnowLevel): void {
  try {
    localStorage.setItem(KEY_SNOW, String(level));
  } catch {
    // Ignore storage errors
  }
}

export function loadQualityPref(): QualityTier | null {
  try {
    const raw = localStorage.getItem(KEY_QUALITY);
    if (raw === 'high' || raw === 'balanced' || raw === 'saver') {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

export function saveQualityPref(tier: QualityTier): void {
  try {
    localStorage.setItem(KEY_QUALITY, tier);
  } catch {
    // Ignore storage errors
  }
}

export function loadFoundEggs(): Set<string> {
  try {
    const raw = localStorage.getItem(KEY_EGGS);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((k): k is string => typeof k === 'string' && EGG_KEYS.has(k)));
  } catch {
    return new Set();
  }
}

export function saveFoundEggs(eggs: ReadonlySet<string>): void {
  try {
    localStorage.setItem(KEY_EGGS, JSON.stringify([...eggs]));
  } catch {
    // Ignore storage errors
  }
}

export function loadBoxUnlocked(): boolean {
  try {
    return localStorage.getItem(KEY_BOX) === '1';
  } catch {
    return false;
  }
}

export function saveBoxUnlocked(): void {
  try {
    localStorage.setItem(KEY_BOX, '1');
  } catch {
    // Ignore storage errors
  }
}

export function loadMilestoneCelebrated(): boolean {
  try {
    return localStorage.getItem(KEY_MILESTONE) === '1';
  } catch {
    return false;
  }
}

export function saveMilestoneCelebrated(): void {
  try {
    localStorage.setItem(KEY_MILESTONE, '1');
  } catch {
    // Ignore storage errors
  }
}

export function consumeAutoEnterFlag(): boolean {
  try {
    const hit = sessionStorage.getItem(KEY_AUTOENTER) === '1';
    if (hit) sessionStorage.removeItem(KEY_AUTOENTER);
    return hit;
  } catch {
    return false;
  }
}

export function setAutoEnterFlag(): void {
  try {
    sessionStorage.setItem(KEY_AUTOENTER, '1');
  } catch {
    // Ignore storage errors
  }
}

export function loadXmasCardYear(): number | null {
  try {
    const raw = Number.parseInt(localStorage.getItem(KEY_XMAS_CARD_YEAR) ?? '', 10);
    if (Number.isInteger(raw) && raw >= 2000 && raw <= 2100) {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

export function saveXmasCardYear(year: number): void {
  try {
    localStorage.setItem(KEY_XMAS_CARD_YEAR, String(year));
  } catch {
    // Ignore storage errors
  }
}

export function loadHolidayStamps(): HolidayStampMap {
  try {
    const raw = localStorage.getItem(KEY_HOLIDAY_STAMPS);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: HolidayStampMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (
        isHolidayStampKey(k) &&
        typeof v === 'number' &&
        Number.isInteger(v) &&
        v >= 2000 &&
        v <= 2100
      ) {
        result[k] = v;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function saveHolidayStamps(stamps: HolidayStampMap): void {
  try {
    localStorage.setItem(KEY_HOLIDAY_STAMPS, JSON.stringify(stamps));
  } catch {
    // Ignore storage errors
  }
}

export function loadMetAnnualResidents(): Set<number> {
  try {
    const raw = localStorage.getItem(KEY_ANNUAL_RESIDENTS);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter(
        (y): y is number =>
          typeof y === 'number' &&
          Number.isInteger(y) &&
          y >= MIN_GINGERBREAD_YEAR &&
          y <= MAX_GINGERBREAD_YEAR,
      ),
    );
  } catch {
    return new Set();
  }
}

export function saveMetAnnualResidents(years: ReadonlySet<number>): void {
  try {
    localStorage.setItem(KEY_ANNUAL_RESIDENTS, JSON.stringify([...years].sort((a, b) => b - a)));
  } catch {
    // Ignore storage errors
  }
}
