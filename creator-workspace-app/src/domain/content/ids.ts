import { defaultIdGenerator, type IdGenerator } from '@/lib/id';
import { DomainValidationError } from '../errors';

/** Same nominal-typing approach as `domain/creator/ids.ts`/`domain/discovery/ids.ts` — not a runtime class. See `domain/creator/README.md` "Identity" for the rationale (not repeated a third time here). */
type Brand<Value, BrandName extends string> = Value & { readonly __brand: BrandName };

export type ContentSeriesId = Brand<string, 'ContentSeriesId'>;
export type ContentPlanId = Brand<string, 'ContentPlanId'>;

function assertNonEmptyId(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new DomainValidationError('INVALID_ID');
  }
  return trimmed;
}

export function createContentSeriesId(
  idGenerator: IdGenerator = defaultIdGenerator,
): ContentSeriesId {
  return idGenerator.generate() as ContentSeriesId;
}

export function toContentSeriesId(value: string): ContentSeriesId {
  return assertNonEmptyId(value) as ContentSeriesId;
}

export function createContentPlanId(idGenerator: IdGenerator = defaultIdGenerator): ContentPlanId {
  return idGenerator.generate() as ContentPlanId;
}

export function toContentPlanId(value: string): ContentPlanId {
  return assertNonEmptyId(value) as ContentPlanId;
}
