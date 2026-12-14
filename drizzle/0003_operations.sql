CREATE TABLE `ingest_log` (
	`series` text NOT NULL,
	`slot` integer NOT NULL,
	`attempted` text NOT NULL,
	`outcome` text NOT NULL,
	`provider` text NOT NULL,
	`digest` text NOT NULL,
	`verified` integer NOT NULL,
	`reason` text NOT NULL,
	PRIMARY KEY(`series`, `slot`)
);
--> statement-breakpoint
CREATE INDEX `ingest_recent` ON `ingest_log` (`attempted`);--> statement-breakpoint
CREATE TABLE `model_scores` (
	`series` text NOT NULL,
	`digest` text NOT NULL,
	`policy` text NOT NULL,
	`evaluated` text NOT NULL,
	`period` text NOT NULL,
	`status` text NOT NULL,
	`recent` real,
	`reference` real,
	`baseline` real,
	`details` text NOT NULL,
	PRIMARY KEY(`series`, `digest`, `policy`)
);
--> statement-breakpoint
CREATE INDEX `score_timeline` ON `model_scores` (`series`,`policy`,`evaluated`);--> statement-breakpoint
CREATE INDEX `score_review` ON `model_scores` (`policy`,`status`,`period`);