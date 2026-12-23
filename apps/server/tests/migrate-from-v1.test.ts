import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { formatMigrationSummary, runMigrateFromV1 } from '../src/cli/migrate-from-v1.js';
import { hashDeviceId, sha256Hex } from '../src/domain/crypto.js';
import { migrateDatabase, openDatabase } from '../src/infra/db.js';
import { letters, ornaments, settings } from '../src/infra/schema.js';
import { SETTINGS_KEYS } from '../src/infra/store.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('migrate-from-v1 CLI', () => {
  it('migrates ornaments, letters, photos, and settings idempotently without leaking secrets', () => {
    const fromDataDir = makeTempDir('xtree-v1-data-');
    const fromConfigDir = makeTempDir('xtree-v1-config-');
    const toDataDir = makeTempDir('xtree-v2-data-');
    const photosDir = path.join(fromDataDir, 'photos');
    fs.mkdirSync(photosDir, { recursive: true });

    const validPhotoName = '12345678-1234-4234-8234-1234567890ab.jpg';
    const validPhotoBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
    fs.writeFileSync(path.join(photosDir, validPhotoName), validPhotoBytes);
    fs.writeFileSync(path.join(photosDir, 'not-a-valid-photo.txt'), 'ignore-me');
    fs.writeFileSync(path.join(photosDir, '../escape.jpg'.replace('../', 'bad_')), 'ignore-me');

    const secretQuizTokenKey = 'super-secret-v1-quiz-hmac-key-never-print';
    const rawDeviceId = 'legacy-device-id-abcdef0123456789';
    const secretLetterText = '这是绝对不能出现在迁移日志里的私密信件正文';
    const cabinHash = sha256Hex('241225');
    const fixedDeviceSecret = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    fs.writeFileSync(path.join(fromDataDir, '.quiz-secret'), `${secretQuizTokenKey}\n`, 'utf8');
    fs.writeFileSync(
      path.join(fromDataDir, 'ornaments.json'),
      JSON.stringify([
        {
          id: 'welcome-santa',
          type: 'star',
          color: 'gold',
          name: '圣诞老人',
          anonymous: false,
          height: 0.62,
          theta: 0.6,
          radius: 0.98,
          system: true,
          blessing: '欢迎来到圣诞树',
          deviceId: 'system',
          createdAt: '2026-12-01T00:00:00.000Z',
        },
        {
          id: 'orn-photo-1',
          type: 'photo',
          color: 'red',
          name: '小明',
          anonymous: false,
          height: 0.48,
          theta: 1.25,
          radius: 1.0,
          score: 8,
          photoFile: validPhotoName,
          deviceId: rawDeviceId,
          createdAt: '2026-12-02T12:00:00.000Z',
        },
        {
          id: 'orn-anon-1',
          type: 'ball',
          color: 'silver',
          name: '不该被保留的名字',
          anonymous: true,
          height: 0.35,
          theta: 2.1,
          deviceId: rawDeviceId,
          createdAt: '2026-12-03T12:00:00.000Z',
        },
        {
          id: 'orn-invalid-1',
          type: 'unknown-shape',
          color: 'red',
          height: 0.5,
          theta: 0.1,
        },
      ]),
      'utf8',
    );
    fs.writeFileSync(
      path.join(fromDataDir, 'letters.json'),
      JSON.stringify([
        {
          id: 'let-1',
          text: secretLetterText,
          name: '老朋友',
          anonymous: false,
          deviceId: rawDeviceId,
          createdAt: '2026-12-04T08:30:00.000Z',
        },
        {
          id: 'let-anon',
          text: '匿名祝福',
          name: '隐去姓名',
          anonymous: true,
          deviceId: rawDeviceId,
          createdAt: '2026-12-04T09:00:00.000Z',
        },
        {
          id: 'let-invalid',
          text: '   ',
        },
      ]),
      'utf8',
    );
    fs.writeFileSync(
      path.join(fromConfigDir, 'quiz.json'),
      JSON.stringify({
        passScore: 1,
        questions: [
          {
            id: 'q1',
            text: '圣诞节是几月几日？',
            options: [
              { id: 'a', text: '12月25日' },
              { id: 'b', text: '1月1日' },
            ],
            answer: 'a',
          },
        ],
      }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(fromConfigDir, 'cabin.json'),
      JSON.stringify({ passwordHash: cabinHash }),
      'utf8',
    );

    const first = runMigrateFromV1({
      fromDataDir,
      fromConfigDir,
      toDataDir,
      deviceSecret: fixedDeviceSecret,
    });

    expect(first.ornaments).toEqual({
      total: 4,
      inserted: 3,
      skippedExisting: 0,
      skippedInvalid: 1,
    });
    expect(first.letters).toEqual({
      total: 3,
      inserted: 2,
      skippedExisting: 0,
      skippedInvalid: 1,
    });
    expect(first.photos).toEqual({
      total: 3,
      copied: 1,
      skippedExisting: 0,
      skippedInvalid: 2,
    });
    expect(first.settings).toEqual({
      deviceSecret: 'migrated',
      quizSecret: 'migrated',
      quizConfig: 'migrated',
      cabinPasswordHash: 'migrated',
    });

    const summaryText = formatMigrationSummary(first);
    expect(summaryText).not.toContain(secretLetterText);
    expect(summaryText).not.toContain(secretQuizTokenKey);
    expect(summaryText).not.toContain(cabinHash);
    expect(summaryText).not.toContain(rawDeviceId);

    // Verify copied photo bytes and absence of invalid files
    const targetPhotoPath = path.join(toDataDir, 'photos', validPhotoName);
    expect(fs.existsSync(targetPhotoPath)).toBe(true);
    expect(fs.readFileSync(targetPhotoPath).equals(validPhotoBytes)).toBe(true);
    expect(fs.readdirSync(path.join(toDataDir, 'photos'))).toEqual([validPhotoName]);

    // Verify DB records, hashes, anonymity stripping, and settings encoding
    const expectedHash = hashDeviceId(fixedDeviceSecret, rawDeviceId);
    const dbHandle = openDatabase(first.dbPath);
    try {
      migrateDatabase(dbHandle);
      const ornamentRows = dbHandle.db.select().from(ornaments).all();
      expect(ornamentRows).toHaveLength(3);

      const photoOrn = ornamentRows.find((r) => r.id === 'orn-photo-1');
      expect(photoOrn?.deviceHash).toBe(expectedHash);
      expect(photoOrn?.deviceHash).not.toBe(rawDeviceId);
      expect(photoOrn?.photoFile).toBe(validPhotoName);
      expect(photoOrn?.score).toBe(8);

      const anonOrn = ornamentRows.find((r) => r.id === 'orn-anon-1');
      expect(anonOrn?.anonymous).toBe(true);
      expect(anonOrn?.name).toBeNull();

      const sysOrn = ornamentRows.find((r) => r.id === 'welcome-santa');
      expect(sysOrn?.deviceHash).toBe('system');
      expect(sysOrn?.blessing).toBe('欢迎来到圣诞树');

      const letterRows = dbHandle.db.select().from(letters).all();
      expect(letterRows).toHaveLength(2);
      const namedLetter = letterRows.find((r) => r.id === 'let-1');
      expect(namedLetter?.content).toBe(secretLetterText);
      expect(namedLetter?.deviceHash).toBe(expectedHash);
      const anonLetter = letterRows.find((r) => r.id === 'let-anon');
      expect(anonLetter?.name).toBeNull();

      const settingsRows = dbHandle.db.select().from(settings).all();
      const map = new Map(settingsRows.map((r) => [r.key, JSON.parse(r.valueJson) as unknown]));
      expect(map.get(SETTINGS_KEYS.DEVICE_SECRET)).toBe(fixedDeviceSecret);
      expect(map.get(SETTINGS_KEYS.QUIZ_SECRET)).toBe(secretQuizTokenKey);
      expect(map.get(SETTINGS_KEYS.CABIN_PASSWORD_HASH)).toBe(cabinHash);
      expect(map.get(SETTINGS_KEYS.QUIZ_CONFIG)).toMatchObject({ passScore: 1 });
    } finally {
      dbHandle.close();
    }

    // Second run must be 100% idempotent with zero duplicates or overwrites.
    const second = runMigrateFromV1({
      fromDataDir,
      fromConfigDir,
      toDataDir,
      deviceSecret: fixedDeviceSecret,
    });
    expect(second.ornaments).toEqual({
      total: 4,
      inserted: 0,
      skippedExisting: 3,
      skippedInvalid: 1,
    });
    expect(second.letters).toEqual({
      total: 3,
      inserted: 0,
      skippedExisting: 2,
      skippedInvalid: 1,
    });
    expect(second.photos).toEqual({
      total: 3,
      copied: 0,
      skippedExisting: 1,
      skippedInvalid: 2,
    });
    expect(second.settings).toEqual({
      deviceSecret: 'reused_existing',
      quizSecret: 'skipped_existing',
      quizConfig: 'skipped_existing',
      cabinPasswordHash: 'skipped_existing',
    });
  });

  it('rejects invalid cabin password hash and invalid quiz config cleanly', () => {
    const fromDataDir = makeTempDir('xtree-v1-bad-data-');
    const fromConfigDir = makeTempDir('xtree-v1-bad-config-');
    const toDataDir = makeTempDir('xtree-v2-bad-data-');

    fs.writeFileSync(
      path.join(fromConfigDir, 'cabin.json'),
      JSON.stringify({ passwordHash: 'plaintext-not-a-sha256-hash' }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(fromConfigDir, 'quiz.json'),
      JSON.stringify({ passScore: 5, questions: [] }),
      'utf8',
    );

    const summary = runMigrateFromV1({ fromDataDir, fromConfigDir, toDataDir });
    expect(summary.settings.cabinPasswordHash).toBe('skipped_invalid');
    expect(summary.settings.quizConfig).toBe('skipped_invalid');
    expect(summary.settings.quizSecret).toBe('missing');

    const dbHandle = openDatabase(summary.dbPath);
    try {
      const rows = dbHandle.db.select().from(settings).all();
      const keys = rows.map((r) => r.key);
      expect(keys).not.toContain(SETTINGS_KEYS.CABIN_PASSWORD_HASH);
      expect(keys).not.toContain(SETTINGS_KEYS.QUIZ_CONFIG);
      expect(keys).toContain(SETTINGS_KEYS.DEVICE_SECRET);
    } finally {
      dbHandle.close();
    }
  });
});
