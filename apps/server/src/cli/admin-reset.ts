import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config.js';
import { type AdminResetSummary, createAdminStore } from '../infra/admin-store.js';
import { migrateDatabase, openDatabase } from '../infra/db.js';

export function runAdminReset(dbPath: string): AdminResetSummary {
  const db = openDatabase(dbPath);
  try {
    migrateDatabase(db);
    const adminStore = createAdminStore(db);
    return adminStore.resetAdminAuth();
  } finally {
    db.close();
  }
}

const isDirectExecution =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  const config = loadConfig();
  const summary = runAdminReset(config.dbPath);
  console.log(
    [
      `Admin auth reset complete (${config.dbPath}):`,
      `  credentials cleared: ${summary.credentialsDeleted}`,
      `  passkeys cleared:    ${summary.passkeysDeleted}`,
      `  recovery cleared:    ${summary.recoveryCodesDeleted}`,
      `  sessions cleared:    ${summary.sessionsDeleted}`,
      'Business data (ornaments, letters, settings, photos) was preserved.',
      'Re-open /admin to complete the first-run setup wizard.',
    ].join('\n'),
  );
}
