import {
  MAX_VOICE_BYTES,
  MAX_VOICE_DURATION_SEC,
  MIN_VOICE_DURATION_SEC,
  VOICE_MIME_BY_EXT,
  type VoiceAudioExt,
} from '@anson-tree/shared';

export type VoiceAudioInspectionResult =
  | {
      readonly ok: true;
      readonly ext: VoiceAudioExt;
      readonly mimeType: string;
      readonly durationMs: number;
    }
  | { readonly ok: false; readonly reason: 'too_large' }
  | { readonly ok: false; readonly reason: 'invalid_audio' }
  | { readonly ok: false; readonly reason: 'too_long'; readonly durationMs: number };

const MIN_DURATION_MS = Math.round(MIN_VOICE_DURATION_SEC * 1000);
const MAX_DURATION_MS = Math.round(MAX_VOICE_DURATION_SEC * 1000);

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  if (offset < 0 || offset + length > bytes.length) return '';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(bytes[offset + i] ?? 0);
  }
  return out;
}

function readU16LE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) |
      ((bytes[offset + 1] ?? 0) << 8) |
      ((bytes[offset + 2] ?? 0) << 16) |
      ((bytes[offset + 3] ?? 0) << 24)) >>>
    0
  );
}

function readU64LE(bytes: Uint8Array, offset: number): bigint {
  const lo = BigInt(readU32LE(bytes, offset));
  const hi = BigInt(readU32LE(bytes, offset + 4));
  return lo | (hi << 32n);
}

function readU32BE(bytes: Uint8Array, offset: number): number {
  return (
    (((bytes[offset] ?? 0) << 24) |
      ((bytes[offset + 1] ?? 0) << 16) |
      ((bytes[offset + 2] ?? 0) << 8) |
      (bytes[offset + 3] ?? 0)) >>>
    0
  );
}

function readU64BE(bytes: Uint8Array, offset: number): number {
  const hi = readU32BE(bytes, offset);
  const lo = readU32BE(bytes, offset + 4);
  return hi * 4294967296 + lo;
}

function readI16BE(bytes: Uint8Array, offset: number): number {
  const val = ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
  return val >= 0x8000 ? val - 0x10000 : val;
}

// ---------- WAV (RIFF / WAVE) ----------
function parseWavDurationMs(bytes: Uint8Array): number | null {
  if (bytes.length < 44) return null;
  if (readAscii(bytes, 0, 4) !== 'RIFF' || readAscii(bytes, 8, 4) !== 'WAVE') return null;

  let offset = 12;
  let hasFmt = false;
  let byteRate = 0;
  let dataBytes = -1;

  while (offset + 8 <= bytes.length) {
    const id = readAscii(bytes, offset, 4);
    const size = readU32LE(bytes, offset + 4);
    const bodyStart = offset + 8;

    if (id === 'fmt ') {
      if (size < 16 || bodyStart + 16 > bytes.length) return null;
      const audioFormat = readU16LE(bytes, bodyStart);
      const numChannels = readU16LE(bytes, bodyStart + 2);
      const sampleRate = readU32LE(bytes, bodyStart + 4);
      const parsedByteRate = readU32LE(bytes, bodyStart + 8);
      const blockAlign = readU16LE(bytes, bodyStart + 12);
      const bitsPerSample = readU16LE(bytes, bodyStart + 14);

      const validFormat =
        audioFormat === 1 ||
        audioFormat === 3 ||
        audioFormat === 6 ||
        audioFormat === 7 ||
        audioFormat === 0xfffe;
      if (
        !validFormat ||
        numChannels < 1 ||
        numChannels > 8 ||
        sampleRate < 8000 ||
        sampleRate > 192_000 ||
        parsedByteRate <= 0 ||
        blockAlign < 1 ||
        bitsPerSample < 8
      ) {
        return null;
      }
      // Reject forged byteRate that contradicts sampleRate * blockAlign on uncompressed WAV.
      const expectedByteRate = sampleRate * blockAlign;
      if (expectedByteRate > 0 && Math.abs(parsedByteRate - expectedByteRate) > blockAlign * 2) {
        return null;
      }
      hasFmt = true;
      byteRate = parsedByteRate;
    } else if (id === 'data') {
      // Reject truncated buffers claiming a larger data chunk than actually present.
      if (size === 0 || bodyStart + size > bytes.length) return null;
      dataBytes = size;
    }

    const paddedSize = size + (size & 1);
    const next = bodyStart + paddedSize;
    if (next <= offset || next > bytes.length + 1) break;
    offset = next;
  }

  if (!hasFmt || byteRate <= 0 || dataBytes <= 0) return null;
  return Math.round((dataBytes / byteRate) * 1000);
}

