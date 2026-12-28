import { describe, expect, it } from 'vitest';
import { getMigrationStatus } from '@/database/migrations/migrationStatus';
import type { MigrationHistory, MigrationManifest } from '@/database/migrations/types';

const manifest: MigrationManifest = {
  entries: [
    { id: '0000_a', order: 0, whenMillis: 100, risk: 'SAFE' },
    { id: '0001_b', order: 1, whenMillis: 200, risk: 'SAFE' },
  ],
};

describe('getMigrationStatus', () => {
  it('fresh database (no tracking table) with a non-empty manifest is behind, all pending', () => {
    const history: MigrationHistory = { applied: [], tableExists: false, queryOk: true };
    expect(getMigrationStatus(manifest, history)).toEqual({
      kind: 'behind',
      appliedCount: 0,
      pendingIds: ['0000_a', '0001_b'],
    });
  });

  it('fresh database with an empty manifest is current (nothing to do)', () => {
    const history: MigrationHistory = { applied: [], tableExists: false, queryOk: true };
    expect(getMigrationStatus({ entries: [] }, history)).toEqual({
      kind: 'current',
      appliedCount: 0,
      latestMigrationId: null,
    });
  });

  it('fully applied, in order, is current', () => {
    const history: MigrationHistory = {
      applied: [
        { createdAtMillis: 100, manifestId: '0000_a' },
        { createdAtMillis: 200, manifestId: '0001_b' },
      ],
      tableExists: true,
      queryOk: true,
    };
    expect(getMigrationStatus(manifest, history)).toEqual({
      kind: 'current',
      appliedCount: 2,
      latestMigrationId: '0001_b',
    });
  });

  it('a proper prefix applied is behind, with the remainder as pendingIds', () => {
    const history: MigrationHistory = {
      applied: [{ createdAtMillis: 100, manifestId: '0000_a' }],
      tableExists: true,
      queryOk: true,
    };
    expect(getMigrationStatus(manifest, history)).toEqual({
      kind: 'behind',
      appliedCount: 1,
      pendingIds: ['0001_b'],
    });
  });

  it('an applied migration with no manifest match (manifestId: null) is ahead, not behind', () => {
    const history: MigrationHistory = {
      applied: [
        { createdAtMillis: 100, manifestId: '0000_a' },
        { createdAtMillis: 999, manifestId: null },
      ],
      tableExists: true,
      queryOk: true,
    };
    expect(getMigrationStatus(manifest, history)).toEqual({
      kind: 'ahead',
      unknownAppliedCount: 1,
    });
  });

  it('an out-of-order applied sequence is corrupted, not silently accepted', () => {
    const history: MigrationHistory = {
      applied: [{ createdAtMillis: 200, manifestId: '0001_b' }],
      tableExists: true,
      queryOk: true,
    };
    expect(getMigrationStatus(manifest, history)).toEqual({
      kind: 'corrupted',
      reason: 'Applied migration sequence does not match the manifest order.',
    });
  });

  it('an unreadable tracking table (exists but query fails) is corrupted', () => {
    const history: MigrationHistory = { applied: [], tableExists: true, queryOk: false };
    expect(getMigrationStatus(manifest, history)).toEqual({
      kind: 'corrupted',
      reason: 'Migration tracking table exists but could not be read.',
    });
  });
});
