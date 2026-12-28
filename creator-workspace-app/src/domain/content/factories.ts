import { type Clock, systemClock } from '@/lib/clock';
import { deepFreeze } from '@/lib/deepFreeze';
import { defaultIdGenerator, type IdGenerator } from '@/lib/id';
import {
  toCreatorAccountId,
  toCreatorProfileId,
  type CreatorAccountId,
  type CreatorProfileId,
} from '../creator/ids';
import type { TopicId } from '../discovery/ids';
import { DomainValidationError } from '../errors';
import { validateNonEmptyTrimmed, validateOptionalTrimmed, validateTimestamp } from '../validation';
import {
  isContentLifecycleStage,
  type ContentLifecycleStage,
  type ContentPlan,
  type ContentRecordStatus,
} from './ContentPlan';
import { toContentType, type ContentType } from './ContentType';
import type { ContentSeries, ContentSeriesStatus } from './ContentSeries';
import {
  createContentPlanId,
  createContentSeriesId,
  toContentPlanId,
  toContentSeriesId,
  type ContentSeriesId,
} from './ids';
import {
  assertRecordStatusArchivedAtConsistency,
  toContentSeriesReference,
  toTopicReference,
  validateOptionalPlannedPublishAt,
} from './validation';

export interface DomainFactoryDependencies {
  readonly clock?: Clock;
  readonly idGenerator?: IdGenerator;
}

// ── ContentSeries ────────────────────────────────────────────────────────────

export interface CreateContentSeriesInput {
  readonly creatorProfileId: CreatorProfileId;
  readonly creatorAccountId: CreatorAccountId;
  readonly name: string;
  readonly description?: string | null;
}

export function createContentSeries(
  input: CreateContentSeriesInput,
  deps: DomainFactoryDependencies = {},
): ContentSeries {
  const clock = deps.clock ?? systemClock;
  const idGenerator = deps.idGenerator ?? defaultIdGenerator;
  const now = clock.now();

  return deepFreeze({
    id: createContentSeriesId(idGenerator),
    creatorProfileId: input.creatorProfileId,
    creatorAccountId: input.creatorAccountId,
    name: validateNonEmptyTrimmed(input.name, 'EMPTY_SERIES_NAME'),
    description: validateOptionalTrimmed(input.description ?? null),
    status: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    deletedAt: null,
  });
}

export interface ContentSeriesSnapshot {
  readonly id: string;
  readonly creatorProfileId: string;
  readonly creatorAccountId: string;
  readonly name: string;
  readonly description: string | null;
  readonly status: ContentSeriesStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
  readonly deletedAt: string | null;
}

export function rehydrateContentSeries(snapshot: ContentSeriesSnapshot): ContentSeries {
  return deepFreeze({
    id: toContentSeriesId(snapshot.id),
    creatorProfileId: toCreatorProfileId(snapshot.creatorProfileId),
    creatorAccountId: toCreatorAccountId(snapshot.creatorAccountId),
    name: validateNonEmptyTrimmed(snapshot.name, 'EMPTY_SERIES_NAME'),
    description: validateOptionalTrimmed(snapshot.description),
    status: snapshot.status,
    createdAt: validateTimestamp(snapshot.createdAt),
    updatedAt: validateTimestamp(snapshot.updatedAt),
    archivedAt: snapshot.archivedAt === null ? null : validateTimestamp(snapshot.archivedAt),
    deletedAt: snapshot.deletedAt === null ? null : validateTimestamp(snapshot.deletedAt),
  });
}

// ── ContentPlan ──────────────────────────────────────────────────────────────

export interface CreateContentPlanInput {
  readonly creatorProfileId: CreatorProfileId;
  readonly creatorAccountId: CreatorAccountId;
  readonly seriesId?: ContentSeriesId | null;
  readonly topicId?: TopicId | null;
  readonly title: string;
  readonly contentType: ContentType;
  readonly plannedPublishAt?: string | null;
}

/** New plans always start at `lifecycleStage: 'PLANNING'` (never `'IDEA'` — a ContentPlan already represents having left the raw-idea stage, see README "Initial Values") and `recordStatus: 'ACTIVE'`. */
export function createContentPlan(
  input: CreateContentPlanInput,
  deps: DomainFactoryDependencies = {},
): ContentPlan {
  const clock = deps.clock ?? systemClock;
  const idGenerator = deps.idGenerator ?? defaultIdGenerator;
  const now = clock.now();

  return deepFreeze({
    id: createContentPlanId(idGenerator),
    creatorProfileId: input.creatorProfileId,
    creatorAccountId: input.creatorAccountId,
    seriesId: input.seriesId ?? null,
    topicId: input.topicId ?? null,
    title: validateNonEmptyTrimmed(input.title, 'EMPTY_CONTENT_TITLE'),
    contentType: input.contentType,
    plannedPublishAt: validateOptionalPlannedPublishAt(input.plannedPublishAt ?? null),
    lifecycleStage: 'PLANNING',
    recordStatus: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    deletedAt: null,
  });
}

export interface ContentPlanSnapshot {
  readonly id: string;
  readonly creatorProfileId: string;
  readonly creatorAccountId: string;
  readonly seriesId: string | null;
  readonly topicId: string | null;
  readonly title: string;
  readonly contentType: string;
  readonly plannedPublishAt: string | null;
  readonly lifecycleStage: string;
  readonly recordStatus: ContentRecordStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
  readonly deletedAt: string | null;
}

/** Validates an untrusted string (e.g. from rehydration) into a `ContentLifecycleStage`. Rehydrate never replays transition history — it only checks the persisted value is a recognized stage (see `lifecycle.ts` for the P5.4 transition graph, which `mutations.ts`/`factories.ts` never call). */
function toContentLifecycleStage(value: string): ContentLifecycleStage {
  if (!isContentLifecycleStage(value)) {
    throw new DomainValidationError('INVALID_CONTENT_LIFECYCLE');
  }
  return value;
}

export function rehydrateContentPlan(snapshot: ContentPlanSnapshot): ContentPlan {
  const archivedAt = snapshot.archivedAt === null ? null : validateTimestamp(snapshot.archivedAt);
  assertRecordStatusArchivedAtConsistency(snapshot.recordStatus, archivedAt);

  return deepFreeze({
    id: toContentPlanId(snapshot.id),
    creatorProfileId: toCreatorProfileId(snapshot.creatorProfileId),
    creatorAccountId: toCreatorAccountId(snapshot.creatorAccountId),
    seriesId: snapshot.seriesId === null ? null : toContentSeriesReference(snapshot.seriesId),
    topicId: snapshot.topicId === null ? null : toTopicReference(snapshot.topicId),
    title: validateNonEmptyTrimmed(snapshot.title, 'EMPTY_CONTENT_TITLE'),
    contentType: toContentType(snapshot.contentType),
    plannedPublishAt: validateOptionalPlannedPublishAt(snapshot.plannedPublishAt),
    lifecycleStage: toContentLifecycleStage(snapshot.lifecycleStage),
    recordStatus: snapshot.recordStatus,
    createdAt: validateTimestamp(snapshot.createdAt),
    updatedAt: validateTimestamp(snapshot.updatedAt),
    archivedAt,
    deletedAt: snapshot.deletedAt === null ? null : validateTimestamp(snapshot.deletedAt),
  });
}
