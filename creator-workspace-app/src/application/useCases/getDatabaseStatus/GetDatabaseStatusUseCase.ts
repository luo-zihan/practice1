import type {
  DatabaseCompatibilityKind,
  DatabaseHealthStatusValue,
  DatabaseMetadataRepository,
} from '@/domain/repositories/DatabaseMetadataRepository';
import { err, ok, type Result } from '@/lib/result';
import { ApplicationError } from '../../errors/ApplicationError';

/**
 * Output DTO — deliberately its own named type, not a re-export of `DatabaseStatusSnapshot`
 * (even though the shape currently matches), so this use case's public contract doesn't silently
 * change if the repository's internal snapshot shape does. See ../../README.md "DTO Boundary".
 */
export interface GetDatabaseStatusOutput {
  readonly health: DatabaseHealthStatusValue;
  readonly compatibility: DatabaseCompatibilityKind;
  readonly schemaVersion: number | null;
  readonly databaseFormatVersion: number | null;
}

export interface GetDatabaseStatusUseCase {
  execute(): Promise<Result<GetDatabaseStatusOutput, ApplicationError>>;
}

/**
 * Infrastructure-level example use case (P4.9) — proves
 * `application → repository interface → infrastructure` wiring works end to end. This is NOT a
 * product feature: not wired to any Screen, not run on app startup (see ../../README.md
 * "Use Case"). Depends only on `DatabaseMetadataRepository` (an interface) — no `expo-sqlite`,
 * `drizzle-orm`, database schema, or React import, enforced by
 * `tests/architecture/dependency-boundaries.test.ts`.
 */
export function createGetDatabaseStatusUseCase(
  repository: DatabaseMetadataRepository,
): GetDatabaseStatusUseCase {
  return {
    async execute(): Promise<Result<GetDatabaseStatusOutput, ApplicationError>> {
      try {
        const status = repository.getStatus();
        return ok<GetDatabaseStatusOutput>({
          health: status.health,
          compatibility: status.compatibility,
          schemaVersion: status.schemaVersion,
          databaseFormatVersion: status.databaseFormatVersion,
        });
      } catch (cause) {
        return err(
          new ApplicationError('OPERATION_FAILED', 'Could not determine database status.', cause),
        );
      }
    },
  };
}