// ---------- Ogg (Opus / Vorbis) ----------
function parseOggDurationMs(bytes: Uint8Array): number | null {
  if (bytes.length < 28 || readAscii(bytes, 0, 4) !== 'OggS') return null;

  let offset = 0;
  let sampleRate = 0;
  let preSkip = 0;
  let codecFound = false;
  let lastGranule = -1n;
  let firstAudioGranule = -1n;
  let pageCount = 0;

  while (offset + 27 <= bytes.length) {
    if (readAscii(bytes, offset, 4) !== 'OggS') break;
    const version = bytes[offset + 4] ?? 255;
    if (version !== 0) return null;

    const granuleRaw = readU64LE(bytes, offset + 6);
    const segCount = bytes[offset + 26] ?? 0;
    const segTableStart = offset + 27;
    if (segTableStart + segCount > bytes.length) return null;

    let bodySize = 0;
    for (let i = 0; i < segCount; i++) {
      bodySize += bytes[segTableStart + i] ?? 0;
    }
    const bodyStart = segTableStart + segCount;
    if (bodyStart + bodySize > bytes.length) return null;

    pageCount += 1;

    if (!codecFound && bodySize >= 19 && readAscii(bytes, bodyStart, 8) === 'OpusHead') {
      const channels = bytes[bodyStart + 9] ?? 0;
      if (channels < 1 || channels > 8) return null;
      preSkip = readU16LE(bytes, bodyStart + 10);
      sampleRate = 48_000;
      codecFound = true;
    } else if (
      !codecFound &&
      bodySize >= 30 &&
      bytes[bodyStart] === 0x01 &&
      readAscii(bytes, bodyStart + 1, 6) === 'vorbis'
    ) {
      const channels = bytes[bodyStart + 11] ?? 0;
      const rate = readU32LE(bytes, bodyStart + 12);
      if (channels < 1 || channels > 8 || rate < 8000 || rate > 192_000) return null;
      sampleRate = rate;
      preSkip = 0;
      codecFound = true;
    }

    // 0xFFFFFFFFFFFFFFFF (-1) indicates no packets finished on this page.
    if (granuleRaw !== 0xffffffffffffffffn && granuleRaw > 0n) {
      if (firstAudioGranule < 0n) firstAudioGranule = granuleRaw;
      if (granuleRaw > lastGranule) lastGranule = granuleRaw;
    }

    offset = bodyStart + bodySize;
  }

  if (!codecFound || sampleRate <= 0 || pageCount < 2 || lastGranule <= 0n) return null;
  const effectiveSamples = lastGranule > BigInt(preSkip) ? lastGranule - BigInt(preSkip) : 0n;
  if (effectiveSamples <= 0n) return null;
  return Math.round((Number(effectiveSamples) / sampleRate) * 1000);
}

// ---------- WebM / Matroska (EBML) ----------
interface EbmlElementHeader {
  readonly id: number;
  readonly size: number;
  readonly unknownSize: boolean;
  readonly dataStart: number;
  readonly dataEnd: number;
}

function readVintId(bytes: Uint8Array, offset: number): { id: number; length: number } | null {
  if (offset >= bytes.length) return null;
  const first = bytes[offset] ?? 0;
  if (first === 0) return null;
  let mask = 0x80;
  let length = 1;
  while (length <= 4 && (first & mask) === 0) {
    mask >>= 1;
    length += 1;
  }
  if (length > 4 || offset + length > bytes.length) return null;
  let id = 0;
  for (let i = 0; i < length; i++) {
    id = id * 256 + (bytes[offset + i] ?? 0);
  }
  return { id, length };
}

