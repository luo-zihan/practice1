import type { Idea } from '@/domain/discovery/Idea';
import type { IdeaId } from '@/domain/discovery/ids';
import type { CreatorAccountId, CreatorProfileId } from '@/domain/creator/ids';
import { validateIdeaListQuery, type IdeaListQuery, type IdeaRepository } from '../IdeaRepository';
import type { GetByIdOptions } from '../CreatorProfileRepository';
import { applyPagination, InMemoryStore, sortByUpdatedCreated } from './inMemoryStore';

function matchesAccountFilter(idea: Idea, query: IdeaListQuery): boolean {
  if (query.creatorAccountId && query.includeUnassigned) {
    return idea.creatorAccountId === query.creatorAccountId || idea.creatorAccountId === null;
  }
  if (query.creatorAccountId) return idea.creatorAccountId === query.creatorAccountId;
  if (query.includeUnassigned) return idea.creatorAccountId === null;
  return true;
}

/** Fake (predictable in-memory behavior — see ../README.md "Testing"). Never holds production data. */
export class FakeIdeaRepository implements IdeaRepository {
  private readonly store = new InMemoryStore<IdeaId, Idea>();

  getById(id: IdeaId, options: GetByIdOptions = {}): Idea | null {
    const row = this.store.getById(id);
    if (!row) return null;
    if (row.deletedAt !== null && !options.includeDeleted) return null;
    return row;
  }

  listByProfile(profileId: CreatorProfileId, query: IdeaListQuery = {}): readonly Idea[] {
    const { limit, offset } = validateIdeaListQuery(query);
    const filtered = this.store
      .values()
      .filter((i) => i.creatorProfileId === profileId)
      .filter((i) => matchesAccountFilter(i, query))
      .filter((i) => !query.status || i.status === query.status)
      .filter((i) => query.includeDeleted || i.deletedAt === null);
    return applyPagination(sortByUpdatedCreated(filtered, query.sort), limit, offset);
  }

  listByAccount(accountId: CreatorAccountId, query: IdeaListQuery = {}): readonly Idea[] {
    const { limit, offset } = validateIdeaListQuery(query);
    const filtered = this.store
      .values()
      .filter((i) => i.creatorAccountId === accountId)
      .filter((i) => !query.status || i.status === query.status)
      .filter((i) => query.includeDeleted || i.deletedAt === null);
    return applyPagination(sortByUpdatedCreated(filtered, query.sort), limit, offset);
  }

  insert(idea: Idea): void {
    this.store.insert(idea);
  }

  update(idea: Idea): boolean {
    return this.store.update(idea);
  }
}
