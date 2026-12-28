import { beforeEach, describe, expect, it } from 'vitest';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';
import { createArchiveCreatorAccountUseCase } from '@/application/useCases/creator/ArchiveCreatorAccountUseCase';
import { createArchiveCreatorProfileUseCase } from '@/application/useCases/creator/ArchiveCreatorProfileUseCase';
import { createCreateCreatorAccountUseCase } from '@/application/useCases/creator/CreateCreatorAccountUseCase';
import { createCreateCreatorProfileUseCase } from '@/application/useCases/creator/CreateCreatorProfileUseCase';
import { createLinkPlatformAccountIdUseCase } from '@/application/useCases/creator/LinkPlatformAccountIdUseCase';
import { createPauseCreatorAccountUseCase } from '@/application/useCases/creator/PauseCreatorAccountUseCase';
import { createRenameCreatorAccountUseCase } from '@/application/useCases/creator/RenameCreatorAccountUseCase';
import { createRestoreCreatorAccountUseCase } from '@/application/useCases/creator/RestoreCreatorAccountUseCase';
import { createResumeCreatorAccountUseCase } from '@/application/useCases/creator/ResumeCreatorAccountUseCase';
import { createSoftDeleteCreatorAccountUseCase } from '@/application/useCases/creator/SoftDeleteCreatorAccountUseCase';
import { createSoftDeleteCreatorProfileUseCase } from '@/application/useCases/creator/SoftDeleteCreatorProfileUseCase';
import { createUpdateCreatorAccountHandleUseCase } from '@/application/useCases/creator/UpdateCreatorAccountHandleUseCase';
import type { CreatorProfileId } from '@/domain/creator/ids';
import {
  createFakeUnitOfWork,
  createSequentialClock,
  createSequentialIdGenerator,
} from '../testHarness';

describe('CreatorAccount use cases', () => {
  let unitOfWork: UnitOfWork;
  let clock: Clock;
  let idGenerator: IdGenerator;

  beforeEach(() => {
    unitOfWork = createFakeUnitOfWork();
    clock = createSequentialClock();
    idGenerator = createSequentialIdGenerator();
  });

  async function createProfile(displayName = 'Ada') {
    const useCase = createCreateCreatorProfileUseCase(unitOfWork, { clock, idGenerator });
    const result = await useCase.execute({ displayName });
    if (!result.ok) throw new Error('setup failed');
    return result.value;
  }

  it('6. create account success', async () => {
    const profile = await createProfile();
    const createAccount = createCreateCreatorAccountUseCase(unitOfWork, { clock, idGenerator });

    const result = await createAccount.execute({
      creatorProfileId: profile.id,
      name: 'Main Account',
      platformKind: 'TIKTOK',
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.creatorProfileId).toBe(profile.id);
      expect(result.value.status).toBe('ACTIVE');
    }
  });

  it('7. missing profile rejected', async () => {
    const createAccount = createCreateCreatorAccountUseCase(unitOfWork, { clock, idGenerator });

    const result = await createAccount.execute({
      creatorProfileId: 'missing' as CreatorProfileId,
      name: 'Main Account',
      platformKind: 'TIKTOK',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('NOT_FOUND');
  });

  it('8. archived profile rejected', async () => {
    const profile = await createProfile();
    const archiveProfile = createArchiveCreatorProfileUseCase(unitOfWork, { clock });
    await archiveProfile.execute({ creatorProfileId: profile.id });
    const createAccount = createCreateCreatorAccountUseCase(unitOfWork, { clock, idGenerator });

    const result = await createAccount.execute({
      creatorProfileId: profile.id,
      name: 'Main Account',
      platformKind: 'TIKTOK',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('ENTITY_ARCHIVED');
  });

  it('9. deleted profile rejected', async () => {
    const profile = await createProfile();
    const softDeleteProfile = createSoftDeleteCreatorProfileUseCase(unitOfWork, { clock });
    await softDeleteProfile.execute({ creatorProfileId: profile.id });
    const createAccount = createCreateCreatorAccountUseCase(unitOfWork, { clock, idGenerator });

    const result = await createAccount.execute({
      creatorProfileId: profile.id,
      name: 'Main Account',
      platformKind: 'TIKTOK',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('NOT_FOUND');
  });

  async function createAccount() {
    const profile = await createProfile();
    const useCase = createCreateCreatorAccountUseCase(unitOfWork, { clock, idGenerator });
    const result = await useCase.execute({
      creatorProfileId: profile.id,
      name: 'Main Account',
      platformKind: 'TIKTOK',
    });
    if (!result.ok) throw new Error('setup failed');
    return result.value;
  }

  it('10. rename account', async () => {
    const account = await createAccount();
    const rename = createRenameCreatorAccountUseCase(unitOfWork, { clock });

    const result = await rename.execute({ creatorAccountId: account.id, name: 'New Name' });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.name).toBe('New Name');
  });

  it('11. pause/resume', async () => {
    const account = await createAccount();
    const pause = createPauseCreatorAccountUseCase(unitOfWork, { clock });
    const resume = createResumeCreatorAccountUseCase(unitOfWork, { clock });

    const paused = await pause.execute({ creatorAccountId: account.id });
    expect(paused.ok).toBe(true);
    if (paused.ok) expect(paused.value.status).toBe('PAUSED');

    const resumed = await resume.execute({ creatorAccountId: account.id });
    expect(resumed.ok).toBe(true);
    if (resumed.ok) expect(resumed.value.status).toBe('ACTIVE');
  });

  it('12. archive/restore', async () => {
    const account = await createAccount();
    const archive = createArchiveCreatorAccountUseCase(unitOfWork, { clock });
    const restore = createRestoreCreatorAccountUseCase(unitOfWork, { clock });

    const archived = await archive.execute({ creatorAccountId: account.id });
    expect(archived.ok).toBe(true);
    if (archived.ok) expect(archived.value.status).toBe('ARCHIVED');

    const restored = await restore.execute({ creatorAccountId: account.id });
    expect(restored.ok).toBe(true);
    if (restored.ok) expect(restored.value.status).toBe('ACTIVE');
  });

  it('13. soft delete', async () => {
    const account = await createAccount();
    const softDelete = createSoftDeleteCreatorAccountUseCase(unitOfWork, { clock });

    const result = await softDelete.execute({ creatorAccountId: account.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.deletedAt).not.toBeNull();
  });

  it('14. update handle', async () => {
    const account = await createAccount();
    const updateHandle = createUpdateCreatorAccountHandleUseCase(unitOfWork, { clock });

    const result = await updateHandle.execute({ creatorAccountId: account.id, handle: '@ada' });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.handle).toBe('@ada');
  });

  it('15. link platform ID', async () => {
    const account = await createAccount();
    const link = createLinkPlatformAccountIdUseCase(unitOfWork, { clock });

    const result = await link.execute({ creatorAccountId: account.id, platformAccountId: 'ext-1' });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.platformAccountId).toBe('ext-1');
  });

  it('16. second platform ID rejected (CONFLICT)', async () => {
    const account = await createAccount();
    const link = createLinkPlatformAccountIdUseCase(unitOfWork, { clock });
    await link.execute({ creatorAccountId: account.id, platformAccountId: 'ext-1' });

    const result = await link.execute({ creatorAccountId: account.id, platformAccountId: 'ext-2' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('CONFLICT');
  });
});
