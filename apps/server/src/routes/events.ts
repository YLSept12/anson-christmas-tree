import { Hono } from 'hono';
import type { SseHub } from '../infra/sse.js';

export function createEventsRoute(sseHub: SseHub): Hono {
  const router = new Hono();
  const encoder = new TextEncoder();

  router.get('/api/events', (c) => {
    let cleanup = () => {};

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let closed = false;
        const safeClose = () => {
          if (closed) return;
          closed = true;
          try {
            controller.close();
          } catch {
            // Stream already closed or aborted.
          }
        };

        const unsubscribe = sseHub.subscribe({
          send(chunk: string) {
            if (closed) return;
            controller.enqueue(encoder.encode(chunk));
          },
          close() {
            unsubscribe();
            safeClose();
          },
        });

        cleanup = () => {
          unsubscribe();
          safeClose();
        };

        c.req.raw.signal.addEventListener('abort', cleanup, { once: true });
        controller.enqueue(encoder.encode(': connected\n\n'));
      },
      cancel() {
        c.req.raw.signal.removeEventListener('abort', cleanup);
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
