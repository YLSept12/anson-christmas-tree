import crypto from 'node:crypto';
import {
  ERROR_CODES,
  HEIGHT_MAX,
  HEIGHT_MIN,
  MAX_JSON_BODY_BYTES,
  MAX_ORNAMENT_FORM_BYTES,
  MAX_PER_DEVICE,
  MAX_TOTAL,
  ORNAMENT_COLORS,
  ORNAMENT_TYPES,
  type OrnamentColor,
  type OrnamentType,
  RADIUS_DEFAULT,
  RADIUS_MAX,
  RADIUS_MIN,
  getFestivalClockState,
} from '@anson-tree/shared';
import type { Context } from 'hono';
import { Hono } from 'hono';
import type { ServerConfig } from '../config.js';
import { verifyQuizToken } from '../domain/crypto.js';
import { validatePhotoBytes } from '../domain/photo.js';
import { parseAttribution } from '../domain/text.js';
import { computeOrnamentsEtag, toPublicOrnament } from '../domain/views.js';
import { readBodyLimited, readJsonBodyLimited } from '../http/body.js';
import { getClientIp } from '../http/client-ip.js';
import { csrfGuard } from '../http/csrf.js';
import { readQuizCookie, resolveVisitor } from '../http/visitor-cookie.js';
import type { RateLimiter } from '../infra/limiter.js';
import type { PhotoStorage } from '../infra/photos.js';
import type { SseHub } from '../infra/sse.js';
import type { AppStore } from '../infra/store.js';

export interface OrnamentsRouteDeps {
  readonly store: AppStore;
  readonly config: ServerConfig;
  readonly photoStorage: PhotoStorage;
  readonly sseHub: SseHub;
  readonly postLimiter: RateLimiter;
  readonly now: () => number;
}

interface ParsedOrnamentInput {
  type: OrnamentType | null;
  color: OrnamentColor;
  theta: number;
  height: number;
  radius: number;
  anonymous: boolean;
  name: string | undefined;
  photoBytes: Uint8Array | null;
  isMultipart: boolean;
}

