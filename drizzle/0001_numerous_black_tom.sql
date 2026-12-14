CREATE TABLE `decisions` (
	`id` text PRIMARY KEY NOT NULL,
	`team` text NOT NULL,
	`author` text NOT NULL,
	`snapshot` text NOT NULL,
	`status` text NOT NULL,
	`revision` integer NOT NULL,
	`updated` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `decisions_by_team` ON `decisions` (`team`,`updated`);--> statement-breakpoint
CREATE TABLE `health` (
	`slot` integer NOT NULL,
	`route` text NOT NULL,
	`requests` integer NOT NULL,
	`faults` integer NOT NULL,
	`fallbacks` integer NOT NULL,
	`duration` integer NOT NULL,
	PRIMARY KEY(`slot`, `route`)
);
--> statement-breakpoint
CREATE TABLE `invites` (
	`digest` text PRIMARY KEY NOT NULL,
	`team` text NOT NULL,
	`role` text NOT NULL,
	`expires` integer NOT NULL,
	`used` text
);
--> statement-breakpoint
CREATE INDEX `team_invites` ON `invites` (`team`);--> statement-breakpoint
CREATE TABLE `members` (
	`id` text PRIMARY KEY NOT NULL,
	`team` text NOT NULL,
	`actor` text NOT NULL,
	`alias` text NOT NULL,
	`role` text NOT NULL,
	`joined` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `members_actor` ON `members` (`actor`);--> statement-breakpoint
CREATE UNIQUE INDEX `member_unique` ON `members` (`team`,`actor`);--> statement-breakpoint
CREATE TABLE `responses` (
	`team` text NOT NULL,
	`member` text NOT NULL,
	`result` text NOT NULL,
	`score` integer NOT NULL,
	`message` text NOT NULL,
	`updated` integer NOT NULL,
	PRIMARY KEY(`team`, `member`)
);
--> statement-breakpoint
CREATE TABLE `teams` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created` integer NOT NULL,
	`customer` text,
	`checkout` text,
	`subscription` text,
	`plan` text DEFAULT 'pilot' NOT NULL,
	`verified` integer DEFAULT 0 NOT NULL
);
