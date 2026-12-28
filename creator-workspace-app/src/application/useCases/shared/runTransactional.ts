import { ApplicationError } from '@/application/errors/ApplicationError';
import { toApplicationError } from '@/application/errors/toApplicationError';
import type { TransactionContext, UnitOfWork } from '@/application/transaction/UnitOfWork';
import { err, type Result } from '@/lib/result';

/**
 * Shared by every business command/query use case's `execute()` — see ../../README.md
 * "Transaction Coordination". `work` returns a `Result` directly for expected business
 * rejections (NOT_FOUND, OWNERSHIP_MISMATCH, ...) instead of throwing; an unexpectedly thrown
 * error (a domain factory/mutation throwing `DomainValidationError`, a repository throwing
 * `DatabaseError`, or a Fake repository's plain `Error` on a colliding insert) is caught here
 * exactly once and mapped via `toApplicationError` — no individual use case repeats this
 * try/catch. Read-only Query use cases use this too (a read-only transaction is harmless) so
 * every use case's wiring stays uniform — see ../../README.md "Query Use Cases".
 */
export async function runTransactional<T>(
  unitOfWork: UnitOfWork,
  work: (context: TransactionContext) => Result<T, ApplicationError>,
): Promise<Result<T, ApplicationError>> {
  try {
    return unitOfWork.run(work);
  } catch (cause) {
    return err(toApplicationError(cause));
  }
}
