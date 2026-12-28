import type { ContentSeries } from '@/domain/content/ContentSeries';
import type { ContentSeriesId } from '@/domain/content/ids';
import type { CreatorAccountId } from '@/domain/creator/ids';
import {
  validateContentSeriesListQuery,
  type ContentSeriesListQuery,
  type ContentSeriesRepository,
} from '../ContentSeriesRepository';
import type { GetByIdOptions } from '../CreatorProfileRepository';
import { applyPagination, InMemoryStore, sortByUpdatedCreated } from './inMemoryStore';

/** Fake (predictable in-memory behavior — see ../README.md "Testing"). Never holds production data. */
export class FakeContentSeriesRepository implements ContentSeriesRepository {
  private readonly store = new InMemoryStore<ContentSeriesId, ContentSeries>();

  getById(id: ContentSeriesId, options: GetByIdOptions = {}): ContentSeries | null {
    const row = this.store.getById(id);
    if (!row) return null;
    if (row.deletedAt !== null && !options.includeDeleted) return null;
    return row;
  }

  listByAccount(
    accountId: CreatorAccountId,
    query: ContentSeriesListQuery = {},
  ): readonly ContentSeries[] {
    const { limit, offset } = validateContentSeriesListQuery(query);
    const filtered = this.store
      .values()
      .filter((s) => s.creatorAccountId === accountId)
      .filter((s) => !query.status || s.status === query.status)
      .filter((s) => query.includeDeleted || s.deletedAt === null);
    return applyPagination(sortByUpdatedCreated(filtered, query.sort), limit, offset);
  }

  insert(series: ContentSeries): void {
    this.store.insert(series);
  }

  update(series: ContentSeries): boolean {
    return this.store.update(series);
  }
}
