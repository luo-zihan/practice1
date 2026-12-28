import { describe, expect, it } from 'vitest';
import { createContentPlan } from '@/domain/content/factories';
import { toContentPlanId, toContentSeriesId } from '@/domain/content/ids';
import { toCreatorAccountId, toCreatorProfileId } from '@/domain/creator/ids';
import { toTopicId } from '@/domain/discovery/ids';
import type { Clock } from '@/lib/clock';
import type { ContentPlanRepository } from '../ContentPlanRepository';

const PROFILE_ID = toCreatorProfileId('11111111-1111-4111-8111-111111111111');
const ACCOUNT_ID = toCreatorAccountId('22222222-2222-4222-8222-222222222222');
const SERIES_ID = toContentSeriesId('33333333-3333-4333-8333-333333333333');
const TOPIC_ID = toTopicId('44444444-4444-4444-8444-444444444444');

function fakeClock(time: string): Clock {
  return { now: () => time };
}

export function defineContentPlanRepositoryContract(
  label: string,
  createRepository: () => ContentPlanRepository,
): void {
  describe(`ContentPlanRepository contract (${label})`, () => {
    it('getById() returns null for an unknown id', () => {
      expect(createRepository().getById(toContentPlanId('unknown'))).toBeNull();
    });

    it('insert() then getById() returns the same plan', () => {
      const repository = createRepository();
      const plan = createContentPlan({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        title: 'Plan',
        contentType: 'SHORT_VIDEO',
      });
      repository.insert(plan);
      expect(repository.getById(plan.id)).toEqual(plan);
    });

    it('insert() throws on a duplicate id', () => {
      const repository = createRepository();
      const plan = createContentPlan({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        title: 'Plan',
        contentType: 'SHORT_VIDEO',
      });
      repository.insert(plan);
      expect(() => repository.insert(plan)).toThrow();
    });

    it('update() returns true for existing, false for missing', () => {
      const repository = createRepository();
      const plan = createContentPlan({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        title: 'Plan',
        contentType: 'SHORT_VIDEO',
      });
      expect(repository.update(plan)).toBe(false);
      repository.insert(plan);
      expect(repository.update({ ...plan, title: 'Renamed' })).toBe(true);
    });

    it('existsById() reflects insert/absence', () => {
      const repository = createRepository();
      const plan = createContentPlan({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        title: 'Plan',
        contentType: 'SHORT_VIDEO',
      });
      expect(repository.existsById(plan.id)).toBe(false);
      repository.insert(plan);
      expect(repository.existsById(plan.id)).toBe(true);
    });

    it('a soft-deleted plan is invisible by default; visible with includeDeleted', () => {
      const repository = createRepository();
      const plan = createContentPlan({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        title: 'Plan',
        contentType: 'SHORT_VIDEO',
      });
      repository.insert(plan);
      repository.update({ ...plan, deletedAt: '2026-01-01T00:00:00.000Z' });
      expect(repository.getById(plan.id)).toBeNull();
      expect(repository.getById(plan.id, { includeDeleted: true })).not.toBeNull();
    });

    it('listBySeries() and listByTopic() scope correctly', () => {
      const repository = createRepository();
      const withSeries = createContentPlan({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        seriesId: SERIES_ID,
        title: 'With series',
        contentType: 'SHORT_VIDEO',
      });
      const withTopic = createContentPlan({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        topicId: TOPIC_ID,
        title: 'With topic',
        contentType: 'SHORT_VIDEO',
      });
      repository.insert(withSeries);
      repository.insert(withTopic);
      expect(repository.listBySeries(SERIES_ID).map((p) => p.id)).toEqual([withSeries.id]);
      expect(repository.listByTopic(TOPIC_ID).map((p) => p.id)).toEqual([withTopic.id]);
    });

    it('recordStatus filter narrows the account list', () => {
      const repository = createRepository();
      const active = createContentPlan({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        title: 'Active',
        contentType: 'SHORT_VIDEO',
      });
      repository.insert(active);
      expect(repository.listByAccount(ACCOUNT_ID, { recordStatus: 'PAUSED' })).toHaveLength(0);
      expect(repository.listByAccount(ACCOUNT_ID, { recordStatus: 'ACTIVE' })).toHaveLength(1);
    });

    it('lifecycleStage filter narrows the account list', () => {
      const repository = createRepository();
      const plan = createContentPlan({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        title: 'Plan',
        contentType: 'SHORT_VIDEO',
      });
      repository.insert(plan);
      expect(repository.listByAccount(ACCOUNT_ID, { lifecycleStage: 'PUBLISHED' })).toHaveLength(0);
      expect(repository.listByAccount(ACCOUNT_ID, { lifecycleStage: 'PLANNING' })).toHaveLength(1);
    });

    it('contentType filter narrows the account list', () => {
      const repository = createRepository();
      const plan = createContentPlan({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        title: 'Plan',
        contentType: 'SHORT_VIDEO',
      });
      repository.insert(plan);
      expect(repository.listByAccount(ACCOUNT_ID, { contentType: 'LIVE' })).toHaveLength(0);
      expect(repository.listByAccount(ACCOUNT_ID, { contentType: 'SHORT_VIDEO' })).toHaveLength(1);
    });

    it('plannedPublishFrom/To range filters correctly, and rejects from > to', () => {
      const repository = createRepository();
      const inRange = createContentPlan({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        title: 'In range',
        contentType: 'SHORT_VIDEO',
        plannedPublishAt: '2026-06-15T00:00:00.000Z',
      });
      const outOfRange = createContentPlan({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        title: 'Out of range',
        contentType: 'SHORT_VIDEO',
        plannedPublishAt: '2026-12-01T00:00:00.000Z',
      });
      repository.insert(inRange);
      repository.insert(outOfRange);
      const result = repository.listPlannedBetween(
        ACCOUNT_ID,
        '2026-06-01T00:00:00.000Z',
        '2026-06-30T00:00:00.000Z',
      );
      expect(result.map((p) => p.id)).toEqual([inRange.id]);

      expect(() =>
        repository.listByAccount(ACCOUNT_ID, {
          plannedPublishFrom: '2026-12-01T00:00:00.000Z',
          plannedPublishTo: '2026-01-01T00:00:00.000Z',
        }),
      ).toThrow();
    });

    it('PLANNED_PUBLISH_ASC and PLANNED_PUBLISH_DESC both sort null plannedPublishAt last', () => {
      const repository = createRepository();
      const withDate = createContentPlan(
        {
          creatorProfileId: PROFILE_ID,
          creatorAccountId: ACCOUNT_ID,
          title: 'Dated',
          contentType: 'SHORT_VIDEO',
          plannedPublishAt: '2026-06-01T00:00:00.000Z',
        },
        { clock: fakeClock('2026-01-01T00:00:00.000Z') },
      );
      const noDate = createContentPlan(
        {
          creatorProfileId: PROFILE_ID,
          creatorAccountId: ACCOUNT_ID,
          title: 'Undated',
          contentType: 'SHORT_VIDEO',
        },
        { clock: fakeClock('2026-01-02T00:00:00.000Z') },
      );
      repository.insert(withDate);
      repository.insert(noDate);

      const asc = repository.listByAccount(ACCOUNT_ID, { sort: 'PLANNED_PUBLISH_ASC' });
      expect(asc.map((p) => p.id)).toEqual([withDate.id, noDate.id]);

      const desc = repository.listByAccount(ACCOUNT_ID, { sort: 'PLANNED_PUBLISH_DESC' });
      expect(desc.map((p) => p.id)).toEqual([withDate.id, noDate.id]);
    });

    it('UPDATED_DESC/CREATED_ASC sort deterministically', () => {
      const repository = createRepository();
      const first = createContentPlan(
        {
          creatorProfileId: PROFILE_ID,
          creatorAccountId: ACCOUNT_ID,
          title: 'First',
          contentType: 'SHORT_VIDEO',
        },
        { clock: fakeClock('2026-01-01T00:00:00.000Z') },
      );
      const second = createContentPlan(
        {
          creatorProfileId: PROFILE_ID,
          creatorAccountId: ACCOUNT_ID,
          title: 'Second',
          contentType: 'SHORT_VIDEO',
        },
        { clock: fakeClock('2026-02-01T00:00:00.000Z') },
      );
      repository.insert(first);
      repository.insert(second);

      expect(
        repository.listByAccount(ACCOUNT_ID, { sort: 'CREATED_ASC' }).map((p) => p.id),
      ).toEqual([first.id, second.id]);
      expect(
        repository.listByAccount(ACCOUNT_ID, { sort: 'UPDATED_DESC' }).map((p) => p.id),
      ).toEqual([second.id, first.id]);
    });

    it('respects pagination (limit/offset) and rejects an invalid limit', () => {
      const repository = createRepository();
      for (let i = 0; i < 5; i += 1) {
        repository.insert(
          createContentPlan({
            creatorProfileId: PROFILE_ID,
            creatorAccountId: ACCOUNT_ID,
            title: `Plan ${i}`,
            contentType: 'SHORT_VIDEO',
          }),
        );
      }
      expect(repository.listByAccount(ACCOUNT_ID, { limit: 2 })).toHaveLength(2);
      expect(repository.listByAccount(ACCOUNT_ID, { limit: 2, offset: 4 })).toHaveLength(1);
      expect(() => repository.listByAccount(ACCOUNT_ID, { limit: -1 })).toThrow();
    });

    it('no findAll() is exposed on the interface', () => {
      const repository = createRepository();
      expect((repository as unknown as Record<string, unknown>).findAll).toBeUndefined();
    });
  });
}
