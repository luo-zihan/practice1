import type { ContentPlanRepository } from '@/domain/repositories/ContentPlanRepository';
import type { ContentSeriesRepository } from '@/domain/repositories/ContentSeriesRepository';
import type { CreatorAccountRepository } from '@/domain/repositories/CreatorAccountRepository';
import type { CreatorProfileRepository } from '@/domain/repositories/CreatorProfileRepository';
import type { DatabaseMetadataRepository } from '@/domain/repositories/DatabaseMetadataRepository';
import type { IdeaRepository } from '@/domain/repositories/IdeaRepository';
import type { TopicRepository } from '@/domain/repositories/TopicRepository';
import type { TrendTopicRepository } from '@/domain/repositories/TrendTopicRepository';

/**
 * Repositories reachable within one transaction. All of them share the same underlying
 * transaction — see ../README.md "Transaction Coordination". P5.6 adds the first business batch
 * (creator/discovery/content) alongside the P4.9 infrastructure `databaseMetadata` repository —
 * future repositories get added as additional keys here, not as a new UnitOfWork-like type.
 */
export interface TransactionContext {
  readonly repositories: {
    readonly databaseMetadata: DatabaseMetadataRepository;
    readonly creatorProfiles: CreatorProfileRepository;
    readonly creatorAccounts: CreatorAccountRepository;
    readonly ideas: IdeaRepository;
    readonly topics: TopicRepository;
    readonly trendTopics: TrendTopicRepository;
    readonly contentSeries: ContentSeriesRepository;
    readonly contentPlans: ContentPlanRepository;
  };
}

/**
 * Minimal transaction abstraction — a use case asks for a transaction without knowing
 * expo-sqlite/Drizzle exist. `run()` is synchronous (returns `T`, not `Promise<T>`): the
 * underlying expo-sqlite driver's transaction is itself synchronous (see
 * database/unitOfWork/SqliteUnitOfWork.ts for why an async callback would be unsafe), so this
 * interface reflects that rather than promising async support it can't safely provide.
 *
 * Commits if `work` returns normally, rolls back if it throws. Nested `run()` calls are
 * rejected with a typed `ApplicationError` rather than left as undefined driver behavior — see
 * SqliteUnitOfWork.ts "Nested Transactions".
 */
export interface UnitOfWork {
  run<T>(work: (context: TransactionContext) => T): T;
}