function readVintSize(
  bytes: Uint8Array,
  offset: number,
): { value: number; length: number; unknown: boolean } | null {
  if (offset >= bytes.length) return null;
  const first = bytes[offset] ?? 0;
  if (first === 0) return null;
  let mask = 0x80;
  let length = 1;
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1;
    length += 1;
  }
  if (length > 8 || offset + length > bytes.length) return null;

  const firstVal = first & (mask - 1);
  let allOnes = firstVal === mask - 1;
  let value = firstVal;
  for (let i = 1; i < length; i++) {
    const b = bytes[offset + i] ?? 0;
    if (b !== 0xff) allOnes = false;
    value = value * 256 + b;
  }
  return { value, length, unknown: allOnes };
}

function readEbmlElement(
  bytes: Uint8Array,
  offset: number,
  limit: number,
): EbmlElementHeader | null {
  if (offset >= limit) return null;
  const idInfo = readVintId(bytes, offset);
  if (!idInfo) return null;
  const sizeInfo = readVintSize(bytes, offset + idInfo.length);
  if (!sizeInfo) return null;
  const dataStart = offset + idInfo.length + sizeInfo.length;
  if (dataStart > limit) return null;
  const dataEnd = sizeInfo.unknown ? limit : Math.min(limit, dataStart + sizeInfo.value);
  return {
    id: idInfo.id,
    size: sizeInfo.unknown ? limit - dataStart : sizeInfo.value,
    unknownSize: sizeInfo.unknown,
    dataStart,
    dataEnd,
  };
}

function readEbmlUint(bytes: Uint8Array, start: number, end: number): number {
  let value = 0;
  for (let i = start; i < end; i++) {
    value = value * 256 + (bytes[i] ?? 0);
  }
  return value;
}

function readEbmlFloat(bytes: Uint8Array, start: number, end: number): number | null {
  const len = end - start;
  const view = new DataView(bytes.buffer, bytes.byteOffset + start, len);
  if (len === 4) {
    const val = view.getFloat32(0, false);
    return Number.isFinite(val) ? val : null;
  }
  if (len === 8) {
    const val = view.getFloat64(0, false);
    return Number.isFinite(val) ? val : null;
  }
  return null;
}

const EBML_TOP_LEVEL_IDS = new Set([
  0x114d9b74, // SeekHead
  0x1549a966, // Info
  0x1654ae6b, // Tracks
  0x1f43b675, // Cluster
  0x1c53bb6b, // Cues
  0x1941a469, // Attachments
  0x1043a770, // Chapters
  0x1254c367, // Tags
]);

