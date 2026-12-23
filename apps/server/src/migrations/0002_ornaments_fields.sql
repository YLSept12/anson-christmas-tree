ALTER TABLE `ornaments` ADD COLUMN `radius` real NOT NULL DEFAULT 1.0;
--> statement-breakpoint
ALTER TABLE `ornaments` ADD COLUMN `score` integer;
--> statement-breakpoint
ALTER TABLE `ornaments` ADD COLUMN `system` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `ornaments` ADD COLUMN `blessing` text;
