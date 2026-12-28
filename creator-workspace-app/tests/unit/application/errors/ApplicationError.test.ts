import { describe, expect, it } from 'vitest';
import { ApplicationError } from '@/application/errors/ApplicationError';

describe('ApplicationError', () => {
  it('carries code, safeMessage, and cause', () => {
    const cause = new Error('inner');
    const error = new ApplicationError('NOT_FOUND', 'Not found.', cause);
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe('NOT_FOUND');
    expect(error.safeMessage).toBe('Not found.');
    expect(error.cause).toBe(cause);
    expect(error.name).toBe('ApplicationError');
  });

  it('cause is optional', () => {
    const error = new ApplicationError('VALIDATION_ERROR', 'Invalid input.');
    expect(error.cause).toBeUndefined();
  });
});
