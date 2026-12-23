import { z } from 'zod';
import {
  MAX_LETTER,
  MAX_LETTERS_PER_DEVICE,
  MAX_NAME,
  MAX_PER_DEVICE,
  ORNAMENT_COLORS,
  ORNAMENT_TYPES,
  PHOTO_FILE_RE,
  STANDARD_ORNAMENT_TYPES,
} from './contracts.js';

export const standardOrnamentTypeSchema = z.enum(STANDARD_ORNAMENT_TYPES);
export const ornamentTypeSchema = z.enum(ORNAMENT_TYPES);
export const ornamentColorSchema = z.enum(ORNAMENT_COLORS);

export const photoFileSchema = z.string().regex(PHOTO_FILE_RE, 'invalid photo filename');

export const createOrnamentSchema = z
  .object({
    type: ornamentTypeSchema,
    color: ornamentColorSchema,
    theta: z
      .number()
      .finite()
      .min(-Math.PI)
      .max(Math.PI * 2),
    height: z.number().finite().min(0).max(1),
    anonymous: z.boolean().default(false),
    name: z.string().trim().max(MAX_NAME).optional(),
  })
  .strict();

export const createLetterSchema = z
  .object({
    content: z.string().trim().min(1).max(MAX_LETTER),
    anonymous: z.boolean().default(false),
    name: z.string().trim().max(MAX_NAME).optional(),
  })
  .strict();

export const quizQuestionSchema = z
  .object({
    id: z.string().trim().min(1).max(64).optional(),
    question: z.string().trim().min(1).max(200),
    options: z.array(z.string().trim().min(1).max(100)).min(2).max(6),
    answer: z.number().int().min(0),
  })
  .strict()
  .superRefine((q, ctx) => {
    if (q.answer >= q.options.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['answer'],
        message: 'answer index out of range',
      });
    }
  });

export const quizConfigSchema = z
  .object({
    passScore: z.number().int().min(1),
    questions: z.array(quizQuestionSchema).min(1).max(50),
  })
  .strict()
  .superRefine((cfg, ctx) => {
    if (cfg.passScore > cfg.questions.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['passScore'],
        message: 'passScore cannot exceed questions count',
      });
    }
  });

export const cabinPinSchema = z.string().regex(/^\d{6}$/, 'PIN must be exactly 6 digits');

export const tierInfoSchema = z.object({
  score: z.number().int().min(0),
  maxHeight: z.number().finite().min(0).max(1),
  label: z.string().min(1),
});

export const healthResponseSchema = z.object({
  ok: z.literal(true),
  version: z.string().min(1),
  db: z.literal('ok'),
});

export const visitorMeResponseSchema = z.object({
  canDecorate: z.boolean(),
  maxTier: tierInfoSchema.nullable(),
  remainingQuota: z.object({
    ornaments: z.number().int().min(0).max(MAX_PER_DEVICE),
    letters: z.number().int().min(0).max(MAX_LETTERS_PER_DEVICE),
  }),
});

export const apiErrorResponseSchema = z.object({
  error: z.string().min(1),
  code: z.string().min(1).optional(),
});
