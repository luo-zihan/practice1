import { eq } from 'drizzle-orm';
import { createContentPlan, createContentSeries } from '@/domain/content/factories';
import { toContentSeriesId } from '@/domain/content/ids';
import { createCreatorAccount, createCreatorProfile } from '@/domain/creator/factories';
import { toCreatorAccountId, toCreatorProfileId } from '@/domain/creator/ids';
import { createIdea, createTopic, createTrendTopic } from '@/domain/discovery/factories';
import { toTopicId } from '@/domain/discovery/ids';
import { logger } from '@/lib/logger/logger';
import type { AppDrizzleClient } from '../drizzleClient';
import {
  fromContentPlanRow,
  fromContentSeriesRow,
  fromCreatorAccountRow,
  fromCreatorProfileRow,
  fromIdeaRow,
  fromTopicRow,
  fromTrendTopicRow,
  toContentPlanRow,
  toContentSeriesRow,
  toCreatorAccountRow,
  toCreatorProfileRow,
  toIdeaRow,
  toTopicRow,
  toTrendTopicRow,
} from '../mappers';
import {
  contentPlans,
  contentSeries,
  creatorAccounts,
  creatorProfiles,
  ideas,
  topics,
  trendTopics,
} from '../schema';

const LOG_PREFIX = '[p55-verify]';

/**
 * Development-only, real-SQLite integration verification for the P5.5 first business schema
 * batch — same rationale as `runDatabaseIntegrationVerification.ts` (P4.8): expo-sqlite cannot
 * run under Jest/Vitest, so real FK/CHECK enforcement and mapper round-trips can only be proven
 * on-device. NOT wired into any startup path — see that file's doc comment for the manual wiring
 * procedure (temporarily call from `app/_layout.tsx`, observe via `adb logcat | grep p55-verify`,
 * revert before committing). Assumes the caller already ran `initializeDatabase()` to `READY`
 * (both migrations applied) — this file only exercises the business tables, not the migration
 * lifecycle itself (see `runDatabaseIntegrationVerification.ts` for that).
 *
 * Every row this creates uses a `p55-verify-` id prefix so it's trivially distinguishable from
 * real app data and safe to leave in a disposable dev/emulator database.
 */
