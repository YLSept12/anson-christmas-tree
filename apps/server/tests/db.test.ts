import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { migrateDatabase, openDatabase } from '../src/infra/db.js';
import { letters, ornaments, settings } from '../src/infra/schema.js';

const EXPECTED_TABLES = [
  'admin_credentials',
  'admin_passkeys',
  'admin_recovery_codes',
  'admin_sessions',
  'annual_gift_claims',
  'annual_gingerbread',
  'letters',
  'ornaments',
  'settings',
  'voice_capsules',
];

const EXPECTED_ORNAMENT_COLUMNS = [
  'id',
  'device_hash',
  'type',
  'color',
  'name',
  'anonymous',
  'height',
  'angle',
  'radius',
  'score',
  'system',
  'blessing',
  'photo_file',
  'holiday_year',
  'created_at',
];

describe('SQLite + Drizzle database handle', () => {
  it('migrates all 7 tables and 0002 ornament columns idempotently in memory', () => {
    const handle = openDatabase(':memory:');
    try {
      expect(handle.mode).toBe('memory');
      expect(handle.foreignKeysEnabled()).toBe(true);
      expect(handle.ping()).toBe(true);

      migrateDatabase(handle);
      migrateDatabase(handle);

      const tables = handle.listTables();
      for (const expected of EXPECTED_TABLES) {
        expect(tables).toContain(expected);
      }

      const ornCols = handle.listColumns('ornaments');
      expect(ornCols).toEqual(expect.arrayContaining(EXPECTED_ORNAMENT_COLUMNS));
      expect(ornCols).toHaveLength(EXPECTED_ORNAMENT_COLUMNS.length);

      const adminCredCols = handle.listColumns('admin_credentials');
      expect(adminCredCols).toEqual(
        expect.arrayContaining([
          'id',
          'password_hash',
          'totp_secret',
          'totp_last_step',
          'initialized',
          'updated_at',
        ]),
      );

      handle.db
        .insert(ornaments)
        .values({
          id: 'orn-1',
          deviceHash: 'hash-a',
          type: 'star',
          color: 'gold',
          name: 'Anson',
          anonymous: false,
          height: 0.62,
          angle: 0.6,
          radius: 0.98,
          score: 8,
          system: false,
          blessing: null,
          photoFile: null,
          createdAt: '2026-12-23T00:00:00.000Z',
        })
        .run();

      handle.db
        .insert(letters)
        .values({
          id: 'let-1',
          deviceHash: 'hash-a',
          content: '圣诞快乐',
          name: null,
          anonymous: true,
          createdAt: '2026-12-23T00:00:00.000Z',
        })
        .run();

      handle.db
        .insert(settings)
        .values({
          key: 'quiz_config',
          valueJson: '{"passScore":5,"questions":[]}',
          updatedAt: '2026-12-23T00:00:00.000Z',
        })
        .run();

      const fetchedOrn = handle.db.select().from(ornaments).where(eq(ornaments.id, 'orn-1')).get();
      expect(fetchedOrn?.color).toBe('gold');
      expect(fetchedOrn?.radius).toBe(0.98);
      expect(fetchedOrn?.score).toBe(8);
      expect(fetchedOrn?.system).toBe(false);

      const fetchedLetter = handle.db.select().from(letters).where(eq(letters.id, 'let-1')).get();
      expect(fetchedLetter?.anonymous).toBe(true);
      expect(fetchedLetter?.content).toBe('圣诞快乐');

      const fetchedSetting = handle.db
        .select()
        .from(settings)
        .where(eq(settings.key, 'quiz_config'))
        .get();
      expect(fetchedSetting?.key).toBe('quiz_config');
    } finally {
      handle.close();
    }

    expect(handle.ping()).toBe(false);
  });

  it('enables WAL mode for file-backed databases', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtree-db-test-'));
    const dbPath = path.join(tmpDir, 'test.db');
    const handle = openDatabase(dbPath);
    try {
      expect(handle.mode).toBe('file');
      expect(handle.journalMode()).toBe('wal');
      expect(handle.foreignKeysEnabled()).toBe(true);
      migrateDatabase(handle);
      expect(handle.listTables()).toEqual(expect.arrayContaining(EXPECTED_TABLES));
      expect(handle.listColumns('ornaments')).toEqual(
        expect.arrayContaining(EXPECTED_ORNAMENT_COLUMNS),
      );
    } finally {
      handle.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