function parseWebmDurationMs(bytes: Uint8Array): number | null {
  if (bytes.length < 16) return null;
  const headerEl = readEbmlElement(bytes, 0, bytes.length);
  if (!headerEl || headerEl.id !== 0x1a45dfa3 || headerEl.unknownSize) return null;

  let docType = '';
  let hPos = headerEl.dataStart;
  while (hPos < headerEl.dataEnd) {
    const child = readEbmlElement(bytes, hPos, headerEl.dataEnd);
    if (!child) return null;
    if (child.id === 0x4282) {
      docType = readAscii(bytes, child.dataStart, child.dataEnd - child.dataStart)
        .replace(/\0+$/, '')
        .toLowerCase();
    }
    if (child.dataEnd <= hPos) break;
    hPos = child.dataEnd;
  }
  if (docType !== 'webm' && docType !== 'matroska') return null;

  const segmentEl = readEbmlElement(bytes, headerEl.dataEnd, bytes.length);
  if (!segmentEl || segmentEl.id !== 0x18538067) return null;

  let timestampScale = 1_000_000;
  let headerDurationTicks: number | null = null;
  let hasAudioTrack = false;
  let hasTracksElement = false;
  let defaultDurationNs = 0;

  let minBlockTs = Number.POSITIVE_INFINITY;
  let maxBlockTs = Number.NEGATIVE_INFINITY;
  let prevBlockTs = Number.NEGATIVE_INFINITY;
  let lastBlockGapTicks = 0;
  let lastExplicitBlockDurTicks = 0;
  let blockCount = 0;

  let pos = segmentEl.dataStart;
  const segEnd = segmentEl.dataEnd;

  while (pos < segEnd) {
    const el = readEbmlElement(bytes, pos, segEnd);
    if (!el) break;

    if (el.id === 0x1549a966) {
      // Info
      let infoPos = el.dataStart;
      while (infoPos < el.dataEnd) {
        const sub = readEbmlElement(bytes, infoPos, el.dataEnd);
        if (!sub) break;
        if (sub.id === 0x2ad7b1 && sub.dataEnd - sub.dataStart <= 8) {
          const parsedScale = readEbmlUint(bytes, sub.dataStart, sub.dataEnd);
          if (parsedScale > 0) timestampScale = parsedScale;
        } else if (sub.id === 0x4489) {
          const dur = readEbmlFloat(bytes, sub.dataStart, sub.dataEnd);
          if (dur !== null && dur >= 0) headerDurationTicks = dur;
        }
        if (sub.dataEnd <= infoPos) break;
        infoPos = sub.dataEnd;
      }
      pos = el.dataEnd;
    } else if (el.id === 0x1654ae6b) {
      // Tracks
      hasTracksElement = true;
      let trPos = el.dataStart;
      while (trPos < el.dataEnd) {
        const entry = readEbmlElement(bytes, trPos, el.dataEnd);
        if (!entry) break;
        if (entry.id === 0xae) {
          let trackType = 0;
          let trackDefaultDur = 0;
          let ePos = entry.dataStart;
          while (ePos < entry.dataEnd) {
            const field = readEbmlElement(bytes, ePos, entry.dataEnd);
            if (!field) break;
            if (field.id === 0x83 && field.dataEnd - field.dataStart <= 4) {
              trackType = readEbmlUint(bytes, field.dataStart, field.dataEnd);
            } else if (field.id === 0x23e383 && field.dataEnd - field.dataStart <= 8) {
              trackDefaultDur = readEbmlUint(bytes, field.dataStart, field.dataEnd);
            }
            if (field.dataEnd <= ePos) break;
            ePos = field.dataEnd;
          }
          if (trackType === 2) {
            hasAudioTrack = true;
            if (trackDefaultDur > 0) defaultDurationNs = trackDefaultDur;
          }
        }
        if (entry.dataEnd <= trPos) break;
        trPos = entry.dataEnd;
      }
      pos = el.dataEnd;
    } else if (el.id === 0x1f43b675) {
      // Cluster (may have unknown size in MediaRecorder streams)
      let clusterTs = 0;
      let cPos = el.dataStart;
      const cLimit = el.dataEnd;
      while (cPos < cLimit) {
        const peekId = readVintId(bytes, cPos);
        if (!peekId) break;
        if (el.unknownSize && EBML_TOP_LEVEL_IDS.has(peekId.id)) {
          break;
        }
        const sub = readEbmlElement(bytes, cPos, cLimit);
        if (!sub) break;

        if (sub.id === 0xe7 && sub.dataEnd - sub.dataStart <= 8) {
          clusterTs = readEbmlUint(bytes, sub.dataStart, sub.dataEnd);
        } else if (sub.id === 0xa3) {
          // SimpleBlock: track VINT + int16BE relTs + flags
          const trVint = readVintSize(bytes, sub.dataStart);
          if (trVint && sub.dataStart + trVint.length + 3 <= sub.dataEnd) {
            const relTs = readI16BE(bytes, sub.dataStart + trVint.length);
            const absTs = clusterTs + relTs;
            if (blockCount > 0 && absTs > prevBlockTs) {
              lastBlockGapTicks = absTs - prevBlockTs;
            }
            prevBlockTs = absTs;
            if (absTs < minBlockTs) minBlockTs = absTs;
            if (absTs > maxBlockTs) maxBlockTs = absTs;
            blockCount += 1;
          }
        } else if (sub.id === 0xa0) {
          // BlockGroup: contains Block (0xA1) and optional BlockDuration (0x9B)
          let bgPos = sub.dataStart;
          let bgBlockDur = 0;
          while (bgPos < sub.dataEnd) {
            const bgChild = readEbmlElement(bytes, bgPos, sub.dataEnd);
            if (!bgChild) break;
            if (bgChild.id === 0xa1) {
              const trVint = readVintSize(bytes, bgChild.dataStart);
              if (trVint && bgChild.dataStart + trVint.length + 3 <= bgChild.dataEnd) {
                const relTs = readI16BE(bytes, bgChild.dataStart + trVint.length);
                const absTs = clusterTs + relTs;
                if (blockCount > 0 && absTs > prevBlockTs) {
                  lastBlockGapTicks = absTs - prevBlockTs;
                }
                prevBlockTs = absTs;
                if (absTs < minBlockTs) minBlockTs = absTs;
                if (absTs > maxBlockTs) maxBlockTs = absTs;
                blockCount += 1;
              }
            } else if (bgChild.id === 0x9b && bgChild.dataEnd - bgChild.dataStart <= 8) {
              bgBlockDur = readEbmlUint(bytes, bgChild.dataStart, bgChild.dataEnd);
            }
            if (bgChild.dataEnd <= bgPos) break;
            bgPos = bgChild.dataEnd;
          }
          if (bgBlockDur > 0) {
            lastExplicitBlockDurTicks = bgBlockDur;
          }
        }

        if (sub.dataEnd <= cPos) break;
        cPos = sub.dataEnd;
      }
      pos = el.unknownSize ? cPos : el.dataEnd;
    } else {
      if (el.unknownSize) break;
      pos = el.dataEnd;
    }

    if (pos <= segmentEl.dataStart) break;
  }

  if (!hasTracksElement || !hasAudioTrack || blockCount === 0) return null;

  const scaleToMs = timestampScale / 1_000_000;
  const headerDurationMs =
    headerDurationTicks !== null && headerDurationTicks > 0 ? headerDurationTicks * scaleToMs : 0;

  let tailTicks = 0;
  if (lastExplicitBlockDurTicks > 0) {
    tailTicks = lastExplicitBlockDurTicks;
  } else if (defaultDurationNs > 0) {
    tailTicks = defaultDurationNs / timestampScale;
  } else if (lastBlockGapTicks > 0) {
    tailTicks = Math.min(lastBlockGapTicks, Math.round(120 / Math.max(0.001, scaleToMs)));
  } else {
    tailTicks = 20 / Math.max(0.001, scaleToMs);
  }

  const startBase = minBlockTs >= 0 && minBlockTs * scaleToMs < 2000 ? 0 : minBlockTs;
  const clusterDurationMs = Math.max(0, maxBlockTs - startBase + tailTicks) * scaleToMs;

  // Use the greater of header duration and scanned Cluster/Block span to defeat forged short headers.
  const durationMs = Math.round(Math.max(headerDurationMs, clusterDurationMs));
  return durationMs > 0 ? durationMs : null;
}

