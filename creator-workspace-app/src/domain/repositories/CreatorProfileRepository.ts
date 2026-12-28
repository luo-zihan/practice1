import type { CreatorProfile } from '@/domain/creator/CreatorProfile';
import type { CreatorProfileId } from '@/domain/creator/ids';

export interface GetByIdOptions {
  /** Defaults to `false` — a soft-deleted row is invisible even if its id is known. See `../README.md` "Soft Delete Visibility". */
  readonly includeDeleted?: boolean;
}

/**
 * Persistence contract for `CreatorProfile` (P5.1). Deliberately does NOT reuse
 * `DatabaseMetadataRepository`'s `upsertCanonical()` naming/shape — a `CreatorProfile` is an
 * ordinary mutable aggregate root that may exist as multiple rows, not the single canonical
 * `database_metadata` singleton (see P5.6 spec §5 and `../README.md` "Save Semantics"). Uses
 * plain `insert()`/`update()` instead, same as every other business repository this milestone.
 *
 * Sync, not `Promise`-returning — matches `DatabaseMetadataRepository` and the underlying
 * expo-sqlite driver's synchronous API (see `../README.md` "Sync, Not Async").
 */
export interface CreatorProfileRepository {
  /** `null` if not found, or found but soft-deleted and `options.includeDeleted` is not `true`. */
  getById(id: CreatorProfileId, options?: GetByIdOptions): CreatorProfile | null;
  /** Non-deleted, `status: 'ACTIVE'` profiles. Never assumes a single-profile product — see P5.6 spec §5. */
  getActive(): readonly CreatorProfile[];
  /** Throws a typed persistence error (never silently overwrites) if `profile.id` already exists. */
  insert(profile: CreatorProfile): void;
  /** `true` if a matching, non-deleted row was updated; `false` if no such row exists. Never inserts. */
  update(profile: CreatorProfile): boolean;
}
