import { type Clock, systemClock } from '@/lib/clock';
import { deepFreeze } from '@/lib/deepFreeze';
import { defaultIdGenerator, type IdGenerator } from '@/lib/id';
import {
  toCreatorAccountId,
  toCreatorProfileId,
  type CreatorAccountId,
  type CreatorProfileId,
} from '../creator/ids';
import { validateNonEmptyTrimmed, validateOptionalTrimmed, validateTimestamp } from '../validation';
import type { Idea, IdeaStatus } from './Idea';
import {
  createIdeaId,
  createTopicId,
  createTrendTopicId,
  toIdeaId,
  toTopicId,
  toTrendTopicId,
} from './ids';
import type { Topic, TopicStatus } from './Topic';
import { toTrendSourceType, type TrendSourceType } from './TrendSourceType';
import type { TrendTopic, TrendTopicStatus } from './TrendTopic';
import {
  validateEvidence,
  validateExpiresAt,
  validateObservedAt,
  validateSourceRef,
} from './validation';

export interface DomainFactoryDependencies {
  readonly clock?: Clock;
  readonly idGenerator?: IdGenerator;
}

// ── Idea ─────────────────────────────────────────────────────────────────────

export interface CreateIdeaInput {
  readonly creatorProfileId: CreatorProfileId;
  readonly creatorAccountId?: CreatorAccountId | null;
  readonly title: string;
  readonly notes?: string | null;
}

export function createIdea(input: CreateIdeaInput, deps: DomainFactoryDependencies = {}): Idea {
  const clock = deps.clock ?? systemClock;
  const idGenerator = deps.idGenerator ?? defaultIdGenerator;
  const now = clock.now();

  return deepFreeze({
    id: createIdeaId(idGenerator),
    creatorProfileId: input.creatorProfileId,
    creatorAccountId: input.creatorAccountId ?? null,
    title: validateNonEmptyTrimmed(input.title, 'EMPTY_IDEA_TITLE'),
    notes: validateOptionalTrimmed(input.notes ?? null),
    status: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    deletedAt: null,
  });
}

export interface IdeaSnapshot {
  readonly id: string;
  readonly creatorProfileId: string;
  readonly creatorAccountId: string | null;
  readonly title: string;
  readonly notes: string | null;
  readonly status: IdeaStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
  readonly deletedAt: string | null;
}

export function rehydrateIdea(snapshot: IdeaSnapshot): Idea {
  return deepFreeze({
    id: toIdeaId(snapshot.id),
    creatorProfileId: toCreatorProfileId(snapshot.creatorProfileId),
    creatorAccountId:
      snapshot.creatorAccountId === null ? null : toCreatorAccountId(snapshot.creatorAccountId),
    title: validateNonEmptyTrimmed(snapshot.title, 'EMPTY_IDEA_TITLE'),
    notes: validateOptionalTrimmed(snapshot.notes),
    status: snapshot.status,
    createdAt: validateTimestamp(snapshot.createdAt),
    updatedAt: validateTimestamp(snapshot.updatedAt),
    archivedAt: snapshot.archivedAt === null ? null : validateTimestamp(snapshot.archivedAt),
    deletedAt: snapshot.deletedAt === null ? null : validateTimestamp(snapshot.deletedAt),
  });
}

// ── Topic ────────────────────────────────────────────────────────────────────

export interface CreateTopicInput {
  readonly creatorProfileId: CreatorProfileId;
  readonly creatorAccountId?: CreatorAccountId | null;
  readonly title: string;
  readonly summary?: string | null;
}

export function createTopic(input: CreateTopicInput, deps: DomainFactoryDependencies = {}): Topic {
  const clock = deps.clock ?? systemClock;
  const idGenerator = deps.idGenerator ?? defaultIdGenerator;
  const now = clock.now();

  return deepFreeze({
    id: createTopicId(idGenerator),
    creatorProfileId: input.creatorProfileId,
    creatorAccountId: input.creatorAccountId ?? null,
    title: validateNonEmptyTrimmed(input.title, 'EMPTY_TOPIC_TITLE'),
    summary: validateOptionalTrimmed(input.summary ?? null),
    status: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    deletedAt: null,
  });
}

/**
 * Builds a new Topic seeded from an Idea's title — never mutates, archives, or deletes the
 * original Idea. There is deliberately no generic "source link" record yet (see
 * `README.md` "Idea → Topic" and ARCHITECTURE.md's P5.2 scope): this is a pure domain helper,
 * not a persistence operation, so it cannot record that relationship anywhere durable this
 * milestone.
 */
