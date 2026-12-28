import { FakeIdeaRepository } from '@/domain/repositories/testing/FakeIdeaRepository';
import { defineIdeaRepositoryContract } from '@/domain/repositories/testing/ideaRepositoryContract';

defineIdeaRepositoryContract('Fake', () => new FakeIdeaRepository());
