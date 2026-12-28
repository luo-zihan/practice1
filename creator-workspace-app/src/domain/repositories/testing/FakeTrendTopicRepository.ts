import type { TrendTopic } from '@/domain/discovery/TrendTopic';
import type { TrendTopicId } from '@/domain/discovery/ids';
import type { CreatorAccountId, CreatorProfileId } from '@/domain/creator/ids';
import {
  validateListRecentTrendTopicsQuery,
  validateTrendTopicListQuery,
  type ListRecentTrendTopicsQuery,
  type TrendTopicListQuery,
  type TrendTopicRepository,
} from '../TrendTopicRepository';
import type { GetByIdOptions } from '../CreatorProfileRepository';
import { applyPagination, InMemoryStore } from './inMemoryStore';

function matchesAccountFilter(trend: TrendTopic, query: TrendTopicListQuery): boolean {
  if (query.creatorAccountId && query.includeUnassigned) {
    return trend.creatorAccountId === query.creatorAccountId || trend.creatorAccountId === null;
  }
  if (query.creatorAccountId) return trend.creatorAccountId === query.creatorAccountId;
  if (query.includeUnassigned) return trend.creatorAccountId === null;
  return true;
}

function sortTrends(items: readonly TrendTopic[], sort: TrendTopicListQuery['sort']): TrendTopic[] {
  const copy = [...items];
  switch (sort ?? 'OBSERVED_DESC') {
    case 'OBSERVED_ASC':
      return copy.sort((a, b) => a.observedAt.localeCompare(b.observedAt));
    case 'UPDATED_DESC':
      return copy.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    case 'UPDATED_ASC':
      return copy.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
    case 'OBSERVED_DESC':
    default:
      return copy.sort((a, b) => b.observedAt.localeCompare(a.observedAt));
  }
}

/** Fake (predictable in-memory behavior — see ../README.md "Testing"). Never holds production data. */
export class FakeTrendTopicRepository implements TrendTopicRepository {
  private readonly store = new InMemoryStore<TrendTopicId, TrendTopic>();

  getById(id: TrendTopicId, options: GetByIdOptions = {}): TrendTopic | null {
    const row = this.store.getById(id);
    if (!row) return null;
    if (row.deletedAt !== null && !options.includeDeleted) return null;
    return row;
  }

  listByProfile(
    profileId: CreatorProfileId,
    query: TrendTopicListQuery = {},
  ): readonly TrendTopic[] {
    const { limit, offset } = validateTrendTopicListQuery(query);
    const filtered = this.store
      .values()
      .filter((t) => t.creatorProfileId === profileId)
      .filter((t) => matchesAccountFilter(t, query))
      .filter((t) => !query.status || t.status === query.status)
      .filter((t) => query.includeDeleted || t.deletedAt === null);
    return applyPagination(sortTrends(filtered, query.sort), limit, offset);
  }

  listByAccount(
    accountId: CreatorAccountId,
    query: TrendTopicListQuery = {},
  ): readonly TrendTopic[] {
    const { limit, offset } = validateTrendTopicListQuery(query);
    const filtered = this.store
      .values()
      .filter((t) => t.creatorAccountId === accountId)
      .filter((t) => !query.status || t.status === query.status)
      .filter((t) => query.includeDeleted || t.deletedAt === null);
    return applyPagination(sortTrends(filtered, query.sort), limit, offset);
  }

  listRecent(
    profileId: CreatorProfileId,
    query: ListRecentTrendTopicsQuery = {},
  ): readonly TrendTopic[] {
    const { limit, offset } = validateListRecentTrendTopicsQuery(query);
    const now = new Date().toISOString();
    const filtered = this.store
      .values()
      .filter((t) => t.creatorProfileId === profileId)
      .filter((t) => query.includeDeleted || t.deletedAt === null)
      .filter((t) => !query.observedAfter || t.observedAt >= query.observedAfter!)
      .filter((t) => !query.notExpiredAt || t.expiresAt === null || t.expiresAt > now);
    return applyPagination(sortTrends(filtered, 'OBSERVED_DESC'), limit, offset);
  }

  insert(trend: TrendTopic): void {
    this.store.insert(trend);
  }

  update(trend: TrendTopic): boolean {
    return this.store.update(trend);
  }
}
