import type {
  ContentLifecycleStage,
  ContentPlan,
  ContentRecordStatus,
} from '@/domain/content/ContentPlan';
import type { ContentType } from '@/domain/content/ContentType';
import type { ContentPlanId, ContentSeriesId } from '@/domain/content/ids';
import type { CreatorAccountId } from '@/domain/creator/ids';
import type { TopicId } from '@/domain/discovery/ids';
import type { GetByIdOptions } from './CreatorProfileRepository';
import { validateOptionalDateRange, validatePagination, type PaginationInput } from './query';

/**
 * `plannedPublishAt: null` sorts LAST in both directions — a plan with no target date is never
 * more "recent"/"upcoming" than one that has a date, regardless of sort direction. Implemented as
 * a primary `IS NULL` sort key ahead of the value itself; see `../README.md` "Null
 * plannedPublishAt Ordering" and the SQLite implementation's doc comment on the same rule.
 */
export type ContentPlanSort =
  | 'UPDATED_DESC'
  | 'UPDATED_ASC'
  | 'CREATED_DESC'
  | 'CREATED_ASC'
  | 'PLANNED_PUBLISH_ASC'
  | 'PLANNED_PUBLISH_DESC';

export interface ContentPlanListQuery extends PaginationInput {
  readonly recordStatus?: ContentRecordStatus;
  readonly lifecycleStage?: ContentLifecycleStage;
  readonly contentType?: ContentType;
  readonly plannedPublishFrom?: string;
  readonly plannedPublishTo?: string;
  readonly includeDeleted?: boolean;
  readonly sort?: ContentPlanSort;
}

export function validateContentPlanListQuery(query: ContentPlanListQuery = {}) {
  validateOptionalDateRange(query.plannedPublishFrom, query.plannedPublishTo);
  return validatePagination(query);
}

/**
 * Persistence contract for `ContentPlan` (P5.3/P5.4) — the busiest repository this milestone.
 * Deliberately has NO `findAll()` — every list method takes a scope (account/series/topic) and a
 * bounded query, never an unbounded full-table read (see `../README.md` "Pagination / List
 * Queries").
 */
export interface ContentPlanRepository {
  getById(id: ContentPlanId, options?: GetByIdOptions): ContentPlan | null;
  listByAccount(accountId: CreatorAccountId, query?: ContentPlanListQuery): readonly ContentPlan[];
  listBySeries(seriesId: ContentSeriesId, query?: ContentPlanListQuery): readonly ContentPlan[];
  listByTopic(topicId: TopicId, query?: ContentPlanListQuery): readonly ContentPlan[];
  /**
   * Convenience wrapper over `listByAccount()` with `plannedPublishFrom`/`plannedPublishTo` fixed
   * to `[from, to]` — for a future calendar view. Semantics are scoped to `plannedPublishAt`
   * only; this is NOT a `Task.dueAt`/`ScheduleItem` query (neither exists yet) and does not
   * introduce a "Calendar" domain concept — see P5.6 spec §34.
   */
  listPlannedBetween(
    accountId: CreatorAccountId,
    from: string,
    to: string,
    query?: Omit<ContentPlanListQuery, 'plannedPublishFrom' | 'plannedPublishTo'>,
  ): readonly ContentPlan[];
  insert(plan: ContentPlan): void;
  update(plan: ContentPlan): boolean;
  existsById(id: ContentPlanId): boolean;
}
