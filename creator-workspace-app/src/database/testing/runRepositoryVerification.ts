import type { SQLiteDatabase } from 'expo-sqlite';
import type { UnitOfWork } from '@/application/transaction/UnitOfWork';
import { createContentPlan } from '@/domain/content/factories';
import { toContentSeriesId } from '@/domain/content/ids';
import { createCreatorAccount, createCreatorProfile } from '@/domain/creator/factories';
import { toCreatorAccountId, toCreatorProfileId } from '@/domain/creator/ids';
import { createIdea, createTopic, createTrendTopic } from '@/domain/discovery/factories';
import { toTopicId } from '@/domain/discovery/ids';
import { logger } from '@/lib/logger/logger';
import type { AppDrizzleClient } from '../drizzleClient';
import { createSqliteContentPlanRepository } from '../repositories/SqliteContentPlanRepository';
import { createSqliteContentSeriesRepository } from '../repositories/SqliteContentSeriesRepository';
import { createSqliteCreatorAccountRepository } from '../repositories/SqliteCreatorAccountRepository';
import { createSqliteCreatorProfileRepository } from '../repositories/SqliteCreatorProfileRepository';
import { createSqliteIdeaRepository } from '../repositories/SqliteIdeaRepository';
import { createSqliteTopicRepository } from '../repositories/SqliteTopicRepository';
import { createSqliteTrendTopicRepository } from '../repositories/SqliteTrendTopicRepository';

const LOG_PREFIX = '[p56-verify]';

/**
 * Development-only, real-SQLite integration verification for the P5.6 repositories — same
 * rationale as `runDatabaseIntegrationVerification.ts` (P4.8) / `runBusinessSchemaVerification.ts`
 * (P5.5): expo-sqlite cannot run under Jest/Vitest. NOT wired into any startup path — manual
 * wiring procedure identical to the other two files in this directory. Assumes the caller already
 * ran `initializeDatabase()` to `READY`. Every row uses a `p56-verify-` id prefix.
 */
