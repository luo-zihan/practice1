/**
 * Minimal shared in-memory storage used by every business Fake repository in this directory
 * (`FakeCreatorProfileRepository`, ...) — a thin `Map` wrapper, not a query engine. Each Fake
 * still writes its own filter/sort/pagination logic with plain array methods; this only removes
 * the duplicate `Map<id, entity>` + insert/update bookkeeping every one of them would otherwise
 * repeat identically. See `../README.md` "Testing" and P5.6 spec §28 ("可用 BaseInMemory
 * helper，但不能抽象到看不懂").
 */
export class InMemoryStore<
  Id extends string,
  Entity extends { readonly id: Id; readonly deletedAt: string | null },
> {
  private readonly rows = new Map<Id, Entity>();

  getById(id: Id): Entity | undefined {
    return this.rows.get(id);
  }

  /** Mirrors the SQLite implementation's `CONSTRAINT_VIOLATION` on a duplicate id — never a silent overwrite. */
  insert(entity: Entity): void {
    if (this.rows.has(entity.id)) {
      throw new Error(`Duplicate id: ${entity.id}`);
    }
    this.rows.set(entity.id, entity);
  }

  /** Mirrors the SQLite implementation: only an existing, non-deleted row updates; never inserts. */
  update(entity: Entity): boolean {
    const existing = this.rows.get(entity.id);
    if (!existing || existing.deletedAt !== null) return false;
    this.rows.set(entity.id, entity);
    return true;
  }

  values(): readonly Entity[] {
    return [...this.rows.values()];
  }
}

/** Shared by every Fake's list method — same `limit`/`offset` semantics as the SQLite implementations. */
export function applyPagination<T>(
  items: readonly T[],
  limit: number,
  offset: number,
): readonly T[] {
  return items.slice(offset, offset + limit);
}

/** Mirrors `database/repositories/sortHelpers.ts`'s `updatedCreatedOrderBy()` for the Fakes — same `UPDATED_DESC | UPDATED_ASC | CREATED_DESC | CREATED_ASC` shape. */
export function sortByUpdatedCreated<
  T extends { readonly updatedAt: string; readonly createdAt: string },
>(
  items: readonly T[],
  sort: 'UPDATED_DESC' | 'UPDATED_ASC' | 'CREATED_DESC' | 'CREATED_ASC' | undefined,
): T[] {
  const copy = [...items];
  switch (sort ?? 'UPDATED_DESC') {
    case 'UPDATED_ASC':
      return copy.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
    case 'CREATED_DESC':
      return copy.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    case 'CREATED_ASC':
      return copy.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    case 'UPDATED_DESC':
    default:
      return copy.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
}
