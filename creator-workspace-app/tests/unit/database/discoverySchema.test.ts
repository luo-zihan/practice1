import { getTableColumns, getTableName } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/sqlite-core';
import { describe, expect, it } from 'vitest';
import { ideas, topics, trendTopics } from '@/database/schema/discoverySchema';

function expectRestrictFk(
  fk: ReturnType<typeof getTableConfig>['foreignKeys'][number],
  expectedColumn: string,
  expectedForeignTable: string,
) {
  const ref = fk.reference();
  expect(ref.columns.map((c) => c.name)).toEqual([expectedColumn]);
  expect(getTableName(ref.foreignTable)).toBe(expectedForeignTable);
  expect(ref.foreignColumns.map((c) => c.name)).toEqual(['id']);
  expect(fk.onDelete).toBe('restrict');
}

describe('ideas schema', () => {
  it('maps to the expected table name', () => {
    expect(getTableName(ideas)).toBe('ideas');
  });

  it('has exactly the expected columns', () => {
    const columns = Object.keys(getTableColumns(ideas)).sort();
    expect(columns).toEqual(
      [
        'id',
        'creatorProfileId',
        'creatorAccountId',
        'title',
        'notes',
        'status',
        'createdAt',
        'updatedAt',
        'archivedAt',
        'deletedAt',
      ].sort(),
    );
  });

  it('creatorAccountId is nullable (cross-account inbox) but creatorProfileId is required', () => {
    const columns = getTableColumns(ideas);
    expect(columns.creatorAccountId.notNull).toBe(false);
    expect(columns.creatorProfileId.notNull).toBe(true);
  });

  it('has no idea_id-equivalent source-link column — SourceLink is deferred (domain/content/README.md §13)', () => {
    const columns = Object.keys(getTableColumns(ideas));
    expect(columns).not.toContain('sourceLink');
  });

  it('has two RESTRICT foreign keys: creatorProfileId -> creator_profiles, creatorAccountId -> creator_accounts', () => {
    const fks = getTableConfig(ideas).foreignKeys;
    expect(fks).toHaveLength(2);
    const byColumn = new Map(fks.map((fk) => [fk.reference().columns[0]?.name, fk]));
    expectRestrictFk(byColumn.get('creator_profile_id')!, 'creator_profile_id', 'creator_profiles');
    expectRestrictFk(byColumn.get('creator_account_id')!, 'creator_account_id', 'creator_accounts');
  });

  it('has indexes on creatorProfileId, creatorAccountId, and status', () => {
    const indexNames = getTableConfig(ideas).indexes.map((i) => i.config.name);
    expect(indexNames).toContain('ideas_creator_profile_id_idx');
    expect(indexNames).toContain('ideas_creator_account_id_idx');
    expect(indexNames).toContain('ideas_status_idx');
  });

  it('has status and archivedAt-consistency CHECK constraints', () => {
    const checkNames = getTableConfig(ideas).checks.map((c) => c.name);
    expect(checkNames).toContain('ideas_status_check');
    expect(checkNames).toContain('ideas_archived_at_consistency_check');
  });
});

describe('topics schema', () => {
  it('maps to the expected table name', () => {
    expect(getTableName(topics)).toBe('topics');
  });

  it('has exactly the expected columns (no ideaId — see domain/discovery/README.md "Idea vs. Topic")', () => {
    const columns = Object.keys(getTableColumns(topics)).sort();
    expect(columns).toEqual(
      [
        'id',
        'creatorProfileId',
        'creatorAccountId',
        'title',
        'summary',
        'status',
        'createdAt',
        'updatedAt',
        'archivedAt',
        'deletedAt',
      ].sort(),
    );
  });

  it('has two RESTRICT foreign keys, same shape as ideas', () => {
    const fks = getTableConfig(topics).foreignKeys;
    expect(fks).toHaveLength(2);
    const byColumn = new Map(fks.map((fk) => [fk.reference().columns[0]?.name, fk]));
    expectRestrictFk(byColumn.get('creator_profile_id')!, 'creator_profile_id', 'creator_profiles');
    expectRestrictFk(byColumn.get('creator_account_id')!, 'creator_account_id', 'creator_accounts');
  });

  it('has status and archivedAt-consistency CHECK constraints', () => {
    const checkNames = getTableConfig(topics).checks.map((c) => c.name);
    expect(checkNames).toContain('topics_status_check');
    expect(checkNames).toContain('topics_archived_at_consistency_check');
  });
});

describe('trend_topics schema', () => {
  it('maps to the expected table name', () => {
    expect(getTableName(trendTopics)).toBe('trend_topics');
  });

  it('has exactly the expected columns — no isExpired/EXPIRED persisted field', () => {
    const columns = Object.keys(getTableColumns(trendTopics)).sort();
    expect(columns).toEqual(
      [
        'id',
        'creatorProfileId',
        'creatorAccountId',
        'title',
        'sourceType',
        'sourceRef',
        'evidence',
        'observedAt',
        'expiresAt',
        'status',
        'createdAt',
        'updatedAt',
        'archivedAt',
        'deletedAt',
      ].sort(),
    );
    expect(columns).not.toContain('isExpired');
  });

  it('sourceType, sourceRef, evidence, observedAt are NOT NULL; expiresAt is nullable', () => {
    const columns = getTableColumns(trendTopics);
    expect(columns.sourceType.notNull).toBe(true);
    expect(columns.sourceRef.notNull).toBe(true);
    expect(columns.evidence.notNull).toBe(true);
    expect(columns.observedAt.notNull).toBe(true);
    expect(columns.expiresAt.notNull).toBe(false);
  });

  it('has an index on observedAt (freshness queries)', () => {
    const indexNames = getTableConfig(trendTopics).indexes.map((i) => i.config.name);
    expect(indexNames).toContain('trend_topics_observed_at_idx');
  });

  it('has sourceType, status, and archivedAt-consistency CHECK constraints', () => {
    const checkNames = getTableConfig(trendTopics).checks.map((c) => c.name);
    expect(checkNames).toContain('trend_topics_source_type_check');
    expect(checkNames).toContain('trend_topics_status_check');
    expect(checkNames).toContain('trend_topics_archived_at_consistency_check');
  });
});
