/**
 * Shared defensive checks used by every `from*Row()` before handing a row to `rehydrate*()` —
 * see `mappers/README.md` "Invalid Row Handling" for why these live here instead of in domain.
 * Both throw a plain `Error`; callers always run these inside `mapRowOrThrow()` (`errors.ts`),
 * which re-wraps whatever is thrown as `PersistenceMappingError`, so the specific message here
 * is diagnostic-only and never reaches a caller directly.
 */

/** `PlatformKind`/`ContentType`/`TrendSourceType`/`ContentLifecycleStage` already have this via a domain `toX()` — this is only for the plain ACTIVE/ARCHIVED-shaped status fields that don't. */
export function assertKnownEnumValue(
  value: string,
  known: readonly string[],
  fieldDescription: string,
): void {
  if (!known.includes(value)) {
    throw new Error(`Unrecognized ${fieldDescription}: ${value}`);
  }
}

/**
 * Mirrors the `ACTIVE`/`ARCHIVED`-style invariant enforced by the DB `CHECK` constraint
 * (`schema/*.ts`): `archivedLiteral` <=> `archivedAt IS NOT NULL`, every other status value <=>
 * `archivedAt IS NULL`. Only `domain/content/`'s `rehydrateContentPlan()` already runs an
 * equivalent check itself (`assertRecordStatusArchivedAtConsistency`) — every other entity's
 * `rehydrate*()` has no domain-level equivalent, so every mapper calls this explicitly rather
 * than assuming domain already covered it.
 */
export function assertArchivedAtConsistency(
  statusValue: string,
  archivedAt: string | null,
  archivedLiteral: string,
): void {
  const isArchived = statusValue === archivedLiteral;
  if (isArchived !== (archivedAt !== null)) {
    throw new Error(
      `archivedAt is inconsistent with status "${statusValue}" (expected archived literal "${archivedLiteral}")`,
    );
  }
}
