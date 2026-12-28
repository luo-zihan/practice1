import { describe, expect, it } from 'vitest';
import { DatabaseError, type DatabaseErrorCode } from '@/database/errors';
import { ApplicationError } from '@/application/errors/ApplicationError';
import {
  isDatabaseError,
  mapDatabaseErrorToApplicationError,
} from '@/application/errors/mapDatabaseErrorToApplicationError';

describe('mapDatabaseErrorToApplicationError', () => {
  it('produces an ApplicationError, keeping the original DatabaseError as cause', () => {
    const dbError = new DatabaseError('MIGRATION_FAILED', 'Could not update the local database.');
    const appError = mapDatabaseErrorToApplicationError(dbError);
    expect(appError).toBeInstanceOf(ApplicationError);
    expect(appError.cause).toBe(dbError);
  });

  it('reuses DatabaseError.safeMessage verbatim (already vetted safe)', () => {
    const dbError = new DatabaseError(
      'HEALTH_CHECK_FAILED',
      'The local database is not responding correctly.',
    );
    const appError = mapDatabaseErrorToApplicationError(dbError);
    expect(appError.safeMessage).toBe(dbError.safeMessage);
  });

  it('maps INCOMPATIBLE_DATABASE to the matching ApplicationErrorCode (passthrough, not generic PERSISTENCE_ERROR)', () => {
    const dbError = new DatabaseError('INCOMPATIBLE_DATABASE', 'x');
    const appError = mapDatabaseErrorToApplicationError(dbError);
    expect(appError.code).toBe('INCOMPATIBLE_DATABASE');
  });

  it('maps UNKNOWN to UNKNOWN', () => {
    const dbError = new DatabaseError('UNKNOWN', 'x');
    expect(mapDatabaseErrorToApplicationError(dbError).code).toBe('UNKNOWN');
  });

  const persistenceCodes: DatabaseErrorCode[] = [
    'OPEN_FAILED',
    'METADATA_CORRUPTED',
    'MIGRATION_PREFLIGHT_FAILED',
    'MIGRATION_FAILED',
    'TRANSACTION_FAILED',
    'HEALTH_CHECK_FAILED',
  ];

  for (const code of persistenceCodes) {
    it(`maps ${code} to the generic PERSISTENCE_ERROR application code`, () => {
      const dbError = new DatabaseError(code, 'x');
      expect(mapDatabaseErrorToApplicationError(dbError).code).toBe('PERSISTENCE_ERROR');
    });
  }

  it('isDatabaseError() narrows unknown values without importing expo-sqlite/drizzle', () => {
    expect(isDatabaseError(new DatabaseError('UNKNOWN', 'x'))).toBe(true);
    expect(isDatabaseError(new Error('plain'))).toBe(false);
    expect(isDatabaseError('not an error')).toBe(false);
  });
});
