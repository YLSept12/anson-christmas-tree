import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const KEEP_TEST_SHOTS = process.env.KEEP_TEST_SHOTS === '1';

export interface ShotDirHandle {
  readonly dir: string;
  readonly cleanup: () => void;
}

/**
 * Allocate a directory for Playwright screenshots.
 * Defaults to an OS temp directory deleted in afterAll so routine test runs
 * leave `test-shots/` clean. Set `KEEP_TEST_SHOTS=1` to keep shots on disk.
 */
export function createShotDir(subdir: string): ShotDirHandle {
  if (KEEP_TEST_SHOTS) {
    const dir = path.join(process.cwd(), 'test-shots', subdir);
    fs.mkdirSync(dir, { recursive: true });
    return { dir, cleanup: () => {} };
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `xtree-shots-${subdir}-`));
  return {
    dir,
    cleanup: () => {
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
