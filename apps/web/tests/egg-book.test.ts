import { EGG_TOTAL } from '@anson-tree/shared';
import { describe, expect, it } from 'vitest';
import { EGG_DEFS } from '../src/core/constants.js';
import {
  BOOK_ASSET_URLS,
  BOOK_MAX_PAGE,
  BOOK_MAX_SPREAD,
  BOOK_TOTAL_PAGES,
  EGG_BOOK_ENTRIES,
  MYSTERY_ROMAN_NUMERAL,
  ROMAN_CHAPTER_NUMERALS,
  canStepBookPage,
  clampBookPage,
  eggIndexToTargetPage,
  formatBookPageLabel,
  pageToSpreadIndex,
  spreadToPages,
  stepBookPage,
} from '../src/core/egg-book.js';

describe('antique egg book model and pagination', () => {
  it('preserves all 13 easter egg keys, updated keyword hint, pure Roman numerals, and 18 WebP paths', () => {
    expect(EGG_DEFS).toHaveLength(EGG_TOTAL);
    expect(EGG_BOOK_ENTRIES).toHaveLength(EGG_TOTAL);
    expect(ROMAN_CHAPTER_NUMERALS).toHaveLength(EGG_TOTAL);
    expect(MYSTERY_ROMAN_NUMERAL).toBe('XIV');
    expect(BOOK_TOTAL_PAGES).toBe(15);
    expect(BOOK_MAX_PAGE).toBe(14);
    expect(BOOK_MAX_SPREAD).toBe(7);

    const keyword = EGG_DEFS.find((def) => def.key === 'keyword');
    expect(keyword?.hint).toBe('信里有些词，树主人看到会特别开心');
    expect(keyword?.hint).not.toContain('和圣诞有关的词');

    for (const url of Object.values(BOOK_ASSET_URLS)) {
      expect(url).toMatch(/^\/assets\/book\/[a-z0-9-]+\.webp$/);
    }

    for (const entry of EGG_BOOK_ENTRIES) {
      expect(entry.roman).toMatch(/^[IVX]+$/);
      expect(entry.imageUrl).toBe(`/assets/book/egg-${entry.key}.webp`);
      expect('chapter' in entry).toBe(false);
      expect('note' in entry).toBe(false);
    }
  });

  it('maps single pages and desktop spreads accurately including final mystery spread 13|14', () => {
    expect(clampBookPage(-5)).toBe(0);
    expect(clampBookPage(99)).toBe(14);
    expect(clampBookPage(Number.NaN)).toBe(0);

    expect(pageToSpreadIndex(0)).toBe(0);
    expect(pageToSpreadIndex(1)).toBe(1);
    expect(pageToSpreadIndex(2)).toBe(1);
    expect(pageToSpreadIndex(3)).toBe(2);
    expect(pageToSpreadIndex(13)).toBe(7);
    expect(pageToSpreadIndex(14)).toBe(7);

    expect(spreadToPages(0)).toBe('index');
    expect(spreadToPages(1)).toEqual([1, 2]);
    expect(spreadToPages(4)).toEqual([7, 8]);
    expect(spreadToPages(7)).toEqual([13, 14]);
  });

  it('handles single-page vs desktop spread stepping and directory jumps cleanly', () => {
    expect(eggIndexToTargetPage(0)).toBe(1);
    expect(eggIndexToTargetPage(7)).toBe(8);
    expect(eggIndexToTargetPage(12)).toBe(13);
    expect(pageToSpreadIndex(eggIndexToTargetPage(0))).toBe(1);
    expect(pageToSpreadIndex(eggIndexToTargetPage(7))).toBe(4);
    expect(pageToSpreadIndex(eggIndexToTargetPage(12))).toBe(7);

    // Mobile single-page stepping (0 -> 1 -> ... -> 14)
    expect(canStepBookPage(0, -1, false)).toBe(false);
    expect(canStepBookPage(0, 1, false)).toBe(true);
    expect(stepBookPage(0, 1, false)).toBe(1);
    expect(stepBookPage(1, 1, false)).toBe(2);
    expect(stepBookPage(14, 1, false)).toBe(14);
    expect(canStepBookPage(14, 1, false)).toBe(false);

    // Desktop spread stepping (0 -> 1[1|2] -> 3[3|4] -> ... -> 13[13|14])
    expect(canStepBookPage(0, -1, true)).toBe(false);
    expect(stepBookPage(0, 1, true)).toBe(1);
    expect(stepBookPage(2, 1, true)).toBe(3);
    expect(stepBookPage(3, -1, true)).toBe(1);
    expect(stepBookPage(1, -1, true)).toBe(0);
    expect(stepBookPage(13, 1, true)).toBe(13);
    expect(canStepBookPage(13, 1, true)).toBe(false);
    expect(canStepBookPage(14, 1, true)).toBe(false);
  });

  it('formats Roman numeral page labels for both mobile and desktop layouts', () => {
    expect(formatBookPageLabel(0, false)).toBe('扉页');
    expect(formatBookPageLabel(0, true)).toBe('扉页');
    expect(formatBookPageLabel(1, false)).toBe('I / XIV');
    expect(formatBookPageLabel(14, false)).toBe('XIV / XIV');
    expect(formatBookPageLabel(1, true)).toBe('I–II / XIV');
    expect(formatBookPageLabel(8, true)).toBe('VII–VIII / XIV');
    expect(formatBookPageLabel(13, true)).toBe('XIII–XIV / XIV');
  });
});
