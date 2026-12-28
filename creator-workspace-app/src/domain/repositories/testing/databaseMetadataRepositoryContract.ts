import { describe, expect, it } from 'vitest';
import type { DatabaseMetadataRepository } from '../DatabaseMetadataRepository';

/**
 * Shared behavioral contract for any `DatabaseMetadataRepository` implementation — the Fake and,
 * manually, the SQLite implementation must both satisfy it (see ../README.md "Testing" and
 * src/database/README.md "Testing Strategy" for why the SQLite side can only be checked manually
 * on a real device rather than through this same automated suite — expo-sqlite cannot load under
 * Vitest). Deliberately asserts only what the INTERFACE promises, not implementation details
 * (e.g. `getStatus()`'s exact computed health/compatibility values are implementation-specific,
 * so this only checks the shape).
 */
export function defineDatabaseMetadataRepositoryContract(
  label: string,
  createRepository: () => DatabaseMetadataRepository,
): void {
  describe(`DatabaseMetadataRepository contract (${label})`, () => {
    it('get() returns undefined before anything has been written', () => {
      const repository = createRepository();
      expect(repository.get()).toBeUndefined();
    });

    it('upsertCanonical() then get() returns a record reflecting what was written', () => {
      const repository = createRepository();
      repository.upsertCanonical({ schemaVersion: 1, lastMigrationId: '0000_a' });
      const record = repository.get();
      expect(record?.schemaVersion).toBe(1);
      expect(record?.lastMigrationId).toBe('0000_a');
    });

    it('repeated upsertCanonical() updates the single canonical record, not a second one', () => {
      const repository = createRepository();
      repository.upsertCanonical({ schemaVersion: 1, lastMigrationId: '0000_a' });
      repository.upsertCanonical({ schemaVersion: 2, lastMigrationId: '0001_b' });
      const record = repository.get();
      expect(record?.schemaVersion).toBe(2);
      expect(record?.lastMigrationId).toBe('0001_b');
    });

    it('getStatus() returns exactly the four documented fields', () => {
      const repository = createRepository();
      const status = repository.getStatus();
      expect(Object.keys(status).sort()).toEqual(
        ['health', 'compatibility', 'schemaVersion', 'databaseFormatVersion'].sort(),
      );
    });
  });
}
