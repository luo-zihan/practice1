import type { Topic } from '@/domain/discovery/Topic';
import type { TopicId } from '@/domain/discovery/ids';
import type { CreatorAccountId, CreatorProfileId } from '@/domain/creator/ids';
import {
  validateTopicListQuery,
  type TopicListQuery,
  type TopicRepository,
} from '../TopicRepository';
import type { GetByIdOptions } from '../CreatorProfileRepository';
import { applyPagination, InMemoryStore, sortByUpdatedCreated } from './inMemoryStore';

function matchesAccountFilter(topic: Topic, query: TopicListQuery): boolean {
  if (query.creatorAccountId && query.includeUnassigned) {
    return topic.creatorAccountId === query.creatorAccountId || topic.creatorAccountId === null;
  }
  if (query.creatorAccountId) return topic.creatorAccountId === query.creatorAccountId;
  if (query.includeUnassigned) return topic.creatorAccountId === null;
  return true;
}

/** Fake (predictable in-memory behavior — see ../README.md "Testing"). Never holds production data. */
export class FakeTopicRepository implements TopicRepository {
  private readonly store = new InMemoryStore<TopicId, Topic>();

  getById(id: TopicId, options: GetByIdOptions = {}): Topic | null {
    const row = this.store.getById(id);
    if (!row) return null;
    if (row.deletedAt !== null && !options.includeDeleted) return null;
    return row;
  }

  listByProfile(profileId: CreatorProfileId, query: TopicListQuery = {}): readonly Topic[] {
    const { limit, offset } = validateTopicListQuery(query);
    const filtered = this.store
      .values()
      .filter((t) => t.creatorProfileId === profileId)
      .filter((t) => matchesAccountFilter(t, query))
      .filter((t) => !query.status || t.status === query.status)
      .filter((t) => query.includeDeleted || t.deletedAt === null);
    return applyPagination(sortByUpdatedCreated(filtered, query.sort), limit, offset);
  }

  listByAccount(accountId: CreatorAccountId, query: TopicListQuery = {}): readonly Topic[] {
    const { limit, offset } = validateTopicListQuery(query);
    const filtered = this.store
      .values()
      .filter((t) => t.creatorAccountId === accountId)
      .filter((t) => !query.status || t.status === query.status)
      .filter((t) => query.includeDeleted || t.deletedAt === null);
    return applyPagination(sortByUpdatedCreated(filtered, query.sort), limit, offset);
  }

  insert(topic: Topic): void {
    this.store.insert(topic);
  }

  update(topic: Topic): boolean {
    return this.store.update(topic);
  }
}
