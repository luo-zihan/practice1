import { describe, expect, it } from 'vitest';
import { createCreatorAccount, createCreatorProfile } from '@/domain/creator/factories';
import type { CreatorAccount, CreatorAccountStatus } from '@/domain/creator/CreatorAccount';
import type { CreatorProfile, CreatorProfileStatus } from '@/domain/creator/CreatorProfile';
import { toCreatorAccountId, toCreatorProfileId } from '@/domain/creator/ids';
import { createContentSeries } from '@/domain/content/factories';
import type { ContentSeries, ContentSeriesStatus } from '@/domain/content/ContentSeries';
import { createTopic } from '@/domain/discovery/factories';
import type { Topic, TopicStatus } from '@/domain/discovery/Topic';
import {
  evaluateContentPlanAccountEligibility,
  evaluateContentPlanSeriesAssignment,
  evaluateContentPlanTopicAssignment,
  evaluateContentSeriesAccountEligibility,
  type ContentPlanOwnership,
} from '@/domain/policies/contentPolicies';

const PROFILE_1 = toCreatorProfileId('profile-1');
const PROFILE_2 = toCreatorProfileId('profile-2');
const ACCOUNT_1 = toCreatorAccountId('account-1');
const ACCOUNT_2 = toCreatorAccountId('account-2');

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
  creatorProfileId = PROFILE_1,
): CreatorAccount {
  const account = createCreatorAccount({
    creatorProfileId,
    name: 'Main',
    platformKind: 'TIKTOK',
  });
  return { ...account, status, deletedAt };
}

function buildSeries(
  status: ContentSeriesStatus,
  deletedAt: string | null = null,
  creatorProfileId = PROFILE_1,
  creatorAccountId = ACCOUNT_1,
): ContentSeries {
  const series = createContentSeries({ creatorProfileId, creatorAccountId, name: 'Series' });
  return { ...series, status, deletedAt };
}

function buildTopic(
  status: TopicStatus,
  deletedAt: string | null = null,
  creatorProfileId = PROFILE_1,
  creatorAccountId: Topic['creatorAccountId'] = ACCOUNT_1,
): Topic {
  const topic = createTopic({ creatorProfileId, creatorAccountId, title: 'Topic' });
  return { ...topic, status, deletedAt };
}

const PLAN_OWNERSHIP: ContentPlanOwnership = {
  creatorProfileId: PROFILE_1,
  creatorAccountId: ACCOUNT_1,
};

describe('evaluateContentSeriesAccountEligibility (P5.8)', () => {
  it('allows an ACTIVE profile with an owned, eligible ACTIVE account', () => {
    const decision = evaluateContentSeriesAccountEligibility({
      creatorProfileId: PROFILE_1,
      profile: buildProfile('ACTIVE'),
      account: buildAccount('ACTIVE'),
    });
    expect(decision.allowed).toBe(true);
  });

  it('allows a PAUSED account (CREATE_SERIES not gated by PAUSED)', () => {
    const decision = evaluateContentSeriesAccountEligibility({
      creatorProfileId: PROFILE_1,
      profile: buildProfile('ACTIVE'),
      account: buildAccount('PAUSED'),
    });
    expect(decision.allowed).toBe(true);
  });

  it('rejects when the Profile is archived, before ever looking at the Account', () => {
    const decision = evaluateContentSeriesAccountEligibility({
      creatorProfileId: PROFILE_1,
      profile: buildProfile('ARCHIVED'),
      account: buildAccount('ARCHIVED'),
    });
    expect(decision).toEqual({ allowed: false, reason: 'PROFILE_ARCHIVED' });
  });

  it('rejects a cross-profile account with OWNERSHIP_MISMATCH', () => {
    const decision = evaluateContentSeriesAccountEligibility({
      creatorProfileId: PROFILE_2,
      profile: buildProfile('ACTIVE'),
      account: buildAccount('ACTIVE'),
    });
    expect(decision).toEqual({ allowed: false, reason: 'OWNERSHIP_MISMATCH' });
  });

  it('rejects an archived account with ACCOUNT_ARCHIVED', () => {
    const decision = evaluateContentSeriesAccountEligibility({
      creatorProfileId: PROFILE_1,
      profile: buildProfile('ACTIVE'),
      account: buildAccount('ARCHIVED'),
    });
    expect(decision).toEqual({ allowed: false, reason: 'ACCOUNT_ARCHIVED' });
  });
});

