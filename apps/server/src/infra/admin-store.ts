import crypto from 'node:crypto';
import type { AdminPasskeyInfo } from '@anson-tree/shared';
import { and, asc, count, eq, isNull } from 'drizzle-orm';
import { sha256Hex } from '../domain/crypto.js';
import type { DatabaseHandle } from './db.js';
import { adminCredentials, adminPasskeys, adminRecoveryCodes, adminSessions } from './schema.js';

const ADMIN_SINGLETON_ID = 1;

export interface AdminCredentialsRecord {
  readonly id: number;
  readonly passwordHash: string | null;
  readonly totpSecret: string | null;
  readonly totpLastStep: number | null;
  readonly initialized: boolean;
  readonly updatedAt: string;
}

export interface AdminPasskeyRecord {
  readonly credentialId: string;
  readonly publicKey: string;
  readonly counter: number;
  readonly transports: string[];
  readonly label: string | null;
  readonly createdAt: string;
}

export interface AdminSessionRecord {
  readonly idHash: string;
  readonly expiresAt: string;
  readonly createdAt: string;
  readonly userAgent: string | null;
}

export interface AdminResetSummary {
  readonly credentialsDeleted: number;
  readonly passkeysDeleted: number;
  readonly recoveryCodesDeleted: number;
  readonly sessionsDeleted: number;
}

export interface AdminStore {
  getCredentials(): AdminCredentialsRecord | null;
  completeSetup(input: {
    readonly passwordHash: string;
    readonly totpSecret: string;
    readonly totpLastStep: number;
    readonly recoveryCodeHashes: readonly string[];
    readonly nowIso: string;
  }): void;
  updateTotpLastStep(step: number, nowIso: string): void;
  countUnusedRecoveryCodes(): number;
  consumeRecoveryCode(codeHash: string, nowIso: string): boolean;

  listPasskeys(): AdminPasskeyRecord[];
  listPasskeyInfos(): AdminPasskeyInfo[];
  countPasskeys(): number;
  findPasskey(credentialId: string): AdminPasskeyRecord | null;
  insertPasskey(record: {
    readonly credentialId: string;
    readonly publicKey: string;
    readonly counter: number;
    readonly transports: readonly string[];
    readonly label: string | null;
    readonly createdAt: string;
  }): void;
  updatePasskeyCounter(credentialId: string, newCounter: number): void;
  deletePasskey(credentialId: string): boolean;

  createSession(input: {
    readonly rawToken: string;
    readonly expiresAt: string;
    readonly createdAt: string;
    readonly userAgent: string | null;
  }): AdminSessionRecord;
  findValidSession(rawToken: string, nowIso: string): AdminSessionRecord | null;
  deleteSession(rawToken: string): void;
  deleteAllSessions(): void;
  purgeExpiredSessions(nowIso: string): number;

  resetAdminAuth(): AdminResetSummary;
}

