import { sql } from 'drizzle-orm';
import { check, index, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * First business schema batch (P5.5) — persistence contract for `domain/creator/`
 * (`CreatorProfile`/`CreatorAccount`, P5.1). Column names are `snake_case`; the Domain layer
 * never sees this file directly — only `database/mappers/creatorMapper.ts` does. See
 * `schema/README.md` "Domain != Row".
 */
export const creatorProfiles = sqliteTable(
  'creator_profiles',
  {
    id: text('id').primaryKey().notNull(),
    displayName: text('display_name').notNull(),
    status: text('status').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    archivedAt: text('archived_at'),
    deletedAt: text('deleted_at'),
  },
  (table) => [
    check('creator_profiles_status_check', sql`${table.status} IN ('ACTIVE', 'ARCHIVED')`),
    // Mirrors domain/creator/mutations.ts's archiveCreatorProfile()/restoreCreatorProfile()
    // invariant: ACTIVE <=> archived_at IS NULL, ARCHIVED <=> archived_at IS NOT NULL.
    // deleted_at is independent and deliberately not part of this check — see schema/README.md
    // "Soft Delete Is Independent Of Status".
    check(
      'creator_profiles_archived_at_consistency_check',
      sql`(${table.status} = 'ACTIVE' AND ${table.archivedAt} IS NULL) OR (${table.status} = 'ARCHIVED' AND ${table.archivedAt} IS NOT NULL)`,
    ),
  ],
);

/**
 * `creator_profile_id` is `RESTRICT` on delete — see `schema/README.md` "No Cascade Delete":
 * hard-deleting a profile with existing accounts must fail, never silently cascade-destroy them.
 * No `UNIQUE(creator_profile_id, platform_kind)` — one profile may legitimately have multiple
 * accounts on the same platform. A partial-unique index on `(platform_kind, platform_account_id)`
 * was considered (see P5.5 spec §8) and deliberately deferred — the correct uniqueness *scope*
 * (per-platform globally vs. per-profile) isn't confirmed yet, and a wrong unique index would
 * incorrectly lock out valid data. Revisit once that's decided.
 */
export const creatorAccounts = sqliteTable(
  'creator_accounts',
  {
    id: text('id').primaryKey().notNull(),
    creatorProfileId: text('creator_profile_id')
      .notNull()
      .references(() => creatorProfiles.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    platformKind: text('platform_kind').notNull(),
    platformAccountId: text('platform_account_id'),
    handle: text('handle'),
    status: text('status').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    archivedAt: text('archived_at'),
    deletedAt: text('deleted_at'),
  },
  (table) => [
    index('creator_accounts_creator_profile_id_idx').on(table.creatorProfileId),
    check(
      'creator_accounts_platform_kind_check',
      sql`${table.platformKind} IN ('XIAOHONGSHU', 'TIKTOK', 'DOUYIN', 'INSTAGRAM', 'YOUTUBE', 'THREADS', 'CUSTOM')`,
    ),
    check(
      'creator_accounts_status_check',
      sql`${table.status} IN ('ACTIVE', 'PAUSED', 'ARCHIVED')`,
    ),
    // ACTIVE/PAUSED <=> archived_at IS NULL, ARCHIVED <=> archived_at IS NOT NULL — mirrors
    // archiveCreatorAccount()/restoreCreatorAccount() in domain/creator/mutations.ts.
    check(
      'creator_accounts_archived_at_consistency_check',
      sql`(${table.status} IN ('ACTIVE', 'PAUSED') AND ${table.archivedAt} IS NULL) OR (${table.status} = 'ARCHIVED' AND ${table.archivedAt} IS NOT NULL)`,
    ),
  ],
);
