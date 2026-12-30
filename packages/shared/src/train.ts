import { GINGERBREAD_BAKERY_OCCUPIED_RADIUS, GINGERBREAD_BAKERY_POSITION } from './gingerbread.js';
import { VOICE_CAPSULE_OCCUPIED_RADIUS, VOICE_CAPSULE_POSITION } from './voice.js';

export type TrainWhistleVariant = 'near' | 'distant';

export interface TrainWaypoint {
  readonly x: number;
  readonly z: number;
}

export interface TrainObstacle {
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly occupiedRadius: number;
}

export interface TrainClearanceReport {
  readonly name: string;
  readonly centerDistance: number;
  readonly netClearance: number;
}

export interface TrainCooldownState {
  readonly lastWhistleAt: number;
  readonly lastCarBumpAt: number;
  readonly lastSseAt: number;
}

/**
 * Narrow-gauge toy steam train closed loop waypoints around the hero fir.
 * Radius stays in [3.15m, 3.70m], threading cleanly clear of the tree base,
 * regular & annual gifts, bear, snowman, mailbox, signpost+owl, cabin porch,
 * bench, streetlamp, frozen pond, and all 3 path lanterns.
 */
export const TRAIN_TRACK_WAYPOINTS: readonly TrainWaypoint[] = [
  { x: 0.0, z: 3.38 },
  { x: 2.02, z: 3.04 },
  { x: 3.42, z: 2.08 },
  { x: 3.28, z: 0.38 },
  { x: 3.22, z: -1.16 },
  { x: 2.24, z: -2.96 },
  { x: 0.05, z: -3.42 },
  { x: -1.98, z: -3.05 },
  { x: -2.82, z: -1.96 },
  { x: -3.6, z: -0.44 },
  { x: -3.42, z: 1.32 },
  { x: -2.18, z: 2.86 },
] as const;

export const TRAIN_HALF_WIDTH = 0.18;
export const TRAIN_WHISTLE_COOLDOWN_S = 2.2;
export const TRAIN_CAR_BUMP_COOLDOWN_S = 0.9;
export const TRAIN_SSE_DEBOUNCE_MS = 4500;
export const TRAIN_BASE_LAP_SECONDS = 38;

/**
 * All clearing landmarks and their physical occupied ground-level footprint radii
 * (at train elevation 0..0.48m) used for pure collision-clearance verification.
 */
export const CLEARING_TRAIN_OBSTACLES: readonly TrainObstacle[] = [
  { name: 'tree-base', x: 0, z: 0, occupiedRadius: 2.15 },
  { name: 'gift-0', x: Math.cos(0.32) * 1.78, z: Math.sin(0.32) * 1.78, occupiedRadius: 0.28 },
  { name: 'gift-1', x: Math.cos(1.03) * 2.02, z: Math.sin(1.03) * 2.02, occupiedRadius: 0.24 },
  { name: 'gift-2', x: Math.cos(1.8) * 1.72, z: Math.sin(1.8) * 1.72, occupiedRadius: 0.26 },
  { name: 'annual-gift', x: -1.25, z: 1.98, occupiedRadius: 0.34 },
  { name: 'character-bear', x: -2.25, z: 0.95, occupiedRadius: 0.45 },
  { name: 'snowman', x: 2.62, z: 1.38, occupiedRadius: 0.4 },
  { name: 'mailbox', x: -3.0, z: -0.6, occupiedRadius: 0.22 },
  {
    name: 'voice-capsule',
    x: VOICE_CAPSULE_POSITION.x,
    z: VOICE_CAPSULE_POSITION.z,
    occupiedRadius: VOICE_CAPSULE_OCCUPIED_RADIUS,
  },
  {
    name: 'gingerbread-bakery',
    x: GINGERBREAD_BAKERY_POSITION.x,
    z: GINGERBREAD_BAKERY_POSITION.z,
    occupiedRadius: GINGERBREAD_BAKERY_OCCUPIED_RADIUS,
  },
  { name: 'signpost-owl', x: 2.2, z: -1.4, occupiedRadius: 0.52 },
  { name: 'cabin-porch', x: -4.12, z: -3.0, occupiedRadius: 0.65 },
  { name: 'cabin-body', x: -5.9, z: -4.2, occupiedRadius: 2.15 },
  { name: 'bench', x: 4.35, z: -0.35, occupiedRadius: 0.72 },
  { name: 'streetlamp', x: 5.35, z: -1.6, occupiedRadius: 0.3 },
  { name: 'campfire', x: 4.05, z: -2.55, occupiedRadius: 0.65 },
  { name: 'pond', x: 5.45, z: 1.35, occupiedRadius: 1.5 },
  { name: 'path-lantern-0', x: -3.6, z: -2.22, occupiedRadius: 0.12 },
  { name: 'path-lantern-1', x: -4.01, z: -0.33, occupiedRadius: 0.12 },
  { name: 'path-lantern-2', x: -2.27, z: 0.27, occupiedRadius: 0.12 },
] as const;

