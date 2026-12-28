import { beforeEach, describe, expect, it } from 'vitest';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';
import { createCreateCreatorAccountUseCase } from '@/application/useCases/creator/CreateCreatorAccountUseCase';
import { createCreateCreatorProfileUseCase } from '@/application/useCases/creator/CreateCreatorProfileUseCase';
import { createCreateTopicUseCase } from '@/application/useCases/discovery/CreateTopicUseCase';
import { createSoftDeleteTopicUseCase } from '@/application/useCases/discovery/SoftDeleteTopicUseCase';
import { createArchiveContentSeriesUseCase } from '@/application/useCases/content/ArchiveContentSeriesUseCase';
import { createArchiveContentPlanUseCase } from '@/application/useCases/content/ArchiveContentPlanUseCase';
import { createAssignContentPlanSeriesUseCase } from '@/application/useCases/content/AssignContentPlanSeriesUseCase';
import { createAssignContentPlanTopicUseCase } from '@/application/useCases/content/AssignContentPlanTopicUseCase';
import { createCancelContentPlanUseCase } from '@/application/useCases/content/CancelContentPlanUseCase';
import { createClearContentPlanSeriesUseCase } from '@/application/useCases/content/ClearContentPlanSeriesUseCase';
import { createClearContentPlanTopicUseCase } from '@/application/useCases/content/ClearContentPlanTopicUseCase';
import { createCreateContentPlanUseCase } from '@/application/useCases/content/CreateContentPlanUseCase';
import { createCreateContentSeriesUseCase } from '@/application/useCases/content/CreateContentSeriesUseCase';
import { createPauseContentPlanUseCase } from '@/application/useCases/content/PauseContentPlanUseCase';
import { createRenameContentPlanUseCase } from '@/application/useCases/content/RenameContentPlanUseCase';
import { createRestoreContentPlanUseCase } from '@/application/useCases/content/RestoreContentPlanUseCase';
import { createResumeContentPlanUseCase } from '@/application/useCases/content/ResumeContentPlanUseCase';
import { createSoftDeleteContentPlanUseCase } from '@/application/useCases/content/SoftDeleteContentPlanUseCase';
import { createTransitionContentLifecycleUseCase } from '@/application/useCases/content/TransitionContentLifecycleUseCase';
import { createUpdateContentPlanPlannedPublishAtUseCase } from '@/application/useCases/content/UpdateContentPlanPlannedPublishAtUseCase';
import { createUpdateContentPlanTypeUseCase } from '@/application/useCases/content/UpdateContentPlanTypeUseCase';
import type { CreatorProfileId } from '@/domain/creator/ids';
import {
  createFakeUnitOfWork,
  createFakeUnitOfWorkWithRepositories,
  createSequentialClock,
  createSequentialIdGenerator,
} from '../testHarness';

