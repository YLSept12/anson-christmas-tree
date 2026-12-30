import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  GINGERBREAD_SCARF_COLORS,
  type GingerbreadScarfColor,
  type OrnamentColor,
  type OrnamentType,
  type QuizConfig,
  VOICE_TRIGGER_MODES,
  type VoiceTriggerMode,
  quizConfigSchema,
} from '@anson-tree/shared';
import { and, asc, count, desc, eq } from 'drizzle-orm';
import type { ServerConfig } from '../config.js';
import type { DatabaseHandle } from './db.js';
import {
  annualGiftClaims,
  annualGingerbread,
  letters,
  ornaments,
  settings,
  voiceCapsules,
} from './schema.js';

export const SETTINGS_KEYS = {
  QUIZ_CONFIG: 'quiz_config',
  CABIN_PASSWORD_HASH: 'cabin_password_hash',
  QUIZ_SECRET: 'quiz_secret',
  DEVICE_SECRET: 'device_secret',
} as const;

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

export interface OrnamentRecord {
  id: string;
  deviceHash: string;
  type: OrnamentType;
  color: OrnamentColor;
  name: string | null;
  anonymous: boolean;
  height: number;
  theta: number;
  radius: number;
  score: number | null;
  system: boolean;
  blessing: string | null;
  photoFile: string | null;
  holidayYear: number | null;
  createdAt: string;
}

export interface AnnualGiftClaimRecord {
  id: string;
  deviceHash: string;
  year: number;
  rewardId: string;
  claimedAt: string;
}

export type ClaimAnnualGiftResult =
  | { readonly ok: true; readonly claim: AnnualGiftClaimRecord }
  | { readonly ok: false; readonly existing: AnnualGiftClaimRecord };

export interface LetterRecord {
  id: string;
  deviceHash: string;
  text: string;
  name: string | null;
  anonymous: boolean;
  createdAt: string;
}

export interface VoiceCapsuleRecord {
  id: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationMs: number;
  enabled: boolean;
  triggerMode: VoiceTriggerMode;
  createdAt: string;
  updatedAt: string;
}

export interface VoiceCapsuleMetaPatch {
  readonly enabled?: boolean | undefined;
  readonly triggerMode?: VoiceTriggerMode | undefined;
  readonly title?: string | undefined;
  readonly updatedAt: string;
}

export interface AnnualGingerbreadRecord {
  readonly year: number;
  readonly name: string;
  readonly scarfColor: GingerbreadScarfColor;
  readonly blessing: string;
  readonly enabled: boolean;
  readonly updatedAt: string;
}

export type InsertOrnamentWithQuotaResult = 'ok' | 'device_limit' | 'total_limit';

export interface AppStore {
  ensureSeeded(): void;
  readonly ornaments: {
    list(): OrnamentRecord[];
    count(): number;
    countByDeviceHash(deviceHash: string): number;
    findById(id: string): OrnamentRecord | null;
    insert(record: OrnamentRecord): void;
    insertWithQuotaCheck(
      record: OrnamentRecord,
      limits: { readonly maxPerDevice: number; readonly maxTotal: number },
    ): InsertOrnamentWithQuotaResult;
    deleteById(id: string): OrnamentRecord | null;
  };
  readonly letters: {
    list(): LetterRecord[];
    count(): number;
    countByDeviceHash(deviceHash: string): number;
    insert(record: LetterRecord): void;
    deleteById(id: string): boolean;
  };
  readonly holidayGifts: {
    findByDeviceAndYear(deviceHash: string, year: number): AnnualGiftClaimRecord | null;
    claimOnce(record: AnnualGiftClaimRecord): ClaimAnnualGiftResult;
    count(): number;
  };
  readonly voiceCapsule: {
    getActive(): VoiceCapsuleRecord | null;
    upsert(record: VoiceCapsuleRecord): { readonly replacedFiles: readonly string[] };
    updateMeta(patch: VoiceCapsuleMetaPatch): VoiceCapsuleRecord | null;
    deleteActive(): { readonly deletedFiles: readonly string[] };
  };
  readonly annualGingerbread: {
    list(): AnnualGingerbreadRecord[];
    findByYear(year: number): AnnualGingerbreadRecord | null;
    upsert(record: AnnualGingerbreadRecord): AnnualGingerbreadRecord;
    deleteByYear(year: number): boolean;
  };
  readonly settings: {
    getRaw(key: string): string | null;
    setRaw(key: string, valueJson: string): void;
    getQuizConfig(): QuizConfig;
    setQuizConfig(quiz: QuizConfig): void;
    getCabinPasswordHash(): string;
    setCabinPasswordHash(hash: string): void;
    getQuizSecret(): string;
    getDeviceSecret(): string;
  };
}

