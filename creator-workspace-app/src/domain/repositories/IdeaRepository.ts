import type { Idea, IdeaStatus } from '@/domain/discovery/Idea';
import type { IdeaId } from '@/domain/discovery/ids';
import type { CreatorAccountId, CreatorProfileId } from '@/domain/creator/ids';
import type { GetByIdOptions } from './CreatorProfileRepository';
import { validatePagination, type PaginationInput } from './query';

export type IdeaSort = 'UPDATED_DESC' | 'UPDATED_ASC' | 'CREATED_DESC' | 'CREATED_ASC';

/**
 * Shared by both `listByProfile()` and `listByAccount()` — `creatorAccountId`/`includeUnassigned`
 * are only meaningful for `listByProfile()` (further narrowing within a profile that may span
 * several accounts plus the cross-account inbox); `listByAccount()` ignores them since it is
 * already scoped to one account. One shared type, not two near-identical ones — see
 * `../README.md` "Query Objects".
 */
export interface IdeaListQuery extends PaginationInput {
  readonly status?: IdeaStatus;
  /** `listByProfile()` only. Narrows to ideas assigned to this specific account. */
  readonly creatorAccountId?: CreatorAccountId;
  /** `listByProfile()` only. Also include ideas with `creatorAccountId: null` (the cross-account inbox). */
  readonly includeUnassigned?: boolean;
  readonly includeDeleted?: boolean;
  readonly sort?: IdeaSort;
}

export function validateIdeaListQuery(query: IdeaListQuery = {}) {
  return validatePagination(query);
}

/** Persistence contract for `Idea` (P5.2). See `CreatorProfileRepository.ts` for shared conventions. */
export interface IdeaRepository {
  getById(id: IdeaId, options?: GetByIdOptions): Idea | null;
  listByProfile(profileId: CreatorProfileId, query?: IdeaListQuery): readonly Idea[];
  listByAccount(accountId: CreatorAccountId, query?: IdeaListQuery): readonly Idea[];
  insert(idea: Idea): void;
  update(idea: Idea): boolean;
}
