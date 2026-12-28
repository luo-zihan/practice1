import { and, asc, desc, eq, isNull, lte, sql, type SQL } from 'drizzle-orm';
import {
  validateContentPlanListQuery,
  type ContentPlanListQuery,
  type ContentPlanRepository,
  type ContentPlanSort,
} from '@/domain/repositories/ContentPlanRepository';
import type { GetByIdOptions } from '@/domain/repositories/CreatorProfileRepository';
import type { ContentPlan } from '@/domain/content/ContentPlan';
import type { ContentPlanId, ContentSeriesId } from '@/domain/content/ids';
import type { CreatorAccountId } from '@/domain/creator/ids';
import type { TopicId } from '@/domain/discovery/ids';
import { fromContentPlanRow, toContentPlanRow } from '../mappers/contentMapper';
import type { AppDrizzleClient } from '../drizzleClient';
import { contentPlans } from '../schema/contentSchema';
import { wrapReadError, wrapWriteError } from './repositoryErrors';

/**
 * `plannedPublishAt: null` always sorts LAST, in both ASC and DESC — implemented as a primary
 * `(planned_publish_at IS NULL)` sort key (0/1 in SQLite, so non-null rows sort first without a
 * direction flip) ahead of the value itself. See `ContentPlanRepository.ts`'s `ContentPlanSort`
 * doc comment.
 */
function contentPlanOrderBy(sort: ContentPlanSort | undefined): SQL[] {
  switch (sort) {
    case 'CREATED_DESC':
      return [desc(contentPlans.createdAt)];
    case 'CREATED_ASC':
      return [asc(contentPlans.createdAt)];
    case 'PLANNED_PUBLISH_ASC':
      return [sql`${contentPlans.plannedPublishAt} IS NULL`, asc(contentPlans.plannedPublishAt)];
    case 'PLANNED_PUBLISH_DESC':
      return [sql`${contentPlans.plannedPublishAt} IS NULL`, desc(contentPlans.plannedPublishAt)];
    case 'UPDATED_ASC':
      return [asc(contentPlans.updatedAt)];
    case 'UPDATED_DESC':
    default:
      return [desc(contentPlans.updatedAt)];
  }
}

function buildFilters(query: ContentPlanListQuery, scopeFilter: SQL): SQL[] {
  const conditions: SQL[] = [scopeFilter];
  if (query.recordStatus) conditions.push(eq(contentPlans.recordStatus, query.recordStatus));
  if (query.lifecycleStage) conditions.push(eq(contentPlans.lifecycleStage, query.lifecycleStage));
  if (query.contentType) conditions.push(eq(contentPlans.contentType, query.contentType));
  if (query.plannedPublishFrom) {
    conditions.push(sql`${contentPlans.plannedPublishAt} >= ${query.plannedPublishFrom}`);
  }
  if (query.plannedPublishTo) {
    conditions.push(lte(contentPlans.plannedPublishAt, query.plannedPublishTo));
  }
  if (!query.includeDeleted) conditions.push(isNull(contentPlans.deletedAt));
  return conditions;
}

/**
 * SQLite implementation of `ContentPlanRepository` (P5.6) — see `SqliteCreatorProfileRepository.ts`
 * for shared conventions. No `findAll()`: every method takes a scope column + a bounded query.
 */
export function createSqliteContentPlanRepository(
  drizzleClient: AppDrizzleClient,
): ContentPlanRepository {
  function listByScope(scopeFilter: SQL, query: ContentPlanListQuery): readonly ContentPlan[] {
    const { limit, offset } = validateContentPlanListQuery(query);
    try {
      const rows = drizzleClient
        .select()
        .from(contentPlans)
        .where(and(...buildFilters(query, scopeFilter)))
        .orderBy(...contentPlanOrderBy(query.sort))
        .limit(limit)
        .offset(offset)
        .all();
      return rows.map(fromContentPlanRow);
    } catch (cause) {
      throw wrapReadError(cause);
    }
  }

  return {
    getById(id: ContentPlanId, options: GetByIdOptions = {}): ContentPlan | null {
      try {
        const row = drizzleClient.select().from(contentPlans).where(eq(contentPlans.id, id)).get();
        if (!row) return null;
        if (row.deletedAt !== null && !options.includeDeleted) return null;
        return fromContentPlanRow(row);
      } catch (cause) {
        throw wrapReadError(cause);
      }
    },

    listByAccount(accountId: CreatorAccountId, query: ContentPlanListQuery = {}) {
      return listByScope(eq(contentPlans.creatorAccountId, accountId), query);
    },

    listBySeries(seriesId: ContentSeriesId, query: ContentPlanListQuery = {}) {
      return listByScope(eq(contentPlans.seriesId, seriesId), query);
    },

    listByTopic(topicId: TopicId, query: ContentPlanListQuery = {}) {
      return listByScope(eq(contentPlans.topicId, topicId), query);
    },

    listPlannedBetween(
      accountId: CreatorAccountId,
      from: string,
      to: string,
      query: Omit<ContentPlanListQuery, 'plannedPublishFrom' | 'plannedPublishTo'> = {},
    ) {
      return listByScope(eq(contentPlans.creatorAccountId, accountId), {
        ...query,
        plannedPublishFrom: from,
        plannedPublishTo: to,
      });
    },

    insert(plan: ContentPlan): void {
      try {
        drizzleClient.insert(contentPlans).values(toContentPlanRow(plan)).run();
      } catch (cause) {
        throw wrapWriteError(cause);
      }
    },

    update(plan: ContentPlan): boolean {
      try {
        const result = drizzleClient
          .update(contentPlans)
          .set(toContentPlanRow(plan))
          .where(and(eq(contentPlans.id, plan.id), isNull(contentPlans.deletedAt)))
          .run();
        return result.changes > 0;
      } catch (cause) {
        throw wrapWriteError(cause);
      }
    },

    existsById(id: ContentPlanId): boolean {
      try {
        const row = drizzleClient
          .select({ id: contentPlans.id })
          .from(contentPlans)
          .where(eq(contentPlans.id, id))
          .get();
        return row !== undefined;
      } catch (cause) {
        throw wrapReadError(cause);
      }
    },
  };
}
