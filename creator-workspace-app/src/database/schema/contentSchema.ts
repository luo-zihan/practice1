import { sql } from 'drizzle-orm';
import { check, index, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { creatorAccounts, creatorProfiles } from './creatorSchema';
import { topics } from './discoverySchema';

/**
 * Persistence contract for `domain/content/` (`ContentSeries`/`ContentPlan`, P5.3/P5.4). See
 * `creatorSchema.ts`'s doc comment for the general shape this file follows.
 *
 * `creator_profile_id`/`creator_account_id` are `NOT NULL` (unlike `ideas`/`topics`) — mirrors
 * domain/content/README.md §3 "CreatorAccount Ownership": once something becomes a formal
 * `ContentSeries`, it must have a resolved account, no cross-account inbox state.
 */
export const contentSeries = sqliteTable(
  'content_series',
  {
    id: text('id').primaryKey().notNull(),
    creatorProfileId: text('creator_profile_id')
      .notNull()
      .references(() => creatorProfiles.id, { onDelete: 'restrict' }),
    creatorAccountId: text('creator_account_id')
      .notNull()
      .references(() => creatorAccounts.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    description: text('description'),
    status: text('status').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    archivedAt: text('archived_at'),
    deletedAt: text('deleted_at'),
  },
  (table) => [
    index('content_series_creator_profile_id_idx').on(table.creatorProfileId),
    index('content_series_creator_account_id_idx').on(table.creatorAccountId),
    index('content_series_status_idx').on(table.status),
    check('content_series_status_check', sql`${table.status} IN ('ACTIVE', 'ARCHIVED')`),
    check(
      'content_series_archived_at_consistency_check',
      sql`(${table.status} = 'ACTIVE' AND ${table.archivedAt} IS NULL) OR (${table.status} = 'ARCHIVED' AND ${table.archivedAt} IS NOT NULL)`,
    ),
  ],
);

/**
 * `lifecycle_stage` stores the full P5.4 `ContentLifecycleStage` enum, including `IDEA` — even
 * though `createContentPlan()` always defaults new rows to `PLANNING` and no current mutation
 * writes `IDEA`, it is a persistable, domain-legal value (see `domain/content/README.md` §6a
 * "IDEA 特殊行為") and must round-trip if a row ever holds it. `record_status` is the fully
 * independent operational field (see §6 "Lifecycle vs. Record Status") — its own
 * archived_at-consistency check below is deliberately different from `lifecycle_stage`'s (which
 * has no archived_at relationship at all).
 */
export const contentPlans = sqliteTable(
  'content_plans',
  {
    id: text('id').primaryKey().notNull(),
    creatorProfileId: text('creator_profile_id')
      .notNull()
      .references(() => creatorProfiles.id, { onDelete: 'restrict' }),
    creatorAccountId: text('creator_account_id')
      .notNull()
      .references(() => creatorAccounts.id, { onDelete: 'restrict' }),
    seriesId: text('series_id').references(() => contentSeries.id, { onDelete: 'restrict' }),
    topicId: text('topic_id').references(() => topics.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    contentType: text('content_type').notNull(),
    lifecycleStage: text('lifecycle_stage').notNull(),
    recordStatus: text('record_status').notNull(),
    plannedPublishAt: text('planned_publish_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    archivedAt: text('archived_at'),
    deletedAt: text('deleted_at'),
  },
  (table) => [
    index('content_plans_creator_profile_id_idx').on(table.creatorProfileId),
    index('content_plans_creator_account_id_idx').on(table.creatorAccountId),
    index('content_plans_series_id_idx').on(table.seriesId),
    index('content_plans_topic_id_idx').on(table.topicId),
    index('content_plans_lifecycle_stage_idx').on(table.lifecycleStage),
    index('content_plans_record_status_idx').on(table.recordStatus),
    index('content_plans_planned_publish_at_idx').on(table.plannedPublishAt),
    // Composite index for the future content list/calendar query shape: "this account's active
    // plans, ordered by target publish date" (see P5.5 spec §20).
    index('content_plans_account_status_planned_publish_idx').on(
      table.creatorAccountId,
      table.recordStatus,
      table.plannedPublishAt,
    ),
    check(
      'content_plans_content_type_check',
      sql`${table.contentType} IN ('SHORT_VIDEO', 'IMAGE_TEXT', 'LONG_VIDEO', 'SHORT_TEXT', 'LIVE', 'OTHER')`,
    ),
    check(
      'content_plans_lifecycle_stage_check',
      sql`${table.lifecycleStage} IN ('IDEA', 'PLANNING', 'SCRIPTING', 'READY_TO_SHOOT', 'SHOOTING', 'READY_TO_EDIT', 'EDITING', 'READY_TO_PUBLISH', 'PUBLISHED', 'REVIEWED')`,
    ),
    check(
      'content_plans_record_status_check',
      sql`${table.recordStatus} IN ('ACTIVE', 'PAUSED', 'CANCELLED', 'ARCHIVED')`,
    ),
    // ACTIVE/PAUSED/CANCELLED <=> archived_at IS NULL, ARCHIVED <=> archived_at IS NOT NULL —
    // mirrors archiveContentPlan()/restoreContentPlan() in domain/content/mutations.ts. Nothing
    // here constrains lifecycle_stage; see domain/content/README.md §6a.
    check(
      'content_plans_archived_at_consistency_check',
      sql`(${table.recordStatus} IN ('ACTIVE', 'PAUSED', 'CANCELLED') AND ${table.archivedAt} IS NULL) OR (${table.recordStatus} = 'ARCHIVED' AND ${table.archivedAt} IS NOT NULL)`,
    ),
  ],
);
