import { beforeEach, describe, expect, it } from 'vitest';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';
import { createCreateCreatorAccountUseCase } from '@/application/useCases/creator/CreateCreatorAccountUseCase';
import { createCreateCreatorProfileUseCase } from '@/application/useCases/creator/CreateCreatorProfileUseCase';
import { createCreateTopicUseCase } from '@/application/useCases/discovery/CreateTopicUseCase';
import type { CreatorProfileId } from '@/domain/creator/ids';
import {
  createFakeUnitOfWork,
  createSequentialClock,
  createSequentialIdGenerator,
} from '../testHarness';

describe('Topic use cases', () => {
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

  it('24. create Topic', async () => {
    const profile = await createProfile();
    const createTopic = createCreateTopicUseCase(unitOfWork, { clock, idGenerator });

    const result = await createTopic.execute({ creatorProfileId: profile.id, title: 'Topic A' });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.creatorProfileId).toBe(profile.id);
      expect(result.value.status).toBe('ACTIVE');
    }
  });

  it('25. Topic ownership mismatch (cross-profile account rejected)', async () => {
    const profileA = await createProfile();
    const profileB = await createProfile();
    const accountUnderB = await createAccount(profileB.id);
    const createTopic = createCreateTopicUseCase(unitOfWork, { clock, idGenerator });

    const result = await createTopic.execute({
      creatorProfileId: profileA.id,
      creatorAccountId: accountUnderB.id,
      title: 'Topic A',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('OWNERSHIP_MISMATCH');
  });
});
