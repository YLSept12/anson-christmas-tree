import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { VOICE_FILE_RE, VOICE_MIME_BY_EXT, type VoiceAudioExt } from '@anson-tree/shared';

export type VoiceLookupError = 'invalid' | 'forbidden' | 'not_found';

export interface VoiceStatResult {
  readonly ok: true;
  readonly filePath: string;
  readonly size: number;
  readonly mime: string;
}

export interface VoiceStatError {
  readonly ok: false;
  readonly reason: VoiceLookupError;
}

export interface VoiceStorage {
  readonly dir: string;
  writeAtomic(filename: string, bytes: Uint8Array): Promise<void>;
  remove(filename: string): Promise<void>;
  resolveSafe(filename: string): VoiceStatResult | VoiceStatError;
  readBytes(filePath: string): Promise<Buffer>;
  readRange(filePath: string, start: number, endInclusive: number): Promise<Buffer>;
}

export function createVoiceStorage(voicesDir: string): VoiceStorage {
  const baseDir = path.resolve(voicesDir);

  return {
    dir: baseDir,
    async writeAtomic(filename: string, bytes: Uint8Array): Promise<void> {
      if (!VOICE_FILE_RE.test(filename)) {
        throw new Error('Invalid voice filename');
      }
      await fs.promises.mkdir(baseDir, { recursive: true });
      const target = path.resolve(baseDir, filename);
      if (!target.startsWith(baseDir + path.sep)) {
        throw new Error('Voice path escapes storage root');
      }
      const tmp = `${target}.tmp-${crypto.randomBytes(4).toString('hex')}`;
      try {
        await fs.promises.writeFile(tmp, bytes);
        await fs.promises.rename(tmp, target);
      } catch (err) {
        await fs.promises.unlink(tmp).catch(() => {});
        throw err;
      }
    },
    async remove(filename: string): Promise<void> {
      if (!VOICE_FILE_RE.test(filename)) return;
      const target = path.resolve(baseDir, filename);
      if (!target.startsWith(baseDir + path.sep)) return;
      await fs.promises.unlink(target).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== 'ENOENT') throw err;
      });
    },
    resolveSafe(filename: string): VoiceStatResult | VoiceStatError {
      if (!VOICE_FILE_RE.test(filename)) {
        return { ok: false, reason: 'invalid' };
      }
      const target = path.resolve(baseDir, filename);
      if (!target.startsWith(baseDir + path.sep)) {
        return { ok: false, reason: 'forbidden' };
      }
      let stat: fs.Stats;
      try {
        stat = fs.statSync(target);
      } catch {
        return { ok: false, reason: 'not_found' };
      }
      if (!stat.isFile()) {
        return { ok: false, reason: 'not_found' };
      }
      const ext = filename.split('.').pop() as VoiceAudioExt | undefined;
      const mime = ext ? VOICE_MIME_BY_EXT[ext] : 'application/octet-stream';
      return { ok: true, filePath: target, size: stat.size, mime };
    },
    async readBytes(filePath: string): Promise<Buffer> {
      return fs.promises.readFile(filePath);
    },
    async readRange(filePath: string, start: number, endInclusive: number): Promise<Buffer> {
      const length = endInclusive - start + 1;
      if (length <= 0) return Buffer.alloc(0);
      const handle = await fs.promises.open(filePath, 'r');
      try {
        const buffer = Buffer.allocUnsafe(length);
        let totalRead = 0;
        while (totalRead < length) {
          const { bytesRead } = await handle.read(
            buffer,
            totalRead,
            length - totalRead,
            start + totalRead,
          );
          if (bytesRead === 0) break;
          totalRead += bytesRead;
        }
        return totalRead === length ? buffer : buffer.subarray(0, totalRead);
      } finally {
        await handle.close();
      }
    },
  };
}
