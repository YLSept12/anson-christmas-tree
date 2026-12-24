import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ORNAMENT_COLORS,
  ORNAMENT_TYPES,
  type OrnamentColor,
  type OrnamentType,
  PHOTO_FILE_RE,
  RADIUS_DEFAULT,
  quizConfigSchema,
} from '@anson-tree/shared';
import { eq } from 'drizzle-orm';
import { hashDeviceId } from '../domain/crypto.js';
import { migrateDatabase, openDatabase } from '../infra/db.js';
import { letters, ornaments, settings } from '../infra/schema.js';
import { SETTINGS_KEYS } from '../infra/store.js';

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const ORNAMENT_TYPE_SET = new Set<string>(ORNAMENT_TYPES);
const ORNAMENT_COLOR_SET = new Set<string>(ORNAMENT_COLORS);

export type SettingMigrationStatus =
  | 'migrated'
  | 'skipped_existing'
  | 'skipped_invalid'
  | 'missing';

export interface MigrateFromV1Options {
  readonly fromDataDir: string;
  readonly fromConfigDir?: string;
  readonly toDataDir: string;
  readonly deviceSecret?: string;
  readonly overwriteSettings?: boolean;
  readonly now?: () => Date;
}

export interface MigrateFromV1Summary {
  readonly dbPath: string;
  readonly ornaments: {
    readonly total: number;
    readonly inserted: number;
    readonly skippedExisting: number;
    readonly skippedInvalid: number;
  };
  readonly letters: {
    readonly total: number;
    readonly inserted: number;
    readonly skippedExisting: number;
    readonly skippedInvalid: number;
  };
  readonly photos: {
    readonly total: number;
    readonly copied: number;
    readonly skippedExisting: number;
    readonly skippedInvalid: number;
  };
  readonly settings: {
    readonly deviceSecret: 'migrated' | 'reused_existing';
    readonly quizSecret: SettingMigrationStatus;
    readonly quizConfig: SettingMigrationStatus;
    readonly cabinPasswordHash: SettingMigrationStatus;
  };
}

interface RawRecord {
  [key: string]: unknown;
}

function isObject(value: unknown): value is RawRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readJsonArray(filePath: string): RawRecord[] {
  if (!fs.existsSync(filePath)) return [];
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
  if (!Array.isArray(raw)) {
    throw new Error(`Expected JSON array in ${path.basename(filePath)}`);
  }
  return raw.filter(isObject);
}

function readJsonFile(filePath: string): unknown {
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
}