function parseTransports(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function mapPasskeyRow(row: typeof adminPasskeys.$inferSelect): AdminPasskeyRecord {
  return {
    credentialId: row.credentialId,
    publicKey: row.publicKey,
    counter: row.counter,
    transports: parseTransports(row.transports),
    label: row.label,
    createdAt: row.createdAt,
  };
}

export function createAdminStore(dbHandle: DatabaseHandle): AdminStore {
  const { db } = dbHandle;

  return {
    getCredentials(): AdminCredentialsRecord | null {
      const row = db
        .select()
        .from(adminCredentials)
        .where(eq(adminCredentials.id, ADMIN_SINGLETON_ID))
        .get();
      if (!row) return null;
      return {
        id: row.id,
        passwordHash: row.passwordHash,
        totpSecret: row.totpSecret,
        totpLastStep: row.totpLastStep,
        initialized: row.initialized,
        updatedAt: row.updatedAt,
      };
    },
    completeSetup(input): void {
      db.transaction((tx) => {
        tx.insert(adminCredentials)
          .values({
            id: ADMIN_SINGLETON_ID,
            passwordHash: input.passwordHash,
            totpSecret: input.totpSecret,
            totpLastStep: input.totpLastStep,
            initialized: true,
            updatedAt: input.nowIso,
          })
          .onConflictDoUpdate({
            target: adminCredentials.id,
            set: {
              passwordHash: input.passwordHash,
              totpSecret: input.totpSecret,
              totpLastStep: input.totpLastStep,
              initialized: true,
              updatedAt: input.nowIso,
            },
          })
          .run();

        tx.delete(adminRecoveryCodes).run();
        for (const codeHash of input.recoveryCodeHashes) {
          tx.insert(adminRecoveryCodes)
            .values({
              id: crypto.randomUUID(),
              codeHash,
              usedAt: null,
            })
            .run();
        }
      });
    },
    updateTotpLastStep(step: number, nowIso: string): void {
      db.update(adminCredentials)
        .set({ totpLastStep: step, updatedAt: nowIso })
        .where(eq(adminCredentials.id, ADMIN_SINGLETON_ID))
        .run();
    },
    countUnusedRecoveryCodes(): number {
      const row = db
        .select({ total: count() })
        .from(adminRecoveryCodes)
        .where(isNull(adminRecoveryCodes.usedAt))
        .get();
      return row?.total ?? 0;
    },
    consumeRecoveryCode(codeHash: string, nowIso: string): boolean {
      const matched = db
        .select({ id: adminRecoveryCodes.id })
        .from(adminRecoveryCodes)
        .where(and(eq(adminRecoveryCodes.codeHash, codeHash), isNull(adminRecoveryCodes.usedAt)))
        .get();
      if (!matched) return false;

      const result = db
        .update(adminRecoveryCodes)
        .set({ usedAt: nowIso })
        .where(and(eq(adminRecoveryCodes.id, matched.id), isNull(adminRecoveryCodes.usedAt)))
        .run();
      return result.changes === 1;
    },
    listPasskeys(): AdminPasskeyRecord[] {
      return db
        .select()
        .from(adminPasskeys)
        .orderBy(asc(adminPasskeys.createdAt), asc(adminPasskeys.credentialId))
        .all()
        .map(mapPasskeyRow);
    },
    listPasskeyInfos(): AdminPasskeyInfo[] {
      return db
        .select({
          credentialId: adminPasskeys.credentialId,
          label: adminPasskeys.label,
          createdAt: adminPasskeys.createdAt,
          transports: adminPasskeys.transports,
        })
        .from(adminPasskeys)
        .orderBy(asc(adminPasskeys.createdAt), asc(adminPasskeys.credentialId))
        .all()
        .map((row) => ({
          id: row.credentialId,
          label: row.label,
          createdAt: row.createdAt,
          transports: parseTransports(row.transports),
        }));
    },
    countPasskeys(): number {
      const row = db.select({ total: count() }).from(adminPasskeys).get();
      return row?.total ?? 0;
    },
    findPasskey(credentialId: string): AdminPasskeyRecord | null {
      const row = db
        .select()
        .from(adminPasskeys)
        .where(eq(adminPasskeys.credentialId, credentialId))
        .get();
      return row ? mapPasskeyRow(row) : null;
    },
    insertPasskey(record): void {
      db.insert(adminPasskeys)
        .values({
          credentialId: record.credentialId,
          publicKey: record.publicKey,
          counter: record.counter,
          transports: JSON.stringify(record.transports),
          label: record.label,
          createdAt: record.createdAt,
        })
        .run();
    },
    updatePasskeyCounter(credentialId: string, newCounter: number): void {
      db.update(adminPasskeys)
        .set({ counter: newCounter })
        .where(eq(adminPasskeys.credentialId, credentialId))
        .run();
    },
    deletePasskey(credentialId: string): boolean {
      const res = db
        .delete(adminPasskeys)
        .where(eq(adminPasskeys.credentialId, credentialId))
        .run();
      return res.changes > 0;
    },
    createSession(input): AdminSessionRecord {
      const idHash = sha256Hex(`admin-session:${input.rawToken}`);
      db.insert(adminSessions)
        .values({
          id: idHash,
          expiresAt: input.expiresAt,
          createdAt: input.createdAt,
          userAgent: input.userAgent,
        })
        .run();
      return {
        idHash,
        expiresAt: input.expiresAt,
        createdAt: input.createdAt,
        userAgent: input.userAgent,
      };
    },
    findValidSession(rawToken: string, nowIso: string): AdminSessionRecord | null {
      if (!rawToken) return null;
      const idHash = sha256Hex(`admin-session:${rawToken}`);
      const row = db.select().from(adminSessions).where(eq(adminSessions.id, idHash)).get();
      if (!row) return null;
      if (row.expiresAt <= nowIso) {
        db.delete(adminSessions).where(eq(adminSessions.id, idHash)).run();
        return null;
      }
      return {
        idHash: row.id,
        expiresAt: row.expiresAt,
        createdAt: row.createdAt,
        userAgent: row.userAgent,
      };
    },
    deleteSession(rawToken: string): void {
      if (!rawToken) return;
      const idHash = sha256Hex(`admin-session:${rawToken}`);
      db.delete(adminSessions).where(eq(adminSessions.id, idHash)).run();
    },
    deleteAllSessions(): void {
      db.delete(adminSessions).run();
    },
    purgeExpiredSessions(nowIso: string): number {
      const all = db
        .select({ id: adminSessions.id, expiresAt: adminSessions.expiresAt })
        .from(adminSessions)
        .all();
      let deleted = 0;
      for (const row of all) {
        if (row.expiresAt <= nowIso) {
          db.delete(adminSessions).where(eq(adminSessions.id, row.id)).run();
          deleted++;
        }
      }
      return deleted;
    },
    resetAdminAuth(): AdminResetSummary {
      return db.transaction((tx) => {
        const credentialsDeleted = tx.delete(adminCredentials).run().changes;
        const passkeysDeleted = tx.delete(adminPasskeys).run().changes;
        const recoveryCodesDeleted = tx.delete(adminRecoveryCodes).run().changes;
        const sessionsDeleted = tx.delete(adminSessions).run().changes;
        return {
          credentialsDeleted,
          passkeysDeleted,
          recoveryCodesDeleted,
          sessionsDeleted,
        };
      });
    },
  };
}
