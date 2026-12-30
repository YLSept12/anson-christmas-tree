import {
  MAX_LETTERS_PER_DEVICE,
  MAX_PER_DEVICE,
  type VisitorMeResponse,
  getFestivalClockState,
  parseSimTimeParam,
} from '@anson-tree/shared';
import { Hono } from 'hono';
import type { ServerConfig } from '../config.js';
import { verifyQuizToken } from '../domain/crypto.js';
import { resolveVisitorAnnualGingerbreads, toVisitorVoiceCapsuleState } from '../domain/views.js';
import { isAdminAuthenticated } from '../http/admin-session.js';
import { readQuizCookie, resolveVisitor } from '../http/visitor-cookie.js';
import type { AdminStore } from '../infra/admin-store.js';
import type { AppStore } from '../infra/store.js';

export interface MeRouteDeps {
  readonly store: AppStore;
  readonly adminStore: AdminStore;
  readonly config: ServerConfig;
  readonly now: () => number;
}

export function createMeRoute({ store, adminStore, config, now }: MeRouteDeps): Hono {
  const router = new Hono();

  router.get('/api/me', (c) => {
    c.header('Cache-Control', 'no-store');
    const nowMs = now();
    const { deviceHash } = resolveVisitor(c, store, config);
    const quiz = store.settings.getQuizConfig();
    const quizToken = readQuizCookie(c);
    const tier = verifyQuizToken(
      store.settings.getQuizSecret(),
      quizToken,
      deviceHash,
      quiz.questions.length,
      quiz.passScore,
      nowMs,
    );
    const usedOrnaments = store.ornaments.countByDeviceHash(deviceHash);
    const usedLetters = store.letters.countByDeviceHash(deviceHash);
    const isAdmin = isAdminAuthenticated(c, adminStore, nowMs);
    const allowSimTime = !config.isProduction || isAdmin || config.allowSimTime;

    const clock = getFestivalClockState(nowMs);
    const previewSimRaw = allowSimTime
      ? (c.req.query('simTime') ?? c.req.header('x-preview-sim-time') ?? null)
      : null;
    const previewSimMs = previewSimRaw ? parseSimTimeParam(previewSimRaw) : null;
    const gingerbreadClock =
      allowSimTime && previewSimMs !== null ? getFestivalClockState(previewSimMs) : clock;
    const annualGingerbreads = resolveVisitorAnnualGingerbreads(
      store.annualGingerbread.list(),
      gingerbreadClock,
    );

    const claim = store.holidayGifts.findByDeviceAndYear(deviceHash, clock.year);
    const activeVoice = store.voiceCapsule.getActive();
    const voiceCapsule = toVisitorVoiceCapsuleState(activeVoice, {
      visitorLetterCount: usedLetters,
      isHolidayWindow: clock.isHolidayWindow,
    });

    const remainingOrnaments = Math.max(0, MAX_PER_DEVICE - usedOrnaments);
    const remainingLetters = Math.max(0, MAX_LETTERS_PER_DEVICE - usedLetters);

    const payload: VisitorMeResponse = {
      canDecorate: tier !== null && remainingOrnaments > 0,
      maxTier: tier,
      remainingQuota: {
        ornaments: remainingOrnaments,
        letters: remainingLetters,
      },
      serverNowMs: nowMs,
      isAdmin,
      allowSimTime,
      holiday: {
        phase: clock.phase,
        year: clock.year,
        annualGiftAvailable: clock.phase === 'christmas_day',
        annualGiftClaimed: Boolean(claim),
        claimedRewardId: claim?.rewardId ?? null,
      },
      voiceCapsule,
      annualGingerbread: annualGingerbreads.current,
      annualGingerbreadArchive: annualGingerbreads.archive,
    };
    return c.json(payload, 200);
  });

  return router;
}
