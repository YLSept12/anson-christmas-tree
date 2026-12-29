ALTER TABLE `ornaments` ADD COLUMN `holiday_year` integer;
--> statement-breakpoint
CREATE TABLE `annual_gift_claims` (
	`id` text PRIMARY KEY NOT NULL,
	`device_hash` text NOT NULL,
	`year` integer NOT NULL,
	`reward_id` text NOT NULL,
	`claimed_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `annual_gift_claims_device_year_uidx` ON `annual_gift_claims` (`device_hash`,`year`);
