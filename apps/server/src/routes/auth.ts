import {
  type AdminSetupBeginResponse,
  type AdminSetupCompleteResponse,
  type AuthStatusResponse,
  ERROR_CODES,
  MAX_JSON_BODY_BYTES,
  adminLoginRequestSchema,
  adminSetupCompleteRequestSchema,
} from '@anson-tree/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import type { ServerConfig } from '../config.js';
import { hashAdminPassword, verifyAdminPassword } from '../domain/password.js';
import { generateRecoveryCodes, hashRecoveryCode } from '../domain/recovery.js';
import {
  DEFAULT_TOTP_ACCOUNT,
  DEFAULT_TOTP_ISSUER,
  buildOtpAuthUri,
  generateTotpSecret,
  verifyTotpCode,
} from '../domain/totp.js';
import {
  clearAdminSessionCookie,
  isAdminAuthenticated,
  issueAdminSession,
  readAdminSessionToken,
  requireAdmin,
} from '../http/admin-session.js';
import { readJsonBodyLimited } from '../http/body.js';
import { getClientIp } from '../http/client-ip.js';
import { csrfGuard } from '../http/csrf.js';
import type { AdminStore } from '../infra/admin-store.js';
import type { ChallengeStore } from '../infra/challenges.js';
import type { RateLimiter } from '../infra/limiter.js';
import type { WebAuthnService } from '../infra/webauthn.js';

export interface AuthRouteDeps {
  readonly adminStore: AdminStore;
  readonly config: ServerConfig;
  readonly challengeStore: ChallengeStore;
  readonly loginLimiter: RateLimiter;
  readonly webAuthn: WebAuthnService;
  readonly now: () => number;
}

const passkeyRegisterVerifySchema = z
  .object({
    challengeId: z.string().min(1),
    label: z.string().trim().max(48).optional(),
    response: z.unknown(),
  })
  .strict();

const passkeyLoginVerifySchema = z
  .object({
    challengeId: z.string().min(1),
    response: z.unknown(),
  })
  .strict();