// ---------- MP4 / M4A (ISO BMFF) ----------
const VALID_MP4_BRANDS = new Set([
  'M4A ',
  'M4B ',
  'mp41',
  'mp42',
  'isom',
  'iso2',
  'iso5',
  'iso6',
  'qt  ',
  'dash',
  'avc1',
]);

interface IsoBox {
  readonly type: string;
  readonly dataStart: number;
  readonly end: number;
}

function readIsoBox(bytes: Uint8Array, offset: number, limit: number): IsoBox | null {
  if (offset + 8 > limit) return null;
  let size = readU32BE(bytes, offset);
  const type = readAscii(bytes, offset + 4, 4);
  let headerSize = 8;

  if (size === 1) {
    if (offset + 16 > limit) return null;
    size = readU64BE(bytes, offset + 8);
    headerSize = 16;
  } else if (size === 0) {
    size = limit - offset;
  }

  if (size < headerSize || offset + size > limit) return null;
  return {
    type,
    dataStart: offset + headerSize,
    end: offset + size,
  };
}

function parseMvhdDurationMs(bytes: Uint8Array, start: number, end: number): number {
  if (end - start < 24) return 0;
  const version = bytes[start] ?? 255;
  if (version === 0) {
    const timescale = readU32BE(bytes, start + 12);
    const duration = readU32BE(bytes, start + 16);
    if (timescale <= 0) return 0;
    return (duration / timescale) * 1000;
  }
  if (version === 1 && end - start >= 36) {
    const timescale = readU32BE(bytes, start + 20);
    const duration = readU64BE(bytes, start + 24);
    if (timescale <= 0) return 0;
    return (duration / timescale) * 1000;
  }
  return 0;
}

