import { describe, expect, it } from 'vitest';
import {
  MAX_VOICE_BYTES,
  MAX_VOICE_DURATION_SEC,
  MAX_VOICE_TITLE_LEN,
  MIN_VOICE_DURATION_SEC,
  VOICE_CAPSULE_OCCUPIED_RADIUS,
  VOICE_CAPSULE_POSITION,
  VOICE_FILE_RE,
  VOICE_TRIGGER_MODES,
  adminVoiceCapsuleInfoSchema,
  adminVoicePatchSchema,
  adminVoiceResponseSchema,
  visitorVoiceCapsuleStateSchema,
} from '../src/voice.js';

describe('voice capsule shared contracts and schemas', () => {
  it('defines strict limits, trigger modes, placement coordinates, and filename regex', () => {
    expect(MAX_VOICE_DURATION_SEC).toBe(30);
    expect(MIN_VOICE_DURATION_SEC).toBe(0.3);
    expect(MAX_VOICE_BYTES).toBe(2 * 1024 * 1024);
    expect(MAX_VOICE_TITLE_LEN).toBe(24);
    expect(VOICE_TRIGGER_MODES).toEqual(['always', 'after_letter', 'christmas_only']);
    expect(VOICE_CAPSULE_POSITION).toEqual({ x: -2.6, z: -0.9 });
    expect(VOICE_CAPSULE_OCCUPIED_RADIUS).toBe(0.24);

    expect(VOICE_FILE_RE.test('123e4567-e89b-12d3-a456-426614174000.wav')).toBe(true);
    expect(VOICE_FILE_RE.test('abcdef01-2345.webm')).toBe(true);
    expect(VOICE_FILE_RE.test('abcdef01-2345.m4a')).toBe(true);
    expect(VOICE_FILE_RE.test('abcdef01-2345.ogg')).toBe(true);
    expect(VOICE_FILE_RE.test('abcdef01-2345.mp3')).toBe(true);
    expect(VOICE_FILE_RE.test('../secret.wav')).toBe(false);
    expect(VOICE_FILE_RE.test('ABCDEF01-2345.wav')).toBe(false);
    expect(VOICE_FILE_RE.test('abcdef01-2345.exe')).toBe(false);
  });

  it('validates visitorVoiceCapsuleStateSchema and rejects unexpected fields', () => {
    expect(
      visitorVoiceCapsuleStateSchema.safeParse({
        available: true,
        locked: false,
        triggerMode: 'after_letter',
        title: '冬夜语音留言',
        durationSec: 12.4,
        version: 'v-2026-1',
      }).success,
    ).toBe(true);

    expect(
      visitorVoiceCapsuleStateSchema.safeParse({
        available: false,
        locked: true,
        triggerMode: 'christmas_only',
        title: null,
        durationSec: null,
        version: null,
      }).success,
    ).toBe(true);

    expect(
      visitorVoiceCapsuleStateSchema.safeParse({
        available: true,
        locked: false,
        triggerMode: 'always',
        title: '留言',
        durationSec: 30.1,
        version: 'v1',
      }).success,
    ).toBe(false);

    expect(
      visitorVoiceCapsuleStateSchema.safeParse({
        available: true,
        locked: false,
        triggerMode: 'always',
        title: '留言',
        durationSec: 5,
        version: 'v1',
        fileName: 'must-not-leak.wav',
      }).success,
    ).toBe(false);
  });

  it('validates admin voice DTOs and forbids fileName exposure', () => {
    const validCapsule = {
      id: 'cap-1',
      title: '树主冬夜留言',
      mimeType: 'audio/wav',
      sizeBytes: 120_000,
      durationMs: 4500,
      enabled: true,
      triggerMode: 'after_letter' as const,
      createdAt: '2026-12-24T12:00:00.000Z',
      updatedAt: '2026-12-24T12:00:00.000Z',
    };

    expect(adminVoiceCapsuleInfoSchema.safeParse(validCapsule).success).toBe(true);
    expect(adminVoiceResponseSchema.safeParse({ capsule: validCapsule }).success).toBe(true);
    expect(adminVoiceResponseSchema.safeParse({ capsule: null }).success).toBe(true);
    expect(
      adminVoiceCapsuleInfoSchema.safeParse({
        ...validCapsule,
        fileName: '12345678-1234.wav',
      }).success,
    ).toBe(false);
  });

  it('validates adminVoicePatchSchema strictly', () => {
    expect(adminVoicePatchSchema.safeParse({ enabled: false }).success).toBe(true);
    expect(adminVoicePatchSchema.safeParse({ triggerMode: 'christmas_only' }).success).toBe(true);
    expect(adminVoicePatchSchema.safeParse({ title: '  平安夜语音  ' }).success).toBe(true);
    expect(adminVoicePatchSchema.safeParse({}).success).toBe(false);
    expect(adminVoicePatchSchema.safeParse({ title: '   ' }).success).toBe(false);
    expect(
      adminVoicePatchSchema.safeParse({ title: 'a'.repeat(MAX_VOICE_TITLE_LEN + 1) }).success,
    ).toBe(false);
    expect(adminVoicePatchSchema.safeParse({ enabled: true, extra: 1 }).success).toBe(false);
  });
});
