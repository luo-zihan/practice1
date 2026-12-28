import { sql } from 'drizzle-orm';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * Infrastructure-only table. Tracks database format version and last-applied migration —
 * NOT product/business data. Never put user profile, settings, theme, language, or any future
 * business table (ContentPlan, Task, ...) here.
 */
export const databaseMetadata = sqliteTable('database_metadata', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  schemaVersion: integer('schema_version').notNull(),
  databaseFormatVersion: integer('database_format_version').notNull(),
  lastMigrationId: text('last_migration_id'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(current_timestamp)`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(current_timestamp)`),
});