function parseMdhd(
  bytes: Uint8Array,
  start: number,
  end: number,
): { timescale: number; duration: number } | null {
  if (end - start < 24) return null;
  const version = bytes[start] ?? 255;
  if (version === 0) {
    const timescale = readU32BE(bytes, start + 12);
    const duration = readU32BE(bytes, start + 16);
    return timescale > 0 ? { timescale, duration } : null;
  }
  if (version === 1 && end - start >= 36) {
    const timescale = readU32BE(bytes, start + 20);
    const duration = readU64BE(bytes, start + 24);
    return timescale > 0 ? { timescale, duration } : null;
  }
  return null;
}

function parseSttsTotalTicks(bytes: Uint8Array, start: number, end: number): number {
  if (end - start < 8) return 0;
  const entryCount = readU32BE(bytes, start + 4);
  if (start + 8 + entryCount * 8 > end) return 0;
  let total = 0;
  for (let i = 0; i < entryCount; i++) {
    const entryOffset = start + 8 + i * 8;
    const sampleCount = readU32BE(bytes, entryOffset);
    const sampleDelta = readU32BE(bytes, entryOffset + 4);
    total += sampleCount * sampleDelta;
  }
  return total;
}

function parseMp4DurationMs(bytes: Uint8Array): number | null {
  if (bytes.length < 24) return null;
  const ftyp = readIsoBox(bytes, 0, bytes.length);
  if (!ftyp || ftyp.type !== 'ftyp' || ftyp.end - ftyp.dataStart < 8) return null;

  let brandOk = VALID_MP4_BRANDS.has(readAscii(bytes, ftyp.dataStart, 4));
  for (let p = ftyp.dataStart + 8; p + 4 <= ftyp.end && !brandOk; p += 4) {
    if (VALID_MP4_BRANDS.has(readAscii(bytes, p, 4))) {
      brandOk = true;
    }
  }
  if (!brandOk) return null;

  let mvhdMs = 0;
  let maxAudioDurationMs = 0;
  let hasAudioTrack = false;

  let offset = ftyp.end;
  while (offset + 8 <= bytes.length) {
    const box = readIsoBox(bytes, offset, bytes.length);
    if (!box) break;
    if (box.type === 'moov') {
      let mPos = box.dataStart;
      while (mPos + 8 <= box.end) {
        const child = readIsoBox(bytes, mPos, box.end);
        if (!child) break;
        if (child.type === 'mvhd') {
          mvhdMs = Math.max(mvhdMs, parseMvhdDurationMs(bytes, child.dataStart, child.end));
        } else if (child.type === 'trak') {
          let tPos = child.dataStart;
          while (tPos + 8 <= child.end) {
            const tChild = readIsoBox(bytes, tPos, child.end);
            if (!tChild) break;
            if (tChild.type === 'mdia') {
              let isAudio = false;
              let mdhd: { timescale: number; duration: number } | null = null;
              let sttsTicks = 0;

              let mdPos = tChild.dataStart;
              while (mdPos + 8 <= tChild.end) {
                const mdChild = readIsoBox(bytes, mdPos, tChild.end);
                if (!mdChild) break;
                if (mdChild.type === 'hdlr' && mdChild.end - mdChild.dataStart >= 12) {
                  if (readAscii(bytes, mdChild.dataStart + 8, 4) === 'soun') {
                    isAudio = true;
                  }
                } else if (mdChild.type === 'mdhd') {
                  mdhd = parseMdhd(bytes, mdChild.dataStart, mdChild.end);
                } else if (mdChild.type === 'minf') {
                  let minfPos = mdChild.dataStart;
                  while (minfPos + 8 <= mdChild.end) {
                    const minfChild = readIsoBox(bytes, minfPos, mdChild.end);
                    if (!minfChild) break;
                    if (minfChild.type === 'stbl') {
                      let stPos = minfChild.dataStart;
                      while (stPos + 8 <= minfChild.end) {
                        const stChild = readIsoBox(bytes, stPos, minfChild.end);
                        if (!stChild) break;
                        if (stChild.type === 'stts') {
                          sttsTicks = parseSttsTotalTicks(bytes, stChild.dataStart, stChild.end);
                        }
                        stPos = stChild.end;
                      }
                    }
                    minfPos = minfChild.end;
                  }
                }
                mdPos = mdChild.end;
              }

              if (isAudio && mdhd) {
                hasAudioTrack = true;
                const mdhdMs = (mdhd.duration / mdhd.timescale) * 1000;
                const sttsMs = (sttsTicks / mdhd.timescale) * 1000;
                maxAudioDurationMs = Math.max(maxAudioDurationMs, mdhdMs, sttsMs);
              }
            }
            tPos = tChild.end;
          }
        }
        mPos = child.end;
      }
    }
    offset = box.end;
  }

  if (!hasAudioTrack) return null;
  const durationMs = Math.round(Math.max(mvhdMs, maxAudioDurationMs));
  return durationMs > 0 ? durationMs : null;
}

