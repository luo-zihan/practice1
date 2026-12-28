import { describe, expect, it } from 'vitest';
import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';
import { toCreatorAccountId, toCreatorProfileId } from '@/domain/creator/ids';
import { toTopicId } from '@/domain/discovery/ids';
import { DomainValidationError } from '@/domain/errors';
import { CONTENT_TYPES } from '@/domain/content/ContentType';
import type { ContentPlan } from '@/domain/content/ContentPlan';
import {
  createContentPlan,
  rehydrateContentPlan,
  type ContentPlanSnapshot,
} from '@/domain/content/factories';
import { toContentSeriesId } from '@/domain/content/ids';
import {
  archiveContentPlan,
  assignContentPlanSeries,
  assignContentPlanTopic,
  cancelContentPlan,
  clearContentPlanSeries,
  clearContentPlanTopic,
  pauseContentPlan,
  renameContentPlan,
  restoreContentPlan,
  resumeContentPlan,
  softDeleteContentPlan,
  updateContentPlanContentType,
  updateContentPlanPlannedPublishAt,
} from '@/domain/content/mutations';

const PROFILE_ID = toCreatorProfileId('44444444-4444-4444-8444-444444444444');
const ACCOUNT_ID = toCreatorAccountId('55555555-5555-4555-8555-555555555555');
const SERIES_ID = toContentSeriesId('66666666-6666-4666-8666-666666666666');
const TOPIC_ID = toTopicId('77777777-7777-4777-8777-777777777777');
const FIXED_ID = '88888888-8888-4888-8888-888888888888';
const fixedIdGenerator: IdGenerator = { generate: () => FIXED_ID };

function fakeClock(...times: string[]): Clock {
  let index = 0;
  return { now: () => times[Math.min(index++, times.length - 1)] as string };
}

function activePlan(overrides: Partial<Parameters<typeof createContentPlan>[0]> = {}): ContentPlan {
  return createContentPlan(
    {
      creatorProfileId: PROFILE_ID,
      creatorAccountId: ACCOUNT_ID,
      title: 'Day 8 of the diet',
      contentType: 'SHORT_VIDEO',
      ...overrides,
    },
    { clock: fakeClock('2026-01-01T00:00:00.000Z'), idGenerator: fixedIdGenerator },
  );
}

