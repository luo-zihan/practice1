import { describe, expect, it } from 'vitest';
import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';
import { toCreatorAccountId, toCreatorProfileId } from '@/domain/creator/ids';
import { createIdea, createTopic, createTrendTopic } from '@/domain/discovery/factories';
import {
  fromIdeaRow,
  fromTopicRow,
  fromTrendTopicRow,
  toIdeaRow,
  toTopicRow,
  toTrendTopicRow,
  type IdeaRow,
  type TopicRow,
  type TrendTopicRow,
} from '@/database/mappers/discoveryMapper';
import { PersistenceMappingError } from '@/database/mappers/errors';

const FIXED_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const fixedIdGenerator: IdGenerator = { generate: () => FIXED_ID };
function fakeClock(time: string): Clock {
  return { now: () => time };
}

const PROFILE_ID = toCreatorProfileId('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
const ACCOUNT_ID = toCreatorAccountId('ffffffff-ffff-4fff-8fff-ffffffffffff');

function baseIdeaRow(overrides: Partial<IdeaRow> = {}): IdeaRow {
  return {
    id: FIXED_ID,
    creatorProfileId: PROFILE_ID,
    creatorAccountId: null,
    title: 'Idea title',
    notes: null,
    status: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    archivedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

function baseTopicRow(overrides: Partial<TopicRow> = {}): TopicRow {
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

function baseTrendTopicRow(overrides: Partial<TrendTopicRow> = {}): TrendTopicRow {
  return {
    id: FIXED_ID,
    creatorProfileId: PROFILE_ID,
    creatorAccountId: null,
    title: 'Trend title',
    sourceType: 'PLATFORM',
    sourceRef: 'xhs-trending',
    evidence: 'Observed on the trending tab',
    observedAt: '2026-01-01T00:00:00.000Z',
    expiresAt: null,
    status: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    archivedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

describe('discoveryMapper: Idea', () => {
  it('toIdeaRow copies every field 1:1, with creatorAccountId nullable', () => {
    const entity = createIdea(
      { creatorProfileId: PROFILE_ID, title: 'Ada idea' },
      { clock: fakeClock('2026-02-01T00:00:00.000Z'), idGenerator: fixedIdGenerator },
    );
    expect(toIdeaRow(entity)).toEqual({
      id: FIXED_ID,
      creatorProfileId: PROFILE_ID,
      creatorAccountId: null,
      title: 'Ada idea',
      notes: null,
      status: 'ACTIVE',
      createdAt: '2026-02-01T00:00:00.000Z',
      updatedAt: '2026-02-01T00:00:00.000Z',
      archivedAt: null,
      deletedAt: null,
    });
  });

  it('round-trips an Idea with a non-null creatorAccountId and notes', () => {
    const entity = createIdea(
      {
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        title: 'X',
        notes: 'note text',
      },
      { clock: fakeClock('2026-03-01T00:00:00.000Z'), idGenerator: fixedIdGenerator },
    );
    const rebuilt = fromIdeaRow(toIdeaRow(entity) as IdeaRow);
    expect(rebuilt).toEqual(entity);
  });

  it('round-trips an archived Idea', () => {
    const row = baseIdeaRow({ status: 'ARCHIVED', archivedAt: '2026-04-01T00:00:00.000Z' });
    expect(fromIdeaRow(row).status).toBe('ARCHIVED');
  });

  it('round-trips a soft-deleted Idea', () => {
    const row = baseIdeaRow({ deletedAt: '2026-05-01T00:00:00.000Z' });
    expect(fromIdeaRow(row).deletedAt).toBe('2026-05-01T00:00:00.000Z');
  });

  it('rejects an unrecognized status', () => {
    const row = baseIdeaRow({ status: 'DELETED' as IdeaRow['status'] });
    expect(() => fromIdeaRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects an inconsistent status/archivedAt combination', () => {
    const row = baseIdeaRow({ status: 'ARCHIVED', archivedAt: null });
    expect(() => fromIdeaRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects an empty title', () => {
    const row = baseIdeaRow({ title: '' });
    expect(() => fromIdeaRow(row)).toThrow(PersistenceMappingError);
  });
});

describe('discoveryMapper: Topic', () => {
  it('toTopicRow copies every field 1:1', () => {
    const entity = createTopic(
      { creatorProfileId: PROFILE_ID, title: 'A topic', summary: 'summary text' },
      { clock: fakeClock('2026-02-01T00:00:00.000Z'), idGenerator: fixedIdGenerator },
    );
    expect(toTopicRow(entity).summary).toBe('summary text');
  });

  it('round-trips a Topic (entity -> row -> entity)', () => {
    const entity = createTopic(
      { creatorProfileId: PROFILE_ID, creatorAccountId: ACCOUNT_ID, title: 'RT topic' },
      { clock: fakeClock('2026-03-01T00:00:00.000Z'), idGenerator: fixedIdGenerator },
    );
    const rebuilt = fromTopicRow(toTopicRow(entity) as TopicRow);
    expect(rebuilt).toEqual(entity);
  });

  it('round-trips an archived Topic', () => {
    const row = baseTopicRow({ status: 'ARCHIVED', archivedAt: '2026-04-01T00:00:00.000Z' });
    expect(fromTopicRow(row).status).toBe('ARCHIVED');
  });

  it('rejects an unrecognized status', () => {
    const row = baseTopicRow({ status: 'PENDING' as TopicRow['status'] });
    expect(() => fromTopicRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects an inconsistent status/archivedAt combination', () => {
    const row = baseTopicRow({ status: 'ACTIVE', archivedAt: '2026-01-01T00:00:00.000Z' });
    expect(() => fromTopicRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects an empty title', () => {
    const row = baseTopicRow({ title: '   ' });
    expect(() => fromTopicRow(row)).toThrow(PersistenceMappingError);
  });
});

describe('discoveryMapper: TrendTopic', () => {
  it('toTrendTopicRow copies every field 1:1, including expiresAt null', () => {
    const entity = createTrendTopic(
      {
        creatorProfileId: PROFILE_ID,
        title: 'A trend',
        sourceType: 'SEARCH',
        sourceRef: 'google-trends',
        evidence: 'spike in search volume',
        observedAt: '2026-02-01T00:00:00.000Z',
      },
      { clock: fakeClock('2026-02-01T00:00:00.000Z'), idGenerator: fixedIdGenerator },
    );
    const row = toTrendTopicRow(entity);
    expect(row.sourceType).toBe('SEARCH');
    expect(row.expiresAt).toBeNull();
  });

  it('round-trips a TrendTopic with a non-null expiresAt', () => {
    const entity = createTrendTopic(
      {
        creatorProfileId: PROFILE_ID,
        title: 'RT trend',
        sourceType: 'MANUAL_OBSERVATION',
        sourceRef: 'creator manual observation',
        evidence: 'Saw a spike in comments',
        observedAt: '2026-03-01T00:00:00.000Z',
        expiresAt: '2026-06-01T00:00:00.000Z',
      },
      { clock: fakeClock('2026-03-01T00:00:00.000Z'), idGenerator: fixedIdGenerator },
    );
    const rebuilt = fromTrendTopicRow(toTrendTopicRow(entity) as TrendTopicRow);
    expect(rebuilt).toEqual(entity);
  });

  it('round-trips an archived TrendTopic', () => {
    const row = baseTrendTopicRow({ status: 'ARCHIVED', archivedAt: '2026-04-01T00:00:00.000Z' });
    expect(fromTrendTopicRow(row).status).toBe('ARCHIVED');
  });

  it('rejects an unrecognized sourceType', () => {
    const row = baseTrendTopicRow({ sourceType: 'AI_GUESS' });
    expect(() => fromTrendTopicRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects an unrecognized status', () => {
    const row = baseTrendTopicRow({ status: 'EXPIRED' as TrendTopicRow['status'] });
    expect(() => fromTrendTopicRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects an inconsistent status/archivedAt combination', () => {
    const row = baseTrendTopicRow({ status: 'ARCHIVED', archivedAt: null });
    expect(() => fromTrendTopicRow(row)).toThrow(PersistenceMappingError);
  });

  it('rejects an empty evidence field', () => {
    const row = baseTrendTopicRow({ evidence: '' });
    expect(() => fromTrendTopicRow(row)).toThrow(PersistenceMappingError);
  });
});