// ---------- MP3 (MPEG 1/2/2.5 Layer III frame-by-frame) ----------
const MPEG1_L3_BITRATES = [
  0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0,
] as const;
const MPEG2_L3_BITRATES = [
  0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0,
] as const;
const MPEG1_SAMPLE_RATES = [44_100, 48_000, 32_000] as const;
const MPEG2_SAMPLE_RATES = [22_050, 24_000, 16_000] as const;
const MPEG25_SAMPLE_RATES = [11_025, 12_000, 8_000] as const;

interface Mp3FrameInfo {
  readonly frameSize: number;
  readonly durationMs: number;
}

function parseMp3FrameHeader(bytes: Uint8Array, offset: number): Mp3FrameInfo | null {
  if (offset + 4 > bytes.length) return null;
  const b0 = bytes[offset] ?? 0;
  const b1 = bytes[offset + 1] ?? 0;
  const b2 = bytes[offset + 2] ?? 0;
  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return null;

  const versionBits = (b1 >> 3) & 0x03;
  const layerBits = (b1 >> 1) & 0x03;
  if (versionBits === 1 || layerBits !== 1) return null; // Layer III only

  const bitrateIdx = (b2 >> 4) & 0x0f;
  const sampleRateIdx = (b2 >> 2) & 0x03;
  const padding = (b2 >> 1) & 0x01;
  if (bitrateIdx === 0 || bitrateIdx === 15 || sampleRateIdx === 3) return null;

  const isMpeg1 = versionBits === 3;
  const bitrateKbps = isMpeg1
    ? (MPEG1_L3_BITRATES[bitrateIdx] ?? 0)
    : (MPEG2_L3_BITRATES[bitrateIdx] ?? 0);
  const sampleRate = isMpeg1
    ? (MPEG1_SAMPLE_RATES[sampleRateIdx] ?? 0)
    : versionBits === 2
      ? (MPEG2_SAMPLE_RATES[sampleRateIdx] ?? 0)
      : (MPEG25_SAMPLE_RATES[sampleRateIdx] ?? 0);
  if (bitrateKbps <= 0 || sampleRate <= 0) return null;

  const samplesPerFrame = isMpeg1 ? 1152 : 576;
  const coeff = isMpeg1 ? 144 : 72;
  const frameSize = Math.floor((coeff * bitrateKbps * 1000) / sampleRate) + padding;
  if (frameSize < 4 || offset + frameSize > bytes.length) return null;

  return {
    frameSize,
    durationMs: (samplesPerFrame / sampleRate) * 1000,
  };
}

