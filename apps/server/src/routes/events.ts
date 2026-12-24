import { ERROR_CODES } from '@anson-tree/shared';
import { Hono } from 'hono';
import type { ServerConfig } from '../config.js';
import { getClientIp } from '../http/client-ip.js';
import type { SseHub } from '../infra/sse.js';

export interface EventsRouteDeps {
  readonly sseHub: SseHub;
  readonly config: ServerConfig;
}

export function createEventsRoute({ sseHub, config }: EventsRouteDeps): Hono {
  const router = new Hono();
  const encoder = new TextEncoder();

  router.get('/api/events', (c) => {
    const ip = getClientIp(c, config);
    let closed = false;
    let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null;
    let unsubscribe = () => {};

    const safeClose = () => {
      if (closed) return;
      closed = true;
      try {
        controllerRef?.close();
      } catch {
        // Stream already closed or aborted.
      }
    };

    const cleanup = () => {
      c.req.raw.signal.removeEventListener('abort', cleanup);
      unsubscribe();
      safeClose();
    };

    const subscription = sseHub.trySubscribe(
      {
        send(chunk: string) {
          if (closed || !controllerRef) return;
          controllerRef.enqueue(encoder.encode(chunk));
        },
        close() {
          cleanup();
        },
      },
      ip,
    );

    if (!subscription.ok) {
      c.header('Cache-Control', 'no-store');
      return c.json(
        {
          error: '实时连接数已达上限，请稍后重试。',
          code: ERROR_CODES.RATE_LIMITED,
        },
        429,
      );
    }

    unsubscribe = subscription.unsubscribe;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controllerRef = controller;
        if (closed) {
          try {
            controller.close();
          } catch {
            // Stream already closed.
          }
          return;
        }
        if (c.req.raw.signal.aborted) {
          cleanup();
          return;
        }
        c.req.raw.signal.addEventListener('abort', cleanup, { once: true });
        try {
          controller.enqueue(encoder.encode(': connected\n\n'));
        } catch {
          cleanup();
        }
      },
      cancel() {
        cleanup();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
      },
    });
  });

  return router;
}
