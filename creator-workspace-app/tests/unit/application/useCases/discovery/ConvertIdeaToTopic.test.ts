import { beforeEach, describe, expect, it } from 'vitest';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';
import { createCreateCreatorAccountUseCase } from '@/application/useCases/creator/CreateCreatorAccountUseCase';
import { createCreateCreatorProfileUseCase } from '@/application/useCases/creator/CreateCreatorProfileUseCase';
import { createConvertIdeaToTopicUseCase } from '@/application/useCases/discovery/ConvertIdeaToTopicUseCase';
import { createCreateIdeaUseCase } from '@/application/useCases/discovery/CreateIdeaUseCase';
import { createGetCreatorProfileUseCase } from '@/application/useCases/creator/GetCreatorProfileUseCase';
import type { IdeaId } from '@/domain/discovery/ids';
import {
  createFakeUnitOfWork,
  createSequentialClock,
  createSequentialIdGenerator,
} from '../testHarness';

describe('ConvertIdeaToTopicUseCase', () => {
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

  it('26. converts an Idea into a new Topic', async () => {
    const profile = await createProfile();
    const createIdea = createCreateIdeaUseCase(unitOfWork, { clock, idGenerator });
    const idea = await createIdea.execute({ creatorProfileId: profile.id, title: 'Idea A' });
    if (!idea.ok) throw new Error('setup failed');
    const convert = createConvertIdeaToTopicUseCase(unitOfWork, { clock, idGenerator });

    const result = await convert.execute({ ideaId: idea.value.id });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.title).toBe('Idea A');
      expect(result.value.creatorProfileId).toBe(profile.id);
    }
  });

  it('27. the original Idea is preserved unchanged after conversion', async () => {
    const profile = await createProfile();
    const createIdea = createCreateIdeaUseCase(unitOfWork, { clock, idGenerator });
    const idea = await createIdea.execute({ creatorProfileId: profile.id, title: 'Idea A' });
    if (!idea.ok) throw new Error('setup failed');
    const convert = createConvertIdeaToTopicUseCase(unitOfWork, { clock, idGenerator });

    await convert.execute({ ideaId: idea.value.id, title: 'A different Topic title' });

    const stillThere = unitOfWork.run((ctx) => ctx.repositories.ideas.getById(idea.value.id));
    expect(stillThere).not.toBeNull();
    expect(stillThere?.title).toBe('Idea A');
    expect(stillThere?.status).toBe('ACTIVE');
  });

  it('28. converted Topic copies the account from the source Idea', async () => {
    const profile = await createProfile();
    const createAccount = createCreateCreatorAccountUseCase(unitOfWork, { clock, idGenerator });
    const account = await createAccount.execute({
      creatorProfileId: profile.id,
      name: 'Main Account',
      platformKind: 'TIKTOK',
    });
    if (!account.ok) throw new Error('setup failed');
    const createIdea = createCreateIdeaUseCase(unitOfWork, { clock, idGenerator });
    const idea = await createIdea.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.value.id,
      title: 'Idea A',
    });
    if (!idea.ok) throw new Error('setup failed');
    const convert = createConvertIdeaToTopicUseCase(unitOfWork, { clock, idGenerator });

    const result = await convert.execute({ ideaId: idea.value.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.creatorAccountId).toBe(account.value.id);
  });

  it('a missing Idea returns NOT_FOUND', async () => {
    const convert = createConvertIdeaToTopicUseCase(unitOfWork, { clock, idGenerator });
    const result = await convert.execute({ ideaId: 'missing-idea' as IdeaId });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('NOT_FOUND');
  });

  it('caller-supplied title/summary override the Idea defaults', async () => {
    const profile = await createProfile();
    const createIdea = createCreateIdeaUseCase(unitOfWork, { clock, idGenerator });
    const idea = await createIdea.execute({ creatorProfileId: profile.id, title: 'Idea A' });
    if (!idea.ok) throw new Error('setup failed');
    const convert = createConvertIdeaToTopicUseCase(unitOfWork, { clock, idGenerator });

    const result = await convert.execute({
      ideaId: idea.value.id,
      title: 'Custom Topic Title',
      summary: 'Custom summary',
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.title).toBe('Custom Topic Title');
      expect(result.value.summary).toBe('Custom summary');
    }
  });

  it('does not affect unrelated Profile state', async () => {
    const profile = await createProfile();
    const createIdea = createCreateIdeaUseCase(unitOfWork, { clock, idGenerator });
    const idea = await createIdea.execute({ creatorProfileId: profile.id, title: 'Idea A' });
    if (!idea.ok) throw new Error('setup failed');
    const convert = createConvertIdeaToTopicUseCase(unitOfWork, { clock, idGenerator });
    await convert.execute({ ideaId: idea.value.id });

    const getProfile = createGetCreatorProfileUseCase(unitOfWork);
    const stillActive = await getProfile.execute({ creatorProfileId: profile.id });
    expect(stillActive.ok).toBe(true);
    if (stillActive.ok) expect(stillActive.value.status).toBe('ACTIVE');
  });
});
