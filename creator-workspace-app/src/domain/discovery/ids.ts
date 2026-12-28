import { defaultIdGenerator, type IdGenerator } from '@/lib/id';
import { DomainValidationError } from '../errors';

/** Same nominal-typing approach as `domain/creator/ids.ts` — not a runtime class. See `domain/creator/README.md` "Identity" for the rationale; not repeated here to avoid drift between the two explanations. */
type Brand<Value, BrandName extends string> = Value & { readonly __brand: BrandName };

export type IdeaId = Brand<string, 'IdeaId'>;
export type TopicId = Brand<string, 'TopicId'>;
export type TrendTopicId = Brand<string, 'TrendTopicId'>;

function assertNonEmptyId(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new DomainValidationError('INVALID_ID');
  }
  return trimmed;
}

export function createIdeaId(idGenerator: IdGenerator = defaultIdGenerator): IdeaId {
  return idGenerator.generate() as IdeaId;
}

export function toIdeaId(value: string): IdeaId {
  return assertNonEmptyId(value) as IdeaId;
}

export function createTopicId(idGenerator: IdGenerator = defaultIdGenerator): TopicId {
  return idGenerator.generate() as TopicId;
}

export function toTopicId(value: string): TopicId {
  return assertNonEmptyId(value) as TopicId;
}

export function createTrendTopicId(idGenerator: IdGenerator = defaultIdGenerator): TrendTopicId {
  return idGenerator.generate() as TrendTopicId;
}

export function toTrendTopicId(value: string): TrendTopicId {
  return assertNonEmptyId(value) as TrendTopicId;
}
