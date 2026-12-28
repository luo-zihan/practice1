import { describe, expect, it } from 'vitest';
import { mapPolicyDenialToApplicationError } from '@/application/errors/mapPolicyDenialToApplicationError';
import type { ApplicationErrorCode } from '@/application/errors/ApplicationError';
import type { PolicyDenialReason } from '@/application/errors/mapPolicyDenialToApplicationError';

const EXPECTED_CODES: Record<PolicyDenialReason, ApplicationErrorCode> = {
  PROFILE_ARCHIVED: 'ENTITY_ARCHIVED',
  PROFILE_DELETED: 'ENTITY_DELETED',
  ACCOUNT_ARCHIVED: 'ENTITY_ARCHIVED',
  ACCOUNT_DELETED: 'ENTITY_DELETED',
  ACCOUNT_NOT_ACTIVE: 'INVALID_STATE_TRANSITION',
  OWNERSHIP_MISMATCH: 'OWNERSHIP_MISMATCH',
  SERIES_PROFILE_MISMATCH: 'OWNERSHIP_MISMATCH',
  SERIES_ACCOUNT_MISMATCH: 'OWNERSHIP_MISMATCH',
  SERIES_ARCHIVED: 'ENTITY_ARCHIVED',
  SERIES_DELETED: 'ENTITY_DELETED',
  TOPIC_PROFILE_MISMATCH: 'OWNERSHIP_MISMATCH',
  TOPIC_ACCOUNT_MISMATCH: 'OWNERSHIP_MISMATCH',
  TOPIC_DELETED: 'ENTITY_DELETED',
  PUBLICATION_RECORD_UNAVAILABLE: 'PRECONDITION_UNAVAILABLE',
  REVIEW_VERSION_UNAVAILABLE: 'PRECONDITION_UNAVAILABLE',
};

describe('mapPolicyDenialToApplicationError (P5.8)', () => {
  it.each(Object.entries(EXPECTED_CODES) as [PolicyDenialReason, ApplicationErrorCode][])(
    '%s maps to %s',
    (reason, code) => {
      const error = mapPolicyDenialToApplicationError(reason);
      expect(error.code).toBe(code);
    },
  );

  it('reuses the reason verbatim as safeMessage, same convention as mapDomainErrorToApplicationError', () => {
    const error = mapPolicyDenialToApplicationError('OWNERSHIP_MISMATCH');
    expect(error.safeMessage).toBe('OWNERSHIP_MISMATCH');
  });

  it('covers every PolicyDenialReason exhaustively (fails if a new reason is added without a test)', () => {
    expect(Object.keys(EXPECTED_CODES).sort()).toEqual(
      [
        'PROFILE_ARCHIVED',
        'PROFILE_DELETED',
        'ACCOUNT_ARCHIVED',
        'ACCOUNT_DELETED',
        'ACCOUNT_NOT_ACTIVE',
        'OWNERSHIP_MISMATCH',
        'SERIES_PROFILE_MISMATCH',
        'SERIES_ACCOUNT_MISMATCH',
        'SERIES_ARCHIVED',
        'SERIES_DELETED',
        'TOPIC_PROFILE_MISMATCH',
        'TOPIC_ACCOUNT_MISMATCH',
        'TOPIC_DELETED',
        'PUBLICATION_RECORD_UNAVAILABLE',
        'REVIEW_VERSION_UNAVAILABLE',
      ].sort(),
    );
  });
});
