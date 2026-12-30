import { describe, expect, it } from 'vitest';
import {
  EGG_TOTAL,
  ERROR_CODES,
  MAX_LETTER,
  MAX_LETTERS_PER_DEVICE,
  MAX_LETTERS_TOTAL,
  MAX_NAME,
  MAX_PER_DEVICE,
  MAX_PHOTO_BYTES,
  MAX_TOTAL,
  MIN_ADMIN_PASSWORD_LENGTH,
  ORNAMENT_COLORS,
  ORNAMENT_TYPES,
  SERVER_VERSION,
  STANDARD_ORNAMENT_TYPES,
  TOKEN_TTL_MS,
} from '../src/contracts.js';
import {
  adminCabinResponseSchema,
  adminExportJsonSchema,
  adminLettersResponseSchema,
  adminLoginRequestSchema,
  adminOrnamentsResponseSchema,
  adminPasskeyInfoSchema,
  adminQuizResponseSchema,
  adminSetupRequestSchema,
  adminSetupResponseSchema,
  annualGiftClaimRequestSchema,
  annualGiftClaimResponseSchema,
  apiErrorResponseSchema,
  authStatusResponseSchema,
  cabinLettersResponseSchema,
  cabinPinSchema,
  createLetterResponseSchema,
  createLetterSchema,
  createOrnamentResponseSchema,
  createOrnamentSchema,
  healthResponseSchema,
  publicLettersCountResponseSchema,
  publicOrnamentsResponseSchema,
  publicQuizResponseSchema,
  quizConfigSchema,
  quizSubmitRequestSchema,
  quizSubmitResponseSchema,
  sseEventPayloadSchema,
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
    expect(MIN_ADMIN_PASSWORD_LENGTH).toBe(8);
    expect(ERROR_CODES.HOLIDAY_NOT_ACTIVE).toBe('HOLIDAY_NOT_ACTIVE');
    expect(ERROR_CODES.ALREADY_CLAIMED).toBe('ALREADY_CLAIMED');
    expect(ERROR_CODES.VOICE_NOT_FOUND).toBe('VOICE_NOT_FOUND');
    expect(ERROR_CODES.VOICE_LOCKED).toBe('VOICE_LOCKED');
    expect(ERROR_CODES.INVALID_AUDIO).toBe('INVALID_AUDIO');
    expect(ERROR_CODES.AUDIO_TOO_LONG).toBe('AUDIO_TOO_LONG');
  });
});

