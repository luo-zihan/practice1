import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorProfile } from '@/domain/creator/CreatorProfile';
import { createCreatorProfile } from '@/domain/creator/factories';
import { ok, type Result } from '@/lib/result';
import type { CreateUseCaseDependencies } from '../shared/dependencies';
import { runTransactional } from '../shared/runTransactional';

export interface CreateCreatorProfileInput {
  readonly displayName: string;
}

export interface CreateCreatorProfileUseCase {
  execute(input: CreateCreatorProfileInput): Promise<Result<CreatorProfile, ApplicationError>>;
}

/** Builds a brand-new CreatorProfile via the domain factory and persists it. No ownership to validate — a CreatorProfile has no parent. */
export function createCreateCreatorProfileUseCase(
  unitOfWork: UnitOfWork,
  deps: CreateUseCaseDependencies = {},
): CreateCreatorProfileUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const profile = createCreatorProfile({ displayName: input.displayName }, deps);
        ctx.repositories.creatorProfiles.insert(profile);
        return ok(profile);
      });
    },
  };
}
