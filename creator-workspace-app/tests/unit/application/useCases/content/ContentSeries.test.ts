import { beforeEach, describe, expect, it } from 'vitest';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';
import { createArchiveCreatorAccountUseCase } from '@/application/useCases/creator/ArchiveCreatorAccountUseCase';
import { createCreateCreatorAccountUseCase } from '@/application/useCases/creator/CreateCreatorAccountUseCase';
import { createCreateCreatorProfileUseCase } from '@/application/useCases/creator/CreateCreatorProfileUseCase';
import { createPauseCreatorAccountUseCase } from '@/application/useCases/creator/PauseCreatorAccountUseCase';
import { createArchiveContentSeriesUseCase } from '@/application/useCases/content/ArchiveContentSeriesUseCase';
import { createCreateContentSeriesUseCase } from '@/application/useCases/content/CreateContentSeriesUseCase';
import { createRenameContentSeriesUseCase } from '@/application/useCases/content/RenameContentSeriesUseCase';
import { createRestoreContentSeriesUseCase } from '@/application/useCases/content/RestoreContentSeriesUseCase';
import { createSoftDeleteContentSeriesUseCase } from '@/application/useCases/content/SoftDeleteContentSeriesUseCase';
import { createUpdateContentSeriesDescriptionUseCase } from '@/application/useCases/content/UpdateContentSeriesDescriptionUseCase';
import type { CreatorProfileId } from '@/domain/creator/ids';
import {
  createFakeUnitOfWork,
  createSequentialClock,
  createSequentialIdGenerator,
} from '../testHarness';

describe('ContentSeries use cases', () => {
  let unitOfWork: UnitOfWork;
  let clock: Clock;
  let idGenerator: IdGenerator;

  beforeEach(() => {
    unitOfWork = createFakeUnitOfWork();
    clock = createSequentialClock();
    idGenerator = createSequentialIdGenerator();
  });

  async function createProfile() {
    const useCase = createCreateCreatorProfileUseCase(unitOfWork, { clock, idGenerator });
    const result = await useCase.execute({ displayName: 'Ada' });
    if (!result.ok) throw new Error('setup failed');
    return result.value;
  }

  async function createAccount(profileId: CreatorProfileId) {
    const useCase = createCreateCreatorAccountUseCase(unitOfWork, { clock, idGenerator });
    const result = await useCase.execute({
      creatorProfileId: profileId,
      name: 'Main Account',
      platformKind: 'TIKTOK',
    });
    if (!result.ok) throw new Error('setup failed');
    return result.value;
  }

  it('32. create Series success', async () => {
    const profile = await createProfile();
    const account = await createAccount(profile.id);
    const createSeries = createCreateContentSeriesUseCase(unitOfWork, { clock, idGenerator });

    const result = await createSeries.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      name: 'Weight Loss Plan',
    });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.creatorAccountId).toBe(account.id);
  });

  it('33. cross-profile account rejected (OWNERSHIP_MISMATCH)', async () => {
    const profileA = await createProfile();
    const profileB = await createProfile();
    const accountUnderB = await createAccount(profileB.id);
    const createSeries = createCreateContentSeriesUseCase(unitOfWork, { clock, idGenerator });

    const result = await createSeries.execute({
      creatorProfileId: profileA.id,
      creatorAccountId: accountUnderB.id,
      name: 'Series A',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('OWNERSHIP_MISMATCH');
  });

  it('34. archived account rejected (ENTITY_ARCHIVED)', async () => {
    const profile = await createProfile();
    const account = await createAccount(profile.id);
    const archiveAccount = createArchiveCreatorAccountUseCase(unitOfWork, { clock });
    await archiveAccount.execute({ creatorAccountId: account.id });
    const createSeries = createCreateContentSeriesUseCase(unitOfWork, { clock, idGenerator });

    const result = await createSeries.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      name: 'Series A',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('ENTITY_ARCHIVED');
  });

  it('35. paused account allowed', async () => {
    const profile = await createProfile();
    const account = await createAccount(profile.id);
    const pauseAccount = createPauseCreatorAccountUseCase(unitOfWork, { clock });
    await pauseAccount.execute({ creatorAccountId: account.id });
    const createSeries = createCreateContentSeriesUseCase(unitOfWork, { clock, idGenerator });

    const result = await createSeries.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      name: 'Series A',
    });

    expect(result.ok).toBe(true);
  });

  async function createSeries() {
    const profile = await createProfile();
    const account = await createAccount(profile.id);
    const useCase = createCreateContentSeriesUseCase(unitOfWork, { clock, idGenerator });
    const result = await useCase.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      name: 'Series A',
    });
    if (!result.ok) throw new Error('setup failed');
    return result.value;
  }

  it('36. rename', async () => {
    const series = await createSeries();
    const rename = createRenameContentSeriesUseCase(unitOfWork, { clock });

    const result = await rename.execute({ contentSeriesId: series.id, name: 'New Name' });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.name).toBe('New Name');
  });

  it('37. description', async () => {
    const series = await createSeries();
    const updateDescription = createUpdateContentSeriesDescriptionUseCase(unitOfWork, { clock });

    const result = await updateDescription.execute({
      contentSeriesId: series.id,
      description: 'A great series',
    });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.description).toBe('A great series');
  });

  it('38. archive', async () => {
    const series = await createSeries();
    const archive = createArchiveContentSeriesUseCase(unitOfWork, { clock });

    const result = await archive.execute({ contentSeriesId: series.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.status).toBe('ARCHIVED');
  });

  it('39. restore', async () => {
    const series = await createSeries();
    const archive = createArchiveContentSeriesUseCase(unitOfWork, { clock });
    await archive.execute({ contentSeriesId: series.id });
    const restore = createRestoreContentSeriesUseCase(unitOfWork, { clock });

    const result = await restore.execute({ contentSeriesId: series.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.status).toBe('ACTIVE');
  });

  it('40. delete', async () => {
    const series = await createSeries();
    const softDelete = createSoftDeleteContentSeriesUseCase(unitOfWork, { clock });

    const result = await softDelete.execute({ contentSeriesId: series.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.deletedAt).not.toBeNull();
  });
});
