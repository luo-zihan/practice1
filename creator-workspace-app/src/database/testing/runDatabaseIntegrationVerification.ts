import { createApplication } from '@/application/createApplication';
import { logger } from '@/lib/logger/logger';
import { getDatabase } from '../client';
import { getDrizzleClient } from '../drizzleClient';
import {
  getDatabaseLifecycleState,
  initializeDatabase,
  resetDatabaseLifecycle,
} from '../lifecycle';
import { createSqliteDatabaseMetadataRepository } from '../repositories/SqliteDatabaseMetadataRepository';
import { getDatabaseSchemaInfo } from '../schemaInfo';
import { runFailingMigrationFixture } from './failingMigrationFixture';

const LOG_PREFIX = '[db-verify]';

/**
 * Development-only, real-SQLite integration verification (P4.8). This is NOT an automated test:
 * expo-sqlite cannot run under Jest or Vitest (see README "Testing Strategy"), so this is how
 * real SQLite behavior — including transaction rollback and the compatibility/preflight guards —
 * gets verified at all: run this manually against a real Android emulator/device and read
 * `adb logcat | grep db-verify`.
 *
 * Lives in `src/database/testing/` (not `src/services/`) and is NOT wired into any app startup
 * path — P4.7 previously auto-ran a predecessor of this from `app/_layout.tsx` on every dev
 * boot; P4.8 removes that (see README "P4.7 Dev Verification Cleanup"). To actually run this,
 * temporarily call it from a `useEffect` in `app/_layout.tsx` (or a scratch entry point) while
 * verifying on-device, then revert — it must never be present in a committed startup path.
 *
 * Deliberately mutates the real on-device database across several destructive-looking probes
 * (unknown migration row, corrupted metadata) — only run this against a disposable dev/emulator
 * install, never a device you care about the data on.
 *
 * Also exercises the P4.9 application layer (`createApplication` → `GetDatabaseStatusUseCase`)
 * against the real connection — the one place this test-only file reaches into `@/application`,
 * which is otherwise never a `database/` dependency in production code (see ARCHITECTURE.md
 * §4.5/§22). An integration harness spanning every layer on purpose is normal; this is not a
 * production import.
 */
export async function runDatabaseIntegrationVerification(): Promise<void> {
  if (!__DEV__) return;

  logger.debug(`${LOG_PREFIX} starting`);

  const first = await initializeDatabase();
  logger.debug(
    `${LOG_PREFIX} 1) normal migration -> state=`,
    first.state,
    'compat=',
    first.compatibility?.kind,
  );

  const second = await initializeDatabase();
  logger.debug(`${LOG_PREFIX} 2) repeat initialize (idempotent, cached) -> state=`, second.state);

  if (first.state !== 'READY') {
    logger.error(`${LOG_PREFIX} aborting — initial state was not READY`, first.error?.code);
    return;
  }

  const sqliteClient = getDatabase();
  const drizzleClient = getDrizzleClient(sqliteClient);

  const schemaInfoBefore = getDatabaseSchemaInfo(drizzleClient, sqliteClient);
  logger.debug(`${LOG_PREFIX} schema info`, JSON.stringify(schemaInfoBefore));

  // 2.5) Application layer wiring: composition root -> GetDatabaseStatusUseCase -> real repository.
  const application = createApplication(drizzleClient, sqliteClient);
  const statusResult = await application.getDatabaseStatus.execute();
  logger.debug(
    `${LOG_PREFIX} 2.5) GetDatabaseStatusUseCase.execute() ->`,
    JSON.stringify(statusResult),
  );
  logger.debug(
    `${LOG_PREFIX} 2.5) use case output matches getDatabaseSchemaInfo() ground truth =`,
    statusResult.ok &&
      statusResult.value.health === schemaInfoBefore.health &&
      statusResult.value.compatibility === schemaInfoBefore.compatibility &&
      statusResult.value.schemaVersion === schemaInfoBefore.schemaVersion &&
      statusResult.value.databaseFormatVersion === schemaInfoBefore.databaseFormatVersion,
  );

  // 3) Failure / rollback — real SQLite transaction, not a mock.
  const rollback = runFailingMigrationFixture(drizzleClient, sqliteClient);
  logger.debug(`${LOG_PREFIX} 3) failing migration fixture ->`, JSON.stringify(rollback));

  const metadataAfterRollback = createSqliteDatabaseMetadataRepository(
    drizzleClient,
    sqliteClient,
  ).get();
  logger.debug(
    `${LOG_PREFIX} 3) metadata unchanged after rollback =`,
    metadataAfterRollback?.schemaVersion === schemaInfoBefore.schemaVersion,
  );

  // 4) "Ahead" database: an applied-migration row this build's manifest cannot recognize must
  // block, not silently re-migrate or reset.
  sqliteClient.execSync(
    'INSERT INTO __drizzle_migrations ("hash", "created_at") VALUES (\'\', 9999999999999);',
  );
  resetDatabaseLifecycle();
  const ahead = await initializeDatabase();
  logger.debug(
    `${LOG_PREFIX} 4) newer/ahead database -> state=`,
    ahead.state,
    'compat=',
    ahead.compatibility?.kind,
    'errorCode=',
    ahead.error?.code,
  );
  logger.debug(
    `${LOG_PREFIX} 4) correctly blocked (not migrated/reset) =`,
    ahead.state === 'FAILED' && ahead.compatibility?.kind === 'INCOMPATIBLE_NEWER_DATABASE',
  );

  getDatabase().execSync('DELETE FROM __drizzle_migrations WHERE created_at = 9999999999999;');
  resetDatabaseLifecycle();
  const recovered = await initializeDatabase();
  logger.debug(`${LOG_PREFIX} 4) recovered after removing unknown row -> state=`, recovered.state);

  if (recovered.state !== 'READY') {
    logger.error(`${LOG_PREFIX} aborting metadata-corruption probe — recovery did not reach READY`);
    return;
  }

  // 5) Metadata corruption: corrupt `created_at`, a field the metadata upsert never touches on
  // update, so this proves validateDatabaseMetadata() actually catches it post-migration rather
  // than it being silently overwritten by the routine schemaVersion/lastMigrationId refresh.
  getDatabase().execSync("UPDATE database_metadata SET created_at = 'not-a-date' WHERE id = 1;");
  resetDatabaseLifecycle();
  const corrupted = await initializeDatabase();
  logger.debug(
    `${LOG_PREFIX} 5) corrupted metadata -> state=`,
    corrupted.state,
    'errorCode=',
    corrupted.error?.code,
  );
  logger.debug(
    `${LOG_PREFIX} 5) metadata corruption correctly detected =`,
    corrupted.state === 'FAILED' && corrupted.error?.code === 'METADATA_CORRUPTED',
  );

  // Repair the probe damage so this leaves a real device in a usable state.
  getDatabase().execSync(
    `UPDATE database_metadata SET created_at = '${new Date().toISOString()}' WHERE id = 1;`,
  );
  resetDatabaseLifecycle();
  const final = await initializeDatabase();
  logger.debug(
    `${LOG_PREFIX} done. final state =`,
    final.state,
    'lifecycle =',
    getDatabaseLifecycleState(),
  );
}
