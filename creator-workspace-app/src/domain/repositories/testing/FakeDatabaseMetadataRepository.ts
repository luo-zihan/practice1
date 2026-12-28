import type {
  DatabaseMetadataRecord,
  DatabaseMetadataRepository,
  DatabaseStatusSnapshot,
} from '../DatabaseMetadataRepository';

const DEFAULT_STATUS: DatabaseStatusSnapshot = {
  health: 'healthy',
  compatibility: 'COMPATIBLE_CURRENT',
  schemaVersion: null,
  databaseFormatVersion: null,
};

/**
 * Fake (predictable in-memory behavior, not a Stub/Mock — see ../README.md "Testing" and
 * application/README.md "Testing Fakes"). For use case unit tests and the repository contract
 * suite. Never holds production data.
 */
export class FakeDatabaseMetadataRepository implements DatabaseMetadataRepository {
  private record: DatabaseMetadataRecord | undefined;
  private status: DatabaseStatusSnapshot;

  constructor(initial?: { record?: DatabaseMetadataRecord; status?: DatabaseStatusSnapshot }) {
    this.record = initial?.record;
    this.status = initial?.status ?? DEFAULT_STATUS;
  }

  get(): DatabaseMetadataRecord | undefined {
    return this.record;
  }

  upsertCanonical(params: { schemaVersion: number; lastMigrationId: string | null }): void {
    const now = new Date().toISOString();
    this.record = {
      schemaVersion: params.schemaVersion,
      databaseFormatVersion: this.record?.databaseFormatVersion ?? 1,
      lastMigrationId: params.lastMigrationId,
      createdAt: this.record?.createdAt ?? now,
      updatedAt: now,
    };
  }

  getStatus(): DatabaseStatusSnapshot {
    return this.status;
  }

  /** Test-only: simulate a specific status (e.g. an incompatible/newer database) without touching the record. */
  setStatus(status: DatabaseStatusSnapshot): void {
    this.status = status;
  }
}
