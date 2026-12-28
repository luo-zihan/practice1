import { describe, expect, it } from 'vitest';
import { checkDatabaseCompatibility } from '@/database/compatibility';
import type { MigrationStatus } from '@/database/migrations/types';

describe('checkDatabaseCompatibility', () => {
  it('COMPATIBLE_CURRENT when format matches and migration status is current', () => {
    const status: MigrationStatus = {
      kind: 'current',
      appliedCount: 1,
      latestMigrationId: '0000_a',
    };
    const result = checkDatabaseCompatibility({
      metadataDatabaseFormatVersion: 1,
      supportedDatabaseFormatVersion: 1,
      migrationStatus: status,
    });
    expect(result).toEqual({ kind: 'COMPATIBLE_CURRENT' });
  });

  it('COMPATIBLE_MIGRATION_REQUIRED when format matches and migration status is behind', () => {
    const status: MigrationStatus = {
      kind: 'behind',
      appliedCount: 0,
      pendingIds: ['0000_a', '0001_b'],
    };
    const result = checkDatabaseCompatibility({
      metadataDatabaseFormatVersion: 1,
      supportedDatabaseFormatVersion: 1,
      migrationStatus: status,
    });
    expect(result).toEqual({ kind: 'COMPATIBLE_MIGRATION_REQUIRED', pendingCount: 2 });
  });

  it('COMPATIBLE_MIGRATION_REQUIRED on a genuinely fresh database (no metadata row, nothing applied yet) — not CORRUPTED', () => {
    const status: MigrationStatus = { kind: 'behind', appliedCount: 0, pendingIds: ['0000_a'] };
    const result = checkDatabaseCompatibility({
      metadataDatabaseFormatVersion: null,
      supportedDatabaseFormatVersion: 1,
      migrationStatus: status,
    });
    expect(result).toEqual({ kind: 'COMPATIBLE_MIGRATION_REQUIRED', pendingCount: 1 });
  });

  it('CORRUPTED when metadata row is missing but migrations have already been applied', () => {
    const status: MigrationStatus = {
      kind: 'current',
      appliedCount: 1,
      latestMigrationId: '0000_a',
    };
    const result = checkDatabaseCompatibility({
      metadataDatabaseFormatVersion: null,
      supportedDatabaseFormatVersion: 1,
      migrationStatus: status,
    });
    expect(result.kind).toBe('CORRUPTED');
  });

  it('INCOMPATIBLE_FORMAT when the database format version is higher than supported', () => {
    const status: MigrationStatus = {
      kind: 'current',
      appliedCount: 1,
      latestMigrationId: '0000_a',
    };
    const result = checkDatabaseCompatibility({
      metadataDatabaseFormatVersion: 2,
      supportedDatabaseFormatVersion: 1,
      migrationStatus: status,
    });
    expect(result.kind).toBe('INCOMPATIBLE_FORMAT');
  });

  it('INCOMPATIBLE_FORMAT when the database format version is lower than supported', () => {
    const status: MigrationStatus = {
      kind: 'current',
      appliedCount: 1,
      latestMigrationId: '0000_a',
    };
    const result = checkDatabaseCompatibility({
      metadataDatabaseFormatVersion: 0,
      supportedDatabaseFormatVersion: 1,
      migrationStatus: status,
    });
    expect(result.kind).toBe('INCOMPATIBLE_FORMAT');
  });

  it('INCOMPATIBLE_NEWER_DATABASE when format matches but migration status is ahead — never auto-downgrades', () => {
    const status: MigrationStatus = { kind: 'ahead', unknownAppliedCount: 1 };
    const result = checkDatabaseCompatibility({
      metadataDatabaseFormatVersion: 1,
      supportedDatabaseFormatVersion: 1,
      migrationStatus: status,
    });
    expect(result.kind).toBe('INCOMPATIBLE_NEWER_DATABASE');
  });

  it('CORRUPTED when format matches but migration status is corrupted', () => {
    const status: MigrationStatus = { kind: 'corrupted', reason: 'mismatch' };
    const result = checkDatabaseCompatibility({
      metadataDatabaseFormatVersion: 1,
      supportedDatabaseFormatVersion: 1,
      migrationStatus: status,
    });
    expect(result).toEqual({ kind: 'CORRUPTED', reason: 'mismatch' });
  });

  it('is a healthy-but-incompatible concept distinct from DatabaseHealthResult — kind values never overlap with health status strings', () => {
    const status: MigrationStatus = { kind: 'ahead', unknownAppliedCount: 1 };
    const result = checkDatabaseCompatibility({
      metadataDatabaseFormatVersion: 1,
      supportedDatabaseFormatVersion: 1,
      migrationStatus: status,
    });
    expect(['healthy', 'degraded', 'failed']).not.toContain(result.kind);
  });
});
