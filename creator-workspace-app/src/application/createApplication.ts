import type { SQLiteDatabase } from 'expo-sqlite';
import type { AppDrizzleClient } from '@/database/drizzleClient';
import { createSqliteDatabaseMetadataRepository } from '@/database/repositories/SqliteDatabaseMetadataRepository';
import { createSqliteUnitOfWork } from '@/database/unitOfWork/SqliteUnitOfWork';
import { createApplicationServices, type ApplicationServices } from './createApplicationServices';

/**
 * Composition root — the ONE file in `application/` allowed to import infrastructure
 * (`@/database`, `expo-sqlite`) directly; see README "Composition Root" and
 * `tests/architecture/dependency-boundaries.test.ts`, which special-cases exactly this file.
 * Every other file under `application/` must go through an injected interface instead.
 *
 * **Not called from `app/_layout.tsx` or any app startup path this milestone** — real App
 * startup integration is P4.11 (see README). Callers must already have an initialized
 * `AppDrizzleClient`/`SQLiteDatabase` (e.g. from `initializeDatabase()` reaching `READY`).
 */
export function createApplication(
  drizzleClient: AppDrizzleClient,
  sqliteClient: SQLiteDatabase,
): ApplicationServices {
  return createApplicationServices({
    repositories: {
      databaseMetadata: createSqliteDatabaseMetadataRepository(drizzleClient, sqliteClient),
    },
    unitOfWork: createSqliteUnitOfWork(drizzleClient, sqliteClient),
  });
}
