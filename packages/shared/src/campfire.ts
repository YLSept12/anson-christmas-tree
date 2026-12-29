export type MarshmallowStage = 'idle' | 'roasting' | 'ready';

export type MarshmallowDonenessTier = 'raw' | 'golden' | 'toasted' | 'charred';

export interface MarshmallowColorSample {
  readonly rgb: readonly [number, number, number];
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly hex: string;
  readonly tier: MarshmallowDonenessTier;
  readonly isSmoking: boolean;
}

export const CAMPFIRE_POSITION = {
  x: 4.05,
  z: -2.55,
} as const;

export const CAMPFIRE_OCCUPIED_RADIUS = 0.65;

export const ROAST_HEAT_MAX_RADIUS = 0.42;
export const ROAST_HEAT_MIN_HEIGHT = 0.14;
export const ROAST_HEAT_MAX_HEIGHT = 0.92;
export const ROAST_OPTIMAL_HEIGHT = 0.42;
export const ROAST_BASE_RATE = 0.24;

export const ROAST_DONENESS_THRESHOLDS = {
  golden: 0.25,
  toasted: 0.62,
  charred: 0.86,
} as const;

interface ColorStop {
  readonly at: number;
  readonly rgb: readonly [number, number, number];
}

const DEFAULT_STOP: ColorStop = { at: 0.0, rgb: [255 / 255, 250 / 255, 240 / 255] };
const FINAL_STOP: ColorStop = { at: 1.0, rgb: [71 / 255, 44 / 255, 28 / 255] };

const COLOR_STOPS: readonly ColorStop[] = [
  DEFAULT_STOP, // #fffaf0 soft white
  { at: 0.38, rgb: [240 / 255, 200 / 255, 120 / 255] }, // #f0c878 pale golden
  { at: 0.74, rgb: [182 / 255, 107 / 255, 40 / 255] }, // #b66b28 toasted caramel
  FINAL_STOP, // #472c1c lightly charred
];

const EAT_LINES: Readonly<Record<MarshmallowDonenessTier, readonly string[]>> = {
  raw: ['软绵绵的，像刚落下的雪', '微温软糯，今晚适宜吃点甜的', '轻轻融在舌尖，暖呼呼的'],
  golden: ['今晚适宜吃点甜的', '淡金微甜，刚好暖手', '外层微微起酥，甜得刚刚好'],
  toasted: ['外酥里软，刚好暖手', '焦糖香气散开啦，冬夜真好', '酥香焦黄，是火边最甜的一口'],
  charred: ['微焦的边边最香啦', '带一点柴火焦香，冬夜限定风味', '烤得酥脆微焦，反而特别香'],
};

export function clampDoneness(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function getMarshmallowTier(doneness: number): MarshmallowDonenessTier {
  const d = clampDoneness(doneness);
  if (d < ROAST_DONENESS_THRESHOLDS.golden) return 'raw';
  if (d < ROAST_DONENESS_THRESHOLDS.toasted) return 'golden';
  if (d < ROAST_DONENESS_THRESHOLDS.charred) return 'toasted';
  return 'charred';
}

/**
 * Computes smooth heating intensity in [0, 1] from horizontal distance to fire center
 * and vertical height above the hearth base. Returns 0 cleanly when held away from fire.
 */
export function computeRoastHeatFactor(radialDist: number, heightAboveFire: number): number {
  if (!Number.isFinite(radialDist) || !Number.isFinite(heightAboveFire)) return 0;
  const r = Math.abs(radialDist);
  if (r >= ROAST_HEAT_MAX_RADIUS) return 0;
  if (heightAboveFire <= ROAST_HEAT_MIN_HEIGHT || heightAboveFire >= ROAST_HEAT_MAX_HEIGHT) {
    return 0;
  }

  const nr = r / ROAST_HEAT_MAX_RADIUS;
  const radialK = (1 - nr * nr) * (1 - nr * 0.25);

  let verticalK: number;
  if (heightAboveFire < ROAST_OPTIMAL_HEIGHT) {
    const u =
      (heightAboveFire - ROAST_HEAT_MIN_HEIGHT) / (ROAST_OPTIMAL_HEIGHT - ROAST_HEAT_MIN_HEIGHT);
    verticalK = u * u * (3 - 2 * u);
  } else {
    const u =
      (ROAST_HEAT_MAX_HEIGHT - heightAboveFire) / (ROAST_HEAT_MAX_HEIGHT - ROAST_OPTIMAL_HEIGHT);
    verticalK = u * u * (3 - 2 * u);
  }

  return Math.max(0, Math.min(1, radialK * verticalK));
}

/**
 * Monotonically advances marshmallow doneness while heated; stays unchanged when off-fire.
 */
export function advanceRoastDoneness(
  currentDoneness: number,
  heatFactor: number,
  dtSec: number,
  rate = ROAST_BASE_RATE,
): number {
  const cur = clampDoneness(currentDoneness);
  if (!Number.isFinite(heatFactor) || !Number.isFinite(dtSec) || !Number.isFinite(rate)) {
    return cur;
  }
  if (heatFactor <= 0 || dtSec <= 0 || rate <= 0) return cur;
  return clampDoneness(cur + Math.min(1, heatFactor) * dtSec * rate);
}

function toHexByte(channel01: number): string {
  const n = Math.max(0, Math.min(255, Math.round(channel01 * 255)));
  return n.toString(16).padStart(2, '0');
}

export function sampleMarshmallowColor(doneness: number): MarshmallowColorSample {
  const d = clampDoneness(doneness);
  let lo: ColorStop = DEFAULT_STOP;
  let hi: ColorStop = FINAL_STOP;
  for (let i = 0; i < COLOR_STOPS.length - 1; i++) {
    const a = COLOR_STOPS[i];
    const b = COLOR_STOPS[i + 1];
    if (a && b && d >= a.at && d <= b.at) {
      lo = a;
      hi = b;
      break;
    }
  }
  const span = Math.max(1e-6, hi.at - lo.at);
  const t = Math.max(0, Math.min(1, (d - lo.at) / span));
  const r = lo.rgb[0] + (hi.rgb[0] - lo.rgb[0]) * t;
  const g = lo.rgb[1] + (hi.rgb[1] - lo.rgb[1]) * t;
  const b = lo.rgb[2] + (hi.rgb[2] - lo.rgb[2]) * t;
  const tier = getMarshmallowTier(d);
  return {
    rgb: [r, g, b],
    r,
    g,
    b,
    hex: `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`,
    tier,
    isSmoking: d >= ROAST_DONENESS_THRESHOLDS.charred,
  };
}

export function pickMarshmallowEatLine(
  doneness: number,
  random: () => number = Math.random,
): string {
  const tier = getMarshmallowTier(doneness);
  const pool = EAT_LINES[tier];
  const raw = random();
  const safe = Number.isFinite(raw) ? Math.max(0, Math.min(0.999999, raw)) : 0;
  const idx = Math.floor(safe * pool.length);
  return pool[idx] ?? pool[0] ?? '今晚适宜吃点甜的';
}
