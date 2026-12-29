import { describe, expect, it } from 'vitest';
import {
  ROAST_DONENESS_THRESHOLDS,
  ROAST_HEAT_MAX_HEIGHT,
  ROAST_HEAT_MAX_RADIUS,
  ROAST_HEAT_MIN_HEIGHT,
  ROAST_OPTIMAL_HEIGHT,
  advanceRoastDoneness,
  computeRoastHeatFactor,
  getMarshmallowTier,
  pickMarshmallowEatLine,
  sampleMarshmallowColor,
} from '../src/campfire.js';

describe('campfire & marshmallow roasting pure logic', () => {
  it('computes smooth heat inside flame zone and returns 0 when held away from fire', () => {
    const peak = computeRoastHeatFactor(0, ROAST_OPTIMAL_HEIGHT);
    expect(peak).toBeCloseTo(1, 5);

    const mid = computeRoastHeatFactor(0.2, 0.36);
    expect(mid).toBeGreaterThan(0.35);
    expect(mid).toBeLessThan(peak);

    // Outside radial or vertical bounds: strictly 0
    expect(computeRoastHeatFactor(ROAST_HEAT_MAX_RADIUS, ROAST_OPTIMAL_HEIGHT)).toBe(0);
    expect(computeRoastHeatFactor(0.85, ROAST_OPTIMAL_HEIGHT)).toBe(0);
    expect(computeRoastHeatFactor(0, ROAST_HEAT_MIN_HEIGHT)).toBe(0);
    expect(computeRoastHeatFactor(0, ROAST_HEAT_MAX_HEIGHT)).toBe(0);
    expect(computeRoastHeatFactor(Number.NaN, 0.4)).toBe(0);
  });

  it('advances doneness monotonically when heated and freezes when moved off-fire', () => {
    let d = 0;
    const heat = computeRoastHeatFactor(0.08, ROAST_OPTIMAL_HEIGHT);
    d = advanceRoastDoneness(d, heat, 1.5);
    expect(d).toBeGreaterThan(ROAST_DONENESS_THRESHOLDS.golden);

    // Off-fire must not increase or decrease doneness
    const afterOffFire = advanceRoastDoneness(d, 0, 4.0);
    expect(afterOffFire).toBe(d);

    // Saturates cleanly at 1.0
    const maxed = advanceRoastDoneness(d, 1.0, 20.0);
    expect(maxed).toBe(1);
  });

  it('classifies all four doneness tiers and triggers smoking at >= 0.86', () => {
    expect(getMarshmallowTier(0)).toBe('raw');
    expect(getMarshmallowTier(0.249)).toBe('raw');
    expect(getMarshmallowTier(0.25)).toBe('golden');
    expect(getMarshmallowTier(0.619)).toBe('golden');
    expect(getMarshmallowTier(0.62)).toBe('toasted');
    expect(getMarshmallowTier(0.859)).toBe('toasted');
    expect(getMarshmallowTier(0.86)).toBe('charred');
    expect(getMarshmallowTier(1.0)).toBe('charred');

    expect(sampleMarshmallowColor(0.85).isSmoking).toBe(false);
    expect(sampleMarshmallowColor(0.86).isSmoking).toBe(true);
    expect(sampleMarshmallowColor(0.98).isSmoking).toBe(true);
  });

  it('smoothly and monotonically darkens RGB color from white to golden to toasted to charred', () => {
    const samples = [0, 0.2, 0.38, 0.55, 0.74, 0.86, 1.0].map((d) => sampleMarshmallowColor(d));

    expect(samples[0]?.hex).toBe('#fffaf0');
    expect(samples[2]?.hex).toBe('#f0c878');
    expect(samples[4]?.hex).toBe('#b66b28');
    expect(samples[6]?.hex).toBe('#472c1c');

    for (let i = 1; i < samples.length; i++) {
      const prev = samples[i - 1];
      const cur = samples[i];
      expect(prev).toBeDefined();
      expect(cur).toBeDefined();
      if (!prev || !cur) continue;
      expect(cur.r).toBeLessThanOrEqual(prev.r + 1e-6);
      expect(cur.g).toBeLessThanOrEqual(prev.g + 1e-6);
      expect(cur.b).toBeLessThanOrEqual(prev.b + 1e-6);
    }
  });

  it('returns warm non-punitive feedback lines for every doneness tier', () => {
    const tiers = [0.05, 0.4, 0.72, 0.95];
    for (const d of tiers) {
      const line0 = pickMarshmallowEatLine(d, () => 0.0);
      const line1 = pickMarshmallowEatLine(d, () => 0.99);
      expect(line0.length).toBeGreaterThanOrEqual(6);
      expect(line1.length).toBeGreaterThanOrEqual(6);
      expect(line0).not.toMatch(/失败|错误|焦了不能吃|警告/);
      expect(line1).not.toMatch(/失败|错误|焦了不能吃|警告/);
    }
  });
});
