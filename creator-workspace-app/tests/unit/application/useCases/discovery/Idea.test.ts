import { beforeEach, describe, expect, it } from 'vitest';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';
import { createArchiveCreatorAccountUseCase } from '@/application/useCases/creator/ArchiveCreatorAccountUseCase';
import { createCreateCreatorAccountUseCase } from '@/application/useCases/creator/CreateCreatorAccountUseCase';
import { createCreateCreatorProfileUseCase } from '@/application/useCases/creator/CreateCreatorProfileUseCase';
import { createPauseCreatorAccountUseCase } from '@/application/useCases/creator/PauseCreatorAccountUseCase';
import { createAssignIdeaAccountUseCase } from '@/application/useCases/discovery/AssignIdeaAccountUseCase';
import { createClearIdeaAccountUseCase } from '@/application/useCases/discovery/ClearIdeaAccountUseCase';
import { createCreateIdeaUseCase } from '@/application/useCases/discovery/CreateIdeaUseCase';
import type { CreatorAccountId, CreatorProfileId } from '@/domain/creator/ids';
import {
  createFakeUnitOfWork,
  createSequentialClock,
  createSequentialIdGenerator,
} from '../testHarness';

describe('Idea use cases', () => {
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

  it('17. create Idea profile-only', async () => {
    const profile = await createProfile();
    const createIdea = createCreateIdeaUseCase(unitOfWork, { clock, idGenerator });

    const result = await createIdea.execute({ creatorProfileId: profile.id, title: 'Idea A' });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.creatorProfileId).toBe(profile.id);
      expect(result.value.creatorAccountId).toBeNull();
    }
  });

  it('18. create Idea with a same-profile account', async () => {
    const profile = await createProfile();
    const account = await createAccount(profile.id);
    const createIdea = createCreateIdeaUseCase(unitOfWork, { clock, idGenerator });

    const result = await createIdea.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Idea A',
    });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.creatorAccountId).toBe(account.id);
  });

  it('19. cross-profile account rejected (OWNERSHIP_MISMATCH)', async () => {
    const profileA = await createProfile();
    const profileB = await createProfile();
    const accountUnderB = await createAccount(profileB.id);
    const createIdea = createCreateIdeaUseCase(unitOfWork, { clock, idGenerator });

    const result = await createIdea.execute({
      creatorProfileId: profileA.id,
      creatorAccountId: accountUnderB.id,
      title: 'Idea A',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('OWNERSHIP_MISMATCH');
  });

  it('20. archived account rejected (ENTITY_ARCHIVED)', async () => {
    const profile = await createProfile();
    const account = await createAccount(profile.id);
    const archiveAccount = createArchiveCreatorAccountUseCase(unitOfWork, { clock });
    await archiveAccount.execute({ creatorAccountId: account.id });
    const createIdea = createCreateIdeaUseCase(unitOfWork, { clock, idGenerator });

    const result = await createIdea.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Idea A',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('ENTITY_ARCHIVED');
  });

  it('21. paused account allowed', async () => {
    const profile = await createProfile();
    const account = await createAccount(profile.id);
    const pauseAccount = createPauseCreatorAccountUseCase(unitOfWork, { clock });
    await pauseAccount.execute({ creatorAccountId: account.id });
    const createIdea = createCreateIdeaUseCase(unitOfWork, { clock, idGenerator });

    const result = await createIdea.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Idea A',
    });

    expect(result.ok).toBe(true);
  });

  it('22. assign Idea account', async () => {
    const profile = await createProfile();
    const account = await createAccount(profile.id);
    const createIdea = createCreateIdeaUseCase(unitOfWork, { clock, idGenerator });
    const created = await createIdea.execute({ creatorProfileId: profile.id, title: 'Idea A' });
    if (!created.ok) throw new Error('setup failed');
    const assign = createAssignIdeaAccountUseCase(unitOfWork, { clock });

    const result = await assign.execute({ ideaId: created.value.id, creatorAccountId: account.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.creatorAccountId).toBe(account.id);
  });

  it('23. clear Idea account', async () => {
    const profile = await createProfile();
    const account = await createAccount(profile.id);
    const createIdea = createCreateIdeaUseCase(unitOfWork, { clock, idGenerator });
    const created = await createIdea.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Idea A',
    });
    if (!created.ok) throw new Error('setup failed');
    const clear = createClearIdeaAccountUseCase(unitOfWork, { clock });

    const result = await clear.execute({ ideaId: created.value.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.creatorAccountId).toBeNull();
  });

  it('assigning a cross-profile account to an Idea is rejected', async () => {
    const profileA = await createProfile();
    const profileB = await createProfile();
    const accountUnderB = await createAccount(profileB.id);
    const createIdea = createCreateIdeaUseCase(unitOfWork, { clock, idGenerator });
    const created = await createIdea.execute({ creatorProfileId: profileA.id, title: 'Idea A' });
    if (!created.ok) throw new Error('setup failed');
    const assign = createAssignIdeaAccountUseCase(unitOfWork, { clock });

    const result = await assign.execute({
      ideaId: created.value.id,
      creatorAccountId: accountUnderB.id,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('OWNERSHIP_MISMATCH');
  });

  it('assigning a missing account to an Idea returns NOT_FOUND', async () => {
    const profile = await createProfile();
    const createIdea = createCreateIdeaUseCase(unitOfWork, { clock, idGenerator });
    const created = await createIdea.execute({ creatorProfileId: profile.id, title: 'Idea A' });
    if (!created.ok) throw new Error('setup failed');
    const assign = createAssignIdeaAccountUseCase(unitOfWork, { clock });

    const result = await assign.execute({
      ideaId: created.value.id,
      creatorAccountId: 'missing' as CreatorAccountId,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('NOT_FOUND');
  });
});
