import {
  DEVICE_COOKIE_MAX_AGE_SECONDS,
  DEVICE_COOKIE_NAME,
  QUIZ_COOKIE_MAX_AGE_SECONDS,
  QUIZ_COOKIE_NAME,
} from '@anson-tree/shared';
import type { Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import type { ServerConfig } from '../config.js';
import {
  generateDeviceId,
  hashDeviceId,
  signDeviceCookie,
  verifyDeviceCookie,
} from '../domain/crypto.js';
import type { AppStore } from '../infra/store.js';

export interface VisitorIdentity {
  readonly deviceHash: string;
  readonly issuedCookie: boolean;
}

export function resolveVisitor(c: Context, store: AppStore, config: ServerConfig): VisitorIdentity {
  const deviceSecret = store.settings.getDeviceSecret();
  const raw = getCookie(c, DEVICE_COOKIE_NAME);
  let deviceId = verifyDeviceCookie(deviceSecret, raw);
  let issuedCookie = false;

  if (!deviceId) {
    deviceId = generateDeviceId();
    const signed = signDeviceCookie(deviceSecret, deviceId);
    setCookie(c, DEVICE_COOKIE_NAME, signed, {
      httpOnly: true,
      path: '/',
      sameSite: 'Lax',
      maxAge: DEVICE_COOKIE_MAX_AGE_SECONDS,
      secure: config.isProduction,
    });
    issuedCookie = true;
  }

  return {
    deviceHash: hashDeviceId(deviceSecret, deviceId),
    issuedCookie,
  };
}

export function readQuizCookie(c: Context): string | undefined {
  return getCookie(c, QUIZ_COOKIE_NAME);
}

export function setQuizCookie(c: Context, token: string, config: ServerConfig): void {
  setCookie(c, QUIZ_COOKIE_NAME, token, {
    httpOnly: true,
    path: '/',
    sameSite: 'Lax',
    maxAge: QUIZ_COOKIE_MAX_AGE_SECONDS,
    secure: config.isProduction,
  });
}
