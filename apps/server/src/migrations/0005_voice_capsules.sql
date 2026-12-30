CREATE TABLE `voice_capsules` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`file_name` text NOT NULL,
	`mime_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`duration_ms` integer NOT NULL,
	`enabled` integer DEFAULT 1 NOT NULL,
	`trigger_mode` text DEFAULT 'after_letter' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
