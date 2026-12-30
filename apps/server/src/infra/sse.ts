import type { SseEventPayload } from '@anson-tree/shared';

export interface SseClient {
  send(chunk: string): void;
  close(): void;
}

export interface SseHubOptions {
  readonly heartbeatMs?: number;
  readonly maxClientsPerIp?: number;
  readonly maxClientsGlobal?: number;
}

export type SseSubscribeResult =
  | { readonly ok: true; readonly unsubscribe: () => void }
  | { readonly ok: false; readonly reason: 'ip_limit' | 'global_limit' };

export interface SseHub {
  readonly size: number;
  subscribe(client: SseClient): () => void;
  trySubscribe(client: SseClient, clientKey?: string): SseSubscribeResult;
  broadcast(event: SseEventPayload): void;
  closeAll(): void;
  readonly heartbeatMs: number;
  readonly maxClientsPerIp: number;
  readonly maxClientsGlobal: number;
}

export const DEFAULT_SSE_HEARTBEAT_MS = 25_000;
export const DEFAULT_SSE_MAX_CLIENTS_PER_IP = 6;
export const DEFAULT_SSE_MAX_CLIENTS_GLOBAL = 200;

function formatSseMessage(event: SseEventPayload): string {
  // Enforce privacy invariant at transport boundary: letter, voice & gingerbread events carry minimal non-sensitive fields only.
  const data =
    event.type === 'letter:created' || event.type === 'letter:deleted'
      ? { type: event.type, count: event.count }
      : event.type === 'voice:updated'
        ? { type: 'voice:updated' as const }
        : event.type === 'gingerbread:updated'
          ? { type: 'gingerbread:updated' as const }
          : event;
  return `event: ${event.type}\ndata: ${JSON.stringify(data)}\n\n`;
}

export function createSseHub(
  heartbeatMsOrOptions: number | SseHubOptions = DEFAULT_SSE_HEARTBEAT_MS,
): SseHub {
  const options: SseHubOptions =
    typeof heartbeatMsOrOptions === 'number'
      ? { heartbeatMs: heartbeatMsOrOptions }
      : heartbeatMsOrOptions;
  const heartbeatMs = options.heartbeatMs ?? DEFAULT_SSE_HEARTBEAT_MS;
  const maxClientsPerIp = Math.max(1, options.maxClientsPerIp ?? DEFAULT_SSE_MAX_CLIENTS_PER_IP);
  const maxClientsGlobal = Math.max(1, options.maxClientsGlobal ?? DEFAULT_SSE_MAX_CLIENTS_GLOBAL);

  const clients = new Set<SseClient>();
  const clientKeys = new Map<SseClient, string>();
  const ipCounts = new Map<string, number>();
  let heartbeatTimer: NodeJS.Timeout | null = null;

  function stopTimer(): void {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }

  function removeClient(client: SseClient): void {
    if (!clients.delete(client)) return;
    const key = clientKeys.get(client);
    if (key !== undefined) {
      clientKeys.delete(client);
      const next = (ipCounts.get(key) ?? 1) - 1;
      if (next <= 0) {
        ipCounts.delete(key);
      } else {
        ipCounts.set(key, next);
      }
    }
    if (clients.size === 0) {
      stopTimer();
    }
  }

  function ensureTimer(): void {
    if (heartbeatTimer || heartbeatMs <= 0 || clients.size === 0) return;
    heartbeatTimer = setInterval(() => {
      for (const client of clients) {
        try {
          client.send(': ping\n\n');
        } catch {
          removeClient(client);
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

  function registerClient(client: SseClient, clientKey?: string): () => void {
    clients.add(client);
    if (clientKey !== undefined) {
      clientKeys.set(client, clientKey);
      ipCounts.set(clientKey, (ipCounts.get(clientKey) ?? 0) + 1);
    }
    ensureTimer();
    let unsubscribed = false;
    return () => {
      if (unsubscribed) return;
      unsubscribed = true;
      removeClient(client);
    };
  }

  return {
    get size(): number {
      return clients.size;
    },
    heartbeatMs,
    maxClientsPerIp,
    maxClientsGlobal,
    subscribe(client: SseClient): () => void {
      return registerClient(client);
    },
    trySubscribe(client: SseClient, clientKey?: string): SseSubscribeResult {
      if (clients.size >= maxClientsGlobal) {
        return { ok: false, reason: 'global_limit' };
      }
      if (clientKey !== undefined && (ipCounts.get(clientKey) ?? 0) >= maxClientsPerIp) {
        return { ok: false, reason: 'ip_limit' };
      }
      return { ok: true, unsubscribe: registerClient(client, clientKey) };
    },
    broadcast(event: SseEventPayload): void {
      if (clients.size === 0) return;
      const frame = formatSseMessage(event);
      for (const client of clients) {
        try {
          client.send(frame);
        } catch {
          removeClient(client);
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
      clientKeys.clear();
      ipCounts.clear();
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
