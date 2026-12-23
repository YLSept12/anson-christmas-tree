import crypto from 'node:crypto';
import { timingSafeEqualStr } from './crypto.js';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;
const TOTP_SECRET_BYTES = 20;

export const DEFAULT_TOTP_ISSUER = "Anson's Christmas Tree";
export const DEFAULT_TOTP_ACCOUNT = 'admin';

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(raw: string): Uint8Array {
  const cleaned = raw.toUpperCase().replace(/[\s=-]+/g, '');
  if (!cleaned) return new Uint8Array(0);

  let bits = 0;
  let value = 0;
  const out: number[] = [];

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i] ?? '';
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) {
      throw new Error(`Invalid Base32 character: ${ch}`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(TOTP_SECRET_BYTES));
}

export function buildOtpAuthUri(options: {
  readonly secret: string;
  readonly issuer?: string;
  readonly accountName?: string;
}): string {
  const issuer = options.issuer ?? DEFAULT_TOTP_ISSUER;
  const accountName = options.accountName ?? DEFAULT_TOTP_ACCOUNT;
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountName)}`;
  const params = new URLSearchParams({
    secret: options.secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export function totpStepForTime(nowMs = Date.now()): number {
  return Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
}

export function generateTotpCodeForStep(secret: string, step: number): string {
  const key = base32Decode(secret);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(step));

  const digest = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  const binary =
    (((digest[offset] ?? 0) & 0x7f) << 24) |
    (((digest[offset + 1] ?? 0) & 0xff) << 16) |
    (((digest[offset + 2] ?? 0) & 0xff) << 8) |
    ((digest[offset + 3] ?? 0) & 0xff);

  const otp = binary % 10 ** TOTP_DIGITS;
  return String(otp).padStart(TOTP_DIGITS, '0');
}

export function generateTotpCode(secret: string, nowMs = Date.now()): string {
  return generateTotpCodeForStep(secret, totpStepForTime(nowMs));
}

export interface VerifyTotpOptions {
  readonly nowMs?: number;
  readonly window?: number;
  readonly lastUsedStep?: number | null;
}

export type VerifyTotpResult =
  | { readonly valid: true; readonly step: number }
  | { readonly valid: false };

export function verifyTotpCode(
  secret: string | null,
  code: unknown,
  options: VerifyTotpOptions = {},
): VerifyTotpResult {
  if (!secret || typeof code !== 'string') return { valid: false };
  const normalized = code.trim();
  if (!/^\d{6}$/.test(normalized)) return { valid: false };

  const nowMs = options.nowMs ?? Date.now();
  const window = options.window ?? 1;
  const lastUsedStep = options.lastUsedStep ?? null;
  const currentStep = totpStepForTime(nowMs);

  let matchedStep: number | null = null;
  for (let delta = -window; delta <= window; delta++) {
    const step = currentStep + delta;
    if (step < 0) continue;
    let candidate: string;
    try {
      candidate = generateTotpCodeForStep(secret, step);
    } catch {
      return { valid: false };
    }
    if (timingSafeEqualStr(normalized, candidate)) {
      matchedStep = step;
    }
  }

  if (matchedStep === null) return { valid: false };
  if (lastUsedStep !== null && matchedStep <= lastUsedStep) {
    return { valid: false };
  }
  return { valid: true, step: matchedStep };
}
