import { getTableColumns, getTableName } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { databaseMetadata } from '@/database/schema';

describe('database_metadata schema', () => {
  it('maps to the expected table name', () => {
    expect(getTableName(databaseMetadata)).toBe('database_metadata');
  });

  it('has exactly the infrastructure columns — no business fields', () => {
    const columns = Object.keys(getTableColumns(databaseMetadata)).sort();
    expect(columns).toEqual(
      [
        'id',
        'schemaVersion',
        'databaseFormatVersion',
        'lastMigrationId',
        'createdAt',
        'updatedAt',
      ].sort(),
    );
  });

  it('does not accidentally include any business/product field name', () => {
    const columns = Object.keys(getTableColumns(databaseMetadata));
    const forbidden = ['userProfile', 'settings', 'theme', 'language', 'contentPlan', 'task'];
    for (const field of forbidden) {
      expect(columns).not.toContain(field);
    }
  });
});
