import type { DatabaseMetadataRepository } from '@/domain/repositories/DatabaseMetadataRepository';
import type { UnitOfWork } from './transaction/UnitOfWork';
import {
  createGetDatabaseStatusUseCase,
  type GetDatabaseStatusUseCase,
} from './useCases/getDatabaseStatus/GetDatabaseStatusUseCase';
import {
  createCreatorApplicationServices,
  type CreatorApplicationServices,
} from './useCases/creator';
import {
  createDiscoveryApplicationServices,
  type DiscoveryApplicationServices,
} from './useCases/discovery';
import {
  createContentApplicationServices,
  type ContentApplicationServices,
} from './useCases/content';

export interface ApplicationDependencies {
  readonly repositories: {
    readonly databaseMetadata: DatabaseMetadataRepository;
  };
  readonly unitOfWork: UnitOfWork;
}

/**
 * Public surface handed to Feature code via `useApplication()` — see ../README.md "Application
 * Public API". Deliberately does NOT expose `repositories` (Feature code must never reach a
 * repository directly). `getDatabaseStatus` stays at the top level (P4.9, unchanged) rather than
 * moving under a namespace, to avoid a breaking change to existing callers; every P5.7 business
 * use case is grouped by domain module instead (`creator`/`discovery`/`content`) — see
 * ../README.md "Use Case Naming" for why this is not one giant `CreatorService`-style object.
 */
export interface ApplicationServices {
  readonly getDatabaseStatus: GetDatabaseStatusUseCase;
  readonly creator: CreatorApplicationServices;
  readonly discovery: DiscoveryApplicationServices;
  readonly content: ContentApplicationServices;
}

/**
 * Plain factory — no DI container (see README "Dependency Injection": no inversify/tsyringe, no
 * reflect-metadata). Production wiring supplies SQLite-backed dependencies (see
 * createApplication.ts); tests supply fakes directly, e.g.
 * `createApplicationServices({ repositories: { databaseMetadata: new FakeDatabaseMetadataRepository() }, unitOfWork: fakeUnitOfWork })`.
 * Every P5.7 business use case is constructed from `deps.unitOfWork` alone — see
 * ../README.md "Transaction Coordination": each one opens (or joins, for the infra
 * `databaseMetadata` case) its own transaction rather than each requiring an individually-wired
 * repository dependency here.
 */
export function createApplicationServices(deps: ApplicationDependencies): ApplicationServices {
  return {
    getDatabaseStatus: createGetDatabaseStatusUseCase(deps.repositories.databaseMetadata),
    creator: createCreatorApplicationServices(deps.unitOfWork),
    discovery: createDiscoveryApplicationServices(deps.unitOfWork),
    content: createContentApplicationServices(deps.unitOfWork),
  };
}
