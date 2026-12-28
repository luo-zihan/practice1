import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { ContentPlan } from '@/domain/content/ContentPlan';
import type { ContentPlanId } from '@/domain/content/ids';
import { assignContentPlanTopic } from '@/domain/content/mutations';
import type { TopicId } from '@/domain/discovery/ids';
import { err, ok, type Result } from '@/lib/result';
import type { MutateUseCaseDependencies } from '../shared/dependencies';
import { loadContentPlan, loadTopicForAssignment, updateMissingError } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface AssignContentPlanTopicInput {
  readonly contentPlanId: ContentPlanId;
  readonly topicId: TopicId;
}

export interface AssignContentPlanTopicUseCase {
  execute(input: AssignContentPlanTopicInput): Promise<Result<ContentPlan, ApplicationError>>;
}

/** The target Topic must belong to the same Profile; its account must be `null` or the same Account as the ContentPlan (no archived check — see guards.ts `loadTopicForAssignment`). */
export function createAssignContentPlanTopicUseCase(
  unitOfWork: UnitOfWork,
  deps: MutateUseCaseDependencies = {},
): AssignContentPlanTopicUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const loaded = loadContentPlan(ctx.repositories.contentPlans, input.contentPlanId);
        if (!loaded.ok) return loaded;

        const topic = loadTopicForAssignment(ctx.repositories.topics, input.topicId, {
          creatorProfileId: loaded.value.creatorProfileId,
          creatorAccountId: loaded.value.creatorAccountId,
        });
        if (!topic.ok) return topic;

        const updated = assignContentPlanTopic(loaded.value, input.topicId, deps);
        if (!ctx.repositories.contentPlans.update(updated)) {
          return err(updateMissingError('ContentPlan'));
        }
        return ok(updated);
      });
    },
  };
}
