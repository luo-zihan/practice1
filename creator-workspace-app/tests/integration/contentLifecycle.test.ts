import { describe, expect, it } from 'vitest';
import type { ApplicationError } from '@/application/errors/ApplicationError';
import type { Result } from '@/lib/result';
import { createIntegrationApplication } from './testHarness';

function unwrap<T>(result: Result<T, ApplicationError>): T {
  if (!result.ok) throw new Error(`setup failed: ${result.error.code} ${result.error.safeMessage}`);
  return result.value;
}

async function setupPlan() {
  const { application } = createIntegrationApplication();
  const profile = unwrap(
    await application.creator.createProfile.execute({ displayName: 'Lifecycle Creator' }),
  );
  const account = unwrap(
    await application.creator.createAccount.execute({
      creatorProfileId: profile.id,
      name: 'Account',
      platformKind: 'CUSTOM',
    }),
  );
  const series = unwrap(
    await application.content.createSeries.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      name: 'Series',
    }),
  );
  const topic = unwrap(
    await application.discovery.createTopic.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Topic',
    }),
  );
  const plan = unwrap(
    await application.content.createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      seriesId: series.id,
      title: 'Plan',
      contentType: 'SHORT_VIDEO',
    }),
  );
  return { application, profile, account, series, topic, plan };
}

/** ContentSeries integration (P5.9 spec §15). */
describe('ContentSeries integration', () => {
  it('archiving a Series does not cascade to an existing ContentPlan reference', async () => {
    const { application, series, plan } = await setupPlan();

    const archived = await application.content.archiveSeries.execute({
      contentSeriesId: series.id,
    });
    expect(archived.ok).toBe(true);

    const reread = await application.content.getPlan.execute({ contentPlanId: plan.id });
    expect(reread.ok).toBe(true);
    if (reread.ok) expect(reread.value.seriesId).toBe(series.id);
  });

  it('rejects a new ContentPlan assignment against an archived Series', async () => {
    const { application, profile, account, series } = await setupPlan();
    await application.content.archiveSeries.execute({ contentSeriesId: series.id });

    const result = await application.content.createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      seriesId: series.id,
      title: 'Should not be created',
      contentType: 'SHORT_VIDEO',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('ENTITY_ARCHIVED');
  });
});

/** ContentPlan update surface (P5.9 spec §17) — every mutation persisted, reread, and reconfirmed. */
describe('ContentPlan update integration', () => {
  it('persists rename, contentType, plannedPublishAt, and Series/Topic assign+clear', async () => {
    const { application, plan, topic } = await setupPlan();

    await application.content.renamePlan.execute({ contentPlanId: plan.id, title: 'Renamed' });
    await application.content.updatePlanType.execute({
      contentPlanId: plan.id,
      contentType: 'LONG_VIDEO',
    });
    await application.content.updatePlanPlannedPublishAt.execute({
      contentPlanId: plan.id,
      plannedPublishAt: '2026-09-01T00:00:00.000Z',
    });
    await application.content.clearPlanSeries.execute({ contentPlanId: plan.id });
    await application.content.assignPlanTopic.execute({
      contentPlanId: plan.id,
      topicId: topic.id,
    });

    const midway = await application.content.getPlan.execute({ contentPlanId: plan.id });
    expect(midway.ok).toBe(true);
    if (midway.ok) {
      expect(midway.value.title).toBe('Renamed');
      expect(midway.value.contentType).toBe('LONG_VIDEO');
      expect(midway.value.plannedPublishAt).toBe('2026-09-01T00:00:00.000Z');
      expect(midway.value.seriesId).toBeNull();
      expect(midway.value.topicId).toBe(topic.id);
    }

    await application.content.clearPlanTopic.execute({ contentPlanId: plan.id });
    const afterClearTopic = await application.content.getPlan.execute({
      contentPlanId: plan.id,
    });
    expect(afterClearTopic.ok && afterClearTopic.value.topicId).toBeNull();
  });

  it('walks pause -> resume -> cancel -> archive -> restore, persisting recordStatus at each step', async () => {
    const { application, plan } = await setupPlan();

    const paused = await application.content.pausePlan.execute({ contentPlanId: plan.id });
    expect(paused.ok && paused.value.recordStatus).toBe('PAUSED');

    const resumed = await application.content.resumePlan.execute({ contentPlanId: plan.id });
    expect(resumed.ok && resumed.value.recordStatus).toBe('ACTIVE');

    const cancelled = await application.content.cancelPlan.execute({ contentPlanId: plan.id });
    expect(cancelled.ok && cancelled.value.recordStatus).toBe('CANCELLED');

    // CANCELLED does not accept a general resume (domain/content/README.md §9) — re-confirmed
    // through the real Use Case, not just the domain-level unit test.
    const resumeFromCancelled = await application.content.resumePlan.execute({
      contentPlanId: plan.id,
    });
    expect(resumeFromCancelled.ok).toBe(false);

    const archived = await application.content.archivePlan.execute({ contentPlanId: plan.id });
    expect(archived.ok && archived.value.recordStatus).toBe('ARCHIVED');

    const restored = await application.content.restorePlan.execute({ contentPlanId: plan.id });
    expect(restored.ok && restored.value.recordStatus).toBe('ACTIVE');

    const reread = await application.content.getPlan.execute({ contentPlanId: plan.id });
    expect(reread.ok && reread.value.recordStatus).toBe('ACTIVE');
  });
});

