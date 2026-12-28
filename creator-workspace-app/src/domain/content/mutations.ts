import { type Clock, systemClock } from '@/lib/clock';
import { deepFreeze } from '@/lib/deepFreeze';
import { DomainValidationError } from '../errors';
import { validateNonEmptyTrimmed, validateOptionalTrimmed } from '../validation';
import type { TopicId } from '../discovery/ids';
import type { ContentPlan, ContentRecordStatus } from './ContentPlan';
import type { ContentSeries } from './ContentSeries';
import { toContentType, type ContentType } from './ContentType';
import type { ContentSeriesId } from './ids';
import { validateOptionalPlannedPublishAt } from './validation';

export interface MutationDependencies {
  readonly clock?: Clock;
}

/** Every mutation function calls this first — a soft-deleted entity has no valid mutation target. Same policy as `domain/creator/mutations.ts` and `domain/discovery/mutations.ts`. */
function assertNotDeleted(deletedAt: string | null): void {
  if (deletedAt !== null) {
    throw new DomainValidationError('DELETED_ENTITY_MUTATION');
  }
}

// ── ContentSeries ────────────────────────────────────────────────────────────
// No ownership mutation — creatorProfileId/creatorAccountId are immutable after creation. See
// README "CreatorAccount Ownership".

export function renameContentSeries(
  series: ContentSeries,
  name: string,
  deps: MutationDependencies = {},
): ContentSeries {
  assertNotDeleted(series.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({
    ...series,
    name: validateNonEmptyTrimmed(name, 'EMPTY_SERIES_NAME'),
    updatedAt: clock.now(),
  });
}

export function updateContentSeriesDescription(
  series: ContentSeries,
  description: string | null,
  deps: MutationDependencies = {},
): ContentSeries {
  assertNotDeleted(series.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({
    ...series,
    description: validateOptionalTrimmed(description),
    updatedAt: clock.now(),
  });
}

export function archiveContentSeries(
  series: ContentSeries,
  deps: MutationDependencies = {},
): ContentSeries {
  assertNotDeleted(series.deletedAt);
  if (series.status !== 'ACTIVE') {
    throw new DomainValidationError('INVALID_STATUS_TRANSITION');
  }
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  return deepFreeze({ ...series, status: 'ARCHIVED', archivedAt: now, updatedAt: now });
}

export function restoreContentSeries(
  series: ContentSeries,
  deps: MutationDependencies = {},
): ContentSeries {
  assertNotDeleted(series.deletedAt);
  if (series.status !== 'ARCHIVED') {
    throw new DomainValidationError('INVALID_STATUS_TRANSITION');
  }
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...series, status: 'ACTIVE', archivedAt: null, updatedAt: clock.now() });
}

export function softDeleteContentSeries(
  series: ContentSeries,
  deps: MutationDependencies = {},
): ContentSeries {
  assertNotDeleted(series.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...series, deletedAt: clock.now(), updatedAt: clock.now() });
}

// ── ContentPlan ──────────────────────────────────────────────────────────────
// No ownership mutation (see README "CreatorAccount Ownership") and no lifecycleStage mutation
// (see ContentPlan.ts's doc comment — P5.4 owns the transition engine).

function assertRecordStatus(plan: ContentPlan, allowed: readonly ContentRecordStatus[]): void {
  if (!allowed.includes(plan.recordStatus)) {
    throw new DomainValidationError('INVALID_STATUS_TRANSITION');
  }
}

export function renameContentPlan(
  plan: ContentPlan,
  title: string,
  deps: MutationDependencies = {},
): ContentPlan {
  assertNotDeleted(plan.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({
    ...plan,
    title: validateNonEmptyTrimmed(title, 'EMPTY_CONTENT_TITLE'),
    updatedAt: clock.now(),
  });
}

export function updateContentPlanContentType(
  plan: ContentPlan,
  contentType: ContentType,
  deps: MutationDependencies = {},
): ContentPlan {
  assertNotDeleted(plan.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...plan, contentType: toContentType(contentType), updatedAt: clock.now() });
}

