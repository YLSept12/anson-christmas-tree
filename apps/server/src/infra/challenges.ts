import crypto from 'node:crypto';

export type ChallengeKind = 'setup' | 'passkey_register' | 'passkey_login';

export interface ChallengeEntry<T> {
  readonly kind: ChallengeKind;
  readonly value: T;
  readonly expiresAt: number;
}

export interface ChallengeStoreOptions {
  readonly maxChallenges?: number;
}

export interface ChallengeStore {
  issue<T>(kind: ChallengeKind, value: T, ttlMs?: number): string;
  peek<T>(kind: ChallengeKind, id: string): T | null;
  consume<T>(kind: ChallengeKind, id: string): T | null;
  clear(): void;
}

export const DEFAULT_CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_CHALLENGES = 1000;

export function createChallengeStore(
  now: () => number = () => Date.now(),
  options: ChallengeStoreOptions = {},
): ChallengeStore {
  const maxChallenges = Math.max(1, options.maxChallenges ?? MAX_CHALLENGES);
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
      if (entries.size >= maxChallenges) {
        pruneExpired(currentMs);
        while (entries.size >= maxChallenges) {
          const oldestKey = entries.keys().next().value;
          if (oldestKey === undefined) break;
          entries.delete(oldestKey);
        }
      }
      const id = crypto.randomBytes(24).toString('base64url');
      entries.set(id, { kind, value, expiresAt: currentMs + ttlMs });
      return id;
    },
    peek<T>(kind: ChallengeKind, id: string): T | null {
      const entry = entries.get(id);
      if (!entry) return null;
      if (entry.expiresAt <= now()) {
        entries.delete(id);
        return null;
      }
      if (entry.kind !== kind) return null;
      return entry.value as T;
    },
    consume<T>(kind: ChallengeKind, id: string): T | null {
      const entry = entries.get(id);
      if (!entry) return null;
      if (entry.expiresAt <= now()) {
        entries.delete(id);
        return null;
      }
      if (entry.kind !== kind) return null;
      entries.delete(id);
      return entry.value as T;
    },
    clear(): void {
      entries.clear();
    },
  };
}
