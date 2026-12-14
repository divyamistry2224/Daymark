CREATE TABLE `refreshes` (
	`series` text NOT NULL,
	`slot` integer NOT NULL,
	`checked` text NOT NULL,
	`digest` text NOT NULL,
	`revisions` integer NOT NULL,
	`added` integer NOT NULL,
	PRIMARY KEY(`series`, `slot`)
);
--> statement-breakpoint
CREATE TABLE `releases` (
	`series` text NOT NULL,
	`digest` text NOT NULL,
	`observed` text NOT NULL,
	`period` text NOT NULL,
	`count` integer NOT NULL,
	`value` real NOT NULL,
	`payload` text NOT NULL,
	PRIMARY KEY(`series`, `digest`)
);
--> statement-breakpoint
CREATE INDEX `release_order` ON `releases` (`series`,`observed`);