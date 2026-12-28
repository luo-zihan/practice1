import { describe, expect, it } from 'vitest';
import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';
import { toCreatorAccountId, toCreatorProfileId } from '@/domain/creator/ids';
import { toTopicId } from '@/domain/discovery/ids';
import { createContentPlan, createContentSeries } from '@/domain/content/factories';
import { toContentSeriesId } from '@/domain/content/ids';
import type { ContentLifecycleStage } from '@/domain/content/ContentPlan';
import {
  fromContentPlanRow,
  fromContentSeriesRow,
  toContentPlanRow,
  toContentSeriesRow,
  type ContentPlanRow,
  type ContentSeriesRow,
} from '@/database/mappers/contentMapper';
import { PersistenceMappingError } from '@/database/mappers/errors';

const FIXED_ID = '10101010-1010-4101-8101-101010101010';
const fixedIdGenerator: IdGenerator = { generate: () => FIXED_ID };
function fakeClock(time: string): Clock {
  return { now: () => time };
}

const PROFILE_ID = toCreatorProfileId('20202020-2020-4202-8202-202020202020');
const ACCOUNT_ID = toCreatorAccountId('30303030-3030-4303-8303-303030303030');
const SERIES_ID = toContentSeriesId('40404040-4040-4404-8404-404040404040');
const TOPIC_ID = toTopicId('50505050-5050-4505-8505-505050505050');

