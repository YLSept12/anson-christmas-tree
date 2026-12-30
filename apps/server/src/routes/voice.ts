import crypto from 'node:crypto';
import {
  type AdminVoiceResponse,
  ERROR_CODES,
  MAX_JSON_BODY_BYTES,
  MAX_VOICE_BYTES,
  MAX_VOICE_DURATION_SEC,
  MAX_VOICE_FORM_BYTES,
  MAX_VOICE_TITLE_LEN,
  VOICE_TRIGGER_MODES,
  type VoiceTriggerMode,
  adminVoicePatchSchema,
  getFestivalClockState,
} from '@anson-tree/shared';
import type { Context } from 'hono';
import { Hono } from 'hono';
import type { ServerConfig } from '../config.js';
import { inspectVoiceAudio } from '../domain/audio.js';
import { cleanText } from '../domain/text.js';
import { isVoiceCapsuleUnlocked, toAdminVoiceCapsule } from '../domain/views.js';
import { requireAdmin } from '../http/admin-session.js';
import { readBodyLimited, readJsonBodyLimited } from '../http/body.js';
import { csrfGuard } from '../http/csrf.js';
import { resolveVisitor } from '../http/visitor-cookie.js';
import type { AdminStore } from '../infra/admin-store.js';
import type { SseHub } from '../infra/sse.js';
import type { AppStore } from '../infra/store.js';
import type { VoiceStorage } from '../infra/voices.js';

export interface VoiceRouteDeps {
  readonly store: AppStore;
  readonly adminStore: AdminStore;
  readonly config: ServerConfig;
  readonly voiceStorage: VoiceStorage;
  readonly sseHub: SseHub;
  readonly now: () => number;
}

const DEFAULT_VOICE_TITLE = '树主的冬夜留言';

type ParsedRange =
  | { readonly kind: 'none' }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'valid'; readonly start: number; readonly end: number };

function parseByteRange(rangeHeader: string | undefined, totalSize: number): ParsedRange {
  if (!rangeHeader) return { kind: 'none' };
  const trimmed = rangeHeader.trim();
  if (!trimmed.toLowerCase().startsWith('bytes=')) return { kind: 'invalid' };
  const spec = trimmed.slice(6).trim();
  // Reject multi-range specs to keep range handling deterministic and bounded.
  if (!spec || spec.includes(',')) return { kind: 'invalid' };

  const dashIdx = spec.indexOf('-');
  if (dashIdx < 0) return { kind: 'invalid' };

  const startStr = spec.slice(0, dashIdx).trim();
  const endStr = spec.slice(dashIdx + 1).trim();

  if (totalSize <= 0) return { kind: 'invalid' };

  if (startStr === '') {
    // Suffix byte range: bytes=-<N>
    if (!/^\d+$/.test(endStr)) return { kind: 'invalid' };
    const suffix = Number.parseInt(endStr, 10);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return { kind: 'invalid' };
    const start = Math.max(0, totalSize - suffix);
    return { kind: 'valid', start, end: totalSize - 1 };
  }

  if (!/^\d+$/.test(startStr)) return { kind: 'invalid' };
  const start = Number.parseInt(startStr, 10);
  if (!Number.isSafeInteger(start) || start < 0 || start >= totalSize) {
    return { kind: 'invalid' };
  }

  if (endStr === '') {
    return { kind: 'valid', start, end: totalSize - 1 };
  }

  if (!/^\d+$/.test(endStr)) return { kind: 'invalid' };
  const rawEnd = Number.parseInt(endStr, 10);
  if (!Number.isSafeInteger(rawEnd) || rawEnd < start) {
    return { kind: 'invalid' };
  }

  return { kind: 'valid', start, end: Math.min(rawEnd, totalSize - 1) };
}

async function streamVoiceResponse(
  c: Context,
  voiceStorage: VoiceStorage,
  fileName: string,
  mimeType: string,
  isHead: boolean,
) {
  c.header('Cache-Control', 'private, no-store');
  c.header('X-Content-Type-Options', 'nosniff');

  const stat = voiceStorage.resolveSafe(fileName);
  if (!stat.ok) {
    return c.json({ error: '语音留言不存在。', code: ERROR_CODES.VOICE_NOT_FOUND }, 404);
  }

  const contentType = mimeType || stat.mime;
  const parsedRange = parseByteRange(c.req.header('range'), stat.size);

  if (parsedRange.kind === 'invalid') {
    c.header('Content-Range', `bytes */${stat.size}`);
    c.header('Accept-Ranges', 'bytes');
    return c.body(null, 416);
  }

  c.header('Content-Type', contentType);
  c.header('Accept-Ranges', 'bytes');
  c.header('Content-Disposition', 'inline');

  if (parsedRange.kind === 'valid') {
    const length = parsedRange.end - parsedRange.start + 1;
    c.header('Content-Range', `bytes ${parsedRange.start}-${parsedRange.end}/${stat.size}`);
    c.header('Content-Length', String(length));
    if (isHead) {
      return c.body(null, 206);
    }
    const slice = await voiceStorage.readRange(stat.filePath, parsedRange.start, parsedRange.end);
    return c.body(new Uint8Array(slice), 206);
  }

  c.header('Content-Length', String(stat.size));
  if (isHead) {
    return c.body(null, 200);
  }
  const bytes = await voiceStorage.readBytes(stat.filePath);
  return c.body(new Uint8Array(bytes), 200);
}

