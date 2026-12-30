import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ERROR_CODES,
  MAX_VOICE_BYTES,
  adminVoiceResponseSchema,
  visitorMeResponseSchema,
} from '@anson-tree/shared';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseConfig } from '../src/config.js';
import { inspectVoiceAudio } from '../src/domain/audio.js';
import { sha256Hex } from '../src/domain/crypto.js';
import { migrateDatabase, openDatabase } from '../src/infra/db.js';
import { createSseHub } from '../src/infra/sse.js';
import { createAppStore } from '../src/infra/store.js';

const QUIZ_FILE_PATH = path.resolve(process.cwd(), 'config', 'quiz.example.json');
const MIGRATIONS_DIR = path.resolve(process.cwd(), 'apps', 'server', 'src', 'migrations');

// ---------- Minimal valid binary audio fixture builders ----------
function buildWavBytes(durationSec: number, sampleRate = 8000): Uint8Array {
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const numSamples = Math.round(durationSec * sampleRate);
  const dataSize = numSamples * blockAlign;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);

  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) bytes[off + i] = s.charCodeAt(i);
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  // Subtle 440Hz sine wave so browsers can play it cleanly too
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 6000);
    view.setInt16(44 + i * 2, sample, true);
  }
  return bytes;
}

function buildOggPage(payload: Uint8Array, granulePos: bigint, headerType = 0): Uint8Array {
  const segCount = Math.ceil(payload.length / 255) || 1;
  const page = new Uint8Array(27 + segCount + payload.length);
  const view = new DataView(page.buffer);
  page.set([0x4f, 0x67, 0x67, 0x53], 0); // OggS
  page[4] = 0; // version
  page[5] = headerType;
  view.setUint32(6, Number(granulePos & 0xffffffffn), true);
  view.setUint32(10, Number((granulePos >> 32n) & 0xffffffffn), true);
  view.setUint32(14, 1, true); // serial
  view.setUint32(18, 0, true); // seq
  view.setUint32(22, 0, true); // crc (unchecked in parser)
  page[26] = segCount;
  let rem = payload.length;
  for (let i = 0; i < segCount; i++) {
    const len = Math.min(255, rem);
    page[27 + i] = len;
    rem -= len;
  }
  page.set(payload, 27 + segCount);
  return page;
}

function buildOggOpusBytes(durationSec: number, preSkip = 312): Uint8Array {
  const opusHead = new Uint8Array(19);
  opusHead.set(Buffer.from('OpusHead', 'ascii'), 0);
  opusHead[8] = 1; // version
  opusHead[9] = 1; // channels
  new DataView(opusHead.buffer).setUint16(10, preSkip, true);
  new DataView(opusHead.buffer).setUint32(12, 48_000, true);

  const page1 = buildOggPage(opusHead, 0n, 0x02);
  const audioSamples = BigInt(Math.round(durationSec * 48_000) + preSkip);
  const page2 = buildOggPage(new Uint8Array([0xf8, 0xff, 0xfe]), audioSamples, 0x04);

  const out = new Uint8Array(page1.length + page2.length);
  out.set(page1, 0);
  out.set(page2, page1.length);
  return out;
}

function buildOggVorbisBytes(durationSec: number, sampleRate = 44_100): Uint8Array {
  const vorbisId = new Uint8Array(30);
  vorbisId[0] = 0x01;
  vorbisId.set(Buffer.from('vorbis', 'ascii'), 1);
  vorbisId[11] = 2; // channels
  new DataView(vorbisId.buffer).setUint32(12, sampleRate, true);

  const page1 = buildOggPage(vorbisId, 0n, 0x02);
  const page2 = buildOggPage(
    new Uint8Array([0x05, 0x00, 0x00]),
    BigInt(Math.round(durationSec * sampleRate)),
    0x04,
  );
  const out = new Uint8Array(page1.length + page2.length);
  out.set(page1, 0);
  out.set(page2, page1.length);
  return out;
}

