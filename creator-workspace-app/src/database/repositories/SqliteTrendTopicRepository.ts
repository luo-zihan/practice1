import { and, asc, desc, eq, gt, gte, isNull, or, type SQL } from 'drizzle-orm';
import {
  validateListRecentTrendTopicsQuery,
  validateTrendTopicListQuery,
  type ListRecentTrendTopicsQuery,
  type TrendTopicListQuery,
  type TrendTopicRepository,
  type TrendTopicSort,
} from '@/domain/repositories/TrendTopicRepository';
import type { GetByIdOptions } from '@/domain/repositories/CreatorProfileRepository';
import type { TrendTopic } from '@/domain/discovery/TrendTopic';
import type { TrendTopicId } from '@/domain/discovery/ids';
import type { CreatorAccountId, CreatorProfileId } from '@/domain/creator/ids';
import { fromTrendTopicRow, toTrendTopicRow } from '../mappers/discoveryMapper';
import type { AppDrizzleClient } from '../drizzleClient';
import { trendTopics } from '../schema/discoverySchema';
import { wrapReadError, wrapWriteError } from './repositoryErrors';

/** `TrendTopicSort` has an `OBSERVED_*` pair on top of the usual `UPDATED_*` pair, so it needs its own mapping rather than `sortHelpers.ts`'s shared `updatedCreatedOrderBy()`. */
function trendTopicOrderBy(sort: TrendTopicSort | undefined): SQL {
  switch (sort ?? 'OBSERVED_DESC') {
    case 'OBSERVED_ASC':
      return asc(trendTopics.observedAt);
    case 'UPDATED_DESC':
      return desc(trendTopics.updatedAt);
    case 'UPDATED_ASC':
      return asc(trendTopics.updatedAt);
    case 'OBSERVED_DESC':
    default:
      return desc(trendTopics.observedAt);
  }
}

function buildFilters(query: TrendTopicListQuery, scopeFilter: SQL): SQL[] {
  const conditions: SQL[] = [scopeFilter];
  if (query.status) conditions.push(eq(trendTopics.status, query.status));
  if (!query.includeDeleted) conditions.push(isNull(trendTopics.deletedAt));
  return conditions;
}

/** SQLite implementation of `TrendTopicRepository` (P5.6). See `SqliteCreatorProfileRepository.ts` for shared conventions. */
export function createSqliteTrendTopicRepository(
  drizzleClient: AppDrizzleClient,
): TrendTopicRepository {
  return {
    getById(id: TrendTopicId, options: GetByIdOptions = {}): TrendTopic | null {
      try {
        const row = drizzleClient.select().from(trendTopics).where(eq(trendTopics.id, id)).get();
        if (!row) return null;
        if (row.deletedAt !== null && !options.includeDeleted) return null;
        return fromTrendTopicRow(row);
      } catch (cause) {
        throw wrapReadError(cause);
      }
    },

    listByProfile(
      profileId: CreatorProfileId,
      query: TrendTopicListQuery = {},
    ): readonly TrendTopic[] {
      const { limit, offset } = validateTrendTopicListQuery(query);
      try {
        const scopeConditions = [eq(trendTopics.creatorProfileId, profileId)];
        if (query.creatorAccountId && query.includeUnassigned) {
          scopeConditions.push(
            or(
              eq(trendTopics.creatorAccountId, query.creatorAccountId),
              isNull(trendTopics.creatorAccountId),
            )!,
          );
        } else if (query.creatorAccountId) {
          scopeConditions.push(eq(trendTopics.creatorAccountId, query.creatorAccountId));
        } else if (query.includeUnassigned) {
          scopeConditions.push(isNull(trendTopics.creatorAccountId));
        }

        const conditions = buildFilters(query, and(...scopeConditions)!);
        const rows = drizzleClient
          .select()
          .from(trendTopics)
          .where(and(...conditions))
          .orderBy(trendTopicOrderBy(query.sort))
          .limit(limit)
          .offset(offset)
          .all();
        return rows.map(fromTrendTopicRow);
      } catch (cause) {
        throw wrapReadError(cause);
      }
    },

    listByAccount(
      accountId: CreatorAccountId,
      query: TrendTopicListQuery = {},
    ): readonly TrendTopic[] {
      const { limit, offset } = validateTrendTopicListQuery(query);
      try {
        const conditions = buildFilters(query, eq(trendTopics.creatorAccountId, accountId));
        const rows = drizzleClient
          .select()
          .from(trendTopics)
          .where(and(...conditions))
          .orderBy(trendTopicOrderBy(query.sort))
          .limit(limit)
          .offset(offset)
          .all();
        return rows.map(fromTrendTopicRow);
      } catch (cause) {
        throw wrapReadError(cause);
      }
    },

    listRecent(
      profileId: CreatorProfileId,
      query: ListRecentTrendTopicsQuery = {},
    ): readonly TrendTopic[] {
      const { limit, offset } = validateListRecentTrendTopicsQuery(query);
      try {
        const conditions: SQL[] = [eq(trendTopics.creatorProfileId, profileId)];
        if (!query.includeDeleted) conditions.push(isNull(trendTopics.deletedAt));
        if (query.observedAfter) conditions.push(gte(trendTopics.observedAt, query.observedAfter));
        if (query.notExpiredAt) {
          // Query-time-only filter — never persisted, see ListRecentTrendTopicsQuery's doc comment.
          conditions.push(
            or(isNull(trendTopics.expiresAt), gt(trendTopics.expiresAt, new Date().toISOString()))!,
          );
        }

        const rows = drizzleClient
          .select()
          .from(trendTopics)
          .where(and(...conditions))
          .orderBy(desc(trendTopics.observedAt))
          .limit(limit)
          .offset(offset)
          .all();
        return rows.map(fromTrendTopicRow);
      } catch (cause) {
        throw wrapReadError(cause);
      }
    },

    insert(trend: TrendTopic): void {
      try {
        drizzleClient.insert(trendTopics).values(toTrendTopicRow(trend)).run();
      } catch (cause) {
        throw wrapWriteError(cause);
      }
    },

    update(trend: TrendTopic): boolean {
      try {
        const result = drizzleClient
          .update(trendTopics)
          .set(toTrendTopicRow(trend))
          .where(and(eq(trendTopics.id, trend.id), isNull(trendTopics.deletedAt)))
          .run();
        return result.changes > 0;
      } catch (cause) {
        throw wrapWriteError(cause);
      }
    },
  };
}
