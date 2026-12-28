import { describe, expect, it } from 'vitest';
import { createCreatorAccount } from '@/domain/creator/factories';
import type { CreatorAccount, CreatorAccountStatus } from '@/domain/creator/CreatorAccount';
import { toCreatorProfileId } from '@/domain/creator/ids';
import { evaluateDiscoveryAccountAssignment } from '@/domain/policies/discoveryPolicies';

const PROFILE_1 = toCreatorProfileId('profile-1');
const PROFILE_2 = toCreatorProfileId('profile-2');

function buildAccount(
  status: CreatorAccountStatus,
  deletedAt: string | null = null,
  creatorProfileId = PROFILE_1,
): CreatorAccount {
  const account = createCreatorAccount({
    creatorProfileId,
    name: 'Main',
    platformKind: 'TIKTOK',
  });
  return { ...account, status, deletedAt };
}

describe('evaluateDiscoveryAccountAssignment (P5.8) — Idea/Topic/TrendTopic account assignment', () => {
  it('defaults to the ASSIGN_IDEA-shaped rule and allows a same-Profile ACTIVE account', () => {
    const decision = evaluateDiscoveryAccountAssignment({
      creatorProfileId: PROFILE_1,
      account: buildAccount('ACTIVE'),
    });
    expect(decision.allowed).toBe(true);
  });

  it('allows a same-Profile PAUSED account (PAUSED is not gated for discovery capabilities)', () => {
    const decision = evaluateDiscoveryAccountAssignment({
      creatorProfileId: PROFILE_1,
      account: buildAccount('PAUSED'),
    });
    expect(decision.allowed).toBe(true);
  });

  it('rejects a cross-profile account with OWNERSHIP_MISMATCH', () => {
    const decision = evaluateDiscoveryAccountAssignment({
      creatorProfileId: PROFILE_2,
      account: buildAccount('ACTIVE'),
    });
    expect(decision).toEqual({ allowed: false, reason: 'OWNERSHIP_MISMATCH' });
  });

  it('rejects an archived account with ACCOUNT_ARCHIVED', () => {
    const decision = evaluateDiscoveryAccountAssignment({
      creatorProfileId: PROFILE_1,
      account: buildAccount('ARCHIVED'),
    });
    expect(decision).toEqual({ allowed: false, reason: 'ACCOUNT_ARCHIVED' });
  });

  it('rejects a deleted account with ACCOUNT_DELETED', () => {
    const decision = evaluateDiscoveryAccountAssignment({
      creatorProfileId: PROFILE_1,
      account: buildAccount('ACTIVE', '2026-01-01T00:00:00.000Z'),
    });
    expect(decision).toEqual({ allowed: false, reason: 'ACCOUNT_DELETED' });
  });

  it('honors an explicit capability override (e.g. COLLECT_IDEA at Idea-creation time)', () => {
    const decision = evaluateDiscoveryAccountAssignment({
      creatorProfileId: PROFILE_1,
      account: buildAccount('ACTIVE'),
      capability: 'COLLECT_IDEA',
    });
    expect(decision.allowed).toBe(true);
  });
});
