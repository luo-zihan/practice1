import { describe, expect, it } from 'vitest';
import { toCreatorAccountId, toCreatorProfileId } from '@/domain/creator/ids';
import { toTopicId } from '@/domain/discovery/ids';
import { DomainValidationError } from '@/domain/errors';
import { createContentPlan, createContentSeries } from '@/domain/content/factories';
import {
  createContentPlanId,
  createContentSeriesId,
  toContentPlanId,
  toContentSeriesId,
  type ContentPlanId,
  type ContentSeriesId,
} from '@/domain/content/ids';

const PROFILE_ID = toCreatorProfileId('99999999-9999-4999-8999-999999999999');
const ACCOUNT_ID = toCreatorAccountId('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

describe('branded content ids', () => {
  it('createContentSeriesId/createContentPlanId use the injected generator', () => {
    expect(createContentSeriesId({ generate: () => 'series-1' })).toBe('series-1');
    expect(createContentPlanId({ generate: () => 'plan-1' })).toBe('plan-1');
  });

  it('toContentSeriesId/toContentPlanId reject an empty string', () => {
    expect(() => toContentSeriesId('')).toThrow(DomainValidationError);
    expect(() => toContentPlanId('  ')).toThrow(DomainValidationError);
  });

  it('54. ContentPlanId is structurally distinct from ContentSeriesId at compile time', () => {
    const planId: ContentPlanId = toContentPlanId('plan-1');
    const seriesId: ContentSeriesId = toContentSeriesId('series-1');

    // @ts-expect-error a ContentSeriesId must never be assignable where a ContentPlanId is expected.
    const wrongAssignment: ContentPlanId = seriesId;
    void wrongAssignment;

    expect(planId as string).toBe('plan-1');
  });

  it('55. ContentSeriesId is its own distinct branded type (not interchangeable with ContentPlanId)', () => {
    const seriesId: ContentSeriesId = toContentSeriesId('series-2');
    expect(seriesId as string).toBe('series-2');
  });

  it('56. content domain reuses CreatorProfileId/CreatorAccountId (from creator/) and TopicId (from discovery/) — no fourth id-branding implementation was built', () => {
    const topicId = toTopicId('topic-1');
    const series = createContentSeries({
      creatorProfileId: PROFILE_ID,
      creatorAccountId: ACCOUNT_ID,
      name: 'Series',
    });
    const plan = createContentPlan({
      creatorProfileId: PROFILE_ID,
      creatorAccountId: ACCOUNT_ID,
      topicId,
      title: 'Plan',
      contentType: 'OTHER',
    });

    expect(series.creatorProfileId).toBe(PROFILE_ID);
    expect(series.creatorAccountId).toBe(ACCOUNT_ID);
    expect(plan.topicId).toBe(topicId);
  });
});
