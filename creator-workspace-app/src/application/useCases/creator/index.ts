import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreateUseCaseDependencies, MutateUseCaseDependencies } from '../shared/dependencies';
import { createArchiveCreatorAccountUseCase } from './ArchiveCreatorAccountUseCase';
import { createArchiveCreatorProfileUseCase } from './ArchiveCreatorProfileUseCase';
import { createCreateCreatorAccountUseCase } from './CreateCreatorAccountUseCase';
import { createCreateCreatorProfileUseCase } from './CreateCreatorProfileUseCase';
import { createGetCreatorProfileUseCase } from './GetCreatorProfileUseCase';
import { createLinkPlatformAccountIdUseCase } from './LinkPlatformAccountIdUseCase';
import { createListCreatorAccountsUseCase } from './ListCreatorAccountsUseCase';
import { createPauseCreatorAccountUseCase } from './PauseCreatorAccountUseCase';
import { createRenameCreatorAccountUseCase } from './RenameCreatorAccountUseCase';
import { createRenameCreatorProfileUseCase } from './RenameCreatorProfileUseCase';
import { createRestoreCreatorAccountUseCase } from './RestoreCreatorAccountUseCase';
import { createRestoreCreatorProfileUseCase } from './RestoreCreatorProfileUseCase';
import { createResumeCreatorAccountUseCase } from './ResumeCreatorAccountUseCase';
import { createSoftDeleteCreatorAccountUseCase } from './SoftDeleteCreatorAccountUseCase';
import { createSoftDeleteCreatorProfileUseCase } from './SoftDeleteCreatorProfileUseCase';
import { createUpdateCreatorAccountHandleUseCase } from './UpdateCreatorAccountHandleUseCase';

export interface CreatorApplicationServices {
  readonly createProfile: ReturnType<typeof createCreateCreatorProfileUseCase>;
  readonly renameProfile: ReturnType<typeof createRenameCreatorProfileUseCase>;
  readonly archiveProfile: ReturnType<typeof createArchiveCreatorProfileUseCase>;
  readonly restoreProfile: ReturnType<typeof createRestoreCreatorProfileUseCase>;
  readonly softDeleteProfile: ReturnType<typeof createSoftDeleteCreatorProfileUseCase>;
  readonly getProfile: ReturnType<typeof createGetCreatorProfileUseCase>;
  readonly createAccount: ReturnType<typeof createCreateCreatorAccountUseCase>;
  readonly renameAccount: ReturnType<typeof createRenameCreatorAccountUseCase>;
  readonly pauseAccount: ReturnType<typeof createPauseCreatorAccountUseCase>;
  readonly resumeAccount: ReturnType<typeof createResumeCreatorAccountUseCase>;
  readonly archiveAccount: ReturnType<typeof createArchiveCreatorAccountUseCase>;
  readonly restoreAccount: ReturnType<typeof createRestoreCreatorAccountUseCase>;
  readonly softDeleteAccount: ReturnType<typeof createSoftDeleteCreatorAccountUseCase>;
  readonly updateAccountHandle: ReturnType<typeof createUpdateCreatorAccountHandleUseCase>;
  readonly linkPlatformAccountId: ReturnType<typeof createLinkPlatformAccountIdUseCase>;
  readonly listAccounts: ReturnType<typeof createListCreatorAccountsUseCase>;
}

export interface CreatorApplicationDependencies {
  readonly create?: CreateUseCaseDependencies;
  readonly mutate?: MutateUseCaseDependencies;
}

/** Assembles every `application.creator.*` use case — see ../../README.md "Application Public API". */
export function createCreatorApplicationServices(
  unitOfWork: UnitOfWork,
  deps: CreatorApplicationDependencies = {},
): CreatorApplicationServices {
  const createDeps = deps.create ?? {};
  const mutateDeps = deps.mutate ?? {};

  return {
    createProfile: createCreateCreatorProfileUseCase(unitOfWork, createDeps),
    renameProfile: createRenameCreatorProfileUseCase(unitOfWork, mutateDeps),
    archiveProfile: createArchiveCreatorProfileUseCase(unitOfWork, mutateDeps),
    restoreProfile: createRestoreCreatorProfileUseCase(unitOfWork, mutateDeps),
    softDeleteProfile: createSoftDeleteCreatorProfileUseCase(unitOfWork, mutateDeps),
    getProfile: createGetCreatorProfileUseCase(unitOfWork),
    createAccount: createCreateCreatorAccountUseCase(unitOfWork, createDeps),
    renameAccount: createRenameCreatorAccountUseCase(unitOfWork, mutateDeps),
    pauseAccount: createPauseCreatorAccountUseCase(unitOfWork, mutateDeps),
    resumeAccount: createResumeCreatorAccountUseCase(unitOfWork, mutateDeps),
    archiveAccount: createArchiveCreatorAccountUseCase(unitOfWork, mutateDeps),
    restoreAccount: createRestoreCreatorAccountUseCase(unitOfWork, mutateDeps),
    softDeleteAccount: createSoftDeleteCreatorAccountUseCase(unitOfWork, mutateDeps),
    updateAccountHandle: createUpdateCreatorAccountHandleUseCase(unitOfWork, mutateDeps),
    linkPlatformAccountId: createLinkPlatformAccountIdUseCase(unitOfWork, mutateDeps),
    listAccounts: createListCreatorAccountsUseCase(unitOfWork),
  };
}
