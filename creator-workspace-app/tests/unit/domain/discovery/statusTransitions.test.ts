import { describe, expect, it } from 'vitest';
import { toCreatorProfileId } from '@/domain/creator/ids';
import { DomainValidationError } from '@/domain/errors';
import { createIdea, createTopic, createTrendTopic } from '@/domain/discovery/factories';
import {
  archiveIdea,
  archiveTopic,
  archiveTrendTopic,
  restoreIdea,
  restoreTopic,
  restoreTrendTopic,
} from '@/domain/discovery/mutations';

const PROFILE_ID = toCreatorProfileId('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');

type Action = 'ARCHIVE' | 'RESTORE';
type Status = 'ACTIVE' | 'ARCHIVED';

interface Case {
  readonly from: Status;
  readonly action: Action;
  readonly expected: 'ALLOWED' | 'REJECTED';
}

const CASES: readonly Case[] = [
  { from: 'ACTIVE', action: 'ARCHIVE', expected: 'ALLOWED' },
  { from: 'ACTIVE', action: 'RESTORE', expected: 'REJECTED' },
  { from: 'ARCHIVED', action: 'ARCHIVE', expected: 'REJECTED' },
  { from: 'ARCHIVED', action: 'RESTORE', expected: 'ALLOWED' },
];

describe('Idea status transition table', () => {
  function ideaInStatus(status: Status) {
    const idea = createIdea({ creatorProfileId: PROFILE_ID, title: 'Table driven idea' });
    return status === 'ARCHIVED' ? archiveIdea(idea) : idea;
  }
  function run(idea: ReturnType<typeof ideaInStatus>, action: Action) {
    return action === 'ARCHIVE' ? archiveIdea(idea) : restoreIdea(idea);
  }

  it.each(CASES)('$from --$action--> $expected', ({ from, action, expected }) => {
    const idea = ideaInStatus(from);
    if (expected === 'ALLOWED') {
      expect(() => run(idea, action)).not.toThrow();
    } else {
      expect(() => run(idea, action)).toThrow(DomainValidationError);
    }
  });
});

describe('Topic status transition table', () => {
  function topicInStatus(status: Status) {
    const topic = createTopic({ creatorProfileId: PROFILE_ID, title: 'Table driven topic' });
    return status === 'ARCHIVED' ? archiveTopic(topic) : topic;
  }
  function run(topic: ReturnType<typeof topicInStatus>, action: Action) {
    return action === 'ARCHIVE' ? archiveTopic(topic) : restoreTopic(topic);
  }

  it.each(CASES)('$from --$action--> $expected', ({ from, action, expected }) => {
    const topic = topicInStatus(from);
    if (expected === 'ALLOWED') {
      expect(() => run(topic, action)).not.toThrow();
    } else {
      expect(() => run(topic, action)).toThrow(DomainValidationError);
    }
  });
});

describe('TrendTopic status transition table', () => {
  function trendInStatus(status: Status) {
    const trend = createTrendTopic({
      creatorProfileId: PROFILE_ID,
      title: 'Table driven trend',
      sourceType: 'OTHER',
      sourceRef: 'ref',
      evidence: 'evidence',
      observedAt: '2020-01-01T00:00:00.000Z',
    });
    return status === 'ARCHIVED' ? archiveTrendTopic(trend) : trend;
  }
  function run(trend: ReturnType<typeof trendInStatus>, action: Action) {
    return action === 'ARCHIVE' ? archiveTrendTopic(trend) : restoreTrendTopic(trend);
  }

  it.each(CASES)('$from --$action--> $expected', ({ from, action, expected }) => {
    const trend = trendInStatus(from);
    if (expected === 'ALLOWED') {
      expect(() => run(trend, action)).not.toThrow();
    } else {
      expect(() => run(trend, action)).toThrow(DomainValidationError);
    }
  });
});
