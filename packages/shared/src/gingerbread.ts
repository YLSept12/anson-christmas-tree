import { z } from 'zod';

export const GINGERBREAD_BAKERY_POSITION = { x: -4.75, z: -1.35 } as const;
export const GINGERBREAD_BAKERY_OCCUPIED_RADIUS = 0.42;

export const GINGERBREAD_SCARF_COLORS = ['crimson', 'pine', 'gold', 'ice', 'berry'] as const;
export type GingerbreadScarfColor = (typeof GINGERBREAD_SCARF_COLORS)[number];

export interface GingerbreadScarfMeta {
  readonly key: GingerbreadScarfColor;
  readonly label: string;
  readonly hex: string;
  readonly hexNum: number;
}

export const GINGERBREAD_SCARF_META: readonly GingerbreadScarfMeta[] = [
  { key: 'crimson', label: '酒红', hex: '#8e242c', hexNum: 0x8e242c },
  { key: 'pine', label: '松绿', hex: '#23523a', hexNum: 0x23523a },
  { key: 'gold', label: '古铜金', hex: '#c79b48', hexNum: 0xc79b48 },
  { key: 'ice', label: '冬雾蓝', hex: '#7798b4', hexNum: 0x7798b4 },
  { key: 'berry', label: '莓果红', hex: '#7d3048', hexNum: 0x7d3048 },
] as const;

export const MAX_GINGERBREAD_NAME_LEN = 12;
export const MAX_GINGERBREAD_BLESSING_LEN = 80;
export const MIN_GINGERBREAD_YEAR = 2024;
export const MAX_GINGERBREAD_YEAR = 2099;

export const GINGERBREAD_FORTUNES: readonly string[] = [
  '今晚适合早点休息，别熬夜了',
  '刚出炉的饼干最香，好运也在路上',
  '今年辛苦了，剩下的日子轻松点',
  '记得喝杯热的，手脚暖了心情就好',
  '今天会有件顺心的小事找上门',
  '别想太多，先吃口甜的再说',
  '雪会停，烦心的事也会过去',
  '留一点空隙给意外的好消息',
  '慢一点没关系，你走得挺稳的',
  '今晚的风挺温柔，适合许个小愿',
  '明天醒来会比今天更顺一点',
  '把今年的遗憾留在雪地里吧',
] as const;

export const GINGERBREAD_RESIDENT_LINES: readonly string[] = [
  '刚烤好的姜饼，热乎着呢',
  '小心脚下，雪地有点滑',
  '小火车快来了，我去瞅一眼',
  '烤火可暖和了，你也来站会儿',
  '今晚的树灯挺好看的吧',
  '别冻着，围巾围严实点',
] as const;

export interface CookieFortunePick {
  readonly index: number;
  readonly text: string;
}

/**
 * Picks a fortune cookie slip that never repeats the immediately previous index.
 */
export function pickNextCookieFortune(
  prevIndex: number | null,
  rng: () => number = Math.random,
): CookieFortunePick {
  const total = GINGERBREAD_FORTUNES.length;
  const raw = rng();
  const safe = Number.isFinite(raw) ? Math.min(0.999999999, Math.max(0, raw)) : 0;
  const hasPrev =
    prevIndex !== null && Number.isInteger(prevIndex) && prevIndex >= 0 && prevIndex < total;

  let index: number;
  if (hasPrev && total > 1) {
    const offset = Math.floor(safe * (total - 1));
    index = offset >= prevIndex ? offset + 1 : offset;
  } else {
    index = Math.floor(safe * total);
  }
  return {
    index,
    text: GINGERBREAD_FORTUNES[index] ?? GINGERBREAD_FORTUNES[0] ?? '',
  };
}

export const gingerbreadScarfColorSchema = z.enum(GINGERBREAD_SCARF_COLORS);

export const gingerbreadYearSchema = z
  .number()
  .int()
  .min(MIN_GINGERBREAD_YEAR)
  .max(MAX_GINGERBREAD_YEAR);

export interface PublicAnnualGingerbread {
  readonly year: number;
  readonly name: string;
  readonly scarfColor: GingerbreadScarfColor;
  readonly blessing: string;
  readonly arrived: boolean;
}

export const publicAnnualGingerbreadSchema = z
  .object({
    year: gingerbreadYearSchema,
    name: z.string().trim().min(1).max(MAX_GINGERBREAD_NAME_LEN),
    scarfColor: gingerbreadScarfColorSchema,
    blessing: z.string().trim().min(1).max(MAX_GINGERBREAD_BLESSING_LEN),
    arrived: z.boolean(),
  })
  .strict();

export interface AdminAnnualGingerbread {
  readonly year: number;
  readonly name: string;
  readonly scarfColor: GingerbreadScarfColor;
  readonly blessing: string;
  readonly enabled: boolean;
  readonly updatedAt: string;
}

export const adminAnnualGingerbreadSchema = z
  .object({
    year: gingerbreadYearSchema,
    name: z.string().trim().min(1).max(MAX_GINGERBREAD_NAME_LEN),
    scarfColor: gingerbreadScarfColorSchema,
    blessing: z.string().trim().min(1).max(MAX_GINGERBREAD_BLESSING_LEN),
    enabled: z.boolean(),
    updatedAt: z.string().min(1),
  })
  .strict();

export interface AdminGingerbreadUpsertRequest {
  readonly year: number;
  readonly name: string;
  readonly scarfColor: GingerbreadScarfColor;
  readonly blessing: string;
  readonly enabled: boolean;
}

export const adminGingerbreadUpsertSchema = z
  .object({
    year: gingerbreadYearSchema,
    name: z.string().trim().min(1).max(MAX_GINGERBREAD_NAME_LEN),
    scarfColor: gingerbreadScarfColorSchema,
    blessing: z.string().trim().min(1).max(MAX_GINGERBREAD_BLESSING_LEN),
    enabled: z.boolean(),
  })
  .strict();

export interface AdminGingerbreadListResponse {
  readonly items: readonly AdminAnnualGingerbread[];
}

export const adminGingerbreadListResponseSchema = z
  .object({
    items: z.array(adminAnnualGingerbreadSchema),
  })
  .strict();