/** Lifecycle persistence + PUBLISHED/REVIEWED safety (P5.9 spec §18/§19). */
describe('ContentPlan lifecycle persistence', () => {
  const FORWARD_STAGES = [
    'SCRIPTING',
    'READY_TO_SHOOT',
    'SHOOTING',
    'READY_TO_EDIT',
    'EDITING',
    'READY_TO_PUBLISH',
  ] as const;

  it('advances PLANNING -> READY_TO_PUBLISH, persisting lifecycleStage at every step', async () => {
    const { application, plan } = await setupPlan();
    expect(plan.lifecycleStage).toBe('PLANNING');

    for (const stage of FORWARD_STAGES) {
      const transitioned = await application.content.transitionLifecycle.execute({
        contentPlanId: plan.id,
        targetStage: stage,
      });
      expect(transitioned.ok).toBe(true);

      const reread = await application.content.getPlan.execute({ contentPlanId: plan.id });
      expect(reread.ok && reread.value.lifecycleStage).toBe(stage);
    }
  });

  it('persists a rollback transition (EDITING -> READY_TO_SHOOT is not legal; READY_TO_EDIT -> SCRIPTING is)', async () => {
    const { application, plan } = await setupPlan();
    for (const stage of ['SCRIPTING', 'READY_TO_SHOOT', 'SHOOTING', 'READY_TO_EDIT'] as const) {
      await application.content.transitionLifecycle.execute({
        contentPlanId: plan.id,
        targetStage: stage,
      });
    }

    const rollback = await application.content.transitionLifecycle.execute({
      contentPlanId: plan.id,
      targetStage: 'SCRIPTING',
    });
    expect(rollback.ok).toBe(true);

    const reread = await application.content.getPlan.execute({ contentPlanId: plan.id });
    expect(reread.ok && reread.value.lifecycleStage).toBe('SCRIPTING');
  });

  it('rejects PUBLISHED with PRECONDITION_UNAVAILABLE and leaves the persisted stage/updatedAt untouched', async () => {
    const { application, plan } = await setupPlan();
    for (const stage of FORWARD_STAGES) {
      await application.content.transitionLifecycle.execute({
        contentPlanId: plan.id,
        targetStage: stage,
      });
    }

    const before = unwrap(await application.content.getPlan.execute({ contentPlanId: plan.id }));
    const attempt = await application.content.transitionLifecycle.execute({
      contentPlanId: plan.id,
      targetStage: 'PUBLISHED',
    });
    const after = unwrap(await application.content.getPlan.execute({ contentPlanId: plan.id }));

    expect(attempt.ok).toBe(false);
    if (!attempt.ok) expect(attempt.error.code).toBe('PRECONDITION_UNAVAILABLE');
    expect(after.lifecycleStage).toBe(before.lifecycleStage);
    expect(after.lifecycleStage).toBe('READY_TO_PUBLISH');
    expect(after.updatedAt).toBe(before.updatedAt);
  });

  it('rejects REVIEWED with PRECONDITION_UNAVAILABLE — no caller-supplied boolean can bypass this', async () => {
    const { application, plan } = await setupPlan();
    for (const stage of FORWARD_STAGES) {
      await application.content.transitionLifecycle.execute({
        contentPlanId: plan.id,
        targetStage: stage,
      });
    }

    const attempt = await application.content.transitionLifecycle.execute({
      contentPlanId: plan.id,
      targetStage: 'REVIEWED',
    });
    expect(attempt.ok).toBe(false);
    if (!attempt.ok) expect(attempt.error.code).toBe('PRECONDITION_UNAVAILABLE');

    // The Use Case's own input type has no boolean field to smuggle "yes it's published" through
    // — this is a compile-time guarantee, illustrated here by the object literal only accepting
    // `contentPlanId`/`targetStage`.
    const reread = await application.content.getPlan.execute({ contentPlanId: plan.id });
    expect(reread.ok && reread.value.lifecycleStage).toBe('READY_TO_PUBLISH');
  });
});
