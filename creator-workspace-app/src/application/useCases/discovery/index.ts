import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreateUseCaseDependencies, MutateUseCaseDependencies } from '../shared/dependencies';
import { createArchiveIdeaUseCase } from './ArchiveIdeaUseCase';
import { createArchiveTopicUseCase } from './ArchiveTopicUseCase';
import { createArchiveTrendTopicUseCase } from './ArchiveTrendTopicUseCase';
import { createAssignIdeaAccountUseCase } from './AssignIdeaAccountUseCase';
import { createAssignTopicAccountUseCase } from './AssignTopicAccountUseCase';
import { createClearIdeaAccountUseCase } from './ClearIdeaAccountUseCase';
import { createClearTopicAccountUseCase } from './ClearTopicAccountUseCase';
import { createConvertIdeaToTopicUseCase } from './ConvertIdeaToTopicUseCase';
import { createCreateIdeaUseCase } from './CreateIdeaUseCase';
import { createCreateTopicUseCase } from './CreateTopicUseCase';
import { createCreateTrendTopicUseCase } from './CreateTrendTopicUseCase';
import { createListIdeasUseCase } from './ListIdeasUseCase';
import { createListTopicsUseCase } from './ListTopicsUseCase';
import { createListTrendTopicsUseCase } from './ListTrendTopicsUseCase';
import { createRenameIdeaUseCase } from './RenameIdeaUseCase';
import { createRenameTopicUseCase } from './RenameTopicUseCase';
import { createRenameTrendTopicUseCase } from './RenameTrendTopicUseCase';
import { createRestoreIdeaUseCase } from './RestoreIdeaUseCase';
import { createRestoreTopicUseCase } from './RestoreTopicUseCase';
import { createRestoreTrendTopicUseCase } from './RestoreTrendTopicUseCase';
import { createSoftDeleteIdeaUseCase } from './SoftDeleteIdeaUseCase';
import { createSoftDeleteTopicUseCase } from './SoftDeleteTopicUseCase';
import { createSoftDeleteTrendTopicUseCase } from './SoftDeleteTrendTopicUseCase';
import { createUpdateIdeaNotesUseCase } from './UpdateIdeaNotesUseCase';
import { createUpdateTopicSummaryUseCase } from './UpdateTopicSummaryUseCase';
import { createUpdateTrendEvidenceUseCase } from './UpdateTrendEvidenceUseCase';
import { createUpdateTrendExpiryUseCase } from './UpdateTrendExpiryUseCase';
import { createUpdateTrendSourceUseCase } from './UpdateTrendSourceUseCase';

export interface DiscoveryApplicationServices {
  readonly createIdea: ReturnType<typeof createCreateIdeaUseCase>;
  readonly renameIdea: ReturnType<typeof createRenameIdeaUseCase>;
  readonly updateIdeaNotes: ReturnType<typeof createUpdateIdeaNotesUseCase>;
  readonly assignIdeaAccount: ReturnType<typeof createAssignIdeaAccountUseCase>;
  readonly clearIdeaAccount: ReturnType<typeof createClearIdeaAccountUseCase>;
  readonly archiveIdea: ReturnType<typeof createArchiveIdeaUseCase>;
  readonly restoreIdea: ReturnType<typeof createRestoreIdeaUseCase>;
  readonly softDeleteIdea: ReturnType<typeof createSoftDeleteIdeaUseCase>;
  readonly listIdeas: ReturnType<typeof createListIdeasUseCase>;
  readonly createTopic: ReturnType<typeof createCreateTopicUseCase>;
  readonly renameTopic: ReturnType<typeof createRenameTopicUseCase>;
  readonly updateTopicSummary: ReturnType<typeof createUpdateTopicSummaryUseCase>;
  readonly assignTopicAccount: ReturnType<typeof createAssignTopicAccountUseCase>;
  readonly clearTopicAccount: ReturnType<typeof createClearTopicAccountUseCase>;
  readonly archiveTopic: ReturnType<typeof createArchiveTopicUseCase>;
  readonly restoreTopic: ReturnType<typeof createRestoreTopicUseCase>;
  readonly softDeleteTopic: ReturnType<typeof createSoftDeleteTopicUseCase>;
  readonly listTopics: ReturnType<typeof createListTopicsUseCase>;
  readonly convertIdeaToTopic: ReturnType<typeof createConvertIdeaToTopicUseCase>;
  readonly createTrendTopic: ReturnType<typeof createCreateTrendTopicUseCase>;
  readonly renameTrendTopic: ReturnType<typeof createRenameTrendTopicUseCase>;
  readonly updateTrendEvidence: ReturnType<typeof createUpdateTrendEvidenceUseCase>;
  readonly updateTrendSource: ReturnType<typeof createUpdateTrendSourceUseCase>;
  readonly updateTrendExpiry: ReturnType<typeof createUpdateTrendExpiryUseCase>;
  readonly archiveTrendTopic: ReturnType<typeof createArchiveTrendTopicUseCase>;
  readonly restoreTrendTopic: ReturnType<typeof createRestoreTrendTopicUseCase>;
  readonly softDeleteTrendTopic: ReturnType<typeof createSoftDeleteTrendTopicUseCase>;
  readonly listTrendTopics: ReturnType<typeof createListTrendTopicsUseCase>;
}

