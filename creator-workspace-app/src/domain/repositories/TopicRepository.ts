import type { Topic, TopicStatus } from '@/domain/discovery/Topic';
import type { TopicId } from '@/domain/discovery/ids';
import type { CreatorAccountId, CreatorProfileId } from '@/domain/creator/ids';
import type { GetByIdOptions } from './CreatorProfileRepository';
import { validatePagination, type PaginationInput } from './query';

export type TopicSort = 'UPDATED_DESC' | 'UPDATED_ASC' | 'CREATED_DESC' | 'CREATED_ASC';

/** See `IdeaRepository.ts`'s `IdeaListQuery` doc comment — identical shape/reasoning for Topic. */
export interface TopicListQuery extends PaginationInput {
  readonly status?: TopicStatus;
  readonly creatorAccountId?: CreatorAccountId;
  readonly includeUnassigned?: boolean;
  readonly includeDeleted?: boolean;
  readonly sort?: TopicSort;
}

export function validateTopicListQuery(query: TopicListQuery = {}) {
  return validatePagination(query);
}

/** Persistence contract for `Topic` (P5.2). See `CreatorProfileRepository.ts` for shared conventions. */
export interface TopicRepository {
  getById(id: TopicId, options?: GetByIdOptions): Topic | null;
  listByProfile(profileId: CreatorProfileId, query?: TopicListQuery): readonly Topic[];
  listByAccount(accountId: CreatorAccountId, query?: TopicListQuery): readonly Topic[];
  insert(topic: Topic): void;
  update(topic: Topic): boolean;
}
