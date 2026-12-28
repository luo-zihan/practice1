import { describe, expect, it } from 'vitest';
import type { SQLiteDatabase } from 'expo-sqlite';
import { ApplicationError } from '@/application/errors/ApplicationError';
import type { AppDrizzleClient } from '@/database/drizzleClient';
import { createSqliteUnitOfWork } from '@/database/unitOfWork/SqliteUnitOfWork';

/**
 * Mock-level test of THIS module's own orchestration logic (context construction, nested-call
 * rejection, error mapping, commit passthrough) — not of real SQLite BEGIN/COMMIT/ROLLBACK
 * semantics, which come from drizzle's own `.transaction()` and were already verified against a
 * real device in P4.8 (see src/database/README.md §10/§13). Same convention as
 * tests/unit/database/transaction.test.ts.
 */
function fakeSqliteClient(): SQLiteDatabase {
  return { getFirstSync: () => null } as unknown as SQLiteDatabase;
}

interface FakeTransactionalClientOptions {
  transactionThrows?: unknown;
}

function fakeTransactionalDrizzleClient(options: FakeTransactionalClientOptions = {}) {
  let row: Record<string, unknown> | undefined;
  let transactionCallCount = 0;

  const selectChain = {
    from: () => selectChain,
    where: () => selectChain,
    limit: () => selectChain,
    get: () => row,
  };

  const insertChain = {
    values: (values: Record<string, unknown>) => ({
      run: () => {
        row = { ...values };
      },
    }),
  };

  const updateChain = {
    set: (values: Record<string, unknown>) => ({
      where: () => ({
        run: () => {
          row = { ...(row ?? {}), ...values };
        },
      }),
    }),
  };

  const client: Record<string, unknown> = {
    select: () => selectChain,
    insert: () => insertChain,
    update: () => updateChain,
  };
  client.transaction = (work: (tx: unknown) => unknown) => {
    transactionCallCount += 1;
    if (options.transactionThrows) throw options.transactionThrows;
    return work(client);
  };

  return {
    client: client as unknown as AppDrizzleClient,
    getTransactionCallCount: () => transactionCallCount,
  };
}

describe('createSqliteUnitOfWork', () => {
  it('commits: work runs once, its return value passes through, transaction is called exactly once', () => {
    const { client, getTransactionCallCount } = fakeTransactionalDrizzleClient();
    const unitOfWork = createSqliteUnitOfWork(client, fakeSqliteClient());

    const result = unitOfWork.run(() => 42);

    expect(result).toBe(42);
    expect(getTransactionCallCount()).toBe(1);
  });

  it('rolls back: a thrown error inside work propagates as a mapped ApplicationError, not raw', () => {
    const { client } = fakeTransactionalDrizzleClient();
    const unitOfWork = createSqliteUnitOfWork(client, fakeSqliteClient());

    expect(() =>
      unitOfWork.run(() => {
        throw new Error('sqlite: constraint failed');
      }),
    ).toThrow(ApplicationError);

    try {
      unitOfWork.run(() => {
        throw new Error('sqlite: constraint failed');
      });
    } catch (error) {
      expect(error).toBeInstanceOf(ApplicationError);
      expect((error as ApplicationError).code).toBe('PERSISTENCE_ERROR');
      expect((error as ApplicationError).safeMessage).not.toContain('constraint failed');
    }
  });

  it('two repository operations inside one run() share the same transaction context', () => {
    const { client } = fakeTransactionalDrizzleClient();
    const unitOfWork = createSqliteUnitOfWork(client, fakeSqliteClient());

    const readBack = unitOfWork.run((context) => {
      context.repositories.databaseMetadata.upsertCanonical({
        schemaVersion: 3,
        lastMigrationId: '0002_c',
      });
      return context.repositories.databaseMetadata.get();
    });

    expect(readBack?.schemaVersion).toBe(3);
    expect(readBack?.lastMigrationId).toBe('0002_c');
  });

  it('nested run() is rejected with a typed ApplicationError, never a raw driver error, and transaction() is called only once', () => {
    const { client, getTransactionCallCount } = fakeTransactionalDrizzleClient();
    const unitOfWork = createSqliteUnitOfWork(client, fakeSqliteClient());

    expect(() =>
      unitOfWork.run(() => {
        unitOfWork.run(() => 'inner');
        return 'outer';
      }),
    ).toThrow(ApplicationError);

    try {
      unitOfWork.run(() => {
        unitOfWork.run(() => 'inner');
        return 'outer';
      });
    } catch (error) {
      expect((error as ApplicationError).code).toBe('OPERATION_FAILED');
    }

    // Only the (failed) outer attempts actually reached the driver — the inner call never did.
    expect(getTransactionCallCount()).toBe(2);
  });

  it('resets its active-transaction flag after a failure, so a later run() still works', () => {
    const { client } = fakeTransactionalDrizzleClient();
    const unitOfWork = createSqliteUnitOfWork(client, fakeSqliteClient());

    expect(() =>
      unitOfWork.run(() => {
        throw new Error('boom');
      }),
    ).toThrow();

    const result = unitOfWork.run(() => 'recovered');
    expect(result).toBe('recovered');
  });

  it('maps a failure in the driver-level transaction() call itself (not just inside work)', () => {
    const { client } = fakeTransactionalDrizzleClient({
      transactionThrows: new Error('disk I/O error'),
    });
    const unitOfWork = createSqliteUnitOfWork(client, fakeSqliteClient());

    try {
      unitOfWork.run(() => 'never reached');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ApplicationError);
      expect((error as ApplicationError).safeMessage).not.toContain('disk I/O error');
    }
  });

  it('the context repository never exposes raw database internals — only the domain interface methods', () => {
    const { client } = fakeTransactionalDrizzleClient();
    const unitOfWork = createSqliteUnitOfWork(client, fakeSqliteClient());

    unitOfWork.run((context) => {
      expect(Object.keys(context.repositories.databaseMetadata).sort()).toEqual(
        ['get', 'upsertCanonical', 'getStatus'].sort(),
      );
      return null;
    });
  });
});
