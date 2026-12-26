import { describe, expect, it } from 'vitest';
import {
  DAY_PERIOD_LABELS,
  TIME_OF_DAY_MODES,
  getDayNightState,
  getTimeOfDayHour,
  isValidTimeOfDayMode,
  resolveEffectiveHour,
} from '../src/day-night.js';

describe('getDayNightState', () => {
  it('identifies all five periods at their representative hours', () => {
    expect(getDayNightState(6.5).period).toBe('dawn');
    expect(getDayNightState(12.0).period).toBe('day');
    expect(getDayNightState(17.75).period).toBe('dusk');
    expect(getDayNightState(21.0).period).toBe('night');
    expect(getDayNightState(2.0).period).toBe('late_night');

    expect(DAY_PERIOD_LABELS.dawn).toBe('清晨');
    expect(DAY_PERIOD_LABELS.day).toBe('白天');
    expect(DAY_PERIOD_LABELS.dusk).toBe('傍晚');
    expect(DAY_PERIOD_LABELS.night).toBe('夜晚');
    expect(DAY_PERIOD_LABELS.late_night).toBe('深夜');
  });

  it('maintains exact night baseline identity from 20:00 through 23:00', () => {
    for (let h = 20; h <= 23; h += 0.25) {
      const state = getDayNightState(h);
      expect(state.period).toBe('night');
      expect(state.weights).toEqual({
        dawn: 0,
        day: 0,
        dusk: 0,
        night: 1,
        lateNight: 0,
      });
      expect(state.daylight).toBe(0);
      expect(state.duskGlow).toBe(0);
      expect(state.nightFactor).toBe(1);
      expect(state.calmFactor).toBe(0);
    }

    const manualNight = getDayNightState(resolveEffectiveHour('night', 12));
    expect(manualNight.weights.night).toBe(1);
    expect(manualNight.daylight).toBe(0);
    expect(manualNight.calmFactor).toBe(0);
  });

  it('keeps weights non-negative, summing to 1, and smooth across every 5 minutes (including midnight)', () => {
    const stepMinutes = 5;
    const steps = (24 * 60) / stepMinutes;
    const states = Array.from({ length: steps }, (_, i) =>
      getDayNightState((i * stepMinutes) / 60),
    );

    for (const s of states) {
      const { dawn, day, dusk, night, lateNight } = s.weights;
      expect(dawn).toBeGreaterThanOrEqual(0);
      expect(day).toBeGreaterThanOrEqual(0);
      expect(dusk).toBeGreaterThanOrEqual(0);
      expect(night).toBeGreaterThanOrEqual(0);
      expect(lateNight).toBeGreaterThanOrEqual(0);
      expect(dawn + day + dusk + night + lateNight).toBeCloseTo(1, 10);
      expect(s.daylight).toBeGreaterThanOrEqual(0);
      expect(s.daylight).toBeLessThanOrEqual(1);
      expect(s.duskGlow).toBeGreaterThanOrEqual(0);
      expect(s.duskGlow).toBeLessThanOrEqual(1);
      expect(s.nightFactor).toBeGreaterThanOrEqual(0);
      expect(s.nightFactor).toBeLessThanOrEqual(1);
      expect(s.calmFactor).toBeGreaterThanOrEqual(0);
      expect(s.calmFactor).toBeLessThanOrEqual(1);
    }

    for (let i = 0; i < states.length; i++) {
      const a = states[i];
      const b = states[(i + 1) % states.length];
      if (!a || !b) continue;
      for (const k of ['dawn', 'day', 'dusk', 'night', 'lateNight'] as const) {
        expect(Math.abs(a.weights[k] - b.weights[k])).toBeLessThanOrEqual(0.14);
      }
      expect(Math.abs(a.daylight - b.daylight)).toBeLessThanOrEqual(0.14);
    }

    // Specific midnight continuity check (23:59 -> 00:00)
    const beforeMid = getDayNightState(23 + 59 / 60);
    const atMid = getDayNightState(0);
    expect(Math.abs(beforeMid.weights.lateNight - atMid.weights.lateNight)).toBeLessThan(0.01);
    expect(Math.abs(beforeMid.weights.night - atMid.weights.night)).toBeLessThan(0.01);
    expect(atMid.period).toBe('late_night');
    expect(atMid.calmFactor).toBe(1);
  });

  it('derives distinct daylight, duskGlow, nightFactor, and calmFactor profiles', () => {
    const dawn = getDayNightState(6.5);
    const day = getDayNightState(12.0);
    const dusk = getDayNightState(17.75);
    const night = getDayNightState(21.0);
    const late = getDayNightState(2.0);

    expect(day.daylight).toBe(1);
    expect(day.nightFactor).toBe(0);
    expect(day.duskGlow).toBe(0);
    expect(day.sunElevation).toBeGreaterThan(0.5);

    expect(dusk.duskGlow).toBe(1);
    expect(dusk.daylight).toBeGreaterThan(0.2);
    expect(dusk.daylight).toBeLessThan(0.5);

    expect(dawn.daylight).toBeGreaterThan(0.3);
    expect(dawn.daylight).toBeLessThan(0.6);
    expect(dawn.duskGlow).toBeGreaterThan(0.3);

    expect(night.calmFactor).toBe(0);
    expect(late.calmFactor).toBe(1);
    expect(late.nightFactor).toBe(1);
    expect(late.daylight).toBe(0);
  });
});

describe('timezone and mode helpers', () => {
  it('computes Asia/Shanghai hour identically regardless of host timezone offset', () => {
    const utcMs = Date.parse('2026-12-24T02:30:00Z'); // 10:30+08:00
    expect(getTimeOfDayHour(utcMs, { useShanghaiTimezone: true })).toBeCloseTo(10.5, 6);

    const localProbe = new Date(2026, 11, 24, 15, 45, 0, 0);
    expect(getTimeOfDayHour(localProbe.getTime(), { useShanghaiTimezone: false })).toBeCloseTo(
      15.75,
      6,
    );
  });

  it('validates modes and maps manual modes to expected hours', () => {
    expect(TIME_OF_DAY_MODES).toEqual(['auto', 'day', 'dusk', 'night']);
    expect(isValidTimeOfDayMode('auto')).toBe(true);
    expect(isValidTimeOfDayMode('day')).toBe(true);
    expect(isValidTimeOfDayMode('dusk')).toBe(true);
    expect(isValidTimeOfDayMode('night')).toBe(true);
    expect(isValidTimeOfDayMode('dawn')).toBe(false);
    expect(isValidTimeOfDayMode('late_night')).toBe(false);
    expect(isValidTimeOfDayMode(null)).toBe(false);

    expect(resolveEffectiveHour('auto', 25.5)).toBeCloseTo(1.5, 6);
    expect(resolveEffectiveHour('auto', -2)).toBeCloseTo(22, 6);
    expect(resolveEffectiveHour('day', 21)).toBe(12.0);
    expect(resolveEffectiveHour('dusk', 21)).toBe(17.75);
    expect(resolveEffectiveHour('night', 12)).toBe(21.0);
  });
});
