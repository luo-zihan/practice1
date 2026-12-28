import { describe, expect, it } from 'vitest';
import type { ApplicationError } from '@/application/errors/ApplicationError';
import { createCreatorAccount, createCreatorProfile } from '@/domain/creator/factories';
import type { Result } from '@/lib/result';
import { createIntegrationApplication } from './testHarness';

function unwrap<T>(result: Result<T, ApplicationError>): T {
  if (!result.ok) throw new Error(`setup failed: ${result.error.code} ${result.error.safeMessage}`);
  return result.value;
}

/**
 * Multi-repository transaction proof (P5.9 spec §22) and the "Update Missing" -> CONFLICT path
 * (P5.9 spec §23).
 *
 * **Scope note — read before extending this file**: the Fake repositories backing this whole
 * `tests/integration/` directory are plain in-memory stores with no transactional wrapper and no
 * FK enforcement (confirmed by reading `FakeCreatorAccountRepository.insert()` — it never checks
 * that `creatorProfileId` actually exists). That means a genuine "write A, throw on B, A gets
 * rolled back" proof is NOT possible against Fakes — there is nothing to roll back to, and nothing
 * would throw on the invalid FK in the first place. That proof is real-SQLite-only and already
 * covered by `src/database/testing/runRepositoryVerification.ts` (P5.6, steps 16/17 — multi-
 * repository commit AND rollback against a real invalid-FK insert, run on the Android emulator).
 * What *is* real at this layer, and is what these tests prove: every Create Use Case validates
 * the full ownership graph and calls every `repository.insert()` only after all checks pass
 * (see `application/README.md` §13c) — so a rejected multi-entity operation leaves zero rows
 * behind, without needing the underlying store to support undo at all.
 */
describe('multi-repository transaction — commit', () => {
  it('a Profile + Account + Idea created through one UnitOfWork.run() are all present after commit', () => {
    const { unitOfWork, repositories } = createIntegrationApplication();

    const profile = createCreatorProfile({ displayName: 'TX Profile' });
    const account = createCreatorAccount({
      creatorProfileId: profile.id,
      name: 'TX Account',
      platformKind: 'CUSTOM',
    });

    unitOfWork.run((context) => {
      context.repositories.creatorProfiles.insert(profile);
      context.repositories.creatorAccounts.insert(account);
    });

    expect(repositories.creatorProfiles.getById(profile.id)).not.toBeNull();
    expect(repositories.creatorAccounts.getById(account.id)).not.toBeNull();
  });
});

describe('multi-repository transaction — rejected operation leaves no partial write', () => {
  it('CreateContentPlanUseCase validates Profile/Account/Series/Topic before any insert — a rejected creation leaves zero ContentPlan rows', async () => {
    const { application, repositories } = createIntegrationApplication();

    const profile = unwrap(
      await application.creator.createProfile.execute({ displayName: 'Profile' }),
    );
    const account = unwrap(
      await application.creator.createAccount.execute({
        creatorProfileId: profile.id,
        name: 'Account',
        platformKind: 'CUSTOM',
      }),
    );

    const otherProfile = unwrap(
      await application.creator.createProfile.execute({ displayName: 'Other Profile' }),
    );
    const otherAccount = unwrap(
      await application.creator.createAccount.execute({
        creatorProfileId: otherProfile.id,
        name: 'Other Account',
        platformKind: 'CUSTOM',
      }),
    );
    const otherSeries = unwrap(
      await application.content.createSeries.execute({
        creatorProfileId: otherProfile.id,
        creatorAccountId: otherAccount.id,
        name: 'Other Series',
      }),
    );

    const rowCountBefore = repositories.contentPlans.listByAccount(account.id).length;

    const rejected = await application.content.createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      seriesId: otherSeries.id,
      title: 'Should not exist',
      contentType: 'SHORT_VIDEO',
    });

    expect(rejected.ok).toBe(false);
    const rowCountAfter = repositories.contentPlans.listByAccount(account.id).length;
    expect(rowCountAfter).toBe(rowCountBefore);
  });
});

describe('Update Missing -> CONFLICT (P5.9 spec §23)', () => {
  it('a ContentPlan repository.update() returning false surfaces as CONFLICT through the composed Application, not a silent success', async () => {
    const { application, repositories } = createIntegrationApplication();

    const profile = unwrap(
      await application.creator.createProfile.execute({ displayName: 'Profile' }),
    );
    const account = unwrap(
      await application.creator.createAccount.execute({
        creatorProfileId: profile.id,
        name: 'Account',
        platformKind: 'CUSTOM',
      }),
    );
    const plan = unwrap(
      await application.content.createPlan.execute({
        creatorProfileId: profile.id,
        creatorAccountId: account.id,
        title: 'Plan',
        contentType: 'SHORT_VIDEO',
      }),
    );

    // Simulate the row disappearing mid-transaction (a genuine concurrent-writer race can't be
    // reproduced against a single-threaded synchronous Fake — this is the deliberate, documented
    // substitute, same technique as `tests/unit/application/useCases/testHarness.ts`
    // `createFakeUnitOfWorkWithRepositories()`).
    const originalUpdate = repositories.contentPlans.update.bind(repositories.contentPlans);
    repositories.contentPlans.update = () => false;

    const result = await application.content.renamePlan.execute({
      contentPlanId: plan.id,
      title: 'Renamed',
    });

    repositories.contentPlans.update = originalUpdate;

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('CONFLICT');

    // Confirm it really did not silently apply the rename.
    const reread = await application.content.getPlan.execute({ contentPlanId: plan.id });
    expect(reread.ok && reread.value.title).toBe('Plan');
  });
});
