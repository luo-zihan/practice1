import { asc, desc, type SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';

/** Shared `UPDATED_DESC | UPDATED_ASC | CREATED_DESC | CREATED_ASC` mapping, reused by every repository whose sort enum is exactly this shape (CreatorAccount, Idea, Topic, ContentSeries — see each repository interface's `*Sort` type). Never interpolates a caller-provided string into `ORDER BY` — the enum is mapped to a column+direction here, in one place. */
export function updatedCreatedOrderBy(
  sort: 'UPDATED_DESC' | 'UPDATED_ASC' | 'CREATED_DESC' | 'CREATED_ASC' | undefined,
  updatedAtColumn: SQLiteColumn,
  createdAtColumn: SQLiteColumn,
): SQL {
  switch (sort ?? 'UPDATED_DESC') {
    case 'UPDATED_ASC':
      return asc(updatedAtColumn);
    case 'CREATED_DESC':
      return desc(createdAtColumn);
    case 'CREATED_ASC':
      return asc(createdAtColumn);
    case 'UPDATED_DESC':
    default:
      return desc(updatedAtColumn);
  }
}
