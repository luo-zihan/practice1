import type { CreatorAccount } from '../creator/CreatorAccount';
import type { CreatorProfile } from '../creator/CreatorProfile';
import type { CreatorProfileId } from '../creator/ids';
import { allowed, denied, type PolicyDecision } from './types';

export type CreatorProfileOperationalDenialReason = 'PROFILE_ARCHIVED' | 'PROFILE_DELETED';

/**
 * A CreatorProfile must be non-deleted and non-`ARCHIVED` to gain any new child (CreatorAccount,
 * Idea, Topic, TrendTopic, ContentSeries, ContentPlan) — shared by every module's Create*
 * eligibility check, not just CreatorAccount creation. See `README.md` "Operational Eligibility".
 */
export function evaluateCreatorProfileOperational(
  profile: CreatorProfile,
): PolicyDecision<CreatorProfileOperationalDenialReason> {
  if (profile.deletedAt !== null) return denied('PROFILE_DELETED');
  if (profile.status === 'ARCHIVED') return denied('PROFILE_ARCHIVED');
  return allowed;
}

/**
 * Spec-named entry point (P5.8 §3) — identical rule to `evaluateCreatorProfileOperational()`,
 * exported under this name too since "can this Profile gain a new CreatorAccount" is the concrete
 * question `CreateCreatorAccountUseCase` asks.
 */
export const canCreateCreatorAccount = evaluateCreatorProfileOperational;

/**
 * What a CreatorAccount is being used *for* — deliberately not a single `isAccountActive()`,
 * because `PAUSED` means something different depending on the capability (see README "PAUSED
 * Capability Matrix"). `PUBLISH_CONTENT` is a forward-looking capability: no Use Case calls it
 * yet (the Publication domain doesn't exist — see P5.7 README "PUBLISHED / REVIEWED Truth
 * Unavailable"), kept here only so the capability contract is complete when that domain arrives.
 */
export type CreatorAccountCapability =
  | 'COLLECT_IDEA'
  | 'ASSIGN_IDEA'
  | 'CREATE_TOPIC'
  | 'CREATE_SERIES'
  | 'CREATE_CONTENT_PLAN'
  | 'PUBLISH_CONTENT';

export type CreatorAccountOperationalDenialReason =
  'ACCOUNT_ARCHIVED' | 'ACCOUNT_DELETED' | 'ACCOUNT_NOT_ACTIVE';

/**
 * Table (verified P5.7 behavior, unchanged by this P5.8 refactor — see README "PAUSED Capability
 * Matrix" and its table-driven test):
 *
 * ```
 * Capability          | ACTIVE | PAUSED | ARCHIVED | DELETED
 * COLLECT_IDEA         allow    allow    deny       deny
 * ASSIGN_IDEA          allow    allow    deny       deny
 * CREATE_TOPIC         allow    allow    deny       deny
 * CREATE_SERIES        allow    allow    deny       deny
 * CREATE_CONTENT_PLAN  allow    allow    deny       deny
 * PUBLISH_CONTENT      allow    deny     deny       deny   (no Use Case calls this yet)
 * ```
 */
export function evaluateCreatorAccountOperationalEligibility(
  account: CreatorAccount,
  capability: CreatorAccountCapability,
): PolicyDecision<CreatorAccountOperationalDenialReason> {
  if (account.deletedAt !== null) return denied('ACCOUNT_DELETED');
  if (account.status === 'ARCHIVED') return denied('ACCOUNT_ARCHIVED');
  if (capability === 'PUBLISH_CONTENT' && account.status !== 'ACTIVE') {
    return denied('ACCOUNT_NOT_ACTIVE');
  }
  return allowed;
}

export type OwnershipDenialReason = 'OWNERSHIP_MISMATCH';

/** `account.creatorProfileId === profileId` — the one comparison every ownership check ultimately reduces to. Centralized so no Use Case re-implements the string comparison itself (P5.8 spec §5). */
export function evaluateProfileAccountOwnership(
  profileId: CreatorProfileId,
  account: CreatorAccount,
): PolicyDecision<OwnershipDenialReason> {
  return account.creatorProfileId === profileId ? allowed : denied('OWNERSHIP_MISMATCH');
}

export type AccountForCapabilityDenialReason =
  OwnershipDenialReason | CreatorAccountOperationalDenialReason;

/** Composes ownership + operational eligibility — the shape every "use this account for X" check needs: it must belong to the expected Profile AND be operationally eligible for the capability being exercised. */
export function evaluateAccountForCapability(
  profileId: CreatorProfileId,
  account: CreatorAccount,
  capability: CreatorAccountCapability,
): PolicyDecision<AccountForCapabilityDenialReason> {
  const ownership = evaluateProfileAccountOwnership(profileId, account);
  if (!ownership.allowed) return ownership;
  return evaluateCreatorAccountOperationalEligibility(account, capability);
}
