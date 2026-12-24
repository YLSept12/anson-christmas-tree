import crypto from 'node:crypto';
import {
  ADMIN_SESSION_COOKIE_NAME,
  ADMIN_SESSION_MAX_AGE_SECONDS,
  ERROR_CODES,
} from '@anson-tree/shared';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { ServerConfig } from '../config.js';
import type { AdminStore } from '../infra/admin-store.js';

export function issueAdminSession(
  c: Context,
  adminStore: AdminStore,
  config: ServerConfig,
  nowMs: number,
): void {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const createdAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + ADMIN_SESSION_MAX_AGE_SECONDS * 1000).toISOString();
  const userAgent = c.req.header('user-agent')?.slice(0, 256) ?? null;

  adminStore.purgeExpiredSessions(createdAt);
  adminStore.createSession({
    rawToken,
    createdAt,
    expiresAt,
    userAgent,
  });

  setCookie(c, ADMIN_SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    path: '/',
    sameSite: 'Strict',
    maxAge: ADMIN_SESSION_MAX_AGE_SECONDS,
    secure: config.isProduction,
  });
}

export function clearAdminSessionCookie(c: Context, config: ServerConfig): void {
  deleteCookie(c, ADMIN_SESSION_COOKIE_NAME, {
    httpOnly: true,
    path: '/',
    sameSite: 'Strict',
    secure: config.isProduction,
  });
}

export function readAdminSessionToken(c: Context): string | undefined {
  return getCookie(c, ADMIN_SESSION_COOKIE_NAME);
}

export function isAdminAuthenticated(c: Context, adminStore: AdminStore, nowMs: number): boolean {
  const rawToken = readAdminSessionToken(c);
  if (!rawToken) return false;
  return adminStore.findValidSession(rawToken, new Date(nowMs).toISOString()) !== null;
}

export function requireAdmin(adminStore: AdminStore, now: () => number): MiddlewareHandler {
  return async (c, next) => {
    if (!isAdminAuthenticated(c, adminStore, now())) {
      return c.json({ error: '请先登录管理台。', code: ERROR_CODES.UNAUTHORIZED }, 401);
    }
    await next();
  };
}
