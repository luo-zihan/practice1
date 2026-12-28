import { beforeEach, describe, expect, it } from 'vitest';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';
import { createCreateCreatorProfileUseCase } from '@/application/useCases/creator/CreateCreatorProfileUseCase';
import { createCreateTrendTopicUseCase } from '@/application/useCases/discovery/CreateTrendTopicUseCase';
import { createListTrendTopicsUseCase } from '@/application/useCases/discovery/ListTrendTopicsUseCase';
import {
  createFakeUnitOfWork,
  createSequentialClock,
  createSequentialIdGenerator,
} from '../testHarness';

describe('TrendTopic use cases', () => {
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

  it('29. create TrendTopic', async () => {
    const profile = await createProfile();
    const createTrend = createCreateTrendTopicUseCase(unitOfWork, { clock, idGenerator });

    const result = await createTrend.execute({
      creatorProfileId: profile.id,
      title: 'Trend A',
      sourceType: 'MANUAL_OBSERVATION',
      sourceRef: 'creator manual observation',
      evidence: 'Saw it trending on the FYP',
      observedAt: '2026-01-01T00:00:00.000Z',
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.title).toBe('Trend A');
      expect(result.value.status).toBe('ACTIVE');
    }
  });

  it('30. an invalid trend (missing evidence) is mapped to a VALIDATION_ERROR ApplicationError', async () => {
    const profile = await createProfile();
    const createTrend = createCreateTrendTopicUseCase(unitOfWork, { clock, idGenerator });

    const result = await createTrend.execute({
      creatorProfileId: profile.id,
      title: 'Trend A',
      sourceType: 'MANUAL_OBSERVATION',
      sourceRef: 'creator manual observation',
      evidence: '   ',
      observedAt: '2026-01-01T00:00:00.000Z',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('VALIDATION_ERROR');
  });

  it('31. ListTrendTopicsUseCase forwards the notExpiredAt query flag to the repository', async () => {
    const profile = await createProfile();
    const createTrend = createCreateTrendTopicUseCase(unitOfWork, { clock, idGenerator });
    await createTrend.execute({
      creatorProfileId: profile.id,
      title: 'Expiring soon',
      sourceType: 'MANUAL_OBSERVATION',
      sourceRef: 'creator manual observation',
      evidence: 'evidence',
      observedAt: '2026-01-01T00:00:00.000Z',
      expiresAt: '2026-01-01T00:00:01.000Z',
    });
    const list = createListTrendTopicsUseCase(unitOfWork);

    // The sequential clock has already advanced well past the expiry above by this point.
    const result = await list.execute({
      creatorProfileId: profile.id,
      query: { notExpiredAt: true },
    });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toHaveLength(0);
  });
});
