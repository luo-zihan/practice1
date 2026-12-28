import type {
  CreatorAccountOperationalDenialReason,
  CreatorProfileOperationalDenialReason,
  OwnershipDenialReason,
} from '@/domain/policies/creatorPolicies';
import type {
  ContentPlanTopicAssignmentDenialReason,
  ContentSeriesAssignmentDenialReason,
} from '@/domain/policies/contentPolicies';
import type { LifecycleTruthUnavailableReason } from '@/domain/policies/lifecyclePolicies';
import { ApplicationError, type ApplicationErrorCode } from './ApplicationError';

/**
 * Every denial reason any `domain/policies/` function can produce, unioned in one place so
 * `REASON_CODE_MAP` below is checked exhaustively by the compiler (`Record<PolicyDenialReason, ...>`
 * fails to compile if a new reason is added to a policy without a mapping here). Policies
 * themselves never import `ApplicationError` — this file is the one place a policy reason gets
 * translated at the application boundary, same pattern as `mapDomainErrorToApplicationError.ts`.
 * See P5.8 spec §15.
 */
export type PolicyDenialReason =
  | CreatorProfileOperationalDenialReason
  | CreatorAccountOperationalDenialReason
  | OwnershipDenialReason
  | ContentSeriesAssignmentDenialReason
  | ContentPlanTopicAssignmentDenialReason
  | LifecycleTruthUnavailableReason;

const REASON_CODE_MAP: Record<PolicyDenialReason, ApplicationErrorCode> = {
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

/** Translates a `domain/policies/` denial `reason` into an `ApplicationError` a use case can put in a `Result`. `reason` is reused verbatim as `safeMessage` — it is already an enum-like code, never user content, same convention as `mapDomainErrorToApplicationError.ts` reusing `DomainValidationError.code`. */
export function mapPolicyDenialToApplicationError(reason: PolicyDenialReason): ApplicationError {
  return new ApplicationError(REASON_CODE_MAP[reason], reason);
}
