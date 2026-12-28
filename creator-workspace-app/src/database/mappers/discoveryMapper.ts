import type { InferInsertModel, InferSelectModel } from 'drizzle-orm';
import {
  rehydrateIdea,
  rehydrateTopic,
  rehydrateTrendTopic,
  type IdeaSnapshot,
  type TopicSnapshot,
  type TrendTopicSnapshot,
} from '@/domain/discovery/factories';
import type { Idea } from '@/domain/discovery/Idea';
import type { Topic } from '@/domain/discovery/Topic';
import type { TrendTopic } from '@/domain/discovery/TrendTopic';
import { ideas, topics, trendTopics } from '../schema/discoverySchema';
import { mapRowOrThrow } from './errors';
import { assertArchivedAtConsistency, assertKnownEnumValue } from './rowGuards';

export type IdeaRow = InferSelectModel<typeof ideas>;
export type NewIdeaRow = InferInsertModel<typeof ideas>;
export type TopicRow = InferSelectModel<typeof topics>;
export type NewTopicRow = InferInsertModel<typeof topics>;
export type TrendTopicRow = InferSelectModel<typeof trendTopics>;
export type NewTrendTopicRow = InferInsertModel<typeof trendTopics>;

/** See `creatorMapper.ts`'s doc comment on the same pattern — same gap, same reasoning, for `IdeaStatus`/`TopicStatus`/`TrendTopicStatus` (none has an exported `isX()`/array or a rehydrate-time consistency check in `domain/discovery/`). */
const IDEA_STATUSES = ['ACTIVE', 'ARCHIVED'] as const;
const TOPIC_STATUSES = ['ACTIVE', 'ARCHIVED'] as const;
const TREND_TOPIC_STATUSES = ['ACTIVE', 'ARCHIVED'] as const;

export function toIdeaRow(entity: Idea): NewIdeaRow {
  return {
    id: entity.id,
    creatorProfileId: entity.creatorProfileId,
    creatorAccountId: entity.creatorAccountId,
    title: entity.title,
    notes: entity.notes,
    status: entity.status,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
    archivedAt: entity.archivedAt,
    deletedAt: entity.deletedAt,
  };
}

export function fromIdeaRow(row: IdeaRow): Idea {
  return mapRowOrThrow('ideas', row, (r): Idea => {
    assertKnownEnumValue(r.status, IDEA_STATUSES, 'Idea status');
    assertArchivedAtConsistency(r.status, r.archivedAt, 'ARCHIVED');
    const snapshot: IdeaSnapshot = {
      id: r.id,
      creatorProfileId: r.creatorProfileId,
      creatorAccountId: r.creatorAccountId,
      title: r.title,
      notes: r.notes,
      status: r.status as IdeaSnapshot['status'],
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      archivedAt: r.archivedAt,
      deletedAt: r.deletedAt,
    };
    return rehydrateIdea(snapshot);
  });
}

export function toTopicRow(entity: Topic): NewTopicRow {
  return {
    id: entity.id,
    creatorProfileId: entity.creatorProfileId,
    creatorAccountId: entity.creatorAccountId,
    title: entity.title,
    summary: entity.summary,
    status: entity.status,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
    archivedAt: entity.archivedAt,
    deletedAt: entity.deletedAt,
  };
}

export function fromTopicRow(row: TopicRow): Topic {
  return mapRowOrThrow('topics', row, (r): Topic => {
    assertKnownEnumValue(r.status, TOPIC_STATUSES, 'Topic status');
    assertArchivedAtConsistency(r.status, r.archivedAt, 'ARCHIVED');
    const snapshot: TopicSnapshot = {
      id: r.id,
      creatorProfileId: r.creatorProfileId,
      creatorAccountId: r.creatorAccountId,
      title: r.title,
      summary: r.summary,
      status: r.status as TopicSnapshot['status'],
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      archivedAt: r.archivedAt,
      deletedAt: r.deletedAt,
    };
    return rehydrateTopic(snapshot);
  });
}

export function toTrendTopicRow(entity: TrendTopic): NewTrendTopicRow {
  return {
    id: entity.id,
    creatorProfileId: entity.creatorProfileId,
    creatorAccountId: entity.creatorAccountId,
    title: entity.title,
    sourceType: entity.sourceType,
    sourceRef: entity.sourceRef,
    evidence: entity.evidence,
    observedAt: entity.observedAt,
    expiresAt: entity.expiresAt,
    status: entity.status,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
    archivedAt: entity.archivedAt,
    deletedAt: entity.deletedAt,
  };
}

export function fromTrendTopicRow(row: TrendTopicRow): TrendTopic {
  return mapRowOrThrow('trend_topics', row, (r): TrendTopic => {
    assertKnownEnumValue(r.status, TREND_TOPIC_STATUSES, 'TrendTopic status');
    assertArchivedAtConsistency(r.status, r.archivedAt, 'ARCHIVED');
    const snapshot: TrendTopicSnapshot = {
      id: r.id,
      creatorProfileId: r.creatorProfileId,
      creatorAccountId: r.creatorAccountId,
      title: r.title,
      sourceType: r.sourceType,
      sourceRef: r.sourceRef,
      evidence: r.evidence,
      observedAt: r.observedAt,
      expiresAt: r.expiresAt,
      status: r.status as TrendTopicSnapshot['status'],
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      archivedAt: r.archivedAt,
      deletedAt: r.deletedAt,
    };
    return rehydrateTrendTopic(snapshot);
  });
}
