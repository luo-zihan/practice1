import { ApplicationError } from '@/application/errors/ApplicationError';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import type { CreatorAccount } from '@/domain/creator/CreatorAccount';
import type { CreatorProfileId } from '@/domain/creator/ids';
import { createCreatorAccount } from '@/domain/creator/factories';
import type { PlatformKind } from '@/domain/creator/PlatformKind';
import { ok, type Result } from '@/lib/result';
import type { CreateUseCaseDependencies } from '../shared/dependencies';
import { loadOperationalCreatorProfile } from '../shared/guards';
import { runTransactional } from '../shared/runTransactional';

export interface CreateCreatorAccountInput {
  readonly creatorProfileId: CreatorProfileId;
  readonly name: string;
  readonly platformKind: PlatformKind;
  readonly platformAccountId?: string | null;
  readonly handle?: string | null;
}

export interface CreateCreatorAccountUseCase {
  execute(input: CreateCreatorAccountInput): Promise<Result<CreatorAccount, ApplicationError>>;
}

/**
 * Requires an existing, non-archived, non-deleted parent CreatorProfile — see ../../README.md
 * "Account Ownership": an archived Profile may never gain a new CreatorAccount. Uses the same
 * transaction as the parent-profile read (`ctx.repositories`) to avoid a TOCTOU gap between
 * validating the profile and inserting the account.
 */
export function createCreateCreatorAccountUseCase(
  unitOfWork: UnitOfWork,
  deps: CreateUseCaseDependencies = {},
): CreateCreatorAccountUseCase {
  return {
    async execute(input) {
      return runTransactional(unitOfWork, (ctx) => {
        const profile = loadOperationalCreatorProfile(
          ctx.repositories.creatorProfiles,
          input.creatorProfileId,
        );
        if (!profile.ok) return profile;

        const account = createCreatorAccount(
          {
            creatorProfileId: input.creatorProfileId,
            name: input.name,
            platformKind: input.platformKind,
            platformAccountId: input.platformAccountId ?? null,
            handle: input.handle ?? null,
          },
          deps,
        );
        ctx.repositories.creatorAccounts.insert(account);
        return ok(account);
      });
    },
  };
}
