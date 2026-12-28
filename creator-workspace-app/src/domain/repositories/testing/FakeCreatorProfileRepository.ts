import type { CreatorProfile } from '@/domain/creator/CreatorProfile';
import type { CreatorProfileId } from '@/domain/creator/ids';
import type { CreatorProfileRepository, GetByIdOptions } from '../CreatorProfileRepository';
import { InMemoryStore } from './inMemoryStore';

/** Fake (predictable in-memory behavior — see ../README.md "Testing"). Never holds production data. */
export class FakeCreatorProfileRepository implements CreatorProfileRepository {
  private readonly store = new InMemoryStore<CreatorProfileId, CreatorProfile>();

  getById(id: CreatorProfileId, options: GetByIdOptions = {}): CreatorProfile | null {
    const row = this.store.getById(id);
    if (!row) return null;
    if (row.deletedAt !== null && !options.includeDeleted) return null;
    return row;
  }

  getActive(): readonly CreatorProfile[] {
    return this.store.values().filter((p) => p.status === 'ACTIVE' && p.deletedAt === null);
  }

  insert(profile: CreatorProfile): void {
    this.store.insert(profile);
  }

  update(profile: CreatorProfile): boolean {
    return this.store.update(profile);
  }
}
