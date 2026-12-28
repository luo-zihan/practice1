import { describe, expect, it } from 'vitest';
import { validateDatabaseMetadata } from '@/database/metadataValidation';
import type { DatabaseMetadataRecord } from '@/domain/repositories/DatabaseMetadataRepository';
import type { MigrationStatus } from '@/database/migrations/types';

const currentStatus: MigrationStatus = {
  kind: 'current',
  appliedCount: 1,
  latestMigrationId: '0000_a',
};

const validRow: DatabaseMetadataRecord = {
  schemaVersion: 1,
  databaseFormatVersion: 1,
  lastMigrationId: '0000_a',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('validateDatabaseMetadata', () => {
  it('accepts a well-formed row consistent with migration status', () => {
    const result = validateDatabaseMetadata(validRow, {
      supportedDatabaseFormatVersion: 1,
      migrationStatus: currentStatus,
    });
    expect(result).toEqual({ valid: true });
  });

  it('rejects a missing row rather than guessing/repairing it', () => {
    const result = validateDatabaseMetadata(undefined, {
      supportedDatabaseFormatVersion: 1,
      migrationStatus: currentStatus,
    });
    expect(result.valid).toBe(false);
  });

  it('rejects a non-positive databaseFormatVersion', () => {
    const result = validateDatabaseMetadata(
      { ...validRow, databaseFormatVersion: 0 },
      { supportedDatabaseFormatVersion: 1, migrationStatus: currentStatus },
    );
    expect(result.valid).toBe(false);
  });

  it('rejects a negative schemaVersion', () => {
    const result = validateDatabaseMetadata(
      { ...validRow, schemaVersion: -1 },
      { supportedDatabaseFormatVersion: 1, migrationStatus: currentStatus },
    );
    expect(result.valid).toBe(false);
  });

  it('rejects a databaseFormatVersion newer than this app build supports', () => {
    const result = validateDatabaseMetadata(
      { ...validRow, databaseFormatVersion: 2 },
      { supportedDatabaseFormatVersion: 1, migrationStatus: currentStatus },
    );
    expect(result.valid).toBe(false);
  });

  it('rejects an invalid createdAt timestamp', () => {
    const result = validateDatabaseMetadata(
      { ...validRow, createdAt: 'not-a-date' },
      { supportedDatabaseFormatVersion: 1, migrationStatus: currentStatus },
    );
    expect(result.valid).toBe(false);
  });

  it('rejects an invalid updatedAt timestamp', () => {
    const result = validateDatabaseMetadata(
      { ...validRow, updatedAt: 'not-a-date' },
      { supportedDatabaseFormatVersion: 1, migrationStatus: currentStatus },
    );
    expect(result.valid).toBe(false);
  });

  it('rejects schemaVersion that does not match the independently-computed applied migration count', () => {
    const result = validateDatabaseMetadata(
      { ...validRow, schemaVersion: 5 },
      { supportedDatabaseFormatVersion: 1, migrationStatus: currentStatus },
    );
    expect(result.valid).toBe(false);
  });

  it('rejects lastMigrationId that does not match the latest applied migration', () => {
    const result = validateDatabaseMetadata(
      { ...validRow, lastMigrationId: '0099_wrong' },
      { supportedDatabaseFormatVersion: 1, migrationStatus: currentStatus },
    );
    expect(result.valid).toBe(false);
  });

  it('cross-checks schemaVersion against appliedCount for a behind status too', () => {
    const behindStatus: MigrationStatus = {
      kind: 'behind',
      appliedCount: 1,
      pendingIds: ['0001_b'],
    };
    const result = validateDatabaseMetadata(
      { ...validRow, schemaVersion: 1 },
      { supportedDatabaseFormatVersion: 1, migrationStatus: behindStatus },
    );
    expect(result.valid).toBe(true);
  });
});
