import { describe, expect, it } from 'vitest';
import {
  EGG_TOTAL,
  MAX_LETTER,
  MAX_LETTERS_PER_DEVICE,
  MAX_LETTERS_TOTAL,
  MAX_NAME,
  MAX_PER_DEVICE,
  MAX_PHOTO_BYTES,
  MAX_TOTAL,
  ORNAMENT_COLORS,
  ORNAMENT_TYPES,
  STANDARD_ORNAMENT_TYPES,
  TOKEN_TTL_MS,
} from '../src/contracts.js';
import {
  cabinPinSchema,
  createLetterSchema,
  createOrnamentSchema,
  healthResponseSchema,
  quizConfigSchema,
  visitorMeResponseSchema,
} from '../src/schemas.js';

describe('shared contracts', () => {
  it('matches v1 baseline counts and limits', () => {
    expect(ORNAMENT_TYPES).toHaveLength(7);
    expect(ORNAMENT_TYPES).toContain('photo');
    expect(STANDARD_ORNAMENT_TYPES).toHaveLength(6);
    expect(STANDARD_ORNAMENT_TYPES).not.toContain('photo');
    expect(ORNAMENT_COLORS).toHaveLength(8);
    expect(EGG_TOTAL).toBe(13);
    expect(MAX_LETTER).toBe(500);
    expect(MAX_NAME).toBe(20);
    expect(MAX_PER_DEVICE).toBe(3);
    expect(MAX_LETTERS_PER_DEVICE).toBe(10);
    expect(MAX_TOTAL).toBe(2000);
    expect(MAX_LETTERS_TOTAL).toBe(5000);
    expect(MAX_PHOTO_BYTES).toBe(256 * 1024);
    expect(TOKEN_TTL_MS).toBe(30 * 60 * 1000);
  });
});

describe('schemas', () => {
  it('validates ornament creation payloads', () => {
    const ok = createOrnamentSchema.safeParse({
      type: 'photo',
      color: 'gold',
      theta: 1.2,
      height: 0.7,
      anonymous: false,
      name: 'Anson',
    });
    expect(ok.success).toBe(true);

    expect(
      createOrnamentSchema.safeParse({
        type: 'unknown',
        color: 'gold',
        theta: 0,
        height: 0.5,
      }).success,
    ).toBe(false);

    expect(
      createOrnamentSchema.safeParse({
        type: 'ball',
        color: 'red',
        theta: 0,
        height: 1.2,
      }).success,
    ).toBe(false);

    expect(
      createOrnamentSchema.safeParse({
        type: 'ball',
        color: 'red',
        theta: 0,
        height: 0.5,
        extraField: true,
      }).success,
    ).toBe(false);
  });

  it('validates letter payloads', () => {
    expect(createLetterSchema.safeParse({ content: '圣诞快乐！' }).success).toBe(true);
    expect(createLetterSchema.safeParse({ content: '   ' }).success).toBe(false);
    expect(createLetterSchema.safeParse({ content: 'a'.repeat(MAX_LETTER + 1) }).success).toBe(
      false,
    );
    expect(
      createLetterSchema.safeParse({ content: 'hi', name: 'x'.repeat(MAX_NAME + 1) }).success,
    ).toBe(false);
  });

  it('validates quiz configs and answer bounds', () => {
    const valid = quizConfigSchema.safeParse({
      passScore: 1,
      questions: [{ question: '最喜欢的颜色？', options: ['红', '金'], answer: 1 }],
    });
    expect(valid.success).toBe(true);

    const badAnswer = quizConfigSchema.safeParse({
      passScore: 1,
      questions: [{ question: 'Q', options: ['A', 'B'], answer: 2 }],
    });
    expect(badAnswer.success).toBe(false);

    const badPassScore = quizConfigSchema.safeParse({
      passScore: 2,
      questions: [{ question: 'Q', options: ['A', 'B'], answer: 0 }],
    });
    expect(badPassScore.success).toBe(false);
  });

  it('validates 6-digit cabin PIN', () => {
    expect(cabinPinSchema.safeParse('122500').success).toBe(true);
    expect(cabinPinSchema.safeParse('12345').success).toBe(false);
    expect(cabinPinSchema.safeParse('1234567').success).toBe(false);
    expect(cabinPinSchema.safeParse('12ab56').success).toBe(false);
  });

  it('validates health and visitor /api/me response schemas', () => {
    expect(
      healthResponseSchema.safeParse({ ok: true, version: '2.0.0-alpha', db: 'ok' }).success,
    ).toBe(true);
    expect(
      visitorMeResponseSchema.safeParse({
        canDecorate: true,
        maxTier: { score: 8, maxHeight: 0.7, label: '中上层' },
        remainingQuota: { ornaments: 2, letters: 10 },
      }).success,
    ).toBe(true);
    expect(
      visitorMeResponseSchema.safeParse({
        canDecorate: false,
        maxTier: null,
        remainingQuota: { ornaments: 4, letters: 10 },
      }).success,
    ).toBe(false);
  });
});
