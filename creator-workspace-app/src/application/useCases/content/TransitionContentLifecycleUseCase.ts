import { ApplicationError } from '@/application/errors/ApplicationError';
import { mapPolicyDenialToApplicationError } from '@/application/errors/mapPolicyDenialToApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { ContentLifecycleStage, ContentPlan } from '@/domain/content/ContentPlan';
import type { ContentPlanId } from '@/domain/content/ids';
import {
  transitionContentLifecycle,
  type ContentLifecycleTransitionErrorCode,
} from '@/domain/content/lifecycle';
import { evaluateLifecycleTruthAvailability } from '@/domain/policies/lifecyclePolicies';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadContentPlan, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface TransitionContentLifecycleInput {
  readonly contentPlanId: ContentPlanId;
  readonly targetStage: ContentLifecycleStage;
}

export interface TransitionContentLifecycleUseCase {
  execute(input: TransitionContentLifecycleInput): Promise<Result<ContentPlan, ApplicationError>>;
}

const LIFECYCLE_ERROR_CODE_MAP: Record<
  ContentLifecycleTransitionErrorCode,
  ApplicationError['code']
> = {
  DELETED_ENTITY_MUTATION: 'ENTITY_DELETED',
  RECORD_STATUS_BLOCKS_TRANSITION: 'INVALID_STATE_TRANSITION',
  INVALID_LIFECYCLE_TRANSITION: 'INVALID_STATE_TRANSITION',
  UNKNOWN_LIFECYCLE: 'VALIDATION_ERROR',
  // Defensive only — the PUBLISHED/REVIEWED short-circuit below means the domain engine is never
  // actually called with a target that could produce these two codes this milestone.
  PUBLISH_PRECONDITION_NOT_MET: 'PRECONDITION_NOT_MET',
  REVIEW_PRECONDITION_NOT_MET: 'PRECONDITION_NOT_MET',
};

/**
 * The application-layer gate the P5.7 spec requires (see ../../README.md "PUBLISHED / REVIEWED
 * Truth Unavailable"), now backed by the P5.8 `evaluateLifecycleTruthAvailability()` policy
 * (`domain/policies/lifecyclePolicies.ts`): `PublicationRecord`/`ReviewVersion` repositories do
 * not exist yet, so there is no canonical truth to check `hasValidPublicationRecord`/
 * `hasCompletedReviewVersion` against. **This use case's input type has no such fields at all** —
 * a caller cannot fabricate "yes it's published" the way the P5.4 domain engine's
 * `ContentLifecycleTransitionContext` technically allows. Any transition whose *target* is
 * `PUBLISHED` or `REVIEWED` is rejected here with `PRECONDITION_UNAVAILABLE`, unconditionally —
 * including rollback edges the domain graph itself wouldn't otherwise gate (e.g.
 * `REVIEWED -> PUBLISHED`) — because this use case has no way to distinguish "this is safe" from
 * "this is not" without the missing repositories.
 */
export function createTransitionContentLifecycleUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): TransitionContentLifecycleUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadContentPlan(ctx.repositories.contentPlans, input.contentPlanId);
        if (!loaded.ok) return loaded;

        const truthAvailability = evaluateLifecycleTruthAvailability(input.targetStage);
        if (!truthAvailability.allowed) {
          return err(mapPolicyDenialToApplicationError(truthAvailability.reason));
        }

        const transitioned = transitionContentLifecycle(loaded.value, input.targetStage, {}, deps);
        if (!transitioned.ok) {
          return err(
            new ApplicationError(
              LIFECYCLE_ERROR_CODE_MAP[transitioned.error.code],
              transitioned.error.code,
              transitioned.error,
            ),
          );
        }

        if (!ctx.repositories.contentPlans.update(transitioned.value)) {
          return err(updateMissingError('ContentPlan'));
        }
        return ok(transitioned.value);
      });
    },
  };
}
