import { z } from 'zod';
import {
  MAX_LETTER,
  MAX_LETTERS_PER_DEVICE,
  MAX_NAME,
  MAX_PER_DEVICE,
  MIN_ADMIN_PASSWORD_LENGTH,
  ORNAMENT_COLORS,
  ORNAMENT_TYPES,
  PHOTO_FILE_RE,
  RADIUS_DEFAULT,
  STANDARD_ORNAMENT_TYPES,
} from './contracts.js';
import { publicAnnualGingerbreadSchema } from './gingerbread.js';
import { HOLIDAY_GIFT_EFFECTS } from './holiday.js';
import { visitorVoiceCapsuleStateSchema } from './voice.js';

export const festivalPhaseSchema = z.enum([
  'off_season',
  'december_countdown',
  'christmas_eve',
  'christmas_day',
]);
export const holidayGiftEffectSchema = z.enum(HOLIDAY_GIFT_EFFECTS);
const holidayYearSchema = z.number().int().min(2000).max(2100);

export const standardOrnamentTypeSchema = z.enum(STANDARD_ORNAMENT_TYPES);
export const ornamentTypeSchema = z.enum(ORNAMENT_TYPES);
export const ornamentColorSchema = z.enum(ORNAMENT_COLORS);

export const photoFileSchema = z.string().regex(PHOTO_FILE_RE, 'invalid photo filename');

export const createOrnamentSchema = z
  .object({
    type: ornamentTypeSchema,
    color: ornamentColorSchema.default('red'),
    theta: z.number().finite(),
    height: z.number().finite(),
    radius: z.number().finite().default(RADIUS_DEFAULT),
    anonymous: z.boolean().default(true),
    name: z.string().trim().max(MAX_NAME).optional(),
  })
  .strict();

export const createLetterSchema = z
  .object({
    text: z
      .string()
      .min(1)
      .max(MAX_LETTER * 2),
    anonymous: z.boolean().default(true),
    name: z.string().trim().max(MAX_NAME).optional(),
  })
  .strict();

export const quizOptionSchema = z
  .object({
    id: z.string().trim().min(1).max(32),
    text: z.string().trim().min(1).max(60),
  })
  .strict();

export const quizQuestionSchema = z
  .object({
    id: z.string().trim().min(1).max(40),
    text: z.string().trim().min(1).max(120),
    options: z.array(quizOptionSchema).min(2).max(6),
    answer: z.string().trim().min(1).max(32),
  })
  .strict()
  .superRefine((q, ctx) => {
    const ids = new Set<string>();
    for (let i = 0; i < q.options.length; i++) {
      const opt = q.options[i];
      if (!opt) continue;
      if (ids.has(opt.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['options', i, 'id'],
          message: 'duplicate option id',
        });
      }
      ids.add(opt.id);
    }
    if (!ids.has(q.answer)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['answer'],
        message: 'answer must match an option id',
      });
    }
  });

export const quizConfigSchema = z
  .object({
    passScore: z.number().int().min(1),
    questions: z.array(quizQuestionSchema).min(1).max(20),
  })
  .strict()
  .superRefine((cfg, ctx) => {
    const qIds = new Set<string>();
    for (let i = 0; i < cfg.questions.length; i++) {
      const q = cfg.questions[i];
      if (!q) continue;
      if (qIds.has(q.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['questions', i, 'id'],
          message: 'duplicate question id',
        });
      }
      qIds.add(q.id);
    }
    if (cfg.passScore > cfg.questions.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['passScore'],
        message: 'passScore cannot exceed questions count',
      });
    }
  });

export const publicQuizQuestionSchema = z
  .object({
    id: z.string().min(1),
    text: z.string().min(1),
    options: z.array(quizOptionSchema).min(2).max(6),
  })
  .strict();

export const publicQuizResponseSchema = z
  .object({
    total: z.number().int().min(1),
    passScore: z.number().int().min(1),
    questions: z.array(publicQuizQuestionSchema).min(1).max(20),
  })
  .strict();

export const quizSubmitRequestSchema = z
  .object({
    answers: z.record(z.string(), z.string()).default({}),
  })
  .strict();

export const quizSubmitResponseSchema = z
  .object({
    score: z.number().int().min(0),
    total: z.number().int().min(1),
    passScore: z.number().int().min(1),
    passed: z.boolean(),
    maxHeight: z.number().finite().min(0).max(1).optional(),
    tierLabel: z.string().min(1).optional(),
    expiresAt: z.number().int().positive().optional(),
  })
  .strict();

export const cabinPinSchema = z.string().regex(/^\d{6}$/, 'PIN must be exactly 6 digits');

export const tierInfoSchema = z.object({
  score: z.number().int().min(0),
  maxHeight: z.number().finite().min(0).max(1),
  label: z.string().min(1),
});

export const publicOrnamentSchema = z
  .object({
    id: z.string().min(1),
    type: ornamentTypeSchema,
    color: ornamentColorSchema,
    theta: z.number().finite(),
    height: z.number().finite(),
    radius: z.number().finite(),
    anonymous: z.boolean(),
    name: z.string().nullable(),
    score: z.number().int().nullable(),
    system: z.boolean(),
    createdAt: z.string().min(1),
    blessing: z.string().optional(),
    photoUrl: z.string().min(1).optional(),
    holidayYear: holidayYearSchema.nullable().optional(),
  })
  .strict();

export const publicOrnamentsResponseSchema = z
  .object({
    ornaments: z.array(publicOrnamentSchema),
    count: z.number().int().min(0),
    letterCount: z.number().int().min(0),
  })
  .strict();

export const createOrnamentResponseSchema = z
  .object({
    ornament: publicOrnamentSchema,
    count: z.number().int().min(1),
  })
  .strict();

