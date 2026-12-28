import type { DatabaseHealthStatus, DatabaseInitResult } from '@/database';
import type { StartupStatus } from './startupState';

/**
 * Minimal, safe startup diagnostics snapshot — development / test use only, never rendered in
 * any production UI this milestone (see src/providers/README.md "Startup Diagnostics"). Contains
 * only infrastructure-level facts already deemed safe to log (schema/format version, health,
 * compatibility) — never raw database rows, future business content, or secrets.
 */
export interface StartupDiagnostics {
  readonly status: StartupStatus;
  readonly databaseHealth: DatabaseHealthStatus | null;
  readonly databaseCompatibility: string | null;
  readonly schemaVersion: number | null;
  readonly databaseFormatVersion: number | null;
  readonly applicationComposed: boolean;
}

export interface GetStartupDiagnosticsInput {
  readonly status: StartupStatus;
  readonly databaseInitResult: DatabaseInitResult | null;
  readonly applicationComposed: boolean;
}

export function getStartupDiagnostics({
  status,
  databaseInitResult,
  applicationComposed,
}: GetStartupDiagnosticsInput): StartupDiagnostics {
  const health = databaseInitResult?.health ?? null;
  const compatibility = databaseInitResult?.compatibility ?? null;

  return {
    status,
    databaseHealth: health?.status ?? null,
    databaseCompatibility: compatibility?.kind ?? null,
    schemaVersion: health?.schemaVersion ?? null,
    databaseFormatVersion: health?.databaseFormatVersion ?? null,
    applicationComposed,
  };
}
