import { describe, expect, it } from 'vitest';
import type { AppDrizzleClient } from '@/database/drizzleClient';
import { DatabaseError } from '@/database/errors';
import { runInTransaction } from '@/database/transaction';

/**
 * Only tests this wrapper's own contract (return value passthrough, error -> DatabaseError).
 * Real commit/rollback semantics come from drizzle's `.transaction()` implementation itself
 * (see drizzle-orm/sqlite-core), verified against real SQLite via Android integration — see
 * src/database/README.md "Testing Strategy".
 */
function fakeClient(
  transactionImpl: (work: (tx: unknown) => unknown) => unknown,
): AppDrizzleClient {
  return { transaction: transactionImpl } as unknown as AppDrizzleClient;
}

describe('runInTransaction', () => {
  it('returns the work function result on success', () => {
    const client = fakeClient((work) => work({}));
    const result = runInTransaction(client, () => 42);
    expect(result).toBe(42);
  });

  it('passes the tx object drizzle provides through to the work function', () => {
    const sentinelTx = { marker: 'tx' };
    const client = fakeClient((work) => work(sentinelTx));
    let received: unknown;
    runInTransaction(client, (tx) => {
      received = tx;
    });
    expect(received).toBe(sentinelTx);
  });

  it('wraps a thrown error into a DatabaseError with TRANSACTION_FAILED', () => {
    const client = fakeClient(() => {
      throw new Error('sqlite: constraint failed');
    });

    expect(() => runInTransaction(client, () => undefined)).toThrow(DatabaseError);

    try {
      runInTransaction(client, () => undefined);
    } catch (error) {
      expect(error).toBeInstanceOf(DatabaseError);
      expect((error as DatabaseError).code).toBe('TRANSACTION_FAILED');
      expect((error as DatabaseError).safeMessage).not.toContain('constraint failed');
    }
  });
});
