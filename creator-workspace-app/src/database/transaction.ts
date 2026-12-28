import type { AppDrizzleClient } from './drizzleClient';
import { toDatabaseError } from './errors';

type TransactionClient = Parameters<AppDrizzleClient['transaction']>[0] extends (
  tx: infer TX,
) => unknown
  ? TX
  : never;

/**
 * Thin wrapper around drizzle's own `.transaction()` (which already handles BEGIN/COMMIT and
 * ROLLBACK-on-throw for the expo-sqlite sync driver) so callers get a `DatabaseError` instead
 * of a raw driver error, and so this is the one place that ever needs to change if the
 * transaction mechanism does.
 */
export function runInTransaction<T>(
  client: AppDrizzleClient,
  work: (tx: TransactionClient) => T,
): T {
  try {
    return client.transaction(work);
  } catch (cause) {
    throw toDatabaseError('TRANSACTION_FAILED', cause);
  }
}
