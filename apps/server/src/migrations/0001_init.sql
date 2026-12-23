CREATE TABLE IF NOT EXISTS `ornaments` (
	`id` text PRIMARY KEY NOT NULL,
	`device_hash` text NOT NULL,
	`type` text NOT NULL,
	`color` text NOT NULL,
	`name` text,
	`anonymous` integer DEFAULT false NOT NULL,
	`height` real NOT NULL,
	`angle` real NOT NULL,
	`photo_file` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `ornaments_device_hash_idx` ON `ornaments` (`device_hash`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `letters` (
	`id` text PRIMARY KEY NOT NULL,
	`device_hash` text NOT NULL,
	`content` text NOT NULL,
	`name` text,
	`anonymous` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `letters_device_hash_idx` ON `letters` (`device_hash`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `admin_credentials` (
	`id` integer PRIMARY KEY NOT NULL,
	`password_hash` text,
	`totp_secret` text,
	`initialized` integer DEFAULT false NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `admin_passkeys` (
	`credential_id` text PRIMARY KEY NOT NULL,
	`public_key` text NOT NULL,
	`counter` integer DEFAULT 0 NOT NULL,
	`transports` text,
	`label` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `admin_recovery_codes` (
	`id` text PRIMARY KEY NOT NULL,
	`code_hash` text NOT NULL,
	`used_at` text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `admin_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text NOT NULL,
	`user_agent` text
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `admin_sessions_expires_at_idx` ON `admin_sessions` (`expires_at`);
