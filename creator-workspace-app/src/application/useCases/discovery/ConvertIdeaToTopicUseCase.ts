import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { IdeaId } from '@/domain/discovery/ids';
import { createTopic } from '@/domain/discovery/factories';
import type { Topic } from '@/domain/discovery/Topic';
import { err, ok, type Result } from '@/lib/result';
import type { CreateUseCaseDependencies } from '../shared/dependencies';
import { entityDeletedError, notFoundError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface ConvertIdeaToTopicInput {
  readonly ideaId: IdeaId;
  /** Defaults to the Idea's own title when omitted. */
  readonly title?: string;
  readonly summary?: string | null;
}

export interface ConvertIdeaToTopicUseCase {
  execute(input: ConvertIdeaToTopicInput): Promise<Result<Topic, ApplicationError>>;
}

/**
 * Builds a new Topic seeded from an Idea — the original Idea is left completely untouched (never
 * mutated, archived, or deleted). `Topic.creatorProfileId`/`creatorAccountId` default from the
 * Idea. There is deliberately no persisted source-link between the two this milestone — see
 * ../../README.md "Source Relationship Not Yet Implemented" and P5.7 spec §8/§13.
 */
export function createConvertIdeaToTopicUseCase(
  unitOfWork: UnitOfWork,
  deps: CreateUseCaseDependencies = {},
): ConvertIdeaToTopicUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        // Explicitly fetches including soft-deleted rows to distinguish "never existed" (NOT_FOUND)
        // from "existed but was deleted" (ENTITY_DELETED) — see P5.7 spec §8.
        const idea = ctx.repositories.ideas.getById(input.ideaId, { includeDeleted: true });
        if (!idea) return err(notFoundError('Idea'));
        if (idea.deletedAt !== null) return err(entityDeletedError('Idea'));

        const topic = createTopic(
          {
            creatorProfileId: idea.creatorProfileId,
            creatorAccountId: idea.creatorAccountId,
            title: input.title ?? idea.title,
            summary: input.summary ?? null,
          },
          deps,
        );
        ctx.repositories.topics.insert(topic);
        return ok(topic);
      });
    },
  };
}
