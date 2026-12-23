import { MAX_PHOTO_BYTES, TOKEN_TTL_MS } from '@anson-tree/shared';
import { describe, expect, it } from 'vitest';
import {
  cabinPasswordOk,
  generateDeviceId,
  hashDeviceId,
  sha256Hex,
  signDeviceCookie,
  signQuizToken,
  timingSafeEqualStr,
  verifyDeviceCookie,
  verifyQuizToken,
} from '../src/domain/crypto.js';
import { detectImageFormat, validatePhotoBytes } from '../src/domain/photo.js';
import {
  cleanLetter,
  cleanText,
  hasSensitive,
  parseAttribution,
  validateQuizPayload,
} from '../src/domain/text.js';
import { computeOrnamentsEtag, toCabinLetter, toPublicOrnament } from '../src/domain/views.js';

describe('domain/text', () => {
  it('cleans control characters and preserves paragraph breaks in letters', () => {
    expect(cleanText('  hello\u0000\u200b  world  ', 20)).toBe('hello world');
    expect(cleanLetter('第一行\r\n\r\n\r\n第二行\t  结束', 100)).toBe('第一行\n\n第二行 结束');
  });

  it('detects sensitive words case-insensitively', () => {
    expect(hasSensitive('圣诞快乐！')).toBe(false);
    expect(hasSensitive('this is ShIt')).toBe(true);
    expect(hasSensitive('刷单赚钱')).toBe(true);
  });

  it('enforces default anonymous and real-name rules', () => {
    expect(parseAttribution({})).toEqual({ anonymous: true, name: null });
    expect(parseAttribution({ anonymous: false, name: '   ' })).toHaveProperty('error');
    expect(parseAttribution({ anonymous: false, name: 'fuck' })).toHaveProperty('error');
    expect(parseAttribution({ anonymous: false, name: '  Anson  ' })).toEqual({
      anonymous: false,
      name: 'Anson',
    });
  });

  it('validates quiz payloads strictly', () => {
    const ok = validateQuizPayload({
      passScore: 1,
      questions: [
        {
          id: 'q1',
          text: 'Q1',
          options: [
            { id: 'a', text: 'Opt A' },
            { id: 'b', text: 'Opt B' },
          ],
          answer: 'b',
        },
      ],
    });
    expect('error' in ok).toBe(false);

    expect(validateQuizPayload({ questions: [] })).toHaveProperty('error');
    expect(
      validateQuizPayload({
        passScore: 2,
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
      }),
    ).toHaveProperty('error');
    expect(
      validateQuizPayload({
        questions: [
          {
            id: 'q1',
            text: 'Q1',
            options: [
              { id: 'a', text: 'A' },
              { id: 'b', text: 'B' },
            ],
            answer: 'nonexistent',
          },
        ],
      }),
    ).toHaveProperty('error');
  });
});

describe('domain/crypto', () => {
  it('performs constant-time comparison and cabin password SHA-256 checks', () => {
    expect(timingSafeEqualStr('abc', 'abc')).toBe(true);
    expect(timingSafeEqualStr('abc', 'abd')).toBe(false);
    expect(timingSafeEqualStr('abc', 'abcd')).toBe(false);

    const hash = sha256Hex('122500');
    expect(cabinPasswordOk('122500', hash)).toBe(true);
    expect(cabinPasswordOk('000000', hash)).toBe(false);
    expect(cabinPasswordOk(122500, hash)).toBe(false);
  });

  it('signs and verifies device cookies and rejects tampering', () => {
    const secret = 'device-secret-key';
    const deviceId = generateDeviceId();
    const cookie = signDeviceCookie(secret, deviceId);
    expect(verifyDeviceCookie(secret, cookie)).toBe(deviceId);
    expect(verifyDeviceCookie(secret, `${cookie}x`)).toBeNull();
    expect(verifyDeviceCookie('wrong-secret', cookie)).toBeNull();
    expect(verifyDeviceCookie(secret, 'short.sig')).toBeNull();
  });

  it('signs and verifies quiz tokens bound to deviceHash and expiration', () => {
    const quizSecret = 'quiz-secret-key';
    const deviceHash = hashDeviceId('dev-secret', generateDeviceId());
    const otherHash = hashDeviceId('dev-secret', generateDeviceId());
    const now = 1_700_000_000_000;

    const { token } = signQuizToken(quizSecret, deviceHash, 8, 0.7, now);
    expect(verifyQuizToken(quizSecret, token, deviceHash, 10, 5, now + 1000)).toEqual({
      score: 8,
      maxHeight: 0.7,
      label: '中上层',
    });
    expect(verifyQuizToken(quizSecret, token, otherHash, 10, 5, now + 1000)).toBeNull();
    expect(
      verifyQuizToken(quizSecret, token, deviceHash, 10, 5, now + TOKEN_TTL_MS + 1),
    ).toBeNull();
    expect(verifyQuizToken(quizSecret, `${token}a`, deviceHash, 10, 5, now + 1000)).toBeNull();
  });
});

describe('domain/photo', () => {
  it('accepts valid JPEG, PNG, and WebP magic headers', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const webp = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');

    expect(detectImageFormat(jpeg)).toEqual({ ext: 'jpg', mime: 'image/jpeg' });
    expect(detectImageFormat(png)).toEqual({ ext: 'png', mime: 'image/png' });
    expect(detectImageFormat(webp)).toEqual({ ext: 'webp', mime: 'image/webp' });
    expect(validatePhotoBytes(jpeg).ok).toBe(true);
  });

  it('rejects forged SVG/HTML, empty payloads, and files above 256 KB', () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const html = new TextEncoder().encode('<!doctype html><script>alert(1)</script>');
    expect(validatePhotoBytes(svg)).toMatchObject({ ok: false, status: 400 });
    expect(validatePhotoBytes(html)).toMatchObject({ ok: false, status: 400 });
    expect(validatePhotoBytes(new Uint8Array(0))).toMatchObject({ ok: false, status: 400 });

    const oversized = new Uint8Array(MAX_PHOTO_BYTES + 1);
    oversized[0] = 0xff;
    oversized[1] = 0xd8;
    oversized[2] = 0xff;
    expect(validatePhotoBytes(oversized)).toMatchObject({ ok: false, status: 413 });
  });
});

describe('domain/views', () => {
  it('strips private fields and hides blessing on non-system ornaments', () => {
    const anon = toPublicOrnament({
      id: 'o1',
      type: 'photo',
      color: 'gold',
      theta: 1,
      height: 0.5,
      radius: 1.0,
      anonymous: true,
      name: 'secret-name',
      score: 7,
      system: false,
      blessing: 'should-not-leak',
      photoFile: '11111111-1111-4111-8111-111111111111.jpg',
      createdAt: '2026-12-23T00:00:00.000Z',
    });
    expect(anon.name).toBeNull();
    expect(anon.blessing).toBeUndefined();
    expect(anon.photoUrl).toBe('/api/photos/11111111-1111-4111-8111-111111111111.jpg');

    const letter = toCabinLetter({
      id: 'l1',
      text: '节日快乐',
      anonymous: true,
      name: 'hidden',
      createdAt: '2026-12-23T00:00:00.000Z',
    });
    expect(letter.name).toBeNull();
    expect(computeOrnamentsEtag([anon], 0)).not.toBe(computeOrnamentsEtag([anon], 1));
  });
});
