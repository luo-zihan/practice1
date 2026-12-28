import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';
import type { TransactionContext, UnitOfWork } from '@/application/transaction/UnitOfWork';
import { createFakeRepositories } from '@/domain/repositories/testing/createFakeRepositories';

/**
 * Shared by every P5.7 application use case test — one fake `UnitOfWork` backed by a single,
 * persistent set of Fake repositories (created once, reused across every `.run()` call), so a
 * test can chain multiple use cases (e.g. create a Profile, then create an Account under it)
 * exactly like production code does. This differs from
 * `tests/unit/application/createApplicationServices.test.ts`'s inline fake, which deliberately
 * builds a fresh repository set per `.run()` call — fine there (a single read), wrong here.
 */
export function createFakeUnitOfWork(): UnitOfWork {
  const repositories = createFakeRepositories();
  return {
    run<T>(work: (context: TransactionContext) => T): T {
      return work({ repositories });
    },
  };
}

/**
 * Same as `createFakeUnitOfWork()`, but also returns the underlying repositories so a test can
 * monkey-patch one method (e.g. force `contentPlans.update()` to return `false`) to exercise the
 * "Update Missing" (§21) CONFLICT path — a genuine mid-transaction race can't otherwise be
 * reproduced against a single-threaded synchronous Fake (there is no concurrent writer to race
 * against), so this is the deliberate, documented way that one specific scenario gets covered.
 */
export function createFakeUnitOfWorkWithRepositories() {
  const repositories = createFakeRepositories();
  const unitOfWork: UnitOfWork = {
    run<T>(work: (context: TransactionContext) => T): T {
      return work({ repositories });
    },
  };
  return { unitOfWork, repositories };
}

/** Distinct ids per call (`id-1`, `id-2`, ...) — Fakes reject a duplicate id on `insert()`, so a single fixed id would collide the moment a test creates more than one entity. */
export function createSequentialIdGenerator(prefix = 'id'): IdGenerator {
  let counter = 0;
  return { generate: () => `${prefix}-${++counter}` };
}

/** Strictly increasing timestamps, one second apart, starting at a fixed instant — deterministic and never depends on real system time. */
export function createSequentialClock(startIso = '2026-01-01T00:00:00.000Z'): Clock {
  let currentMs = Date.parse(startIso);
  return {
    now: () => {
      const iso = new Date(currentMs).toISOString();
      currentMs += 1000;
      return iso;
    },
  };
}