describe('schemas', () => {
  it('validates ornament creation payloads and defaults anonymous=true, radius=1.0', () => {
    const parsed = createOrnamentSchema.safeParse({
      type: 'photo',
      color: 'gold',
      theta: 1.2,
      height: 0.7,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.anonymous).toBe(true);
      expect(parsed.data.radius).toBe(1.0);
    }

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
        theta: Number.NaN,
        height: 0.5,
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

  it('validates letter payloads using text field and defaults anonymous=true', () => {
    const ok = createLetterSchema.safeParse({ text: '圣诞快乐！' });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.anonymous).toBe(true);
    }
    expect(createLetterSchema.safeParse({ text: '' }).success).toBe(false);
    expect(createLetterSchema.safeParse({ text: 'a'.repeat(MAX_LETTER * 2 + 1) }).success).toBe(
      false,
    );
    expect(
      createLetterSchema.safeParse({ text: 'hi', name: 'x'.repeat(MAX_NAME + 1) }).success,
    ).toBe(false);
    expect(createLetterSchema.safeParse({ content: 'wrong key' }).success).toBe(false);
  });

  it('validates v1-aligned quiz configs, option ID uniqueness, and answer matching', () => {
    const valid = quizConfigSchema.safeParse({
      passScore: 1,
      questions: [
        {
          id: 'q1',
          text: '最喜欢的季节？',
          options: [
            { id: 'winter', text: '冬天' },
            { id: 'summer', text: '夏天' },
          ],
          answer: 'winter',
        },
      ],
    });
    expect(valid.success).toBe(true);

    const badAnswer = quizConfigSchema.safeParse({
      passScore: 1,
      questions: [
        {
          id: 'q1',
          text: 'Q',
          options: [
            { id: 'a', text: 'A' },
            { id: 'b', text: 'B' },
          ],
          answer: 'missing',
        },
      ],
    });
    expect(badAnswer.success).toBe(false);

    const dupOptionId = quizConfigSchema.safeParse({
      passScore: 1,
      questions: [
        {
          id: 'q1',
          text: 'Q',
          options: [
            { id: 'a', text: 'A' },
            { id: 'a', text: 'B' },
          ],
          answer: 'a',
        },
      ],
    });
    expect(dupOptionId.success).toBe(false);

    const badPassScore = quizConfigSchema.safeParse({
      passScore: 2,
      questions: [
        {
          id: 'q1',
          text: 'Q',
          options: [
            { id: 'a', text: 'A' },
            { id: 'b', text: 'B' },
          ],
          answer: 'a',
        },
      ],
    });
    expect(badPassScore.success).toBe(false);

    const tooManyQuestions = quizConfigSchema.safeParse({
      passScore: 1,
      questions: Array.from({ length: 21 }, (_, idx) => ({
        id: `q${idx}`,
        text: `Question ${idx}`,
        options: [
          { id: 'a', text: 'A' },
          { id: 'b', text: 'B' },
        ],
        answer: 'a',
      })),
    });
    expect(tooManyQuestions.success).toBe(false);
  });

  it('rejects answer field in publicQuizResponseSchema and validates submit DTOs', () => {
    expect(
      publicQuizResponseSchema.safeParse({
        total: 1,
        passScore: 1,
        questions: [
          {
            id: 'q1',
            text: 'Q1',
            options: [
              { id: 'a', text: 'A' },
              { id: 'b', text: 'B' },
            ],
          },
        ],
      }).success,
    ).toBe(true);

    expect(
      publicQuizResponseSchema.safeParse({
        total: 1,
        passScore: 1,
        questions: [
          {
            id: 'q1',
            text: 'Q1',
            options: [
              { id: 'a', text: 'A' },
              { id: 'b', text: 'B' },
            ],
            answer: 'a',
          },
        ],
      }).success,
    ).toBe(false);

    expect(quizSubmitRequestSchema.safeParse({ answers: { q1: 'a' } }).success).toBe(true);
    expect(
      quizSubmitResponseSchema.safeParse({
        score: 8,
        total: 10,
        passScore: 5,
        passed: true,
        maxHeight: 0.7,
        tierLabel: '中上层',
        expiresAt: Date.now() + 60_000,
      }).success,
    ).toBe(true);
  });

  it('validates 6-digit cabin PIN', () => {
    expect(cabinPinSchema.safeParse('122500').success).toBe(true);
    expect(cabinPinSchema.safeParse('12345').success).toBe(false);
    expect(cabinPinSchema.safeParse('1234567').success).toBe(false);
    expect(cabinPinSchema.safeParse('12ab56').success).toBe(false);
  });

  it('validates health, visitor /api/me, ornaments, letters, cabin, and SSE payloads', () => {
    expect(
      healthResponseSchema.safeParse({
        ok: true,
        version: SERVER_VERSION,
        db: 'ok',
        count: 1,
        letterCount: 0,
      }).success,
    ).toBe(true);

    expect(
      visitorMeResponseSchema.safeParse({
        canDecorate: true,
        maxTier: { score: 8, maxHeight: 0.7, label: '中上层' },
        remainingQuota: { ornaments: 2, letters: 10 },
        serverNowMs: 1_766_476_800_000,
        isAdmin: false,
        allowSimTime: false,
        holiday: {
          phase: 'december_countdown',
          year: 2025,
          annualGiftAvailable: false,
          annualGiftClaimed: false,
          claimedRewardId: null,
        },
        voiceCapsule: {
          available: false,
          locked: false,
          triggerMode: null,
          title: null,
          durationSec: null,
          version: null,
        },
        annualGingerbread: null,
        annualGingerbreadArchive: [],
      }).success,
    ).toBe(true);

    expect(
      visitorMeResponseSchema.safeParse({
        canDecorate: false,
        maxTier: null,
        remainingQuota: { ornaments: 4, letters: 10 },
        serverNowMs: 1_766_476_800_000,
        isAdmin: false,
        allowSimTime: false,
        holiday: {
          phase: 'off_season',
          year: 2026,
          annualGiftAvailable: false,
          annualGiftClaimed: false,
          claimedRewardId: null,
        },
        voiceCapsule: {
          available: false,
          locked: false,
          triggerMode: null,
          title: null,
          durationSec: null,
          version: null,
        },
        annualGingerbread: null,
        annualGingerbreadArchive: [],
      }).success,
    ).toBe(false);

    expect(
      visitorMeResponseSchema.safeParse({
        canDecorate: true,
        maxTier: null,
        remainingQuota: { ornaments: 3, letters: 10 },
      }).success,
    ).toBe(false);

    expect(annualGiftClaimRequestSchema.safeParse({}).success).toBe(true);
    expect(annualGiftClaimRequestSchema.safeParse({ preview: true }).success).toBe(true);
    expect(annualGiftClaimRequestSchema.safeParse({ year: 2026 }).success).toBe(false);
    expect(
      annualGiftClaimResponseSchema.safeParse({
        ok: true,
        preview: false,
        year: 2026,
        rewardId: 'winter-lantern',
        title: '雪夜留灯',
        text: '愿新的一年温暖顺遂。',
        effect: 'golden_rain',
        claimedAt: '2026-12-25T12:00:00.000Z',
      }).success,
    ).toBe(true);
    expect(
      apiErrorResponseSchema.safeParse({
        code: 'ALREADY_CLAIMED',
        error: '今年已经拆过圣诞限定礼盒啦。',
        year: 2026,
        rewardId: 'winter-lantern',
      }).success,
    ).toBe(true);

    const sampleOrnament = {
      id: 'welcome-santa',
      type: 'star',
      color: 'gold',
      theta: 0.6,
      height: 0.62,
      radius: 0.98,
      anonymous: false,
      name: '圣诞老人',
      score: null,
      system: true,
      createdAt: '2026-12-23T00:00:00.000Z',
      blessing: '圣诞快乐',
      holidayYear: 2026,
    };

    expect(
      publicOrnamentsResponseSchema.safeParse({
        ornaments: [sampleOrnament],
        count: 1,
        letterCount: 0,
      }).success,
    ).toBe(true);

    expect(
      createOrnamentResponseSchema.safeParse({ ornament: sampleOrnament, count: 1 }).success,
    ).toBe(true);
    expect(publicLettersCountResponseSchema.safeParse({ count: 3 }).success).toBe(true);
    expect(createLetterResponseSchema.safeParse({ ok: true, count: 3 }).success).toBe(true);
    expect(
      cabinLettersResponseSchema.safeParse({
        letters: [
          {
            id: 'l1',
            text: 'hi',
            anonymous: true,
            name: null,
            createdAt: '2026-12-23T00:00:00.000Z',
          },
        ],
        count: 1,
      }).success,
    ).toBe(true);

    expect(sseEventPayloadSchema.safeParse({ type: 'letter:created', count: 1 }).success).toBe(
      true,
    );
    expect(
      sseEventPayloadSchema.safeParse({
        type: 'letter:created',
        count: 1,
        text: 'should not be allowed',
      }).success,
    ).toBe(false);
    expect(
      sseEventPayloadSchema.safeParse({
        type: 'ornament:created',
        ornament: sampleOrnament,
        count: 1,
      }).success,
    ).toBe(true);
    expect(sseEventPayloadSchema.safeParse({ type: 'voice:updated' }).success).toBe(true);
    expect(
      sseEventPayloadSchema.safeParse({ type: 'voice:updated', fileName: 'leak.wav' }).success,
    ).toBe(false);
    expect(sseEventPayloadSchema.safeParse({ type: 'gingerbread:updated' }).success).toBe(true);
    expect(
      sseEventPayloadSchema.safeParse({ type: 'gingerbread:updated', blessing: 'leak' }).success,
    ).toBe(false);
  });

  it('validates admin auth and management DTO schemas without leaking secrets', () => {
    expect(
      authStatusResponseSchema.safeParse({
        initialized: true,
        authenticated: false,
        passkeyCount: 2,
      }).success,
    ).toBe(true);
    expect(
      authStatusResponseSchema.safeParse({
        initialized: true,
        authenticated: false,
        passkeyCount: 2,
        extra: true,
      }).success,
    ).toBe(false);

    expect(adminSetupRequestSchema.safeParse({ password: '1234567' }).success).toBe(false);
    expect(adminSetupRequestSchema.safeParse({ password: '12345678' }).success).toBe(true);
    expect(adminSetupRequestSchema.safeParse({ password: '12345678', extra: 'nope' }).success).toBe(
      false,
    );

    expect(adminSetupResponseSchema.safeParse({ ok: true }).success).toBe(true);
    expect(adminSetupResponseSchema.safeParse({ ok: true, extra: [] }).success).toBe(false);

    expect(adminLoginRequestSchema.safeParse({ password: 'pw' }).success).toBe(true);
    expect(adminLoginRequestSchema.safeParse({ password: '' }).success).toBe(false);
    expect(adminLoginRequestSchema.safeParse({ password: 'pw', extra: '123456' }).success).toBe(
      false,
    );

    expect(
      adminPasskeyInfoSchema.safeParse({
        id: 'cred-1',
        label: 'iPhone',
        createdAt: '2026-12-23T00:00:00.000Z',
        transports: ['internal'],
      }).success,
    ).toBe(true);
    expect(
      adminPasskeyInfoSchema.safeParse({
        id: 'cred-1',
        label: 'iPhone',
        createdAt: '2026-12-23T00:00:00.000Z',
        transports: [],
        publicKey: 'leak',
      }).success,
    ).toBe(false);

    expect(adminCabinResponseSchema.safeParse({ configured: true }).success).toBe(true);
    expect(adminOrnamentsResponseSchema.safeParse({ ornaments: [], count: 0 }).success).toBe(true);
    expect(adminLettersResponseSchema.safeParse({ letters: [], count: 0 }).success).toBe(true);
    expect(adminExportJsonSchema.safeParse({ ornaments: [], letters: [] }).success).toBe(true);
    expect(
      adminQuizResponseSchema.safeParse({
        passScore: 1,
        total: 1,
        questions: [
          {
            id: 'q1',
            text: 'Q',
            options: [
              { id: 'a', text: 'A' },
              { id: 'b', text: 'B' },
            ],
            answer: 'a',
          },
        ],
      }).success,
    ).toBe(true);
  });
});
