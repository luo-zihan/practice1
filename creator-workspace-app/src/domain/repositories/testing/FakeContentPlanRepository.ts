import type { ContentPlan } from '@/domain/content/ContentPlan';
import type { ContentPlanId, ContentSeriesId } from '@/domain/content/ids';
import type { CreatorAccountId } from '@/domain/creator/ids';
import type { TopicId } from '@/domain/discovery/ids';
import {
  validateContentPlanListQuery,
  type ContentPlanListQuery,
  type ContentPlanRepository,
  type ContentPlanSort,
} from '../ContentPlanRepository';
import type { GetByIdOptions } from '../CreatorProfileRepository';
import { applyPagination, InMemoryStore } from './inMemoryStore';

/** Mirrors `database/repositories/SqliteContentPlanRepository.ts`'s `contentPlanOrderBy()` — `plannedPublishAt: null` always sorts last, in both directions. */
function sortPlans(
  items: readonly ContentPlan[],
  sort: ContentPlanSort | undefined,
): ContentPlan[] {
  const copy = [...items];
  switch (sort ?? 'UPDATED_DESC') {
    case 'CREATED_DESC':
      return copy.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    case 'CREATED_ASC':
      return copy.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    case 'PLANNED_PUBLISH_ASC':
      return copy.sort((a, b) => comparePlannedPublish(a, b, 1));
    case 'PLANNED_PUBLISH_DESC':
      return copy.sort((a, b) => comparePlannedPublish(a, b, -1));
    case 'UPDATED_ASC':
      return copy.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
    case 'UPDATED_DESC':
    default:
      return copy.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
}

function comparePlannedPublish(a: ContentPlan, b: ContentPlan, direction: 1 | -1): number {
  if (a.plannedPublishAt === null && b.plannedPublishAt === null) return 0;
  if (a.plannedPublishAt === null) return 1;
  if (b.plannedPublishAt === null) return -1;
  return direction * a.plannedPublishAt.localeCompare(b.plannedPublishAt);
}

function matchesFilters(plan: ContentPlan, query: ContentPlanListQuery): boolean {
  if (query.recordStatus && plan.recordStatus !== query.recordStatus) return false;
  if (query.lifecycleStage && plan.lifecycleStage !== query.lifecycleStage) return false;
  if (query.contentType && plan.contentType !== query.contentType) return false;
  if (
    query.plannedPublishFrom &&
    (!plan.plannedPublishAt || plan.plannedPublishAt < query.plannedPublishFrom)
  ) {
    return false;
  }
  if (
    query.plannedPublishTo &&
    (!plan.plannedPublishAt || plan.plannedPublishAt > query.plannedPublishTo)
  ) {
    return false;
  }
  if (!query.includeDeleted && plan.deletedAt !== null) return false;
  return true;
}

/** Fake (predictable in-memory behavior — see ../README.md "Testing"). Never holds production data. */
export class FakeContentPlanRepository implements ContentPlanRepository {
  private readonly store = new InMemoryStore<ContentPlanId, ContentPlan>();

  private listWhere(
    predicate: (plan: ContentPlan) => boolean,
    query: ContentPlanListQuery,
  ): readonly ContentPlan[] {
    const { limit, offset } = validateContentPlanListQuery(query);
    const filtered = this.store
      .values()
      .filter(predicate)
      .filter((p) => matchesFilters(p, query));
    return applyPagination(sortPlans(filtered, query.sort), limit, offset);
  }

  getById(id: ContentPlanId, options: GetByIdOptions = {}): ContentPlan | null {
    const row = this.store.getById(id);
    if (!row) return null;
    if (row.deletedAt !== null && !options.includeDeleted) return null;
    return row;
  }

  listByAccount(
    accountId: CreatorAccountId,
    query: ContentPlanListQuery = {},
  ): readonly ContentPlan[] {
    return this.listWhere((p) => p.creatorAccountId === accountId, query);
  }

  listBySeries(
    seriesId: ContentSeriesId,
    query: ContentPlanListQuery = {},
  ): readonly ContentPlan[] {
    return this.listWhere((p) => p.seriesId === seriesId, query);
  }

  listByTopic(topicId: TopicId, query: ContentPlanListQuery = {}): readonly ContentPlan[] {
    return this.listWhere((p) => p.topicId === topicId, query);
  }

  listPlannedBetween(
    accountId: CreatorAccountId,
    from: string,
    to: string,
    query: Omit<ContentPlanListQuery, 'plannedPublishFrom' | 'plannedPublishTo'> = {},
  ): readonly ContentPlan[] {
    return this.listByAccount(accountId, {
      ...query,
      plannedPublishFrom: from,
      plannedPublishTo: to,
    });
  }

  insert(plan: ContentPlan): void {
    this.store.insert(plan);
  }

  update(plan: ContentPlan): boolean {
    return this.store.update(plan);
  }

  existsById(id: ContentPlanId): boolean {
    return this.store.getById(id) !== undefined;
  }
}
