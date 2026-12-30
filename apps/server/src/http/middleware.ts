import { type ApiErrorResponse, ERROR_CODES } from '@anson-tree/shared';
import type { Context, MiddlewareHandler } from 'hono';

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self'",
  "connect-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

export const ADMIN_PERMISSIONS_POLICY = 'geolocation=(), microphone=(self), camera=()';

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
};

function isAdminPagePath(reqPath: string): boolean {
  return reqPath === '/admin' || reqPath === '/admin/' || reqPath === '/admin.html';
}

export function securityHeaders(): MiddlewareHandler {
  return async (c, next) => {
    await next();
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      c.header(name, value);
    }
    if (isAdminPagePath(c.req.path)) {
      c.header('Permissions-Policy', ADMIN_PERMISSIONS_POLICY);
    }
  };
}

export function createErrorHandler(isProduction: boolean) {
  return (err: Error, c: Context) => {
    const payload: ApiErrorResponse = {
      error: isProduction ? 'Internal Server Error' : err.message || 'Internal Server Error',
      code: ERROR_CODES.INTERNAL_ERROR,
    };
    if (!isProduction) {
      console.error('[server error]', err);
    } else {
      console.error('[server error]', err.name);
    }
    return c.json(payload, 500);
  };
}

export function notFoundHandler(c: Context) {
  const payload: ApiErrorResponse = {
    error: 'Not Found',
    code: ERROR_CODES.NOT_FOUND,
  };
  return c.json(payload, 404);
}