export function createTopicFromIdea(idea: Idea, deps: DomainFactoryDependencies = {}): Topic {
  return createTopic(
    {
      creatorProfileId: idea.creatorProfileId,
      creatorAccountId: idea.creatorAccountId,
      title: idea.title,
    },
    deps,
  );
}

export interface TopicSnapshot {
  readonly id: string;
  readonly creatorProfileId: string;
  readonly creatorAccountId: string | null;
  readonly title: string;
  readonly summary: string | null;
  readonly status: TopicStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
  readonly deletedAt: string | null;
}

export function rehydrateTopic(snapshot: TopicSnapshot): Topic {
  return deepFreeze({
    id: toTopicId(snapshot.id),
    creatorProfileId: toCreatorProfileId(snapshot.creatorProfileId),
    creatorAccountId:
      snapshot.creatorAccountId === null ? null : toCreatorAccountId(snapshot.creatorAccountId),
    title: validateNonEmptyTrimmed(snapshot.title, 'EMPTY_TOPIC_TITLE'),
    summary: validateOptionalTrimmed(snapshot.summary),
    status: snapshot.status,
    createdAt: validateTimestamp(snapshot.createdAt),
    updatedAt: validateTimestamp(snapshot.updatedAt),
    archivedAt: snapshot.archivedAt === null ? null : validateTimestamp(snapshot.archivedAt),
    deletedAt: snapshot.deletedAt === null ? null : validateTimestamp(snapshot.deletedAt),
  });
}

// ── TrendTopic ───────────────────────────────────────────────────────────────

export interface CreateTrendTopicInput {
  readonly creatorProfileId: CreatorProfileId;
  readonly creatorAccountId?: CreatorAccountId | null;
  readonly title: string;
  readonly sourceType: TrendSourceType;
  readonly sourceRef: string;
  readonly evidence: string;
  readonly observedAt: string;
  readonly expiresAt?: string | null;
}

export function createTrendTopic(
  input: CreateTrendTopicInput,
  deps: DomainFactoryDependencies = {},
): TrendTopic {
  const clock = deps.clock ?? systemClock;
  const idGenerator = deps.idGenerator ?? defaultIdGenerator;
  const now = clock.now();
  const observedAt = validateObservedAt(input.observedAt, now);

  return deepFreeze({
    id: createTrendTopicId(idGenerator),
    creatorProfileId: input.creatorProfileId,
    creatorAccountId: input.creatorAccountId ?? null,
    title: validateNonEmptyTrimmed(input.title, 'EMPTY_TREND_TITLE'),
    sourceType: input.sourceType,
    sourceRef: validateSourceRef(input.sourceRef),
    evidence: validateEvidence(input.evidence),
    observedAt,
    expiresAt: validateExpiresAt(input.expiresAt ?? null, observedAt),
    status: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    deletedAt: null,
  });
}

export interface TrendTopicSnapshot {
  readonly id: string;
  readonly creatorProfileId: string;
  readonly creatorAccountId: string | null;
  readonly title: string;
  readonly sourceType: string;
  readonly sourceRef: string;
  readonly evidence: string;
  readonly observedAt: string;
  readonly expiresAt: string | null;
  readonly status: TrendTopicStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
  readonly deletedAt: string | null;
}

export function rehydrateTrendTopic(
  snapshot: TrendTopicSnapshot,
  deps: Pick<DomainFactoryDependencies, 'clock'> = {},
): TrendTopic {
  const clock = deps.clock ?? systemClock;
  const observedAt = validateObservedAt(snapshot.observedAt, clock.now());

  return deepFreeze({
    id: toTrendTopicId(snapshot.id),
    creatorProfileId: toCreatorProfileId(snapshot.creatorProfileId),
    creatorAccountId:
      snapshot.creatorAccountId === null ? null : toCreatorAccountId(snapshot.creatorAccountId),
    title: validateNonEmptyTrimmed(snapshot.title, 'EMPTY_TREND_TITLE'),
    sourceType: toTrendSourceType(snapshot.sourceType),
    sourceRef: validateSourceRef(snapshot.sourceRef),
    evidence: validateEvidence(snapshot.evidence),
    observedAt,
    expiresAt: validateExpiresAt(snapshot.expiresAt, observedAt),
    status: snapshot.status,
    createdAt: validateTimestamp(snapshot.createdAt),
    updatedAt: validateTimestamp(snapshot.updatedAt),
    archivedAt: snapshot.archivedAt === null ? null : validateTimestamp(snapshot.archivedAt),
    deletedAt: snapshot.deletedAt === null ? null : validateTimestamp(snapshot.deletedAt),
  });
}