function parseJsonStringSetting(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'string' && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function normalizeDeviceHash(
  rawDeviceId: unknown,
  isSystem: boolean,
  deviceSecret: string,
): string {
  if (isSystem || rawDeviceId === 'system') {
    return 'system';
  }
  if (typeof rawDeviceId === 'string' && rawDeviceId.trim().length > 0) {
    return hashDeviceId(deviceSecret, rawDeviceId.trim());
  }
  return 'legacy-unknown';
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return null;
}

function copyPhotoAtomic(srcPath: string, targetDir: string, filename: string): void {
  fs.mkdirSync(targetDir, { recursive: true });
  const destPath = path.resolve(targetDir, filename);
  const resolvedBase = path.resolve(targetDir);
  if (!destPath.startsWith(resolvedBase + path.sep)) {
    throw new Error('Photo target path escapes destination directory');
  }
  const tmpPath = `${destPath}.tmp-${crypto.randomBytes(4).toString('hex')}`;
  try {
    fs.copyFileSync(srcPath, tmpPath);
    fs.renameSync(tmpPath, destPath);
  } catch (err) {
    if (fs.existsSync(tmpPath)) {
      fs.unlinkSync(tmpPath);
    }
    throw err;
  }
}

function parseOrnamentRow(
  raw: RawRecord,
  deviceSecret: string,
  fallbackIso: string,
): typeof ornaments.$inferInsert | null {
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const type = typeof raw.type === 'string' ? raw.type : '';
  const color = typeof raw.color === 'string' ? raw.color : '';
  const height = toFiniteNumber(raw.height);
  const angle = toFiniteNumber(raw.theta) ?? toFiniteNumber(raw.angle);

  if (!id || !ORNAMENT_TYPE_SET.has(type) || !ORNAMENT_COLOR_SET.has(color)) {
    return null;
  }
  if (height === null || angle === null) {
    return null;
  }

  const radius = toFiniteNumber(raw.radius) ?? RADIUS_DEFAULT;
  const system = raw.system === true || id === 'welcome-santa';
  const anonymous = raw.anonymous === true;
  const rawName = typeof raw.name === 'string' ? raw.name.trim() : '';
  const name = anonymous ? null : rawName.length > 0 ? rawName : null;
  const score = typeof raw.score === 'number' && Number.isInteger(raw.score) ? raw.score : null;
  const rawBlessing = typeof raw.blessing === 'string' ? raw.blessing.trim() : '';
  const blessing = rawBlessing.length > 0 ? rawBlessing : null;
  const rawPhotoFile = typeof raw.photoFile === 'string' ? raw.photoFile.trim() : '';
  const photoFile = type === 'photo' && PHOTO_FILE_RE.test(rawPhotoFile) ? rawPhotoFile : null;
  const rawCreatedAt = typeof raw.createdAt === 'string' ? raw.createdAt.trim() : '';
  const createdAt = rawCreatedAt.length > 0 ? rawCreatedAt : fallbackIso;

  return {
    id,
    deviceHash: normalizeDeviceHash(raw.deviceId, system, deviceSecret),
    type: type as OrnamentType,
    color: color as OrnamentColor,
    name,
    anonymous,
    height,
    angle,
    radius,
    score,
    system,
    blessing,
    photoFile,
    createdAt,
  };
}

function parseLetterRow(
  raw: RawRecord,
  deviceSecret: string,
  fallbackIso: string,
): typeof letters.$inferInsert | null {
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const content =
    typeof raw.text === 'string' ? raw.text : typeof raw.content === 'string' ? raw.content : '';

  if (!id || content.trim().length === 0) {
    return null;
  }

  const anonymous = raw.anonymous === true;
  const rawName = typeof raw.name === 'string' ? raw.name.trim() : '';
  const name = anonymous ? null : rawName.length > 0 ? rawName : null;
  const rawCreatedAt = typeof raw.createdAt === 'string' ? raw.createdAt.trim() : '';
  const createdAt = rawCreatedAt.length > 0 ? rawCreatedAt : fallbackIso;

  return {
    id,
    deviceHash: normalizeDeviceHash(raw.deviceId, false, deviceSecret),
    content,
    name,
    anonymous,
    createdAt,
  };
}

export function runMigrateFromV1(options: MigrateFromV1Options): MigrateFromV1Summary {
  const fromDataDir = path.resolve(options.fromDataDir);
  const fromConfigDir = options.fromConfigDir ? path.resolve(options.fromConfigDir) : undefined;
  const toDataDir = path.resolve(options.toDataDir);
  const overwriteSettings = options.overwriteSettings === true;
  const dbPath = path.join(toDataDir, 'xtree.db');
  const nowIso = (options.now?.() ?? new Date()).toISOString();

  fs.mkdirSync(toDataDir, { recursive: true });

  const rawOrnaments = readJsonArray(path.join(fromDataDir, 'ornaments.json'));
  const rawLetters = readJsonArray(path.join(fromDataDir, 'letters.json'));

  const quizSecretFile = path.join(fromDataDir, '.quiz-secret');
  const legacyQuizSecret = fs.existsSync(quizSecretFile)
    ? fs.readFileSync(quizSecretFile, 'utf8').trim()
    : '';

  let quizConfigStatus: SettingMigrationStatus = 'missing';
  let validatedQuizJson: string | null = null;
  if (fromConfigDir) {
    const quizFile = path.join(fromConfigDir, 'quiz.json');
    if (fs.existsSync(quizFile)) {
      try {
        const parsed = quizConfigSchema.safeParse(readJsonFile(quizFile));
        if (parsed.success) {
          validatedQuizJson = JSON.stringify(parsed.data);
        } else {
          quizConfigStatus = 'skipped_invalid';
        }
      } catch {
        quizConfigStatus = 'skipped_invalid';
      }
    }
  }

  let cabinHashStatus: SettingMigrationStatus = 'missing';
  let validatedCabinHash: string | null = null;
  if (fromConfigDir) {
    const cabinFile = path.join(fromConfigDir, 'cabin.json');
    if (fs.existsSync(cabinFile)) {
      try {
        const parsed = readJsonFile(cabinFile);
        const rawHash =
          isObject(parsed) && typeof parsed.passwordHash === 'string'
            ? parsed.passwordHash.trim().toLowerCase()
            : '';
        if (SHA256_HEX_RE.test(rawHash)) {
          validatedCabinHash = rawHash;
        } else {
          cabinHashStatus = 'skipped_invalid';
        }
      } catch {
        cabinHashStatus = 'skipped_invalid';
      }
    }
  }

  let ornamentsInserted = 0;
  let ornamentsSkippedExisting = 0;
  let ornamentsSkippedInvalid = 0;
  let lettersInserted = 0;
  let lettersSkippedExisting = 0;
  let lettersSkippedInvalid = 0;
  let deviceSecretStatus: 'migrated' | 'reused_existing' = 'reused_existing';
  let quizSecretStatus: SettingMigrationStatus = legacyQuizSecret ? 'migrated' : 'missing';

  const dbHandle = openDatabase(dbPath);
  try {
    migrateDatabase(dbHandle);

    dbHandle.db.transaction((tx) => {
      const existingDeviceSecretRow = tx
        .select({ valueJson: settings.valueJson })
        .from(settings)
        .where(eq(settings.key, SETTINGS_KEYS.DEVICE_SECRET))
        .get();
      let deviceSecret = parseJsonStringSetting(existingDeviceSecretRow?.valueJson);
      if (!deviceSecret) {
        const seedSecret = options.deviceSecret?.trim() || process.env.DEVICE_SECRET?.trim() || '';
        deviceSecret = seedSecret || crypto.randomBytes(32).toString('hex');
        tx.insert(settings)
          .values({
            key: SETTINGS_KEYS.DEVICE_SECRET,
            valueJson: JSON.stringify(deviceSecret),
            updatedAt: nowIso,
          })
          .onConflictDoNothing()
          .run();
        deviceSecretStatus = 'migrated';
      }

      const writeSetting = (key: string, valueJson: string): SettingMigrationStatus => {
        if (overwriteSettings) {
          tx.insert(settings)
            .values({ key, valueJson, updatedAt: nowIso })
            .onConflictDoUpdate({
              target: settings.key,
              set: { valueJson, updatedAt: nowIso },
            })
            .run();
          return 'migrated';
        }
        const res = tx
          .insert(settings)
          .values({ key, valueJson, updatedAt: nowIso })
          .onConflictDoNothing()
          .run();
        return res.changes > 0 ? 'migrated' : 'skipped_existing';
      };

      if (legacyQuizSecret) {
        quizSecretStatus = writeSetting(
          SETTINGS_KEYS.QUIZ_SECRET,
          JSON.stringify(legacyQuizSecret),
        );
      }

      if (validatedQuizJson !== null) {
        quizConfigStatus = writeSetting(SETTINGS_KEYS.QUIZ_CONFIG, validatedQuizJson);
      }

      if (validatedCabinHash !== null) {
        cabinHashStatus = writeSetting(
          SETTINGS_KEYS.CABIN_PASSWORD_HASH,
          JSON.stringify(validatedCabinHash),
        );
      }

      for (const raw of rawOrnaments) {
        const row = parseOrnamentRow(raw, deviceSecret, nowIso);
        if (!row) {
          ornamentsSkippedInvalid += 1;
          continue;
        }
        const res = tx.insert(ornaments).values(row).onConflictDoNothing().run();
        if (res.changes > 0) {
          ornamentsInserted += 1;
        } else {
          ornamentsSkippedExisting += 1;
        }
      }

      for (const raw of rawLetters) {
        const row = parseLetterRow(raw, deviceSecret, nowIso);
        if (!row) {
          lettersSkippedInvalid += 1;
          continue;
        }
        const res = tx.insert(letters).values(row).onConflictDoNothing().run();
        if (res.changes > 0) {
          lettersInserted += 1;
        } else {
          lettersSkippedExisting += 1;
        }
      }
    });
  } finally {
    dbHandle.close();
  }

  // Copy validated photo files atomically after the DB transaction commits.
  const srcPhotosDir = path.join(fromDataDir, 'photos');
  const destPhotosDir = path.join(toDataDir, 'photos');
  let photosTotal = 0;
  let photosCopied = 0;
  let photosSkippedExisting = 0;
  let photosSkippedInvalid = 0;

  if (fs.existsSync(srcPhotosDir) && fs.statSync(srcPhotosDir).isDirectory()) {
    const entries = fs.readdirSync(srcPhotosDir, { withFileTypes: true }).sort((a, b) => {
      return a.name.localeCompare(b.name);
    });
    for (const entry of entries) {
      photosTotal += 1;
      if (!entry.isFile() || !PHOTO_FILE_RE.test(entry.name)) {
        photosSkippedInvalid += 1;
        continue;
      }
      const destPath = path.join(destPhotosDir, entry.name);
      if (fs.existsSync(destPath)) {
        photosSkippedExisting += 1;
        continue;
      }
      copyPhotoAtomic(path.join(srcPhotosDir, entry.name), destPhotosDir, entry.name);
      photosCopied += 1;
    }
  }

  return {
    dbPath,
    ornaments: {
      total: rawOrnaments.length,
      inserted: ornamentsInserted,
      skippedExisting: ornamentsSkippedExisting,
      skippedInvalid: ornamentsSkippedInvalid,
    },
    letters: {
      total: rawLetters.length,
      inserted: lettersInserted,
      skippedExisting: lettersSkippedExisting,
      skippedInvalid: lettersSkippedInvalid,
    },
    photos: {
      total: photosTotal,
      copied: photosCopied,
      skippedExisting: photosSkippedExisting,
      skippedInvalid: photosSkippedInvalid,
    },
    settings: {
      deviceSecret: deviceSecretStatus,
      quizSecret: quizSecretStatus,
      quizConfig: quizConfigStatus,
      cabinPasswordHash: cabinHashStatus,
    },
  };
}

export function formatMigrationSummary(summary: MigrateFromV1Summary): string {
  const lines = [
    `Migration from v1 complete (${summary.dbPath}):`,
    `  ornaments: ${summary.ornaments.inserted} inserted, ${summary.ornaments.skippedExisting} skipped (existing), ${summary.ornaments.skippedInvalid} skipped (invalid) / ${summary.ornaments.total} total`,
    `  letters:   ${summary.letters.inserted} inserted, ${summary.letters.skippedExisting} skipped (existing), ${summary.letters.skippedInvalid} skipped (invalid) / ${summary.letters.total} total`,
    `  photos:    ${summary.photos.copied} copied, ${summary.photos.skippedExisting} skipped (existing), ${summary.photos.skippedInvalid} skipped (invalid) / ${summary.photos.total} total`,
    `  settings:  device_secret=${summary.settings.deviceSecret}, quiz_secret=${summary.settings.quizSecret}, quiz_config=${summary.settings.quizConfig}, cabin_password_hash=${summary.settings.cabinPasswordHash}`,
  ];
  if (
    summary.settings.quizConfig === 'skipped_existing' ||
    summary.settings.quizSecret === 'skipped_existing'
  ) {
    lines.push(
      '  hint:      existing quiz_config/quiz_secret were preserved; pass --overwrite-settings to replace seeded defaults with v1 values',
    );
  }
  return lines.join('\n');
}

function readArgValue(args: string[], flag: string): string | undefined {
  const eqPrefix = `${flag}=`;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg) continue;
    if (arg === flag) {
      return args[i + 1];
    }
    if (arg.startsWith(eqPrefix)) {
      return arg.slice(eqPrefix.length);
    }
  }
  return undefined;
}

const isDirectExecution =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  const args = process.argv.slice(2);
  const fromDataDir = readArgValue(args, '--from-data') ?? process.env.FROM_DATA_DIR ?? '';
  const fromConfigDir = readArgValue(args, '--from-config') ?? process.env.FROM_CONFIG_DIR;
  const toDataDir =
    readArgValue(args, '--to-data') ?? process.env.DATA_DIR ?? path.join(process.cwd(), 'data');
  const overwriteSettings = args.includes('--overwrite-settings');

  if (!fromDataDir) {
    console.error(
      'Usage: migrate-from-v1 --from-data <v1-data-dir> [--from-config <v1-config-dir>] [--to-data <v2-data-dir>] [--overwrite-settings]',
    );
    process.exit(1);
  }

  const summary = runMigrateFromV1({
    fromDataDir,
    ...(fromConfigDir ? { fromConfigDir } : {}),
    toDataDir,
    overwriteSettings,
  });
  console.log(formatMigrationSummary(summary));
}