describe('evaluateContentPlanAccountEligibility (P5.8)', () => {
  it('allows an ACTIVE profile with an owned, eligible PAUSED account', () => {
    const decision = evaluateContentPlanAccountEligibility({
      creatorProfileId: PROFILE_1,
      profile: buildProfile('ACTIVE'),
      account: buildAccount('PAUSED'),
    });
    expect(decision.allowed).toBe(true);
  });

  it('rejects a deleted profile with PROFILE_DELETED', () => {
    const decision = evaluateContentPlanAccountEligibility({
      creatorProfileId: PROFILE_1,
      profile: buildProfile('ACTIVE', '2026-01-01T00:00:00.000Z'),
      account: buildAccount('ACTIVE'),
    });
    expect(decision).toEqual({ allowed: false, reason: 'PROFILE_DELETED' });
  });

  it('rejects a deleted account with ACCOUNT_DELETED', () => {
    const decision = evaluateContentPlanAccountEligibility({
      creatorProfileId: PROFILE_1,
      profile: buildProfile('ACTIVE'),
      account: buildAccount('ACTIVE', '2026-01-01T00:00:00.000Z'),
    });
    expect(decision).toEqual({ allowed: false, reason: 'ACCOUNT_DELETED' });
  });
});

describe('evaluateContentPlanSeriesAssignment (P5.8) — new-assignment eligibility only', () => {
  it('allows a same-Profile, same-Account, ACTIVE Series', () => {
    const decision = evaluateContentPlanSeriesAssignment(PLAN_OWNERSHIP, buildSeries('ACTIVE'));
    expect(decision.allowed).toBe(true);
  });

  it('rejects a deleted Series with SERIES_DELETED, checked before profile/account mismatch', () => {
    const decision = evaluateContentPlanSeriesAssignment(
      PLAN_OWNERSHIP,
      buildSeries('ACTIVE', '2026-01-01T00:00:00.000Z', PROFILE_2, ACCOUNT_2),
    );
    expect(decision).toEqual({ allowed: false, reason: 'SERIES_DELETED' });
  });

  it('rejects a Series belonging to a different Profile with SERIES_PROFILE_MISMATCH', () => {
    const decision = evaluateContentPlanSeriesAssignment(
      PLAN_OWNERSHIP,
      buildSeries('ACTIVE', null, PROFILE_2, ACCOUNT_1),
    );
    expect(decision).toEqual({ allowed: false, reason: 'SERIES_PROFILE_MISMATCH' });
  });

  it('rejects a Series belonging to a different Account (same Profile) with SERIES_ACCOUNT_MISMATCH', () => {
    const decision = evaluateContentPlanSeriesAssignment(
      PLAN_OWNERSHIP,
      buildSeries('ACTIVE', null, PROFILE_1, ACCOUNT_2),
    );
    expect(decision).toEqual({ allowed: false, reason: 'SERIES_ACCOUNT_MISMATCH' });
  });

  it('rejects an ARCHIVED Series with SERIES_ARCHIVED', () => {
    const decision = evaluateContentPlanSeriesAssignment(PLAN_OWNERSHIP, buildSeries('ARCHIVED'));
    expect(decision).toEqual({ allowed: false, reason: 'SERIES_ARCHIVED' });
  });
});

describe('evaluateContentPlanTopicAssignment (P5.8) — deliberately no archived check', () => {
  it('allows a same-Profile, same-Account, ARCHIVED Topic (Topic references are not archive-gated)', () => {
    const decision = evaluateContentPlanTopicAssignment(PLAN_OWNERSHIP, buildTopic('ARCHIVED'));
    expect(decision.allowed).toBe(true);
  });

  it('allows a cross-account Topic (creatorAccountId: null)', () => {
    const decision = evaluateContentPlanTopicAssignment(
      PLAN_OWNERSHIP,
      buildTopic('ACTIVE', null, PROFILE_1, null),
    );
    expect(decision.allowed).toBe(true);
  });

  it('rejects a deleted Topic with TOPIC_DELETED, checked before profile/account mismatch', () => {
    const decision = evaluateContentPlanTopicAssignment(
      PLAN_OWNERSHIP,
      buildTopic('ACTIVE', '2026-01-01T00:00:00.000Z', PROFILE_2, ACCOUNT_2),
    );
    expect(decision).toEqual({ allowed: false, reason: 'TOPIC_DELETED' });
  });

  it('rejects a Topic belonging to a different Profile with TOPIC_PROFILE_MISMATCH', () => {
    const decision = evaluateContentPlanTopicAssignment(
      PLAN_OWNERSHIP,
      buildTopic('ACTIVE', null, PROFILE_2, ACCOUNT_1),
    );
    expect(decision).toEqual({ allowed: false, reason: 'TOPIC_PROFILE_MISMATCH' });
  });

  it('rejects a Topic already assigned to a different Account with TOPIC_ACCOUNT_MISMATCH', () => {
    const decision = evaluateContentPlanTopicAssignment(
      PLAN_OWNERSHIP,
      buildTopic('ACTIVE', null, PROFILE_1, ACCOUNT_2),
    );
    expect(decision).toEqual({ allowed: false, reason: 'TOPIC_ACCOUNT_MISMATCH' });
  });
});
