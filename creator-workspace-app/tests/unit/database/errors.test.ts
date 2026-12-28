import { describe, expect, it } from 'vitest';
import { DatabaseError, toDatabaseError } from '@/database/errors';

describe('DatabaseError / toDatabaseError', () => {
  it('never exposes the raw cause message as safeMessage', () => {
    const cause = new Error('SQLITE_ERROR: near "SELCT": syntax error at column 42, table users');
    const error = toDatabaseError('MIGRATION_FAILED', cause);

    expect(error).toBeInstanceOf(DatabaseError);
    expect(error.code).toBe('MIGRATION_FAILED');
    expect(error.safeMessage).not.toContain('SQLITE_ERROR');
    expect(error.safeMessage).not.toContain('SELCT');
    expect(error.cause).toBe(cause);
  });

  it('produces a distinct safe message per error code', () => {
    const codes = [
      'OPEN_FAILED',
      'METADATA_CORRUPTED',
      'INCOMPATIBLE_DATABASE',
      'MIGRATION_PREFLIGHT_FAILED',
      'MIGRATION_FAILED',
      'TRANSACTION_FAILED',
      'HEALTH_CHECK_FAILED',
      'UNKNOWN',
    ] as const;
    const messages = codes.map((code) => toDatabaseError(code, new Error('x')).safeMessage);
    expect(new Set(messages).size).toBe(codes.length);
  });

  it('passes an existing DatabaseError through unchanged instead of double-wrapping', () => {
    const original = new DatabaseError(
      'OPEN_FAILED',
      'Could not open the local database.',
      new Error('inner'),
    );
    const wrapped = toDatabaseError('UNKNOWN', original);
    expect(wrapped).toBe(original);
    expect(wrapped.code).toBe('OPEN_FAILED');
  });
});