export function runRepositoryVerification(
  drizzleClient: AppDrizzleClient,
  sqliteClient: SQLiteDatabase,
  unitOfWork: UnitOfWork,
): void {
  if (!__DEV__) return;

  logger.debug(`${LOG_PREFIX} starting`);

  const profileRepo = createSqliteCreatorProfileRepository(drizzleClient);
  const accountRepo = createSqliteCreatorAccountRepository(drizzleClient);
  const ideaRepo = createSqliteIdeaRepository(drizzleClient);
  const topicRepo = createSqliteTopicRepository(drizzleClient);
  const trendRepo = createSqliteTrendTopicRepository(drizzleClient);
  const seriesRepo = createSqliteContentSeriesRepository(drizzleClient);
  const planRepo = createSqliteContentPlanRepository(drizzleClient);

  // 1) Profile insert/get/update
  const profile = {
    ...createCreatorProfile({ displayName: 'P56 Verify Creator' }),
    id: toCreatorProfileId('p56-verify-profile-1'),
  };
  profileRepo.insert(profile);
  const gotProfile = profileRepo.getById(profile.id);
  const updated = profileRepo.update({ ...profile, displayName: 'Renamed' });
  logger.debug(
    `${LOG_PREFIX} 1) profile insert/get/update ok =`,
    gotProfile?.displayName === 'P56 Verify Creator' &&
      updated &&
      profileRepo.getById(profile.id)?.displayName === 'Renamed',
  );

  // 2) Account listByProfile
  const account = {
    ...createCreatorAccount({
      creatorProfileId: profile.id,
      name: 'P56 Account',
      platformKind: 'CUSTOM',
    }),
    id: toCreatorAccountId('p56-verify-account-1'),
  };
  accountRepo.insert(account);
  const accountsForProfile = accountRepo.listByProfile(profile.id);
  logger.debug(`${LOG_PREFIX} 2) account listByProfile ok =`, accountsForProfile.length === 1);

  // 3) Idea unassigned/account filters
  const assignedIdea = {
    ...createIdea({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Assigned',
    }),
    id: 'p56-verify-idea-assigned' as ReturnType<typeof createIdea>['id'],
  };
  const unassignedIdea = {
    ...createIdea({ creatorProfileId: profile.id, title: 'Unassigned' }),
    id: 'p56-verify-idea-unassigned' as ReturnType<typeof createIdea>['id'],
  };
  ideaRepo.insert(assignedIdea);
  ideaRepo.insert(unassignedIdea);
  // `includeUnassigned` alone (no `creatorAccountId`) restricts to just the unassigned inbox —
  // matches the combined-filter contract already proven in ideaRepositoryContract.ts.
  const unassignedOnly = ideaRepo.listByProfile(profile.id, { includeUnassigned: true });
  const combined = ideaRepo.listByProfile(profile.id, {
    creatorAccountId: account.id,
    includeUnassigned: true,
  });
  const byAccount = ideaRepo.listByAccount(account.id);
  logger.debug(
    `${LOG_PREFIX} 3) idea unassigned/account filters ok =`,
    unassignedOnly.length === 1 &&
      unassignedOnly[0]?.id === unassignedIdea.id &&
      combined.length === 2 &&
      byAccount.length === 1 &&
      byAccount[0]?.id === assignedIdea.id,
  );

  // 4) Topic filters
  const topic = {
    ...createTopic({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'P56 Topic',
    }),
    id: toTopicId('p56-verify-topic-1'),
  };
  topicRepo.insert(topic);
  const topicsForAccount = topicRepo.listByAccount(account.id);
  logger.debug(`${LOG_PREFIX} 4) topic filters ok =`, topicsForAccount.length === 1);

  // 5) Trend recent order
  const trendOld = {
    ...createTrendTopic({
      creatorProfileId: profile.id,
      title: 'Old trend',
      sourceType: 'PLATFORM',
      sourceRef: 'xhs',
      evidence: 'e',
      observedAt: '2026-01-01T00:00:00.000Z',
    }),
    id: 'p56-verify-trend-old' as ReturnType<typeof createTrendTopic>['id'],
  };
  const trendNew = {
    ...createTrendTopic({
      creatorProfileId: profile.id,
      title: 'New trend',
      sourceType: 'PLATFORM',
      sourceRef: 'xhs',
      evidence: 'e',
      observedAt: '2026-06-01T00:00:00.000Z',
    }),
    id: 'p56-verify-trend-new' as ReturnType<typeof createTrendTopic>['id'],
  };
  trendRepo.insert(trendOld);
  trendRepo.insert(trendNew);
  const recent = trendRepo.listRecent(profile.id);
  logger.debug(`${LOG_PREFIX} 5) trend recent order ok =`, recent[0]?.id === trendNew.id);

  // 6) Series listByAccount
  const seriesEntity = {
    id: toContentSeriesId('p56-verify-series-1'),
    creatorProfileId: profile.id,
    creatorAccountId: account.id,
    name: 'P56 Series',
    description: null,
    status: 'ACTIVE' as const,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    archivedAt: null,
    deletedAt: null,
  };
  seriesRepo.insert(seriesEntity);
  const seriesForAccount = seriesRepo.listByAccount(account.id);
  logger.debug(`${LOG_PREFIX} 6) series listByAccount ok =`, seriesForAccount.length === 1);

  // 7) ContentPlan insert/get
  const plan = {
    ...createContentPlan({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      seriesId: seriesEntity.id,
      topicId: topic.id,
      title: 'P56 Plan',
      contentType: 'SHORT_VIDEO',
      plannedPublishAt: '2026-07-15T00:00:00.000Z',
    }),
    id: 'p56-verify-plan-1' as ReturnType<typeof createContentPlan>['id'],
  };
  planRepo.insert(plan);
  logger.debug(
    `${LOG_PREFIX} 7) plan insert/get ok =`,
    planRepo.getById(plan.id)?.title === 'P56 Plan',
  );

  // 8) lifecycle filter / 9) recordStatus filter
  logger.debug(
    `${LOG_PREFIX} 8) lifecycle filter ok =`,
    planRepo.listByAccount(account.id, { lifecycleStage: 'PLANNING' }).length === 1 &&
      planRepo.listByAccount(account.id, { lifecycleStage: 'PUBLISHED' }).length === 0,
  );
  logger.debug(
    `${LOG_PREFIX} 9) recordStatus filter ok =`,
    planRepo.listByAccount(account.id, { recordStatus: 'ACTIVE' }).length === 1 &&
      planRepo.listByAccount(account.id, { recordStatus: 'PAUSED' }).length === 0,
  );

  // 10) planned range / listPlannedBetween (calendar convenience method, spec §34)
  const inRange = planRepo.listPlannedBetween(
    account.id,
    '2026-07-01T00:00:00.000Z',
    '2026-07-31T00:00:00.000Z',
  );
  const outOfRange = planRepo.listPlannedBetween(
    account.id,
    '2026-08-01T00:00:00.000Z',
    '2026-08-31T00:00:00.000Z',
  );
  logger.debug(
    `${LOG_PREFIX} 10) planned range ok =`,
    inRange.length === 1 && outOfRange.length === 0,
  );

  // 11) pagination
  for (let i = 0; i < 4; i += 1) {
    planRepo.insert(
      createContentPlan({
        creatorProfileId: profile.id,
        creatorAccountId: account.id,
        title: `P56 Plan Extra ${i}`,
        contentType: 'SHORT_VIDEO',
      }),
    );
  }
  const page1 = planRepo.listByAccount(account.id, { limit: 2, offset: 0 });
  const page2 = planRepo.listByAccount(account.id, { limit: 2, offset: 2 });
  logger.debug(
    `${LOG_PREFIX} 11) pagination ok =`,
    page1.length === 2 && page2.length === 2 && page1[0]?.id !== page2[0]?.id,
  );

  // 12/13) soft deleted invisible / includeDeleted
  planRepo.update({ ...plan, deletedAt: '2026-08-01T00:00:00.000Z' });
  logger.debug(
    `${LOG_PREFIX} 12/13) soft delete default-invisible, includeDeleted works =`,
    planRepo.getById(plan.id) === null &&
      planRepo.getById(plan.id, { includeDeleted: true }) !== null,
  );

  // 14) duplicate insert fails
  let duplicateRejected = false;
  try {
    profileRepo.insert(profile);
  } catch {
    duplicateRejected = true;
  }
  logger.debug(`${LOG_PREFIX} 14) duplicate insert fails ok =`, duplicateRejected);

  // 15) update missing does not insert
  const ghostProfile = createCreatorProfile({ displayName: 'Ghost' });
  const ghostUpdateResult = profileRepo.update(ghostProfile);
  logger.debug(
    `${LOG_PREFIX} 15) update missing does not insert ok =`,
    ghostUpdateResult === false && profileRepo.getById(ghostProfile.id) === null,
  );

  // 16) multi-repository transaction commit
  const txProfile = createCreatorProfile({ displayName: 'TX Profile' });
  const txAccount = createCreatorAccount({
    creatorProfileId: txProfile.id,
    name: 'TX Account',
    platformKind: 'CUSTOM',
  });
  unitOfWork.run((context) => {
    context.repositories.creatorProfiles.insert(txProfile);
    context.repositories.creatorAccounts.insert(txAccount);
  });
  logger.debug(
    `${LOG_PREFIX} 16) multi-repository transaction commit ok =`,
    profileRepo.getById(txProfile.id) !== null && accountRepo.getById(txAccount.id) !== null,
  );

  // 17) multi-repository rollback
  const rollbackProfile = createCreatorProfile({ displayName: 'Rollback Profile' });
  let rollbackThrew = false;
  try {
    unitOfWork.run((context) => {
      context.repositories.creatorProfiles.insert(rollbackProfile);
      // Invalid FK — must throw and roll back the profile insert above too.
      context.repositories.creatorAccounts.insert(
        createCreatorAccount({
          creatorProfileId: toCreatorProfileId('p56-verify-nonexistent-profile'),
          name: 'Invalid',
          platformKind: 'CUSTOM',
        }),
      );
    });
  } catch {
    rollbackThrew = true;
  }
  logger.debug(
    `${LOG_PREFIX} 17) multi-repository rollback ok =`,
    rollbackThrew && profileRepo.getById(rollbackProfile.id) === null,
  );

  // 18) FK behavior still intact (P5.5 already proved this at the schema level; re-confirmed here through the repository layer)
  let fkRejected = false;
  try {
    accountRepo.insert(
      createCreatorAccount({
        creatorProfileId: toCreatorProfileId('p56-verify-missing-profile'),
        name: 'Orphan',
        platformKind: 'CUSTOM',
      }),
    );
  } catch {
    fkRejected = true;
  }
  logger.debug(`${LOG_PREFIX} 18) FK behavior still intact ok =`, fkRejected);

  // Query plan checks (dev-only diagnostics, not a runtime optimizer — P5.6 spec §35).
  try {
    const planQueryPlan = sqliteClient.getAllSync(
      "EXPLAIN QUERY PLAN SELECT * FROM content_plans WHERE creator_account_id = 'x' AND record_status = 'ACTIVE' ORDER BY planned_publish_at",
    );
    logger.debug(
      `${LOG_PREFIX} query plan (content_plans by account+recordStatus+plannedPublishAt) =`,
      JSON.stringify(planQueryPlan),
    );
  } catch (error) {
    logger.debug(`${LOG_PREFIX} content_plans query plan check skipped:`, String(error));
  }
  try {
    const trendQueryPlan = sqliteClient.getAllSync(
      "EXPLAIN QUERY PLAN SELECT * FROM trend_topics WHERE creator_profile_id = 'x' ORDER BY observed_at DESC",
    );
    logger.debug(
      `${LOG_PREFIX} query plan (trend_topics by profile+observedAt) =`,
      JSON.stringify(trendQueryPlan),
    );
  } catch (error) {
    logger.debug(`${LOG_PREFIX} trend_topics query plan check skipped:`, String(error));
  }

  logger.debug(`${LOG_PREFIX} done`);
}
