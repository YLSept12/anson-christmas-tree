export type WeatherKind = 'snow' | 'calm' | 'breeze' | 'clear_cold' | 'overcast_snow';
export type WeatherMode = 'auto' | WeatherKind;

export interface WeatherParams {
  readonly kind: WeatherKind;
  readonly label: string;
  readonly snowOpacityMul: number;
  readonly snowSpeedMul: number;
  readonly fogMul: number;
  readonly starMul: number;
  readonly cabinGlowMul: number;
  readonly windStrength: number;
  readonly windAngleRad: number;
  readonly icicleDripRate: number;
}

export const WEATHER_KINDS: readonly WeatherKind[] = [
  'snow',
  'calm',
  'breeze',
  'clear_cold',
  'overcast_snow',
] as const;

export const WEATHER_MODES: readonly WeatherMode[] = ['auto', ...WEATHER_KINDS] as const;

/**
 * Curated daily winter weather presets.
 * `'snow'` is the baseline reference state (all atmospheric multipliers === 1.0)
 * so existing 2026-12-24 night baselines remain visually invariant.
 */
export const WEATHER_PRESETS: Readonly<Record<WeatherKind, WeatherParams>> = {
  snow: {
    kind: 'snow',
    label: '降雪',
    snowOpacityMul: 1.0,
    snowSpeedMul: 1.0,
    fogMul: 1.0,
    starMul: 1.0,
    cabinGlowMul: 1.0,
    windStrength: 0.22,
    windAngleRad: -0.32,
    icicleDripRate: 0.0,
  },
  calm: {
    kind: 'calm',
    label: '雪停',
    snowOpacityMul: 0.14,
    snowSpeedMul: 0.55,
    fogMul: 0.92,
    starMul: 1.08,
    cabinGlowMul: 1.02,
    windStrength: 0.08,
    windAngleRad: -0.24,
    icicleDripRate: 0.85,
  },
  breeze: {
    kind: 'breeze',
    label: '微风',
    snowOpacityMul: 1.02,
    snowSpeedMul: 1.28,
    fogMul: 0.96,
    starMul: 0.98,
    cabinGlowMul: 1.04,
    windStrength: 1.05,
    windAngleRad: -0.36,
    icicleDripRate: 0.0,
  },
  clear_cold: {
    kind: 'clear_cold',
    label: '晴冷',
    snowOpacityMul: 0.08,
    snowSpeedMul: 0.6,
    fogMul: 0.58,
    starMul: 1.52,
    cabinGlowMul: 1.0,
    windStrength: 0.16,
    windAngleRad: -0.2,
    icicleDripRate: 0.0,
  },
  overcast_snow: {
    kind: 'overcast_snow',
    label: '阴雪',
    snowOpacityMul: 1.22,
    snowSpeedMul: 0.86,
    fogMul: 1.38,
    starMul: 0.28,
    cabinGlowMul: 1.28,
    windStrength: 0.38,
    windAngleRad: -0.42,
    icicleDripRate: 0.0,
  },
};

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function hashDateKey(dateKey: string): number {
  let h = 2166136261;
  for (let i = 0; i < dateKey.length; i++) {
    h ^= dateKey.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // Murmur3 fmix32 finalizer for uniform distribution across consecutive dates
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

const BASELINE_DATE_KEY = '2026-12-24';
const BASELINE_HASH_OFFSET = hashDateKey(BASELINE_DATE_KEY) % WEATHER_KINDS.length;

export function isValidWeatherKind(raw: unknown): raw is WeatherKind {
  return (
    raw === 'snow' ||
    raw === 'calm' ||
    raw === 'breeze' ||
    raw === 'clear_cold' ||
    raw === 'overcast_snow'
  );
}

export function isValidWeatherMode(raw: unknown): raw is WeatherMode {
  return raw === 'auto' || isValidWeatherKind(raw);
}

/**
 * Parse a `?weather=` query parameter into a valid WeatherKind, or null if invalid.
 */
export function parseWeatherParam(raw: string | null | undefined): WeatherKind | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  return isValidWeatherKind(trimmed) ? trimmed : null;
}

/**
 * Deterministically maps an Asia/Shanghai dateKey (YYYY-MM-DD) to one of the 5
 * winter weather presets. Anchored so '2026-12-24' always maps to 'snow'.
 */
export function resolveDailyWeather(dateKey: string): WeatherKind {
  if (typeof dateKey !== 'string' || !dateKey.trim()) {
    return 'snow';
  }
  const n = WEATHER_KINDS.length;
  const rawIdx = hashDateKey(dateKey.trim()) % n;
  const idx = (rawIdx - BASELINE_HASH_OFFSET + n) % n;
  return WEATHER_KINDS[idx] ?? 'snow';
}

export function getWeatherPreset(kind: WeatherKind): WeatherParams {
  return WEATHER_PRESETS[kind] ?? WEATHER_PRESETS.snow;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/**
 * Smoothly interpolates between two weather parameter states for zero-jump transitions.
 */
export function lerpWeatherParams(a: WeatherParams, b: WeatherParams, t: number): WeatherParams {
  const k = clamp01(Number.isFinite(t) ? t : 0);
  const lerp = (x: number, y: number): number => x + (y - x) * k;
  return {
    kind: k < 0.5 ? a.kind : b.kind,
    label: k < 0.5 ? a.label : b.label,
    snowOpacityMul: lerp(a.snowOpacityMul, b.snowOpacityMul),
    snowSpeedMul: lerp(a.snowSpeedMul, b.snowSpeedMul),
    fogMul: lerp(a.fogMul, b.fogMul),
    starMul: lerp(a.starMul, b.starMul),
    cabinGlowMul: lerp(a.cabinGlowMul, b.cabinGlowMul),
    windStrength: lerp(a.windStrength, b.windStrength),
    windAngleRad: lerpAngle(a.windAngleRad, b.windAngleRad, k),
    icicleDripRate: lerp(a.icicleDripRate, b.icicleDripRate),
  };
}
