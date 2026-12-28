import { type Clock, systemClock } from '@/lib/clock';
import { deepFreeze } from '@/lib/deepFreeze';
import { err, ok, type Result } from '@/lib/result';
import {
  isContentLifecycleStage,
  type ContentLifecycleStage,
  type ContentPlan,
} from './ContentPlan';
import type { MutationDependencies } from './mutations';

/**
 * The one legal main-path graph — see `README.md` "Lifecycle Graph" for the prose version.
 * Rollback edges are listed alongside forward edges; there is no separate "rollback matrix".
 * `PUBLISHED`/`REVIEWED` forward edges carry an additional precondition (see
 * `checkTransitionPrecondition`) that this graph alone does not express — the graph only answers
 * "does this edge exist at all", never "is it currently satisfied".
 */
const CONTENT_LIFECYCLE_TRANSITIONS: Readonly<
  Record<ContentLifecycleStage, readonly ContentLifecycleStage[]>
> = {
  IDEA: ['PLANNING'],
  PLANNING: ['SCRIPTING'],
  SCRIPTING: ['PLANNING', 'READY_TO_SHOOT'],
  READY_TO_SHOOT: ['SCRIPTING', 'SHOOTING'],
  SHOOTING: ['SCRIPTING', 'READY_TO_SHOOT', 'READY_TO_EDIT'],
  READY_TO_EDIT: ['SCRIPTING', 'READY_TO_SHOOT', 'SHOOTING', 'EDITING'],
  EDITING: ['SCRIPTING', 'SHOOTING', 'READY_TO_EDIT', 'READY_TO_PUBLISH'],
  READY_TO_PUBLISH: [
    'PLANNING',
    'SCRIPTING',
    'READY_TO_SHOOT',
    'SHOOTING',
    'READY_TO_EDIT',
    'EDITING',
    'PUBLISHED',
  ],
  PUBLISHED: [
    'PLANNING',
    'SCRIPTING',
    'READY_TO_SHOOT',
    'SHOOTING',
    'READY_TO_EDIT',
    'EDITING',
    'READY_TO_PUBLISH',
    'REVIEWED',
  ],
  REVIEWED: [
    'PLANNING',
    'SCRIPTING',
    'READY_TO_SHOOT',
    'SHOOTING',
    'READY_TO_EDIT',
    'EDITING',
    'READY_TO_PUBLISH',
    'PUBLISHED',
  ],
};

/** Exposed read-only for the matrix-exhaustiveness test — never mutated at runtime. */
export const CONTENT_LIFECYCLE_TRANSITION_MATRIX = CONTENT_LIFECYCLE_TRANSITIONS;

/**
 * Pure graph membership check — `from === to` is always `false` (a same-stage "transition" is
 * not a transition; see README "Same-Stage Is Not a Transition"). Does **not** evaluate
 * `PUBLISHED`/`REVIEWED` preconditions, `recordStatus`, or `deletedAt` — those require an actual
 * `ContentPlan` and belong to `transitionContentLifecycle()`. Use this for UI-level "should this
 * button be enabled" checks that don't have a precondition context handy.
 */
export function canTransitionContentLifecycle(
  from: ContentLifecycleStage,
  to: ContentLifecycleStage,
): boolean {
  if (from === to) return false;
  return CONTENT_LIFECYCLE_TRANSITIONS[from].includes(to);
}

/**
 * `READY_TO_PUBLISH → PUBLISHED` requires at least one valid `PublicationRecord` (not built yet —
 * supplied by the caller as a plain boolean since there is nothing to query). `PUBLISHED →
 * REVIEWED` requires at least one completed `ReviewVersion` (same reasoning). This is
 * deliberately **not** `hasCompletedTask`/`allPlatformsPublished` — see README "Partial
 * Publication" and "PUBLISHED Precondition": the domain-level source of truth is "does at least
 * one valid record exist", never a task-completion or all-platforms concept.
 */
export interface ContentLifecycleTransitionContext {
  readonly hasValidPublicationRecord?: boolean;
  readonly hasCompletedReviewVersion?: boolean;
}

export type ContentLifecycleTransitionErrorCode =
  | 'INVALID_LIFECYCLE_TRANSITION'
  | 'RECORD_STATUS_BLOCKS_TRANSITION'
  | 'DELETED_ENTITY_MUTATION'
  | 'PUBLISH_PRECONDITION_NOT_MET'
  | 'REVIEW_PRECONDITION_NOT_MET'
  | 'UNKNOWN_LIFECYCLE';

