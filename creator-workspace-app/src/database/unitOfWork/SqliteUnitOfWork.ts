import type { SQLiteDatabase } from 'expo-sqlite';
import { ApplicationError } from '@/application/errors/ApplicationError';
import { mapDatabaseErrorToApplicationError } from '@/application/errors/mapDatabaseErrorToApplicationError';
import type { TransactionContext, UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { AppDrizzleClient } from '../drizzleClient';
import { toDatabaseError } from '../errors';
import { createSqliteContentPlanRepository } from '../repositories/SqliteContentPlanRepository';
import { createSqliteContentSeriesRepository } from '../repositories/SqliteContentSeriesRepository';
import { createSqliteCreatorAccountRepository } from '../repositories/SqliteCreatorAccountRepository';
import { createSqliteCreatorProfileRepository } from '../repositories/SqliteCreatorProfileRepository';
import { createSqliteDatabaseMetadataRepository } from '../repositories/SqliteDatabaseMetadataRepository';
import { createSqliteIdeaRepository } from '../repositories/SqliteIdeaRepository';
import { createSqliteTopicRepository } from '../repositories/SqliteTopicRepository';
import { createSqliteTrendTopicRepository } from '../repositories/SqliteTrendTopicRepository';

/**
 * Infrastructure implementation of `UnitOfWork` — see
 * src/application/transaction/UnitOfWork.ts for the interface contract this satisfies.
 *
 * ## Why `run()` is synchronous
 *
 * expo-sqlite's Drizzle driver exposes `.transaction<T>(work: (tx) => T): T` — fully
 * synchronous, no `Promise` involved (see `node_modules/drizzle-orm/expo-sqlite/session.d.ts`).
 * If `work` were allowed to be `async`, the driver would COMMIT immediately after `work` returns
 * its (unresolved) promise, not after the awaited work actually finishes — silently breaking
 * atomicity. So `UnitOfWork.run()` keeps the same synchronous contract instead of promising
 * something the underlying driver can't deliver.
 *
 * ## Nested Transactions
 *
 * Drizzle's expo-sqlite driver DOES support nested transactions via SQLite `SAVEPOINT` — but
 * only when called on the `tx` object already inside a transaction, not by calling
 * `.transaction()` again on the top-level client. This implementation deliberately does not
 * expose that savepoint mechanism (it would mean re-binding `context.repositories` to a new,
 * nested transaction client — more machinery than this milestone's single-repository use case
 * justifies; see P4.9 spec §10 "不要一次建立複雜 enterprise UnitOfWork framework"). Instead, a
 * `run()` call made while another `run()` on the SAME `UnitOfWork` instance is already active is
 * rejected outright with a typed `ApplicationError` (`OPERATION_FAILED`) — never left to hit the
 * driver and surface a raw "cannot start a transaction within a transaction" error.
 */
export function createSqliteUnitOfWork(
  drizzleClient: AppDrizzleClient,
  sqliteClient: SQLiteDatabase,
): UnitOfWork {
  let transactionActive = false;

  return {
    run<T>(work: (context: TransactionContext) => T): T {
      if (transactionActive) {
        throw new ApplicationError('OPERATION_FAILED', 'Nested transactions are not supported.');
      }

      transactionActive = true;
      try {
        return drizzleClient.transaction((tx) => {
          const txClient = tx as unknown as AppDrizzleClient;
          const context: TransactionContext = {
            repositories: {
              databaseMetadata: createSqliteDatabaseMetadataRepository(txClient, sqliteClient),
              creatorProfiles: createSqliteCreatorProfileRepository(txClient),
              creatorAccounts: createSqliteCreatorAccountRepository(txClient),
              ideas: createSqliteIdeaRepository(txClient),
              topics: createSqliteTopicRepository(txClient),
              trendTopics: createSqliteTrendTopicRepository(txClient),
              contentSeries: createSqliteContentSeriesRepository(txClient),
              contentPlans: createSqliteContentPlanRepository(txClient),
            },
          };
          return work(context);
        });
      } catch (cause) {
        if (cause instanceof ApplicationError) throw cause;
        throw mapDatabaseErrorToApplicationError(toDatabaseError('TRANSACTION_FAILED', cause));
      } finally {
        transactionActive = false;
      }
    },
  };
}
