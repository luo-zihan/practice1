import { FakeCreatorAccountRepository } from '@/domain/repositories/testing/FakeCreatorAccountRepository';
import { defineCreatorAccountRepositoryContract } from '@/domain/repositories/testing/creatorAccountRepositoryContract';

defineCreatorAccountRepositoryContract('Fake', () => new FakeCreatorAccountRepository());
