import { type SseEventPayload, sseEventPayloadSchema } from '@anson-tree/shared';
import { normalizeOrnament } from './api.js';

const POLL_FALLBACK_MS = 15_000;

export interface RealtimeSyncCallbacks {
  readonly onSnapshot: () => Promise<void>;
  readonly onEvent: (payload: SseEventPayload) => void;
}

/**
 * Connects to GET /api/events with automatic 15s polling fallback on errors
 * and ETag-backed snapshot refresh on visibilitychange. All listeners and
 * timers are cleaned up via the returned AbortController signal.
 */
export function startRealtimeSync(callbacks: RealtimeSyncCallbacks, signal: AbortSignal): void {
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let source: EventSource | null = null;

  const stopPolling = (): void => {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const startPolling = (): void => {
    if (pollTimer !== null || signal.aborted) return;
    pollTimer = setInterval(() => {
      if (!signal.aborted) {
        void callbacks.onSnapshot();
      }
    }, POLL_FALLBACK_MS);
  };

  const handleMessage = (event: MessageEvent<string>): void => {
    if (signal.aborted) return;
    try {
      const parsedJson: unknown = JSON.parse(event.data);
      const parsed = sseEventPayloadSchema.safeParse(parsedJson);
      if (parsed.success) {
        const data = parsed.data;
        if (data.type === 'ornament:created') {
          callbacks.onEvent({
            type: 'ornament:created',
            ornament: normalizeOrnament(data.ornament),
            count: data.count,
          });
        } else {
          callbacks.onEvent(data);
        }
      }
    } catch {
      // Ignore malformed SSE payload
    }
  };

  const handleVisibility = (): void => {
    if (signal.aborted) return;
    if (document.visibilityState === 'visible') {
      void callbacks.onSnapshot();
    }
  };

  document.addEventListener('visibilitychange', handleVisibility, { signal });

  if (typeof EventSource === 'function') {
    try {
      source = new EventSource('/api/events', { withCredentials: true });
      let hadError = false;

      source.addEventListener('open', () => {
        stopPolling();
        if (hadError && !signal.aborted) {
          hadError = false;
          void callbacks.onSnapshot();
        }
      });

      source.addEventListener('error', () => {
        hadError = true;
        startPolling();
      });

      for (const name of [
        'ornament:created',
        'ornament:deleted',
        'letter:created',
        'letter:deleted',
        'voice:updated',
        'gingerbread:updated',
      ] as const) {
        source.addEventListener(name, (evt) => {
          handleMessage(evt as MessageEvent<string>);
        });
      }
    } catch {
      startPolling();
    }
  } else {
    startPolling();
  }

  signal.addEventListener(
    'abort',
    () => {
      stopPolling();
      if (source) {
        source.close();
        source = null;
      }
    },
    { once: true },
  );
}
