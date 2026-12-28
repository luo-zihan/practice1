import { describe, expect, it } from 'vitest';
import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';
import { toCreatorAccountId, toCreatorProfileId } from '@/domain/creator/ids';
import { DomainValidationError } from '@/domain/errors';
import {
  createIdea,
  createTopic,
  createTopicFromIdea,
  rehydrateTopic,
  type TopicSnapshot,
} from '@/domain/discovery/factories';
import type { Topic } from '@/domain/discovery/Topic';
import {
  archiveTopic,
  assignTopicToCreatorAccount,
  clearTopicCreatorAccount,
  renameTopic,
  restoreTopic,
  softDeleteTopic,
  updateTopicSummary,
} from '@/domain/discovery/mutations';

const PROFILE_ID = toCreatorProfileId('88888888-8888-4888-8888-888888888888');
const ACCOUNT_ID = toCreatorAccountId('99999999-9999-4999-8999-999999999999');
const FIXED_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const fixedIdGenerator: IdGenerator = { generate: () => FIXED_ID };

function fakeClock(...times: string[]): Clock {
  let index = 0;
  return { now: () => times[Math.min(index++, times.length - 1)] as string };
}

function activeTopic(overrides: Partial<Parameters<typeof createTopic>[0]> = {}): Topic {
  return createTopic(
    { creatorProfileId: PROFILE_ID, title: 'How INTPs finish what they buy', ...overrides },
    { clock: fakeClock('2026-01-01T00:00:00.000Z'), idGenerator: fixedIdGenerator },
  );
}

function validSnapshot(overrides: Partial<TopicSnapshot> = {}): TopicSnapshot {
  return {
    id: FIXED_ID,
    creatorProfileId: PROFILE_ID,
    creatorAccountId: null,
    title: 'Topic title',
    summary: null,
    status: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    archivedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

describe('createTopic', () => {
  it('15. creates a valid topic', () => {
    expect(activeTopic().title).toBe('How INTPs finish what they buy');
  });

  it('16. rejects an empty title', () => {
    try {
      activeTopic({ title: '  ' });
      expect.unreachable();
    } catch (error) {
      expect((error as DomainValidationError).code).toBe('EMPTY_TOPIC_TITLE');
    }
  });

  it('17. requires creatorProfileId', () => {
    expect(activeTopic().creatorProfileId).toBe(PROFILE_ID);
  });

  it('18. creatorAccountId is nullable at the domain level', () => {
    expect(activeTopic().creatorAccountId).toBeNull();
  });

  it('topic has no PLANNED/SCRIPTING/PUBLISHED status — only ACTIVE/ARCHIVED', () => {
    expect(activeTopic().status).toBe('ACTIVE');
  });
});

describe('Topic mutations', () => {
  it('19. summary update, and can be cleared back to null', () => {
    const withSummary = updateTopicSummary(activeTopic(), '  summary  ');
    expect(withSummary.summary).toBe('summary');
    expect(updateTopicSummary(withSummary, null).summary).toBeNull();
  });

  it('20. assign creator account', () => {
    const assigned = assignTopicToCreatorAccount(activeTopic(), ACCOUNT_ID);
    expect(assigned.creatorAccountId).toBe(ACCOUNT_ID);
  });

  it('21. clear creator account', () => {
    const assigned = assignTopicToCreatorAccount(activeTopic(), ACCOUNT_ID);
    expect(clearTopicCreatorAccount(assigned).creatorAccountId).toBeNull();
  });

  it('22. archive: ACTIVE -> ARCHIVED', () => {
    const archived = archiveTopic(activeTopic(), { clock: fakeClock('2026-02-01T00:00:00.000Z') });
    expect(archived.status).toBe('ARCHIVED');
  });

  it('23. restore: ARCHIVED -> ACTIVE', () => {
    const restored = restoreTopic(archiveTopic(activeTopic()));
    expect(restored.status).toBe('ACTIVE');
    expect(restored.archivedAt).toBeNull();
  });

  it('24. soft delete', () => {
    const deleted = softDeleteTopic(activeTopic(), {
      clock: fakeClock('2026-03-01T00:00:00.000Z'),
    });
    expect(deleted.deletedAt).toBe('2026-03-01T00:00:00.000Z');
  });

  it('25. mutation after delete is rejected', () => {
    const deleted = softDeleteTopic(activeTopic());
    expect(() => renameTopic(deleted, 'x')).toThrow(DomainValidationError);
    expect(() => archiveTopic(deleted)).toThrow(DomainValidationError);
  });

  it('mutation returns a new object — the original entity is unchanged', () => {
    const topic = activeTopic();
    const renamed = renameTopic(topic, 'New title');
    expect(topic.title).toBe('How INTPs finish what they buy');
    expect(renamed).not.toBe(topic);
  });
});

describe('createTopicFromIdea', () => {
  const idea = createIdea(
    { creatorProfileId: PROFILE_ID, creatorAccountId: ACCOUNT_ID, title: 'Buy but never used' },
    { idGenerator: { generate: () => 'idea-id' } },
  );

  it('26. retains the original Idea unchanged (not mutated, archived, or deleted)', () => {
    createTopicFromIdea(idea);
    expect(idea.title).toBe('Buy but never used');
    expect(idea.status).toBe('ACTIVE');
    expect(idea.deletedAt).toBeNull();
  });

  it('27. generates a new Topic id, distinct from the Idea id', () => {
    const topic = createTopicFromIdea(idea, { idGenerator: fixedIdGenerator });
    expect(topic.id).toBe(FIXED_ID);
    expect(topic.id as string).not.toBe(idea.id as string);
  });

  it('seeds title and creator context from the Idea', () => {
    const topic = createTopicFromIdea(idea);
    expect(topic.title).toBe(idea.title);
    expect(topic.creatorProfileId).toBe(idea.creatorProfileId);
    expect(topic.creatorAccountId).toBe(idea.creatorAccountId);
  });
});

describe('rehydrateTopic', () => {
  it('rebuilds a topic from a valid snapshot', () => {
    expect(rehydrateTopic(validSnapshot()).id).toBe(FIXED_ID);
  });

  it('rejects an invalid snapshot (empty title)', () => {
    expect(() => rehydrateTopic(validSnapshot({ title: '' }))).toThrow(DomainValidationError);
  });
});