function encodeEbmlVintSize(size: number): Uint8Array {
  if (size < 0x7f) return new Uint8Array([0x80 | size]);
  if (size < 0x3fff) return new Uint8Array([0x40 | (size >> 8), size & 0xff]);
  return new Uint8Array([0x20 | (size >> 16), (size >> 8) & 0xff, size & 0xff]);
}

function ebmlEl(idBytes: readonly number[], body: Uint8Array, unknownSize = false): Uint8Array {
  const sizeBytes = unknownSize ? new Uint8Array([0xff]) : encodeEbmlVintSize(body.length);
  const out = new Uint8Array(idBytes.length + sizeBytes.length + body.length);
  out.set(idBytes, 0);
  out.set(sizeBytes, idBytes.length);
  out.set(body, idBytes.length + sizeBytes.length);
  return out;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function buildWebmBytes(options: {
  readonly headerDurationMs?: number;
  readonly clusterTimestampsMs: readonly number[];
  readonly unknownSegmentAndClusterSize?: boolean;
}): Uint8Array {
  const docType = ebmlEl([0x42, 0x82], Buffer.from('webm', 'ascii'));
  const ebmlHeader = ebmlEl([0x1a, 0x45, 0xdf, 0xa3], docType);

  const scaleBytes = new Uint8Array(4);
  new DataView(scaleBytes.buffer).setUint32(0, 1_000_000, false); // 1ms ticks
  const infoChildren: Uint8Array[] = [ebmlEl([0x2a, 0xd7, 0xb1], scaleBytes)];
  if (options.headerDurationMs !== undefined) {
    const fBytes = new Uint8Array(8);
    new DataView(fBytes.buffer).setFloat64(0, options.headerDurationMs, false);
    infoChildren.push(ebmlEl([0x44, 0x89], fBytes));
  }
  const infoEl = ebmlEl([0x15, 0x49, 0xa9, 0x66], concatBytes(infoChildren));

  const trackEntry = ebmlEl(
    [0xae],
    concatBytes([
      ebmlEl([0x83], new Uint8Array([2])), // audio track
      ebmlEl([0x86], Buffer.from('A_OPUS', 'ascii')),
    ]),
  );
  const tracksEl = ebmlEl([0x16, 0x54, 0xae, 0x6b], trackEntry);

  const clusters = options.clusterTimestampsMs.map((tsMs) => {
    const tsBuf = new Uint8Array(4);
    new DataView(tsBuf.buffer).setUint32(0, tsMs, false);
    // SimpleBlock: track=1 (0x81), relTs=0 (0x00, 0x00), flags=0x80, 2 payload bytes
    const simpleBlock = ebmlEl([0xa3], new Uint8Array([0x81, 0x00, 0x00, 0x80, 0xaa, 0xbb]));
    return ebmlEl(
      [0x1f, 0x43, 0xb6, 0x75],
      concatBytes([ebmlEl([0xe7], tsBuf), simpleBlock]),
      Boolean(options.unknownSegmentAndClusterSize),
    );
  });

  const segmentBody = concatBytes([infoEl, tracksEl, ...clusters]);
  const segmentEl = ebmlEl(
    [0x18, 0x53, 0x80, 0x67],
    segmentBody,
    Boolean(options.unknownSegmentAndClusterSize),
  );
  return concatBytes([ebmlHeader, segmentEl]);
}

function isoBox(type: string, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + payload.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, out.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(payload, 8);
  return out;
}

function buildMp4Bytes(options: {
  readonly mvhdDurationSec: number;
  readonly audioMdhdDurationSec: number;
  readonly sttsDurationSec?: number;
}): Uint8Array {
  const ftypPayload = new Uint8Array(12);
  ftypPayload.set(Buffer.from('M4A ', 'ascii'), 0);
  ftypPayload.set(Buffer.from('isom', 'ascii'), 8);
  const ftyp = isoBox('ftyp', ftypPayload);

  const mvhdPayload = new Uint8Array(24);
  const mvhdView = new DataView(mvhdPayload.buffer);
  mvhdView.setUint32(12, 1000, false); // timescale
  mvhdView.setUint32(16, Math.round(options.mvhdDurationSec * 1000), false);
  const mvhd = isoBox('mvhd', mvhdPayload);

  const hdlrPayload = new Uint8Array(16);
  hdlrPayload.set(Buffer.from('soun', 'ascii'), 8);
  const hdlr = isoBox('hdlr', hdlrPayload);

  const timescale = 48_000;
  const mdhdPayload = new Uint8Array(24);
  const mdhdView = new DataView(mdhdPayload.buffer);
  mdhdView.setUint32(12, timescale, false);
  mdhdView.setUint32(16, Math.round(options.audioMdhdDurationSec * timescale), false);
  const mdhd = isoBox('mdhd', mdhdPayload);

  const sttsSec = options.sttsDurationSec ?? options.audioMdhdDurationSec;
  const sttsSamples = Math.max(1, Math.round((sttsSec * timescale) / 1024));
  const sttsPayload = new Uint8Array(16);
  const sttsView = new DataView(sttsPayload.buffer);
  sttsView.setUint32(4, 1, false); // 1 entry
  sttsView.setUint32(8, sttsSamples, false); // sample count
  sttsView.setUint32(12, 1024, false); // sample delta
  const stts = isoBox('stts', sttsPayload);

  const stbl = isoBox('stbl', stts);
  const minf = isoBox('minf', stbl);
  const mdia = isoBox('mdia', concatBytes([mdhd, hdlr, minf]));
  const trak = isoBox('trak', mdia);
  const moov = isoBox('moov', concatBytes([mvhd, trak]));

  return concatBytes([ftyp, moov]);
}

function buildMp3Bytes(frameCount: number, withId3 = true): Uint8Array {
  // MPEG 1 Layer III, 128 kbps (idx 9), 44100 Hz (idx 0), padding 0 => frameSize = 417 bytes, 26.1224ms/frame
  const frameSize = 417;
  const parts: Uint8Array[] = [];
  if (withId3) {
    const id3 = new Uint8Array(20);
    id3.set(Buffer.from('ID3', 'ascii'), 0);
    id3[3] = 3; // ID3v2.3
    id3[9] = 10; // synchsafe size = 10 bytes body
    parts.push(id3);
  }
  for (let i = 0; i < frameCount; i++) {
    const frame = new Uint8Array(frameSize);
    frame[0] = 0xff;
    frame[1] = 0xfb; // sync + MPEG1 + Layer III + no CRC
    frame[2] = 0x90; // 128kbps + 44100Hz + no padding
    frame[3] = 0x00;
    parts.push(frame);
  }
  return concatBytes(parts);
}

class CookieJar {
  private readonly map = new Map<string, string>();
  updateFrom(res: Response): void {
    const list =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : res.headers.get('set-cookie')
          ? [res.headers.get('set-cookie') as string]
          : [];
    for (const line of list) {
      const pair = line.split(';')[0] ?? '';
      const eq = pair.indexOf('=');
      if (eq > 0) this.map.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }
  header(): string {
    return [...this.map.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

describe('domain/audio inspectVoiceAudio binary parser & anti-spoofing', () => {
  it('parses valid WAV, Ogg Opus, Ogg Vorbis, WebM (MediaRecorder stream), MP4/M4A, and MP3 accurately', () => {
    const wav = inspectVoiceAudio(buildWavBytes(1.5));
    expect(wav).toEqual({ ok: true, ext: 'wav', mimeType: 'audio/wav', durationMs: 1500 });

    const opus = inspectVoiceAudio(buildOggOpusBytes(2.4));
    expect(opus).toEqual({ ok: true, ext: 'ogg', mimeType: 'audio/ogg', durationMs: 2400 });

    const vorbis = inspectVoiceAudio(buildOggVorbisBytes(3.2));
    expect(vorbis).toEqual({ ok: true, ext: 'ogg', mimeType: 'audio/ogg', durationMs: 3200 });

    // Chrome MediaRecorder style WebM: no Info.Duration + unknown Segment/Cluster size
    const webmStream = inspectVoiceAudio(
      buildWebmBytes({
        clusterTimestampsMs: [0, 500, 1000, 1500],
        unknownSegmentAndClusterSize: true,
      }),
    );
    expect(webmStream.ok).toBe(true);
    if (webmStream.ok) {
      expect(webmStream.ext).toBe('webm');
      expect(webmStream.mimeType).toBe('audio/webm');
      expect(webmStream.durationMs).toBeGreaterThanOrEqual(1500);
      expect(webmStream.durationMs).toBeLessThanOrEqual(1700);
    }

    const mp4 = inspectVoiceAudio(
      buildMp4Bytes({ mvhdDurationSec: 4.5, audioMdhdDurationSec: 4.5 }),
    );
    expect(mp4.ok).toBe(true);
    if (mp4.ok) {
      expect(mp4.ext).toBe('m4a');
      expect(mp4.mimeType).toBe('audio/mp4');
      expect(mp4.durationMs).toBeGreaterThanOrEqual(4450);
      expect(mp4.durationMs).toBeLessThanOrEqual(4600);
    }

    // 60 MP3 frames * ~26.1224ms = ~1567ms
    const mp3 = inspectVoiceAudio(buildMp3Bytes(60, true));
    expect(mp3.ok).toBe(true);
    if (mp3.ok) {
      expect(mp3.ext).toBe('mp3');
      expect(mp3.mimeType).toBe('audio/mpeg');
      expect(mp3.durationMs).toBeGreaterThanOrEqual(1550);
      expect(mp3.durationMs).toBeLessThanOrEqual(1590);
    }
  });

  it('rejects real >30s WAV and spoofed short-header WebM / MP4 whose actual frames exceed 30s', () => {
    const longWav = inspectVoiceAudio(buildWavBytes(31.0));
    expect(longWav).toMatchObject({ ok: false, reason: 'too_long', durationMs: 31_000 });

    // Forged WebM: header claims 2.0s, but Clusters actually span 35.0s
    const spoofedWebm = inspectVoiceAudio(
      buildWebmBytes({
        headerDurationMs: 2000,
        clusterTimestampsMs: [0, 15_000, 35_000],
      }),
    );
    expect(spoofedWebm.ok).toBe(false);
    if (!spoofedWebm.ok && spoofedWebm.reason === 'too_long') {
      expect(spoofedWebm.durationMs).toBeGreaterThanOrEqual(35_000);
    } else {
      throw new Error(`Expected too_long, got ${JSON.stringify(spoofedWebm)}`);
    }

    // Forged MP4: mvhd claims 2.0s, stts sample table actually sums to 34.0s
    const spoofedMp4 = inspectVoiceAudio(
      buildMp4Bytes({ mvhdDurationSec: 2.0, audioMdhdDurationSec: 2.0, sttsDurationSec: 34.0 }),
    );
    expect(spoofedMp4.ok).toBe(false);
    expect(spoofedMp4.reason).toBe('too_long');
  });

  it('rejects empty, oversized, fake text/PNG, truncated WAV, and sub-0.3s audio', () => {
    expect(inspectVoiceAudio(new Uint8Array(0))).toEqual({ ok: false, reason: 'invalid_audio' });
    expect(inspectVoiceAudio(new Uint8Array(MAX_VOICE_BYTES + 1))).toEqual({
      ok: false,
      reason: 'too_large',
    });
    expect(inspectVoiceAudio(Buffer.from('RIFF....WAVE not actually audio'))).toEqual({
      ok: false,
      reason: 'invalid_audio',
    });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    expect(inspectVoiceAudio(png)).toEqual({ ok: false, reason: 'invalid_audio' });

    // Truncated WAV (header claims 2s, buffer chopped in half)
    const fullWav = buildWavBytes(2.0);
    const truncated = fullWav.subarray(0, Math.floor(fullWav.length / 2));
    expect(inspectVoiceAudio(truncated)).toEqual({ ok: false, reason: 'invalid_audio' });

    // Too short (< 0.3s)
    expect(inspectVoiceAudio(buildWavBytes(0.15))).toEqual({ ok: false, reason: 'invalid_audio' });
  });
});

describe('voice capsule API permissions, Range streaming, privacy, cleanup, headers & migration', () => {
  function setup(initialNowMs = Date.parse('2026-12-20T12:00:00+08:00')) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-voice-api-'));
    const webDistDir = path.join(tmpDir, 'web-dist');
    fs.mkdirSync(webDistDir, { recursive: true });
    fs.writeFileSync(path.join(webDistDir, 'index.html'), '<!doctype html><title>Home</title>');
    fs.writeFileSync(path.join(webDistDir, 'admin.html'), '<!doctype html><title>Admin</title>');

    let nowMs = initialNowMs;
    const config = parseConfig({
      NODE_ENV: 'test',
      DATA_DIR: tmpDir,
      WEB_DIST_DIR: webDistDir,
      QUIZ_FILE: QUIZ_FILE_PATH,
      CABIN_PASSWORD_HASH: sha256Hex('122500'),
    });
    const db = openDatabase(config.dbPath);
    migrateDatabase(db);
    const store = createAppStore(db, config);
    const sseHub = createSseHub(0);
    const app = createApp({ db, config, store, sseHub, now: () => nowMs });

    const sseMessages: string[] = [];
    const unsubscribe = sseHub.subscribe({
      send(chunk) {
        sseMessages.push(chunk);
      },
      close() {},
    });

    return {
      tmpDir,
      config,
      db,
      store,
      app,
      sseMessages,
      setNow(ms: number) {
        nowMs = ms;
      },
      cleanup() {
        unsubscribe();
        sseHub.closeAll();
        db.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
      },
    };
  }

  async function loginAdmin(app: ReturnType<typeof createApp>): Promise<CookieJar> {
    const jar = new CookieJar();
    const res = await app.request('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'VoiceAdminPassword!2026' }),
    });
    expect(res.status).toBe(201);
    jar.updateFrom(res);
    return jar;
  }

  it('keeps strict Permissions-Policy on / and APIs while allowing microphone=(self) only on /admin', async () => {
    const h = setup();
    try {
      const home = await h.app.request('/');
      expect(home.status).toBe(200);
      expect(home.headers.get('permissions-policy')).toBe(
        'geolocation=(), microphone=(), camera=()',
      );
      expect(home.headers.get('content-security-policy')).toContain("media-src 'self'");

      const me = await h.app.request('/api/me');
      expect(me.status).toBe(200);
      expect(me.headers.get('permissions-policy')).toBe('geolocation=(), microphone=(), camera=()');

      const admin = await h.app.request('/admin');
      expect(admin.status).toBe(200);
      expect(admin.headers.get('permissions-policy')).toBe(
        'geolocation=(), microphone=(self), camera=()',
      );

      const adminHtml = await h.app.request('/admin.html');
      expect(adminHtml.status).toBe(200);
      expect(adminHtml.headers.get('permissions-policy')).toBe(
        'geolocation=(), microphone=(self), camera=()',
      );
    } finally {
      h.cleanup();
    }
  });

  it('enforces upload validation, after_letter & christmas_only gating, Range 206, privacy, replacement, and delete cleanup', async () => {
    const h = setup(Date.parse('2026-12-20T12:00:00+08:00'));
    try {
      // 1. Unauthenticated admin upload rejected
      const unauthRes = await h.app.request('/api/admin/voice', { method: 'GET' });
      expect(unauthRes.status).toBe(401);

      // Default public stream returns 404 when empty
      const emptyStream = await h.app.request('/api/voice/stream');
      expect(emptyStream.status).toBe(404);
      expect((await emptyStream.json()).code).toBe(ERROR_CODES.VOICE_NOT_FOUND);

      const adminJar = await loginAdmin(h.app);

      // 2. Reject invalid audio & >30s WAV
      const badForm = new FormData();
      badForm.append('audio', new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'fake.wav'));
      const badRes = await h.app.request('/api/admin/voice', {
        method: 'POST',
        headers: { Cookie: adminJar.header() },
        body: badForm,
      });
      expect(badRes.status).toBe(400);
      expect((await badRes.json()).code).toBe(ERROR_CODES.INVALID_AUDIO);

      const longForm = new FormData();
      longForm.append('audio', new File([buildWavBytes(31.0)], 'too-long.wav'));
      const longRes = await h.app.request('/api/admin/voice', {
        method: 'POST',
        headers: { Cookie: adminJar.header() },
        body: longForm,
      });
      expect(longRes.status).toBe(400);
      expect((await longRes.json()).code).toBe(ERROR_CODES.AUDIO_TOO_LONG);

      // 3. Upload valid 1.5s WAV with after_letter mode
      const wav1 = buildWavBytes(1.5);
      const upForm = new FormData();
      upForm.append('audio', new File([wav1], 'greeting.wav', { type: 'audio/wav' }));
      upForm.append('title', '给你的冬夜留言');
      upForm.append('triggerMode', 'after_letter');
      upForm.append('enabled', 'true');

      const upRes = await h.app.request('/api/admin/voice', {
        method: 'POST',
        headers: { Cookie: adminJar.header() },
        body: upForm,
      });
      expect(upRes.status).toBe(201);
      const upJson = adminVoiceResponseSchema.parse(await upRes.json());
      expect(upJson.capsule?.title).toBe('给你的冬夜留言');
      expect(upJson.capsule?.durationMs).toBe(1500);
      expect(upJson.capsule?.triggerMode).toBe('after_letter');
      expect('fileName' in (upJson.capsule ?? {})).toBe(false);

      const diskFiles1 = fs.readdirSync(h.config.voicesDir);
      expect(diskFiles1).toHaveLength(1);
      const firstFileName = diskFiles1[0] ?? '';

      // SSE broadcast must not leak fileName
      expect(h.sseMessages.some((m) => m.includes('event: voice:updated'))).toBe(true);
      expect(h.sseMessages.join('\n')).not.toContain(firstFileName);

      // 4. Visitor without letter -> locked in /api/me, 403 VOICE_LOCKED on stream, zero filename leak
      const visitorJar = new CookieJar();
      const meLockedRes = await h.app.request('/api/me');
      expect(meLockedRes.status).toBe(200);
      visitorJar.updateFrom(meLockedRes);
      const meLockedRaw = await meLockedRes.text();
      expect(meLockedRaw).not.toContain(firstFileName);
      const meLocked = visitorMeResponseSchema.parse(JSON.parse(meLockedRaw));
      expect(meLocked.voiceCapsule).toEqual({
        available: false,
        locked: true,
        triggerMode: 'after_letter',
        title: null,
        durationSec: null,
        version: null,
      });

      const lockedStream = await h.app.request('/api/voice/stream', {
        headers: { Cookie: visitorJar.header() },
      });
      expect(lockedStream.status).toBe(403);
      const lockedText = await lockedStream.text();
      expect(lockedText).not.toContain(firstFileName);
      expect(JSON.parse(lockedText).code).toBe(ERROR_CODES.VOICE_LOCKED);

      // 5. Same visitor posts a letter -> immediately unlocked + Range 206 supported
      const letterRes = await h.app.request('/api/letters', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: visitorJar.header(),
        },
        body: JSON.stringify({ text: '圣诞快乐呀！', anonymous: true }),
      });
      expect(letterRes.status).toBe(201);
      visitorJar.updateFrom(letterRes);

      const meUnlockedRes = await h.app.request('/api/me', {
        headers: { Cookie: visitorJar.header() },
      });
      const meUnlockedRaw = await meUnlockedRes.text();
      expect(meUnlockedRaw).not.toContain(firstFileName);
      const meUnlocked = visitorMeResponseSchema.parse(JSON.parse(meUnlockedRaw));
      expect(meUnlocked.voiceCapsule.available).toBe(true);
      expect(meUnlocked.voiceCapsule.locked).toBe(false);
      expect(meUnlocked.voiceCapsule.title).toBe('给你的冬夜留言');
      expect(meUnlocked.voiceCapsule.durationSec).toBe(1.5);
      expect(meUnlocked.voiceCapsule.version).toMatch(/^[a-f0-9]{12}$/);

      const fullStream = await h.app.request('/api/voice/stream', {
        headers: { Cookie: visitorJar.header() },
      });
      expect(fullStream.status).toBe(200);
      expect(fullStream.headers.get('accept-ranges')).toBe('bytes');
      expect(fullStream.headers.get('cache-control')).toBe('private, no-store');
      expect(fullStream.headers.get('content-type')).toBe('audio/wav');
      const fullBytes = new Uint8Array(await fullStream.arrayBuffer());
      expect(fullBytes.byteLength).toBe(wav1.byteLength);

      const rangeRes = await h.app.request('/api/voice/stream', {
        headers: {
          Cookie: visitorJar.header(),
          Range: 'bytes=0-15',
        },
      });
      expect(rangeRes.status).toBe(206);
      expect(rangeRes.headers.get('accept-ranges')).toBe('bytes');
      expect(rangeRes.headers.get('content-range')).toBe(`bytes 0-15/${wav1.byteLength}`);
      expect(rangeRes.headers.get('content-length')).toBe('16');
      expect(rangeRes.headers.get('cache-control')).toBe('private, no-store');
      const rangeSlice = new Uint8Array(await rangeRes.arrayBuffer());
      expect(rangeSlice).toEqual(wav1.subarray(0, 16));

      const badRangeRes = await h.app.request('/api/voice/stream', {
        headers: {
          Cookie: visitorJar.header(),
          Range: `bytes=${wav1.byteLength + 10}-${wav1.byteLength + 20}`,
        },
      });
      expect(badRangeRes.status).toBe(416);

      // 6. christmas_only gating: locked on Dec 20, unlocked on Dec 24 & Dec 25
      const patchXmas = await h.app.request('/api/admin/voice', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: adminJar.header() },
        body: JSON.stringify({ triggerMode: 'christmas_only' }),
      });
      expect(patchXmas.status).toBe(200);

      const xmasLocked = await h.app.request('/api/voice/stream', {
        headers: { Cookie: visitorJar.header() },
      });
      expect(xmasLocked.status).toBe(403);
      expect((await xmasLocked.json()).code).toBe(ERROR_CODES.VOICE_LOCKED);

      h.setNow(Date.parse('2026-12-24T20:00:00+08:00'));
      const eveOpen = await h.app.request('/api/voice/stream', {
        headers: { Cookie: visitorJar.header() },
      });
      expect(eveOpen.status).toBe(200);

      h.setNow(Date.parse('2026-12-25T10:00:00+08:00'));
      const dayOpen = await h.app.request('/api/voice/stream', {
        headers: { Cookie: visitorJar.header() },
      });
      expect(dayOpen.status).toBe(200);

      // 7. Disabled state returns 404 publicly, while admin preview still streams 200
      const disableRes = await h.app.request('/api/admin/voice', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: adminJar.header() },
        body: JSON.stringify({ enabled: false }),
      });
      expect(disableRes.status).toBe(200);

      const disabledPublic = await h.app.request('/api/voice/stream', {
        headers: { Cookie: visitorJar.header() },
      });
      expect(disabledPublic.status).toBe(404);
      expect((await disabledPublic.json()).code).toBe(ERROR_CODES.VOICE_NOT_FOUND);

      const adminPreview = await h.app.request('/api/admin/voice/stream', {
        headers: { Cookie: adminJar.header() },
      });
      expect(adminPreview.status).toBe(200);

      // 8. Replacing audio deletes the old disk file cleanly
      const wav2 = buildWavBytes(2.0);
      const replaceForm = new FormData();
      replaceForm.append('audio', new File([wav2], 'v2.wav', { type: 'audio/wav' }));
      replaceForm.append('title', '新版语音');
      replaceForm.append('enabled', 'true');
      replaceForm.append('triggerMode', 'always');

      const replaceRes = await h.app.request('/api/admin/voice', {
        method: 'POST',
        headers: { Cookie: adminJar.header() },
        body: replaceForm,
      });
      expect(replaceRes.status).toBe(201);
      const diskFiles2 = fs.readdirSync(h.config.voicesDir);
      expect(diskFiles2).toHaveLength(1);
      expect(diskFiles2[0]).not.toBe(firstFileName);

      // 9. DELETE clears DB & disk file, and subsequent stream returns 404 immediately
      const delRes = await h.app.request('/api/admin/voice', {
        method: 'DELETE',
        headers: { Cookie: adminJar.header() },
      });
      expect(delRes.status).toBe(200);
      expect(fs.readdirSync(h.config.voicesDir)).toEqual([]);
      expect(h.store.voiceCapsule.getActive()).toBeNull();

      const afterDelStream = await h.app.request('/api/voice/stream', {
        headers: { Cookie: visitorJar.header() },
      });
      expect(afterDelStream.status).toBe(404);
    } finally {
      h.cleanup();
    }
  });

  it('upgrades an existing v2.2 0004 database cleanly and idempotently to 0005', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-voice-mig-'));
    const dbPath = path.join(tmpDir, 'legacy-0004.db');
    try {
      // Bootstrap an older DB containing only migrations 0001..0004
      const legacyMigDir = path.join(tmpDir, 'legacy-migrations');
      fs.mkdirSync(path.join(legacyMigDir, 'meta'), { recursive: true });
      for (const file of [
        '0001_init.sql',
        '0002_ornaments_fields.sql',
        '0003_admin_auth_fields.sql',
        '0004_holiday_exclusives.sql',
      ]) {
        fs.copyFileSync(path.join(MIGRATIONS_DIR, file), path.join(legacyMigDir, file));
      }
      const journal = JSON.parse(
        fs.readFileSync(path.join(MIGRATIONS_DIR, 'meta', '_journal.json'), 'utf8'),
      ) as { version: string; dialect: string; entries: Array<{ idx: number; tag: string }> };
      fs.writeFileSync(
        path.join(legacyMigDir, 'meta', '_journal.json'),
        JSON.stringify({
          ...journal,
          entries: journal.entries.filter((e) => e.idx <= 3),
        }),
      );

      const handle1 = openDatabase(dbPath);
      migrateDatabase(handle1, legacyMigDir);
      expect(handle1.listTables()).not.toContain('voice_capsules');
      handle1.close();

      // Upgrade using current full migrations folder (including 0005)
      const handle2 = openDatabase(dbPath);
      migrateDatabase(handle2);
      migrateDatabase(handle2);
      expect(handle2.listTables()).toContain('voice_capsules');
      expect(handle2.listColumns('voice_capsules')).toEqual(
        expect.arrayContaining([
          'id',
          'title',
          'file_name',
          'mime_type',
          'size_bytes',
          'duration_ms',
          'enabled',
          'trigger_mode',
          'created_at',
          'updated_at',
        ]),
      );
      handle2.close();

      // Sanity check SQLite integrity
      const raw = new Database(dbPath, { readonly: true });
      expect(raw.pragma('integrity_check', { simple: true })).toBe('ok');
      raw.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