export function assignContentPlanSeries(
  plan: ContentPlan,
  seriesId: ContentSeriesId,
  deps: MutationDependencies = {},
): ContentPlan {
  assertNotDeleted(plan.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...plan, seriesId, updatedAt: clock.now() });
}

export function clearContentPlanSeries(
  plan: ContentPlan,
  deps: MutationDependencies = {},
): ContentPlan {
  assertNotDeleted(plan.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...plan, seriesId: null, updatedAt: clock.now() });
}

export function assignContentPlanTopic(
  plan: ContentPlan,
  topicId: TopicId,
  deps: MutationDependencies = {},
): ContentPlan {
  assertNotDeleted(plan.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...plan, topicId, updatedAt: clock.now() });
}

export function clearContentPlanTopic(
  plan: ContentPlan,
  deps: MutationDependencies = {},
): ContentPlan {
  assertNotDeleted(plan.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...plan, topicId: null, updatedAt: clock.now() });
}

export function updateContentPlanPlannedPublishAt(
  plan: ContentPlan,
  plannedPublishAt: string | null,
  deps: MutationDependencies = {},
): ContentPlan {
  assertNotDeleted(plan.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({
    ...plan,
    plannedPublishAt: validateOptionalPlannedPublishAt(plannedPublishAt),
    updatedAt: clock.now(),
  });
}

/** ACTIVE → PAUSED only. */
export function pauseContentPlan(plan: ContentPlan, deps: MutationDependencies = {}): ContentPlan {
  assertNotDeleted(plan.deletedAt);
  assertRecordStatus(plan, ['ACTIVE']);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...plan, recordStatus: 'PAUSED', updatedAt: clock.now() });
}

/** PAUSED → ACTIVE only — a CANCELLED plan cannot resume this way, see README "Pause / Resume / Cancel". */
export function resumeContentPlan(plan: ContentPlan, deps: MutationDependencies = {}): ContentPlan {
  assertNotDeleted(plan.deletedAt);
  assertRecordStatus(plan, ['PAUSED']);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...plan, recordStatus: 'ACTIVE', updatedAt: clock.now() });
}

/** ACTIVE or PAUSED → CANCELLED. Cancelling never deletes anything — history (Script, Publication, ...) is untouched by domain policy. */
export function cancelContentPlan(plan: ContentPlan, deps: MutationDependencies = {}): ContentPlan {
  assertNotDeleted(plan.deletedAt);
  assertRecordStatus(plan, ['ACTIVE', 'PAUSED']);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...plan, recordStatus: 'CANCELLED', updatedAt: clock.now() });
}

/** ACTIVE, PAUSED, or CANCELLED → ARCHIVED. */
export function archiveContentPlan(
  plan: ContentPlan,
  deps: MutationDependencies = {},
): ContentPlan {
  assertNotDeleted(plan.deletedAt);
  assertRecordStatus(plan, ['ACTIVE', 'PAUSED', 'CANCELLED']);
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  return deepFreeze({ ...plan, recordStatus: 'ARCHIVED', archivedAt: now, updatedAt: now });
}

/** ARCHIVED → ACTIVE only — never restores the original PAUSED/CANCELLED state, always lands on ACTIVE. See README "Pause / Resume / Cancel". */
export function restoreContentPlan(
  plan: ContentPlan,
  deps: MutationDependencies = {},
): ContentPlan {
  assertNotDeleted(plan.deletedAt);
  assertRecordStatus(plan, ['ARCHIVED']);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...plan, recordStatus: 'ACTIVE', archivedAt: null, updatedAt: clock.now() });
}

/** Soft-delete only — never physical. `recordStatus` is left as-is; `deletedAt` is the sole signal. No restore-from-trash this milestone — see README "Delete / Archive / Pause / Cancel". */
export function softDeleteContentPlan(
  plan: ContentPlan,
  deps: MutationDependencies = {},
): ContentPlan {
  assertNotDeleted(plan.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...plan, deletedAt: clock.now(), updatedAt: clock.now() });
}
