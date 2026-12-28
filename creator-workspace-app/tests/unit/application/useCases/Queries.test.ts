import { beforeEach, describe, expect, it } from 'vitest';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';
import { createCreateCreatorAccountUseCase } from '@/application/useCases/creator/CreateCreatorAccountUseCase';
import { createCreateCreatorProfileUseCase } from '@/application/useCases/creator/CreateCreatorProfileUseCase';
import { createGetCreatorProfileUseCase } from '@/application/useCases/creator/GetCreatorProfileUseCase';
import { createListCreatorAccountsUseCase } from '@/application/useCases/creator/ListCreatorAccountsUseCase';
import { createCreateIdeaUseCase } from '@/application/useCases/discovery/CreateIdeaUseCase';
import { createCreateTopicUseCase } from '@/application/useCases/discovery/CreateTopicUseCase';
import { createCreateTrendTopicUseCase } from '@/application/useCases/discovery/CreateTrendTopicUseCase';
import { createListIdeasUseCase } from '@/application/useCases/discovery/ListIdeasUseCase';
import { createListTopicsUseCase } from '@/application/useCases/discovery/ListTopicsUseCase';
import { createListTrendTopicsUseCase } from '@/application/useCases/discovery/ListTrendTopicsUseCase';
import { createSoftDeleteIdeaUseCase } from '@/application/useCases/discovery/SoftDeleteIdeaUseCase';
import { createCreateContentPlanUseCase } from '@/application/useCases/content/CreateContentPlanUseCase';
import { createCreateContentSeriesUseCase } from '@/application/useCases/content/CreateContentSeriesUseCase';
import { createGetContentPlanUseCase } from '@/application/useCases/content/GetContentPlanUseCase';
import { createListContentPlansUseCase } from '@/application/useCases/content/ListContentPlansUseCase';
import { createListContentSeriesUseCase } from '@/application/useCases/content/ListContentSeriesUseCase';
import type { ContentPlanId } from '@/domain/content/ids';
import type { CreatorProfileId } from '@/domain/creator/ids';
import {
  createFakeUnitOfWork,
  createSequentialClock,
  createSequentialIdGenerator,
} from './testHarness';

describe('Query use cases', () => {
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

  it('68. get profile', async () => {
    const profile = await createProfile();
    const getProfile = createGetCreatorProfileUseCase(unitOfWork);

    const result = await getProfile.execute({ creatorProfileId: profile.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.id).toBe(profile.id);
  });

  it('69. list accounts', async () => {
    const profile = await createProfile();
    await createAccount(profile.id);
    await createAccount(profile.id);
    const listAccounts = createListCreatorAccountsUseCase(unitOfWork);

    const result = await listAccounts.execute({ creatorProfileId: profile.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toHaveLength(2);
  });

  it('70. list ideas', async () => {
    const profile = await createProfile();
    const createIdea = createCreateIdeaUseCase(unitOfWork, { clock, idGenerator });
    await createIdea.execute({ creatorProfileId: profile.id, title: 'Idea A' });
    await createIdea.execute({ creatorProfileId: profile.id, title: 'Idea B' });
    const listIdeas = createListIdeasUseCase(unitOfWork);

    const result = await listIdeas.execute({ creatorProfileId: profile.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toHaveLength(2);
  });

  it('71. list topics', async () => {
    const profile = await createProfile();
    const createTopic = createCreateTopicUseCase(unitOfWork, { clock, idGenerator });
    await createTopic.execute({ creatorProfileId: profile.id, title: 'Topic A' });
    const listTopics = createListTopicsUseCase(unitOfWork);

    const result = await listTopics.execute({ creatorProfileId: profile.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toHaveLength(1);
  });

  it('72. list trends', async () => {
    const profile = await createProfile();
    const createTrend = createCreateTrendTopicUseCase(unitOfWork, { clock, idGenerator });
    await createTrend.execute({
      creatorProfileId: profile.id,
      title: 'Trend A',
      sourceType: 'MANUAL_OBSERVATION',
      sourceRef: 'manual',
      evidence: 'evidence',
      observedAt: '2026-01-01T00:00:00.000Z',
    });
    const listTrends = createListTrendTopicsUseCase(unitOfWork);

    const result = await listTrends.execute({ creatorProfileId: profile.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toHaveLength(1);
  });

  it('73. list series', async () => {
    const profile = await createProfile();
    const account = await createAccount(profile.id);
    const createSeries = createCreateContentSeriesUseCase(unitOfWork, { clock, idGenerator });
    await createSeries.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      name: 'Series A',
    });
    const listSeries = createListContentSeriesUseCase(unitOfWork);

    const result = await listSeries.execute({ creatorAccountId: account.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toHaveLength(1);
  });

  it('74. get plan', async () => {
    const profile = await createProfile();
    const account = await createAccount(profile.id);
    const createPlan = createCreateContentPlanUseCase(unitOfWork, { clock, idGenerator });
    const plan = await createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Plan A',
      contentType: 'SHORT_VIDEO',
    });
    if (!plan.ok) throw new Error('setup failed');
    const getPlan = createGetContentPlanUseCase(unitOfWork);

    const result = await getPlan.execute({ contentPlanId: plan.value.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.id).toBe(plan.value.id);
  });

  it('75. list plans', async () => {
    const profile = await createProfile();
    const account = await createAccount(profile.id);
    const createPlan = createCreateContentPlanUseCase(unitOfWork, { clock, idGenerator });
    await createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Plan A',
      contentType: 'SHORT_VIDEO',
    });
    await createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Plan B',
      contentType: 'IMAGE_TEXT',
    });
    const listPlans = createListContentPlansUseCase(unitOfWork);

    const result = await listPlans.execute({ creatorAccountId: account.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toHaveLength(2);
  });

  it('76. pagination/filter forwarded to the repository query', async () => {
    const profile = await createProfile();
    const account = await createAccount(profile.id);
    const createPlan = createCreateContentPlanUseCase(unitOfWork, { clock, idGenerator });
    await createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Plan A',
      contentType: 'SHORT_VIDEO',
    });
    await createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Plan B',
      contentType: 'IMAGE_TEXT',
    });
    const listPlans = createListContentPlansUseCase(unitOfWork);

    const result = await listPlans.execute({
      creatorAccountId: account.id,
      query: { limit: 1, contentType: 'IMAGE_TEXT' },
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toHaveLength(1);
      expect(result.value[0]?.contentType).toBe('IMAGE_TEXT');
    }
  });

  it('77. deleted entities are excluded by default through repository semantics', async () => {
    const profile = await createProfile();
    const createIdea = createCreateIdeaUseCase(unitOfWork, { clock, idGenerator });
    const idea = await createIdea.execute({ creatorProfileId: profile.id, title: 'Idea A' });
    if (!idea.ok) throw new Error('setup failed');
    const softDeleteIdea = createSoftDeleteIdeaUseCase(unitOfWork, { clock });
    await softDeleteIdea.execute({ ideaId: idea.value.id });
    const listIdeas = createListIdeasUseCase(unitOfWork);

    const result = await listIdeas.execute({ creatorProfileId: profile.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toHaveLength(0);
  });

  it('a missing ContentPlan returns NOT_FOUND', async () => {
    const getPlan = createGetContentPlanUseCase(unitOfWork);
    const result = await getPlan.execute({ contentPlanId: 'missing' as ContentPlanId });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('NOT_FOUND');
  });
});