/**
 * Dedicated error type for `transitionContentLifecycle()` — kept separate from the shared
 * `DomainValidationError` (`domain/errors.ts`) because this operation returns a `Result` instead
 * of throwing (see README "Result Strategy for Lifecycle Transitions"), and
 * `PUBLISH_PRECONDITION_NOT_MET`/`REVIEW_PRECONDITION_NOT_MET` are specific to this one operation
 * rather than a generally-reusable field-validation concept. `from`/`to` are attached for
 * diagnostics (e.g. development logging) — never for display text.
 */
export class ContentLifecycleTransitionError extends Error {
  readonly code: ContentLifecycleTransitionErrorCode;
  readonly from: ContentLifecycleStage;
  readonly to: ContentLifecycleStage;

  constructor(
    code: ContentLifecycleTransitionErrorCode,
    from: ContentLifecycleStage,
    to: ContentLifecycleStage,
  ) {
    super(code);
    this.name = 'ContentLifecycleTransitionError';
    this.code = code;
    this.from = from;
    this.to = to;
  }
}

/**
 * Preconditions are scoped to the **specific edge**, not to the target stage in general —
 * `READY_TO_PUBLISH → PUBLISHED` requires `hasValidPublicationRecord`, but the rollback edge
 * `REVIEWED → PUBLISHED` does not (going back to `PUBLISHED` from `REVIEWED` doesn't need to
 * re-prove publication; it was already true to have reached `REVIEWED`). Same reasoning applies
 * to `PUBLISHED → REVIEWED` vs. any other edge that happens to land on `REVIEWED` (there is only
 * one, but the check is still edge-scoped on principle). See README "PUBLISHED Rollback" /
 * "REVIEWED Rollback".
 */
function checkTransitionPrecondition(
  from: ContentLifecycleStage,
  to: ContentLifecycleStage,
  context: ContentLifecycleTransitionContext,
): ContentLifecycleTransitionErrorCode | null {
  if (from === 'READY_TO_PUBLISH' && to === 'PUBLISHED' && !context.hasValidPublicationRecord) {
    return 'PUBLISH_PRECONDITION_NOT_MET';
  }
  if (from === 'PUBLISHED' && to === 'REVIEWED' && !context.hasCompletedReviewVersion) {
    return 'REVIEW_PRECONDITION_NOT_MET';
  }
  return null;
}

/**
 * The only legal way to change `ContentPlan.lifecycleStage` — `mutations.ts` never assigns it
 * directly. Guard precedence (see README "Guard Precedence", tested exhaustively): deleted →
 * recordStatus → stage validity → transition graph → precondition → new entity. Every rejection
 * returns a typed `Result` error instead of throwing (unlike the rest of `domain/content/`,
 * which throws `DomainValidationError` — see README "Result Strategy for Lifecycle
 * Transitions"). A successful transition updates `updatedAt` via the injected `Clock`; a
 * rejected one returns the error and never touches the original `ContentPlan`.
 */
export function transitionContentLifecycle(
  plan: ContentPlan,
  to: ContentLifecycleStage,
  context: ContentLifecycleTransitionContext = {},
  deps: MutationDependencies = {},
): Result<ContentPlan, ContentLifecycleTransitionError> {
  const from = plan.lifecycleStage;

  if (plan.deletedAt !== null) {
    return err(new ContentLifecycleTransitionError('DELETED_ENTITY_MUTATION', from, to));
  }

  if (plan.recordStatus !== 'ACTIVE') {
    return err(new ContentLifecycleTransitionError('RECORD_STATUS_BLOCKS_TRANSITION', from, to));
  }

  if (!isContentLifecycleStage(from) || !isContentLifecycleStage(to)) {
    return err(new ContentLifecycleTransitionError('UNKNOWN_LIFECYCLE', from, to));
  }

  if (!canTransitionContentLifecycle(from, to)) {
    return err(new ContentLifecycleTransitionError('INVALID_LIFECYCLE_TRANSITION', from, to));
  }

  const preconditionErrorCode = checkTransitionPrecondition(from, to, context);
  if (preconditionErrorCode !== null) {
    return err(new ContentLifecycleTransitionError(preconditionErrorCode, from, to));
  }

  const clock: Clock = deps.clock ?? systemClock;
  const updated = deepFreeze({ ...plan, lifecycleStage: to, updatedAt: clock.now() });
  return ok(updated);
}
