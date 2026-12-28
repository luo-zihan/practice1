import { describe, expect, it } from 'vitest';
import { DomainValidationError } from '@/domain/errors';
import {
  createCreatorAccountId,
  createCreatorProfileId,
  toCreatorAccountId,
  toCreatorProfileId,
  type CreatorAccountId,
  type CreatorProfileId,
} from '@/domain/creator/ids';

describe('branded ids', () => {
  it('createCreatorProfileId uses the injected generator', () => {
    const id = createCreatorProfileId({ generate: () => 'fixed-profile-id' });
    expect(id).toBe('fixed-profile-id');
  });

  it('createCreatorAccountId uses the injected generator', () => {
    const id = createCreatorAccountId({ generate: () => 'fixed-account-id' });
    expect(id).toBe('fixed-account-id');
  });

  it('createCreatorProfileId defaults to a real UUID generator when none is injected', () => {
    const id = createCreatorProfileId();
    expect(typeof id).toBe('string');
    expect((id as string).length).toBeGreaterThan(0);
  });

  it('toCreatorProfileId trims and re-brands a persisted string', () => {
    expect(toCreatorProfileId('  abc-123  ')).toBe('abc-123');
  });

  it('toCreatorProfileId rejects an empty string', () => {
    expect(() => toCreatorProfileId('')).toThrow(DomainValidationError);
    expect(() => toCreatorProfileId('   ')).toThrow(DomainValidationError);
  });

  it('toCreatorAccountId rejects an empty string', () => {
    expect(() => toCreatorAccountId('')).toThrow(DomainValidationError);
  });

  it('id validation errors use the INVALID_ID code', () => {
    try {
      toCreatorProfileId('');
    } catch (error) {
      expect((error as DomainValidationError).code).toBe('INVALID_ID');
    }
  });

  it('31. CreatorProfileId and CreatorAccountId are structurally distinct at compile time', () => {
    const profileId: CreatorProfileId = toCreatorProfileId('profile-1');
    const accountId: CreatorAccountId = toCreatorAccountId('account-1');

    // @ts-expect-error a CreatorAccountId must never be assignable where a CreatorProfileId is expected, even though both are plain strings at runtime.
    const wrongAssignment: CreatorProfileId = accountId;
    void wrongAssignment;

    // Runtime confirmation that both are, underneath the brand, plain strings with the expected values.
    expect(profileId as string).toBe('profile-1');
    expect(accountId as string).toBe('account-1');
  });
});
