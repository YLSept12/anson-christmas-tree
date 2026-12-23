import crypto from 'node:crypto';

export type ChallengeKind = 'setup' | 'passkey_register' | 'passkey_login';

export interface ChallengeEntry<T> {
  readonly kind: ChallengeKind;
  readonly value: T;
  readonly expiresAt: number;
}

export interface ChallengeStore {
  issue<T>(kind: ChallengeKind, value: T, ttlMs?: number): string;
  consume<T>(kind: ChallengeKind, id: string): T | null;
  clear(): void;
}

export const DEFAULT_CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_CHALLENGES = 1000;

export function createChallengeStore(now: () => number = () => Date.now()): ChallengeStore {
  const entries = new Map<string, ChallengeEntry<unknown>>();

  function pruneExpired(currentMs: number): void {
    for (const [key, entry] of entries) {
      if (entry.expiresAt <= currentMs) {
        entries.delete(key);
      }
    }
  }

  return {
    issue<T>(kind: ChallengeKind, value: T, ttlMs = DEFAULT_CHALLENGE_TTL_MS): string {
      const currentMs = now();
      if (entries.size >= MAX_CHALLENGES) {
        pruneExpired(currentMs);
        if (entries.size >= MAX_CHALLENGES) {
          entries.clear();
        }
      }
      const id = crypto.randomBytes(24).toString('base64url');
      entries.set(id, { kind, value, expiresAt: currentMs + ttlMs });
      return id;
    },
    consume<T>(kind: ChallengeKind, id: string): T | null {
      const entry = entries.get(id);
      if (!entry) return null;
      entries.delete(id);
      if (entry.kind !== kind) return null;
      if (entry.expiresAt <= now()) return null;
      return entry.value as T;
    },
    clear(): void {
      entries.clear();
    },
  };
}
