import { describe, expect, it } from 'vitest';
import { toCreatorAccountId, toCreatorProfileId } from '@/domain/creator/ids';
import { DomainValidationError } from '@/domain/errors';
import {
  createIdeaId,
  createTopicId,
  createTrendTopicId,
  toIdeaId,
  toTopicId,
  toTrendTopicId,
  type IdeaId,
  type TopicId,
} from '@/domain/discovery/ids';
import { createIdea, createTopic, createTrendTopic } from '@/domain/discovery/factories';

const PROFILE_ID = toCreatorProfileId('dddddddd-dddd-4ddd-8ddd-dddddddddddd');

describe('branded discovery ids', () => {
  it('createIdeaId/createTopicId/createTrendTopicId use the injected generator', () => {
    expect(createIdeaId({ generate: () => 'idea-1' })).toBe('idea-1');
    expect(createTopicId({ generate: () => 'topic-1' })).toBe('topic-1');
    expect(createTrendTopicId({ generate: () => 'trend-1' })).toBe('trend-1');
  });

  it('toIdeaId/toTopicId/toTrendTopicId reject an empty string', () => {
    expect(() => toIdeaId('')).toThrow(DomainValidationError);
    expect(() => toTopicId('  ')).toThrow(DomainValidationError);
    expect(() => toTrendTopicId('')).toThrow(DomainValidationError);
  });

  it('47. IdeaId and TopicId are structurally distinct at compile time', () => {
    const ideaId: IdeaId = toIdeaId('idea-1');
    const topicId: TopicId = toTopicId('topic-1');

    // @ts-expect-error a TopicId must never be assignable where an IdeaId is expected.
    const wrongAssignment: IdeaId = topicId;
    void wrongAssignment;

    expect(ideaId as string).toBe('idea-1');
  });

  it('50. Idea/Topic/TrendTopic all reuse CreatorProfileId/CreatorAccountId from domain/creator — no second creator id type was built', () => {
    const accountId = toCreatorAccountId('account-1');
    const idea = createIdea({
      creatorProfileId: PROFILE_ID,
      creatorAccountId: accountId,
      title: 'x',
    });
    const topic = createTopic({
      creatorProfileId: PROFILE_ID,
      creatorAccountId: accountId,
      title: 'y',
    });
    const trend = createTrendTopic({
      creatorProfileId: PROFILE_ID,
      creatorAccountId: accountId,
      title: 'z',
      sourceType: 'OTHER',
      sourceRef: 'ref',
      evidence: 'evidence',
      observedAt: '2020-01-01T00:00:00.000Z',
    });

    expect(idea.creatorProfileId).toBe(PROFILE_ID);
    expect(topic.creatorAccountId).toBe(accountId);
    expect(trend.creatorProfileId).toBe(PROFILE_ID);
  });
});
