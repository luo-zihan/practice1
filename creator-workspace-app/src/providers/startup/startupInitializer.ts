import { createApplication } from '@/application/createApplication';
import {
  getDatabase,
  getDrizzleClient,
  initializeDatabase,
  resetDatabaseLifecycle,
  type DatabaseInitResult,
} from '@/database';

/**
 * Dependency-injection seam for the startup pipeline (see src/providers/README.md "Startup Test
 * Injection"). Production always uses `defaultStartupInitializer`; tests inject a fake that never
 * touches real `expo-sqlite` (which cannot run under Vitest or Jest — see
 * src/database/README.md "Testing Strategy"). This is the alternative to a stray
 * `if (__DEV__ && failStartup)` flag in production source.
 */
export interface StartupInitializer {
  readonly initializeDatabase: () => Promise<DatabaseInitResult>;
  /** Throws on failure. Return value is discarded — this only verifies composition succeeds before the pipeline reaches READY; the real, retained instance is built separately by ApplicationProvider. */
  readonly verifyApplicationComposable: () => void;
  /** Called before re-running initializeDatabase() on retry. A safe re-check (re-open, re-evaluate), never a destructive repair. */
  readonly resetForRetry: () => void;
}

export const defaultStartupInitializer: StartupInitializer = {
  initializeDatabase,
  verifyApplicationComposable: () => {
    const sqliteClient = getDatabase();
    const drizzleClient = getDrizzleClient(sqliteClient);
    createApplication(drizzleClient, sqliteClient);
  },
  resetForRetry: resetDatabaseLifecycle,
};
