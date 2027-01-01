import { EGG_TOTAL } from '@anson-tree/shared';
import { describe, expect, it } from 'vitest';
import { EGG_DEFS } from '../src/core/constants.js';
import {
  EGG_GALLERY_ENTRIES,
  GALLERY_ASSET_URLS,
  ROMAN_NUMERALS,
  getEggGalleryEntry,
} from '../src/core/egg-gallery.js';

describe('modern hand-drawn egg gallery model', () => {
  it('preserves all 13 easter egg keys, updated keyword hint, Roman numerals, and lazy gallery WebP paths', () => {
    expect(EGG_DEFS).toHaveLength(EGG_TOTAL);
    expect(EGG_GALLERY_ENTRIES).toHaveLength(EGG_TOTAL);
    expect(ROMAN_NUMERALS).toHaveLength(EGG_TOTAL);

    const keyword = EGG_DEFS.find((def) => def.key === 'keyword');
    expect(keyword?.hint).toBe('信里有些词，树主人看到会特别开心');
    expect(keyword?.hint).not.toContain('和圣诞有关的词');

    for (const url of Object.values(GALLERY_ASSET_URLS)) {
      expect(url).toMatch(/^\/assets\/gallery\/[a-z0-9-]+\.webp$/);
    }

    for (const entry of EGG_GALLERY_ENTRIES) {
      expect(entry.roman).toMatch(/^[IVX]+$/);
      expect(entry.imageUrl).toBe(`/assets/gallery/egg-${entry.key}.webp`);
      expect(getEggGalleryEntry(entry.key)).toEqual(entry);
    }

    expect(getEggGalleryEntry('nonexistent')).toBeUndefined();
  });
});
