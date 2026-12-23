import { describe, expect, it } from 'vitest';
import { HEIGHT_TIERS, TIER_LABELS, tierForScore } from '../src/tiers.js';

describe('tierForScore', () => {
  it('maps 10-question scores 5..10 identically to v1 HEIGHT_TIERS', () => {
    for (const score of [5, 6, 7, 8, 9, 10] as const) {
      expect(tierForScore(score, 10, 5)).toEqual({
        score,
        maxHeight: HEIGHT_TIERS[score],
        label: TIER_LABELS[score],
      });
    }
  });

  it('rejects failing scores below passScore for 10-question quizzes', () => {
    for (const score of [0, 1, 2, 3, 4]) {
      expect(tierForScore(score, 10, 5)).toBeNull();
    }
  });

  it('maps scores between a lower custom passScore and 5 to tier 5', () => {
    expect(tierForScore(3, 10, 3)).toEqual({ score: 3, maxHeight: 0.3, label: '下层' });
    expect(tierForScore(4, 10, 3)).toEqual({ score: 4, maxHeight: 0.3, label: '下层' });
    expect(tierForScore(2, 10, 3)).toBeNull();
  });

  it('scales non-10-question quizzes and clamps to tier 5..10', () => {
    expect(tierForScore(3, 6, 3)).toEqual({ score: 3, maxHeight: 0.3, label: '下层' });
    expect(tierForScore(4, 6, 3)).toEqual({ score: 4, maxHeight: 0.55, label: '中层' });
    expect(tierForScore(5, 6, 3)).toEqual({ score: 5, maxHeight: 0.7, label: '中上层' });
    expect(tierForScore(6, 6, 3)).toEqual({ score: 6, maxHeight: 1.0, label: '树顶附近' });
    expect(tierForScore(1, 5, 1)).toEqual({ score: 1, maxHeight: 0.3, label: '下层' });
    expect(tierForScore(0, 8, 1)).toEqual({ score: 0, maxHeight: 0.3, label: '下层' });
  });

  it('rejects negative, non-integer, NaN, and out-of-range scores', () => {
    expect(tierForScore(-1, 10, 5)).toBeNull();
    expect(tierForScore(11, 10, 5)).toBeNull();
    expect(tierForScore(7.5, 10, 5)).toBeNull();
    expect(tierForScore(Number.NaN, 10, 5)).toBeNull();
    expect(tierForScore(Number.POSITIVE_INFINITY, 10, 5)).toBeNull();
    expect(tierForScore(6, 5, 3)).toBeNull();
  });

  it('falls back to 10 questions when totalQuestions is invalid or zero', () => {
    expect(tierForScore(8, 0, 5)).toEqual({ score: 8, maxHeight: 0.7, label: '中上层' });
  });
});
