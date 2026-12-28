import { type Clock, systemClock } from '@/lib/clock';
import { deepFreeze } from '@/lib/deepFreeze';
import type { CreatorAccountId } from '../creator/ids';
import { DomainValidationError } from '../errors';
import { validateNonEmptyTrimmed, validateOptionalTrimmed } from '../validation';
import type { Idea } from './Idea';
import type { Topic } from './Topic';
import type { TrendTopic } from './TrendTopic';
import { validateEvidence, validateExpiresAt, validateSourceRef } from './validation';

export interface MutationDependencies {
  readonly clock?: Clock;
}

/** Every mutation function calls this first — a soft-deleted entity has no valid mutation target. Shared policy across Idea/Topic/TrendTopic, same as `domain/creator/mutations.ts`. */
function assertNotDeleted(deletedAt: string | null): void {
  if (deletedAt !== null) {
    throw new DomainValidationError('DELETED_ENTITY_MUTATION');
  }
}

function assertActiveForArchive(status: 'ACTIVE' | 'ARCHIVED'): void {
  if (status !== 'ACTIVE') {
    throw new DomainValidationError('INVALID_STATUS_TRANSITION');
  }
}

function assertArchivedForRestore(status: 'ACTIVE' | 'ARCHIVED'): void {
  if (status !== 'ARCHIVED') {
    throw new DomainValidationError('INVALID_STATUS_TRANSITION');
  }
}

// ── Idea ─────────────────────────────────────────────────────────────────────

export function renameIdea(idea: Idea, title: string, deps: MutationDependencies = {}): Idea {
  assertNotDeleted(idea.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({
    ...idea,
    title: validateNonEmptyTrimmed(title, 'EMPTY_IDEA_TITLE'),
    updatedAt: clock.now(),
  });
}

export function updateIdeaNotes(
  idea: Idea,
  notes: string | null,
  deps: MutationDependencies = {},
): Idea {
  assertNotDeleted(idea.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...idea, notes: validateOptionalTrimmed(notes), updatedAt: clock.now() });
}

export function assignIdeaToCreatorAccount(
  idea: Idea,
  creatorAccountId: CreatorAccountId,
  deps: MutationDependencies = {},
): Idea {
  assertNotDeleted(idea.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...idea, creatorAccountId, updatedAt: clock.now() });
}

/** Returns the Idea to the cross-account inbox. Domain has no knowledge of downstream workflow state — a future application use case is responsible for refusing this once an Idea has entered one. See README "Idea → Topic". */
export function clearIdeaCreatorAccount(idea: Idea, deps: MutationDependencies = {}): Idea {
  assertNotDeleted(idea.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...idea, creatorAccountId: null, updatedAt: clock.now() });
}

export function archiveIdea(idea: Idea, deps: MutationDependencies = {}): Idea {
  assertNotDeleted(idea.deletedAt);
  assertActiveForArchive(idea.status);
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  return deepFreeze({ ...idea, status: 'ARCHIVED', archivedAt: now, updatedAt: now });
}

export function restoreIdea(idea: Idea, deps: MutationDependencies = {}): Idea {
  assertNotDeleted(idea.deletedAt);
  assertArchivedForRestore(idea.status);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...idea, status: 'ACTIVE', archivedAt: null, updatedAt: clock.now() });
}

export function softDeleteIdea(idea: Idea, deps: MutationDependencies = {}): Idea {
  assertNotDeleted(idea.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...idea, deletedAt: clock.now(), updatedAt: clock.now() });
}

// ── Topic ────────────────────────────────────────────────────────────────────

export function renameTopic(topic: Topic, title: string, deps: MutationDependencies = {}): Topic {
  assertNotDeleted(topic.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({
    ...topic,
    title: validateNonEmptyTrimmed(title, 'EMPTY_TOPIC_TITLE'),
    updatedAt: clock.now(),
  });
}

export function updateTopicSummary(
  topic: Topic,
  summary: string | null,
  deps: MutationDependencies = {},
): Topic {
  assertNotDeleted(topic.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({
    ...topic,
    summary: validateOptionalTrimmed(summary),
    updatedAt: clock.now(),
  });
}

export function assignTopicToCreatorAccount(
  topic: Topic,
  creatorAccountId: CreatorAccountId,
  deps: MutationDependencies = {},
): Topic {
  assertNotDeleted(topic.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...topic, creatorAccountId, updatedAt: clock.now() });
}

export function clearTopicCreatorAccount(topic: Topic, deps: MutationDependencies = {}): Topic {
  assertNotDeleted(topic.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...topic, creatorAccountId: null, updatedAt: clock.now() });
}

export function archiveTopic(topic: Topic, deps: MutationDependencies = {}): Topic {
  assertNotDeleted(topic.deletedAt);
  assertActiveForArchive(topic.status);
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  return deepFreeze({ ...topic, status: 'ARCHIVED', archivedAt: now, updatedAt: now });
}

export function restoreTopic(topic: Topic, deps: MutationDependencies = {}): Topic {
  assertNotDeleted(topic.deletedAt);
  assertArchivedForRestore(topic.status);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...topic, status: 'ACTIVE', archivedAt: null, updatedAt: clock.now() });
}

export function softDeleteTopic(topic: Topic, deps: MutationDependencies = {}): Topic {
  assertNotDeleted(topic.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...topic, deletedAt: clock.now(), updatedAt: clock.now() });
}

// ── TrendTopic ───────────────────────────────────────────────────────────────

export function renameTrendTopic(
  trend: TrendTopic,
  title: string,
  deps: MutationDependencies = {},
): TrendTopic {
  assertNotDeleted(trend.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({
    ...trend,
    title: validateNonEmptyTrimmed(title, 'EMPTY_TREND_TITLE'),
    updatedAt: clock.now(),
  });
}

export function updateTrendEvidence(
  trend: TrendTopic,
  evidence: string,
  deps: MutationDependencies = {},
): TrendTopic {
  assertNotDeleted(trend.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...trend, evidence: validateEvidence(evidence), updatedAt: clock.now() });
}

export function updateTrendSource(
  trend: TrendTopic,
  sourceRef: string,
  deps: MutationDependencies = {},
): TrendTopic {
  assertNotDeleted(trend.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...trend, sourceRef: validateSourceRef(sourceRef), updatedAt: clock.now() });
}

export function updateTrendExpiry(
  trend: TrendTopic,
  expiresAt: string | null,
  deps: MutationDependencies = {},
): TrendTopic {
  assertNotDeleted(trend.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({
    ...trend,
    expiresAt: validateExpiresAt(expiresAt, trend.observedAt),
    updatedAt: clock.now(),
  });
}

// No `updateTrendObservedAt` — `observedAt` is immutable after creation this milestone. See
// README "observedAt" and TrendTopic.ts's doc comment on the field.

export function archiveTrendTopic(trend: TrendTopic, deps: MutationDependencies = {}): TrendTopic {
  assertNotDeleted(trend.deletedAt);
  assertActiveForArchive(trend.status);
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  return deepFreeze({ ...trend, status: 'ARCHIVED', archivedAt: now, updatedAt: now });
}

export function restoreTrendTopic(trend: TrendTopic, deps: MutationDependencies = {}): TrendTopic {
  assertNotDeleted(trend.deletedAt);
  assertArchivedForRestore(trend.status);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...trend, status: 'ACTIVE', archivedAt: null, updatedAt: clock.now() });
}

export function softDeleteTrendTopic(
  trend: TrendTopic,
  deps: MutationDependencies = {},
): TrendTopic {
  assertNotDeleted(trend.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...trend, deletedAt: clock.now(), updatedAt: clock.now() });
}
