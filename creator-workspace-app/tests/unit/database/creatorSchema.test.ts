import { getTableColumns, getTableName } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/sqlite-core';
import { describe, expect, it } from 'vitest';
import { creatorAccounts, creatorProfiles } from '@/database/schema/creatorSchema';

describe('creator_profiles schema', () => {
  it('maps to the expected table name', () => {
    expect(getTableName(creatorProfiles)).toBe('creator_profiles');
  });

  it('has exactly the expected columns', () => {
    const columns = Object.keys(getTableColumns(creatorProfiles)).sort();
    expect(columns).toEqual(
      ['id', 'displayName', 'status', 'createdAt', 'updatedAt', 'archivedAt', 'deletedAt'].sort(),
    );
  });

  it('id is the primary key and NOT NULL', () => {
    const columns = getTableColumns(creatorProfiles);
    expect(columns.id.primary).toBe(true);
    expect(columns.id.notNull).toBe(true);
  });

  it('required columns are NOT NULL', () => {
    const columns = getTableColumns(creatorProfiles);
    expect(columns.displayName.notNull).toBe(true);
    expect(columns.status.notNull).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);
  });

  it('archivedAt/deletedAt are nullable', () => {
    const columns = getTableColumns(creatorProfiles);
    expect(columns.archivedAt.notNull).toBe(false);
    expect(columns.deletedAt.notNull).toBe(false);
  });

  it('has no foreign keys (root aggregate)', () => {
    expect(getTableConfig(creatorProfiles).foreignKeys).toHaveLength(0);
  });

  it('has a status CHECK constraint and an archivedAt-consistency CHECK constraint', () => {
    const checkNames = getTableConfig(creatorProfiles).checks.map((c) => c.name);
    expect(checkNames).toContain('creator_profiles_status_check');
    expect(checkNames).toContain('creator_profiles_archived_at_consistency_check');
  });
});

describe('creator_accounts schema', () => {
  it('maps to the expected table name', () => {
    expect(getTableName(creatorAccounts)).toBe('creator_accounts');
  });

  it('has exactly the expected columns', () => {
    const columns = Object.keys(getTableColumns(creatorAccounts)).sort();
    expect(columns).toEqual(
      [
        'id',
        'creatorProfileId',
        'name',
        'platformKind',
        'platformAccountId',
        'handle',
        'status',
        'createdAt',
        'updatedAt',
        'archivedAt',
        'deletedAt',
      ].sort(),
    );
  });

  it('id is the primary key and NOT NULL', () => {
    const columns = getTableColumns(creatorAccounts);
    expect(columns.id.primary).toBe(true);
    expect(columns.id.notNull).toBe(true);
  });

  it('creatorProfileId, name, platformKind, status are NOT NULL', () => {
    const columns = getTableColumns(creatorAccounts);
    expect(columns.creatorProfileId.notNull).toBe(true);
    expect(columns.name.notNull).toBe(true);
    expect(columns.platformKind.notNull).toBe(true);
    expect(columns.status.notNull).toBe(true);
  });

  it('platformAccountId and handle are nullable', () => {
    const columns = getTableColumns(creatorAccounts);
    expect(columns.platformAccountId.notNull).toBe(false);
    expect(columns.handle.notNull).toBe(false);
  });

  it('has exactly one foreign key: creatorProfileId -> creator_profiles.id, ON DELETE restrict', () => {
    const fks = getTableConfig(creatorAccounts).foreignKeys;
    expect(fks).toHaveLength(1);
    const fk = fks[0]!;
    const ref = fk.reference();
    expect(getTableName(ref.foreignTable)).toBe('creator_profiles');
    expect(ref.foreignColumns.map((c) => c.name)).toEqual(['id']);
    expect(ref.columns.map((c) => c.name)).toEqual(['creator_profile_id']);
    expect(fk.onDelete).toBe('restrict');
  });

  it('has an index on creatorProfileId', () => {
    const indexNames = getTableConfig(creatorAccounts).indexes.map((i) => i.config.name);
    expect(indexNames).toContain('creator_accounts_creator_profile_id_idx');
  });

  it('has no UNIQUE(creator_profile_id, platform_kind) — one profile may have multiple accounts on the same platform', () => {
    expect(getTableConfig(creatorAccounts).uniqueConstraints).toHaveLength(0);
  });

  it('has platformKind, status, and archivedAt-consistency CHECK constraints', () => {
    const checkNames = getTableConfig(creatorAccounts).checks.map((c) => c.name);
    expect(checkNames).toContain('creator_accounts_platform_kind_check');
    expect(checkNames).toContain('creator_accounts_status_check');
    expect(checkNames).toContain('creator_accounts_archived_at_consistency_check');
  });
});
