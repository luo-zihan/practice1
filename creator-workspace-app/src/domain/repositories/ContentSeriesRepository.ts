import type { ContentSeries, ContentSeriesStatus } from '@/domain/content/ContentSeries';
import type { ContentSeriesId } from '@/domain/content/ids';
import type { CreatorAccountId } from '@/domain/creator/ids';
import type { GetByIdOptions } from './CreatorProfileRepository';
import { validatePagination, type PaginationInput } from './query';

export type ContentSeriesSort = 'UPDATED_DESC' | 'UPDATED_ASC' | 'CREATED_DESC' | 'CREATED_ASC';

export interface ContentSeriesListQuery extends PaginationInput {
  readonly status?: ContentSeriesStatus;
  readonly includeDeleted?: boolean;
  readonly sort?: ContentSeriesSort;
}

export function validateContentSeriesListQuery(query: ContentSeriesListQuery = {}) {
  return validatePagination(query);
}

/**
 * Persistence contract for `ContentSeries` (P5.3). See `CreatorProfileRepository.ts` for shared
 * conventions. Never loads its `ContentPlan` children — see `domain/content/README.md` §8
 * "Aggregate": `ContentSeries` and `ContentPlan` are separate aggregate roots, loaded separately.
 */
export interface ContentSeriesRepository {
  getById(id: ContentSeriesId, options?: GetByIdOptions): ContentSeries | null;
  listByAccount(
    accountId: CreatorAccountId,
    query?: ContentSeriesListQuery,
  ): readonly ContentSeries[];
  insert(series: ContentSeries): void;
  update(series: ContentSeries): boolean;
}