function validSnapshot(overrides: Partial<ContentPlanSnapshot> = {}): ContentPlanSnapshot {
  return {
    id: FIXED_ID,
    creatorProfileId: PROFILE_ID,
    creatorAccountId: ACCOUNT_ID,
    seriesId: null,
    topicId: null,
    title: 'Plan title',
    contentType: 'SHORT_VIDEO',
    plannedPublishAt: null,
    lifecycleStage: 'PLANNING',
    recordStatus: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    archivedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

describe('createContentPlan', () => {
  it('17. creates a valid plan', () => {
    expect(activePlan().title).toBe('Day 8 of the diet');
  });

  it('18. trims the title', () => {
    expect(activePlan({ title: '  Trimmed  ' }).title).toBe('Trimmed');
  });

  it('19. rejects an empty title', () => {
    try {
      activePlan({ title: '   ' });
      expect.unreachable();
    } catch (error) {
      expect((error as DomainValidationError).code).toBe('EMPTY_CONTENT_TITLE');
    }
  });

  it('20. requires creatorProfileId', () => {
    expect(activePlan().creatorProfileId).toBe(PROFILE_ID);
  });

  it('21. requires creatorAccountId (unlike Idea/Topic, always known from creation)', () => {
    expect(activePlan().creatorAccountId).toBe(ACCOUNT_ID);
  });

  it('22. defaults lifecycleStage to PLANNING, never IDEA', () => {
    expect(activePlan().lifecycleStage).toBe('PLANNING');
  });

  it('23. defaults recordStatus to ACTIVE', () => {
    expect(activePlan().recordStatus).toBe('ACTIVE');
  });

  it('24. accepts every valid ContentType', () => {
    for (const contentType of CONTENT_TYPES) {
      expect(activePlan({ contentType }).contentType).toBe(contentType);
    }
  });

  it('25. rejects an invalid ContentType at rehydration', () => {
    expect(() => rehydrateContentPlan(validSnapshot({ contentType: 'TIKTOK' }))).toThrow(
      DomainValidationError,
    );
  });

  it('26. seriesId is nullable', () => {
    expect(activePlan().seriesId).toBeNull();
  });

  it('accepts a seriesId at creation', () => {
    expect(activePlan({ seriesId: SERIES_ID }).seriesId).toBe(SERIES_ID);
  });

  it('29. topicId is nullable', () => {
    expect(activePlan().topicId).toBeNull();
  });

  it('accepts a topicId at creation', () => {
    expect(activePlan({ topicId: TOPIC_ID }).topicId).toBe(TOPIC_ID);
  });

  it('32. plannedPublishAt is nullable', () => {
    expect(activePlan().plannedPublishAt).toBeNull();
  });

  it('34. plannedPublishAt in the past is allowed (backfilling a historical plan)', () => {
    const plan = activePlan({ plannedPublishAt: '2020-01-01T00:00:00.000Z' });
    expect(plan.plannedPublishAt).toBe('2020-01-01T00:00:00.000Z');
  });

  it('rejects a malformed plannedPublishAt', () => {
    try {
      activePlan({ plannedPublishAt: 'not-a-date' });
      expect.unreachable();
    } catch (error) {
      expect((error as DomainValidationError).code).toBe('INVALID_PLANNED_PUBLISH_AT');
    }
  });
});

describe('ContentPlan reference mutations', () => {
  it('27. assign series', () => {
    const assigned = assignContentPlanSeries(activePlan(), SERIES_ID);
    expect(assigned.seriesId).toBe(SERIES_ID);
  });

  it('28. clear series', () => {
    const assigned = assignContentPlanSeries(activePlan(), SERIES_ID);
    expect(clearContentPlanSeries(assigned).seriesId).toBeNull();
  });

  it('30. assign topic', () => {
    const assigned = assignContentPlanTopic(activePlan(), TOPIC_ID);
    expect(assigned.topicId).toBe(TOPIC_ID);
  });

  it('31. clear topic', () => {
    const assigned = assignContentPlanTopic(activePlan(), TOPIC_ID);
    expect(clearContentPlanTopic(assigned).topicId).toBeNull();
  });

  it('33. set plannedPublishAt', () => {
    const updated = updateContentPlanPlannedPublishAt(activePlan(), '2026-06-01T00:00:00.000Z');
    expect(updated.plannedPublishAt).toBe('2026-06-01T00:00:00.000Z');
  });

  it('35. clear plannedPublishAt back to null', () => {
    const updated = updateContentPlanPlannedPublishAt(activePlan(), '2026-06-01T00:00:00.000Z');
    expect(updateContentPlanPlannedPublishAt(updated, null).plannedPublishAt).toBeNull();
  });

  it('36. rename updates title and updatedAt', () => {
    const renamed = renameContentPlan(activePlan(), 'New title', {
      clock: fakeClock('2026-02-01T00:00:00.000Z'),
    });
    expect(renamed.title).toBe('New title');
    expect(renamed.updatedAt).toBe('2026-02-01T00:00:00.000Z');
  });

  it('37. contentType update', () => {
    const updated = updateContentPlanContentType(activePlan(), 'LIVE');
    expect(updated.contentType).toBe('LIVE');
  });

  it('does not automatically change lifecycleStage when plannedPublishAt is set to the past', () => {
    const plan = activePlan();
    const updated = updateContentPlanPlannedPublishAt(plan, '2020-01-01T00:00:00.000Z');
    expect(updated.lifecycleStage).toBe('PLANNING');
  });
});

describe('ContentPlan recordStatus mutations', () => {
  it('38. pause: ACTIVE -> PAUSED', () => {
    const paused = pauseContentPlan(activePlan(), { clock: fakeClock('2026-03-01T00:00:00.000Z') });
    expect(paused.recordStatus).toBe('PAUSED');
  });

  it('39. resume: PAUSED -> ACTIVE', () => {
    const paused = pauseContentPlan(activePlan());
    const resumed = resumeContentPlan(paused, { clock: fakeClock('2026-04-01T00:00:00.000Z') });
    expect(resumed.recordStatus).toBe('ACTIVE');
  });

  it('40. cancel from ACTIVE', () => {
    const cancelled = cancelContentPlan(activePlan(), {
      clock: fakeClock('2026-05-01T00:00:00.000Z'),
    });
    expect(cancelled.recordStatus).toBe('CANCELLED');
  });

  it('41. cancel from PAUSED', () => {
    const paused = pauseContentPlan(activePlan());
    expect(cancelContentPlan(paused).recordStatus).toBe('CANCELLED');
  });

  it('42. a cancelled plan cannot resume normally', () => {
    const cancelled = cancelContentPlan(activePlan());
    expect(() => resumeContentPlan(cancelled)).toThrow(DomainValidationError);
  });

  it('43. archive from ACTIVE', () => {
    const archived = archiveContentPlan(activePlan(), {
      clock: fakeClock('2026-06-01T00:00:00.000Z'),
    });
    expect(archived.recordStatus).toBe('ARCHIVED');
    expect(archived.archivedAt).toBe('2026-06-01T00:00:00.000Z');
  });

  it('44. archive from PAUSED', () => {
    const paused = pauseContentPlan(activePlan());
    expect(archiveContentPlan(paused).recordStatus).toBe('ARCHIVED');
  });

  it('archive from CANCELLED', () => {
    const cancelled = cancelContentPlan(activePlan());
    expect(archiveContentPlan(cancelled).recordStatus).toBe('ARCHIVED');
  });

  it('45. archiving an already-archived plan is an invalid transition', () => {
    const archived = archiveContentPlan(activePlan());
    expect(() => archiveContentPlan(archived)).toThrow(DomainValidationError);
  });

  it('46. restore always lands on ACTIVE, regardless of the state before archiving', () => {
    const wasPaused = archiveContentPlan(pauseContentPlan(activePlan()));
    const restored = restoreContentPlan(wasPaused, {
      clock: fakeClock('2026-07-01T00:00:00.000Z'),
    });
    expect(restored.recordStatus).toBe('ACTIVE');
    expect(restored.archivedAt).toBeNull();
  });

  it('47. soft delete sets deletedAt without changing recordStatus', () => {
    const deleted = softDeleteContentPlan(activePlan(), {
      clock: fakeClock('2026-08-01T00:00:00.000Z'),
    });
    expect(deleted.deletedAt).toBe('2026-08-01T00:00:00.000Z');
    expect(deleted.recordStatus).toBe('ACTIVE');
  });

  it('soft-deleting an archived plan is legal (recordStatus stays ARCHIVED, deletedAt independently set)', () => {
    const archived = archiveContentPlan(activePlan());
    const deleted = softDeleteContentPlan(archived);
    expect(deleted.recordStatus).toBe('ARCHIVED');
    expect(deleted.deletedAt).not.toBeNull();
  });

  it('48. any mutation on a deleted plan is rejected', () => {
    const deleted = softDeleteContentPlan(activePlan());
    expect(() => renameContentPlan(deleted, 'x')).toThrow(DomainValidationError);
    expect(() => updateContentPlanContentType(deleted, 'LIVE')).toThrow(DomainValidationError);
    expect(() => assignContentPlanSeries(deleted, SERIES_ID)).toThrow(DomainValidationError);
    expect(() => clearContentPlanSeries(deleted)).toThrow(DomainValidationError);
    expect(() => assignContentPlanTopic(deleted, TOPIC_ID)).toThrow(DomainValidationError);
    expect(() => clearContentPlanTopic(deleted)).toThrow(DomainValidationError);
    expect(() => updateContentPlanPlannedPublishAt(deleted, null)).toThrow(DomainValidationError);
    expect(() => pauseContentPlan(deleted)).toThrow(DomainValidationError);
    expect(() => resumeContentPlan(deleted)).toThrow(DomainValidationError);
    expect(() => cancelContentPlan(deleted)).toThrow(DomainValidationError);
    expect(() => archiveContentPlan(deleted)).toThrow(DomainValidationError);
    expect(() => restoreContentPlan(deleted)).toThrow(DomainValidationError);
    expect(() => softDeleteContentPlan(deleted)).toThrow(DomainValidationError);
  });

  it('51. ownership (creatorProfileId/creatorAccountId) is preserved across every mutation', () => {
    const plan = activePlan();
    const afterMutations = archiveContentPlan(pauseContentPlan(renameContentPlan(plan, 'x')));
    expect(afterMutations.creatorProfileId).toBe(PROFILE_ID);
    expect(afterMutations.creatorAccountId).toBe(ACCOUNT_ID);
  });

  it('52. mutation returns a new object — the original entity is unchanged', () => {
    const plan = activePlan();
    const renamed = renameContentPlan(plan, 'New title');
    expect(plan.title).toBe('Day 8 of the diet');
    expect(renamed).not.toBe(plan);
  });

  it('mutating the returned entity directly throws (frozen)', () => {
    const plan = activePlan();
    expect(() => {
      // @ts-expect-error deliberately violating readonly to prove runtime immutability
      plan.title = 'Hacked';
    }).toThrow();
  });

  it('there is no public lifecycleStage mutation exported from mutations.ts', async () => {
    const mutationsModule = await import('@/domain/content/mutations');
    const exportedNames = Object.keys(mutationsModule);
    expect(exportedNames.some((name) => /lifecycle/i.test(name))).toBe(false);
  });
});

describe('rehydrateContentPlan', () => {
  it('rebuilds a plan from a valid snapshot', () => {
    expect(rehydrateContentPlan(validSnapshot()).id).toBe(FIXED_ID);
  });

  it('49. rejects an unknown lifecycleStage', () => {
    expect(() => rehydrateContentPlan(validSnapshot({ lifecycleStage: 'BOGUS_STAGE' }))).toThrow(
      DomainValidationError,
    );
  });

  it('50. rejects an inconsistent recordStatus/archivedAt combination — ARCHIVED with null archivedAt', () => {
    expect(() =>
      rehydrateContentPlan(validSnapshot({ recordStatus: 'ARCHIVED', archivedAt: null })),
    ).toThrow(DomainValidationError);
  });

  it('50b. rejects an inconsistent recordStatus/archivedAt combination — ACTIVE with a non-null archivedAt', () => {
    expect(() =>
      rehydrateContentPlan(
        validSnapshot({ recordStatus: 'ACTIVE', archivedAt: '2026-01-01T00:00:00.000Z' }),
      ),
    ).toThrow(DomainValidationError);
  });

  it('accepts a consistent ARCHIVED + non-null archivedAt combination', () => {
    const plan = rehydrateContentPlan(
      validSnapshot({ recordStatus: 'ARCHIVED', archivedAt: '2026-01-01T00:00:00.000Z' }),
    );
    expect(plan.recordStatus).toBe('ARCHIVED');
  });

  it('accepts recordStatus ARCHIVED together with a non-null deletedAt (soft-deleted while archived)', () => {
    const plan = rehydrateContentPlan(
      validSnapshot({
        recordStatus: 'ARCHIVED',
        archivedAt: '2026-01-01T00:00:00.000Z',
        deletedAt: '2026-02-01T00:00:00.000Z',
      }),
    );
    expect(plan.recordStatus).toBe('ARCHIVED');
    expect(plan.deletedAt).toBe('2026-02-01T00:00:00.000Z');
  });

  it('rejects an invalid seriesId reference', () => {
    try {
      rehydrateContentPlan(validSnapshot({ seriesId: '   ' }));
      expect.unreachable();
    } catch (error) {
      expect((error as DomainValidationError).code).toBe('INVALID_SERIES_REFERENCE');
    }
  });

  it('rejects an invalid topicId reference', () => {
    try {
      rehydrateContentPlan(validSnapshot({ topicId: '' }));
      expect.unreachable();
    } catch (error) {
      expect((error as DomainValidationError).code).toBe('INVALID_TOPIC_REFERENCE');
    }
  });

  it('rejects an invalid snapshot (empty title)', () => {
    expect(() => rehydrateContentPlan(validSnapshot({ title: '' }))).toThrow(DomainValidationError);
  });
});

describe('53. deterministic timestamps', () => {
  it('createdAt and updatedAt come from the injected clock and are equal on creation', () => {
    const clock = fakeClock('2026-09-01T00:00:00.000Z');
    const plan = createContentPlan(
      {
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        title: 'x',
        contentType: 'OTHER',
      },
      { clock },
    );
    expect(plan.createdAt).toBe('2026-09-01T00:00:00.000Z');
    expect(plan.updatedAt).toBe('2026-09-01T00:00:00.000Z');
  });
});
