import { EGG_DEFS, type EggDefinition } from './constants.js';

export const BOOK_TOTAL_PAGES = 15;
export const BOOK_MAX_PAGE = BOOK_TOTAL_PAGES - 1; // 14 (0=index, 1..13=eggs, 14=mystery)
export const BOOK_MAX_SPREAD = 7; // 0=index spread, 1..7=[1|2]..[13|14]
export const DESKTOP_SPREAD_MIN_WIDTH = 768;

export const BOOK_ASSET_URLS = {
  parchment: '/assets/book/parchment-page.webp',
  leather: '/assets/book/leather-cover.webp',
  waxSeal: '/assets/book/wax-seal.webp',
  lockedPlate: '/assets/book/locked-plate.webp',
  mysteryPlate: '/assets/book/mystery-plate.webp',
} as const;

export const ROMAN_CHAPTER_NUMERALS = [
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
  'XI',
  'XII',
  'XIII',
] as const;

export const MYSTERY_ROMAN_NUMERAL = 'XIV';

export interface EggBookEntry extends EggDefinition {
  readonly index: number;
  readonly page: number;
  readonly roman: string;
  readonly imageUrl: string;
}

export const EGG_BOOK_ENTRIES: readonly EggBookEntry[] = EGG_DEFS.map((def, idx) => ({
  ...def,
  index: idx,
  page: idx + 1,
  roman: ROMAN_CHAPTER_NUMERALS[idx] ?? String(idx + 1),
  imageUrl: `/assets/book/egg-${def.key}.webp`,
}));

export function clampBookPage(page: number): number {
  if (!Number.isFinite(page)) return 0;
  return Math.max(0, Math.min(BOOK_MAX_PAGE, Math.trunc(page)));
}

export function pageToSpreadIndex(page: number): number {
  const safe = clampBookPage(page);
  if (safe === 0) return 0;
  return Math.floor((safe - 1) / 2) + 1;
}

export function spreadToPages(spread: number): readonly [number, number] | 'index' {
  const safe = Number.isFinite(spread)
    ? Math.max(0, Math.min(BOOK_MAX_SPREAD, Math.trunc(spread)))
    : 0;
  if (safe === 0) return 'index';
  const left = (safe - 1) * 2 + 1;
  return [left, left + 1] as const;
}

export function eggIndexToTargetPage(eggIndex: number): number {
  if (!Number.isFinite(eggIndex)) return 1;
  const clamped = Math.max(0, Math.min(EGG_DEFS.length - 1, Math.trunc(eggIndex)));
  return clamped + 1;
}

export function canStepBookPage(currentPage: number, delta: -1 | 1, isSpread: boolean): boolean {
  const safe = clampBookPage(currentPage);
  if (!isSpread) {
    return delta < 0 ? safe > 0 : safe < BOOK_MAX_PAGE;
  }
  const spread = pageToSpreadIndex(safe);
  return delta < 0 ? spread > 0 : spread < BOOK_MAX_SPREAD;
}

export function stepBookPage(currentPage: number, delta: -1 | 1, isSpread: boolean): number {
  const safe = clampBookPage(currentPage);
  if (!isSpread) {
    return clampBookPage(safe + delta);
  }
  const spread = pageToSpreadIndex(safe);
  const nextSpread = Math.max(0, Math.min(BOOK_MAX_SPREAD, spread + delta));
  if (nextSpread === 0) return 0;
  return (nextSpread - 1) * 2 + 1;
}

function pageToRoman(pageNum: number): string {
  if (pageNum === BOOK_MAX_PAGE) return MYSTERY_ROMAN_NUMERAL;
  return ROMAN_CHAPTER_NUMERALS[pageNum - 1] ?? String(pageNum);
}

export function formatBookPageLabel(currentPage: number, isSpread: boolean): string {
  const safe = clampBookPage(currentPage);
  if (safe === 0) return '扉页';
  if (isSpread) {
    const spread = pageToSpreadIndex(safe);
    const left = (spread - 1) * 2 + 1;
    return `${pageToRoman(left)}–${pageToRoman(left + 1)} / ${MYSTERY_ROMAN_NUMERAL}`;
  }
  return `${pageToRoman(safe)} / ${MYSTERY_ROMAN_NUMERAL}`;
}
