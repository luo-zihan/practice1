import type { CreatorAccount } from '@/domain/creator/CreatorAccount';
import type { CreatorAccountId, CreatorProfileId } from '@/domain/creator/ids';
import type { GetByIdOptions } from './CreatorProfileRepository';
import { validatePagination, type PaginationInput } from './query';

export type CreatorAccountSort = 'UPDATED_DESC' | 'UPDATED_ASC' | 'CREATED_DESC' | 'CREATED_ASC';

export interface CreatorAccountListQuery extends PaginationInput {
  readonly includeDeleted?: boolean;
  readonly sort?: CreatorAccountSort;
}

/** Shared by the Fake and SQLite implementations so query validation never drifts between them. */
export function validateCreatorAccountListQuery(query: CreatorAccountListQuery = {}) {
  return validatePagination(query);
}

/** Persistence contract for `CreatorAccount` (P5.1). See `CreatorProfileRepository.ts` for the shared conventions (sync API, insert/update semantics, soft-delete default). */
export interface CreatorAccountRepository {
  getById(id: CreatorAccountId, options?: GetByIdOptions): CreatorAccount | null;
  /** Default `deleted_at IS NULL` — callers never need to remember that filter themselves. Archived/paused accounts ARE included by default (see `../README.md` "Archived Is Not Deleted"); narrow with `includeDeleted`/future status filters if needed. */
  listByProfile(
    profileId: CreatorProfileId,
    query?: CreatorAccountListQuery,
  ): readonly CreatorAccount[];
  insert(account: CreatorAccount): void;
  update(account: CreatorAccount): boolean;
  existsById(id: CreatorAccountId): boolean;
}
