import { getTableName } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import * as schema from '@/database/schema';

/** Every value exported from `schema/index.ts` is expected to be a Drizzle table — no stray non-table exports. */
function isDrizzleTable(value: unknown): value is Parameters<typeof getTableName>[0] {
  return typeof value === 'object' && value !== null;
}

describe('schema/ barrel (schema/index.ts)', () => {
  it('exports exactly the 8 tables expected this milestone — 1 infrastructure + 7 first-batch business tables', () => {
    const tableNames = Object.values(schema)
      .filter(isDrizzleTable)
      .map((table) => getTableName(table))
      .sort();

    expect(tableNames).toEqual(
      [
        'database_metadata',
        'creator_profiles',
        'creator_accounts',
        'ideas',
        'topics',
        'trend_topics',
        'content_series',
        'content_plans',
      ].sort(),
    );
  });

  it('does not export any second-business-batch table (Script/Task/ShotList/PublicationRecord/...)', () => {
    const tableNames = Object.values(schema)
      .filter(isDrizzleTable)
      .map((table) => getTableName(table));
    const forbidden = [
      'scripts',
      'script_versions',
      'tasks',
      'schedule_items',
      'shot_lists',
      'shot_items',
      'platform_versions',
      'publication_records',
      'performance_snapshots',
      'reviews',
    ];
    for (const table of forbidden) {
      expect(tableNames).not.toContain(table);
    }
  });
});
