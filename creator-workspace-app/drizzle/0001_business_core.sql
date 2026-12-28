CREATE TABLE `content_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`creator_profile_id` text NOT NULL,
	`creator_account_id` text NOT NULL,
	`series_id` text,
	`topic_id` text,
	`title` text NOT NULL,
	`content_type` text NOT NULL,
	`lifecycle_stage` text NOT NULL,
	`record_status` text NOT NULL,
	`planned_publish_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`archived_at` text,
	`deleted_at` text,
	FOREIGN KEY (`creator_profile_id`) REFERENCES `creator_profiles`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`creator_account_id`) REFERENCES `creator_accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`series_id`) REFERENCES `content_series`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`topic_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "content_plans_content_type_check" CHECK("content_plans"."content_type" IN ('SHORT_VIDEO', 'IMAGE_TEXT', 'LONG_VIDEO', 'SHORT_TEXT', 'LIVE', 'OTHER')),
	CONSTRAINT "content_plans_lifecycle_stage_check" CHECK("content_plans"."lifecycle_stage" IN ('IDEA', 'PLANNING', 'SCRIPTING', 'READY_TO_SHOOT', 'SHOOTING', 'READY_TO_EDIT', 'EDITING', 'READY_TO_PUBLISH', 'PUBLISHED', 'REVIEWED')),
	CONSTRAINT "content_plans_record_status_check" CHECK("content_plans"."record_status" IN ('ACTIVE', 'PAUSED', 'CANCELLED', 'ARCHIVED')),
	CONSTRAINT "content_plans_archived_at_consistency_check" CHECK(("content_plans"."record_status" IN ('ACTIVE', 'PAUSED', 'CANCELLED') AND "content_plans"."archived_at" IS NULL) OR ("content_plans"."record_status" = 'ARCHIVED' AND "content_plans"."archived_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `content_plans_creator_profile_id_idx` ON `content_plans` (`creator_profile_id`);--> statement-breakpoint
CREATE INDEX `content_plans_creator_account_id_idx` ON `content_plans` (`creator_account_id`);--> statement-breakpoint
CREATE INDEX `content_plans_series_id_idx` ON `content_plans` (`series_id`);--> statement-breakpoint
CREATE INDEX `content_plans_topic_id_idx` ON `content_plans` (`topic_id`);--> statement-breakpoint
CREATE INDEX `content_plans_lifecycle_stage_idx` ON `content_plans` (`lifecycle_stage`);--> statement-breakpoint
CREATE INDEX `content_plans_record_status_idx` ON `content_plans` (`record_status`);--> statement-breakpoint
CREATE INDEX `content_plans_planned_publish_at_idx` ON `content_plans` (`planned_publish_at`);--> statement-breakpoint
CREATE INDEX `content_plans_account_status_planned_publish_idx` ON `content_plans` (`creator_account_id`,`record_status`,`planned_publish_at`);--> statement-breakpoint
CREATE TABLE `content_series` (
	`id` text PRIMARY KEY NOT NULL,
	`creator_profile_id` text NOT NULL,
	`creator_account_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`archived_at` text,
	`deleted_at` text,
	FOREIGN KEY (`creator_profile_id`) REFERENCES `creator_profiles`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`creator_account_id`) REFERENCES `creator_accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "content_series_status_check" CHECK("content_series"."status" IN ('ACTIVE', 'ARCHIVED')),
	CONSTRAINT "content_series_archived_at_consistency_check" CHECK(("content_series"."status" = 'ACTIVE' AND "content_series"."archived_at" IS NULL) OR ("content_series"."status" = 'ARCHIVED' AND "content_series"."archived_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `content_series_creator_profile_id_idx` ON `content_series` (`creator_profile_id`);--> statement-breakpoint
CREATE INDEX `content_series_creator_account_id_idx` ON `content_series` (`creator_account_id`);--> statement-breakpoint
CREATE INDEX `content_series_status_idx` ON `content_series` (`status`);--> statement-breakpoint
CREATE TABLE `creator_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`creator_profile_id` text NOT NULL,
	`name` text NOT NULL,
	`platform_kind` text NOT NULL,
	`platform_account_id` text,
	`handle` text,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`archived_at` text,
	`deleted_at` text,
	FOREIGN KEY (`creator_profile_id`) REFERENCES `creator_profiles`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "creator_accounts_platform_kind_check" CHECK("creator_accounts"."platform_kind" IN ('XIAOHONGSHU', 'TIKTOK', 'DOUYIN', 'INSTAGRAM', 'YOUTUBE', 'THREADS', 'CUSTOM')),
	CONSTRAINT "creator_accounts_status_check" CHECK("creator_accounts"."status" IN ('ACTIVE', 'PAUSED', 'ARCHIVED')),
	CONSTRAINT "creator_accounts_archived_at_consistency_check" CHECK(("creator_accounts"."status" IN ('ACTIVE', 'PAUSED') AND "creator_accounts"."archived_at" IS NULL) OR ("creator_accounts"."status" = 'ARCHIVED' AND "creator_accounts"."archived_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `creator_accounts_creator_profile_id_idx` ON `creator_accounts` (`creator_profile_id`);--> statement-breakpoint
CREATE TABLE `creator_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`display_name` text NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`archived_at` text,
	`deleted_at` text,
	CONSTRAINT "creator_profiles_status_check" CHECK("creator_profiles"."status" IN ('ACTIVE', 'ARCHIVED')),
	CONSTRAINT "creator_profiles_archived_at_consistency_check" CHECK(("creator_profiles"."status" = 'ACTIVE' AND "creator_profiles"."archived_at" IS NULL) OR ("creator_profiles"."status" = 'ARCHIVED' AND "creator_profiles"."archived_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE `ideas` (
	`id` text PRIMARY KEY NOT NULL,
	`creator_profile_id` text NOT NULL,
	`creator_account_id` text,
	`title` text NOT NULL,
	`notes` text,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`archived_at` text,
	`deleted_at` text,
	FOREIGN KEY (`creator_profile_id`) REFERENCES `creator_profiles`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`creator_account_id`) REFERENCES `creator_accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ideas_status_check" CHECK("ideas"."status" IN ('ACTIVE', 'ARCHIVED')),
	CONSTRAINT "ideas_archived_at_consistency_check" CHECK(("ideas"."status" = 'ACTIVE' AND "ideas"."archived_at" IS NULL) OR ("ideas"."status" = 'ARCHIVED' AND "ideas"."archived_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `ideas_creator_profile_id_idx` ON `ideas` (`creator_profile_id`);--> statement-breakpoint
CREATE INDEX `ideas_creator_account_id_idx` ON `ideas` (`creator_account_id`);--> statement-breakpoint
CREATE INDEX `ideas_status_idx` ON `ideas` (`status`);--> statement-breakpoint
CREATE TABLE `topics` (
	`id` text PRIMARY KEY NOT NULL,
	`creator_profile_id` text NOT NULL,
	`creator_account_id` text,
	`title` text NOT NULL,
	`summary` text,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`archived_at` text,
	`deleted_at` text,
	FOREIGN KEY (`creator_profile_id`) REFERENCES `creator_profiles`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`creator_account_id`) REFERENCES `creator_accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "topics_status_check" CHECK("topics"."status" IN ('ACTIVE', 'ARCHIVED')),
	CONSTRAINT "topics_archived_at_consistency_check" CHECK(("topics"."status" = 'ACTIVE' AND "topics"."archived_at" IS NULL) OR ("topics"."status" = 'ARCHIVED' AND "topics"."archived_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `topics_creator_profile_id_idx` ON `topics` (`creator_profile_id`);--> statement-breakpoint
CREATE INDEX `topics_creator_account_id_idx` ON `topics` (`creator_account_id`);--> statement-breakpoint
CREATE INDEX `topics_status_idx` ON `topics` (`status`);--> statement-breakpoint
CREATE TABLE `trend_topics` (
	`id` text PRIMARY KEY NOT NULL,
	`creator_profile_id` text NOT NULL,
	`creator_account_id` text,
	`title` text NOT NULL,
	`source_type` text NOT NULL,
	`source_ref` text NOT NULL,
	`evidence` text NOT NULL,
	`observed_at` text NOT NULL,
	`expires_at` text,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`archived_at` text,
	`deleted_at` text,
	FOREIGN KEY (`creator_profile_id`) REFERENCES `creator_profiles`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`creator_account_id`) REFERENCES `creator_accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "trend_topics_source_type_check" CHECK("trend_topics"."source_type" IN ('PLATFORM', 'ARTICLE', 'SEARCH', 'MANUAL_OBSERVATION', 'OTHER')),
	CONSTRAINT "trend_topics_status_check" CHECK("trend_topics"."status" IN ('ACTIVE', 'ARCHIVED')),
	CONSTRAINT "trend_topics_archived_at_consistency_check" CHECK(("trend_topics"."status" = 'ACTIVE' AND "trend_topics"."archived_at" IS NULL) OR ("trend_topics"."status" = 'ARCHIVED' AND "trend_topics"."archived_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `trend_topics_creator_profile_id_idx` ON `trend_topics` (`creator_profile_id`);--> statement-breakpoint
CREATE INDEX `trend_topics_creator_account_id_idx` ON `trend_topics` (`creator_account_id`);--> statement-breakpoint
CREATE INDEX `trend_topics_status_idx` ON `trend_topics` (`status`);--> statement-breakpoint
CREATE INDEX `trend_topics_observed_at_idx` ON `trend_topics` (`observed_at`);