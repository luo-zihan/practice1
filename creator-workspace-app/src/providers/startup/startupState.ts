import type { DatabaseCompatibilityResult, DatabaseError, DatabaseInitResult } from '@/database';

/**
 * Root startup state machine. Discriminated union on purpose (see ARCHITECTURE.md "App
 * Initialization & Composition Root") — never flattened into `isLoading`/`isReady`/`hasError`
 * booleans, which cannot express BLOCKED (database incompatible / corrupted — must never fall
 * into a normal write path) as distinct from FAILED (may be safely retried).
 */
export type StartupStatus = 'UNINITIALIZED' | 'INITIALIZING' | 'READY' | 'FAILED' | 'BLOCKED';

export type StartupErrorCode =
  'DATABASE_OPEN_FAILED' | 'MIGRATION_FAILED' | 'APPLICATION_COMPOSITION_FAILED' | 'UNKNOWN';

/**
 * Startup-boundary error. Deliberately carries only a `code` — never a message string — so the
 * UI is forced to resolve display text through i18n (`startup.failed.*`) instead of ever
 * rendering an infrastructure-authored string. `cause` is for development logging only (see
 * src/lib/logger), never rendered.
 */
export class StartupError {
  readonly code: StartupErrorCode;
  readonly cause?: unknown;

  constructor(code: StartupErrorCode, cause?: unknown) {
    this.code = code;
    this.cause = cause;
  }
}

export type StartupBlockedReasonCode =
  | 'INCOMPATIBLE_NEWER_DATABASE'
  | 'INCOMPATIBLE_FORMAT'
  | 'METADATA_CORRUPTED'
  | 'MIGRATION_PREFLIGHT_FAILED';

/** Same shape/rules as StartupError, kept as a distinct type so FAILED and BLOCKED can never be confused at the type level — a BLOCKED reason must never be handed to retryable-FAILED UI copy. */
export class StartupBlockedReason {
  readonly code: StartupBlockedReasonCode;
  readonly cause?: unknown;

  constructor(code: StartupBlockedReasonCode, cause?: unknown) {
    this.code = code;
    this.cause = cause;
  }
}

export type StartupState =
  | { readonly status: 'UNINITIALIZED' }
  | { readonly status: 'INITIALIZING' }
  | { readonly status: 'READY'; readonly initializedAt: number }
  | { readonly status: 'FAILED'; readonly error: StartupError }
  | { readonly status: 'BLOCKED'; readonly reason: StartupBlockedReason };

function toBlockedReason(
  error: DatabaseError,
  compatibility: DatabaseCompatibilityResult | undefined,
): StartupBlockedReason | null {
  if (error.code === 'METADATA_CORRUPTED') {
    return new StartupBlockedReason('METADATA_CORRUPTED', error);
  }
  if (error.code === 'INCOMPATIBLE_DATABASE') {
    if (compatibility?.kind === 'INCOMPATIBLE_FORMAT') {
      return new StartupBlockedReason('INCOMPATIBLE_FORMAT', error);
    }
    // Default to the newer-database framing — the common real-world cause of INCOMPATIBLE_DATABASE
    // (see checkDatabaseCompatibility's `ahead` branch) — rather than assuming format mismatch.
    return new StartupBlockedReason('INCOMPATIBLE_NEWER_DATABASE', error);
  }
  if (error.code === 'MIGRATION_PREFLIGHT_FAILED') {
    // A manifest defect, not a transient condition — re-running initializeDatabase() would hit
    // the exact same deterministic failure, so this is a BLOCKED reason, not a retryable FAILED.
    return new StartupBlockedReason('MIGRATION_PREFLIGHT_FAILED', error);
  }
  return null;
}

function toStartupError(error: DatabaseError): StartupError {
  switch (error.code) {
    case 'OPEN_FAILED':
      return new StartupError('DATABASE_OPEN_FAILED', error);
    case 'MIGRATION_FAILED':
      return new StartupError('MIGRATION_FAILED', error);
    default:
      return new StartupError('UNKNOWN', error);
  }
}

/**
 * Maps a completed `initializeDatabase()` result to a startup-boundary state. Only ever called
 * with `state: 'READY' | 'FAILED'` — `UNINITIALIZED`/`INITIALIZING` are the provider's own
 * transient states before this runs, not something `DatabaseInitResult` produces.
 */
export function mapDatabaseResultToStartupState(result: DatabaseInitResult): StartupState {
  if (result.state === 'READY') {
    return { status: 'READY', initializedAt: Date.now() };
  }

  // lifecycle.ts always attaches `error` when state is 'FAILED' (see fail() / the migration and
  // health-check failure branches in runInitialization()).
  const error = result.error as DatabaseError;
  const blockedReason = toBlockedReason(error, result.compatibility);
  if (blockedReason) {
    return { status: 'BLOCKED', reason: blockedReason };
  }
  return { status: 'FAILED', error: toStartupError(error) };
}

/** Application composition (createApplication()) failed after a successful database READY. */
export function applicationCompositionFailure(cause: unknown): StartupState {
  return { status: 'FAILED', error: new StartupError('APPLICATION_COMPOSITION_FAILED', cause) };
}

/** Fallback for a truly unexpected throw from the startup pipeline itself (not a typed DatabaseError/ApplicationError). */
export function unknownStartupFailure(cause: unknown): StartupState {
  return { status: 'FAILED', error: new StartupError('UNKNOWN', cause) };
}