export function runBusinessSchemaVerification(drizzleClient: AppDrizzleClient): void {
  if (!__DEV__) return;

  logger.debug(`${LOG_PREFIX} starting`);

  // D1/D2) FK failure probes against a profile that doesn't exist — must throw, never silently succeed.
  expectThrow('D1', 'account insert with missing profile', () => {
    drizzleClient
      .insert(creatorAccounts)
      .values(
        toCreatorAccountRow(
          createCreatorAccount({
            creatorProfileId: toCreatorProfileId('p55-verify-missing-profile'),
            name: 'Orphan account',
            platformKind: 'CUSTOM',
          }),
        ),
      )
      .run();
  });

  expectThrow('D2', 'idea insert with missing profile', () => {
    drizzleClient
      .insert(ideas)
      .values(
        toIdeaRow(
          createIdea({
            creatorProfileId: toCreatorProfileId('p55-verify-missing-profile'),
            title: 'Orphan idea',
          }),
        ),
      )
      .run();
  });

  // E) Valid graph insert — profile -> account -> idea/series/topic -> plan, every FK satisfied.
  const profile = {
    ...createCreatorProfile({ displayName: 'P55 Verify Creator' }),
    id: toCreatorProfileId('p55-verify-profile-1'),
  };
  drizzleClient.insert(creatorProfiles).values(toCreatorProfileRow(profile)).run();

  const account = {
    ...createCreatorAccount({
      creatorProfileId: profile.id,
      name: 'P55 Verify Account',
      platformKind: 'CUSTOM',
    }),
    id: toCreatorAccountId('p55-verify-account-1'),
  };
  drizzleClient.insert(creatorAccounts).values(toCreatorAccountRow(account)).run();

  const idea = {
    ...createIdea({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'P55 Verify Idea',
    }),
    id: 'p55-verify-idea-1' as ReturnType<typeof createIdea>['id'],
  };
  drizzleClient.insert(ideas).values(toIdeaRow(idea)).run();

  const series = {
    ...createContentSeries({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      name: 'P55 Verify Series',
    }),
    id: toContentSeriesId('p55-verify-series-1'),
  };
  drizzleClient.insert(contentSeries).values(toContentSeriesRow(series)).run();

  const topic = {
    ...createTopic({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'P55 Verify Topic',
    }),
    id: toTopicId('p55-verify-topic-1'),
  };
  drizzleClient.insert(topics).values(toTopicRow(topic)).run();

  const plan = {
    ...createContentPlan({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      seriesId: series.id,
      topicId: topic.id,
      title: 'P55 Verify Plan',
      contentType: 'SHORT_VIDEO',
    }),
    id: 'p55-verify-plan-1' as ReturnType<typeof createContentPlan>['id'],
  };
  drizzleClient.insert(contentPlans).values(toContentPlanRow(plan)).run();

  logger.debug(
    `${LOG_PREFIX} E) valid graph insert succeeded (profile -> account -> idea/series/topic -> plan)`,
  );

  // D3/D4) Invalid-reference FK failures, now that a real graph exists to contrast against.
  expectThrow('D3', 'plan insert with a non-existent seriesId', () => {
    drizzleClient
      .insert(contentPlans)
      .values(
        toContentPlanRow({
          ...plan,
          id: 'p55-verify-plan-bad-series' as typeof plan.id,
          seriesId: toContentSeriesId('p55-verify-nonexistent-series'),
        }),
      )
      .run();
  });

  expectThrow('D4', 'plan insert with a non-existent topicId', () => {
    drizzleClient
      .insert(contentPlans)
      .values(
        toContentPlanRow({
          ...plan,
          id: 'p55-verify-plan-bad-topic' as typeof plan.id,
          topicId: toTopicId('p55-verify-nonexistent-topic'),
        }),
      )
      .run();
  });

  // F1/F2) Delete restrict — a parent with existing children must refuse a hard delete.
  expectThrow('F1', 'deleting a profile with existing accounts', () => {
    drizzleClient.delete(creatorProfiles).where(eq(creatorProfiles.id, profile.id)).run();
  });

  expectThrow('F2', 'deleting a series with an existing plan', () => {
    drizzleClient.delete(contentSeries).where(eq(contentSeries.id, series.id)).run();
  });

  // G1-G6) Mapper round-trip — read every row of the graph back and confirm from*Row() reproduces the original entity.
  checkRoundTrip('G1', 'CreatorProfile', profile, () => {
    const row = drizzleClient
      .select()
      .from(creatorProfiles)
      .where(eq(creatorProfiles.id, profile.id))
      .get();
    return row ? fromCreatorProfileRow(row) : undefined;
  });

  checkRoundTrip('G2', 'CreatorAccount', account, () => {
    const row = drizzleClient
      .select()
      .from(creatorAccounts)
      .where(eq(creatorAccounts.id, account.id))
      .get();
    return row ? fromCreatorAccountRow(row) : undefined;
  });

  checkRoundTrip('G3', 'Idea', idea, () => {
    const row = drizzleClient.select().from(ideas).where(eq(ideas.id, idea.id)).get();
    return row ? fromIdeaRow(row) : undefined;
  });

  checkRoundTrip('G4', 'Topic', topic, () => {
    const row = drizzleClient.select().from(topics).where(eq(topics.id, topic.id)).get();
    return row ? fromTopicRow(row) : undefined;
  });

  checkRoundTrip('G5', 'ContentSeries', series, () => {
    const row = drizzleClient
      .select()
      .from(contentSeries)
      .where(eq(contentSeries.id, series.id))
      .get();
    return row ? fromContentSeriesRow(row) : undefined;
  });

  checkRoundTrip('G6', 'ContentPlan', plan, () => {
    const row = drizzleClient.select().from(contentPlans).where(eq(contentPlans.id, plan.id)).get();
    return row ? fromContentPlanRow(row) : undefined;
  });

  // G7) TrendTopic, exercised standalone (not part of the FK graph above — creatorAccountId is nullable).
  const trend = {
    ...createTrendTopic({
      creatorProfileId: profile.id,
      title: 'P55 Verify Trend',
      sourceType: 'MANUAL_OBSERVATION',
      sourceRef: 'creator manual observation',
      evidence: 'p55 verification run',
      observedAt: new Date().toISOString(),
    }),
    id: 'p55-verify-trend-1' as ReturnType<typeof createTrendTopic>['id'],
  };
  drizzleClient.insert(trendTopics).values(toTrendTopicRow(trend)).run();
  checkRoundTrip('G7', 'TrendTopic', trend, () => {
    const row = drizzleClient.select().from(trendTopics).where(eq(trendTopics.id, trend.id)).get();
    return row ? fromTrendTopicRow(row) : undefined;
  });

  logger.debug(`${LOG_PREFIX} done`);
}

function expectThrow(step: string, description: string, action: () => void): void {
  try {
    action();
    logger.error(`${LOG_PREFIX} ${step}) FAIL — ${description} did not throw`);
  } catch (error) {
    logger.debug(`${LOG_PREFIX} ${step}) ${description} correctly rejected:`, String(error));
  }
}

function checkRoundTrip<T>(
  step: string,
  entityName: string,
  original: T,
  reread: () => T | undefined,
): void {
  const rebuilt = reread();
  const matches = JSON.stringify(rebuilt) === JSON.stringify(original);
  logger.debug(`${LOG_PREFIX} ${step}) ${entityName} round-trip matches =`, matches);
}
