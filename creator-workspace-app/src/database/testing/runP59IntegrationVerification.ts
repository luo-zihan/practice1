import type { SQLiteDatabase } from 'expo-sqlite';
import { createApplication } from '@/application/createApplication';
import { logger } from '@/lib/logger/logger';
import type { AppDrizzleClient } from '../drizzleClient';

const LOG_PREFIX = '[p59-verify]';

/**
 * Development-only, real-SQLite integration verification for P5.9 — same rationale and pattern as
 * `runDatabaseIntegrationVerification.ts` (P4.8) / `runBusinessSchemaVerification.ts` (P5.5) /
 * `runRepositoryVerification.ts` (P5.6) / `runApplicationVerification.ts` (P5.7): expo-sqlite
 * cannot run under Jest/Vitest, so this exercises the real on-device engine. NOT wired into any
 * startup path — same manual wiring procedure as the other four files in this directory.
 *
 * P5.9's job is integration/migration hardening, not re-testing what P5.5-P5.7's verification
 * scripts already proved on-device (fresh graph insert, FK restrict, mapper round-trip, repository
 * pagination/soft-delete/query-plan, multi-repository transaction commit/rollback, Series/Topic
 * ownership-mismatch rejection at ContentPlan creation, one lifecycle transition). This file only
 * covers what those four did NOT yet exercise: archive-policy non-cascade (Profile/Account/
 * Series), the full PAUSED capability matrix, the full ownership-mismatch matrix (Idea/Topic
 * account assignment, not just ContentPlan's Series/Topic reference), the full TrendTopic flow
 * (expiry/notExpiredAt/listRecent), the full ContentPlan update surface (contentType,
 * plannedPublishAt, assign/clear Series+Topic, pause/resume/cancel/archive/restore), the full
 * forward lifecycle chain through READY_TO_PUBLISH plus a rollback edge, and the PUBLISHED/
 * REVIEWED safety gate re-confirmed end to end through the real Application API. Every row uses a
 * `p59-verify-` id prefix.
 */
