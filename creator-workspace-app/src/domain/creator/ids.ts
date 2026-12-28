import { defaultIdGenerator, type IdGenerator } from '@/lib/id';
import { DomainValidationError } from '../errors';

/**
 * Nominal typing via intersection with a brand marker — not a runtime class — so
 * `CreatorProfileId` and `CreatorAccountId` are both plain strings at runtime (cheap to
 * construct, serialize, compare) but incompatible at compile time. See
 * `src/domain/creator/README.md` "Identity".
 */
type Brand<Value, BrandName extends string> = Value & { readonly __brand: BrandName };

export type CreatorProfileId = Brand<string, 'CreatorProfileId'>;
export type CreatorAccountId = Brand<string, 'CreatorAccountId'>;

function assertNonEmptyId(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new DomainValidationError('INVALID_ID');
  }
  return trimmed;
}

/** Generates a fresh id for a new CreatorProfile. */
export function createCreatorProfileId(
  idGenerator: IdGenerator = defaultIdGenerator,
): CreatorProfileId {
  return idGenerator.generate() as CreatorProfileId;
}

/** Re-brands an already-persisted id string during rehydration. Never used to mint new ids. */
export function toCreatorProfileId(value: string): CreatorProfileId {
  return assertNonEmptyId(value) as CreatorProfileId;
}

/** Generates a fresh id for a new CreatorAccount. */
export function createCreatorAccountId(
  idGenerator: IdGenerator = defaultIdGenerator,
): CreatorAccountId {
  return idGenerator.generate() as CreatorAccountId;
}

/** Re-brands an already-persisted id string during rehydration. Never used to mint new ids. */
export function toCreatorAccountId(value: string): CreatorAccountId {
  return assertNonEmptyId(value) as CreatorAccountId;
}
