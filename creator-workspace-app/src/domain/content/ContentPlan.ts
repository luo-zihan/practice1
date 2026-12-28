import type { CreatorAccountId, CreatorProfileId } from '../creator/ids';
import type { TopicId } from '../discovery/ids';
import type { ContentType } from './ContentType';
import type { ContentPlanId, ContentSeriesId } from './ids';

/**
 * P5.3 only validated the enum shape and defaulted new plans to `PLANNING` — the full transition
 * graph, guard precedence, and `PUBLISHED`/`REVIEWED` preconditions are now built in `lifecycle.ts`
 * (P5.4). `lifecycleStage` must still never be assigned directly by `mutations.ts` — the only
 * legal way to change it is `transitionContentLifecycle()`. See `README.md` "Lifecycle vs. Record
 * Status" and `lifecycle.ts`.
 */
export const CONTENT_LIFECYCLE_STAGES = [
  'IDEA',
  'PLANNING',
  'SCRIPTING',
  'READY_TO_SHOOT',
  'SHOOTING',
  'READY_TO_EDIT',
  'EDITING',
  'READY_TO_PUBLISH',
  'PUBLISHED',
  'REVIEWED',
] as const;

export type ContentLifecycleStage = (typeof CONTENT_LIFECYCLE_STAGES)[number];

export function isContentLifecycleStage(value: string): value is ContentLifecycleStage {
  return (CONTENT_LIFECYCLE_STAGES as readonly string[]).includes(value);
}

/**
 * Deliberately separate from `ContentLifecycleStage` — "where is this in production" and
 * "is this plan operationally active right now" are two independent questions.
 * `lifecycleStage: 'SCRIPTING'` + `recordStatus: 'PAUSED'` is a completely ordinary, valid
 * combination. See `README.md` "Lifecycle vs. Record Status".
 */
export const CONTENT_RECORD_STATUSES = ['ACTIVE', 'PAUSED', 'CANCELLED', 'ARCHIVED'] as const;

export type ContentRecordStatus = (typeof CONTENT_RECORD_STATUSES)[number];

/**
 * One piece of content planned for production and publication — the future aggregate root for
 * the main content-production workflow (`Script`, `ShotList`, `Task`, `PlatformVersion` will all
 * reference a `ContentPlan`, none of them built yet). Deliberately holds **no child
 * collections** (`scripts: []`, `tasks: []`, ...) — see `README.md` "No Child Collections".
 *
 * Not an `Idea`, a `Topic`, a `Script`, a `Task`, a `PlatformVersion`, or a `PublicationRecord` —
 * see `README.md` "ContentPlan".
 */
export interface ContentPlan {
  readonly id: ContentPlanId;
  /** Required and immutable — unlike `Idea`/`Topic`, a ContentPlan must know its account from creation (production/publishing/metrics all need it). See README "CreatorAccount Ownership". */
  readonly creatorProfileId: CreatorProfileId;
  readonly creatorAccountId: CreatorAccountId;
  /** `null` allowed — a plan need not belong to a series. Structural reference only (branded id); domain cannot confirm the series exists or isn't archived — see README "Series Relationship". */
  readonly seriesId: ContentSeriesId | null;
  /** `null` allowed. A Topic is never owned by a ContentPlan — the same Topic may be referenced by multiple plans, and this reference never mutates the Topic. See README "Topic Relationship". */
  readonly topicId: TopicId | null;
  /** A working title — not final platform copy/caption. See README "Title". */
  readonly title: string;
  readonly contentType: ContentType;
  /** Whole-content-level target time, `null` if unset. Distinct from any future Task/ScheduleItem/PlatformVersion/PublicationRecord timestamp. Never auto-transitions lifecycle on its own when passed — see README "plannedPublishAt". */
  readonly plannedPublishAt: string | null;
  readonly lifecycleStage: ContentLifecycleStage;
  readonly recordStatus: ContentRecordStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
  readonly deletedAt: string | null;
}
