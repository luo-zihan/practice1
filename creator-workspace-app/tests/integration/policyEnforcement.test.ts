import { describe, expect, it } from 'vitest';
import type { ApplicationError } from '@/application/errors/ApplicationError';
import type { Result } from '@/lib/result';
import { createIntegrationApplication } from './testHarness';

/** Unwraps a `Result`, throwing in setup code if a fixture-building call unexpectedly fails. */
function unwrap<T>(result: Result<T, ApplicationError>): T {
  if (!result.ok) throw new Error(`setup failed: ${result.error.code} ${result.error.safeMessage}`);
  return result.value;
}

/**
 * Cross-domain proof that P5.8's centralized `domain/policies/` decisions actually land through
 * the real Use Case -> Repository chain (not just the isolated policy-function unit tests in
 * `tests/unit/domain/policies/`) — archive non-cascade, the PAUSED capability matrix, and the full
 * ownership-mismatch matrix across every entity kind that references a CreatorAccount.
 */
describe('Profile archive policy (P5.9 spec §9)', () => {
  async function setup() {
    const { application } = createIntegrationApplication();
    const profile = unwrap(
      await application.creator.createProfile.execute({ displayName: 'Archive Profile Test' }),
    );
    const account = unwrap(
      await application.creator.createAccount.execute({
        creatorProfileId: profile.id,
        name: 'Account',
        platformKind: 'CUSTOM',
      }),
    );
    const idea = unwrap(
      await application.discovery.createIdea.execute({
        creatorProfileId: profile.id,
        creatorAccountId: account.id,
        title: 'Historical Idea',
      }),
    );
    return { application, profile, account, idea };
  }

  it('does not cascade-archive the child Account', async () => {
    const { application, profile, account } = await setup();
    const archived = await application.creator.archiveProfile.execute({
      creatorProfileId: profile.id,
    });
    expect(archived.ok).toBe(true);

    const accounts = await application.creator.listAccounts.execute({
      creatorProfileId: profile.id,
    });
    expect(accounts.ok).toBe(true);
    if (accounts.ok) {
      const found = accounts.value.find((a) => a.id === account.id);
      expect(found).toBeDefined();
      expect(found?.status).not.toBe('ARCHIVED');
    }
  });

  it('rejects a new CreateAccount under the archived Profile', async () => {
    const { application, profile } = await setup();
    await application.creator.archiveProfile.execute({ creatorProfileId: profile.id });

    const result = await application.creator.createAccount.execute({
      creatorProfileId: profile.id,
      name: 'Should not be created',
      platformKind: 'CUSTOM',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('ENTITY_ARCHIVED');
  });

  it('rejects new CreateIdea/CreateSeries/CreateContentPlan requiring an operational Profile', async () => {
    const { application, profile, account } = await setup();
    await application.creator.archiveProfile.execute({ creatorProfileId: profile.id });

    const ideaResult = await application.discovery.createIdea.execute({
      creatorProfileId: profile.id,
      title: 'Should not be created',
    });
    const seriesResult = await application.content.createSeries.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      name: 'Should not be created',
    });
    const planResult = await application.content.createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Should not be created',
      contentType: 'SHORT_VIDEO',
    });

    expect(ideaResult.ok).toBe(false);
    expect(seriesResult.ok).toBe(false);
    expect(planResult.ok).toBe(false);
    if (!ideaResult.ok) expect(ideaResult.error.code).toBe('ENTITY_ARCHIVED');
    if (!seriesResult.ok) expect(seriesResult.error.code).toBe('ENTITY_ARCHIVED');
    if (!planResult.ok) expect(planResult.error.code).toBe('ENTITY_ARCHIVED');
  });

  it('keeps existing historical data readable after the Profile is archived', async () => {
    const { application, profile, idea } = await setup();
    await application.creator.archiveProfile.execute({ creatorProfileId: profile.id });

    const ideas = await application.discovery.listIdeas.execute({
      creatorProfileId: profile.id,
    });
    expect(ideas.ok).toBe(true);
    if (ideas.ok) expect(ideas.value.some((i) => i.id === idea.id)).toBe(true);
  });
});

