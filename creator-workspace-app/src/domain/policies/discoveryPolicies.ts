import type { CreatorAccount } from '../creator/CreatorAccount';
import type { CreatorProfileId } from '../creator/ids';
import {
  evaluateAccountForCapability,
  type AccountForCapabilityDenialReason,
  type CreatorAccountCapability,
} from './creatorPolicies';
import type { PolicyDecision } from './types';

export interface DiscoveryAccountAssignmentInput {
  readonly creatorProfileId: CreatorProfileId;
  readonly account: CreatorAccount;
  /** Defaults to `'ASSIGN_IDEA'` — the shape shared by Idea/Topic account assignment. Pass `'COLLECT_IDEA'`/`'CREATE_TOPIC'` for the creation-time equivalent when the caller wants a more specific capability recorded. */
  readonly capability?: CreatorAccountCapability;
}

/**
 * Shared by every Idea/Topic/TrendTopic flow that touches a CreatorAccount (create-with-account,
 * AssignIdeaAccount, AssignTopicAccount) — all use the identical rule (ACTIVE/PAUSED allowed,
 * ARCHIVED/deleted denied), see P5.8 spec §6 and `creatorPolicies.ts`'s capability matrix.
 */
export function evaluateDiscoveryAccountAssignment(
  input: DiscoveryAccountAssignmentInput,
): PolicyDecision<AccountForCapabilityDenialReason> {
  return evaluateAccountForCapability(
    input.creatorProfileId,
    input.account,
    input.capability ?? 'ASSIGN_IDEA',
  );
}
