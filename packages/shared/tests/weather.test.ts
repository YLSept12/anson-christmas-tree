import { describe, expect, it } from 'vitest';
import {
  WEATHER_KINDS,
  WEATHER_PRESETS,
  type WeatherKind,
  getWeatherPreset,
  isValidWeatherKind,
  isValidWeatherMode,
  lerpWeatherParams,
  parseWeatherParam,
  resolveDailyWeather,
} from '../src/weather.js';

describe('daily winter weather & unified wind algorithm', () => {
  it('defines all 5 weather presets with expected baseline invariants', () => {
    expect(WEATHER_KINDS).toEqual(['snow', 'calm', 'breeze', 'clear_cold', 'overcast_snow']);

    const snow = getWeatherPreset('snow');
    expect(snow.label).toBe('降雪');
    expect(snow.snowOpacityMul).toBe(1);
    expect(snow.snowSpeedMul).toBe(1);
    expect(snow.fogMul).toBe(1);
    expect(snow.starMul).toBe(1);
    expect(snow.cabinGlowMul).toBe(1);
    expect(snow.icicleDripRate).toBe(0);

    const calm = getWeatherPreset('calm');
    expect(calm.snowOpacityMul).toBeLessThan(0.2);
    expect(calm.windStrength).toBeLessThan(snow.windStrength);
    expect(calm.icicleDripRate).toBeGreaterThan(0.5);

    const breeze = getWeatherPreset('breeze');
    expect(breeze.windStrength).toBeGreaterThanOrEqual(0.95);
    expect(breeze.snowSpeedMul).toBeGreaterThan(1.1);

    const clearCold = getWeatherPreset('clear_cold');
    expect(clearCold.fogMul).toBeLessThan(0.7);
    expect(clearCold.starMul).toBeGreaterThan(1.2);
    expect(clearCold.snowOpacityMul).toBeLessThan(0.15);

    const overcast = getWeatherPreset('overcast_snow');
    expect(overcast.fogMul).toBeGreaterThan(1.2);
    expect(overcast.starMul).toBeLessThan(0.5);
    expect(overcast.cabinGlowMul).toBeGreaterThan(1.15);
  });

  it('deterministically maps 2026-12-24 to snow and stays identical across repeated calls', () => {
    expect(resolveDailyWeather('2026-12-24')).toBe('snow');
    for (let i = 0; i < 10; i++) {
      expect(resolveDailyWeather('2026-12-24')).toBe('snow');
      expect(resolveDailyWeather('2026-12-25')).toBe(resolveDailyWeather('2026-12-25'));
    }
    expect(resolveDailyWeather('')).toBe('snow');
  });

  it('distributes all 5 weather kinds across 30 consecutive winter dates', () => {
    const counts = new Map<WeatherKind, number>();
    for (let day = 1; day <= 30; day++) {
      const key = `2026-12-${String(day).padStart(2, '0')}`;
      const kind = resolveDailyWeather(key);
      expect(isValidWeatherKind(kind)).toBe(true);
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
    expect(counts.size).toBe(5);
    for (const kind of WEATHER_KINDS) {
      expect(counts.get(kind) ?? 0).toBeGreaterThanOrEqual(2);
    }
  });

  it('interpolates weather params smoothly and clamps t boundaries', () => {
    const a = WEATHER_PRESETS.clear_cold;
    const b = WEATHER_PRESETS.overcast_snow;

    const at0 = lerpWeatherParams(a, b, 0);
    expect(at0.fogMul).toBeCloseTo(a.fogMul, 6);
    expect(at0.starMul).toBeCloseTo(a.starMul, 6);
    expect(at0.kind).toBe(a.kind);

    const atNeg = lerpWeatherParams(a, b, -0.5);
    expect(atNeg.fogMul).toBeCloseTo(a.fogMul, 6);

    const atHalf = lerpWeatherParams(a, b, 0.5);
    expect(atHalf.fogMul).toBeCloseTo((a.fogMul + b.fogMul) / 2, 6);
    expect(atHalf.windStrength).toBeCloseTo((a.windStrength + b.windStrength) / 2, 6);
    expect(atHalf.cabinGlowMul).toBeCloseTo((a.cabinGlowMul + b.cabinGlowMul) / 2, 6);

    const at1 = lerpWeatherParams(a, b, 1);
    expect(at1.fogMul).toBeCloseTo(b.fogMul, 6);
    expect(at1.kind).toBe(b.kind);

    const atOver = lerpWeatherParams(a, b, 1.8);
    expect(atOver.fogMul).toBeCloseTo(b.fogMul, 6);

    // Shortest-arc angle wrap across +/-PI
    const wrapA = { ...a, windAngleRad: Math.PI - 0.1 };
    const wrapB = { ...b, windAngleRad: -Math.PI + 0.1 };
    const wrapMid = lerpWeatherParams(wrapA, wrapB, 0.5);
    expect(Math.abs(Math.abs(wrapMid.windAngleRad) - Math.PI)).toBeLessThan(0.01);
  });

  it('validates and parses ?weather= parameters safely', () => {
    expect(parseWeatherParam('snow')).toBe('snow');
    expect(parseWeatherParam('  CALM ')).toBe('calm');
    expect(parseWeatherParam('Breeze')).toBe('breeze');
    expect(parseWeatherParam('clear_cold')).toBe('clear_cold');
    expect(parseWeatherParam('overcast_snow')).toBe('overcast_snow');

    expect(parseWeatherParam('auto')).toBeNull();
    expect(parseWeatherParam('rain')).toBeNull();
    expect(parseWeatherParam('')).toBeNull();
    expect(parseWeatherParam(null)).toBeNull();
    expect(parseWeatherParam(undefined)).toBeNull();

    expect(isValidWeatherMode('auto')).toBe(true);
    expect(isValidWeatherMode('breeze')).toBe(true);
    expect(isValidWeatherMode('storm')).toBe(false);
  });
});
