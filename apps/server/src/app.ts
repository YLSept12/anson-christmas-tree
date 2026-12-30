import { Hono } from 'hono';
import type { ServerConfig } from './config.js';
import { createErrorHandler, notFoundHandler, securityHeaders } from './http/middleware.js';
import { type AdminStore, createAdminStore } from './infra/admin-store.js';
import { type ChallengeStore, createChallengeStore } from './infra/challenges.js';
import type { DatabaseHandle } from './infra/db.js';
import { type RateLimiter, createRateLimiter } from './infra/limiter.js';
import { type PhotoStorage, createPhotoStorage } from './infra/photos.js';
import {
  DEFAULT_SSE_HEARTBEAT_MS,
  DEFAULT_SSE_MAX_CLIENTS_GLOBAL,
  DEFAULT_SSE_MAX_CLIENTS_PER_IP,
  type SseHub,
  createSseHub,
} from './infra/sse.js';
import { type AppStore, createAppStore } from './infra/store.js';
import { type VoiceStorage, createVoiceStorage } from './infra/voices.js';
import { type WebAuthnService, createSimpleWebAuthnService } from './infra/webauthn.js';
import { createAdminRoute } from './routes/admin.js';
import { createAuthRoute } from './routes/auth.js';
import { createCabinRoute } from './routes/cabin.js';
import { createEventsRoute } from './routes/events.js';
import { createGingerbreadRoute } from './routes/gingerbread.js';
import { createHealthRoute } from './routes/health.js';
import { createHolidayRoute } from './routes/holiday.js';
import { createLettersRoute } from './routes/letters.js';
import { createMeRoute } from './routes/me.js';
import { createOrnamentsRoute } from './routes/ornaments.js';
import { createPhotosRoute } from './routes/photos.js';
import { createQuizRoute } from './routes/quiz.js';
import { createStaticRoute } from './routes/static.js';
import { createVoiceRoute } from './routes/voice.js';

const IP_WINDOW_MS = 60 * 1000;
const IP_MAX_POSTS = 10;
const QUIZ_WINDOW_MS = 60 * 60 * 1000;
const QUIZ_MAX_SUBMITS = 10;
const CABIN_WINDOW_MS = 60 * 60 * 1000;
const CABIN_MAX_ATTEMPTS = 10;
const ADMIN_LOGIN_WINDOW_MS = 15 * 60 * 1000;
const ADMIN_LOGIN_MAX_FAILURES = 5;

export interface AppDependencies {
  readonly db: DatabaseHandle;
  readonly config: ServerConfig;
  readonly store?: AppStore;
  readonly adminStore?: AdminStore;
  readonly challengeStore?: ChallengeStore;
  readonly webAuthn?: WebAuthnService;
  readonly photoStorage?: PhotoStorage;
  readonly voiceStorage?: VoiceStorage;
  readonly sseHub?: SseHub;
  readonly postLimiter?: RateLimiter;
  readonly quizLimiter?: RateLimiter;
  readonly cabinLimiter?: RateLimiter;
  readonly loginLimiter?: RateLimiter;
  readonly now?: () => number;
}

export function createApp(deps: AppDependencies): Hono {
  const now = deps.now ?? (() => Date.now());
  const store = deps.store ?? createAppStore(deps.db, deps.config);
  const adminStore = deps.adminStore ?? createAdminStore(deps.db);
  if (deps.db.ping()) {
    store.ensureSeeded();
  }

  const challengeStore = deps.challengeStore ?? createChallengeStore(now);
  const webAuthn = deps.webAuthn ?? createSimpleWebAuthnService();
  const photoStorage = deps.photoStorage ?? createPhotoStorage(deps.config.photosDir);
  const voiceStorage = deps.voiceStorage ?? createVoiceStorage(deps.config.voicesDir);
  const sseHub =
    deps.sseHub ??
    createSseHub({
      heartbeatMs: DEFAULT_SSE_HEARTBEAT_MS,
      maxClientsPerIp: DEFAULT_SSE_MAX_CLIENTS_PER_IP,
      maxClientsGlobal: DEFAULT_SSE_MAX_CLIENTS_GLOBAL,
    });
  const postLimiter =
    deps.postLimiter ?? createRateLimiter({ windowMs: IP_WINDOW_MS, max: IP_MAX_POSTS, now });
  const quizLimiter =
    deps.quizLimiter ?? createRateLimiter({ windowMs: QUIZ_WINDOW_MS, max: QUIZ_MAX_SUBMITS, now });
  const cabinLimiter =
    deps.cabinLimiter ??
    createRateLimiter({ windowMs: CABIN_WINDOW_MS, max: CABIN_MAX_ATTEMPTS, now });
  const loginLimiter =
    deps.loginLimiter ??
    createRateLimiter({
      windowMs: ADMIN_LOGIN_WINDOW_MS,
      max: ADMIN_LOGIN_MAX_FAILURES,
      now,
    });

  const app = new Hono();

  app.use('*', securityHeaders());
  app.onError(createErrorHandler(deps.config.isProduction));
  app.notFound(notFoundHandler);

  app.route('/', createHealthRoute(deps.db, store));
  app.route('/', createMeRoute({ store, adminStore, config: deps.config, now }));
  app.route('/', createHolidayRoute({ store, adminStore, config: deps.config, postLimiter, now }));
  app.route('/', createQuizRoute({ store, config: deps.config, quizLimiter, now }));
  app.route(
    '/',
    createOrnamentsRoute({ store, config: deps.config, photoStorage, sseHub, postLimiter, now }),
  );
  app.route('/', createPhotosRoute(photoStorage));
  app.route('/', createLettersRoute({ store, config: deps.config, sseHub, postLimiter, now }));
  app.route('/', createCabinRoute({ store, config: deps.config, cabinLimiter }));
  app.route('/', createEventsRoute({ sseHub, config: deps.config }));
  app.route(
    '/',
    createAuthRoute({
      adminStore,
      config: deps.config,
      challengeStore,
      loginLimiter,
      webAuthn,
      now,
    }),
  );
  app.route(
    '/',
    createAdminRoute({ store, adminStore, config: deps.config, photoStorage, sseHub, now }),
  );
  app.route(
    '/',
    createVoiceRoute({ store, adminStore, config: deps.config, voiceStorage, sseHub, now }),
  );
  app.route('/', createGingerbreadRoute({ store, adminStore, config: deps.config, sseHub, now }));
  app.route('/', createStaticRoute(deps.config.webDistDir));

  return app;
}
