import type { SseEventPayload } from '@anson-tree/shared';

export interface SseClient {
  send(chunk: string): void;
  close(): void;
}

export interface SseHub {
  readonly size: number;
  subscribe(client: SseClient): () => void;
  broadcast(event: SseEventPayload): void;
  closeAll(): void;
  readonly heartbeatMs: number;
}

export const DEFAULT_SSE_HEARTBEAT_MS = 25_000;

function formatSseMessage(event: SseEventPayload): string {
  // Enforce privacy invariant at transport boundary: letter events carry count only.
  const data =
    event.type === 'letter:created' || event.type === 'letter:deleted'
      ? { type: event.type, count: event.count }
      : event;
  return `event: ${event.type}\ndata: ${JSON.stringify(data)}\n\n`;
}

export function createSseHub(heartbeatMs = DEFAULT_SSE_HEARTBEAT_MS): SseHub {
  const clients = new Set<SseClient>();
  let heartbeatTimer: NodeJS.Timeout | null = null;

  function ensureTimer(): void {
    if (heartbeatTimer || heartbeatMs <= 0 || clients.size === 0) return;
    heartbeatTimer = setInterval(() => {
      for (const client of clients) {
        try {
          client.send(': ping\n\n');
        } catch {
          clients.delete(client);
          try {
            client.close();
          } catch {
            // Ignore double-close errors from aborted streams.
          }
        }
      }
      if (clients.size === 0) {
        stopTimer();
      }
    }, heartbeatMs);
    heartbeatTimer.unref?.();
  }

  function stopTimer(): void {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }

  return {
    get size(): number {
      return clients.size;
    },
    heartbeatMs,
    subscribe(client: SseClient): () => void {
      clients.add(client);
      ensureTimer();
      let unsubscribed = false;
      return () => {
        if (unsubscribed) return;
        unsubscribed = true;
        clients.delete(client);
        if (clients.size === 0) {
          stopTimer();
        }
      };
    },
    broadcast(event: SseEventPayload): void {
      if (clients.size === 0) return;
      const frame = formatSseMessage(event);
      for (const client of clients) {
        try {
          client.send(frame);
        } catch {
          clients.delete(client);
          try {
            client.close();
          } catch {
            // Ignore already-closed stream.
          }
        }
      }
      if (clients.size === 0) {
        stopTimer();
      }
    },
    closeAll(): void {
      stopTimer();
      const snapshot = [...clients];
      clients.clear();
      for (const client of snapshot) {
        try {
          client.close();
        } catch {
          // Ignore already-closed stream.
        }
      }
    },
  };
}