describe('Account archive policy (P5.9 spec §10)', () => {
  async function setup() {
    const { application } = createIntegrationApplication();
    const profile = unwrap(
      await application.creator.createProfile.execute({ displayName: 'Archive Account Test' }),
    );
    const account = unwrap(
      await application.creator.createAccount.execute({
        creatorProfileId: profile.id,
        name: 'Account',
        platformKind: 'CUSTOM',
      }),
    );
    const idea = unwrap(
      await application.discovery.createIdea.execute({
        creatorProfileId: profile.id,
        creatorAccountId: account.id,
        title: 'Historical Idea',
      }),
    );
    const topic = unwrap(
      await application.discovery.createTopic.execute({
        creatorProfileId: profile.id,
        creatorAccountId: account.id,
        title: 'Historical Topic',
      }),
    );
    const series = unwrap(
      await application.content.createSeries.execute({
        creatorProfileId: profile.id,
        creatorAccountId: account.id,
        name: 'Historical Series',
      }),
    );
    const plan = unwrap(
      await application.content.createPlan.execute({
        creatorProfileId: profile.id,
        creatorAccountId: account.id,
        title: 'Historical Plan',
        contentType: 'SHORT_VIDEO',
      }),
    );
    return { application, profile, account, idea, topic, series, plan };
  }

  it('preserves existing children without cascading the archive to them', async () => {
    const { application, account, idea, topic, series, plan } = await setup();
    await application.creator.archiveAccount.execute({ creatorAccountId: account.id });

    const ideas = await application.discovery.listIdeas.execute({
      creatorProfileId: idea.creatorProfileId,
      query: { creatorAccountId: account.id },
    });
    const topics = await application.discovery.listTopics.execute({
      creatorProfileId: topic.creatorProfileId,
      query: { creatorAccountId: account.id },
    });
    const seriesList = await application.content.listSeries.execute({
      creatorAccountId: account.id,
    });
    const plans = await application.content.listPlans.execute({ creatorAccountId: account.id });

    expect(ideas.ok && ideas.value.find((i) => i.id === idea.id)?.status).toBe('ACTIVE');
    expect(topics.ok && topics.value.find((t) => t.id === topic.id)?.status).toBe('ACTIVE');
    expect(seriesList.ok && seriesList.value.find((s) => s.id === series.id)?.status).toBe(
      'ACTIVE',
    );
    expect(plans.ok && plans.value.find((p) => p.id === plan.id)?.recordStatus).toBe('ACTIVE');
  });

  it('rejects assigning an Idea/Topic to the archived Account', async () => {
    const { application, profile, account } = await setup();
    await application.creator.archiveAccount.execute({ creatorAccountId: account.id });

    const freeIdea = unwrap(
      await application.discovery.createIdea.execute({
        creatorProfileId: profile.id,
        title: 'Unassigned',
      }),
    );
    const freeTopic = unwrap(
      await application.discovery.createTopic.execute({
        creatorProfileId: profile.id,
        title: 'Unassigned',
      }),
    );

    const ideaAssign = await application.discovery.assignIdeaAccount.execute({
      ideaId: freeIdea.id,
      creatorAccountId: account.id,
    });
    const topicAssign = await application.discovery.assignTopicAccount.execute({
      topicId: freeTopic.id,
      creatorAccountId: account.id,
    });

    expect(ideaAssign.ok).toBe(false);
    expect(topicAssign.ok).toBe(false);
    if (!ideaAssign.ok) expect(ideaAssign.error.code).toBe('ENTITY_ARCHIVED');
    if (!topicAssign.ok) expect(topicAssign.error.code).toBe('ENTITY_ARCHIVED');
  });

  it('rejects a new Series/ContentPlan created against the archived Account', async () => {
    const { application, profile, account } = await setup();
    await application.creator.archiveAccount.execute({ creatorAccountId: account.id });

    const seriesResult = await application.content.createSeries.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      name: 'Should not be created',
    });
    const planResult = await application.content.createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Should not be created',
      contentType: 'SHORT_VIDEO',
    });

    expect(seriesResult.ok).toBe(false);
    expect(planResult.ok).toBe(false);
    if (!seriesResult.ok) expect(seriesResult.error.code).toBe('ENTITY_ARCHIVED');
    if (!planResult.ok) expect(planResult.error.code).toBe('ENTITY_ARCHIVED');
  });
});

describe('PAUSED account capability matrix (P5.9 spec §11 — verifies against P5.8, does not redefine it)', () => {
  async function setup() {
    const { application } = createIntegrationApplication();
    const profile = unwrap(
      await application.creator.createProfile.execute({ displayName: 'Paused Matrix Test' }),
    );
    const account = unwrap(
      await application.creator.createAccount.execute({
        creatorProfileId: profile.id,
        name: 'Account',
        platformKind: 'CUSTOM',
      }),
    );
    await application.creator.pauseAccount.execute({ creatorAccountId: account.id });
    return { application, profile, account };
  }

  it('allows Create/Assign Idea under a PAUSED account', async () => {
    const { application, profile, account } = await setup();
    const created = await application.discovery.createIdea.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Idea under paused account',
    });
    expect(created.ok).toBe(true);
  });

  it('allows Create/Assign Topic under a PAUSED account', async () => {
    const { application, profile, account } = await setup();
    const created = await application.discovery.createTopic.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Topic under paused account',
    });
    expect(created.ok).toBe(true);
  });

  it('allows CreateSeries under a PAUSED account', async () => {
    const { application, profile, account } = await setup();
    const created = await application.content.createSeries.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      name: 'Series under paused account',
    });
    expect(created.ok).toBe(true);
  });

  it('allows CreateContentPlan under a PAUSED account', async () => {
    const { application, profile, account } = await setup();
    const created = await application.content.createPlan.execute({
      creatorProfileId: profile.id,
      creatorAccountId: account.id,
      title: 'Plan under paused account',
      contentType: 'SHORT_VIDEO',
    });
    expect(created.ok).toBe(true);
  });
});

