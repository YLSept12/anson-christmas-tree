import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const ornaments = sqliteTable(
  'ornaments',
  {
    id: text('id').primaryKey(),
    deviceHash: text('device_hash').notNull(),
    type: text('type').notNull(),
    color: text('color').notNull(),
    name: text('name'),
    anonymous: integer('anonymous', { mode: 'boolean' }).notNull().default(false),
    height: real('height').notNull(),
    angle: real('angle').notNull(),
    radius: real('radius').notNull().default(1.0),
    score: integer('score'),
    system: integer('system', { mode: 'boolean' }).notNull().default(false),
    blessing: text('blessing'),
    photoFile: text('photo_file'),
    holidayYear: integer('holiday_year'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('ornaments_device_hash_idx').on(table.deviceHash)],
);

export const letters = sqliteTable(
  'letters',
  {
    id: text('id').primaryKey(),
    deviceHash: text('device_hash').notNull(),
    content: text('content').notNull(),
    name: text('name'),
    anonymous: integer('anonymous', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('letters_device_hash_idx').on(table.deviceHash)],
);

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  valueJson: text('value_json').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const adminCredentials = sqliteTable('admin_credentials', {
  id: integer('id').primaryKey(),
  passwordHash: text('password_hash'),
  totpSecret: text('totp_secret'),
  totpLastStep: integer('totp_last_step'),
  initialized: integer('initialized', { mode: 'boolean' }).notNull().default(false),
  updatedAt: text('updated_at').notNull(),
});

export const adminPasskeys = sqliteTable('admin_passkeys', {
  credentialId: text('credential_id').primaryKey(),
  publicKey: text('public_key').notNull(),
  counter: integer('counter').notNull().default(0),
  transports: text('transports'),
  label: text('label'),
  createdAt: text('created_at').notNull(),
});

export const adminRecoveryCodes = sqliteTable('admin_recovery_codes', {
  id: text('id').primaryKey(),
  codeHash: text('code_hash').notNull(),
  usedAt: text('used_at'),
});

export const adminSessions = sqliteTable(
  'admin_sessions',
  {
    id: text('id').primaryKey(),
    expiresAt: text('expires_at').notNull(),
    createdAt: text('created_at').notNull(),
    userAgent: text('user_agent'),
  },
  (table) => [index('admin_sessions_expires_at_idx').on(table.expiresAt)],
);

export const annualGiftClaims = sqliteTable(
  'annual_gift_claims',
  {
    id: text('id').primaryKey(),
    deviceHash: text('device_hash').notNull(),
    year: integer('year').notNull(),
    rewardId: text('reward_id').notNull(),
    claimedAt: text('claimed_at').notNull(),
  },
  (table) => [uniqueIndex('annual_gift_claims_device_year_uidx').on(table.deviceHash, table.year)],
);

export const voiceCapsules = sqliteTable('voice_capsules', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  durationMs: integer('duration_ms').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  triggerMode: text('trigger_mode').notNull().default('after_letter'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const annualGingerbread = sqliteTable('annual_gingerbread', {
  year: integer('year').primaryKey(),
  name: text('name').notNull(),
  scarfColor: text('scarf_color').notNull(),
  blessing: text('blessing').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  updatedAt: text('updated_at').notNull(),
});
