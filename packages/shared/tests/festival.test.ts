import { describe, expect, it } from 'vitest';
import { getFestivalClockState, parseSimTimeParam } from '../src/festival.js';

describe('getFestivalClockState (Asia/Shanghai UTC+8)', () => {
  it('evaluates December countdown boundaries (12/01 and 12/23)', () => {
    const dec01 = getFestivalClockState(new Date('2026-12-01T00:00:00+08:00').getTime());
    expect(dec01.dateKey).toBe('2026-12-01');
    expect(dec01.phase).toBe('december_countdown');
    expect(dec01.targetYear).toBe(2026);
    expect(dec01.isHolidayWindow).toBe(false);
    expect(dec01.remaining).toMatchObject({ days: 24, hours: 0, minutes: 0, seconds: 0 });

    const dec23 = getFestivalClockState(new Date('2026-12-23T12:00:00+08:00').getTime());
    expect(dec23.dateKey).toBe('2026-12-23');
    expect(dec23.phase).toBe('december_countdown');
    expect(dec23.targetYear).toBe(2026);
    expect(dec23.isHolidayWindow).toBe(false);
    expect(dec23.remaining).toMatchObject({ days: 1, hours: 12, minutes: 0, seconds: 0 });
  });

  it('evaluates Christmas Eve (12/24) and Christmas Day (12/25)全天 boundaries', () => {
    const eveStart = getFestivalClockState(new Date('2026-12-24T00:00:00+08:00').getTime());
    expect(eveStart.phase).toBe('christmas_eve');
    expect(eveStart.targetYear).toBe(2026);
    expect(eveStart.isHolidayWindow).toBe(true);
    expect(eveStart.remaining).toMatchObject({ days: 1, hours: 0, minutes: 0, seconds: 0 });

    const eveEnd = getFestivalClockState(new Date('2026-12-24T23:59:58+08:00').getTime());
    expect(eveEnd.phase).toBe('christmas_eve');
    expect(eveEnd.isHolidayWindow).toBe(true);
    expect(eveEnd.remaining).toMatchObject({ days: 0, hours: 0, minutes: 0, seconds: 2 });

    const xmasStart = getFestivalClockState(new Date('2026-12-25T00:00:00+08:00').getTime());
    expect(xmasStart.dateKey).toBe('2026-12-25');
    expect(xmasStart.phase).toBe('christmas_day');
    expect(xmasStart.targetYear).toBe(2026);
    expect(xmasStart.isHolidayWindow).toBe(true);
    expect(xmasStart.remaining).toEqual({ totalMs: 0, days: 0, hours: 0, minutes: 0, seconds: 0 });

    const xmasEnd = getFestivalClockState(new Date('2026-12-25T23:59:59+08:00').getTime());
    expect(xmasEnd.dateKey).toBe('2026-12-25');
    expect(xmasEnd.phase).toBe('christmas_day');
    expect(xmasEnd.targetYear).toBe(2026);
    expect(xmasEnd.isHolidayWindow).toBe(true);
    expect(xmasEnd.remaining).toEqual({ totalMs: 0, days: 0, hours: 0, minutes: 0, seconds: 0 });
  });

  it('rolls targetYear forward automatically on 12/26 and handles 12/31, 01/01, 06/15, and leap year 2028', () => {
    const dec26 = getFestivalClockState(new Date('2026-12-26T00:00:00+08:00').getTime());
    expect(dec26.dateKey).toBe('2026-12-26');
    expect(dec26.phase).toBe('off_season');
    expect(dec26.targetYear).toBe(2027);
    expect(dec26.isHolidayWindow).toBe(false);
    expect(dec26.remaining).toMatchObject({ days: 364, hours: 0, minutes: 0, seconds: 0 });

    const dec31 = getFestivalClockState(new Date('2026-12-31T23:59:59+08:00').getTime());
    expect(dec31.dateKey).toBe('2026-12-31');
    expect(dec31.phase).toBe('off_season');
    expect(dec31.targetYear).toBe(2027);
    expect(dec31.remaining).toMatchObject({ days: 358, hours: 0, minutes: 0, seconds: 1 });

    const jan01 = getFestivalClockState(new Date('2027-01-01T00:00:00+08:00').getTime());
    expect(jan01.dateKey).toBe('2027-01-01');
    expect(jan01.phase).toBe('off_season');
    expect(jan01.targetYear).toBe(2027);
    expect(jan01.remaining).toMatchObject({ days: 358, hours: 0, minutes: 0, seconds: 0 });

    const jun15 = getFestivalClockState(new Date('2027-06-15T12:00:00+08:00').getTime());
    expect(jun15.phase).toBe('off_season');
    expect(jun15.targetYear).toBe(2027);
    expect(jun15.remaining).toMatchObject({ days: 192, hours: 12, minutes: 0, seconds: 0 });

    // Leap year 2028 includes Feb 29, so 2027-12-26 -> 2028-12-25 is 365 full days.
    const leapRoll = getFestivalClockState(new Date('2027-12-26T00:00:00+08:00').getTime());
    expect(leapRoll.targetYear).toBe(2028);
    expect(leapRoll.remaining).toMatchObject({ days: 365, hours: 0, minutes: 0, seconds: 0 });
  });

  it('matches Asia/Shanghai identically from UTC and US-West instants', () => {
    // 2026-12-24T16:00:00Z === 2026-12-24T08:00:00-08:00 === 2026-12-25T00:00:00+08:00
    const utcMs = Date.parse('2026-12-24T16:00:00Z');
    const pstMs = Date.parse('2026-12-24T08:00:00-08:00');
    const cstMs = Date.parse('2026-12-25T00:00:00+08:00');
    expect(utcMs).toBe(cstMs);
    expect(pstMs).toBe(cstMs);

    for (const ms of [utcMs, pstMs, cstMs]) {
      const state = getFestivalClockState(ms);
      expect(state.dateKey).toBe('2026-12-25');
      expect(state.hour).toBe(0);
      expect(state.phase).toBe('christmas_day');
      expect(state.isHolidayWindow).toBe(true);
    }
  });
});

describe('parseSimTimeParam', () => {
  it('accepts valid ISO-8601 strings, URL-decoded plus offsets, and epoch ms', () => {
    const expected = Date.parse('2026-12-24T23:59:58+08:00');
    expect(parseSimTimeParam('2026-12-24T23:59:58+08:00')).toBe(expected);
    expect(parseSimTimeParam('2026-12-24T23:59:58 08:00')).toBe(expected);
    expect(parseSimTimeParam(String(expected))).toBe(expected);
    expect(parseSimTimeParam('2027-06-15T12:00:00Z')).toBe(Date.parse('2027-06-15T12:00:00Z'));
    expect(parseSimTimeParam('2026-12-24')).toBe(Date.parse('2026-12-24T00:00:00+08:00'));
  });

  it('rejects out-of-range years and invalid values', () => {
    expect(parseSimTimeParam(null)).toBeNull();
    expect(parseSimTimeParam(undefined)).toBeNull();
    expect(parseSimTimeParam('')).toBeNull();
    expect(parseSimTimeParam('   ')).toBeNull();
    expect(parseSimTimeParam('not-a-date')).toBeNull();
    expect(parseSimTimeParam('2026-02-30T12:00:00Z')).toBeNull();
    expect(parseSimTimeParam('2026-12-24T25:00:00Z')).toBeNull();
    expect(parseSimTimeParam('1999-12-31T23:59:59+08:00')).toBeNull();
    expect(parseSimTimeParam('2101-01-01T00:00:00+08:00')).toBeNull();
    expect(parseSimTimeParam('99999999999999999')).toBeNull();
  });
});