export function wrapTrackProgress(u: number): number {
  if (!Number.isFinite(u)) return 0;
  const mod = u % 1;
  return mod < 0 ? mod + 1 : mod;
}

/**
 * Non-uniform gentle pacing multiplier along the loop:
 * slightly unhurried near curves and the cabin yard (~0.78x..1.08x),
 * never mechanical constant velocity.
 */
export function getTrainSpeedFactor(u: number, motionMul = 1): number {
  const phase = wrapTrackProgress(u) * Math.PI * 2;
  // Gentle slowdown around the back-left cabin yard (~u = 0.68..0.82) and curves
  const cabinSlow = 1 - 0.18 * Math.exp(-(((wrapTrackProgress(u) - 0.74) / 0.12) ** 2));
  const curveRipple = 1 + 0.08 * Math.cos(phase * 2 - 0.4) - 0.04 * Math.sin(phase * 3);
  const safeMotion = Math.max(0.4, Math.min(1.25, Number.isFinite(motionMul) ? motionMul : 1));
  return Math.max(0.55, Math.min(1.15, cabinSlow * curveRipple * safeMotion));
}

export function createTrainCooldownState(): TrainCooldownState {
  return {
    lastWhistleAt: Number.NEGATIVE_INFINITY,
    lastCarBumpAt: Number.NEGATIVE_INFINITY,
    lastSseAt: Number.NEGATIVE_INFINITY,
  };
}

export function tryConsumeTrainWhistle(
  state: TrainCooldownState,
  nowSec: number,
  cooldownSec = TRAIN_WHISTLE_COOLDOWN_S,
): { readonly allowed: boolean; readonly state: TrainCooldownState } {
  if (!Number.isFinite(nowSec) || nowSec - state.lastWhistleAt < cooldownSec) {
    return { allowed: false, state };
  }
  return {
    allowed: true,
    state: { ...state, lastWhistleAt: nowSec },
  };
}

export function tryConsumeTrainCarBump(
  state: TrainCooldownState,
  nowSec: number,
  cooldownSec = TRAIN_CAR_BUMP_COOLDOWN_S,
): { readonly allowed: boolean; readonly state: TrainCooldownState } {
  if (!Number.isFinite(nowSec) || nowSec - state.lastCarBumpAt < cooldownSec) {
    return { allowed: false, state };
  }
  return {
    allowed: true,
    state: { ...state, lastCarBumpAt: nowSec },
  };
}

export function tryConsumeTrainSseNotify(
  state: TrainCooldownState,
  nowMs: number,
  debounceMs = TRAIN_SSE_DEBOUNCE_MS,
): { readonly allowed: boolean; readonly state: TrainCooldownState } {
  if (!Number.isFinite(nowMs) || nowMs - state.lastSseAt < debounceMs) {
    return { allowed: false, state };
  }
  return {
    allowed: true,
    state: { ...state, lastSseAt: nowMs },
  };
}

/**
 * Evaluates minimum edge-to-edge clearance between sampled closed track points
 * and every landmark obstacle.
 */
export function evaluateTrackClearances(
  samples: readonly TrainWaypoint[],
  obstacles: readonly TrainObstacle[] = CLEARING_TRAIN_OBSTACLES,
  trainHalfWidth = TRAIN_HALF_WIDTH,
): readonly TrainClearanceReport[] {
  return obstacles.map((ob) => {
    let minDist = Number.POSITIVE_INFINITY;
    for (const p of samples) {
      const d = Math.hypot(p.x - ob.x, p.z - ob.z);
      if (d < minDist) minDist = d;
    }
    return {
      name: ob.name,
      centerDistance: minDist,
      netClearance: minDist - ob.occupiedRadius - trainHalfWidth,
    };
  });
}
