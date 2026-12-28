import { and, eq, isNull, or, type SQL } from 'drizzle-orm';
import {
  validateIdeaListQuery,
  type IdeaListQuery,
  type IdeaRepository,
} from '@/domain/repositories/IdeaRepository';
import type { GetByIdOptions } from '@/domain/repositories/CreatorProfileRepository';
import type { Idea } from '@/domain/discovery/Idea';
import type { IdeaId } from '@/domain/discovery/ids';
import type { CreatorAccountId, CreatorProfileId } from '@/domain/creator/ids';
import { fromIdeaRow, toIdeaRow } from '../mappers/discoveryMapper';
import type { AppDrizzleClient } from '../drizzleClient';
import { ideas } from '../schema/discoverySchema';
import { wrapReadError, wrapWriteError } from './repositoryErrors';
import { updatedCreatedOrderBy } from './sortHelpers';

/** Builds the shared WHERE conditions for both `listByProfile()`/`listByAccount()` — see `IdeaListQuery`'s doc comment on why one shared query type covers both. */
function buildFilters(query: IdeaListQuery, accountFilter: SQL): SQL[] {
  const conditions: SQL[] = [accountFilter];
  if (query.status) conditions.push(eq(ideas.status, query.status));
  if (!query.includeDeleted) conditions.push(isNull(ideas.deletedAt));
  return conditions;
}

/** SQLite implementation of `IdeaRepository` (P5.6). See `SqliteCreatorProfileRepository.ts` for shared conventions. */
export function createSqliteIdeaRepository(drizzleClient: AppDrizzleClient): IdeaRepository {
  return {
    getById(id: IdeaId, options: GetByIdOptions = {}): Idea | null {
      try {
        const row = drizzleClient.select().from(ideas).where(eq(ideas.id, id)).get();
        if (!row) return null;
        if (row.deletedAt !== null && !options.includeDeleted) return null;
        return fromIdeaRow(row);
      } catch (cause) {
        throw wrapReadError(cause);
      }
    },

    listByProfile(profileId: CreatorProfileId, query: IdeaListQuery = {}): readonly Idea[] {
      const { limit, offset } = validateIdeaListQuery(query);
      try {
        const scopeConditions = [eq(ideas.creatorProfileId, profileId)];
        if (query.creatorAccountId && query.includeUnassigned) {
          scopeConditions.push(
            or(eq(ideas.creatorAccountId, query.creatorAccountId), isNull(ideas.creatorAccountId))!,
          );
        } else if (query.creatorAccountId) {
          scopeConditions.push(eq(ideas.creatorAccountId, query.creatorAccountId));
        } else if (query.includeUnassigned) {
          scopeConditions.push(isNull(ideas.creatorAccountId));
        }

        const conditions = buildFilters(query, and(...scopeConditions)!);
        const rows = drizzleClient
          .select()
          .from(ideas)
          .where(and(...conditions))
          .orderBy(updatedCreatedOrderBy(query.sort, ideas.updatedAt, ideas.createdAt))
          .limit(limit)
          .offset(offset)
          .all();
        return rows.map(fromIdeaRow);
      } catch (cause) {
        throw wrapReadError(cause);
      }
    },

    listByAccount(accountId: CreatorAccountId, query: IdeaListQuery = {}): readonly Idea[] {
      const { limit, offset } = validateIdeaListQuery(query);
      try {
        const conditions = buildFilters(query, eq(ideas.creatorAccountId, accountId));
        const rows = drizzleClient
          .select()
          .from(ideas)
          .where(and(...conditions))
          .orderBy(updatedCreatedOrderBy(query.sort, ideas.updatedAt, ideas.createdAt))
          .limit(limit)
          .offset(offset)
          .all();
        return rows.map(fromIdeaRow);
      } catch (cause) {
        throw wrapReadError(cause);
      }
    },

    insert(idea: Idea): void {
      try {
        drizzleClient.insert(ideas).values(toIdeaRow(idea)).run();
      } catch (cause) {
        throw wrapWriteError(cause);
      }
    },

    update(idea: Idea): boolean {
      try {
        const result = drizzleClient
          .update(ideas)
          .set(toIdeaRow(idea))
          .where(and(eq(ideas.id, idea.id), isNull(ideas.deletedAt)))
          .run();
        return result.changes > 0;
      } catch (cause) {
        throw wrapWriteError(cause);
      }
    },
  };
}