export async function runP59IntegrationVerification(
  drizzleClient: AppDrizzleClient,
  sqliteClient: SQLiteDatabase,
): Promise<void> {
  if (!__DEV__) return;

  logger.debug(`${LOG_PREFIX} starting`);
  const application = createApplication(drizzleClient, sqliteClient);

  // ── Setup: Profile A / Account A (operational, ACTIVE) ──────────────────────
  const profileAResult = await application.creator.createProfile.execute({
    displayName: 'P59 Profile A',
  });
  if (!profileAResult.ok) {
    logger.error(`${LOG_PREFIX} aborting — profile A creation failed`, profileAResult.error.code);
    return;
  }
  const profileA = profileAResult.value;

  const accountAResult = await application.creator.createAccount.execute({
    creatorProfileId: profileA.id,
    name: 'P59 Account A',
    platformKind: 'CUSTOM',
  });
  if (!accountAResult.ok) {
    logger.error(`${LOG_PREFIX} aborting — account A creation failed`, accountAResult.error.code);
    return;
  }
  const accountA = accountAResult.value;

  // ── §12 Ownership Mismatch — Profile B / Account B ──────────────────────────
  const profileBResult = await application.creator.createProfile.execute({
    displayName: 'P59 Profile B',
  });
  const accountBResult =
    profileBResult.ok &&
    (await application.creator.createAccount.execute({
      creatorProfileId: profileBResult.value.id,
      name: 'P59 Account B',
      platformKind: 'CUSTOM',
    }));
  if (!profileBResult.ok || !accountBResult || !accountBResult.ok) {
    logger.error(`${LOG_PREFIX} aborting — profile/account B setup failed`);
    return;
  }
  const accountB = accountBResult.value;

  // 1) Idea(profile A) assign Account B -> OWNERSHIP_MISMATCH
  const ideaAResult = await application.discovery.createIdea.execute({
    creatorProfileId: profileA.id,
    title: 'P59 Idea A',
  });
  const ideaAssignWrongAccount =
    ideaAResult.ok &&
    (await application.discovery.assignIdeaAccount.execute({
      ideaId: ideaAResult.value.id,
      creatorAccountId: accountB.id,
    }));
  logger.debug(
    `${LOG_PREFIX} 1) Idea(A) assign Account B rejected =`,
    ideaAResult.ok &&
      ideaAssignWrongAccount &&
      !ideaAssignWrongAccount.ok &&
      ideaAssignWrongAccount.error.code === 'OWNERSHIP_MISMATCH',
  );

  // 2) Topic(profile A) assign Account B -> OWNERSHIP_MISMATCH
  const topicAResult = await application.discovery.createTopic.execute({
    creatorProfileId: profileA.id,
    title: 'P59 Topic A',
  });
  const topicAssignWrongAccount =
    topicAResult.ok &&
    (await application.discovery.assignTopicAccount.execute({
      topicId: topicAResult.value.id,
      creatorAccountId: accountB.id,
    }));
  logger.debug(
    `${LOG_PREFIX} 2) Topic(A) assign Account B rejected =`,
    topicAResult.ok &&
      topicAssignWrongAccount &&
      !topicAssignWrongAccount.ok &&
      topicAssignWrongAccount.error.code === 'OWNERSHIP_MISMATCH',
  );

  // 3) Series(profile A / account A) using Account B at creation -> OWNERSHIP_MISMATCH
  const seriesWrongAccount = await application.content.createSeries.execute({
    creatorProfileId: profileA.id,
    creatorAccountId: accountB.id,
    name: 'Should not be created',
  });
  logger.debug(
    `${LOG_PREFIX} 3) Series(profileA) using Account B rejected =`,
    !seriesWrongAccount.ok && seriesWrongAccount.error.code === 'OWNERSHIP_MISMATCH',
  );

  // Valid Series/Topic under A for the Plan-reference checks (#4/#5 reuse P5.7 verify's pattern
  // but this file re-confirms them end to end alongside the rest of the ownership matrix).
  const seriesAResult = await application.content.createSeries.execute({
    creatorProfileId: profileA.id,
    creatorAccountId: accountA.id,
    name: 'P59 Series A',
  });
  const seriesBResult =
    (await application.content.createSeries.execute({
      creatorProfileId: profileBResult.value.id,
      creatorAccountId: accountB.id,
      name: 'P59 Series B',
    })) ?? null;
  const topicBResult = await application.discovery.createTopic.execute({
    creatorProfileId: profileBResult.value.id,
    creatorAccountId: accountB.id,
    title: 'P59 Topic B',
  });
  if (!seriesAResult.ok) {
    logger.error(`${LOG_PREFIX} aborting — Series A creation failed`, seriesAResult.error.code);
    return;
  }
  const seriesA = seriesAResult.value;

  let planWithSeriesBRejected = false;
  if (seriesBResult && seriesBResult.ok) {
    const attempt = await application.content.createPlan.execute({
      creatorProfileId: profileA.id,
      creatorAccountId: accountA.id,
      seriesId: seriesBResult.value.id,
      title: 'Should not be created',
      contentType: 'SHORT_VIDEO',
    });
    planWithSeriesBRejected = !attempt.ok && attempt.error.code === 'OWNERSHIP_MISMATCH';
  }
  logger.debug(
    `${LOG_PREFIX} 4) ContentPlan(A/A) assign Series B rejected =`,
    planWithSeriesBRejected,
  );

  let planWithTopicBRejected = false;
  if (topicBResult.ok) {
    const attempt = await application.content.createPlan.execute({
      creatorProfileId: profileA.id,
      creatorAccountId: accountA.id,
      topicId: topicBResult.value.id,
      title: 'Should not be created',
      contentType: 'SHORT_VIDEO',
    });
    planWithTopicBRejected = !attempt.ok && attempt.error.code === 'OWNERSHIP_MISMATCH';
  }
  logger.debug(
    `${LOG_PREFIX} 5) ContentPlan(A/A) assign Topic B rejected =`,
    planWithTopicBRejected,
  );

  const rejectedPlans = await application.content.listPlans.execute({
    creatorAccountId: accountA.id,
  });
  logger.debug(
    `${LOG_PREFIX} 5b) no rejected Plan rows leaked into accountA listing =`,
    rejectedPlans.ok &&
      rejectedPlans.value.filter((p) => p.title === 'Should not be created').length === 0,
  );

  // ── §11 PAUSED Account Capability Matrix ────────────────────────────────────
  const pauseAccountA = await application.creator.pauseAccount.execute({
    creatorAccountId: accountA.id,
  });
  logger.debug(`${LOG_PREFIX} 6) pause Account A ok =`, pauseAccountA.ok);

  const pausedIdea = await application.discovery.createIdea.execute({
    creatorProfileId: profileA.id,
    creatorAccountId: accountA.id,
    title: 'P59 Idea under PAUSED account',
  });
  const pausedTopic = await application.discovery.createTopic.execute({
    creatorProfileId: profileA.id,
    creatorAccountId: accountA.id,
    title: 'P59 Topic under PAUSED account',
  });
  const pausedSeries = await application.content.createSeries.execute({
    creatorProfileId: profileA.id,
    creatorAccountId: accountA.id,
    name: 'P59 Series under PAUSED account',
  });
  const pausedPlan = await application.content.createPlan.execute({
    creatorProfileId: profileA.id,
    creatorAccountId: accountA.id,
    title: 'P59 Plan under PAUSED account',
    contentType: 'SHORT_VIDEO',
  });
  logger.debug(
    `${LOG_PREFIX} 7) PAUSED account matrix — create Idea/Topic/Series/ContentPlan all allowed =`,
    pausedIdea.ok && pausedTopic.ok && pausedSeries.ok && pausedPlan.ok,
  );

  const resumeAccountA = await application.creator.resumeAccount.execute({
    creatorAccountId: accountA.id,
  });
  logger.debug(`${LOG_PREFIX} 8) resume Account A ok =`, resumeAccountA.ok);

  // ── §9 Profile Archive Policy ────────────────────────────────────────────────
  const archiveProfileA = await application.creator.archiveProfile.execute({
    creatorProfileId: profileA.id,
  });
  const accountAAfterProfileArchive = await application.creator.listAccounts.execute({
    creatorProfileId: profileA.id,
  });
  const newAccountUnderArchivedProfile = await application.creator.createAccount.execute({
    creatorProfileId: profileA.id,
    name: 'Should not be created',
    platformKind: 'CUSTOM',
  });
  const newIdeaUnderArchivedProfile = await application.discovery.createIdea.execute({
    creatorProfileId: profileA.id,
    title: 'Should not be created',
  });
  logger.debug(
    `${LOG_PREFIX} 9) Profile archive: Account not cascaded, row preserved =`,
    archiveProfileA.ok &&
      accountAAfterProfileArchive.ok &&
      accountAAfterProfileArchive.value.some(
        (a) => a.id === accountA.id && a.status !== 'ARCHIVED',
      ),
  );
  logger.debug(
    `${LOG_PREFIX} 10) Profile archive: new CreateAccount rejected (PROFILE_ARCHIVED) =`,
    !newAccountUnderArchivedProfile.ok &&
      newAccountUnderArchivedProfile.error.code === 'ENTITY_ARCHIVED',
  );
  logger.debug(
    `${LOG_PREFIX} 11) Profile archive: new CreateIdea rejected (operational profile policy) =`,
    !newIdeaUnderArchivedProfile.ok && newIdeaUnderArchivedProfile.error.code === 'ENTITY_ARCHIVED',
  );

  const historicalIdeasUnderArchivedProfile = await application.discovery.listIdeas.execute({
    creatorProfileId: profileA.id,
  });
  logger.debug(
    `${LOG_PREFIX} 12) Profile archive: existing historical Idea data still readable =`,
    ideaAResult.ok &&
      historicalIdeasUnderArchivedProfile.ok &&
      historicalIdeasUnderArchivedProfile.value.some((i) => i.id === ideaAResult.value.id),
  );

  // Restore the Profile so the rest of this run (Series archive, ContentPlan update matrix,
  // lifecycle) can continue exercising Account A / Profile A normally.
  const restoreProfileA = await application.creator.restoreProfile.execute({
    creatorProfileId: profileA.id,
  });
  logger.debug(`${LOG_PREFIX} 13) restore Profile A ok =`, restoreProfileA.ok);

  // ── §10 Account Archive Policy ───────────────────────────────────────────────
  // Use a disposable second account under Profile A so archiving it doesn't disturb the rest of
  // this run's use of Account A.
  const accountCResult = await application.creator.createAccount.execute({
    creatorProfileId: profileA.id,
    name: 'P59 Account C (to be archived)',
    platformKind: 'CUSTOM',
  });
  if (!accountCResult.ok) {
    logger.error(`${LOG_PREFIX} aborting — account C creation failed`, accountCResult.error.code);
    return;
  }
  const accountC = accountCResult.value;
  const ideaUnderC = await application.discovery.createIdea.execute({
    creatorProfileId: profileA.id,
    creatorAccountId: accountC.id,
    title: 'P59 Idea under Account C',
  });

  const archiveAccountC = await application.creator.archiveAccount.execute({
    creatorAccountId: accountC.id,
  });
  const ideaUnderCStillReadable =
    ideaUnderC.ok &&
    (await application.discovery.listIdeas.execute({
      creatorProfileId: profileA.id,
      query: { creatorAccountId: accountC.id },
    }));
  const newIdeaAssignToArchivedAccount =
    ideaAResult.ok &&
    (await application.discovery.assignIdeaAccount.execute({
      ideaId: ideaAResult.value.id,
      creatorAccountId: accountC.id,
    }));
  const newSeriesUnderArchivedAccount = await application.content.createSeries.execute({
    creatorProfileId: profileA.id,
    creatorAccountId: accountC.id,
    name: 'Should not be created',
  });
  const newPlanUnderArchivedAccount = await application.content.createPlan.execute({
    creatorProfileId: profileA.id,
    creatorAccountId: accountC.id,
    title: 'Should not be created',
    contentType: 'SHORT_VIDEO',
  });
  logger.debug(
    `${LOG_PREFIX} 14) Account archive: existing child (Idea) preserved, not cascaded =`,
    archiveAccountC.ok &&
      ideaUnderCStillReadable &&
      ideaUnderCStillReadable.ok &&
      ideaUnderCStillReadable.value.some(
        (i) => i.id === ideaUnderC.value?.id && i.status !== 'ARCHIVED',
      ),
  );
  logger.debug(
    `${LOG_PREFIX} 15) Account archive: new Idea assign rejected =`,
    newIdeaAssignToArchivedAccount &&
      !newIdeaAssignToArchivedAccount.ok &&
      newIdeaAssignToArchivedAccount.error.code === 'ENTITY_ARCHIVED',
  );
  logger.debug(
    `${LOG_PREFIX} 16) Account archive: new Series rejected =`,
    !newSeriesUnderArchivedAccount.ok &&
      newSeriesUnderArchivedAccount.error.code === 'ENTITY_ARCHIVED',
  );
  logger.debug(
    `${LOG_PREFIX} 17) Account archive: new ContentPlan rejected =`,
    !newPlanUnderArchivedAccount.ok && newPlanUnderArchivedAccount.error.code === 'ENTITY_ARCHIVED',
  );

  // ── §14 TrendTopic Flow ──────────────────────────────────────────────────────
  const now = new Date();
  const past = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  const soonExpired = new Date(now.getTime() - 1000).toISOString();
  const notExpired = new Date(now.getTime() + 60 * 60 * 1000).toISOString();

  const trendExpired = await application.discovery.createTrendTopic.execute({
    creatorProfileId: profileA.id,
    title: 'P59 Trend Expired',
    sourceType: 'MANUAL_OBSERVATION',
    sourceRef: 'p59',
    evidence: 'p59 verification',
    observedAt: past,
    expiresAt: soonExpired,
  });
  const trendActive = await application.discovery.createTrendTopic.execute({
    creatorProfileId: profileA.id,
    title: 'P59 Trend Active',
    sourceType: 'MANUAL_OBSERVATION',
    sourceRef: 'p59',
    evidence: 'p59 verification',
    observedAt: now.toISOString(),
    expiresAt: notExpired,
  });
  const recentTrends = await application.discovery.listTrendTopics.execute({
    creatorProfileId: profileA.id,
  });
  const notExpiredTrends = await application.discovery.listTrendTopics.execute({
    creatorProfileId: profileA.id,
    query: { notExpiredAt: true },
  });
  logger.debug(
    `${LOG_PREFIX} 18) TrendTopic create (expired/active) ok =`,
    trendExpired.ok && trendActive.ok,
  );
  logger.debug(
    `${LOG_PREFIX} 19) listRecent sorted observedAt DESC (active before expired) =`,
    recentTrends.ok &&
      trendActive.ok &&
      trendExpired.ok &&
      recentTrends.value.findIndex((t) => t.id === trendActive.value.id) <
        recentTrends.value.findIndex((t) => t.id === trendExpired.value.id),
  );
  logger.debug(
    `${LOG_PREFIX} 20) notExpiredAt query excludes the expired trend, includes the active one =`,
    notExpiredTrends.ok &&
      trendActive.ok &&
      trendExpired.ok &&
      notExpiredTrends.value.some((t) => t.id === trendActive.value.id) &&
      !notExpiredTrends.value.some((t) => t.id === trendExpired.value.id),
  );
  logger.debug(
    `${LOG_PREFIX} 21) expired trend is not auto-archived (status still ACTIVE until an explicit archive call) =`,
    recentTrends.ok &&
      trendExpired.ok &&
      recentTrends.value.find((t) => t.id === trendExpired.value.id)?.status === 'ACTIVE',
  );

  // ── §15 ContentSeries Integration ────────────────────────────────────────────
  const planUnderSeriesA = await application.content.createPlan.execute({
    creatorProfileId: profileA.id,
    creatorAccountId: accountA.id,
    seriesId: seriesA.id,
    title: 'P59 Plan under Series A',
    contentType: 'SHORT_VIDEO',
  });
  const archiveSeriesA = await application.content.archiveSeries.execute({
    contentSeriesId: seriesA.id,
  });
  const planStillReferencesArchivedSeries =
    planUnderSeriesA.ok &&
    (await application.content.getPlan.execute({ contentPlanId: planUnderSeriesA.value.id }));
  const newPlanAgainstArchivedSeries = await application.content.createPlan.execute({
    creatorProfileId: profileA.id,
    creatorAccountId: accountA.id,
    seriesId: seriesA.id,
    title: 'Should not be created',
    contentType: 'SHORT_VIDEO',
  });
  logger.debug(
    `${LOG_PREFIX} 22) Series archive does not cascade to existing Plan reference =`,
    archiveSeriesA.ok &&
      planStillReferencesArchivedSeries &&
      planStillReferencesArchivedSeries.ok &&
      planStillReferencesArchivedSeries.value.seriesId === seriesA.id,
  );
  logger.debug(
    `${LOG_PREFIX} 23) new assignment against an archived Series is rejected =`,
    !newPlanAgainstArchivedSeries.ok &&
      newPlanAgainstArchivedSeries.error.code === 'ENTITY_ARCHIVED',
  );

  // ── §17 ContentPlan Update Matrix ────────────────────────────────────────────
  if (!planUnderSeriesA.ok) {
    logger.error(`${LOG_PREFIX} aborting update matrix — plan under Series A was not created`);
    return;
  }
  const planId = planUnderSeriesA.value.id;

  const renamed = await application.content.renamePlan.execute({
    contentPlanId: planId,
    title: 'P59 Plan Renamed',
  });
  const typed = await application.content.updatePlanType.execute({
    contentPlanId: planId,
    contentType: 'LONG_VIDEO',
  });
  const scheduled = await application.content.updatePlanPlannedPublishAt.execute({
    contentPlanId: planId,
    plannedPublishAt: '2026-09-01T00:00:00.000Z',
  });
  const clearedSeries = await application.content.clearPlanSeries.execute({
    contentPlanId: planId,
  });
  const reassignedTopic =
    topicAResult.ok &&
    (await application.content.assignPlanTopic.execute({
      contentPlanId: planId,
      topicId: topicAResult.value.id,
    }));
  const clearedTopic = await application.content.clearPlanTopic.execute({ contentPlanId: planId });
  const paused = await application.content.pausePlan.execute({ contentPlanId: planId });
  const resumed = await application.content.resumePlan.execute({ contentPlanId: planId });
  const cancelled = await application.content.cancelPlan.execute({ contentPlanId: planId });
  const restoredFromCancel = await application.content.resumePlan.execute({
    contentPlanId: planId,
  });
  const archived = await application.content.archivePlan.execute({ contentPlanId: planId });
  const restored = await application.content.restorePlan.execute({ contentPlanId: planId });

  const reloadedPlan = await application.content.getPlan.execute({ contentPlanId: planId });
  logger.debug(
    `${LOG_PREFIX} 24) ContentPlan update matrix (rename/type/plannedPublishAt/clear-series/assign+clear-topic/pause/resume/cancel/archive/restore) all succeeded =`,
    renamed.ok &&
      typed.ok &&
      scheduled.ok &&
      clearedSeries.ok &&
      reassignedTopic &&
      reassignedTopic.ok &&
      clearedTopic.ok &&
      paused.ok &&
      resumed.ok &&
      cancelled.ok &&
      restoredFromCancel.ok === false && // resumePlan only accepts PAUSED, not CANCELLED — see domain/content/README.md §9
      archived.ok &&
      restored.ok,
  );
  logger.debug(
    `${LOG_PREFIX} 25) final reloaded state matches the last applied mutation (restore -> ACTIVE) =`,
    reloadedPlan.ok &&
      reloadedPlan.value.title === 'P59 Plan Renamed' &&
      reloadedPlan.value.contentType === 'LONG_VIDEO' &&
      reloadedPlan.value.seriesId === null &&
      reloadedPlan.value.topicId === null &&
      reloadedPlan.value.recordStatus === 'ACTIVE',
  );

  // ── §18/§19 Lifecycle Persistence + PUBLISHED/REVIEWED Safety ───────────────
  const forwardStages = [
    'SCRIPTING',
    'READY_TO_SHOOT',
    'SHOOTING',
    'READY_TO_EDIT',
    'EDITING',
    'READY_TO_PUBLISH',
  ] as const;
  let forwardChainOk = true;
  for (const stage of forwardStages) {
    const transitioned = await application.content.transitionLifecycle.execute({
      contentPlanId: planId,
      targetStage: stage,
    });
    const reread = await application.content.getPlan.execute({ contentPlanId: planId });
    const stepOk = transitioned.ok && reread.ok && reread.value.lifecycleStage === stage;
    forwardChainOk = forwardChainOk && stepOk;
    logger.debug(`${LOG_PREFIX} 26.${stage}) forward transition + persisted reload ok =`, stepOk);
  }
  logger.debug(
    `${LOG_PREFIX} 26) full forward chain PLANNING->READY_TO_PUBLISH ok =`,
    forwardChainOk,
  );

  const rollbackToEditing = await application.content.transitionLifecycle.execute({
    contentPlanId: planId,
    targetStage: 'EDITING',
  });
  const rerereadAfterRollback = await application.content.getPlan.execute({
    contentPlanId: planId,
  });
  logger.debug(
    `${LOG_PREFIX} 27) rollback READY_TO_PUBLISH -> EDITING persisted =`,
    rollbackToEditing.ok &&
      rerereadAfterRollback.ok &&
      rerereadAfterRollback.value.lifecycleStage === 'EDITING',
  );

  // Advance to READY_TO_PUBLISH again for the PUBLISHED-safety probe.
  await application.content.transitionLifecycle.execute({
    contentPlanId: planId,
    targetStage: 'READY_TO_PUBLISH',
  });
  const beforePublishAttempt = await application.content.getPlan.execute({
    contentPlanId: planId,
  });
  const publishAttempt = await application.content.transitionLifecycle.execute({
    contentPlanId: planId,
    targetStage: 'PUBLISHED',
  });
  const afterPublishAttempt = await application.content.getPlan.execute({
    contentPlanId: planId,
  });
  logger.debug(
    `${LOG_PREFIX} 28) PUBLISHED transition rejected with PRECONDITION_UNAVAILABLE =`,
    !publishAttempt.ok && publishAttempt.error.code === 'PRECONDITION_UNAVAILABLE',
  );
  logger.debug(
    `${LOG_PREFIX} 29) DB lifecycleStage unchanged after rejected PUBLISHED attempt =`,
    beforePublishAttempt.ok &&
      afterPublishAttempt.ok &&
      beforePublishAttempt.value.lifecycleStage === afterPublishAttempt.value.lifecycleStage &&
      afterPublishAttempt.value.lifecycleStage === 'READY_TO_PUBLISH',
  );
  logger.debug(
    `${LOG_PREFIX} 30) updatedAt unchanged after rejected PUBLISHED attempt (no partial write) =`,
    beforePublishAttempt.ok &&
      afterPublishAttempt.ok &&
      beforePublishAttempt.value.updatedAt === afterPublishAttempt.value.updatedAt,
  );

  const reviewAttempt = await application.content.transitionLifecycle.execute({
    contentPlanId: planId,
    targetStage: 'REVIEWED',
  });
  logger.debug(
    `${LOG_PREFIX} 31) REVIEWED transition rejected with PRECONDITION_UNAVAILABLE =`,
    !reviewAttempt.ok && reviewAttempt.error.code === 'PRECONDITION_UNAVAILABLE',
  );

  logger.debug(`${LOG_PREFIX} done`);
}
