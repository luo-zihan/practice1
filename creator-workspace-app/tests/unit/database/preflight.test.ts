import { describe, expect, it } from 'vitest';
import { runMigrationPreflight } from '@/database/migrations/preflight';
import type {
  MigrationManifestValidationResult,
  MigrationStatus,
} from '@/database/migrations/types';
import type { DatabaseCompatibilityResult } from '@/database/compatibility';

const validManifest: MigrationManifestValidationResult = { valid: true, issues: [] };

describe('runMigrationPreflight', () => {
  it('fails (not blocked) on an invalid manifest — a build-time defect, not a per-database state', () => {
    const result = runMigrationPreflight({
      manifestValidation: { valid: false, issues: ['Duplicate migration id(s): a'] },
      compatibility: { kind: 'COMPATIBLE_CURRENT' },
      migrationStatus: { kind: 'current', appliedCount: 0, latestMigrationId: null },
    });
    expect(result.kind).toBe('failed');
  });

  it('is no-op when compatibility is COMPATIBLE_CURRENT', () => {
    const result = runMigrationPreflight({
      manifestValidation: validManifest,
      compatibility: { kind: 'COMPATIBLE_CURRENT' },
      migrationStatus: { kind: 'current', appliedCount: 1, latestMigrationId: '0000_a' },
    });
    expect(result).toEqual({ kind: 'no-op' });
  });

  it('is ready with pendingIds when compatibility is COMPATIBLE_MIGRATION_REQUIRED', () => {
    const migrationStatus: MigrationStatus = {
      kind: 'behind',
      appliedCount: 1,
      pendingIds: ['0001_b'],
    };
    const result = runMigrationPreflight({
      manifestValidation: validManifest,
      compatibility: { kind: 'COMPATIBLE_MIGRATION_REQUIRED', pendingCount: 1 },
      migrationStatus,
    });
    expect(result).toEqual({ kind: 'ready', pendingIds: ['0001_b'] });
  });

  const blockedCases: Extract<DatabaseCompatibilityResult, { reason: string }>[] = [
    { kind: 'INCOMPATIBLE_NEWER_DATABASE', reason: 'newer' },
    { kind: 'INCOMPATIBLE_FORMAT', reason: 'format' },
    { kind: 'CORRUPTED', reason: 'corrupted' },
    { kind: 'UNKNOWN', reason: 'unknown' },
  ];

  for (const compatibility of blockedCases) {
    it(`is blocked (never runs destructive/migration SQL) when compatibility is ${compatibility.kind}`, () => {
      const result = runMigrationPreflight({
        manifestValidation: validManifest,
        compatibility,
        migrationStatus: { kind: 'current', appliedCount: 0, latestMigrationId: null },
      });
      expect(result).toEqual({ kind: 'blocked', reason: compatibility.reason });
    });
  }

  it('never throws — every branch returns a typed result', () => {
    expect(() =>
      runMigrationPreflight({
        manifestValidation: { valid: false, issues: [] },
        compatibility: { kind: 'CORRUPTED', reason: 'x' },
        migrationStatus: { kind: 'corrupted', reason: 'x' },
      }),
    ).not.toThrow();
  });
});