export function createAuthRoute(deps: AuthRouteDeps): Hono {
  const { adminStore, config, challengeStore, loginLimiter, webAuthn, now } = deps;
  const router = new Hono();
  const guard = requireAdmin(adminStore, now);

  router.use('/api/auth/*', csrfGuard(config));

  router.get('/api/auth/status', (c) => {
    c.header('Cache-Control', 'no-store');
    const creds = adminStore.getCredentials();
    const initialized = Boolean(creds?.initialized);
    const payload: AuthStatusResponse = {
      initialized,
      authenticated: isAdminAuthenticated(c, adminStore, now()),
      passkeyCount: adminStore.countPasskeys(),
      hasTotp: Boolean(initialized && creds?.totpSecret),
    };
    return c.json(payload, 200);
  });

  router.post('/api/auth/setup/begin', (c) => {
    c.header('Cache-Control', 'no-store');
    const creds = adminStore.getCredentials();
    if (creds?.initialized) {
      return c.json({ error: '管理员已完成初始化。', code: ERROR_CODES.CONFLICT }, 409);
    }

    const totpSecret = generateTotpSecret();
    const setupToken = challengeStore.issue('setup', { totpSecret });
    const issuer = config.rpName || DEFAULT_TOTP_ISSUER;
    const accountName = DEFAULT_TOTP_ACCOUNT;
    const payload: AdminSetupBeginResponse = {
      setupToken,
      totpSecret,
      otpauthUri: buildOtpAuthUri({ secret: totpSecret, issuer, accountName }),
      issuer,
      accountName,
    };
    return c.json(payload, 200);
  });

  router.post('/api/auth/setup/complete', async (c) => {
    c.header('Cache-Control', 'no-store');
    const creds = adminStore.getCredentials();
    if (creds?.initialized) {
      return c.json({ error: '管理员已完成初始化。', code: ERROR_CODES.CONFLICT }, 409);
    }

    const ip = getClientIp(c, config);
    if (loginLimiter.isBlocked(ip)) {
      return c.json(
        { error: '验证失败次数过多，请稍后再试。', code: ERROR_CODES.RATE_LIMITED },
        429,
      );
    }

    const raw = await readJsonBodyLimited(c, MAX_JSON_BODY_BYTES);
    if (!raw.ok) {
      return c.json(
        {
          error: raw.error,
          code: raw.status === 413 ? ERROR_CODES.PAYLOAD_TOO_LARGE : ERROR_CODES.BAD_REQUEST,
        },
        raw.status,
      );
    }

    const parsed = adminSetupCompleteRequestSchema.safeParse(raw.data);
    if (!parsed.success) {
      return c.json(
        {
          error: '请提供有效的 setupToken、至少 10 位密码与 6 位验证码。',
          code: ERROR_CODES.VALIDATION_ERROR,
        },
        400,
      );
    }

    const pending = challengeStore.peek<{ totpSecret: string }>('setup', parsed.data.setupToken);
    if (!pending) {
      return c.json(
        { error: '初始化会话已过期或无效，请重新开始。', code: ERROR_CODES.BAD_REQUEST },
        400,
      );
    }

    const nowMs = now();
    const totpCheck = verifyTotpCode(pending.totpSecret, parsed.data.totpCode, {
      nowMs,
      window: 1,
    });
    if (!totpCheck.valid) {
      loginLimiter.isLimited(ip);
      return c.json({ error: '6 位动态验证码不正确。', code: ERROR_CODES.BAD_REQUEST }, 400);
    }

    const consumed = challengeStore.consume<{ totpSecret: string }>(
      'setup',
      parsed.data.setupToken,
    );
    if (!consumed) {
      return c.json(
        { error: '初始化会话已过期或无效，请重新开始。', code: ERROR_CODES.BAD_REQUEST },
        400,
      );
    }

    if (adminStore.getCredentials()?.initialized) {
      return c.json({ error: '管理员已完成初始化。', code: ERROR_CODES.CONFLICT }, 409);
    }

    const recoveryCodes = generateRecoveryCodes();
    const recoveryCodeHashes = recoveryCodes.map(hashRecoveryCode);
    const passwordHash = hashAdminPassword(parsed.data.password);

    adminStore.completeSetup({
      passwordHash,
      totpSecret: consumed.totpSecret,
      totpLastStep: totpCheck.step,
      recoveryCodeHashes,
      nowIso: new Date(nowMs).toISOString(),
    });

    loginLimiter.clear(ip);
    issueAdminSession(c, adminStore, config, nowMs);
    const payload: AdminSetupCompleteResponse = { ok: true, recoveryCodes };
    return c.json(payload, 201);
  });

  router.post('/api/auth/login', async (c) => {
    c.header('Cache-Control', 'no-store');
    const creds = adminStore.getCredentials();
    if (!creds?.initialized || !creds.passwordHash) {
      return c.json({ error: '管理员尚未完成初始化。', code: ERROR_CODES.CONFLICT }, 409);
    }

    const ip = getClientIp(c, config);
    if (loginLimiter.isBlocked(ip)) {
      return c.json(
        { error: '登录失败次数过多，请稍后再试。', code: ERROR_CODES.RATE_LIMITED },
        429,
      );
    }

    const raw = await readJsonBodyLimited(c, MAX_JSON_BODY_BYTES);
    if (!raw.ok) {
      return c.json(
        {
          error: raw.error,
          code: raw.status === 413 ? ERROR_CODES.PAYLOAD_TOO_LARGE : ERROR_CODES.BAD_REQUEST,
        },
        raw.status,
      );
    }

    const parsed = adminLoginRequestSchema.safeParse(raw.data);
    if (!parsed.success) {
      loginLimiter.isLimited(ip);
      return c.json({ error: '认证信息不正确。', code: ERROR_CODES.UNAUTHORIZED }, 401);
    }

    const passwordOk = verifyAdminPassword(parsed.data.password, creds.passwordHash);
    if (!passwordOk) {
      loginLimiter.isLimited(ip);
      return c.json({ error: '认证信息不正确。', code: ERROR_CODES.UNAUTHORIZED }, 401);
    }

    const nowMs = now();
    const nowIso = new Date(nowMs).toISOString();

    if (parsed.data.totpCode) {
      const totpCheck = verifyTotpCode(creds.totpSecret, parsed.data.totpCode, {
        nowMs,
        window: 1,
        lastUsedStep: creds.totpLastStep,
      });
      if (!totpCheck.valid) {
        loginLimiter.isLimited(ip);
        return c.json({ error: '认证信息不正确。', code: ERROR_CODES.UNAUTHORIZED }, 401);
      }
      adminStore.updateTotpLastStep(totpCheck.step, nowIso);
    } else if (parsed.data.recoveryCode) {
      const consumed = adminStore.consumeRecoveryCode(
        hashRecoveryCode(parsed.data.recoveryCode),
        nowIso,
      );
      if (!consumed) {
        loginLimiter.isLimited(ip);
        return c.json({ error: '认证信息不正确。', code: ERROR_CODES.UNAUTHORIZED }, 401);
      }
    }

    loginLimiter.clear(ip);
    issueAdminSession(c, adminStore, config, nowMs);
    return c.json({ ok: true, remainingRecoveryCodes: adminStore.countUnusedRecoveryCodes() }, 200);
  });

  router.post('/api/auth/logout', (c) => {
    c.header('Cache-Control', 'no-store');
    const token = readAdminSessionToken(c);
    if (token) {
      adminStore.deleteSession(token);
    }
    clearAdminSessionCookie(c, config);
    return c.json({ ok: true }, 200);
  });

  router.get('/api/auth/passkeys', guard, (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ passkeys: adminStore.listPasskeyInfos() }, 200);
  });

  router.delete('/api/auth/passkeys/:id', guard, (c) => {
    c.header('Cache-Control', 'no-store');
    let id: string;
    try {
      id = decodeURIComponent(c.req.param('id') ?? '');
    } catch {
      return c.json({ error: 'Invalid passkey id', code: ERROR_CODES.BAD_REQUEST }, 400);
    }
    if (!id || !adminStore.deletePasskey(id)) {
      return c.json({ error: '未找到该通行密钥。', code: ERROR_CODES.NOT_FOUND }, 404);
    }
    return c.json({ ok: true }, 200);
  });

  router.post('/api/auth/passkey/register/options', guard, async (c) => {
    c.header('Cache-Control', 'no-store');
    const existingCredentials = adminStore.listPasskeys();
    const options = await webAuthn.createRegistrationOptions({
      rpName: config.rpName,
      rpID: config.rpId,
      existingCredentials,
    });
    const challengeId = challengeStore.issue('passkey_register', {
      challenge: options.challenge,
    });
    return c.json({ challengeId, options }, 200);
  });

  router.post('/api/auth/passkey/register/verify', guard, async (c) => {
    c.header('Cache-Control', 'no-store');
    const raw = await readJsonBodyLimited(c, MAX_JSON_BODY_BYTES);
    if (!raw.ok) {
      return c.json(
        {
          error: raw.error,
          code: raw.status === 413 ? ERROR_CODES.PAYLOAD_TOO_LARGE : ERROR_CODES.BAD_REQUEST,
        },
        raw.status,
      );
    }

    const parsed = passkeyRegisterVerifySchema.safeParse(raw.data);
    if (!parsed.success) {
      return c.json({ error: '请求格式不对。', code: ERROR_CODES.VALIDATION_ERROR }, 400);
    }

    const pending = challengeStore.consume<{ challenge: string }>(
      'passkey_register',
      parsed.data.challengeId,
    );
    if (!pending) {
      return c.json({ error: '注册挑战已过期，请重试。', code: ERROR_CODES.BAD_REQUEST }, 400);
    }

    let verified: Awaited<ReturnType<WebAuthnService['verifyRegistration']>>;
    try {
      verified = await webAuthn.verifyRegistration({
        response: parsed.data.response,
        expectedChallenge: pending.challenge,
        expectedOrigin: config.rpOrigins,
        expectedRPID: config.rpId,
      });
    } catch {
      return c.json({ error: 'Passkey 注册校验失败。', code: ERROR_CODES.BAD_REQUEST }, 400);
    }

    if (!verified.verified) {
      return c.json({ error: 'Passkey 注册校验失败。', code: ERROR_CODES.BAD_REQUEST }, 400);
    }

    if (adminStore.findPasskey(verified.credentialId)) {
      return c.json({ error: '该通行密钥已绑定。', code: ERROR_CODES.CONFLICT }, 409);
    }

    const createdAt = new Date(now()).toISOString();
    const label = parsed.data.label || null;
    adminStore.insertPasskey({
      credentialId: verified.credentialId,
      publicKey: verified.publicKeyBase64Url,
      counter: verified.counter,
      transports: verified.transports,
      label,
      createdAt,
    });

    return c.json(
      {
        ok: true,
        passkey: {
          id: verified.credentialId,
          label,
          createdAt,
          transports: [...verified.transports],
        },
      },
      201,
    );
  });

  router.post('/api/auth/passkey/login/options', async (c) => {
    c.header('Cache-Control', 'no-store');
    const creds = adminStore.getCredentials();
    if (!creds?.initialized) {
      return c.json({ error: '管理员尚未完成初始化。', code: ERROR_CODES.CONFLICT }, 409);
    }

    const passkeys = adminStore.listPasskeys();
    if (passkeys.length === 0) {
      return c.json({ error: '尚未绑定任何 Passkey。', code: ERROR_CODES.NOT_FOUND }, 404);
    }

    const options = await webAuthn.createAuthenticationOptions({
      rpID: config.rpId,
      allowCredentials: passkeys,
    });
    const challengeId = challengeStore.issue('passkey_login', {
      challenge: options.challenge,
    });
    return c.json({ challengeId, options }, 200);
  });

  router.post('/api/auth/passkey/login/verify', async (c) => {
    c.header('Cache-Control', 'no-store');
    const creds = adminStore.getCredentials();
    if (!creds?.initialized) {
      return c.json({ error: '管理员尚未完成初始化。', code: ERROR_CODES.CONFLICT }, 409);
    }

    const ip = getClientIp(c, config);
    if (loginLimiter.isBlocked(ip)) {
      return c.json(
        { error: '登录失败次数过多，请稍后再试。', code: ERROR_CODES.RATE_LIMITED },
        429,
      );
    }

    const raw = await readJsonBodyLimited(c, MAX_JSON_BODY_BYTES);
    if (!raw.ok) {
      return c.json(
        {
          error: raw.error,
          code: raw.status === 413 ? ERROR_CODES.PAYLOAD_TOO_LARGE : ERROR_CODES.BAD_REQUEST,
        },
        raw.status,
      );
    }

    const parsed = passkeyLoginVerifySchema.safeParse(raw.data);
    if (!parsed.success) {
      loginLimiter.isLimited(ip);
      return c.json({ error: '请求格式不对。', code: ERROR_CODES.BAD_REQUEST }, 400);
    }

    const pending = challengeStore.consume<{ challenge: string }>(
      'passkey_login',
      parsed.data.challengeId,
    );
    if (!pending) {
      loginLimiter.isLimited(ip);
      return c.json({ error: '登录挑战已过期或无效。', code: ERROR_CODES.UNAUTHORIZED }, 401);
    }

    const credId =
      parsed.data.response &&
      typeof parsed.data.response === 'object' &&
      'id' in parsed.data.response &&
      typeof (parsed.data.response as { id?: unknown }).id === 'string'
        ? (parsed.data.response as { id: string }).id
        : '';

    const passkey = credId ? adminStore.findPasskey(credId) : null;
    if (!passkey) {
      loginLimiter.isLimited(ip);
      return c.json({ error: '通行密钥验证失败。', code: ERROR_CODES.UNAUTHORIZED }, 401);
    }

    let verified: Awaited<ReturnType<WebAuthnService['verifyAuthentication']>>;
    try {
      verified = await webAuthn.verifyAuthentication({
        response: parsed.data.response,
        expectedChallenge: pending.challenge,
        expectedOrigin: config.rpOrigins,
        expectedRPID: config.rpId,
        passkey,
      });
    } catch {
      loginLimiter.isLimited(ip);
      return c.json({ error: '通行密钥验证失败。', code: ERROR_CODES.UNAUTHORIZED }, 401);
    }

    if (!verified.verified) {
      loginLimiter.isLimited(ip);
      return c.json({ error: '通行密钥验证失败。', code: ERROR_CODES.UNAUTHORIZED }, 401);
    }

    if (
      (passkey.counter > 0 || verified.newCounter > 0) &&
      verified.newCounter <= passkey.counter
    ) {
      loginLimiter.isLimited(ip);
      return c.json({ error: '通行密钥计数器异常。', code: ERROR_CODES.UNAUTHORIZED }, 401);
    }

    adminStore.updatePasskeyCounter(passkey.credentialId, verified.newCounter);
    loginLimiter.clear(ip);
    issueAdminSession(c, adminStore, config, now());
    return c.json({ ok: true }, 200);
  });

  return router;
}
