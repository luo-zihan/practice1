import { FakeContentPlanRepository } from '@/domain/repositories/testing/FakeContentPlanRepository';
import { defineContentPlanRepositoryContract } from '@/domain/repositories/testing/contentPlanRepositoryContract';

defineContentPlanRepositoryContract('Fake', () => new FakeContentPlanRepository());
