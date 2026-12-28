import type { CreatorAccount } from '@/domain/creator/CreatorAccount';
import type { CreatorAccountId, CreatorProfileId } from '@/domain/creator/ids';
import {
  validateCreatorAccountListQuery,
  type CreatorAccountListQuery,
  type CreatorAccountRepository,
} from '../CreatorAccountRepository';
import type { GetByIdOptions } from '../CreatorProfileRepository';
import { applyPagination, InMemoryStore, sortByUpdatedCreated } from './inMemoryStore';

/** Fake (predictable in-memory behavior — see ../README.md "Testing"). Never holds production data. */
export class FakeCreatorAccountRepository implements CreatorAccountRepository {
  private readonly store = new InMemoryStore<CreatorAccountId, CreatorAccount>();

  getById(id: CreatorAccountId, options: GetByIdOptions = {}): CreatorAccount | null {
    const row = this.store.getById(id);
    if (!row) return null;
    if (row.deletedAt !== null && !options.includeDeleted) return null;
    return row;
  }

  listByProfile(
    profileId: CreatorProfileId,
    query: CreatorAccountListQuery = {},
  ): readonly CreatorAccount[] {
    const { limit, offset } = validateCreatorAccountListQuery(query);
    const filtered = this.store
      .values()
      .filter((a) => a.creatorProfileId === profileId)
      .filter((a) => query.includeDeleted || a.deletedAt === null);
    return applyPagination(sortByUpdatedCreated(filtered, query.sort), limit, offset);
  }

  insert(account: CreatorAccount): void {
    this.store.insert(account);
  }

  update(account: CreatorAccount): boolean {
    return this.store.update(account);
  }

  existsById(id: CreatorAccountId): boolean {
    return this.store.getById(id) !== undefined;
  }
}
