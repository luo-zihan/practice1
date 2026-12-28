import { FakeDatabaseMetadataRepository } from '@/domain/repositories/testing/FakeDatabaseMetadataRepository';
import { defineDatabaseMetadataRepositoryContract } from '@/domain/repositories/testing/databaseMetadataRepositoryContract';

defineDatabaseMetadataRepositoryContract('Fake', () => new FakeDatabaseMetadataRepository());
