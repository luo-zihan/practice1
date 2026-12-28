/**
 * Minimal Result type for the application boundary (see src/application/README.md "Result
 * Strategy"). Deliberately NOT a full FP library — no map/andThen/chain combinators. Callers
 * pattern-match on `.ok` directly; that's enough for this codebase's needs.
 */
export type Result<T, E> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}
