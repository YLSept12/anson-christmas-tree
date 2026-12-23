import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { sql } from 'drizzle-orm';
import { type BetterSQLite3Database, drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema.js';

export type AppDatabase = BetterSQLite3Database<typeof schema>;

/**
 * Storage handle seam keeping route/domain layers decoupled from the concrete
 * SQLite driver so swapping better-sqlite3 for node:sqlite stays localized here.
 */
export interface DatabaseHandle {
  readonly db: AppDatabase;
  readonly mode: 'file' | 'memory';
  ping(): boolean;
  journalMode(): string;
  foreignKeysEnabled(): boolean;
  listTables(): string[];
  listColumns(tableName: string): string[];
  close(): void;
}

const DEFAULT_MIGRATIONS_DIR = fileURLToPath(new URL('../migrations', import.meta.url));
const SAFE_TABLE_NAME_RE = /^[a-z_][a-z0-9_]*$/;

export function migrateDatabase(
  handle: DatabaseHandle,
  migrationsFolder = DEFAULT_MIGRATIONS_DIR,
): void {
  migrate(handle.db, { migrationsFolder });
}

export function openDatabase(dbPath: string): DatabaseHandle {
  const isMemory = dbPath === ':memory:';
  if (!isMemory) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const sqlite = new Database(dbPath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');

  const db = drizzle(sqlite, { schema });
  let closed = false;

  return {
    db,
    mode: isMemory ? 'memory' : 'file',
    ping(): boolean {
      if (closed) return false;
      try {
        const row = db.get<{ ok: number }>(sql`SELECT 1 AS ok`);
        return row?.ok === 1;
      } catch {
        return false;
      }
    },
    journalMode(): string {
      const value = sqlite.pragma('journal_mode', { simple: true });
      return String(value).toLowerCase();
    },
    foreignKeysEnabled(): boolean {
      const value = sqlite.pragma('foreign_keys', { simple: true });
      return Number(value) === 1;
    },
    listTables(): string[] {
      const rows = sqlite
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )
        .all() as Array<{ name: string }>;
      return rows.map((row) => row.name);
    },
    listColumns(tableName: string): string[] {
      if (!SAFE_TABLE_NAME_RE.test(tableName)) {
        throw new Error(`Unsafe table name: ${tableName}`);
      }
      const rows = sqlite.prepare(`PRAGMA table_info(\`${tableName}\`)`).all() as Array<{
        name: string;
      }>;
      return rows.map((row) => row.name);
    },
    close(): void {
      if (closed) return;
      closed = true;
      sqlite.close();
    },
  };
}
