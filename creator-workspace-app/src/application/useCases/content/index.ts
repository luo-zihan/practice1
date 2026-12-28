import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreateUseCaseDependencies, MutateUseCaseDependencies } from '../shared/dependencies';
import { createArchiveContentPlanUseCase } from './ArchiveContentPlanUseCase';
import { createArchiveContentSeriesUseCase } from './ArchiveContentSeriesUseCase';
import { createAssignContentPlanSeriesUseCase } from './AssignContentPlanSeriesUseCase';
import { createAssignContentPlanTopicUseCase } from './AssignContentPlanTopicUseCase';
import { createCancelContentPlanUseCase } from './CancelContentPlanUseCase';
import { createClearContentPlanSeriesUseCase } from './ClearContentPlanSeriesUseCase';
import { createClearContentPlanTopicUseCase } from './ClearContentPlanTopicUseCase';
import { createCreateContentPlanUseCase } from './CreateContentPlanUseCase';
import { createCreateContentSeriesUseCase } from './CreateContentSeriesUseCase';
import { createGetContentPlanUseCase } from './GetContentPlanUseCase';
import { createListContentPlansUseCase } from './ListContentPlansUseCase';
import { createListContentSeriesUseCase } from './ListContentSeriesUseCase';
import { createPauseContentPlanUseCase } from './PauseContentPlanUseCase';
import { createRenameContentPlanUseCase } from './RenameContentPlanUseCase';
import { createRenameContentSeriesUseCase } from './RenameContentSeriesUseCase';
import { createRestoreContentPlanUseCase } from './RestoreContentPlanUseCase';
import { createRestoreContentSeriesUseCase } from './RestoreContentSeriesUseCase';
import { createResumeContentPlanUseCase } from './ResumeContentPlanUseCase';
import { createSoftDeleteContentPlanUseCase } from './SoftDeleteContentPlanUseCase';
import { createSoftDeleteContentSeriesUseCase } from './SoftDeleteContentSeriesUseCase';
import { createTransitionContentLifecycleUseCase } from './TransitionContentLifecycleUseCase';
import { createUpdateContentPlanPlannedPublishAtUseCase } from './UpdateContentPlanPlannedPublishAtUseCase';
import { createUpdateContentPlanTypeUseCase } from './UpdateContentPlanTypeUseCase';
import { createUpdateContentSeriesDescriptionUseCase } from './UpdateContentSeriesDescriptionUseCase';

export interface ContentApplicationServices {
  readonly createSeries: ReturnType<typeof createCreateContentSeriesUseCase>;
  readonly renameSeries: ReturnType<typeof createRenameContentSeriesUseCase>;
  readonly updateSeriesDescription: ReturnType<typeof createUpdateContentSeriesDescriptionUseCase>;
  readonly archiveSeries: ReturnType<typeof createArchiveContentSeriesUseCase>;
  readonly restoreSeries: ReturnType<typeof createRestoreContentSeriesUseCase>;
  readonly softDeleteSeries: ReturnType<typeof createSoftDeleteContentSeriesUseCase>;
  readonly listSeries: ReturnType<typeof createListContentSeriesUseCase>;
  readonly createPlan: ReturnType<typeof createCreateContentPlanUseCase>;
  readonly renamePlan: ReturnType<typeof createRenameContentPlanUseCase>;
  readonly updatePlanType: ReturnType<typeof createUpdateContentPlanTypeUseCase>;
  readonly updatePlanPlannedPublishAt: ReturnType<
    typeof createUpdateContentPlanPlannedPublishAtUseCase
  >;
  readonly assignPlanSeries: ReturnType<typeof createAssignContentPlanSeriesUseCase>;
  readonly clearPlanSeries: ReturnType<typeof createClearContentPlanSeriesUseCase>;
  readonly assignPlanTopic: ReturnType<typeof createAssignContentPlanTopicUseCase>;
  readonly clearPlanTopic: ReturnType<typeof createClearContentPlanTopicUseCase>;
  readonly pausePlan: ReturnType<typeof createPauseContentPlanUseCase>;
  readonly resumePlan: ReturnType<typeof createResumeContentPlanUseCase>;
  readonly cancelPlan: ReturnType<typeof createCancelContentPlanUseCase>;
  readonly archivePlan: ReturnType<typeof createArchiveContentPlanUseCase>;
  readonly restorePlan: ReturnType<typeof createRestoreContentPlanUseCase>;
  readonly softDeletePlan: ReturnType<typeof createSoftDeleteContentPlanUseCase>;
  readonly transitionLifecycle: ReturnType<typeof createTransitionContentLifecycleUseCase>;
  readonly getPlan: ReturnType<typeof createGetContentPlanUseCase>;
  readonly listPlans: ReturnType<typeof createListContentPlansUseCase>;
}

export interface ContentApplicationDependencies {
  readonly create?: CreateUseCaseDependencies;
  readonly mutate?: MutateUseCaseDependencies;
}

/** Assembles every `application.content.*` use case — see ../../README.md "Application Public API". */
export function createContentApplicationServices(
  unitOfWork: UnitOfWork,
  deps: ContentApplicationDependencies = {},
): ContentApplicationServices {
  const createDeps = deps.create ?? {};
  const mutateDeps = deps.mutate ?? {};

  return {
    createSeries: createCreateContentSeriesUseCase(unitOfWork, createDeps),
    renameSeries: createRenameContentSeriesUseCase(unitOfWork, mutateDeps),
    updateSeriesDescription: createUpdateContentSeriesDescriptionUseCase(unitOfWork, mutateDeps),
    archiveSeries: createArchiveContentSeriesUseCase(unitOfWork, mutateDeps),
    restoreSeries: createRestoreContentSeriesUseCase(unitOfWork, mutateDeps),
    softDeleteSeries: createSoftDeleteContentSeriesUseCase(unitOfWork, mutateDeps),
    listSeries: createListContentSeriesUseCase(unitOfWork),
    createPlan: createCreateContentPlanUseCase(unitOfWork, createDeps),
    renamePlan: createRenameContentPlanUseCase(unitOfWork, mutateDeps),
    updatePlanType: createUpdateContentPlanTypeUseCase(unitOfWork, mutateDeps),
    updatePlanPlannedPublishAt: createUpdateContentPlanPlannedPublishAtUseCase(
      unitOfWork,
      mutateDeps,
    ),
    assignPlanSeries: createAssignContentPlanSeriesUseCase(unitOfWork, mutateDeps),
    clearPlanSeries: createClearContentPlanSeriesUseCase(unitOfWork, mutateDeps),
    assignPlanTopic: createAssignContentPlanTopicUseCase(unitOfWork, mutateDeps),
    clearPlanTopic: createClearContentPlanTopicUseCase(unitOfWork, mutateDeps),
    pausePlan: createPauseContentPlanUseCase(unitOfWork, mutateDeps),
    resumePlan: createResumeContentPlanUseCase(unitOfWork, mutateDeps),
    cancelPlan: createCancelContentPlanUseCase(unitOfWork, mutateDeps),
    archivePlan: createArchiveContentPlanUseCase(unitOfWork, mutateDeps),
    restorePlan: createRestoreContentPlanUseCase(unitOfWork, mutateDeps),
    softDeletePlan: createSoftDeleteContentPlanUseCase(unitOfWork, mutateDeps),
    transitionLifecycle: createTransitionContentLifecycleUseCase(unitOfWork, mutateDeps),
    getPlan: createGetContentPlanUseCase(unitOfWork),
    listPlans: createListContentPlansUseCase(unitOfWork),
  };
}
