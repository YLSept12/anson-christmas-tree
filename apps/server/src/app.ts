import { Hono } from 'hono';
import type { ServerConfig } from './config.js';
import { createErrorHandler, notFoundHandler, securityHeaders } from './http/middleware.js';
import type { DatabaseHandle } from './infra/db.js';
import { type RateLimiter, createRateLimiter } from './infra/limiter.js';
import { type PhotoStorage, createPhotoStorage } from './infra/photos.js';
import { DEFAULT_SSE_HEARTBEAT_MS, type SseHub, createSseHub } from './infra/sse.js';
import { type AppStore, createAppStore } from './infra/store.js';
import { createCabinRoute } from './routes/cabin.js';
import { createEventsRoute } from './routes/events.js';
import { createHealthRoute } from './routes/health.js';
import { createLettersRoute } from './routes/letters.js';
import { createMeRoute } from './routes/me.js';
import { createOrnamentsRoute } from './routes/ornaments.js';
import { createPhotosRoute } from './routes/photos.js';
import { createQuizRoute } from './routes/quiz.js';

const IP_WINDOW_MS = 60 * 1000;
const IP_MAX_POSTS = 10;
const QUIZ_WINDOW_MS = 60 * 60 * 1000;
const QUIZ_MAX_SUBMITS = 10;
const CABIN_WINDOW_MS = 60 * 60 * 1000;
const CABIN_MAX_ATTEMPTS = 10;

export interface AppDependencies {
  readonly db: DatabaseHandle;
  readonly config: ServerConfig;
  readonly store?: AppStore;
  readonly photoStorage?: PhotoStorage;
  readonly sseHub?: SseHub;
  readonly postLimiter?: RateLimiter;
  readonly quizLimiter?: RateLimiter;
  readonly cabinLimiter?: RateLimiter;
  readonly now?: () => number;
}

export function createApp(deps: AppDependencies): Hono {
  const now = deps.now ?? (() => Date.now());
  const store = deps.store ?? createAppStore(deps.db, deps.config);
  if (deps.db.ping()) {
    store.ensureSeeded();
  }

  const photoStorage = deps.photoStorage ?? createPhotoStorage(deps.config.photosDir);
  const sseHub = deps.sseHub ?? createSseHub(DEFAULT_SSE_HEARTBEAT_MS);
  const postLimiter =
    deps.postLimiter ?? createRateLimiter({ windowMs: IP_WINDOW_MS, max: IP_MAX_POSTS, now });
  const quizLimiter =
    deps.quizLimiter ?? createRateLimiter({ windowMs: QUIZ_WINDOW_MS, max: QUIZ_MAX_SUBMITS, now });
  const cabinLimiter =
    deps.cabinLimiter ??
    createRateLimiter({ windowMs: CABIN_WINDOW_MS, max: CABIN_MAX_ATTEMPTS, now });

  const app = new Hono();

  app.use('*', securityHeaders());
  app.onError(createErrorHandler(deps.config.isProduction));
  app.notFound(notFoundHandler);

  app.route('/', createHealthRoute(deps.db, store));
  app.route('/', createMeRoute({ store, config: deps.config, now }));
  app.route('/', createQuizRoute({ store, config: deps.config, quizLimiter, now }));
  app.route(
    '/',
    createOrnamentsRoute({ store, config: deps.config, photoStorage, sseHub, postLimiter, now }),
  );
  app.route('/', createPhotosRoute(photoStorage));
  app.route('/', createLettersRoute({ store, config: deps.config, sseHub, postLimiter, now }));
  app.route('/', createCabinRoute({ store, config: deps.config, cabinLimiter }));
  app.route('/', createEventsRoute(sseHub));

  return app;
}
