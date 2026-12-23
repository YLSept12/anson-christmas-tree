import type { Context } from 'hono';
import type { ServerConfig } from '../config.js';

interface NodeIncomingEnv {
  incoming?: {
    socket?: {
      remoteAddress?: string;
    };
  };
}

export function getClientIp(c: Context, config: ServerConfig): string {
  if (config.trustProxy) {
    const fwd = c.req.header('x-forwarded-for');
    if (fwd && fwd.trim().length > 0) {
      const first = fwd.split(',')[0]?.trim();
      if (first) return first;
    }
  }
  const env = c.env as NodeIncomingEnv | undefined;
  return env?.incoming?.socket?.remoteAddress || '127.0.0.1';
}
