import { and, eq, isNull } from 'drizzle-orm';
import {
  validateCreatorAccountListQuery,
  type CreatorAccountListQuery,
  type CreatorAccountRepository,
} from '@/domain/repositories/CreatorAccountRepository';
import type { GetByIdOptions } from '@/domain/repositories/CreatorProfileRepository';
import type { CreatorAccount } from '@/domain/creator/CreatorAccount';
import type { CreatorAccountId, CreatorProfileId } from '@/domain/creator/ids';
import { fromCreatorAccountRow, toCreatorAccountRow } from '../mappers/creatorMapper';
import type { AppDrizzleClient } from '../drizzleClient';
import { creatorAccounts } from '../schema/creatorSchema';
import { wrapReadError, wrapWriteError } from './repositoryErrors';
import { updatedCreatedOrderBy } from './sortHelpers';

/** SQLite implementation of `CreatorAccountRepository` (P5.6). See `SqliteCreatorProfileRepository.ts` for the shared conventions this follows. */
export function createSqliteCreatorAccountRepository(
  drizzleClient: AppDrizzleClient,
): CreatorAccountRepository {
  return {
    getById(id: CreatorAccountId, options: GetByIdOptions = {}): CreatorAccount | null {
      try {
        const row = drizzleClient
          .select()
          .from(creatorAccounts)
          .where(eq(creatorAccounts.id, id))
          .get();
        if (!row) return null;
        if (row.deletedAt !== null && !options.includeDeleted) return null;
        return fromCreatorAccountRow(row);
      } catch (cause) {
        throw wrapReadError(cause);
      }
    },

    listByProfile(
      profileId: CreatorProfileId,
      query: CreatorAccountListQuery = {},
    ): readonly CreatorAccount[] {
      const { limit, offset } = validateCreatorAccountListQuery(query);
      try {
        const conditions = [eq(creatorAccounts.creatorProfileId, profileId)];
        if (!query.includeDeleted) conditions.push(isNull(creatorAccounts.deletedAt));

        const rows = drizzleClient
          .select()
          .from(creatorAccounts)
          .where(and(...conditions))
          .orderBy(
            updatedCreatedOrderBy(query.sort, creatorAccounts.updatedAt, creatorAccounts.createdAt),
          )
          .limit(limit)
          .offset(offset)
          .all();
        return rows.map(fromCreatorAccountRow);
      } catch (cause) {
        throw wrapReadError(cause);
      }
    },

    insert(account: CreatorAccount): void {
      try {
        drizzleClient.insert(creatorAccounts).values(toCreatorAccountRow(account)).run();
      } catch (cause) {
        throw wrapWriteError(cause);
      }
    },

    update(account: CreatorAccount): boolean {
      try {
        const result = drizzleClient
          .update(creatorAccounts)
          .set(toCreatorAccountRow(account))
          .where(and(eq(creatorAccounts.id, account.id), isNull(creatorAccounts.deletedAt)))
          .run();
        return result.changes > 0;
      } catch (cause) {
        throw wrapWriteError(cause);
      }
    },

    existsById(id: CreatorAccountId): boolean {
      try {
        const row = drizzleClient
          .select({ id: creatorAccounts.id })
          .from(creatorAccounts)
          .where(eq(creatorAccounts.id, id))
          .get();
        return row !== undefined;
      } catch (cause) {
        throw wrapReadError(cause);
      }
    },
  };
}
