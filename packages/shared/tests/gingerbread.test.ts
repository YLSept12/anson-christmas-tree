import { describe, expect, it } from 'vitest';
import {
  GINGERBREAD_BAKERY_OCCUPIED_RADIUS,
  GINGERBREAD_BAKERY_POSITION,
  GINGERBREAD_FORTUNES,
  GINGERBREAD_SCARF_COLORS,
  MAX_GINGERBREAD_BLESSING_LEN,
  MAX_GINGERBREAD_NAME_LEN,
  MAX_GINGERBREAD_YEAR,
  MIN_GINGERBREAD_YEAR,
  adminAnnualGingerbreadSchema,
  adminGingerbreadListResponseSchema,
  adminGingerbreadUpsertSchema,
  pickNextCookieFortune,
  publicAnnualGingerbreadSchema,
} from '../src/gingerbread.js';

describe('gingerbread contracts, fortune slips, and schemas', () => {
  it('defines bakery spatial constants and 12 natural fortune slips', () => {
    expect(GINGERBREAD_BAKERY_POSITION).toEqual({ x: -4.75, z: -1.35 });
    expect(GINGERBREAD_BAKERY_OCCUPIED_RADIUS).toBe(0.42);
    expect(GINGERBREAD_SCARF_COLORS).toEqual(['crimson', 'pine', 'gold', 'ice', 'berry']);
    expect(GINGERBREAD_FORTUNES).toHaveLength(12);
    for (const line of GINGERBREAD_FORTUNES) {
      expect(line.length).toBeGreaterThanOrEqual(8);
      expect(line.length).toBeLessThanOrEqual(16);
    }
  });

  it('never repeats the immediately previous fortune index', () => {
    for (let prev = 0; prev < GINGERBREAD_FORTUNES.length; prev++) {
      for (const sample of [0, 0.01, 0.25, 0.5, 0.75, 0.999]) {
        const picked = pickNextCookieFortune(prev, () => sample);
        expect(picked.index).not.toBe(prev);
        expect(picked.index).toBeGreaterThanOrEqual(0);
        expect(picked.index).toBeLessThan(GINGERBREAD_FORTUNES.length);
        expect(picked.text).toBe(GINGERBREAD_FORTUNES[picked.index]);
      }
    }

    const first = pickNextCookieFortune(null, () => 0);
    expect(first.index).toBe(0);
    expect(first.text).toBe(GINGERBREAD_FORTUNES[0]);

    const nanSafe = pickNextCookieFortune(0, () => Number.NaN);
    expect(nanSafe.index).not.toBe(0);
  });

  it('validates upsert, public, and admin annual gingerbread schemas strictly', () => {
    const validUpsert = {
      year: 2026,
      name: '小姜糖',
      scarfColor: 'crimson' as const,
      blessing: '愿你今年冬天吃得热乎、睡得踏实。',
      enabled: true,
    };
    expect(adminGingerbreadUpsertSchema.safeParse(validUpsert).success).toBe(true);

    // Rejects boundary violations and extra fields
    expect(
      adminGingerbreadUpsertSchema.safeParse({
        ...validUpsert,
        year: MIN_GINGERBREAD_YEAR - 1,
      }).success,
    ).toBe(false);
    expect(
      adminGingerbreadUpsertSchema.safeParse({
        ...validUpsert,
        year: MAX_GINGERBREAD_YEAR + 1,
      }).success,
    ).toBe(false);
    expect(
      adminGingerbreadUpsertSchema.safeParse({
        ...validUpsert,
        name: '一'.repeat(MAX_GINGERBREAD_NAME_LEN + 1),
      }).success,
    ).toBe(false);
    expect(
      adminGingerbreadUpsertSchema.safeParse({
        ...validUpsert,
        blessing: '愿'.repeat(MAX_GINGERBREAD_BLESSING_LEN + 1),
      }).success,
    ).toBe(false);
    expect(
      adminGingerbreadUpsertSchema.safeParse({
        ...validUpsert,
        scarfColor: 'neon',
      }).success,
    ).toBe(false);
    expect(
      adminGingerbreadUpsertSchema.safeParse({
        ...validUpsert,
        internalNote: 'must reject',
      }).success,
    ).toBe(false);

    const validPublic = {
      year: 2026,
      name: '小姜糖',
      scarfColor: 'gold' as const,
      blessing: '圣诞快乐，手脚暖和。',
      arrived: true,
    };
    expect(publicAnnualGingerbreadSchema.safeParse(validPublic).success).toBe(true);
    expect(
      publicAnnualGingerbreadSchema.safeParse({
        ...validPublic,
        enabled: true,
      }).success,
    ).toBe(false);

    const validAdmin = {
      ...validUpsert,
      updatedAt: '2026-12-24T12:00:00.000Z',
    };
    expect(adminAnnualGingerbreadSchema.safeParse(validAdmin).success).toBe(true);
    expect(adminGingerbreadListResponseSchema.safeParse({ items: [validAdmin] }).success).toBe(
      true,
    );
  });
});
