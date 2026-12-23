import { MAX_LETTERS_PER_DEVICE, MAX_PER_DEVICE, type VisitorMeResponse } from '@anson-tree/shared';
import { Hono } from 'hono';
import type { ServerConfig } from '../config.js';
import { verifyQuizToken } from '../domain/crypto.js';
import { readQuizCookie, resolveVisitor } from '../http/visitor-cookie.js';
import type { AppStore } from '../infra/store.js';

export interface MeRouteDeps {
  readonly store: AppStore;
  readonly config: ServerConfig;
  readonly now: () => number;
}

export function createMeRoute({ store, config, now }: MeRouteDeps): Hono {
  const router = new Hono();

  router.get('/api/me', (c) => {
    c.header('Cache-Control', 'no-store');
    const { deviceHash } = resolveVisitor(c, store, config);
    const quiz = store.settings.getQuizConfig();
    const quizToken = readQuizCookie(c);
    const tier = verifyQuizToken(
      store.settings.getQuizSecret(),
      quizToken,
      deviceHash,
      quiz.questions.length,
      quiz.passScore,
      now(),
    );
    const usedOrnaments = store.ornaments.countByDeviceHash(deviceHash);
    const usedLetters = store.letters.countByDeviceHash(deviceHash);

    const remainingOrnaments = Math.max(0, MAX_PER_DEVICE - usedOrnaments);
    const remainingLetters = Math.max(0, MAX_LETTERS_PER_DEVICE - usedLetters);

    const payload: VisitorMeResponse = {
      canDecorate: tier !== null && remainingOrnaments > 0,
      maxTier: tier,
      remainingQuota: {
        ornaments: remainingOrnaments,
        letters: remainingLetters,
      },
    };
    return c.json(payload, 200);
  });

  return router;
}