function parseMp3DurationMs(bytes: Uint8Array): number | null {
  if (bytes.length < 32) return null;

  let offset = 0;
  if (readAscii(bytes, 0, 3) === 'ID3' && bytes.length >= 10) {
    const flags = bytes[5] ?? 0;
    const s0 = bytes[6] ?? 0;
    const s1 = bytes[7] ?? 0;
    const s2 = bytes[8] ?? 0;
    const s3 = bytes[9] ?? 0;
    if ((s0 | s1 | s2 | s3) & 0x80) return null;
    const tagSize = (s0 << 21) | (s1 << 14) | (s2 << 7) | s3;
    offset = 10 + tagSize + (flags & 0x10 ? 10 : 0);
    if (offset >= bytes.length) return null;
  }

  let limit = bytes.length;
  if (limit >= 128 && readAscii(bytes, limit - 128, 3) === 'TAG') {
    limit -= 128;
  }

  // Locate first valid consecutive frame pair within a bounded lead-in window.
  const searchLimit = Math.min(limit - 4, offset + 4096);
  let firstOffset = -1;
  while (offset <= searchLimit) {
    const first = parseMp3FrameHeader(bytes, offset);
    if (first && offset + first.frameSize <= limit) {
      const second = parseMp3FrameHeader(bytes, offset + first.frameSize);
      if (second && offset + first.frameSize + second.frameSize <= limit) {
        firstOffset = offset;
        break;
      }
    }
    offset += 1;
  }
  if (firstOffset < 0) return null;

  let totalMs = 0;
  let frames = 0;
  let pos = firstOffset;
  while (pos + 4 <= limit) {
    const frame = parseMp3FrameHeader(bytes, pos);
    if (!frame || pos + frame.frameSize > limit) break;
    totalMs += frame.durationMs;
    frames += 1;
    pos += frame.frameSize;
  }

  if (frames < 2 || totalMs <= 0) return null;
  return Math.round(totalMs);
}

// ---------- Public inspector ----------
export function inspectVoiceAudio(bytes: Uint8Array): VoiceAudioInspectionResult {
  if (bytes.byteLength === 0) {
    return { ok: false, reason: 'invalid_audio' };
  }
  if (bytes.byteLength > MAX_VOICE_BYTES) {
    return { ok: false, reason: 'too_large' };
  }

  let ext: VoiceAudioExt | null = null;
  let durationMs: number | null = null;

  if (
    bytes.length >= 12 &&
    readAscii(bytes, 0, 4) === 'RIFF' &&
    readAscii(bytes, 8, 4) === 'WAVE'
  ) {
    ext = 'wav';
    durationMs = parseWavDurationMs(bytes);
  } else if (bytes.length >= 4 && readAscii(bytes, 0, 4) === 'OggS') {
    ext = 'ogg';
    durationMs = parseOggDurationMs(bytes);
  } else if (
    bytes.length >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    ext = 'webm';
    durationMs = parseWebmDurationMs(bytes);
  } else if (bytes.length >= 12 && readAscii(bytes, 4, 4) === 'ftyp') {
    ext = 'm4a';
    durationMs = parseMp4DurationMs(bytes);
  } else {
    const mp3Ms = parseMp3DurationMs(bytes);
    if (mp3Ms !== null) {
      ext = 'mp3';
      durationMs = mp3Ms;
    }
  }

  if (!ext || durationMs === null || !Number.isFinite(durationMs) || durationMs < MIN_DURATION_MS) {
    return { ok: false, reason: 'invalid_audio' };
  }

  if (durationMs > MAX_DURATION_MS) {
    return { ok: false, reason: 'too_long', durationMs };
  }

  return {
    ok: true,
    ext,
    mimeType: VOICE_MIME_BY_EXT[ext],
    durationMs,
  };
}
