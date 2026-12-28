import { and, eq, isNull, or, type SQL } from 'drizzle-orm';
import {
  validateTopicListQuery,
  type TopicListQuery,
  type TopicRepository,
} from '@/domain/repositories/TopicRepository';
import type { GetByIdOptions } from '@/domain/repositories/CreatorProfileRepository';
import type { Topic } from '@/domain/discovery/Topic';
import type { TopicId } from '@/domain/discovery/ids';
import type { CreatorAccountId, CreatorProfileId } from '@/domain/creator/ids';
import { fromTopicRow, toTopicRow } from '../mappers/discoveryMapper';
import type { AppDrizzleClient } from '../drizzleClient';
import { topics } from '../schema/discoverySchema';
import { wrapReadError, wrapWriteError } from './repositoryErrors';
import { updatedCreatedOrderBy } from './sortHelpers';

/** See `SqliteIdeaRepository.ts`'s `buildFilters()` — identical reasoning for Topic. */
function buildFilters(query: TopicListQuery, accountFilter: SQL): SQL[] {
  const conditions: SQL[] = [accountFilter];
  if (query.status) conditions.push(eq(topics.status, query.status));
  if (!query.includeDeleted) conditions.push(isNull(topics.deletedAt));
  return conditions;
}

/** SQLite implementation of `TopicRepository` (P5.6). See `SqliteCreatorProfileRepository.ts` for shared conventions. */
export function createSqliteTopicRepository(drizzleClient: AppDrizzleClient): TopicRepository {
  return {
    getById(id: TopicId, options: GetByIdOptions = {}): Topic | null {
      try {
        const row = drizzleClient.select().from(topics).where(eq(topics.id, id)).get();
        if (!row) return null;
        if (row.deletedAt !== null && !options.includeDeleted) return null;
        return fromTopicRow(row);
      } catch (cause) {
        throw wrapReadError(cause);
      }
    },

    listByProfile(profileId: CreatorProfileId, query: TopicListQuery = {}): readonly Topic[] {
      const { limit, offset } = validateTopicListQuery(query);
      try {
        const scopeConditions = [eq(topics.creatorProfileId, profileId)];
        if (query.creatorAccountId && query.includeUnassigned) {
          scopeConditions.push(
            or(
              eq(topics.creatorAccountId, query.creatorAccountId),
              isNull(topics.creatorAccountId),
            )!,
          );
        } else if (query.creatorAccountId) {
          scopeConditions.push(eq(topics.creatorAccountId, query.creatorAccountId));
        } else if (query.includeUnassigned) {
          scopeConditions.push(isNull(topics.creatorAccountId));
        }

        const conditions = buildFilters(query, and(...scopeConditions)!);
        const rows = drizzleClient
          .select()
          .from(topics)
          .where(and(...conditions))
          .orderBy(updatedCreatedOrderBy(query.sort, topics.updatedAt, topics.createdAt))
          .limit(limit)
          .offset(offset)
          .all();
        return rows.map(fromTopicRow);
      } catch (cause) {
        throw wrapReadError(cause);
      }
    },

    listByAccount(accountId: CreatorAccountId, query: TopicListQuery = {}): readonly Topic[] {
      const { limit, offset } = validateTopicListQuery(query);
      try {
        const conditions = buildFilters(query, eq(topics.creatorAccountId, accountId));
        const rows = drizzleClient
          .select()
          .from(topics)
          .where(and(...conditions))
          .orderBy(updatedCreatedOrderBy(query.sort, topics.updatedAt, topics.createdAt))
          .limit(limit)
          .offset(offset)
          .all();
        return rows.map(fromTopicRow);
      } catch (cause) {
        throw wrapReadError(cause);
      }
    },

    insert(topic: Topic): void {
      try {
        drizzleClient.insert(topics).values(toTopicRow(topic)).run();
      } catch (cause) {
        throw wrapWriteError(cause);
      }
    },

    update(topic: Topic): boolean {
      try {
        const result = drizzleClient
          .update(topics)
          .set(toTopicRow(topic))
          .where(and(eq(topics.id, topic.id), isNull(topics.deletedAt)))
          .run();
        return result.changes > 0;
      } catch (cause) {
        throw wrapWriteError(cause);
      }
    },
  };
}
