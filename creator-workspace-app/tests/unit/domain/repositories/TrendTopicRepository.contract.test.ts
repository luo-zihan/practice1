import { FakeTrendTopicRepository } from '@/domain/repositories/testing/FakeTrendTopicRepository';
import { defineTrendTopicRepositoryContract } from '@/domain/repositories/testing/trendTopicRepositoryContract';

defineTrendTopicRepositoryContract('Fake', () => new FakeTrendTopicRepository());
