import { FakeDatabaseMetadataRepository } from '@/domain/repositories/testing/FakeDatabaseMetadataRepository';
import { createFakeRepositories } from '@/domain/repositories/testing/createFakeRepositories';
import {
  createApplicationServices,
  type ApplicationServices,
} from '@/application/createApplicationServices';
import type { TransactionContext, UnitOfWork } from '@/application/transaction/UnitOfWork';

/**
 * This directory ("integration") exercises the full `ApplicationServices` public surface
 * (`application.creator.*` / `application.discovery.*` / `application.content.*`), composed via
 * `createApplicationServices()` exactly like production `createApplication()` does — the
 * difference from `tests/unit/application/useCases/**` is scope, not infrastructure: those files
 * test one Use Case module at a time; these chain multiple domains together in the realistic
 * multi-step flows a real caller would perform (a Profile that gains an Account that gains an
 * Idea that becomes a Topic that gets assigned to a Plan, etc).
 *
 * **Backed by the same in-memory Fake repositories as `tests/unit/`, never real `expo-sqlite`.**
 * This is a deliberate, documented boundary (see `tests/integration/README.md` and
 * `src/database/README.md` §18 "Testing Strategy") — expo-sqlite cannot run under Vitest/Jest at
 * all (confirmed, not assumed), so real-SQLite proof of these same flows lives in
 * `src/database/testing/runP59IntegrationVerification.ts`, run manually against the Android
 * emulator. What these tests DO prove, automatically and on every CI run: the full
 * Domain -> Policy -> Use Case -> Repository-contract chain, cross-domain, produces the correct
 * typed outcome — everything except the real SQL engine underneath the repository interface.
 */
export function createIntegrationApplication(): {
  application: ApplicationServices;
  unitOfWork: UnitOfWork;
  repositories: ReturnType<typeof createFakeRepositories>;
} {
  const repositories = createFakeRepositories();
  const unitOfWork: UnitOfWork = {
    run<T>(work: (context: TransactionContext) => T): T {
      return work({ repositories });
    },
  };
  const application = createApplicationServices({
    repositories: { databaseMetadata: new FakeDatabaseMetadataRepository() },
    unitOfWork,
  });
  return { application, unitOfWork, repositories };
}