export const publicLettersCountResponseSchema = z
  .object({
    count: z.number().int().min(0),
  })
  .strict();

export const createLetterResponseSchema = z
  .object({
    ok: z.literal(true),
    count: z.number().int().min(1),
  })
  .strict();

export const cabinLetterSchema = z
  .object({
    id: z.string().min(1),
    text: z.string(),
    anonymous: z.boolean(),
    name: z.string().nullable(),
    createdAt: z.string().min(1),
  })
  .strict();

export const cabinLettersResponseSchema = z
  .object({
    letters: z.array(cabinLetterSchema),
    count: z.number().int().min(0),
  })
  .strict();

export const healthResponseSchema = z.object({
  ok: z.literal(true),
  version: z.string().min(1),
  db: z.literal('ok'),
  count: z.number().int().min(0),
  letterCount: z.number().int().min(0),
});

export const visitorHolidayInfoSchema = z
  .object({
    phase: festivalPhaseSchema,
    year: holidayYearSchema,
    annualGiftAvailable: z.boolean(),
    annualGiftClaimed: z.boolean(),
    claimedRewardId: z.string().min(1).nullable(),
  })
  .strict();

export const visitorMeResponseSchema = z.object({
  canDecorate: z.boolean(),
  maxTier: tierInfoSchema.nullable(),
  remainingQuota: z.object({
    ornaments: z.number().int().min(0).max(MAX_PER_DEVICE),
    letters: z.number().int().min(0).max(MAX_LETTERS_PER_DEVICE),
  }),
  serverNowMs: z.number().int().positive(),
  isAdmin: z.boolean(),
  allowSimTime: z.boolean(),
  holiday: visitorHolidayInfoSchema,
  voiceCapsule: visitorVoiceCapsuleStateSchema,
  annualGingerbread: publicAnnualGingerbreadSchema.nullable(),
  annualGingerbreadArchive: z.array(publicAnnualGingerbreadSchema),
});

export const annualGiftClaimRequestSchema = z
  .object({
    preview: z.boolean().optional(),
  })
  .strict();

export const annualGiftClaimResponseSchema = z
  .object({
    ok: z.literal(true),
    preview: z.boolean(),
    year: holidayYearSchema,
    rewardId: z.string().min(1),
    title: z.string().min(1),
    text: z.string().min(1),
    effect: holidayGiftEffectSchema,
    claimedAt: z.string().min(1),
  })
  .strict();

export const apiErrorResponseSchema = z.object({
  error: z.string().min(1),
  code: z.string().min(1).optional(),
  maxHeight: z.number().finite().min(0).max(1).optional(),
  tierLabel: z.string().min(1).optional(),
  year: holidayYearSchema.optional(),
  rewardId: z.string().min(1).optional(),
});

export const sseEventPayloadSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('ornament:created'),
      ornament: publicOrnamentSchema,
      count: z.number().int().min(0),
    })
    .strict(),
  z
    .object({
      type: z.literal('ornament:deleted'),
      id: z.string().min(1),
      count: z.number().int().min(0),
    })
    .strict(),
  z
    .object({
      type: z.literal('letter:created'),
      count: z.number().int().min(0),
    })
    .strict(),
  z
    .object({
      type: z.literal('letter:deleted'),
      count: z.number().int().min(0),
    })
    .strict(),
  z
    .object({
      type: z.literal('voice:updated'),
    })
    .strict(),
  z
    .object({
      type: z.literal('gingerbread:updated'),
    })
    .strict(),
]);

export const authStatusResponseSchema = z
  .object({
    initialized: z.boolean(),
    authenticated: z.boolean(),
    passkeyCount: z.number().int().min(0),
  })
  .strict();

export const adminSetupRequestSchema = z
  .object({
    password: z.string().min(MIN_ADMIN_PASSWORD_LENGTH).max(200),
  })
  .strict();

export const adminSetupResponseSchema = z
  .object({
    ok: z.literal(true),
  })
  .strict();

export const adminLoginRequestSchema = z
  .object({
    password: z.string().min(1).max(200),
  })
  .strict();

export const adminPasskeyInfoSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().nullable(),
    createdAt: z.string().min(1),
    transports: z.array(z.string()),
  })
  .strict();

export const adminOrnamentSchema = z
  .object({
    id: z.string().min(1),
    type: ornamentTypeSchema,
    color: ornamentColorSchema,
    theta: z.number().finite(),
    height: z.number().finite(),
    radius: z.number().finite(),
    anonymous: z.boolean(),
    name: z.string().nullable(),
    score: z.number().int().nullable(),
    system: z.boolean(),
    blessing: z.string().nullable(),
    createdAt: z.string().min(1),
    photoUrl: z.string().min(1).optional(),
    holidayYear: holidayYearSchema.nullable().optional(),
  })
  .strict();

export const adminOrnamentsResponseSchema = z
  .object({
    ornaments: z.array(adminOrnamentSchema),
    count: z.number().int().min(0),
  })
  .strict();

export const adminLettersResponseSchema = z
  .object({
    letters: z.array(cabinLetterSchema),
    count: z.number().int().min(0),
  })
  .strict();

export const adminQuizResponseSchema = z
  .object({
    passScore: z.number().int().min(1),
    total: z.number().int().min(1),
    questions: z.array(quizQuestionSchema).min(1).max(20),
  })
  .strict();

export const adminCabinResponseSchema = z
  .object({
    configured: z.boolean(),
  })
  .strict();

export const adminExportJsonSchema = z
  .object({
    ornaments: z.array(adminOrnamentSchema),
    letters: z.array(cabinLetterSchema),
  })
  .strict();