function baseSeriesRow(overrides: Partial<ContentSeriesRow> = {}): ContentSeriesRow {
  return {
    id: FIXED_ID,
    creatorProfileId: PROFILE_ID,
    creatorAccountId: ACCOUNT_ID,
    name: 'Series name',
    description: null,
    status: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    archivedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

function basePlanRow(overrides: Partial<ContentPlanRow> = {}): ContentPlanRow {
  return {
    id: FIXED_ID,
    creatorProfileId: PROFILE_ID,
    creatorAccountId: ACCOUNT_ID,
    seriesId: null,
    topicId: null,
    title: 'Plan title',
    contentType: 'SHORT_VIDEO',
    lifecycleStage: 'PLANNING',
    recordStatus: 'ACTIVE',
    plannedPublishAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    archivedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

describe('contentMapper: ContentSeries', () => {
  it('toContentSeriesRow copies every field 1:1, with required creatorAccountId', () => {
    const entity = createContentSeries(
      { creatorProfileId: PROFILE_ID, creatorAccountId: ACCOUNT_ID, name: 'Diet log' },
      { clock: fakeClock('2026-02-01T00:00:00.000Z'), idGenerator: fixedIdGenerator },
    );
    expect(toContentSeriesRow(entity)).toEqual({
      id: FIXED_ID,
      creatorProfileId: PROFILE_ID,
      creatorAccountId: ACCOUNT_ID,
      name: 'Diet log',
      description: null,
      status: 'ACTIVE',
      createdAt: '2026-02-01T00:00:00.000Z',
      updatedAt: '2026-02-01T00:00:00.000Z',
      archivedAt: null,
      deletedAt: null,
    });
  });

  it('round-trips a ContentSeries with a description', () => {
    const entity = createContentSeries(
      {
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        name: 'RT series',
        description: 'a description',
      },
      { clock: fakeClock('2026-03-01T00:00:00.000Z'), idGenerator: fixedIdGenerator },
    );
    const rebuilt = fromContentSeriesRow(toContentSeriesRow(entity) as ContentSeriesRow);
    expect(rebuilt).toEqual(entity);
  });

  it('round-trips an archived ContentSeries', () => {
    const row = baseSeriesRow({ status: 'ARCHIVED', archivedAt: '2026-04-01T00:00:00.000Z' });
    expect(fromContentSeriesRow(row).status).toBe('ARCHIVED');
  });

  it('round-trips a soft-deleted ContentSeries', () => {
    const row = baseSeriesRow({ deletedAt: '2026-05-01T00:00:00.000Z' });
    expect(fromContentSeriesRow(row).deletedAt).toBe('2026-05-01T00:00:00.000Z');
  });

  it('rejects an unrecognized status', () => {
    const row = baseSeriesRow({ status: 'PAUSED' as ContentSeriesRow['status'] });
    expect(() => fromContentSeriesRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects an inconsistent status/archivedAt combination', () => {
    const row = baseSeriesRow({ status: 'ARCHIVED', archivedAt: null });
    expect(() => fromContentSeriesRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects an empty name', () => {
    const row = baseSeriesRow({ name: '' });
    expect(() => fromContentSeriesRow(row)).toThrow(PersistenceMappingError);
  });
});

describe('contentMapper: ContentPlan', () => {
  it('toContentPlanRow copies every field 1:1, with nullable seriesId/topicId/plannedPublishAt', () => {
    const entity = createContentPlan(
      {
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        title: 'Day 1',
        contentType: 'SHORT_VIDEO',
      },
      { clock: fakeClock('2026-02-01T00:00:00.000Z'), idGenerator: fixedIdGenerator },
    );
    expect(toContentPlanRow(entity)).toEqual({
      id: FIXED_ID,
      creatorProfileId: PROFILE_ID,
      creatorAccountId: ACCOUNT_ID,
      seriesId: null,
      topicId: null,
      title: 'Day 1',
      contentType: 'SHORT_VIDEO',
      lifecycleStage: 'PLANNING',
      recordStatus: 'ACTIVE',
      plannedPublishAt: null,
      createdAt: '2026-02-01T00:00:00.000Z',
      updatedAt: '2026-02-01T00:00:00.000Z',
      archivedAt: null,
      deletedAt: null,
    });
  });

  it('round-trips a plan with seriesId, topicId, and plannedPublishAt set', () => {
    const entity = createContentPlan(
      {
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        seriesId: SERIES_ID,
        topicId: TOPIC_ID,
        title: 'RT plan',
        contentType: 'LIVE',
        plannedPublishAt: '2026-06-01T00:00:00.000Z',
      },
      { clock: fakeClock('2026-03-01T00:00:00.000Z'), idGenerator: fixedIdGenerator },
    );
    const rebuilt = fromContentPlanRow(toContentPlanRow(entity) as ContentPlanRow);
    expect(rebuilt).toEqual(entity);
  });

  it.each<ContentLifecycleStage>([
    'IDEA',
    'PLANNING',
    'SCRIPTING',
    'READY_TO_SHOOT',
    'SHOOTING',
    'READY_TO_EDIT',
    'EDITING',
    'READY_TO_PUBLISH',
    'PUBLISHED',
    'REVIEWED',
  ])('round-trips every persisted lifecycleStage value, including %s', (lifecycleStage) => {
    const row = basePlanRow({ lifecycleStage });
    expect(fromContentPlanRow(row).lifecycleStage).toBe(lifecycleStage);
  });

  it.each(['ACTIVE', 'PAUSED', 'CANCELLED'] as const)(
    'round-trips recordStatus %s with archivedAt null',
    (recordStatus) => {
      const row = basePlanRow({ recordStatus });
      expect(fromContentPlanRow(row).recordStatus).toBe(recordStatus);
    },
  );

  it('round-trips recordStatus ARCHIVED with a non-null archivedAt', () => {
    const row = basePlanRow({ recordStatus: 'ARCHIVED', archivedAt: '2026-04-01T00:00:00.000Z' });
    const entity = fromContentPlanRow(row);
    expect(entity.recordStatus).toBe('ARCHIVED');
    expect(entity.archivedAt).toBe('2026-04-01T00:00:00.000Z');
  });

  it('round-trips plannedPublishAt as null', () => {
    expect(fromContentPlanRow(basePlanRow()).plannedPublishAt).toBeNull();
  });

  it('round-trips plannedPublishAt as a value', () => {
    const row = basePlanRow({ plannedPublishAt: '2026-07-01T00:00:00.000Z' });
    expect(fromContentPlanRow(row).plannedPublishAt).toBe('2026-07-01T00:00:00.000Z');
  });

  it('round-trips a soft-deleted plan', () => {
    const row = basePlanRow({ deletedAt: '2026-05-01T00:00:00.000Z' });
    expect(fromContentPlanRow(row).deletedAt).toBe('2026-05-01T00:00:00.000Z');
  });

  it('rejects an unrecognized contentType', () => {
    const row = basePlanRow({ contentType: 'PODCAST' });
    expect(() => fromContentPlanRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects an unrecognized lifecycleStage', () => {
    const row = basePlanRow({ lifecycleStage: 'BOGUS_STAGE' });
    expect(() => fromContentPlanRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects an unrecognized recordStatus', () => {
    const row = basePlanRow({ recordStatus: 'DELETED' as ContentPlanRow['recordStatus'] });
    expect(() => fromContentPlanRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects an inconsistent recordStatus/archivedAt combination', () => {
    const row = basePlanRow({ recordStatus: 'ARCHIVED', archivedAt: null });
    expect(() => fromContentPlanRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects an invalid seriesId reference', () => {
    const row = basePlanRow({ seriesId: '   ' });
    expect(() => fromContentPlanRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects an invalid topicId reference', () => {
    const row = basePlanRow({ topicId: '' });
    expect(() => fromContentPlanRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects an empty title', () => {
    const row = basePlanRow({ title: '' });
    expect(() => fromContentPlanRow(row)).toThrow(PersistenceMappingError);
  });

  it('the wrapped error is a PersistenceMappingError carrying the content_plans table name', () => {
    try {
      fromContentPlanRow(basePlanRow({ title: '' }));
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(PersistenceMappingError);
      expect((error as PersistenceMappingError).table).toBe('content_plans');
    }
  });
});