function readJsonFile(filePath: string): unknown {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function mapOrnamentRow(row: typeof ornaments.$inferSelect): OrnamentRecord {
  return {
    id: row.id,
    deviceHash: row.deviceHash,
    type: row.type as OrnamentType,
    color: row.color as OrnamentColor,
    name: row.name,
    anonymous: row.anonymous,
    height: row.height,
    theta: row.angle,
    radius: row.radius,
    score: row.score,
    system: row.system,
    blessing: row.blessing,
    photoFile: row.photoFile,
    holidayYear: row.holidayYear ?? null,
    createdAt: row.createdAt,
  };
}

function mapAnnualGiftClaimRow(row: typeof annualGiftClaims.$inferSelect): AnnualGiftClaimRecord {
  return {
    id: row.id,
    deviceHash: row.deviceHash,
    year: row.year,
    rewardId: row.rewardId,
    claimedAt: row.claimedAt,
  };
}

function isUniqueConstraintError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code ?? '') : '';
  if (code.includes('SQLITE_CONSTRAINT_UNIQUE') || code.includes('SQLITE_CONSTRAINT_PRIMARYKEY')) {
    return true;
  }
  const msg = err instanceof Error ? err.message : '';
  return msg.includes('UNIQUE constraint failed');
}

function mapLetterRow(row: typeof letters.$inferSelect): LetterRecord {
  return {
    id: row.id,
    deviceHash: row.deviceHash,
    text: row.content,
    name: row.name,
    anonymous: row.anonymous,
    createdAt: row.createdAt,
  };
}

