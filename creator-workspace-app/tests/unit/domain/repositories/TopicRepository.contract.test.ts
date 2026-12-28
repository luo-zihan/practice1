import { FakeTopicRepository } from '@/domain/repositories/testing/FakeTopicRepository';
import { defineTopicRepositoryContract } from '@/domain/repositories/testing/topicRepositoryContract';

defineTopicRepositoryContract('Fake', () => new FakeTopicRepository());
