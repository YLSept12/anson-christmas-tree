export interface RateLimiterOptions {
  readonly windowMs: number;
  readonly max: number;
  readonly maxKeys?: number;
  readonly now?: () => number;
}

export interface RateLimiter {
  /** Records a hit for key and returns true when the request exceeds max. */
  isLimited(key: string): boolean;
  /** Checks whether key has already reached or exceeded max without recording a new hit. */
  isBlocked(key: string): boolean;
  clear(key: string): void;
  reset(): void;
}

const DEFAULT_MAX_KEYS = 5000;

export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const { windowMs, max, maxKeys = DEFAULT_MAX_KEYS, now = () => Date.now() } = options;
  const hits = new Map<string, number[]>();

  function activeHits(key: string, current: number): number[] {
    const prev = hits.get(key) ?? [];
    return prev.filter((ts) => current - ts < windowMs);
  }

  return {
    isLimited(key: string): boolean {
      const current = now();
      const active = activeHits(key, current);
      active.push(current);
      hits.set(key, active);

      if (hits.size > maxKeys) {
        for (const [k, timestamps] of hits) {
          const remaining = timestamps.filter((ts) => current - ts < windowMs);
          if (remaining.length === 0) {
            hits.delete(k);
          } else {
            hits.set(k, remaining);
          }
        }
        while (hits.size > maxKeys) {
          const oldestKey = hits.keys().next().value;
          if (oldestKey === undefined) break;
          hits.delete(oldestKey);
        }
      }

      return active.length > max;
    },
    isBlocked(key: string): boolean {
      const current = now();
      const active = activeHits(key, current);
      if (active.length === 0) {
        hits.delete(key);
        return false;
      }
      hits.set(key, active);
      return active.length >= max;
    },
    clear(key: string): void {
      hits.delete(key);
    },
    reset(): void {
      hits.clear();
    },
  };
}