describe('ContentPlan use cases', () => {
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

  async function createAccount(profileId: CreatorProfileId, name = 'Main Account') {
    const useCase = createCreateCreatorAccountUseCase(unitOfWork, { clock, idGenerator });
    const result = await useCase.execute({
      creatorProfileId: profileId,
      name,
      platformKind: 'TIKTOK',
    });
    if (!result.ok) throw new Error('setup failed');
    return result.value;
  }

  it('41. create minimal plan', async () => {
    const profile = await createProfile();
    const account = await createAccount(profile.id);
    const createPlan = createCreateContentPlanUseCase(unitOfWork, { clock, idGenerator });

    const result = await createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Plan A',
      contentType: 'SHORT_VIDEO',
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.lifecycleStage).toBe('PLANNING');
      expect(result.value.recordStatus).toBe('ACTIVE');
    }
  });

  it('42. valid series', async () => {
    const profile = await createProfile();
    const account = await createAccount(profile.id);
    const createSeries = createCreateContentSeriesUseCase(unitOfWork, { clock, idGenerator });
    const series = await createSeries.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      name: 'Series A',
    });
    if (!series.ok) throw new Error('setup failed');
    const createPlan = createCreateContentPlanUseCase(unitOfWork, { clock, idGenerator });

    const result = await createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      seriesId: series.value.id,
      title: 'Plan A',
      contentType: 'SHORT_VIDEO',
    });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.seriesId).toBe(series.value.id);
  });

  it('43. series wrong profile rejected', async () => {
    const profileA = await createProfile();
    const accountA = await createAccount(profileA.id);
    const profileB = await createProfile();
    const accountB = await createAccount(profileB.id);
    const createSeries = createCreateContentSeriesUseCase(unitOfWork, { clock, idGenerator });
    const seriesUnderB = await createSeries.execute({
      creatorProfileId: profileB.id,
      creatorAccountId: accountB.id,
      name: 'Series B',
    });
    if (!seriesUnderB.ok) throw new Error('setup failed');
    const createPlan = createCreateContentPlanUseCase(unitOfWork, { clock, idGenerator });

    const result = await createPlan.execute({
      creatorProfileId: profileA.id,
      creatorAccountId: accountA.id,
      seriesId: seriesUnderB.value.id,
      title: 'Plan A',
      contentType: 'SHORT_VIDEO',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('OWNERSHIP_MISMATCH');
  });

  it('44. series wrong account rejected (same profile, different account)', async () => {
    const profile = await createProfile();
    const accountA = await createAccount(profile.id, 'Account A');
    const accountB = await createAccount(profile.id, 'Account B');
    const createSeries = createCreateContentSeriesUseCase(unitOfWork, { clock, idGenerator });
    const seriesUnderB = await createSeries.execute({
      creatorProfileId: profile.id,
      creatorAccountId: accountB.id,
      name: 'Series B',
    });
    if (!seriesUnderB.ok) throw new Error('setup failed');
    const createPlan = createCreateContentPlanUseCase(unitOfWork, { clock, idGenerator });

    const result = await createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: accountA.id,
      seriesId: seriesUnderB.value.id,
      title: 'Plan A',
      contentType: 'SHORT_VIDEO',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('OWNERSHIP_MISMATCH');
  });

  it('45. archived series rejected', async () => {
    const profile = await createProfile();
    const account = await createAccount(profile.id);
    const createSeries = createCreateContentSeriesUseCase(unitOfWork, { clock, idGenerator });
    const series = await createSeries.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      name: 'Series A',
    });
    if (!series.ok) throw new Error('setup failed');
    const archiveSeries = createArchiveContentSeriesUseCase(unitOfWork, { clock });
    await archiveSeries.execute({ contentSeriesId: series.value.id });
    const createPlan = createCreateContentPlanUseCase(unitOfWork, { clock, idGenerator });

    const result = await createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      seriesId: series.value.id,
      title: 'Plan A',
      contentType: 'SHORT_VIDEO',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('ENTITY_ARCHIVED');
  });

  it('46. valid unassigned Topic (creatorAccountId: null)', async () => {
    const profile = await createProfile();
    const account = await createAccount(profile.id);
    const createTopic = createCreateTopicUseCase(unitOfWork, { clock, idGenerator });
    const topic = await createTopic.execute({ creatorProfileId: profile.id, title: 'Topic A' });
    if (!topic.ok) throw new Error('setup failed');
    const createPlan = createCreateContentPlanUseCase(unitOfWork, { clock, idGenerator });

    const result = await createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      topicId: topic.value.id,
      title: 'Plan A',
      contentType: 'SHORT_VIDEO',
    });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.topicId).toBe(topic.value.id);
  });

  it('47. valid same-account Topic', async () => {
    const profile = await createProfile();
    const account = await createAccount(profile.id);
    const createTopic = createCreateTopicUseCase(unitOfWork, { clock, idGenerator });
    const topic = await createTopic.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Topic A',
    });
    if (!topic.ok) throw new Error('setup failed');
    const createPlan = createCreateContentPlanUseCase(unitOfWork, { clock, idGenerator });

    const result = await createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      topicId: topic.value.id,
      title: 'Plan A',
      contentType: 'SHORT_VIDEO',
    });

    expect(result.ok).toBe(true);
  });

  it('48. different-account Topic rejected', async () => {
    const profile = await createProfile();
    const accountA = await createAccount(profile.id, 'Account A');
    const accountB = await createAccount(profile.id, 'Account B');
    const createTopic = createCreateTopicUseCase(unitOfWork, { clock, idGenerator });
    const topicUnderB = await createTopic.execute({
      creatorProfileId: profile.id,
      creatorAccountId: accountB.id,
      title: 'Topic B',
    });
    if (!topicUnderB.ok) throw new Error('setup failed');
    const createPlan = createCreateContentPlanUseCase(unitOfWork, { clock, idGenerator });

    const result = await createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: accountA.id,
      topicId: topicUnderB.value.id,
      title: 'Plan A',
      contentType: 'SHORT_VIDEO',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('OWNERSHIP_MISMATCH');
  });

  it('49. deleted Topic rejected (NOT_FOUND — repository default visibility excludes it)', async () => {
    const profile = await createProfile();
    const account = await createAccount(profile.id);
    const createTopic = createCreateTopicUseCase(unitOfWork, { clock, idGenerator });
    const topic = await createTopic.execute({ creatorProfileId: profile.id, title: 'Topic A' });
    if (!topic.ok) throw new Error('setup failed');
    const softDeleteTopic = createSoftDeleteTopicUseCase(unitOfWork, { clock });
    await softDeleteTopic.execute({ topicId: topic.value.id });
    const createPlan = createCreateContentPlanUseCase(unitOfWork, { clock, idGenerator });

    const result = await createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      topicId: topic.value.id,
      title: 'Plan A',
      contentType: 'SHORT_VIDEO',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('NOT_FOUND');
  });

  async function createMinimalPlan() {
    const profile = await createProfile();
    const account = await createAccount(profile.id);
    const useCase = createCreateContentPlanUseCase(unitOfWork, { clock, idGenerator });
    const result = await useCase.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Plan A',
      contentType: 'SHORT_VIDEO',
    });
    if (!result.ok) throw new Error('setup failed');
    return { plan: result.value, profile, account };
  }

  it('50. rename', async () => {
    const { plan } = await createMinimalPlan();
    const rename = createRenameContentPlanUseCase(unitOfWork, { clock });

    const result = await rename.execute({ contentPlanId: plan.id, title: 'New Title' });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.title).toBe('New Title');
  });

  it('51. update contentType', async () => {
    const { plan } = await createMinimalPlan();
    const updateType = createUpdateContentPlanTypeUseCase(unitOfWork, { clock });

    const result = await updateType.execute({ contentPlanId: plan.id, contentType: 'LIVE' });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.contentType).toBe('LIVE');
  });

  it('52. update planned publish', async () => {
    const { plan } = await createMinimalPlan();
    const updatePlannedPublishAt = createUpdateContentPlanPlannedPublishAtUseCase(unitOfWork, {
      clock,
    });

    const result = await updatePlannedPublishAt.execute({
      contentPlanId: plan.id,
      plannedPublishAt: '2026-02-01T00:00:00.000Z',
    });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.plannedPublishAt).toBe('2026-02-01T00:00:00.000Z');
  });

  it('53. assign series', async () => {
    const { plan, profile, account } = await createMinimalPlan();
    const createSeries = createCreateContentSeriesUseCase(unitOfWork, { clock, idGenerator });
    const series = await createSeries.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      name: 'Series A',
    });
    if (!series.ok) throw new Error('setup failed');
    const assignSeries = createAssignContentPlanSeriesUseCase(unitOfWork, { clock });

    const result = await assignSeries.execute({
      contentPlanId: plan.id,
      seriesId: series.value.id,
    });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.seriesId).toBe(series.value.id);
  });

  it('54. clear series', async () => {
    const { plan, profile, account } = await createMinimalPlan();
    const createSeries = createCreateContentSeriesUseCase(unitOfWork, { clock, idGenerator });
    const series = await createSeries.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      name: 'Series A',
    });
    if (!series.ok) throw new Error('setup failed');
    const assignSeries = createAssignContentPlanSeriesUseCase(unitOfWork, { clock });
    await assignSeries.execute({ contentPlanId: plan.id, seriesId: series.value.id });
    const clearSeries = createClearContentPlanSeriesUseCase(unitOfWork, { clock });

    const result = await clearSeries.execute({ contentPlanId: plan.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.seriesId).toBeNull();
  });

  it('55. assign topic', async () => {
    const { plan, profile } = await createMinimalPlan();
    const createTopic = createCreateTopicUseCase(unitOfWork, { clock, idGenerator });
    const topic = await createTopic.execute({ creatorProfileId: profile.id, title: 'Topic A' });
    if (!topic.ok) throw new Error('setup failed');
    const assignTopic = createAssignContentPlanTopicUseCase(unitOfWork, { clock });

    const result = await assignTopic.execute({ contentPlanId: plan.id, topicId: topic.value.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.topicId).toBe(topic.value.id);
  });

  it('56. clear topic', async () => {
    const { plan, profile } = await createMinimalPlan();
    const createTopic = createCreateTopicUseCase(unitOfWork, { clock, idGenerator });
    const topic = await createTopic.execute({ creatorProfileId: profile.id, title: 'Topic A' });
    if (!topic.ok) throw new Error('setup failed');
    const assignTopic = createAssignContentPlanTopicUseCase(unitOfWork, { clock });
    await assignTopic.execute({ contentPlanId: plan.id, topicId: topic.value.id });
    const clearTopic = createClearContentPlanTopicUseCase(unitOfWork, { clock });

    const result = await clearTopic.execute({ contentPlanId: plan.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.topicId).toBeNull();
  });

  it('57. pause', async () => {
    const { plan } = await createMinimalPlan();
    const pause = createPauseContentPlanUseCase(unitOfWork, { clock });

    const result = await pause.execute({ contentPlanId: plan.id });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.recordStatus).toBe('PAUSED');
      expect(result.value.lifecycleStage).toBe('PLANNING');
    }
  });

  it('58. resume', async () => {
    const { plan } = await createMinimalPlan();
    const pause = createPauseContentPlanUseCase(unitOfWork, { clock });
    await pause.execute({ contentPlanId: plan.id });
    const resume = createResumeContentPlanUseCase(unitOfWork, { clock });

    const result = await resume.execute({ contentPlanId: plan.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.recordStatus).toBe('ACTIVE');
  });

  it('59. cancel', async () => {
    const { plan } = await createMinimalPlan();
    const cancel = createCancelContentPlanUseCase(unitOfWork, { clock });

    const result = await cancel.execute({ contentPlanId: plan.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.recordStatus).toBe('CANCELLED');
  });

  it('60. archive', async () => {
    const { plan } = await createMinimalPlan();
    const archive = createArchiveContentPlanUseCase(unitOfWork, { clock });

    const result = await archive.execute({ contentPlanId: plan.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.recordStatus).toBe('ARCHIVED');
  });

  it('61. restore', async () => {
    const { plan } = await createMinimalPlan();
    const archive = createArchiveContentPlanUseCase(unitOfWork, { clock });
    await archive.execute({ contentPlanId: plan.id });
    const restore = createRestoreContentPlanUseCase(unitOfWork, { clock });

    const result = await restore.execute({ contentPlanId: plan.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.recordStatus).toBe('ACTIVE');
  });

  it('62. delete', async () => {
    const { plan } = await createMinimalPlan();
    const softDelete = createSoftDeleteContentPlanUseCase(unitOfWork, { clock });

    const result = await softDelete.execute({ contentPlanId: plan.id });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.deletedAt).not.toBeNull();
  });

  it('63. lifecycle normal transition', async () => {
    const { plan } = await createMinimalPlan();
    const transition = createTransitionContentLifecycleUseCase(unitOfWork, { clock });

    const result = await transition.execute({ contentPlanId: plan.id, targetStage: 'SCRIPTING' });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.lifecycleStage).toBe('SCRIPTING');
  });

  it('64. lifecycle while paused rejected', async () => {
    const { plan } = await createMinimalPlan();
    const pause = createPauseContentPlanUseCase(unitOfWork, { clock });
    await pause.execute({ contentPlanId: plan.id });
    const transition = createTransitionContentLifecycleUseCase(unitOfWork, { clock });

    const result = await transition.execute({ contentPlanId: plan.id, targetStage: 'SCRIPTING' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_STATE_TRANSITION');
  });

  it('65. targeting PUBLISHED returns PRECONDITION_UNAVAILABLE', async () => {
    const { plan } = await createMinimalPlan();
    const transition = createTransitionContentLifecycleUseCase(unitOfWork, { clock });

    const result = await transition.execute({ contentPlanId: plan.id, targetStage: 'PUBLISHED' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('PRECONDITION_UNAVAILABLE');
  });

  it('66. targeting REVIEWED returns PRECONDITION_UNAVAILABLE', async () => {
    const { plan } = await createMinimalPlan();
    const transition = createTransitionContentLifecycleUseCase(unitOfWork, { clock });

    const result = await transition.execute({ contentPlanId: plan.id, targetStage: 'REVIEWED' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('PRECONDITION_UNAVAILABLE');
  });

  it('the TransitionContentLifecycleUseCase input type has no hasValidPublicationRecord/hasCompletedReviewVersion escape hatch', async () => {
    const { plan } = await createMinimalPlan();
    const transition = createTransitionContentLifecycleUseCase(unitOfWork, { clock });

    const result = await transition.execute({
      contentPlanId: plan.id,
      targetStage: 'PUBLISHED',
      // @ts-expect-error - caller must not be able to fabricate publish/review truth
      hasValidPublicationRecord: true,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('PRECONDITION_UNAVAILABLE');
  });

  it('67. update missing (repository.update() returns false mid-operation) maps to CONFLICT', async () => {
    const { unitOfWork: uow, repositories } = createFakeUnitOfWorkWithRepositories();
    const createProfileUseCase = createCreateCreatorProfileUseCase(uow, { clock, idGenerator });
    const profile = await createProfileUseCase.execute({ displayName: 'Ada' });
    if (!profile.ok) throw new Error('setup failed');
    const createAccountUseCase = createCreateCreatorAccountUseCase(uow, { clock, idGenerator });
    const account = await createAccountUseCase.execute({
      creatorProfileId: profile.value.id,
      name: 'Main Account',
      platformKind: 'TIKTOK',
    });
    if (!account.ok) throw new Error('setup failed');
    const createPlanUseCase = createCreateContentPlanUseCase(uow, { clock, idGenerator });
    const plan = await createPlanUseCase.execute({
      creatorProfileId: profile.value.id,
      creatorAccountId: account.value.id,
      title: 'Plan A',
      contentType: 'SHORT_VIDEO',
    });
    if (!plan.ok) throw new Error('setup failed');

    repositories.contentPlans.update = () => false;
    const rename = createRenameContentPlanUseCase(uow, { clock });

    const result = await rename.execute({ contentPlanId: plan.value.id, title: 'New Title' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('CONFLICT');
  });
});
