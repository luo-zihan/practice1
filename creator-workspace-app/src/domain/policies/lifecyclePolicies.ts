import type { ContentLifecycleStage } from '../content/ContentPlan';
import { allowed, denied, type PolicyDecision } from './types';

export type LifecycleTruthUnavailableReason =
  'PUBLICATION_RECORD_UNAVAILABLE' | 'REVIEW_VERSION_UNAVAILABLE';

/**
 * Whether the *canonical truth* needed to reach `targetStage` actually exists yet — distinct from
 * whether the transition itself is legal (that question stays with
 * `domain/content/lifecycle.ts`'s `transitionContentLifecycle()` transition graph, unmoved by
 * this policy). `PUBLISHED` needs a `PublicationRecord` repository, `REVIEWED` needs a
 * `ReviewVersion` repository — neither exists yet, so this policy denies both unconditionally,
 * including rollback edges the transition graph itself wouldn't otherwise gate (e.g.
 * `REVIEWED -> PUBLISHED`). This is the single place that decision is made — the caller
 * (`TransitionContentLifecycleUseCase`) has no boolean input field a UI could use to fabricate
 * "yes, it's published" instead. See P5.7 README §13f and P5.8 spec §13/§9.
 */
export function evaluateLifecycleTruthAvailability(
  targetStage: ContentLifecycleStage,
): PolicyDecision<LifecycleTruthUnavailableReason> {
  if (targetStage === 'PUBLISHED') return denied('PUBLICATION_RECORD_UNAVAILABLE');
  if (targetStage === 'REVIEWED') return denied('REVIEW_VERSION_UNAVAILABLE');
  return allowed;
}
