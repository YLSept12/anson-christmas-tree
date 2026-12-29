import crypto from 'node:crypto';
import {
  type AnnualGiftClaimResponse,
  ERROR_CODES,
  MAX_JSON_BODY_BYTES,
  annualGiftClaimRequestSchema,
  getFestivalClockState,
  pickAnnualGiftReward,
} from '@anson-tree/shared';
import { Hono } from 'hono';
import type { ServerConfig } from '../config.js';
import { isAdminAuthenticated } from '../http/admin-session.js';
import { readJsonBodyLimited } from '../http/body.js';
import { getClientIp } from '../http/client-ip.js';
import { csrfGuard } from '../http/csrf.js';
import { resolveVisitor } from '../http/visitor-cookie.js';
import type { AdminStore } from '../infra/admin-store.js';
import type { RateLimiter } from '../infra/limiter.js';
import type { AppStore } from '../infra/store.js';

export interface HolidayRouteDeps {
  readonly store: AppStore;
  readonly adminStore: AdminStore;
  readonly config: ServerConfig;
  readonly postLimiter: RateLimiter;
  readonly now: () => number;
}

export function createHolidayRoute({
  store,
  adminStore,
  config,
  postLimiter,
  now,
}: HolidayRouteDeps): Hono {
  const router = new Hono();

  router.post('/api/holiday/gift/claim', csrfGuard(config), async (c) => {
    c.header('Cache-Control', 'no-store');
    if (postLimiter.isLimited(getClientIp(c, config))) {
      return c.json({ error: '太快啦，稍等一会儿再拆吧。', code: ERROR_CODES.RATE_LIMITED }, 429);
    }

    const rawBody = await readJsonBodyLimited(c, MAX_JSON_BODY_BYTES);
    if (!rawBody.ok) {
      return c.json(
        {
          error: rawBody.error,
          code: rawBody.status === 413 ? ERROR_CODES.PAYLOAD_TOO_LARGE : ERROR_CODES.BAD_REQUEST,
        },
        rawBody.status,
      );
    }

    const parsed = annualGiftClaimRequestSchema.safeParse(rawBody.data);
    if (!parsed.success) {
      return c.json({ error: '请求格式不对。', code: ERROR_CODES.VALIDATION_ERROR }, 400);
    }

    const nowMs = now();
    const { deviceHash } = resolveVisitor(c, store, config);
    const clock = getFestivalClockState(nowMs);
    const isAdmin = isAdminAuthenticated(c, adminStore, nowMs);
    const canPreview = !config.isProduction || isAdmin || config.allowSimTime;

    // Preview mode is strictly restricted to non-production, authenticated admins,
    // or explicit ALLOW_SIM_TIME test environments, and never writes to the database.
    if (parsed.data.preview === true && canPreview) {
      const reward = pickAnnualGiftReward();
      const payload: AnnualGiftClaimResponse = {
        ok: true,
        preview: true,
        year: clock.year,
        rewardId: reward.id,
        title: reward.title,
        text: reward.text,
        effect: reward.effect,
        claimedAt: new Date(nowMs).toISOString(),
      };
      return c.json(payload, 200);
    }

    // Authoritative server-side date gate (Asia/Shanghai 12/25 only).
    if (clock.phase !== 'christmas_day') {
      return c.json(
        {
          code: ERROR_CODES.HOLIDAY_NOT_ACTIVE,
          error: '年度限定礼盒仅在每年 12 月 25 日圣诞当天开放。',
        },
        403,
      );
    }

    const reward = pickAnnualGiftReward();
    const claimedAt = new Date(nowMs).toISOString();
    const result = store.holidayGifts.claimOnce({
      id: crypto.randomUUID(),
      deviceHash,
      year: clock.year,
      rewardId: reward.id,
      claimedAt,
    });

    if (!result.ok) {
      return c.json(
        {
          code: ERROR_CODES.ALREADY_CLAIMED,
          error: '今年已经拆过圣诞限定礼盒啦。',
          year: result.existing.year,
          rewardId: result.existing.rewardId,
        },
        409,
      );
    }

    const payload: AnnualGiftClaimResponse = {
      ok: true,
      preview: false,
      year: result.claim.year,
      rewardId: reward.id,
      title: reward.title,
      text: reward.text,
      effect: reward.effect,
      claimedAt: result.claim.claimedAt,
    };
    return c.json(payload, 200);
  });

  return router;
}
