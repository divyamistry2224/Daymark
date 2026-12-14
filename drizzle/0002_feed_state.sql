CREATE TABLE `feed_state` (
	`series` text PRIMARY KEY NOT NULL,
	`attempted` text NOT NULL,
	`ok` integer NOT NULL,
	`provider` text NOT NULL,
	`verified` integer NOT NULL,
	`period` text NOT NULL,
	`digest` text NOT NULL
);
