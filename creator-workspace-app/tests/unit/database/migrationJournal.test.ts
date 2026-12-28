import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import journal from '../../../drizzle/meta/_journal.json';

const metadataSqlPath = path.resolve(__dirname, '../../../drizzle/0000_initial_metadata.sql');
const businessCoreSqlPath = path.resolve(__dirname, '../../../drizzle/0001_business_core.sql');

/**
 * Pure migration-logic check on the drizzle-kit-generated journal (drizzle/meta/_journal.json).
 * This deliberately does NOT import src/database/migrations/runMigrations.ts — that file
 * imports the generated `drizzle/migrations.js`, which inlines `.sql` files via a Babel plugin
 * (babel-plugin-inline-import) that only Metro/Jest apply, not Vitest's Vite/Rolldown pipeline.
 * Real migration execution can only be verified where expo-sqlite actually runs — see
 * src/database/README.md "Testing Strategy".
 *
 * P5.5 adds the first business-table migration (0001_business_core) alongside the P4.7/P4.8
 * infrastructure-only 0000_initial_metadata — this file now asserts on BOTH, not just the
 * metadata-only journal shape from P4.8.
 */
describe('migration journal (drizzle-kit generated)', () => {
  it('has exactly the two migrations expected this milestone, in order', () => {
    expect(journal.entries.map((entry) => entry.tag)).toEqual([
      '0000_initial_metadata',
      '0001_business_core',
    ]);
  });

  it('every migration has a unique idx (execution order) and tag', () => {
    const idxs = journal.entries.map((entry) => entry.idx);
    const tags = journal.entries.map((entry) => entry.tag);
    expect(new Set(idxs).size).toBe(idxs.length);
    expect(new Set(tags).size).toBe(tags.length);
  });

  it('idx is a gap-free 0-based sequence', () => {
    const idxs = journal.entries.map((entry) => entry.idx).sort((a, b) => a - b);
    expect(idxs).toEqual(idxs.map((_, index) => index));
  });

  it('does not contain any second-business-batch migration this milestone (Script/Task/ShotList/PublicationRecord etc.)', () => {
    const forbiddenTags = [
      'script',
      'task',
      'shot_list',
      'shot_item',
      'schedule_item',
      'platform_version',
      'publication_record',
      'performance_snapshot',
      'review',
      'ai_',
    ];
    for (const entry of journal.entries) {
      for (const forbidden of forbiddenTags) {
        expect(entry.tag.toLowerCase()).not.toContain(forbidden);
      }
    }
  });
});

describe('0000_initial_metadata.sql (generated SQL shape)', () => {
  const sql = fs.readFileSync(metadataSqlPath, 'utf8');

  it('creates exactly the database_metadata infrastructure table', () => {
    expect(sql).toContain('CREATE TABLE `database_metadata`');
  });

  it('does not create any business table', () => {
    const forbiddenTables = [
      'content_plan',
      'content_series',
      'creator_profile',
      'creator_account',
      'idea',
      'topic',
      'trend_topic',
      'task',
      'script',
      'publication_record',
      'review',
    ];
    for (const table of forbiddenTables) {
      expect(sql.toLowerCase()).not.toContain(`create table \`${table}`);
    }
  });
});

describe('0001_business_core.sql (generated SQL shape)', () => {
  const sql = fs.readFileSync(businessCoreSqlPath, 'utf8');

  it('creates exactly the first business-schema batch — 7 tables', () => {
    const expectedTables = [
      'creator_profiles',
      'creator_accounts',
      'ideas',
      'topics',
      'trend_topics',
      'content_series',
      'content_plans',
    ];
    for (const table of expectedTables) {
      expect(sql).toContain(`CREATE TABLE \`${table}\``);
    }
  });

  it('does not touch database_metadata or any second-business-batch table', () => {
    const forbiddenTables = [
      'database_metadata',
      'scripts',
      'script_versions',
      'tasks',
      'schedule_items',
      'shot_lists',
      'shot_items',
      'platform_versions',
      'publication_records',
      'performance_snapshots',
      'reviews',
    ];
    for (const table of forbiddenTables) {
      expect(sql.toLowerCase()).not.toContain(`create table \`${table}\``);
    }
  });

  it('declares the expected foreign keys (ownership + reference columns)', () => {
    const expectedForeignKeys = [
      '`creator_profile_id`) REFERENCES `creator_profiles`(`id`)',
      '`creator_account_id`) REFERENCES `creator_accounts`(`id`)',
      '`series_id`) REFERENCES `content_series`(`id`)',
      '`topic_id`) REFERENCES `topics`(`id`)',
    ];
    for (const fragment of expectedForeignKeys) {
      expect(sql).toContain(fragment);
    }
  });

  it('every foreign key is ON DELETE restrict — no cascade, no set null', () => {
    const fkLines = sql.split('\n').filter((line) => line.includes('FOREIGN KEY'));
    expect(fkLines.length).toBeGreaterThan(0);
    for (const line of fkLines) {
      expect(line).toContain('ON DELETE restrict');
    }
  });

  it('declares CHECK constraints for every enum-shaped column', () => {
    const expectedChecks = [
      'creator_profiles_status_check',
      'creator_accounts_platform_kind_check',
      'creator_accounts_status_check',
      'ideas_status_check',
      'topics_status_check',
      'trend_topics_source_type_check',
      'trend_topics_status_check',
      'content_series_status_check',
      'content_plans_content_type_check',
      'content_plans_lifecycle_stage_check',
      'content_plans_record_status_check',
    ];
    for (const checkName of expectedChecks) {
      expect(sql).toContain(checkName);
    }
  });

  it('the content_plans lifecycle_stage CHECK includes IDEA (persisted, even though factories default to PLANNING)', () => {
    expect(sql).toContain(
      "CHECK(\"content_plans\".\"lifecycle_stage\" IN ('IDEA', 'PLANNING', 'SCRIPTING', 'READY_TO_SHOOT', 'SHOOTING', 'READY_TO_EDIT', 'EDITING', 'READY_TO_PUBLISH', 'PUBLISHED', 'REVIEWED')",
    );
  });
});
