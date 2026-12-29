export const HOLIDAY_GIFT_EFFECTS = [
  'golden_rain',
  'fireworks',
  'rainbow_wave',
  'pulse_lights',
] as const;

export type HolidayGiftEffect = (typeof HOLIDAY_GIFT_EFFECTS)[number];

export interface AnnualGiftReward {
  readonly id: string;
  readonly title: string;
  readonly text: string;
  readonly effect: HolidayGiftEffect;
}

export const ANNUAL_GIFT_REWARDS: readonly AnnualGiftReward[] = [
  {
    id: 'winter-lantern',
    title: '雪夜留灯',
    text: '愿新的一年，风雪再大，总有一盏暖灯为你亮到深夜。',
    effect: 'golden_rain',
  },
  {
    id: 'pine-wish',
    title: '长青心愿',
    text: '愿你惦记的小事慢慢实现，像松枝上的微光一样长长久久。',
    effect: 'pulse_lights',
  },
  {
    id: 'starlit-path',
    title: '星河归途',
    text: '愿你走过的每一程冬夜，抬头都有安静闪亮的星光相伴。',
    effect: 'fireworks',
  },
  {
    id: 'warm-cocoa',
    title: '手心余温',
    text: '愿日子不必匆忙，总有热可可一样的温润与刚刚好的欢喜。',
    effect: 'rainbow_wave',
  },
  {
    id: 'snow-bell',
    title: '平安顺遂',
    text: '愿岁末的雪落得轻柔，把一整年的疲惫覆盖，只留下平安和松弛。',
    effect: 'golden_rain',
  },
  {
    id: 'hearth-glow',
    title: '炉火可亲',
    text: '愿重要的人都在身旁，远方的朋友也各自安好，圣诞快乐。',
    effect: 'fireworks',
  },
] as const;

export const HOLIDAY_STAMP_KEYS = ['eve_santa', 'xmas_card', 'xmas_gift'] as const;

export type HolidayStampKey = (typeof HOLIDAY_STAMP_KEYS)[number];

export interface HolidayStampDefinition {
  readonly key: HolidayStampKey;
  readonly name: string;
  readonly dateLabel: string;
  readonly hint: string;
}

export const HOLIDAY_STAMPS: readonly HolidayStampDefinition[] = [
  {
    key: 'eve_santa',
    name: '平安夜雪橇',
    dateLabel: '12/24',
    hint: '在平安夜抓到划过夜空的圣诞老人',
  },
  {
    key: 'xmas_card',
    name: '年度圣诞卡',
    dateLabel: '12/25',
    hint: '在圣诞日打开这棵树收下年度祝福',
  },
  {
    key: 'xmas_gift',
    name: '年度限定礼盒',
    dateLabel: '12/25',
    hint: '拆开圣诞日树下的金色限定礼盒',
  },
] as const;

export const HOLIDAY_STAMP_KEY_SET: ReadonlySet<string> = new Set(HOLIDAY_STAMP_KEYS);

export function isHolidayStampKey(value: unknown): value is HolidayStampKey {
  return typeof value === 'string' && HOLIDAY_STAMP_KEY_SET.has(value);
}

export function findAnnualGiftRewardById(id: string): AnnualGiftReward | null {
  return ANNUAL_GIFT_REWARDS.find((entry) => entry.id === id) ?? null;
}

function fnv1aHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Pick an annual Christmas gift reward deterministically (from a string/number seed)
 * or randomly (from a custom RNG function or Math.random).
 */
export function pickAnnualGiftReward(seed?: string | number | (() => number)): AnnualGiftReward {
  const len = ANNUAL_GIFT_REWARDS.length;
  let index: number;
  if (typeof seed === 'string') {
    index = fnv1aHash(seed) % len;
  } else if (typeof seed === 'number' && Number.isFinite(seed)) {
    index = ((Math.trunc(seed) % len) + len) % len;
  } else {
    const raw = typeof seed === 'function' ? seed() : Math.random();
    const clamped = Number.isFinite(raw) ? Math.min(0.999999999, Math.max(0, raw)) : 0;
    index = Math.floor(clamped * len);
  }
  const picked = ANNUAL_GIFT_REWARDS[index];
  if (picked) return picked;
  return {
    id: 'winter-lantern',
    title: '雪夜留灯',
    text: '愿新的一年，风雪再大，总有一盏暖灯为你亮到深夜。',
    effect: 'golden_rain',
  };
}
