import { describe, expect, it } from 'vitest';
import { FakeDatabaseMetadataRepository } from '@/domain/repositories/testing/FakeDatabaseMetadataRepository';
import { createGetDatabaseStatusUseCase } from '@/application/useCases/getDatabaseStatus/GetDatabaseStatusUseCase';

describe('GetDatabaseStatusUseCase', () => {
  it('returns ok(...) with health/compatibility/schemaVersion/databaseFormatVersion from the repository', async () => {
    const repository = new FakeDatabaseMetadataRepository();
    repository.setStatus({
      health: 'healthy',
      compatibility: 'COMPATIBLE_CURRENT',
      schemaVersion: 1,
      databaseFormatVersion: 1,
    });
    const useCase = createGetDatabaseStatusUseCase(repository);

    const result = await useCase.execute();

    expect(result).toEqual({
      ok: true,
      value: {
        health: 'healthy',
        compatibility: 'COMPATIBLE_CURRENT',
        schemaVersion: 1,
        databaseFormatVersion: 1,
      },
    });
  });

  it('reflects a degraded/incompatible status without throwing — the use case just reports it', async () => {
    const repository = new FakeDatabaseMetadataRepository();
    repository.setStatus({
      health: 'healthy',
      compatibility: 'INCOMPATIBLE_NEWER_DATABASE',
      schemaVersion: 5,
      databaseFormatVersion: 1,
    });
    const useCase = createGetDatabaseStatusUseCase(repository);

    const result = await useCase.execute();

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.compatibility).toBe('INCOMPATIBLE_NEWER_DATABASE');
    }
  });

  it('maps a repository failure into err(ApplicationError) instead of throwing out of execute()', async () => {
    const repository = new FakeDatabaseMetadataRepository();
    repository.getStatus = () => {
      throw new Error('boom');
    };
    const useCase = createGetDatabaseStatusUseCase(repository);

    const result = await useCase.execute();

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('OPERATION_FAILED');
    }
  });
});
