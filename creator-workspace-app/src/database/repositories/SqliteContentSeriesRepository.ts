import { and, eq, isNull } from 'drizzle-orm';
import {
  validateContentSeriesListQuery,
  type ContentSeriesListQuery,
  type ContentSeriesRepository,
} from '@/domain/repositories/ContentSeriesRepository';
import type { GetByIdOptions } from '@/domain/repositories/CreatorProfileRepository';
import type { ContentSeries } from '@/domain/content/ContentSeries';
import type { ContentSeriesId } from '@/domain/content/ids';
import type { CreatorAccountId } from '@/domain/creator/ids';
import { fromContentSeriesRow, toContentSeriesRow } from '../mappers/contentMapper';
import type { AppDrizzleClient } from '../drizzleClient';
import { contentSeries } from '../schema/contentSchema';
import { wrapReadError, wrapWriteError } from './repositoryErrors';
import { updatedCreatedOrderBy } from './sortHelpers';

/** SQLite implementation of `ContentSeriesRepository` (P5.6). See `SqliteCreatorProfileRepository.ts` for shared conventions. Never loads `ContentPlan` children (see interface doc comment). */
export function createSqliteContentSeriesRepository(
  drizzleClient: AppDrizzleClient,
): ContentSeriesRepository {
  return {
    getById(id: ContentSeriesId, options: GetByIdOptions = {}): ContentSeries | null {
      try {
        const row = drizzleClient
          .select()
          .from(contentSeries)
          .where(eq(contentSeries.id, id))
          .get();
        if (!row) return null;
        if (row.deletedAt !== null && !options.includeDeleted) return null;
        return fromContentSeriesRow(row);
      } catch (cause) {
        throw wrapReadError(cause);
      }
    },

    listByAccount(
      accountId: CreatorAccountId,
      query: ContentSeriesListQuery = {},
    ): readonly ContentSeries[] {
      const { limit, offset } = validateContentSeriesListQuery(query);
      try {
        const conditions = [eq(contentSeries.creatorAccountId, accountId)];
        if (query.status) conditions.push(eq(contentSeries.status, query.status));
        if (!query.includeDeleted) conditions.push(isNull(contentSeries.deletedAt));

        const rows = drizzleClient
          .select()
          .from(contentSeries)
          .where(and(...conditions))
          .orderBy(
            updatedCreatedOrderBy(query.sort, contentSeries.updatedAt, contentSeries.createdAt),
          )
          .limit(limit)
          .offset(offset)
          .all();
        return rows.map(fromContentSeriesRow);
      } catch (cause) {
        throw wrapReadError(cause);
      }
    },

    insert(series: ContentSeries): void {
      try {
        drizzleClient.insert(contentSeries).values(toContentSeriesRow(series)).run();
      } catch (cause) {
        throw wrapWriteError(cause);
      }
    },

    update(series: ContentSeries): boolean {
      try {
        const result = drizzleClient
          .update(contentSeries)
          .set(toContentSeriesRow(series))
          .where(and(eq(contentSeries.id, series.id), isNull(contentSeries.deletedAt)))
          .run();
        return result.changes > 0;
      } catch (cause) {
        throw wrapWriteError(cause);
      }
    },
  };
}
