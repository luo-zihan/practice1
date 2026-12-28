import { beforeEach, describe, expect, it } from 'vitest';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';
import { createArchiveCreatorProfileUseCase } from '@/application/useCases/creator/ArchiveCreatorProfileUseCase';
import { createCreateCreatorProfileUseCase } from '@/application/useCases/creator/CreateCreatorProfileUseCase';
import { createGetCreatorProfileUseCase } from '@/application/useCases/creator/GetCreatorProfileUseCase';
import { createRenameCreatorProfileUseCase } from '@/application/useCases/creator/RenameCreatorProfileUseCase';
import { createRestoreCreatorProfileUseCase } from '@/application/useCases/creator/RestoreCreatorProfileUseCase';
import { createSoftDeleteCreatorProfileUseCase } from '@/application/useCases/creator/SoftDeleteCreatorProfileUseCase';
import type { CreatorProfileId } from '@/domain/creator/ids';
import {
  createFakeUnitOfWork,
  createSequentialClock,
  createSequentialIdGenerator,
} from '../testHarness';

describe('CreatorProfile use cases', () => {
  let unitOfWork: UnitOfWork;
  let clock: Clock;
  let idGenerator: IdGenerator;

  beforeEach(() => {
    unitOfWork = createFakeUnitOfWork();
    clock = createSequentialClock();
    idGenerator = createSequentialIdGenerator();
  });

  it('1. create profile success', async () => {
    const useCase = createCreateCreatorProfileUseCase(unitOfWork, { clock, idGenerator });
    const result = await useCase.execute({ displayName: 'Ada' });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.displayName).toBe('Ada');
      expect(result.value.status).toBe('ACTIVE');
    }
  });

  it('2. rename profile', async () => {
    const create = createCreateCreatorProfileUseCase(unitOfWork, { clock, idGenerator });
    const rename = createRenameCreatorProfileUseCase(unitOfWork, { clock });
    const created = await create.execute({ displayName: 'Ada' });
    if (!created.ok) throw new Error('setup failed');

    const result = await rename.execute({
      creatorProfileId: created.value.id,
      displayName: 'Ada L.',
    });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.displayName).toBe('Ada L.');
  });

  it('3. archive profile', async () => {
    const create = createCreateCreatorProfileUseCase(unitOfWork, { clock, idGenerator });
    const archive = createArchiveCreatorProfileUseCase(unitOfWork, { clock });
    const created = await create.execute({ displayName: 'Ada' });
    if (!created.ok) throw new Error('setup failed');

    const result = await archive.execute({ creatorProfileId: created.value.id });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.status).toBe('ARCHIVED');
      expect(result.value.archivedAt).not.toBeNull();
    }
  });

  it('4. restore profile', async () => {
    const create = createCreateCreatorProfileUseCase(unitOfWork, { clock, idGenerator });
    const archive = createArchiveCreatorProfileUseCase(unitOfWork, { clock });
    const restore = createRestoreCreatorProfileUseCase(unitOfWork, { clock });
    const created = await create.execute({ displayName: 'Ada' });
    if (!created.ok) throw new Error('setup failed');
    await archive.execute({ creatorProfileId: created.value.id });

    const result = await restore.execute({ creatorProfileId: created.value.id });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.status).toBe('ACTIVE');
      expect(result.value.archivedAt).toBeNull();
    }
  });

  it('5. soft delete profile', async () => {
    const create = createCreateCreatorProfileUseCase(unitOfWork, { clock, idGenerator });
    const softDelete = createSoftDeleteCreatorProfileUseCase(unitOfWork, { clock });
    const get = createGetCreatorProfileUseCase(unitOfWork);
    const created = await create.execute({ displayName: 'Ada' });
    if (!created.ok) throw new Error('setup failed');

    const result = await softDelete.execute({ creatorProfileId: created.value.id });
    expect(result.ok).toBe(true);

    const afterDelete = await get.execute({ creatorProfileId: created.value.id });
    expect(afterDelete.ok).toBe(false);
    if (!afterDelete.ok) expect(afterDelete.error.code).toBe('NOT_FOUND');
  });

  it('rename of a missing profile returns NOT_FOUND', async () => {
    const rename = createRenameCreatorProfileUseCase(unitOfWork, { clock });
    const result = await rename.execute({
      creatorProfileId: 'missing' as CreatorProfileId,
      displayName: 'X',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('NOT_FOUND');
  });

  it('archiving an already-archived profile is rejected (INVALID_STATE_TRANSITION)', async () => {
    const create = createCreateCreatorProfileUseCase(unitOfWork, { clock, idGenerator });
    const archive = createArchiveCreatorProfileUseCase(unitOfWork, { clock });
    const created = await create.execute({ displayName: 'Ada' });
    if (!created.ok) throw new Error('setup failed');
    await archive.execute({ creatorProfileId: created.value.id });

    const result = await archive.execute({ creatorProfileId: created.value.id });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('an empty display name is rejected (VALIDATION_ERROR)', async () => {
    const create = createCreateCreatorProfileUseCase(unitOfWork, { clock, idGenerator });
    const result = await create.execute({ displayName: '   ' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('VALIDATION_ERROR');
  });
});
