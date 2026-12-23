import crypto from 'node:crypto';
import { TOKEN_TTL_MS, type TierInfo, tierForScore } from '@anson-tree/shared';

const DEVICE_ID_RE = /^[a-zA-Z0-9_-]{16,64}$/;

export function timingSafeEqualStr(a: string, b: string): boolean {
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function hmacSha256Hex(secret: string, input: string): string {
  return crypto.createHmac('sha256', secret).update(input).digest('hex');
}

export function hmacSha256Base64Url(secret: string, input: string): string {
  return crypto.createHmac('sha256', secret).update(input).digest('base64url');
}

export function cabinPasswordOk(password: unknown, storedHash: string): boolean {
  if (!storedHash || typeof password !== 'string' || !password) return false;
  return timingSafeEqualStr(sha256Hex(password), storedHash);
}

export function hashDeviceId(deviceSecret: string, deviceId: string): string {
  return hmacSha256Hex(deviceSecret, `dev:${deviceId}`);
}

export function signDeviceCookie(deviceSecret: string, deviceId: string): string {
  const sig = hmacSha256Base64Url(deviceSecret, `cookie:${deviceId}`);
  return `${deviceId}.${sig}`;
}

export function verifyDeviceCookie(
  deviceSecret: string,
  rawCookie: string | undefined,
): string | null {
  if (!rawCookie || rawCookie.length > 160) return null;
  const dot = rawCookie.lastIndexOf('.');
  if (dot <= 0) return null;
  const deviceId = rawCookie.slice(0, dot);
  const sig = rawCookie.slice(dot + 1);
  if (!DEVICE_ID_RE.test(deviceId) || !sig) return null;
  const expected = hmacSha256Base64Url(deviceSecret, `cookie:${deviceId}`);
  return timingSafeEqualStr(sig, expected) ? deviceId : null;
}

export function generateDeviceId(): string {
  return crypto.randomUUID();
}

export interface SignedQuizToken {
  readonly token: string;
  readonly expiresAt: number;
}

interface QuizTokenPayload {
  d: string;
  s: number;
  h: number;
  exp: number;
}

export function signQuizToken(
  quizSecret: string,
  deviceHash: string,
  score: number,
  maxHeight: number,
  nowMs = Date.now(),
): SignedQuizToken {
  const payload: QuizTokenPayload = {
    d: deviceHash,
    s: score,
    h: maxHeight,
    exp: nowMs + TOKEN_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = hmacSha256Base64Url(quizSecret, body);
  return { token: `${body}.${sig}`, expiresAt: payload.exp };
}

export function verifyQuizToken(
  quizSecret: string,
  token: string | undefined,
  deviceHash: string,
  totalQuestions: number,
  passScore: number,
  nowMs = Date.now(),
): TierInfo | null {
  if (typeof token !== 'string' || !token || token.length > 512) return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = hmacSha256Base64Url(quizSecret, body);
  if (!timingSafeEqualStr(sig, expected)) return null;

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (!payload || typeof payload !== 'object') return null;
  const data = payload as Partial<QuizTokenPayload>;
  if (data.d !== deviceHash) return null;
  if (typeof data.exp !== 'number' || data.exp < nowMs) return null;
  if (typeof data.s !== 'number' || data.s < passScore) return null;

  const tier = tierForScore(data.s, totalQuestions, passScore);
  if (!tier || data.h !== tier.maxHeight) return null;
  return tier;
}
