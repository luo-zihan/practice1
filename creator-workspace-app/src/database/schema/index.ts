/**
 * Combined schema passed to drizzle(). P5.5 adds the first business table batch
 * (creator/discovery/content) alongside the P4.7/P4.8 infrastructure-only `database_metadata`
 * table — see `schema/README.md` for table ownership and `src/database/README.md` §21 "Business
 * Schema Gate" for why business tables couldn't start earlier. `Script`/`Task`/`ShotList`/
 * `PublicationRecord` and the rest of the second business batch are still out of scope.
 */
export { databaseMetadata } from './metadata';
export { creatorAccounts, creatorProfiles } from './creatorSchema';
export { ideas, topics, trendTopics } from './discoverySchema';
export { contentPlans, contentSeries } from './contentSchema';
