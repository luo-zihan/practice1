import { describe, expect, it } from 'vitest';
import { createFakeRepositories } from '@/domain/repositories/testing/createFakeRepositories';
import { FakeDatabaseMetadataRepository } from '@/domain/repositories/testing/FakeDatabaseMetadataRepository';
import { createApplicationServices } from '@/application/createApplicationServices';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';

const fakeUnitOfWork: UnitOfWork = {
  run: (work) =>
    work({
      repositories: createFakeRepositories(),
    }),
};

describe('createApplicationServices (plain factory DI, no container)', () => {
  it('wires a fake repository into a working GetDatabaseStatusUseCase', async () => {
    const repository = new FakeDatabaseMetadataRepository();
    repository.setStatus({
      health: 'healthy',
      compatibility: 'COMPATIBLE_CURRENT',
      schemaVersion: 1,
      databaseFormatVersion: 1,
    });

    const services = createApplicationServices({
      repositories: { databaseMetadata: repository },
      unitOfWork: fakeUnitOfWork,
    });

    const result = await services.getDatabaseStatus.execute();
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

  it('is a plain object factory, not a class instance requiring `new`', () => {
    const services = createApplicationServices({
      repositories: { databaseMetadata: new FakeDatabaseMetadataRepository() },
      unitOfWork: fakeUnitOfWork,
    });
    expect(services.constructor).toBe(Object);
  });
});
