import type { SQLiteDatabase } from 'expo-sqlite';
import { createApplication } from '@/application/createApplication';
import { logger } from '@/lib/logger/logger';
import type { AppDrizzleClient } from '../drizzleClient';

const LOG_PREFIX = '[p57-verify]';

/**
 * Development-only, real-SQLite integration verification for the P5.7 business Application Use
 * Cases (see `runDatabaseIntegrationVerification.ts` (P4.8) / `runRepositoryVerification.ts`
 * (P5.6) for the identical pattern and rationale — expo-sqlite cannot run under Jest/Vitest).
 * NOT wired into any startup path. To run: temporarily call this from a `useEffect` in
 * `app/_layout.tsx` (after `initializeDatabase()` reaches `READY`) while verifying on a real
 * Android emulator/device, read `adb logcat | grep p57-verify`, then revert the wiring.
 *
 * Exercises `createApplication()` end to end — the actual production composition root — rather
 * than individual repositories, since P5.7's contribution is the orchestration/ownership-
 * validation layer sitting on top of the P5.6 repositories (already verified by
 * `runRepositoryVerification.ts`). Every row uses a `p57-verify-` id prefix.
 */
export async function runApplicationVerification(
  drizzleClient: AppDrizzleClient,
  sqliteClient: SQLiteDatabase,
): Promise<void> {
  if (!__DEV__) return;

  logger.debug(`${LOG_PREFIX} starting`);
  const application = createApplication(drizzleClient, sqliteClient);

  // 1) CreateCreatorProfile
  const profileResult = await application.creator.createProfile.execute({
    displayName: 'P57 Verify Creator',
  });
  logger.debug(`${LOG_PREFIX} 1) CreateCreatorProfile ok =`, profileResult.ok);
  if (!profileResult.ok) {
    logger.error(`${LOG_PREFIX} aborting — profile creation failed`, profileResult.error.code);
    return;
  }
  const profile = profileResult.value;

  // 2) CreateCreatorAccount valid
  const accountResult = await application.creator.createAccount.execute({
    creatorProfileId: profile.id,
    name: 'P57 Account',
    platformKind: 'CUSTOM',
  });
  logger.debug(`${LOG_PREFIX} 2) CreateCreatorAccount valid ok =`, accountResult.ok);
  if (!accountResult.ok) {
    logger.error(`${LOG_PREFIX} aborting — account creation failed`, accountResult.error.code);
    return;
  }
  const account = accountResult.value;

  // 3) CreateCreatorAccount missing profile -> no insert
  const missingProfileAccount = await application.creator.createAccount.execute({
    creatorProfileId: 'p57-verify-missing-profile' as typeof profile.id,
    name: 'Orphan',
    platformKind: 'CUSTOM',
  });
  const accountsForMissingProfile = await application.creator.listAccounts.execute({
    creatorProfileId: 'p57-verify-missing-profile' as typeof profile.id,
  });
  logger.debug(
    `${LOG_PREFIX} 3) CreateCreatorAccount missing profile -> no insert ok =`,
    !missingProfileAccount.ok &&
      missingProfileAccount.error.code === 'NOT_FOUND' &&
      accountsForMissingProfile.ok &&
      accountsForMissingProfile.value.length === 0,
  );

  // 4) CreateIdea
  const ideaResult = await application.discovery.createIdea.execute({
    creatorProfileId: profile.id,
    creatorAccountId: account.id,
    title: 'P57 Idea',
  });
  logger.debug(`${LOG_PREFIX} 4) CreateIdea ok =`, ideaResult.ok);
  if (!ideaResult.ok) {
    logger.error(`${LOG_PREFIX} aborting — idea creation failed`, ideaResult.error.code);
    return;
  }
  const idea = ideaResult.value;

  // 5) ConvertIdeaToTopic
  const topicFromIdea = await application.discovery.convertIdeaToTopic.execute({
    ideaId: idea.id,
  });
  const ideaStillThere = await application.discovery.listIdeas.execute({
    creatorProfileId: profile.id,
  });
  logger.debug(
    `${LOG_PREFIX} 5) ConvertIdeaToTopic ok =`,
    topicFromIdea.ok &&
      topicFromIdea.value.creatorAccountId === account.id &&
      ideaStillThere.ok &&
      ideaStillThere.value.some((i) => i.id === idea.id && i.status === 'ACTIVE'),
  );

  // 6) CreateSeries
  const seriesResult = await application.content.createSeries.execute({
    creatorProfileId: profile.id,
    creatorAccountId: account.id,
    name: 'P57 Series',
  });
  logger.debug(`${LOG_PREFIX} 6) CreateSeries ok =`, seriesResult.ok);
  if (!seriesResult.ok) {
    logger.error(`${LOG_PREFIX} aborting — series creation failed`, seriesResult.error.code);
    return;
  }
  const series = seriesResult.value;

  // 7) CreateContentPlan valid graph
  const planResult = await application.content.createPlan.execute({
    creatorProfileId: profile.id,
    creatorAccountId: account.id,
    seriesId: series.id,
    title: 'P57 Plan',
    contentType: 'SHORT_VIDEO',
  });
  logger.debug(`${LOG_PREFIX} 7) CreateContentPlan valid graph ok =`, planResult.ok);
  if (!planResult.ok) {
    logger.error(`${LOG_PREFIX} aborting — plan creation failed`, planResult.error.code);
    return;
  }
  const plan = planResult.value;

  // 8) mismatched Series -> no Plan insert
  const otherProfileResult = await application.creator.createProfile.execute({
    displayName: 'P57 Other Creator',
  });
  const otherAccountResult = otherProfileResult.ok
    ? await application.creator.createAccount.execute({
        creatorProfileId: otherProfileResult.value.id,
        name: 'Other Account',
        platformKind: 'CUSTOM',
      })
    : null;
  const otherSeriesResult =
    otherProfileResult.ok && otherAccountResult?.ok
      ? await application.content.createSeries.execute({
          creatorProfileId: otherProfileResult.value.id,
          creatorAccountId: otherAccountResult.value.id,
          name: 'Other Series',
        })
      : null;
  let mismatchedSeriesRejectedCorrectly = false;
  if (otherSeriesResult?.ok) {
    const mismatchedSeriesPlan = await application.content.createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      seriesId: otherSeriesResult.value.id,
      title: 'Should not be created',
      contentType: 'SHORT_VIDEO',
    });
    mismatchedSeriesRejectedCorrectly =
      !mismatchedSeriesPlan.ok && mismatchedSeriesPlan.error.code === 'OWNERSHIP_MISMATCH';
  }
  logger.debug(
    `${LOG_PREFIX} 8) mismatched Series -> no Plan insert ok =`,
    mismatchedSeriesRejectedCorrectly,
  );

  // 9) mismatched Topic -> no Plan insert
  const otherTopicResult = otherProfileResult.ok
    ? await application.discovery.createTopic.execute({
        creatorProfileId: otherProfileResult.value.id,
        creatorAccountId: otherAccountResult?.ok ? otherAccountResult.value.id : null,
        title: 'Other Topic',
      })
    : null;
  let mismatchedTopicRejectedCorrectly = false;
  if (otherTopicResult?.ok) {
    const mismatchedTopicPlan = await application.content.createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      topicId: otherTopicResult.value.id,
      title: 'Should not be created',
      contentType: 'SHORT_VIDEO',
    });
    mismatchedTopicRejectedCorrectly =
      !mismatchedTopicPlan.ok && mismatchedTopicPlan.error.code === 'OWNERSHIP_MISMATCH';
  }
  logger.debug(
    `${LOG_PREFIX} 9) mismatched Topic -> no Plan insert ok =`,
    mismatchedTopicRejectedCorrectly,
  );

  // 10) ContentPlan update persists
  const renamedPlan = await application.content.renamePlan.execute({
    contentPlanId: plan.id,
    title: 'P57 Plan Renamed',
  });
  const rereadPlan = await application.content.getPlan.execute({ contentPlanId: plan.id });
  logger.debug(
    `${LOG_PREFIX} 10) ContentPlan update persists ok =`,
    renamedPlan.ok && rereadPlan.ok && rereadPlan.value.title === 'P57 Plan Renamed',
  );

  // 11) lifecycle transition persists
  const transitioned = await application.content.transitionLifecycle.execute({
    contentPlanId: plan.id,
    targetStage: 'SCRIPTING',
  });
  const rereadAfterTransition = await application.content.getPlan.execute({
    contentPlanId: plan.id,
  });
  logger.debug(
    `${LOG_PREFIX} 11) lifecycle transition persists ok =`,
    transitioned.ok &&
      rereadAfterTransition.ok &&
      rereadAfterTransition.value.lifecycleStage === 'SCRIPTING',
  );

  // 12) cross-repository rollback — CreateContentPlanUseCase validates the Series before ever
  // calling `contentPlans.insert()`, all inside one `unitOfWork.run()`; confirm no plan is
  // persisted for the rejected #8 attempt above.
  const plansForAccount = await application.content.listPlans.execute({
    creatorAccountId: account.id,
  });
  logger.debug(
    `${LOG_PREFIX} 12) cross-repository rollback ok =`,
    plansForAccount.ok &&
      plansForAccount.value.filter((p) => p.title === 'Should not be created').length === 0,
  );

  // 13) Query Use Cases return persisted entities
  const queriedProfile = await application.creator.getProfile.execute({
    creatorProfileId: profile.id,
  });
  const queriedAccounts = await application.creator.listAccounts.execute({
    creatorProfileId: profile.id,
  });
  const queriedSeries = await application.content.listSeries.execute({
    creatorAccountId: account.id,
  });
  logger.debug(
    `${LOG_PREFIX} 13) Query Use Cases return persisted entities ok =`,
    queriedProfile.ok &&
      queriedProfile.value.id === profile.id &&
      queriedAccounts.ok &&
      queriedAccounts.value.some((a) => a.id === account.id) &&
      queriedSeries.ok &&
      queriedSeries.value.some((s) => s.id === series.id),
  );

  logger.debug(`${LOG_PREFIX} finished`);
}
