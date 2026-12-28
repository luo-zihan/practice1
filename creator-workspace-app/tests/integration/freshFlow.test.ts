import { describe, expect, it } from 'vitest';
import { createIntegrationApplication } from './testHarness';

/**
 * The "fresh database" flow (P5.9 spec §三): Profile -> Account -> Idea -> convert to Topic ->
 * TrendTopic -> Series -> ContentPlan -> read everything back through the Application public API,
 * in one continuous chain — proving entity ids/ownership/timestamps round-trip correctly across
 * every domain module at once, not just within a single one.
 */
describe('fresh flow: Profile -> Account -> Idea -> Topic -> TrendTopic -> Series -> ContentPlan', () => {
  it('round-trips the full graph with correct ids, ownership, and timestamps', async () => {
    const { application } = createIntegrationApplication();

    const profileResult = await application.creator.createProfile.execute({
      displayName: 'Fresh Flow Creator',
    });
    expect(profileResult.ok).toBe(true);
    if (!profileResult.ok) return;
    const profile = profileResult.value;
    expect(profile.id).toBeTruthy();
    expect(profile.createdAt).toBe(profile.updatedAt);

    const accountResult = await application.creator.createAccount.execute({
      creatorProfileId: profile.id,
      name: 'Fresh Flow Account',
      platformKind: 'TIKTOK',
    });
    expect(accountResult.ok).toBe(true);
    if (!accountResult.ok) return;
    const account = accountResult.value;
    expect(account.creatorProfileId).toBe(profile.id);

    const ideaResult = await application.discovery.createIdea.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Fresh Flow Idea',
    });
    expect(ideaResult.ok).toBe(true);
    if (!ideaResult.ok) return;
    const idea = ideaResult.value;
    expect(idea.creatorProfileId).toBe(profile.id);
    expect(idea.creatorAccountId).toBe(account.id);

    const topicResult = await application.discovery.convertIdeaToTopic.execute({
      ideaId: idea.id,
    });
    expect(topicResult.ok).toBe(true);
    if (!topicResult.ok) return;
    const topic = topicResult.value;
    expect(topic.creatorProfileId).toBe(profile.id);
    expect(topic.creatorAccountId).toBe(account.id);
    expect(topic.title).toBe(idea.title);

    // Original Idea is left completely untouched by the conversion (P5.7 §"Source Link" behavior).
    const ideaAfterConvert = await application.discovery.listIdeas.execute({
      creatorProfileId: profile.id,
    });
    expect(ideaAfterConvert.ok).toBe(true);
    if (ideaAfterConvert.ok) {
      const stillThere = ideaAfterConvert.value.find((i) => i.id === idea.id);
      expect(stillThere?.status).toBe('ACTIVE');
      expect(stillThere?.archivedAt).toBeNull();
      expect(stillThere?.deletedAt).toBeNull();
    }

    const trendResult = await application.discovery.createTrendTopic.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Fresh Flow Trend',
      sourceType: 'MANUAL_OBSERVATION',
      sourceRef: 'fresh-flow-test',
      evidence: 'integration test evidence',
      observedAt: '2026-02-01T00:00:00.000Z',
    });
    expect(trendResult.ok).toBe(true);
    if (!trendResult.ok) return;
    expect(trendResult.value.creatorProfileId).toBe(profile.id);

    const seriesResult = await application.content.createSeries.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      name: 'Fresh Flow Series',
    });
    expect(seriesResult.ok).toBe(true);
    if (!seriesResult.ok) return;
    const series = seriesResult.value;
    expect(series.creatorProfileId).toBe(profile.id);
    expect(series.creatorAccountId).toBe(account.id);

    const planResult = await application.content.createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      seriesId: series.id,
      topicId: topic.id,
      title: 'Fresh Flow Plan',
      contentType: 'SHORT_VIDEO',
    });
    expect(planResult.ok).toBe(true);
    if (!planResult.ok) return;
    const plan = planResult.value;
    expect(plan.creatorProfileId).toBe(profile.id);
    expect(plan.creatorAccountId).toBe(account.id);
    expect(plan.seriesId).toBe(series.id);
    expect(plan.topicId).toBe(topic.id);
    expect(plan.lifecycleStage).toBe('PLANNING');
    expect(plan.recordStatus).toBe('ACTIVE');

    // Read everything back through the Application public API — not the Fake repositories
    // directly — proving the query Use Cases surface the same graph that was just built.
    const reloadedProfile = await application.creator.getProfile.execute({
      creatorProfileId: profile.id,
    });
    const reloadedAccounts = await application.creator.listAccounts.execute({
      creatorProfileId: profile.id,
    });
    const reloadedIdeas = await application.discovery.listIdeas.execute({
      creatorProfileId: profile.id,
    });
    const reloadedTopics = await application.discovery.listTopics.execute({
      creatorProfileId: profile.id,
    });
    const reloadedTrends = await application.discovery.listTrendTopics.execute({
      creatorProfileId: profile.id,
    });
    const reloadedSeries = await application.content.listSeries.execute({
      creatorAccountId: account.id,
    });
    const reloadedPlans = await application.content.listPlans.execute({
      creatorAccountId: account.id,
    });

    expect(reloadedProfile.ok && reloadedProfile.value.id).toBe(profile.id);
    expect(reloadedAccounts.ok && reloadedAccounts.value.some((a) => a.id === account.id)).toBe(
      true,
    );
    expect(reloadedIdeas.ok && reloadedIdeas.value.some((i) => i.id === idea.id)).toBe(true);
    expect(reloadedTopics.ok && reloadedTopics.value.some((t) => t.id === topic.id)).toBe(true);
    expect(
      reloadedTrends.ok && reloadedTrends.value.some((t) => t.id === trendResult.value.id),
    ).toBe(true);
    expect(reloadedSeries.ok && reloadedSeries.value.some((s) => s.id === series.id)).toBe(true);
    expect(reloadedPlans.ok && reloadedPlans.value.some((p) => p.id === plan.id)).toBe(true);
  });
});
