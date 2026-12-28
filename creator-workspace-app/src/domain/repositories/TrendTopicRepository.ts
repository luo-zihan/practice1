import type { TrendTopic, TrendTopicStatus } from '@/domain/discovery/TrendTopic';
import type { TrendTopicId } from '@/domain/discovery/ids';
import type { CreatorAccountId, CreatorProfileId } from '@/domain/creator/ids';
import type { GetByIdOptions } from './CreatorProfileRepository';
import { validatePagination, type PaginationInput } from './query';

export type TrendTopicSort = 'OBSERVED_DESC' | 'OBSERVED_ASC' | 'UPDATED_DESC' | 'UPDATED_ASC';

export interface TrendTopicListQuery extends PaginationInput {
  readonly status?: TrendTopicStatus;
  readonly creatorAccountId?: CreatorAccountId;
  readonly includeUnassigned?: boolean;
  readonly includeDeleted?: boolean;
  readonly sort?: TrendTopicSort;
}

export function validateTrendTopicListQuery(query: TrendTopicListQuery = {}) {
  return validatePagination(query);
}

export interface ListRecentTrendTopicsQuery extends PaginationInput {
  /** Only trends observed at or after this timestamp. */
  readonly observedAfter?: string;
  /**
   * Only trends with `expiresAt === null || expiresAt > <clock's now>` — a query-time filter,
   * never persisted. Expiration stays derived (see `domain/discovery/TrendTopic.ts`'s
   * `isTrendTopicExpired()`) — this flag does not create a second, driftable "is expired" source
   * of truth, it just adds a `WHERE` clause. See P5.6 spec §9.
   */
  readonly notExpiredAt?: boolean;
  readonly includeDeleted?: boolean;
}

export function validateListRecentTrendTopicsQuery(query: ListRecentTrendTopicsQuery = {}) {
  return validatePagination(query);
}

/** Persistence contract for `TrendTopic` (P5.2). See `CreatorProfileRepository.ts` for shared conventions. */
export interface TrendTopicRepository {
  getById(id: TrendTopicId, options?: GetByIdOptions): TrendTopic | null;
  listByProfile(profileId: CreatorProfileId, query?: TrendTopicListQuery): readonly TrendTopic[];
  listByAccount(accountId: CreatorAccountId, query?: TrendTopicListQuery): readonly TrendTopic[];
  /** Always sorted `observedAt DESC` — recency is defined by `observedAt`, never `createdAt` (see P5.6 spec §33). */
  listRecent(
    profileId: CreatorProfileId,
    query?: ListRecentTrendTopicsQuery,
  ): readonly TrendTopic[];
  insert(trend: TrendTopic): void;
  update(trend: TrendTopic): boolean;
}
