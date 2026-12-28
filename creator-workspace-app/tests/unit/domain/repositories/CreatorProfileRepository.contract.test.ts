import { FakeCreatorProfileRepository } from '@/domain/repositories/testing/FakeCreatorProfileRepository';
import { defineCreatorProfileRepositoryContract } from '@/domain/repositories/testing/creatorProfileRepositoryContract';

defineCreatorProfileRepositoryContract('Fake', () => new FakeCreatorProfileRepository());
