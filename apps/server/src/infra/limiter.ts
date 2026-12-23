export interface RateLimiterOptions {
  readonly windowMs: number;
  readonly max: number;
  readonly maxKeys?: number;
  readonly now?: () => number;
}

export interface RateLimiter {
  /** Records a hit for key and returns true when the request exceeds max. */
  isLimited(key: string): boolean;
  reset(): void;
}

const DEFAULT_MAX_KEYS = 5000;

export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const { windowMs, max, maxKeys = DEFAULT_MAX_KEYS, now = () => Date.now() } = options;
  const hits = new Map<string, number[]>();

  return {
    isLimited(key: string): boolean {
      const current = now();
      const prev = hits.get(key) ?? [];
      const active = prev.filter((ts) => current - ts < windowMs);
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
        if (hits.size > maxKeys) {
          hits.clear();
        }
      }

      return active.length > max;
    },
    reset(): void {
      hits.clear();
    },
  };
}
