import { describe, expect, it } from 'vitest';
import { DatabaseError } from '@/database/errors';
import type { DatabaseInitResult } from '@/database/lifecycle';
import {
  applicationCompositionFailure,
  mapDatabaseResultToStartupState,
  StartupBlockedReason,
  StartupError,
  unknownStartupFailure,
} from '@/providers/startup/startupState';

function readyResult(): DatabaseInitResult {
  return { state: 'READY' };
}

function failedResult(
  error: DatabaseError,
  compatibility?: DatabaseInitResult['compatibility'],
): DatabaseInitResult {
  return { state: 'FAILED', error, ...(compatibility ? { compatibility } : {}) };
}

describe('mapDatabaseResultToStartupState', () => {
  it('maps a READY database result to READY with a numeric initializedAt', () => {
    const before = Date.now();
    const state = mapDatabaseResultToStartupState(readyResult());
    const after = Date.now();

    expect(state.status).toBe('READY');
    if (state.status === 'READY') {
      expect(state.initializedAt).toBeGreaterThanOrEqual(before);
      expect(state.initializedAt).toBeLessThanOrEqual(after);
    }
  });

  it('maps OPEN_FAILED to a retryable FAILED state', () => {
    const error = new DatabaseError('OPEN_FAILED', 'Could not open the local database.');
    const state = mapDatabaseResultToStartupState(failedResult(error));

    expect(state.status).toBe('FAILED');
    if (state.status === 'FAILED') {
      expect(state.error).toBeInstanceOf(StartupError);
      expect(state.error.code).toBe('DATABASE_OPEN_FAILED');
      expect(state.error.cause).toBe(error);
    }
  });

  it('maps a transient MIGRATION_FAILED to a retryable FAILED state', () => {
    const error = new DatabaseError('MIGRATION_FAILED', 'Could not update the local database.');
    const state = mapDatabaseResultToStartupState(failedResult(error));

    expect(state.status).toBe('FAILED');
    if (state.status === 'FAILED') {
      expect(state.error.code).toBe('MIGRATION_FAILED');
    }
  });

  it('maps an unclassified DatabaseError code to FAILED/UNKNOWN', () => {
    const error = new DatabaseError('HEALTH_CHECK_FAILED', 'not responding');
    const state = mapDatabaseResultToStartupState(failedResult(error));

    expect(state.status).toBe('FAILED');
    if (state.status === 'FAILED') {
      expect(state.error.code).toBe('UNKNOWN');
    }
  });

  it('maps INCOMPATIBLE_DATABASE + compatibility INCOMPATIBLE_NEWER_DATABASE to BLOCKED/INCOMPATIBLE_NEWER_DATABASE', () => {
    const error = new DatabaseError('INCOMPATIBLE_DATABASE', 'not compatible');
    const state = mapDatabaseResultToStartupState(
      failedResult(error, { kind: 'INCOMPATIBLE_NEWER_DATABASE', reason: 'ahead' }),
    );

    expect(state.status).toBe('BLOCKED');
    if (state.status === 'BLOCKED') {
      expect(state.reason).toBeInstanceOf(StartupBlockedReason);
      expect(state.reason.code).toBe('INCOMPATIBLE_NEWER_DATABASE');
    }
  });

  it('maps INCOMPATIBLE_DATABASE + compatibility INCOMPATIBLE_FORMAT to BLOCKED/INCOMPATIBLE_FORMAT', () => {
    const error = new DatabaseError('INCOMPATIBLE_DATABASE', 'not compatible');
    const state = mapDatabaseResultToStartupState(
      failedResult(error, { kind: 'INCOMPATIBLE_FORMAT', reason: 'format mismatch' }),
    );

    expect(state.status).toBe('BLOCKED');
    if (state.status === 'BLOCKED') {
      expect(state.reason.code).toBe('INCOMPATIBLE_FORMAT');
    }
  });

  it('maps INCOMPATIBLE_DATABASE with no compatibility detail to BLOCKED/INCOMPATIBLE_NEWER_DATABASE (safe default)', () => {
    const error = new DatabaseError('INCOMPATIBLE_DATABASE', 'not compatible');
    const state = mapDatabaseResultToStartupState(failedResult(error));

    expect(state.status).toBe('BLOCKED');
    if (state.status === 'BLOCKED') {
      expect(state.reason.code).toBe('INCOMPATIBLE_NEWER_DATABASE');
    }
  });

  it('maps METADATA_CORRUPTED to BLOCKED/METADATA_CORRUPTED', () => {
    const error = new DatabaseError('METADATA_CORRUPTED', 'metadata missing or inconsistent');
    const state = mapDatabaseResultToStartupState(failedResult(error));

    expect(state.status).toBe('BLOCKED');
    if (state.status === 'BLOCKED') {
      expect(state.reason.code).toBe('METADATA_CORRUPTED');
    }
  });

  it('maps MIGRATION_PREFLIGHT_FAILED to BLOCKED/MIGRATION_PREFLIGHT_FAILED, not a retryable FAILED', () => {
    const error = new DatabaseError('MIGRATION_PREFLIGHT_FAILED', 'manifest defect');
    const state = mapDatabaseResultToStartupState(failedResult(error));

    expect(state.status).toBe('BLOCKED');
    if (state.status === 'BLOCKED') {
      expect(state.reason.code).toBe('MIGRATION_PREFLIGHT_FAILED');
    }
  });

  it('never produces a StartupError for a BLOCKED case and vice versa (types stay distinct)', () => {
    const blockedError = new DatabaseError('METADATA_CORRUPTED', 'x');
    const state = mapDatabaseResultToStartupState(failedResult(blockedError));
    expect(state.status).toBe('BLOCKED');
    if (state.status === 'BLOCKED') {
      expect(state.reason).not.toBeInstanceOf(StartupError);
    }
  });
});

describe('applicationCompositionFailure', () => {
  it('produces a retryable FAILED state tagged APPLICATION_COMPOSITION_FAILED', () => {
    const cause = new Error('constructor threw');
    const state = applicationCompositionFailure(cause);

    expect(state.status).toBe('FAILED');
    if (state.status === 'FAILED') {
      expect(state.error.code).toBe('APPLICATION_COMPOSITION_FAILED');
      expect(state.error.cause).toBe(cause);
    }
  });
});

describe('unknownStartupFailure', () => {
  it('produces a FAILED state tagged UNKNOWN', () => {
    const state = unknownStartupFailure('anything');
    expect(state.status).toBe('FAILED');
    if (state.status === 'FAILED') {
      expect(state.error.code).toBe('UNKNOWN');
    }
  });
});