function parseFiniteFormNumber(value: string | File | null, fallback?: number): number {
  if (value === null || typeof value !== 'string') {
    return fallback ?? Number.NaN;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return fallback ?? Number.NaN;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : Number.NaN;
}

async function parseOrnamentRequest(
  c: Context,
): Promise<
  | { readonly ok: true; readonly input: ParsedOrnamentInput }
  | { readonly ok: false; readonly status: 400 | 413; readonly error: string }
> {
  const contentType = (c.req.header('content-type') ?? '').toLowerCase();

  if (contentType.includes('multipart/form-data')) {
    const raw = await readBodyLimited(c, MAX_ORNAMENT_FORM_BYTES);
    if (!raw.ok) return raw;

    let form: FormData;
    try {
      const rebuilt = new Request(c.req.url, {
        method: 'POST',
        headers: c.req.raw.headers,
        body: Buffer.from(raw.bytes),
      });
      form = await rebuilt.formData();
    } catch {
      return { ok: false, status: 400, error: '请求格式不对。' };
    }

    const rawType = form.get('type');
    const typeStr = typeof rawType === 'string' ? rawType : '';
    const type = ORNAMENT_TYPES.includes(typeStr as OrnamentType)
      ? (typeStr as OrnamentType)
      : null;

    const rawColor = form.get('color');
    const colorStr = typeof rawColor === 'string' ? rawColor : '';
    const color = ORNAMENT_COLORS.includes(colorStr as OrnamentColor)
      ? (colorStr as OrnamentColor)
      : 'red';

    const rawAnon = form.get('anonymous');
    const anonStr = typeof rawAnon === 'string' ? rawAnon.trim().toLowerCase() : '';
    const anonymous = anonStr !== 'false' && anonStr !== '0';

    const rawName = form.get('name');
    const name = typeof rawName === 'string' ? rawName : undefined;

    const rawPhoto = form.get('photo');
    let photoBytes: Uint8Array | null = null;
    if (rawPhoto instanceof File) {
      photoBytes = new Uint8Array(await rawPhoto.arrayBuffer());
    }

    return {
      ok: true,
      input: {
        type,
        color,
        theta: parseFiniteFormNumber(form.get('theta')),
        height: parseFiniteFormNumber(form.get('height')),
        radius: parseFiniteFormNumber(form.get('radius'), RADIUS_DEFAULT),
        anonymous,
        name,
        photoBytes,
        isMultipart: true,
      },
    };
  }

  const parsedJson = await readJsonBodyLimited(c, MAX_JSON_BODY_BYTES);
  if (!parsedJson.ok) return parsedJson;
  const obj =
    parsedJson.data && typeof parsedJson.data === 'object' && !Array.isArray(parsedJson.data)
      ? (parsedJson.data as Record<string, unknown>)
      : {};

  const typeStr = typeof obj.type === 'string' ? obj.type : '';
  const type = ORNAMENT_TYPES.includes(typeStr as OrnamentType) ? (typeStr as OrnamentType) : null;
  const colorStr = typeof obj.color === 'string' ? obj.color : '';
  const color = ORNAMENT_COLORS.includes(colorStr as OrnamentColor)
    ? (colorStr as OrnamentColor)
    : 'red';

  const theta = typeof obj.theta === 'number' ? obj.theta : Number.NaN;
  const height = typeof obj.height === 'number' ? obj.height : Number.NaN;
  const radius =
    obj.radius === undefined
      ? RADIUS_DEFAULT
      : typeof obj.radius === 'number'
        ? obj.radius
        : Number.NaN;

  return {
    ok: true,
    input: {
      type,
      color,
      theta,
      height,
      radius,
      anonymous: obj.anonymous !== false,
      name: typeof obj.name === 'string' ? obj.name : undefined,
      photoBytes: null,
      isMultipart: false,
    },
  };
}

function normalizeTheta(theta: number): number {
  const tau = Math.PI * 2;
  return ((theta % tau) + tau) % tau;
}

export function createOrnamentsRoute({
  store,
  config,
  photoStorage,
  sseHub,
  postLimiter,
  now,
}: OrnamentsRouteDeps): Hono {
  const router = new Hono();

  router.get('/api/ornaments', (c) => {
    const publicOrnaments = store.ornaments.list().map(toPublicOrnament);
    const letterCount = store.letters.count();
    const etag = computeOrnamentsEtag(publicOrnaments, letterCount);

    c.header('ETag', etag);
    c.header('Cache-Control', 'no-cache');

    const inm = c.req.header('if-none-match');
    if (inm?.split(',').some((tag) => tag.trim() === etag)) {
      return c.body(null, 304);
    }

    return c.json(
      {
        ornaments: publicOrnaments,
        count: publicOrnaments.length,
        letterCount,
      },
      200,
    );
  });

  router.post('/api/ornaments', csrfGuard(config), async (c) => {
    c.header('Cache-Control', 'no-store');
    if (postLimiter.isLimited(getClientIp(c, config))) {
      return c.json({ error: '太快啦，稍等一会儿再挂吧。', code: ERROR_CODES.RATE_LIMITED }, 429);
    }

    const parsed = await parseOrnamentRequest(c);
    if (!parsed.ok) {
      return c.json(
        {
          error: parsed.error,
          code: parsed.status === 413 ? ERROR_CODES.PAYLOAD_TOO_LARGE : ERROR_CODES.BAD_REQUEST,
        },
        parsed.status,
      );
    }

    const nowMs = now();
    const { deviceHash } = resolveVisitor(c, store, config);
    const quiz = store.settings.getQuizConfig();
    const tier = verifyQuizToken(
      store.settings.getQuizSecret(),
      readQuizCookie(c),
      deviceHash,
      quiz.questions.length,
      quiz.passScore,
      nowMs,
    );

    if (!tier) {
      return c.json(
        {
          error: `先答对关于树主人的问题（答对 ${quiz.passScore} 道以上）才能装饰哦。`,
          code: ERROR_CODES.QUIZ_REQUIRED,
        },
        403,
      );
    }

    const { input } = parsed;
    if (!input.type) {
      return c.json({ error: '请选择一种装饰。', code: ERROR_CODES.VALIDATION_ERROR }, 400);
    }

    if (
      !Number.isFinite(input.theta) ||
      !Number.isFinite(input.height) ||
      !Number.isFinite(input.radius)
    ) {
      return c.json({ error: '请先把装饰挂到树上。', code: ERROR_CODES.VALIDATION_ERROR }, 400);
    }

    const theta = normalizeTheta(input.theta);
    const height = Math.min(HEIGHT_MAX, Math.max(HEIGHT_MIN, input.height));
    const radius = Math.min(RADIUS_MAX, Math.max(RADIUS_MIN, input.radius));

    if (height > tier.maxHeight + 0.001) {
      return c.json(
        {
          error: `你答对了 ${tier.score} 题，可以挂到${tier.label}。想挂更高，再答一次冲高分吧！`,
          code: ERROR_CODES.HEIGHT_TIER,
          maxHeight: tier.maxHeight,
          tierLabel: tier.label,
        },
        403,
      );
    }

    const attribution = parseAttribution({ anonymous: input.anonymous, name: input.name });
    if ('error' in attribution) {
      return c.json({ error: attribution.error, code: ERROR_CODES.VALIDATION_ERROR }, 400);
    }

    const mine = store.ornaments.countByDeviceHash(deviceHash);
    if (mine >= MAX_PER_DEVICE) {
      return c.json(
        {
          error: `每个人最多挂 ${MAX_PER_DEVICE} 个装饰，你的已经挂满啦。`,
          code: ERROR_CODES.FORBIDDEN,
        },
        403,
      );
    }

    const total = store.ornaments.count();
    if (total >= MAX_TOTAL) {
      return c.json({ error: '这棵树已经挂满啦，谢谢大家！', code: ERROR_CODES.FORBIDDEN }, 403);
    }

    const id = crypto.randomUUID();
    let photoFile: string | null = null;

    if (input.type === 'photo') {
      if (!input.isMultipart || !input.photoBytes) {
        return c.json(
          { error: '请通过表单选择一张相片上传。', code: ERROR_CODES.VALIDATION_ERROR },
          400,
        );
      }
      const checked = validatePhotoBytes(input.photoBytes);
      if (!checked.ok) {
        return c.json(
          {
            error: checked.error,
            code:
              checked.status === 413 ? ERROR_CODES.PAYLOAD_TOO_LARGE : ERROR_CODES.VALIDATION_ERROR,
          },
          checked.status,
        );
      }
      photoFile = `${id}.${checked.format.ext}`;
      try {
        await photoStorage.writeAtomic(photoFile, input.photoBytes);
      } catch (err) {
        console.error('photo write failed:', err instanceof Error ? err.message : 'unknown');
        return c.json({ error: '相片保存失败，稍后再试。', code: ERROR_CODES.INTERNAL_ERROR }, 500);
      }
    }

    const festivalClock = getFestivalClockState(nowMs);
    const holidayYear = festivalClock.phase === 'christmas_day' ? festivalClock.year : null;

    const record = {
      id,
      deviceHash,
      type: input.type,
      color: input.color,
      theta,
      height,
      radius,
      anonymous: attribution.anonymous,
      name: attribution.name,
      score: tier.score,
      system: false,
      blessing: null,
      photoFile,
      holidayYear,
      createdAt: new Date(nowMs).toISOString(),
    };

    let insertResult: 'ok' | 'device_limit' | 'total_limit';
    try {
      insertResult = store.ornaments.insertWithQuotaCheck(record, {
        maxPerDevice: MAX_PER_DEVICE,
        maxTotal: MAX_TOTAL,
      });
    } catch (err) {
      if (photoFile) {
        await photoStorage.remove(photoFile).catch(() => {});
      }
      throw err;
    }

    if (insertResult !== 'ok') {
      if (photoFile) {
        await photoStorage.remove(photoFile).catch(() => {});
      }
      if (insertResult === 'device_limit') {
        return c.json(
          {
            error: `每个人最多挂 ${MAX_PER_DEVICE} 个装饰，你的已经挂满啦。`,
            code: ERROR_CODES.FORBIDDEN,
          },
          403,
        );
      }
      return c.json({ error: '这棵树已经挂满啦，谢谢大家！', code: ERROR_CODES.FORBIDDEN }, 403);
    }

    const publicOrnament = toPublicOrnament(record);
    const nextCount = store.ornaments.count();
    sseHub.broadcast({
      type: 'ornament:created',
      ornament: publicOrnament,
      count: nextCount,
    });

    return c.json({ ornament: publicOrnament, count: nextCount }, 201);
  });

  return router;
}
