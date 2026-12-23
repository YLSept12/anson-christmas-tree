import crypto from 'node:crypto';
import { RECOVERY_CODE_COUNT } from '@anson-tree/shared';
import { sha256Hex } from './crypto.js';

// Omit easily confused characters (0, O, 1, I, L) for manual backup entry.
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function generateSingleCode(): string {
  const bytes = crypto.randomBytes(8);
  let chars = '';
  for (const byte of bytes) {
    chars += RECOVERY_ALPHABET[byte % RECOVERY_ALPHABET.length];
  }
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  const set = new Set<string>();
  while (set.size < count) {
    set.add(generateSingleCode());
  }
  return [...set];
}

export function normalizeRecoveryCode(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]+/g, '');
}

export function hashRecoveryCode(raw: string): string {
  const normalized = normalizeRecoveryCode(raw);
  return sha256Hex(`recovery:${normalized}`);
}
