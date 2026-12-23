import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PHOTO_FILE_RE, PHOTO_MIME } from '@anson-tree/shared';

export type PhotoLookupError = 'invalid' | 'forbidden' | 'not_found';

export interface PhotoStatResult {
  readonly ok: true;
  readonly filePath: string;
  readonly size: number;
  readonly mime: string;
}

export interface PhotoStatError {
  readonly ok: false;
  readonly reason: PhotoLookupError;
}

export interface PhotoStorage {
  readonly dir: string;
  writeAtomic(filename: string, bytes: Uint8Array): Promise<void>;
  remove(filename: string): Promise<void>;
  resolveSafe(filename: string): PhotoStatResult | PhotoStatError;
  readBytes(filePath: string): Promise<Buffer>;
}

export function createPhotoStorage(photosDir: string): PhotoStorage {
  const baseDir = path.resolve(photosDir);

  return {
    dir: baseDir,
    async writeAtomic(filename: string, bytes: Uint8Array): Promise<void> {
      if (!PHOTO_FILE_RE.test(filename)) {
        throw new Error('Invalid photo filename');
      }
      await fs.promises.mkdir(baseDir, { recursive: true });
      const target = path.resolve(baseDir, filename);
      if (!target.startsWith(baseDir + path.sep)) {
        throw new Error('Photo path escapes storage root');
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
      if (!PHOTO_FILE_RE.test(filename)) return;
      const target = path.resolve(baseDir, filename);
      if (!target.startsWith(baseDir + path.sep)) return;
      await fs.promises.unlink(target).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== 'ENOENT') throw err;
      });
    },
    resolveSafe(filename: string): PhotoStatResult | PhotoStatError {
      if (!PHOTO_FILE_RE.test(filename)) {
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
      const ext = filename.split('.').pop() as keyof typeof PHOTO_MIME | undefined;
      const mime = ext ? PHOTO_MIME[ext] : 'application/octet-stream';
      return { ok: true, filePath: target, size: stat.size, mime };
    },
    async readBytes(filePath: string): Promise<Buffer> {
      return fs.promises.readFile(filePath);
    },
  };
}