export function createVoiceRoute(deps: VoiceRouteDeps): Hono {
  const { store, adminStore, config, voiceStorage, sseHub, now } = deps;
  const router = new Hono();

  // ---------- Public gated stream ----------
  async function handlePublicStream(c: Context, isHead: boolean) {
    c.header('Cache-Control', 'private, no-store');
    const capsule = store.voiceCapsule.getActive();
    if (!capsule || !capsule.enabled) {
      return c.json(
        { error: '当前没有可收听的语音留言。', code: ERROR_CODES.VOICE_NOT_FOUND },
        404,
      );
    }

    const nowMs = now();
    const { deviceHash } = resolveVisitor(c, store, config);
    const visitorLetterCount = store.letters.countByDeviceHash(deviceHash);
    const clock = getFestivalClockState(nowMs);

    const unlocked = isVoiceCapsuleUnlocked(capsule.triggerMode, {
      visitorLetterCount,
      isHolidayWindow: clock.isHolidayWindow,
    });
    if (!unlocked) {
      return c.json(
        { error: '尚未满足该语音留言的解锁条件。', code: ERROR_CODES.VOICE_LOCKED },
        403,
      );
    }

    return streamVoiceResponse(c, voiceStorage, capsule.fileName, capsule.mimeType, isHead);
  }

  router.get('/api/voice/stream', (c) => handlePublicStream(c, false));
  router.on('HEAD', '/api/voice/stream', (c) => handlePublicStream(c, true));

  // ---------- Admin management routes ----------
  router.use('/api/admin/voice', csrfGuard(config));
  router.use('/api/admin/voice', requireAdmin(adminStore, now));
  router.use('/api/admin/voice/*', csrfGuard(config));
  router.use('/api/admin/voice/*', requireAdmin(adminStore, now));

  router.get('/api/admin/voice', (c) => {
    c.header('Cache-Control', 'no-store');
    const active = store.voiceCapsule.getActive();
    const payload: AdminVoiceResponse = {
      capsule: active ? toAdminVoiceCapsule(active) : null,
    };
    return c.json(payload, 200);
  });

  async function handleAdminStream(c: Context, isHead: boolean) {
    c.header('Cache-Control', 'private, no-store');
    const active = store.voiceCapsule.getActive();
    if (!active) {
      return c.json({ error: '尚未上传语音留言。', code: ERROR_CODES.VOICE_NOT_FOUND }, 404);
    }
    return streamVoiceResponse(c, voiceStorage, active.fileName, active.mimeType, isHead);
  }

  router.get('/api/admin/voice/stream', (c) => handleAdminStream(c, false));
  router.on('HEAD', '/api/admin/voice/stream', (c) => handleAdminStream(c, true));

  router.post('/api/admin/voice', async (c) => {
    c.header('Cache-Control', 'no-store');
    const contentType = (c.req.header('content-type') ?? '').toLowerCase();
    if (!contentType.includes('multipart/form-data')) {
      return c.json(
        { error: '请通过 multipart/form-data 上传音频文件。', code: ERROR_CODES.BAD_REQUEST },
        400,
      );
    }

    const raw = await readBodyLimited(c, MAX_VOICE_FORM_BYTES);
    if (!raw.ok) {
      return c.json(
        {
          error: `音频文件不能超过 ${Math.round(MAX_VOICE_BYTES / (1024 * 1024))} MB。`,
          code: ERROR_CODES.PAYLOAD_TOO_LARGE,
        },
        413,
      );
    }

    let form: FormData;
    try {
      const rebuilt = new Request(c.req.url, {
        method: 'POST',
        headers: c.req.raw.headers,
        body: Buffer.from(raw.bytes),
      });
      form = await rebuilt.formData();
    } catch {
      return c.json({ error: '上传表单格式有误。', code: ERROR_CODES.BAD_REQUEST }, 400);
    }

    const rawAudio = form.get('audio');
    if (!(rawAudio instanceof File)) {
      return c.json({ error: '请选择或录制一段音频。', code: ERROR_CODES.INVALID_AUDIO }, 400);
    }

    const audioBytes = new Uint8Array(await rawAudio.arrayBuffer());
    const inspected = inspectVoiceAudio(audioBytes);
    if (!inspected.ok) {
      if (inspected.reason === 'too_large') {
        return c.json(
          {
            error: `音频文件不能超过 ${Math.round(MAX_VOICE_BYTES / (1024 * 1024))} MB。`,
            code: ERROR_CODES.PAYLOAD_TOO_LARGE,
          },
          413,
        );
      }
      if (inspected.reason === 'too_long') {
        const sec = (inspected.durationMs / 1000).toFixed(1);
        return c.json(
          {
            error: `语音时长超过 ${MAX_VOICE_DURATION_SEC} 秒上限（实际 ${sec} 秒），请剪短后重试。`,
            code: ERROR_CODES.AUDIO_TOO_LONG,
          },
          400,
        );
      }
      return c.json(
        {
          error: '无法识别该音频文件或时长不足 0.3 秒，请使用 WAV / MP3 / M4A / OGG / WebM。',
          code: ERROR_CODES.INVALID_AUDIO,
        },
        400,
      );
    }

    const rawTitle = form.get('title');
    const title =
      cleanText(typeof rawTitle === 'string' ? rawTitle : '', MAX_VOICE_TITLE_LEN) ||
      DEFAULT_VOICE_TITLE;

    const rawEnabled = form.get('enabled');
    const enabledStr = typeof rawEnabled === 'string' ? rawEnabled.trim().toLowerCase() : '';
    const enabled = enabledStr !== 'false' && enabledStr !== '0';

    const rawTrigger = form.get('triggerMode');
    const triggerStr = typeof rawTrigger === 'string' ? rawTrigger.trim() : '';
    const triggerMode: VoiceTriggerMode = VOICE_TRIGGER_MODES.includes(
      triggerStr as VoiceTriggerMode,
    )
      ? (triggerStr as VoiceTriggerMode)
      : 'after_letter';

    const id = crypto.randomUUID();
    const fileName = `${id}.${inspected.ext}`;
    const timestamp = new Date(now()).toISOString();

    try {
      await voiceStorage.writeAtomic(fileName, audioBytes);
    } catch (err) {
      console.error('voice write failed:', err instanceof Error ? err.message : 'unknown');
      return c.json({ error: '音频保存失败，请稍后重试。', code: ERROR_CODES.INTERNAL_ERROR }, 500);
    }

    const record = {
      id,
      title,
      fileName,
      mimeType: inspected.mimeType,
      sizeBytes: audioBytes.byteLength,
      durationMs: inspected.durationMs,
      enabled,
      triggerMode,
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    let replacedFiles: readonly string[] = [];
    try {
      replacedFiles = store.voiceCapsule.upsert(record).replacedFiles;
    } catch (err) {
      await voiceStorage.remove(fileName).catch(() => {});
      throw err;
    }

    for (const oldFile of replacedFiles) {
      await voiceStorage.remove(oldFile).catch((err: unknown) => {
        console.error('voice unlink failed:', err instanceof Error ? err.message : 'unknown');
      });
    }

    sseHub.broadcast({ type: 'voice:updated' });
    const payload: AdminVoiceResponse = { capsule: toAdminVoiceCapsule(record) };
    return c.json(payload, 201);
  });

  router.patch('/api/admin/voice', async (c) => {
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

    const parsed = adminVoicePatchSchema.safeParse(raw.data);
    if (!parsed.success) {
      return c.json(
        {
          error: '语音设置参数有误，请检查标题、开关或解锁条件。',
          code: ERROR_CODES.VALIDATION_ERROR,
        },
        400,
      );
    }

    const cleanTitle =
      parsed.data.title !== undefined
        ? cleanText(parsed.data.title, MAX_VOICE_TITLE_LEN)
        : undefined;
    if (parsed.data.title !== undefined && !cleanTitle) {
      return c.json({ error: '语音标题不能为空。', code: ERROR_CODES.VALIDATION_ERROR }, 400);
    }

    const updated = store.voiceCapsule.updateMeta({
      ...(parsed.data.enabled !== undefined ? { enabled: parsed.data.enabled } : {}),
      ...(parsed.data.triggerMode !== undefined ? { triggerMode: parsed.data.triggerMode } : {}),
      ...(cleanTitle !== undefined ? { title: cleanTitle } : {}),
      updatedAt: new Date(now()).toISOString(),
    });

    if (!updated) {
      return c.json({ error: '尚未上传语音留言。', code: ERROR_CODES.VOICE_NOT_FOUND }, 404);
    }

    sseHub.broadcast({ type: 'voice:updated' });
    const payload: AdminVoiceResponse = { capsule: toAdminVoiceCapsule(updated) };
    return c.json(payload, 200);
  });

  router.delete('/api/admin/voice', async (c) => {
    c.header('Cache-Control', 'no-store');
    const { deletedFiles } = store.voiceCapsule.deleteActive();
    for (const fileName of deletedFiles) {
      await voiceStorage.remove(fileName).catch((err: unknown) => {
        console.error('voice unlink failed:', err instanceof Error ? err.message : 'unknown');
      });
    }
    sseHub.broadcast({ type: 'voice:updated' });
    return c.json({ ok: true }, 200);
  });

  return router;
}
