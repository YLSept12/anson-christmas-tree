import {
  ERROR_CODES,
  MAX_JSON_BODY_BYTES,
  type PublicQuizResponse,
  type QuizSubmitResponse,
  quizSubmitRequestSchema,
  tierForScore,
} from '@anson-tree/shared';
import { Hono } from 'hono';
import type { ServerConfig } from '../config.js';
import { signQuizToken } from '../domain/crypto.js';
import { shuffle } from '../domain/text.js';
import { readJsonBodyLimited } from '../http/body.js';
import { getClientIp } from '../http/client-ip.js';
import { csrfGuard } from '../http/csrf.js';
import { resolveVisitor, setQuizCookie } from '../http/visitor-cookie.js';
import type { RateLimiter } from '../infra/limiter.js';
import type { AppStore } from '../infra/store.js';

export interface QuizRouteDeps {
  readonly store: AppStore;
  readonly config: ServerConfig;
  readonly quizLimiter: RateLimiter;
  readonly now: () => number;
}

export function createQuizRoute({ store, config, quizLimiter, now }: QuizRouteDeps): Hono {
  const router = new Hono();

  router.get('/api/quiz', (c) => {
    c.header('Cache-Control', 'no-store');
    const quiz = store.settings.getQuizConfig();
    const payload: PublicQuizResponse = {
      total: quiz.questions.length,
      passScore: quiz.passScore,
      questions: quiz.questions.map((q) => ({
        id: q.id,
        text: q.text,
        options: shuffle(q.options).map((opt) => ({ id: opt.id, text: opt.text })),
      })),
    };
    return c.json(payload, 200);
  });

  router.post('/api/quiz/submit', csrfGuard(config), async (c) => {
    c.header('Cache-Control', 'no-store');
    const body = await readJsonBodyLimited(c, MAX_JSON_BODY_BYTES);
    if (!body.ok) {
      return c.json(
        {
          error: body.error,
          code: body.status === 413 ? ERROR_CODES.PAYLOAD_TOO_LARGE : ERROR_CODES.BAD_REQUEST,
        },
        body.status,
      );
    }

    const parsed = quizSubmitRequestSchema.safeParse(body.data);
    if (!parsed.success) {
      return c.json({ error: '请求格式不对。', code: ERROR_CODES.VALIDATION_ERROR }, 400);
    }

    const { deviceHash } = resolveVisitor(c, store, config);
    const rateKey = `${getClientIp(c, config)}|${deviceHash}`;
    if (quizLimiter.isLimited(rateKey)) {
      return c.json(
        { error: '答题太频繁啦，休息一会儿再来挑战。', code: ERROR_CODES.RATE_LIMITED },
        429,
      );
    }

    const quiz = store.settings.getQuizConfig();
    let score = 0;
    for (const q of quiz.questions) {
      if (parsed.data.answers[q.id] === q.answer) {
        score++;
      }
    }

    const tier = tierForScore(score, quiz.questions.length, quiz.passScore);
    const passed = score >= quiz.passScore && tier !== null;
    const response: QuizSubmitResponse = {
      score,
      total: quiz.questions.length,
      passScore: quiz.passScore,
      passed,
    };

    if (passed && tier) {
      const { token, expiresAt } = signQuizToken(
        store.settings.getQuizSecret(),
        deviceHash,
        score,
        tier.maxHeight,
        now(),
      );
      setQuizCookie(c, token, config);
      response.maxHeight = tier.maxHeight;
      response.tierLabel = tier.label;
      response.expiresAt = expiresAt;
    }

    return c.json(response, 200);
  });

  return router;
}
