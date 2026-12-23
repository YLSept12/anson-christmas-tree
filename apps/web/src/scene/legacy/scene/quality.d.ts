import type { QualityTier } from '../../types.js';
import type { LegacyQualityConfig } from './index.js';

export const QUALITY: Readonly<Record<QualityTier, LegacyQualityConfig>>;
export function detectQuality(): QualityTier;
export function readSavedQuality(): QualityTier | null;