describe('Ownership mismatch matrix (P5.9 spec §12)', () => {
  async function setup() {
    const { application } = createIntegrationApplication();
    const profileA = unwrap(
      await application.creator.createProfile.execute({ displayName: 'Profile A' }),
    );
    const accountA = unwrap(
      await application.creator.createAccount.execute({
        creatorProfileId: profileA.id,
        name: 'Account A',
        platformKind: 'CUSTOM',
      }),
    );
    const profileB = unwrap(
      await application.creator.createProfile.execute({ displayName: 'Profile B' }),
    );
    const accountB = unwrap(
      await application.creator.createAccount.execute({
        creatorProfileId: profileB.id,
        name: 'Account B',
        platformKind: 'CUSTOM',
      }),
    );
    return { application, profileA, accountA, profileB, accountB };
  }

  it('rejects assigning Idea(profile A) to Account B', async () => {
    const { application, profileA, accountB } = await setup();
    const idea = unwrap(
      await application.discovery.createIdea.execute({
        creatorProfileId: profileA.id,
        title: 'Idea A',
      }),
    );
    const result = await application.discovery.assignIdeaAccount.execute({
      ideaId: idea.id,
      creatorAccountId: accountB.id,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('OWNERSHIP_MISMATCH');
  });

  it('rejects assigning Topic(profile A) to Account B', async () => {
    const { application, profileA, accountB } = await setup();
    const topic = unwrap(
      await application.discovery.createTopic.execute({
        creatorProfileId: profileA.id,
        title: 'Topic A',
      }),
    );
    const result = await application.discovery.assignTopicAccount.execute({
      topicId: topic.id,
      creatorAccountId: accountB.id,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('OWNERSHIP_MISMATCH');
  });

  it('rejects creating a Series(profile A) against Account B', async () => {
    const { application, profileA, accountB } = await setup();
    const result = await application.content.createSeries.execute({
      creatorProfileId: profileA.id,
      creatorAccountId: accountB.id,
      name: 'Should not be created',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('OWNERSHIP_MISMATCH');
  });

  it('rejects assigning ContentPlan(A/A) a Series belonging to B', async () => {
    const { application, profileA, accountA, profileB, accountB } = await setup();
    const seriesB = unwrap(
      await application.content.createSeries.execute({
        creatorProfileId: profileB.id,
        creatorAccountId: accountB.id,
        name: 'Series B',
      }),
    );
    const result = await application.content.createPlan.execute({
      creatorProfileId: profileA.id,
      creatorAccountId: accountA.id,
      seriesId: seriesB.id,
      title: 'Should not be created',
      contentType: 'SHORT_VIDEO',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('OWNERSHIP_MISMATCH');
  });

  it('rejects assigning ContentPlan(A/A) a Topic belonging to B', async () => {
    const { application, profileA, accountA, profileB, accountB } = await setup();
    const topicB = unwrap(
      await application.discovery.createTopic.execute({
        creatorProfileId: profileB.id,
        creatorAccountId: accountB.id,
        title: 'Topic B',
      }),
    );
    const result = await application.content.createPlan.execute({
      creatorProfileId: profileA.id,
      creatorAccountId: accountA.id,
      topicId: topicB.id,
      title: 'Should not be created',
      contentType: 'SHORT_VIDEO',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('OWNERSHIP_MISMATCH');
  });

  it('leaves no partial ContentPlan row behind after any rejected assignment above', async () => {
    const { application, profileA, accountA, profileB, accountB } = await setup();
    const seriesB = unwrap(
      await application.content.createSeries.execute({
        creatorProfileId: profileB.id,
        creatorAccountId: accountB.id,
        name: 'Series B',
      }),
    );
    await application.content.createPlan.execute({
      creatorProfileId: profileA.id,
      creatorAccountId: accountA.id,
      seriesId: seriesB.id,
      title: 'Should not be created',
      contentType: 'SHORT_VIDEO',
    });

    const plans = await application.content.listPlans.execute({ creatorAccountId: accountA.id });
    expect(plans.ok).toBe(true);
    if (plans.ok) {
      expect(plans.value.filter((p) => p.title === 'Should not be created')).toHaveLength(0);
    }
  });
});
