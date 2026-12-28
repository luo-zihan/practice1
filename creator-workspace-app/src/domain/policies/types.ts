/**
 * A cross-entity business decision — NOT a domain entity invariant. Entity invariants (trim,
 * timestamp shape, an entity's own lifecycle transition) still live in each module's
 * `factories.ts`/`mutations.ts`/`lifecycle.ts` and still throw `DomainValidationError`. A Policy
 * answers "given these already-loaded entities, is this cross-entity action allowed" and returns
 * a typed decision instead of throwing — a denial is an expected business branch, not an
 * exceptional one, same reasoning as `ContentLifecycleTransitionError`'s `Result`-based design
 * (P5.4, `domain/content/lifecycle.ts`). See `README.md` "Policy vs. Entity Invariant".
 */
export type PolicyDecision<Reason extends string> =
  { readonly allowed: true } | { readonly allowed: false; readonly reason: Reason };

/** Shared "yes" value — structurally assignable to any `PolicyDecision<Reason>` since the `allowed: true` branch never carries a reason. */
export const allowed: PolicyDecision<never> = { allowed: true };

/** Builds a typed "no" value carrying the specific denial reason. */
export function denied<Reason extends string>(reason: Reason): PolicyDecision<Reason> {
  return { allowed: false, reason };
}
