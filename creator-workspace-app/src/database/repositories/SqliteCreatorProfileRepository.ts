import { and, eq, isNull } from 'drizzle-orm';
import type {
  CreatorProfileRepository,
  GetByIdOptions,
} from '@/domain/repositories/CreatorProfileRepository';
import type { CreatorProfile } from '@/domain/creator/CreatorProfile';
import type { CreatorProfileId } from '@/domain/creator/ids';
import { fromCreatorProfileRow, toCreatorProfileRow } from '../mappers/creatorMapper';
import type { AppDrizzleClient } from '../drizzleClient';
import { creatorProfiles } from '../schema/creatorSchema';
import { wrapReadError, wrapWriteError } from './repositoryErrors';

/**
 * SQLite implementation of `CreatorProfileRepository` (P5.6). Every read maps rows through
 * `mappers/creatorMapper.ts` — never a raw cast (see `../README.md` "Mapper Use"). `insert()`
 * never uses `INSERT OR REPLACE`; a duplicate id surfaces as `CONSTRAINT_VIOLATION`. `update()`
 * only touches an existing, non-deleted row and reports whether it found one — it never inserts.
 */
export function createSqliteCreatorProfileRepository(
  drizzleClient: AppDrizzleClient,
): CreatorProfileRepository {
  return {
    getById(id: CreatorProfileId, options: GetByIdOptions = {}): CreatorProfile | null {
      try {
        const row = drizzleClient
          .select()
          .from(creatorProfiles)
          .where(eq(creatorProfiles.id, id))
          .get();
        if (!row) return null;
        if (row.deletedAt !== null && !options.includeDeleted) return null;
        return fromCreatorProfileRow(row);
      } catch (cause) {
        throw wrapReadError(cause);
      }
    },

    getActive(): readonly CreatorProfile[] {
      try {
        const rows = drizzleClient
          .select()
          .from(creatorProfiles)
          .where(and(eq(creatorProfiles.status, 'ACTIVE'), isNull(creatorProfiles.deletedAt)))
          .all();
        return rows.map(fromCreatorProfileRow);
      } catch (cause) {
        throw wrapReadError(cause);
      }
    },

    insert(profile: CreatorProfile): void {
      try {
        drizzleClient.insert(creatorProfiles).values(toCreatorProfileRow(profile)).run();
      } catch (cause) {
        throw wrapWriteError(cause);
      }
    },

    update(profile: CreatorProfile): boolean {
      try {
        const result = drizzleClient
          .update(creatorProfiles)
          .set(toCreatorProfileRow(profile))
          .where(and(eq(creatorProfiles.id, profile.id), isNull(creatorProfiles.deletedAt)))
          .run();
        return result.changes > 0;
      } catch (cause) {
        throw wrapWriteError(cause);
      }
    },
  };
}
