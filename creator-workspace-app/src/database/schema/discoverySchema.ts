import { sql } from 'drizzle-orm';
import { check, index, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { creatorAccounts, creatorProfiles } from './creatorSchema';

/**
 * Persistence contract for `domain/discovery/` (`Idea`/`Topic`/`TrendTopic`, P5.2). See
 * `creatorSchema.ts`'s doc comment for the general shape this file follows.
 *
 * `creator_account_id` is nullable on all three tables — mirrors the domain's "Account
 * Optionality" (an Idea/Topic/TrendTopic can live in a cross-account inbox before anyone decides
 * which account it belongs to). `ON DELETE RESTRICT`, never `SET NULL` — a hard delete of an
 * account must fail loudly, not silently detach existing rows (see `schema/README.md` "No
 * Cascade Delete").
 */
export const ideas = sqliteTable(
  'ideas',
  {
    id: text('id').primaryKey().notNull(),
    creatorProfileId: text('creator_profile_id')
      .notNull()
      .references(() => creatorProfiles.id, { onDelete: 'restrict' }),
    creatorAccountId: text('creator_account_id').references(() => creatorAccounts.id, {
      onDelete: 'restrict',
    }),
    title: text('title').notNull(),
    notes: text('notes'),
    status: text('status').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    archivedAt: text('archived_at'),
    deletedAt: text('deleted_at'),
  },
  (table) => [
    index('ideas_creator_profile_id_idx').on(table.creatorProfileId),
    index('ideas_creator_account_id_idx').on(table.creatorAccountId),
    index('ideas_status_idx').on(table.status),
    check('ideas_status_check', sql`${table.status} IN ('ACTIVE', 'ARCHIVED')`),
    check(
      'ideas_archived_at_consistency_check',
      sql`(${table.status} = 'ACTIVE' AND ${table.archivedAt} IS NULL) OR (${table.status} = 'ARCHIVED' AND ${table.archivedAt} IS NOT NULL)`,
    ),
  ],
);

/** No `idea_id` column — the Idea -> Topic source relationship is deliberately not persisted yet, see `domain/content/README.md` §13 "Future SourceLink" for the same deferred-relationship pattern applied downstream. */
export const topics = sqliteTable(
  'topics',
  {
    id: text('id').primaryKey().notNull(),
    creatorProfileId: text('creator_profile_id')
      .notNull()
      .references(() => creatorProfiles.id, { onDelete: 'restrict' }),
    creatorAccountId: text('creator_account_id').references(() => creatorAccounts.id, {
      onDelete: 'restrict',
    }),
    title: text('title').notNull(),
    summary: text('summary'),
    status: text('status').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    archivedAt: text('archived_at'),
    deletedAt: text('deleted_at'),
  },
  (table) => [
    index('topics_creator_profile_id_idx').on(table.creatorProfileId),
    index('topics_creator_account_id_idx').on(table.creatorAccountId),
    index('topics_status_idx').on(table.status),
    check('topics_status_check', sql`${table.status} IN ('ACTIVE', 'ARCHIVED')`),
    check(
      'topics_archived_at_consistency_check',
      sql`(${table.status} = 'ACTIVE' AND ${table.archivedAt} IS NULL) OR (${table.status} = 'ARCHIVED' AND ${table.archivedAt} IS NOT NULL)`,
    ),
  ],
);

/** `expires_at` is nullable and purely a stored fact — no `is_expired` boolean, no `EXPIRED` status value (see domain/discovery/TrendTopic.ts's `isTrendTopicExpired()`, a derived function, not a persisted field). */
export const trendTopics = sqliteTable(
  'trend_topics',
  {
    id: text('id').primaryKey().notNull(),
    creatorProfileId: text('creator_profile_id')
      .notNull()
      .references(() => creatorProfiles.id, { onDelete: 'restrict' }),
    creatorAccountId: text('creator_account_id').references(() => creatorAccounts.id, {
      onDelete: 'restrict',
    }),
    title: text('title').notNull(),
    sourceType: text('source_type').notNull(),
    sourceRef: text('source_ref').notNull(),
    evidence: text('evidence').notNull(),
    observedAt: text('observed_at').notNull(),
    expiresAt: text('expires_at'),
    status: text('status').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    archivedAt: text('archived_at'),
    deletedAt: text('deleted_at'),
  },
  (table) => [
    index('trend_topics_creator_profile_id_idx').on(table.creatorProfileId),
    index('trend_topics_creator_account_id_idx').on(table.creatorAccountId),
    index('trend_topics_status_idx').on(table.status),
    index('trend_topics_observed_at_idx').on(table.observedAt),
    check(
      'trend_topics_source_type_check',
      sql`${table.sourceType} IN ('PLATFORM', 'ARTICLE', 'SEARCH', 'MANUAL_OBSERVATION', 'OTHER')`,
    ),
    check('trend_topics_status_check', sql`${table.status} IN ('ACTIVE', 'ARCHIVED')`),
    check(
      'trend_topics_archived_at_consistency_check',
      sql`(${table.status} = 'ACTIVE' AND ${table.archivedAt} IS NULL) OR (${table.status} = 'ARCHIVED' AND ${table.archivedAt} IS NOT NULL)`,
    ),
  ],
);