function mapVoiceCapsuleRow(row: typeof voiceCapsules.$inferSelect): VoiceCapsuleRecord {
  const triggerMode = VOICE_TRIGGER_MODES.includes(row.triggerMode as VoiceTriggerMode)
    ? (row.triggerMode as VoiceTriggerMode)
    : 'after_letter';
  return {
    id: row.id,
    title: row.title,
    fileName: row.fileName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    durationMs: row.durationMs,
    enabled: row.enabled,
    triggerMode,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapAnnualGingerbreadRow(
  row: typeof annualGingerbread.$inferSelect,
): AnnualGingerbreadRecord {
  const scarfColor = GINGERBREAD_SCARF_COLORS.includes(row.scarfColor as GingerbreadScarfColor)
    ? (row.scarfColor as GingerbreadScarfColor)
    : 'crimson';
  return {
    year: row.year,
    name: row.name,
    scarfColor,
    blessing: row.blessing,
    enabled: row.enabled,
    updatedAt: row.updatedAt,
  };
}

export function createAppStore(dbHandle: DatabaseHandle, config: ServerConfig): AppStore {
  const { db } = dbHandle;

  function getSettingRaw(key: string): string | null {
    const row = db
      .select({ valueJson: settings.valueJson })
      .from(settings)
      .where(eq(settings.key, key))
      .get();
    return row ? row.valueJson : null;
  }

  function setSettingRaw(key: string, valueJson: string): void {
    const updatedAt = new Date().toISOString();
    db.insert(settings)
      .values({ key, valueJson, updatedAt })
      .onConflictDoUpdate({
        target: settings.key,
        set: { valueJson, updatedAt },
      })
      .run();
  }

  function parseJsonStringSetting(key: string): string | null {
    const raw = getSettingRaw(key);
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      return typeof parsed === 'string' && parsed.length > 0 ? parsed : null;
    } catch {
      return null;
    }
  }

  function getOrCreateSecret(key: string, envValue: string): string {
    if (envValue) return envValue;
    const stored = parseJsonStringSetting(key);
    if (stored) return stored;
    const generated = crypto.randomBytes(32).toString('hex');
    setSettingRaw(key, JSON.stringify(generated));
    return generated;
  }

  function loadSeedQuizConfig(): QuizConfig {
    const primary = readJsonFile(config.quizSeedFile);
    const parsedPrimary = quizConfigSchema.safeParse(primary);
    if (parsedPrimary.success) {
      return parsedPrimary.data;
    }
    const fallback = readJsonFile(config.quizExampleFile);
    const parsedFallback = quizConfigSchema.safeParse(fallback);
    if (parsedFallback.success) {
      return parsedFallback.data;
    }
    throw new Error(
      `Failed to load valid quiz seed config from ${config.quizSeedFile} or ${config.quizExampleFile}`,
    );
  }

  function loadSeedCabinHash(): string {
    const fileData = readJsonFile(config.cabinSeedFile);
    if (fileData && typeof fileData === 'object' && 'passwordHash' in fileData) {
      const rawHash = String((fileData as { passwordHash?: unknown }).passwordHash ?? '')
        .trim()
        .toLowerCase();
      if (SHA256_HEX_RE.test(rawHash)) {
        return rawHash;
      }
    }
    if (SHA256_HEX_RE.test(config.cabinPasswordHashEnv)) {
      return config.cabinPasswordHashEnv;
    }
    return '';
  }

  function countOrnaments(): number {
    const row = db.select({ total: count() }).from(ornaments).get();
    return row?.total ?? 0;
  }

  function countLetters(): number {
    const row = db.select({ total: count() }).from(letters).get();
    return row?.total ?? 0;
  }

  function getQuizConfig(): QuizConfig {
    const raw = getSettingRaw(SETTINGS_KEYS.QUIZ_CONFIG);
    if (raw) {
      try {
        const parsed = quizConfigSchema.safeParse(JSON.parse(raw));
        if (parsed.success) return parsed.data;
      } catch {
        // Fall through to re-seed from disk below.
      }
    }
    const seeded = loadSeedQuizConfig();
    setSettingRaw(SETTINGS_KEYS.QUIZ_CONFIG, JSON.stringify(seeded));
    return seeded;
  }

  return {
    ensureSeeded(): void {
      if (countOrnaments() === 0) {
        db.insert(ornaments)
          .values({
            id: 'welcome-santa',
            deviceHash: 'system',
            type: 'star',
            color: 'gold',
            name: '圣诞老人',
            anonymous: false,
            height: 0.62,
            angle: 0.6,
            radius: 0.98,
            score: null,
            system: true,
            blessing: '圣诞快乐！先答对关于我的问题，再把装饰挂上树吧。',
            photoFile: null,
            createdAt: new Date().toISOString(),
          })
          .run();
      }
      // Seed quiz config and persistent signing secrets on first boot.
      getQuizConfig();
      getOrCreateSecret(SETTINGS_KEYS.QUIZ_SECRET, config.quizSecretEnv);
      getOrCreateSecret(SETTINGS_KEYS.DEVICE_SECRET, config.deviceSecretEnv);
    },
    ornaments: {
      list(): OrnamentRecord[] {
        return db
          .select()
          .from(ornaments)
          .orderBy(asc(ornaments.createdAt), asc(ornaments.id))
          .all()
          .map(mapOrnamentRow);
      },
      count: countOrnaments,
      countByDeviceHash(deviceHash: string): number {
        const row = db
          .select({ total: count() })
          .from(ornaments)
          .where(eq(ornaments.deviceHash, deviceHash))
          .get();
        return row?.total ?? 0;
      },
      findById(id: string): OrnamentRecord | null {
        const row = db.select().from(ornaments).where(eq(ornaments.id, id)).get();
        return row ? mapOrnamentRow(row) : null;
      },
      insert(record: OrnamentRecord): void {
        db.insert(ornaments)
          .values({
            id: record.id,
            deviceHash: record.deviceHash,
            type: record.type,
            color: record.color,
            name: record.name,
            anonymous: record.anonymous,
            height: record.height,
            angle: record.theta,
            radius: record.radius,
            score: record.score,
            system: record.system,
            blessing: record.blessing,
            photoFile: record.photoFile,
            holidayYear: record.holidayYear,
            createdAt: record.createdAt,
          })
          .run();
      },
      insertWithQuotaCheck(
        record: OrnamentRecord,
        limits: { readonly maxPerDevice: number; readonly maxTotal: number },
      ): InsertOrnamentWithQuotaResult {
        return db.transaction(
          (tx) => {
            const mine =
              tx
                .select({ total: count() })
                .from(ornaments)
                .where(eq(ornaments.deviceHash, record.deviceHash))
                .get()?.total ?? 0;
            if (mine >= limits.maxPerDevice) {
              return 'device_limit';
            }

            const total = tx.select({ total: count() }).from(ornaments).get()?.total ?? 0;
            if (total >= limits.maxTotal) {
              return 'total_limit';
            }

            tx.insert(ornaments)
              .values({
                id: record.id,
                deviceHash: record.deviceHash,
                type: record.type,
                color: record.color,
                name: record.name,
                anonymous: record.anonymous,
                height: record.height,
                angle: record.theta,
                radius: record.radius,
                score: record.score,
                system: record.system,
                blessing: record.blessing,
                photoFile: record.photoFile,
                holidayYear: record.holidayYear,
                createdAt: record.createdAt,
              })
              .run();
            return 'ok';
          },
          { behavior: 'immediate' },
        );
      },
      deleteById(id: string): OrnamentRecord | null {
        const existing = db.select().from(ornaments).where(eq(ornaments.id, id)).get();
        if (!existing) return null;
        db.delete(ornaments).where(eq(ornaments.id, id)).run();
        return mapOrnamentRow(existing);
      },
    },
    letters: {
      list(): LetterRecord[] {
        return db
          .select()
          .from(letters)
          .orderBy(asc(letters.createdAt), asc(letters.id))
          .all()
          .map(mapLetterRow);
      },
      count: countLetters,
      countByDeviceHash(deviceHash: string): number {
        const row = db
          .select({ total: count() })
          .from(letters)
          .where(eq(letters.deviceHash, deviceHash))
          .get();
        return row?.total ?? 0;
      },
      insert(record: LetterRecord): void {
        db.insert(letters)
          .values({
            id: record.id,
            deviceHash: record.deviceHash,
            content: record.text,
            name: record.name,
            anonymous: record.anonymous,
            createdAt: record.createdAt,
          })
          .run();
      },
      deleteById(id: string): boolean {
        const existing = db
          .select({ id: letters.id })
          .from(letters)
          .where(eq(letters.id, id))
          .get();
        if (!existing) return false;
        db.delete(letters).where(eq(letters.id, id)).run();
        return true;
      },
    },
    holidayGifts: {
      findByDeviceAndYear(deviceHash: string, year: number): AnnualGiftClaimRecord | null {
        const row = db
          .select()
          .from(annualGiftClaims)
          .where(and(eq(annualGiftClaims.deviceHash, deviceHash), eq(annualGiftClaims.year, year)))
          .get();
        return row ? mapAnnualGiftClaimRow(row) : null;
      },
      claimOnce(record: AnnualGiftClaimRecord): ClaimAnnualGiftResult {
        return db.transaction(
          (tx) => {
            const existing = tx
              .select()
              .from(annualGiftClaims)
              .where(
                and(
                  eq(annualGiftClaims.deviceHash, record.deviceHash),
                  eq(annualGiftClaims.year, record.year),
                ),
              )
              .get();
            if (existing) {
              return { ok: false, existing: mapAnnualGiftClaimRow(existing) };
            }
            try {
              tx.insert(annualGiftClaims)
                .values({
                  id: record.id,
                  deviceHash: record.deviceHash,
                  year: record.year,
                  rewardId: record.rewardId,
                  claimedAt: record.claimedAt,
                })
                .run();
              return { ok: true, claim: record };
            } catch (err) {
              if (isUniqueConstraintError(err)) {
                const raced = tx
                  .select()
                  .from(annualGiftClaims)
                  .where(
                    and(
                      eq(annualGiftClaims.deviceHash, record.deviceHash),
                      eq(annualGiftClaims.year, record.year),
                    ),
                  )
                  .get();
                if (raced) {
                  return { ok: false, existing: mapAnnualGiftClaimRow(raced) };
                }
              }
              throw err;
            }
          },
          { behavior: 'immediate' },
        );
      },
      count(): number {
        const row = db.select({ total: count() }).from(annualGiftClaims).get();
        return row?.total ?? 0;
      },
    },
    voiceCapsule: {
      getActive(): VoiceCapsuleRecord | null {
        const row = db
          .select()
          .from(voiceCapsules)
          .orderBy(desc(voiceCapsules.updatedAt), desc(voiceCapsules.createdAt))
          .limit(1)
          .get();
        return row ? mapVoiceCapsuleRow(row) : null;
      },
      upsert(record: VoiceCapsuleRecord): { readonly replacedFiles: readonly string[] } {
        return db.transaction(
          (tx) => {
            const existing = tx
              .select({ fileName: voiceCapsules.fileName })
              .from(voiceCapsules)
              .all();
            const replacedFiles = existing
              .map((row) => row.fileName)
              .filter((file) => file !== record.fileName);
            tx.delete(voiceCapsules).run();
            tx.insert(voiceCapsules)
              .values({
                id: record.id,
                title: record.title,
                fileName: record.fileName,
                mimeType: record.mimeType,
                sizeBytes: record.sizeBytes,
                durationMs: record.durationMs,
                enabled: record.enabled,
                triggerMode: record.triggerMode,
                createdAt: record.createdAt,
                updatedAt: record.updatedAt,
              })
              .run();
            return { replacedFiles };
          },
          { behavior: 'immediate' },
        );
      },
      updateMeta(patch: VoiceCapsuleMetaPatch): VoiceCapsuleRecord | null {
        return db.transaction(
          (tx) => {
            const existing = tx
              .select()
              .from(voiceCapsules)
              .orderBy(desc(voiceCapsules.updatedAt), desc(voiceCapsules.createdAt))
              .limit(1)
              .get();
            if (!existing) return null;
            const nextEnabled = patch.enabled !== undefined ? patch.enabled : existing.enabled;
            const nextTriggerMode =
              patch.triggerMode !== undefined ? patch.triggerMode : existing.triggerMode;
            const nextTitle = patch.title !== undefined ? patch.title : existing.title;
            tx.update(voiceCapsules)
              .set({
                enabled: nextEnabled,
                triggerMode: nextTriggerMode,
                title: nextTitle,
                updatedAt: patch.updatedAt,
              })
              .where(eq(voiceCapsules.id, existing.id))
              .run();
            return mapVoiceCapsuleRow({
              ...existing,
              enabled: nextEnabled,
              triggerMode: nextTriggerMode,
              title: nextTitle,
              updatedAt: patch.updatedAt,
            });
          },
          { behavior: 'immediate' },
        );
      },
      deleteActive(): { readonly deletedFiles: readonly string[] } {
        return db.transaction(
          (tx) => {
            const existing = tx
              .select({ fileName: voiceCapsules.fileName })
              .from(voiceCapsules)
              .all();
            if (existing.length === 0) return { deletedFiles: [] };
            tx.delete(voiceCapsules).run();
            return { deletedFiles: existing.map((row) => row.fileName) };
          },
          { behavior: 'immediate' },
        );
      },
    },
    annualGingerbread: {
      list(): AnnualGingerbreadRecord[] {
        return db
          .select()
          .from(annualGingerbread)
          .orderBy(desc(annualGingerbread.year))
          .all()
          .map(mapAnnualGingerbreadRow);
      },
      findByYear(year: number): AnnualGingerbreadRecord | null {
        const row = db
          .select()
          .from(annualGingerbread)
          .where(eq(annualGingerbread.year, year))
          .get();
        return row ? mapAnnualGingerbreadRow(row) : null;
      },
      upsert(record: AnnualGingerbreadRecord): AnnualGingerbreadRecord {
        db.insert(annualGingerbread)
          .values({
            year: record.year,
            name: record.name,
            scarfColor: record.scarfColor,
            blessing: record.blessing,
            enabled: record.enabled,
            updatedAt: record.updatedAt,
          })
          .onConflictDoUpdate({
            target: annualGingerbread.year,
            set: {
              name: record.name,
              scarfColor: record.scarfColor,
              blessing: record.blessing,
              enabled: record.enabled,
              updatedAt: record.updatedAt,
            },
          })
          .run();
        return record;
      },
      deleteByYear(year: number): boolean {
        const existing = db
          .select({ year: annualGingerbread.year })
          .from(annualGingerbread)
          .where(eq(annualGingerbread.year, year))
          .get();
        if (!existing) return false;
        db.delete(annualGingerbread).where(eq(annualGingerbread.year, year)).run();
        return true;
      },
    },
    settings: {
      getRaw: getSettingRaw,
      setRaw: setSettingRaw,
      getQuizConfig,
      setQuizConfig(quiz: QuizConfig): void {
        const validated = quizConfigSchema.parse(quiz);
        setSettingRaw(SETTINGS_KEYS.QUIZ_CONFIG, JSON.stringify(validated));
      },
      getCabinPasswordHash(): string {
        const stored = parseJsonStringSetting(SETTINGS_KEYS.CABIN_PASSWORD_HASH);
        if (stored && SHA256_HEX_RE.test(stored.toLowerCase())) {
          return stored.toLowerCase();
        }
        return loadSeedCabinHash();
      },
      setCabinPasswordHash(hash: string): void {
        const normalized = hash.trim().toLowerCase();
        if (!SHA256_HEX_RE.test(normalized)) {
          throw new Error(
            'Cabin password hash must be a 64-character lowercase SHA-256 hex digest',
          );
        }
        setSettingRaw(SETTINGS_KEYS.CABIN_PASSWORD_HASH, JSON.stringify(normalized));
      },
      getQuizSecret(): string {
        return getOrCreateSecret(SETTINGS_KEYS.QUIZ_SECRET, config.quizSecretEnv);
      },
      getDeviceSecret(): string {
        return getOrCreateSecret(SETTINGS_KEYS.DEVICE_SECRET, config.deviceSecretEnv);
      },
    },
  };
}
