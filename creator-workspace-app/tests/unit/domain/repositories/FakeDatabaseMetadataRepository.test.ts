import { describe, expect, it } from 'vitest';
import { FakeDatabaseMetadataRepository } from '@/domain/repositories/testing/FakeDatabaseMetadataRepository';

describe('FakeDatabaseMetadataRepository (fake-specific, not part of the shared contract)', () => {
  it('defaults getStatus() to a healthy/current snapshot', () => {
    const repo = new FakeDatabaseMetadataRepository();
    expect(repo.getStatus()).toEqual({
      health: 'healthy',
      compatibility: 'COMPATIBLE_CURRENT',
      schemaVersion: null,
      databaseFormatVersion: null,
    });
  });

  it('setStatus() lets a test simulate an arbitrary status without touching the record', () => {
    const repo = new FakeDatabaseMetadataRepository();
    repo.setStatus({
      health: 'healthy',
      compatibility: 'INCOMPATIBLE_NEWER_DATABASE',
      schemaVersion: 5,
      databaseFormatVersion: 1,
    });
    expect(repo.getStatus().compatibility).toBe('INCOMPATIBLE_NEWER_DATABASE');
    expect(repo.get()).toBeUndefined();
  });

  it('can be constructed with an initial record/status for test setup convenience', () => {
    const repo = new FakeDatabaseMetadataRepository({
      record: {
        schemaVersion: 3,
        databaseFormatVersion: 1,
        lastMigrationId: '0002_c',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    });
    expect(repo.get()?.schemaVersion).toBe(3);
  });
});
