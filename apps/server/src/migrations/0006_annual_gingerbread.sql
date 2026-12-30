CREATE TABLE `annual_gingerbread` (
	`year` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`scarf_color` text NOT NULL,
	`blessing` text NOT NULL,
	`enabled` integer DEFAULT 1 NOT NULL,
	`updated_at` text NOT NULL
);
