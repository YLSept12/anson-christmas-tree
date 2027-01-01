import { EGG_DEFS, type EggDefinition } from './constants.js';

export const GALLERY_ASSET_URLS = {
  locked: '/assets/gallery/locked.webp',
  stampSeal: '/assets/gallery/stamp-seal.webp',
  gingerbreadBadge: '/assets/gallery/gingerbread-badge.webp',
} as const;

export const ROMAN_NUMERALS = [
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

export interface EggGalleryEntry extends EggDefinition {
  readonly index: number;
  readonly roman: string;
  readonly imageUrl: string;
}

export const EGG_GALLERY_ENTRIES: readonly EggGalleryEntry[] = EGG_DEFS.map((def, idx) => ({
  ...def,
  index: idx,
  roman: ROMAN_NUMERALS[idx] ?? String(idx + 1),
  imageUrl: `/assets/gallery/egg-${def.key}.webp`,
}));

export function getEggGalleryEntry(key: string): EggGalleryEntry | undefined {
  return EGG_GALLERY_ENTRIES.find((entry) => entry.key === key);
}
