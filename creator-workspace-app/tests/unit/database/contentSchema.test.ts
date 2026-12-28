import { getTableColumns, getTableName } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/sqlite-core';
import { describe, expect, it } from 'vitest';
import { contentPlans, contentSeries } from '@/database/schema/contentSchema';

function fkByColumn(table: Parameters<typeof getTableConfig>[0], column: string) {
  const fks = getTableConfig(table).foreignKeys;
  const fk = fks.find((candidate) => candidate.reference().columns[0]?.name === column);
  if (!fk) throw new Error(`no foreign key found for column ${column}`);
  return fk;
}

describe('content_series schema', () => {
  it('maps to the expected table name', () => {
    expect(getTableName(contentSeries)).toBe('content_series');
  });

  it('has exactly the expected columns', () => {
    const columns = Object.keys(getTableColumns(contentSeries)).sort();
    expect(columns).toEqual(
      [
        'id',
        'creatorProfileId',
        'creatorAccountId',
        'name',
        'description',
        'status',
        'createdAt',
        'updatedAt',
        'archivedAt',
        'deletedAt',
      ].sort(),
    );
  });

  it('creatorAccountId is required (never nullable) — unlike ideas/topics', () => {
    const columns = getTableColumns(contentSeries);
    expect(columns.creatorAccountId.notNull).toBe(true);
    expect(columns.creatorProfileId.notNull).toBe(true);
  });

  it('has two RESTRICT foreign keys to creator_profiles and creator_accounts', () => {
    const fks = getTableConfig(contentSeries).foreignKeys;
    expect(fks).toHaveLength(2);
    const profileFk = fkByColumn(contentSeries, 'creator_profile_id');
    expect(getTableName(profileFk.reference().foreignTable)).toBe('creator_profiles');
    expect(profileFk.onDelete).toBe('restrict');
    const accountFk = fkByColumn(contentSeries, 'creator_account_id');
    expect(getTableName(accountFk.reference().foreignTable)).toBe('creator_accounts');
    expect(accountFk.onDelete).toBe('restrict');
  });

  it('has status and archivedAt-consistency CHECK constraints', () => {
    const checkNames = getTableConfig(contentSeries).checks.map((c) => c.name);
    expect(checkNames).toContain('content_series_status_check');
    expect(checkNames).toContain('content_series_archived_at_consistency_check');
  });
});

describe('content_plans schema', () => {
  it('maps to the expected table name', () => {
    expect(getTableName(contentPlans)).toBe('content_plans');
  });

  it('has exactly the expected columns', () => {
    const columns = Object.keys(getTableColumns(contentPlans)).sort();
    expect(columns).toEqual(
      [
        'id',
        'creatorProfileId',
        'creatorAccountId',
        'seriesId',
        'topicId',
        'title',
        'contentType',
        'lifecycleStage',
        'recordStatus',
        'plannedPublishAt',
        'createdAt',
        'updatedAt',
        'archivedAt',
        'deletedAt',
      ].sort(),
    );
  });

  it('seriesId and topicId are nullable; every other reference/status column is NOT NULL', () => {
    const columns = getTableColumns(contentPlans);
    expect(columns.seriesId.notNull).toBe(false);
    expect(columns.topicId.notNull).toBe(false);
    expect(columns.creatorProfileId.notNull).toBe(true);
    expect(columns.creatorAccountId.notNull).toBe(true);
    expect(columns.lifecycleStage.notNull).toBe(true);
    expect(columns.recordStatus.notNull).toBe(true);
  });

  it('plannedPublishAt is nullable', () => {
    expect(getTableColumns(contentPlans).plannedPublishAt.notNull).toBe(false);
  });

  it('has four RESTRICT foreign keys: profile, account, series, topic', () => {
    const fks = getTableConfig(contentPlans).foreignKeys;
    expect(fks).toHaveLength(4);
    for (const fk of fks) {
      expect(fk.onDelete).toBe('restrict');
    }
    expect(
      getTableName(fkByColumn(contentPlans, 'creator_profile_id').reference().foreignTable),
    ).toBe('creator_profiles');
    expect(
      getTableName(fkByColumn(contentPlans, 'creator_account_id').reference().foreignTable),
    ).toBe('creator_accounts');
    expect(getTableName(fkByColumn(contentPlans, 'series_id').reference().foreignTable)).toBe(
      'content_series',
    );
    expect(getTableName(fkByColumn(contentPlans, 'topic_id').reference().foreignTable)).toBe(
      'topics',
    );
  });

  it('has indexes on every FK column plus lifecycleStage, recordStatus, and plannedPublishAt', () => {
    const indexNames = getTableConfig(contentPlans).indexes.map((i) => i.config.name);
    expect(indexNames).toContain('content_plans_creator_profile_id_idx');
    expect(indexNames).toContain('content_plans_creator_account_id_idx');
    expect(indexNames).toContain('content_plans_series_id_idx');
    expect(indexNames).toContain('content_plans_topic_id_idx');
    expect(indexNames).toContain('content_plans_lifecycle_stage_idx');
    expect(indexNames).toContain('content_plans_record_status_idx');
    expect(indexNames).toContain('content_plans_planned_publish_at_idx');
  });

  it('has the composite (creatorAccountId, recordStatus, plannedPublishAt) index for the future list/calendar query', () => {
    const index = getTableConfig(contentPlans).indexes.find(
      (i) => i.config.name === 'content_plans_account_status_planned_publish_idx',
    );
    expect(index).toBeDefined();
    expect(
      index?.config.columns.map((c) => (typeof c === 'object' && 'name' in c ? c.name : c)),
    ).toEqual(['creator_account_id', 'record_status', 'planned_publish_at']);
  });

  it('has contentType, lifecycleStage, recordStatus, and archivedAt-consistency CHECK constraints', () => {
    const checkNames = getTableConfig(contentPlans).checks.map((c) => c.name);
    expect(checkNames).toContain('content_plans_content_type_check');
    expect(checkNames).toContain('content_plans_lifecycle_stage_check');
    expect(checkNames).toContain('content_plans_record_status_check');
    expect(checkNames).toContain('content_plans_archived_at_consistency_check');
  });
});
