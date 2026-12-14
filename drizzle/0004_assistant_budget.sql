CREATE TABLE `assistant_budget` (
	`day` text NOT NULL,
	`actor` text NOT NULL,
	`uses` integer NOT NULL,
	PRIMARY KEY(`day`, `actor`)
);
