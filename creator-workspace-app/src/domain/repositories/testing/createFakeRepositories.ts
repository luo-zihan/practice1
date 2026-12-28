import { FakeContentPlanRepository } from './FakeContentPlanRepository';
import { FakeContentSeriesRepository } from './FakeContentSeriesRepository';
import { FakeCreatorAccountRepository } from './FakeCreatorAccountRepository';
import { FakeCreatorProfileRepository } from './FakeCreatorProfileRepository';
import { FakeDatabaseMetadataRepository } from './FakeDatabaseMetadataRepository';
import { FakeIdeaRepository } from './FakeIdeaRepository';
import { FakeTopicRepository } from './FakeTopicRepository';
import { FakeTrendTopicRepository } from './FakeTrendTopicRepository';

/**
 * Builds one fresh set of all 7 business Fakes + the P4.9 metadata Fake — for tests that need a
 * complete fake `UnitOfWork`/`TransactionContext.repositories` without hand-listing all 8 keys at
 * every call site. Deliberately untyped against `application/transaction/UnitOfWork`'s
 * `TransactionContext` — `domain/` must never import `application/` (see `../../README.md`);
 * TypeScript's structural typing means callers can still pass this straight into
 * `work({ repositories: createFakeRepositories() })` without either side importing the other.
 * Each call returns brand-new, empty, independent Fakes (no shared state between tests).
 */
export function createFakeRepositories() {
  return {
    databaseMetadata: new FakeDatabaseMetadataRepository(),
    creatorProfiles: new FakeCreatorProfileRepository(),
    creatorAccounts: new FakeCreatorAccountRepository(),
    ideas: new FakeIdeaRepository(),
    topics: new FakeTopicRepository(),
    trendTopics: new FakeTrendTopicRepository(),
    contentSeries: new FakeContentSeriesRepository(),
    contentPlans: new FakeContentPlanRepository(),
  };
}
