import { describe, expect, it } from 'vitest';
import {
  CLEARING_TRAIN_OBSTACLES,
  TRAIN_CAR_BUMP_COOLDOWN_S,
  TRAIN_SSE_DEBOUNCE_MS,
  TRAIN_TRACK_WAYPOINTS,
  TRAIN_WHISTLE_COOLDOWN_S,
  type TrainWaypoint,
  createTrainCooldownState,
  evaluateTrackClearances,
  getTrainSpeedFactor,
  tryConsumeTrainCarBump,
  tryConsumeTrainSseNotify,
  tryConsumeTrainWhistle,
  wrapTrackProgress,
} from '../src/train.js';

function sampleClosedCatmullRom(
  pts: readonly TrainWaypoint[],
  stepsPerSeg = 24,
): readonly TrainWaypoint[] {
  const n = pts.length;
  const out: TrainWaypoint[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    if (!p0 || !p1 || !p2 || !p3) continue;
    for (let s = 0; s < stepsPerSeg; s++) {
      const t = s / stepsPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const z =
        0.5 *
        (2 * p1.z +
          (-p0.z + p2.z) * t +
          (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
          (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3);
      out.push({ x, z });
    }
  }
  return out;
}

describe('toy steam train track, pacing, and cooldown rules', () => {
  it('maintains positive physical clearance from all clearing landmarks including campfire, voice-capsule, and gingerbread-bakery', () => {
    const samples = sampleClosedCatmullRom(TRAIN_TRACK_WAYPOINTS, 30);
    const report = evaluateTrackClearances(samples, CLEARING_TRAIN_OBSTACLES);
    expect(report.length).toBe(CLEARING_TRAIN_OBSTACLES.length);
    const campfireReport = report.find((item) => item.name === 'campfire');
    expect(campfireReport).toBeDefined();
    expect(campfireReport?.netClearance).toBeGreaterThan(0.35);
    const voiceReport = report.find((item) => item.name === 'voice-capsule');
    expect(voiceReport).toBeDefined();
    expect(voiceReport?.netClearance).toBeGreaterThan(0.05);
    const bakeryReport = report.find((item) => item.name === 'gingerbread-bakery');
    expect(bakeryReport).toBeDefined();
    expect(bakeryReport?.netClearance).toBeGreaterThan(0.4);
    for (const item of report) {
      expect(
        item.netClearance,
        `${item.name} clearance (${item.netClearance.toFixed(3)}m)`,
      ).toBeGreaterThan(0.05);
    }
  });

  it('modulates speed smoothly along the loop and slows gently in late night', () => {
    expect(wrapTrackProgress(-0.15)).toBeCloseTo(0.85, 6);
    expect(wrapTrackProgress(1.25)).toBeCloseTo(0.25, 6);

    const frontSpeed = getTrainSpeedFactor(0.0, 1.0);
    const cabinSpeed = getTrainSpeedFactor(0.74, 1.0);
    const lateNightSpeed = getTrainSpeedFactor(0.0, 0.72);

    expect(frontSpeed).toBeGreaterThan(cabinSpeed);
    expect(cabinSpeed).toBeGreaterThanOrEqual(0.6);
    expect(lateNightSpeed).toBeLessThan(frontSpeed);
  });

  it('enforces whistle anti-spam, car bump cooldown, and SSE debounce merging', () => {
    let st = createTrainCooldownState();

    // Whistle cooldown (2.2s)
    const w1 = tryConsumeTrainWhistle(st, 10.0);
    expect(w1.allowed).toBe(true);
    st = w1.state;

    const w2 = tryConsumeTrainWhistle(st, 10.0 + TRAIN_WHISTLE_COOLDOWN_S - 0.1);
    expect(w2.allowed).toBe(false);

    const w3 = tryConsumeTrainWhistle(st, 10.0 + TRAIN_WHISTLE_COOLDOWN_S + 0.05);
    expect(w3.allowed).toBe(true);
    st = w3.state;

    // Car bump cooldown (0.9s)
    const b1 = tryConsumeTrainCarBump(st, 20.0);
    expect(b1.allowed).toBe(true);
    st = b1.state;

    const b2 = tryConsumeTrainCarBump(st, 20.0 + TRAIN_CAR_BUMP_COOLDOWN_S - 0.1);
    expect(b2.allowed).toBe(false);

    const b3 = tryConsumeTrainCarBump(st, 20.0 + TRAIN_CAR_BUMP_COOLDOWN_S + 0.05);
    expect(b3.allowed).toBe(true);
    st = b3.state;

    // SSE new-ornament debounce (>= 4.5s)
    const s1 = tryConsumeTrainSseNotify(st, 100_000);
    expect(s1.allowed).toBe(true);
    st = s1.state;

    const s2 = tryConsumeTrainSseNotify(st, 100_000 + TRAIN_SSE_DEBOUNCE_MS - 500);
    expect(s2.allowed).toBe(false);

    const s3 = tryConsumeTrainSseNotify(st, 100_000 + TRAIN_SSE_DEBOUNCE_MS + 100);
    expect(s3.allowed).toBe(true);
  });
});
