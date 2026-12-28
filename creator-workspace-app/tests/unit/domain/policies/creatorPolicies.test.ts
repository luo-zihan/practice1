import { describe, expect, it } from 'vitest';
import { createCreatorAccount, createCreatorProfile } from '@/domain/creator/factories';
import type { CreatorAccount, CreatorAccountStatus } from '@/domain/creator/CreatorAccount';
import type { CreatorProfile, CreatorProfileStatus } from '@/domain/creator/CreatorProfile';
import { toCreatorProfileId } from '@/domain/creator/ids';
import {
  canCreateCreatorAccount,
  evaluateAccountForCapability,
  evaluateCreatorAccountOperationalEligibility,
  evaluateCreatorProfileOperational,
  evaluateProfileAccountOwnership,
  type CreatorAccountCapability,
} from '@/domain/policies/creatorPolicies';

function buildProfile(
  status: CreatorProfileStatus,
  deletedAt: string | null = null,
): CreatorProfile {
  const profile = createCreatorProfile({ displayName: 'Ada' });
  return { ...profile, status, deletedAt };
}

function buildAccount(
  status: CreatorAccountStatus,
  deletedAt: string | null = null,
): CreatorAccount {
  const account = createCreatorAccount({
    creatorProfileId: toCreatorProfileId('profile-1'),
    name: 'Main',
    platformKind: 'TIKTOK',
  });
  return { ...account, status, deletedAt };
}

describe('CreatorProfile operational policy', () => {
  it('1. ACTIVE profile allowed to create a CreatorAccount', () => {
    const decision = canCreateCreatorAccount(buildProfile('ACTIVE'));
    expect(decision.allowed).toBe(true);
  });

  it('2. ARCHIVED profile rejected', () => {
    const decision = canCreateCreatorAccount(buildProfile('ARCHIVED'));
    expect(decision).toEqual({ allowed: false, reason: 'PROFILE_ARCHIVED' });
  });

  it('3. deleted profile rejected', () => {
    const decision = canCreateCreatorAccount(buildProfile('ACTIVE', '2026-01-01T00:00:00.000Z'));
    expect(decision).toEqual({ allowed: false, reason: 'PROFILE_DELETED' });
  });

  it('deleted takes precedence over archived', () => {
    const decision = evaluateCreatorProfileOperational(
      buildProfile('ARCHIVED', '2026-01-01T00:00:00.000Z'),
    );
    expect(decision).toEqual({ allowed: false, reason: 'PROFILE_DELETED' });
  });

  it('canCreateCreatorAccount is the same function as evaluateCreatorProfileOperational', () => {
    expect(canCreateCreatorAccount).toBe(evaluateCreatorProfileOperational);
  });
});

describe('CreatorAccount capability matrix (P5.8 spec §21)', () => {
  const capabilities: CreatorAccountCapability[] = [
    'COLLECT_IDEA',
    'ASSIGN_IDEA',
    'CREATE_TOPIC',
    'CREATE_SERIES',
    'CREATE_CONTENT_PLAN',
  ];

  it.each(capabilities)('4-8. %s: ACTIVE allowed', (capability) => {
    const decision = evaluateCreatorAccountOperationalEligibility(
      buildAccount('ACTIVE'),
      capability,
    );
    expect(decision.allowed).toBe(true);
  });

  it.each(capabilities)('9-13. %s: PAUSED allowed', (capability) => {
    const decision = evaluateCreatorAccountOperationalEligibility(
      buildAccount('PAUSED'),
      capability,
    );
    expect(decision.allowed).toBe(true);
  });

  it.each(capabilities)('14-18. %s: ARCHIVED denied', (capability) => {
    const decision = evaluateCreatorAccountOperationalEligibility(
      buildAccount('ARCHIVED'),
      capability,
    );
    expect(decision).toEqual({ allowed: false, reason: 'ACCOUNT_ARCHIVED' });
  });

  it.each(capabilities)('19-23. %s: deleted denied', (capability) => {
    const decision = evaluateCreatorAccountOperationalEligibility(
      buildAccount('ACTIVE', '2026-01-01T00:00:00.000Z'),
      capability,
    );
    expect(decision).toEqual({ allowed: false, reason: 'ACCOUNT_DELETED' });
  });

  it('PUBLISH_CONTENT: ACTIVE allowed (forward-looking capability, no Use Case calls this yet)', () => {
    const decision = evaluateCreatorAccountOperationalEligibility(
      buildAccount('ACTIVE'),
      'PUBLISH_CONTENT',
    );
    expect(decision.allowed).toBe(true);
  });

  it('PUBLISH_CONTENT: PAUSED denied (unlike every other capability)', () => {
    const decision = evaluateCreatorAccountOperationalEligibility(
      buildAccount('PAUSED'),
      'PUBLISH_CONTENT',
    );
    expect(decision).toEqual({ allowed: false, reason: 'ACCOUNT_NOT_ACTIVE' });
  });

  it('PUBLISH_CONTENT: ARCHIVED denied', () => {
    const decision = evaluateCreatorAccountOperationalEligibility(
      buildAccount('ARCHIVED'),
      'PUBLISH_CONTENT',
    );
    expect(decision).toEqual({ allowed: false, reason: 'ACCOUNT_ARCHIVED' });
  });

  it('deleted takes precedence over archived', () => {
    const decision = evaluateCreatorAccountOperationalEligibility(
      buildAccount('ARCHIVED', '2026-01-01T00:00:00.000Z'),
      'COLLECT_IDEA',
    );
    expect(decision).toEqual({ allowed: false, reason: 'ACCOUNT_DELETED' });
  });
});

describe('Ownership policy', () => {
  it('16. same profile allowed', () => {
    const profileId = toCreatorProfileId('profile-1');
    const account = buildAccount('ACTIVE');
    const decision = evaluateProfileAccountOwnership(profileId, account);
    expect(decision.allowed).toBe(true);
  });

  it('17. different profile denied', () => {
    const profileId = toCreatorProfileId('profile-2');
    const account = buildAccount('ACTIVE');
    const decision = evaluateProfileAccountOwnership(profileId, account);
    expect(decision).toEqual({ allowed: false, reason: 'OWNERSHIP_MISMATCH' });
  });
});

describe('evaluateAccountForCapability (ownership + operational eligibility composed)', () => {
  it('allows a same-profile, ACTIVE account', () => {
    const decision = evaluateAccountForCapability(
      toCreatorProfileId('profile-1'),
      buildAccount('ACTIVE'),
      'CREATE_SERIES',
    );
    expect(decision.allowed).toBe(true);
  });

  it('ownership is checked before operational eligibility', () => {
    const decision = evaluateAccountForCapability(
      toCreatorProfileId('profile-2'),
      buildAccount('ARCHIVED'),
      'CREATE_SERIES',
    );
    expect(decision).toEqual({ allowed: false, reason: 'OWNERSHIP_MISMATCH' });
  });

  it('rejects a same-profile ARCHIVED account', () => {
    const decision = evaluateAccountForCapability(
      toCreatorProfileId('profile-1'),
      buildAccount('ARCHIVED'),
      'CREATE_SERIES',
    );
    expect(decision).toEqual({ allowed: false, reason: 'ACCOUNT_ARCHIVED' });
  });
});
