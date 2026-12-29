import { describe, expect, it } from 'vitest';
import {
  ANNUAL_GIFT_REWARDS,
  HOLIDAY_GIFT_EFFECTS,
  HOLIDAY_STAMPS,
  HOLIDAY_STAMP_KEYS,
  findAnnualGiftRewardById,
  isHolidayStampKey,
  pickAnnualGiftReward,
} from '../src/holiday.js';

describe('shared holiday data & helpers', () => {
  it('defines at least 6 unique restrained Christmas gift rewards with valid effects', () => {
    expect(ANNUAL_GIFT_REWARDS.length).toBeGreaterThanOrEqual(6);
    const ids = new Set(ANNUAL_GIFT_REWARDS.map((r) => r.id));
    expect(ids.size).toBe(ANNUAL_GIFT_REWARDS.length);
    for (const reward of ANNUAL_GIFT_REWARDS) {
      expect(reward.title.length).toBeGreaterThan(0);
      expect(reward.text.length).toBeGreaterThan(8);
      expect(HOLIDAY_GIFT_EFFECTS).toContain(reward.effect);
      expect(findAnnualGiftRewardById(reward.id)).toEqual(reward);
    }
    expect(findAnnualGiftRewardById('nonexistent')).toBeNull();
  });

  it('picks rewards deterministically from string/number seeds and cleanly from RNG functions', () => {
    const a = pickAnnualGiftReward('device-a:2026');
    const b = pickAnnualGiftReward('device-a:2026');
    expect(a).toEqual(b);

    expect(pickAnnualGiftReward(0)).toEqual(ANNUAL_GIFT_REWARDS[0]);
    expect(pickAnnualGiftReward(-1)).toEqual(ANNUAL_GIFT_REWARDS[ANNUAL_GIFT_REWARDS.length - 1]);
    expect(pickAnnualGiftReward(() => 0)).toEqual(ANNUAL_GIFT_REWARDS[0]);
    expect(pickAnnualGiftReward(() => 0.9999)).toEqual(
      ANNUAL_GIFT_REWARDS[ANNUAL_GIFT_REWARDS.length - 1],
    );
    expect(pickAnnualGiftReward(() => Number.NaN)).toEqual(ANNUAL_GIFT_REWARDS[0]);
  });

  it('defines 3 distinct holiday stamps isolated from regular 13 easter eggs', () => {
    expect(HOLIDAY_STAMP_KEYS).toEqual(['eve_santa', 'xmas_card', 'xmas_gift']);
    expect(HOLIDAY_STAMPS).toHaveLength(3);
    for (const stamp of HOLIDAY_STAMPS) {
      expect(isHolidayStampKey(stamp.key)).toBe(true);
      expect(stamp.name.length).toBeGreaterThan(0);
      expect(stamp.hint.length).toBeGreaterThan(0);
    }
    expect(isHolidayStampKey('santa')).toBe(false);
    expect(isHolidayStampKey('star5')).toBe(false);
    expect(isHolidayStampKey(null)).toBe(false);
  });
});
