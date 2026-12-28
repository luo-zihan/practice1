import { FakeContentSeriesRepository } from '@/domain/repositories/testing/FakeContentSeriesRepository';
import { defineContentSeriesRepositoryContract } from '@/domain/repositories/testing/contentSeriesRepositoryContract';

defineContentSeriesRepositoryContract('Fake', () => new FakeContentSeriesRepository());