export interface DiscoveryApplicationDependencies {
  readonly create?: CreateUseCaseDependencies;
  readonly mutate?: MutateUseCaseDependencies;
}

/** Assembles every `application.discovery.*` use case — see ../../README.md "Application Public API". */
export function createDiscoveryApplicationServices(
  unitOfWork: UnitOfWork,
  deps: DiscoveryApplicationDependencies = {},
): DiscoveryApplicationServices {
  const createDeps = deps.create ?? {};
  const mutateDeps = deps.mutate ?? {};

  return {
    createIdea: createCreateIdeaUseCase(unitOfWork, createDeps),
    renameIdea: createRenameIdeaUseCase(unitOfWork, mutateDeps),
    updateIdeaNotes: createUpdateIdeaNotesUseCase(unitOfWork, mutateDeps),
    assignIdeaAccount: createAssignIdeaAccountUseCase(unitOfWork, mutateDeps),
    clearIdeaAccount: createClearIdeaAccountUseCase(unitOfWork, mutateDeps),
    archiveIdea: createArchiveIdeaUseCase(unitOfWork, mutateDeps),
    restoreIdea: createRestoreIdeaUseCase(unitOfWork, mutateDeps),
    softDeleteIdea: createSoftDeleteIdeaUseCase(unitOfWork, mutateDeps),
    listIdeas: createListIdeasUseCase(unitOfWork),
    createTopic: createCreateTopicUseCase(unitOfWork, createDeps),
    renameTopic: createRenameTopicUseCase(unitOfWork, mutateDeps),
    updateTopicSummary: createUpdateTopicSummaryUseCase(unitOfWork, mutateDeps),
    assignTopicAccount: createAssignTopicAccountUseCase(unitOfWork, mutateDeps),
    clearTopicAccount: createClearTopicAccountUseCase(unitOfWork, mutateDeps),
    archiveTopic: createArchiveTopicUseCase(unitOfWork, mutateDeps),
    restoreTopic: createRestoreTopicUseCase(unitOfWork, mutateDeps),
    softDeleteTopic: createSoftDeleteTopicUseCase(unitOfWork, mutateDeps),
    listTopics: createListTopicsUseCase(unitOfWork),
    convertIdeaToTopic: createConvertIdeaToTopicUseCase(unitOfWork, createDeps),
    createTrendTopic: createCreateTrendTopicUseCase(unitOfWork, createDeps),
    renameTrendTopic: createRenameTrendTopicUseCase(unitOfWork, mutateDeps),
    updateTrendEvidence: createUpdateTrendEvidenceUseCase(unitOfWork, mutateDeps),
    updateTrendSource: createUpdateTrendSourceUseCase(unitOfWork, mutateDeps),
    updateTrendExpiry: createUpdateTrendExpiryUseCase(unitOfWork, mutateDeps),
    archiveTrendTopic: createArchiveTrendTopicUseCase(unitOfWork, mutateDeps),
    restoreTrendTopic: createRestoreTrendTopicUseCase(unitOfWork, mutateDeps),
    softDeleteTrendTopic: createSoftDeleteTrendTopicUseCase(unitOfWork, mutateDeps),
    listTrendTopics: createListTrendTopicsUseCase(unitOfWork),
  };
}
