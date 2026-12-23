import type { TierInfo } from './contracts.js';

export const HEIGHT_TIERS = {
  5: 0.3,
  6: 0.42,
  7: 0.55,
  8: 0.7,
  9: 0.85,
  10: 1.0,
} as const;

export type TierScoreKey = keyof typeof HEIGHT_TIERS;

export const TIER_LABELS: Record<TierScoreKey, string> = {
  5: '下层',
  6: '中下层',
  7: '中层',
  8: '中上层',
  9: '上层',
  10: '树顶附近',
};

function isTierScoreKey(score: number): score is TierScoreKey {
  return score >= 5 && score <= 10 && Number.isInteger(score);
}

function clampToTierKey(raw: number): TierScoreKey {
  if (raw <= 5) return 5;
  if (raw >= 10) return 10;
  return raw as TierScoreKey;
}

/**
 * Maps a quiz score to the highest normalized tree height (0 bottom .. 1 top)
 * allowed for ornament placement, matching v1 server.js#tierForScore exactly.
 *
 * Parity notes:
 * - For 10-question quizzes, scores 5..10 map directly via HEIGHT_TIERS, and
 *   any score in [passScore, 4] falls back to tier 5.
 * - For non-10-question quizzes, score/total is scaled to 0..10 and clamped
 *   into [5, 10] (callers enforce score >= passScore before issuing tokens).
 */
export function tierForScore(
  score: number,
  totalQuestions = 10,
  passScore?: number,
): TierInfo | null {
  if (!Number.isInteger(score) || score < 0) return null;
  const total = Number.isInteger(totalQuestions) && totalQuestions > 0 ? totalQuestions : 10;
  if (score > total) return null;

  const effectivePassScore = passScore ?? Math.ceil(total / 2);

  if (total === 10) {
    if (isTierScoreKey(score)) {
      return {
        score,
        maxHeight: HEIGHT_TIERS[score],
        label: TIER_LABELS[score],
      };
    }
    if (score >= effectivePassScore) {
      return {
        score,
        maxHeight: HEIGHT_TIERS[5],
        label: TIER_LABELS[5],
      };
    }
    return null;
  }

  const scaled = clampToTierKey(Math.round((score / total) * 10));
  return {
    score,
    maxHeight: HEIGHT_TIERS[scaled],
    label: TIER_LABELS[scaled],
  };
}
