import type { InferInsertModel, InferSelectModel } from 'drizzle-orm';
import {
  rehydrateCreatorAccount,
  rehydrateCreatorProfile,
  type CreatorAccountSnapshot,
  type CreatorProfileSnapshot,
} from '@/domain/creator/factories';
import type { CreatorAccount } from '@/domain/creator/CreatorAccount';
import type { CreatorProfile } from '@/domain/creator/CreatorProfile';
import { creatorAccounts, creatorProfiles } from '../schema/creatorSchema';
import { mapRowOrThrow } from './errors';
import { assertArchivedAtConsistency, assertKnownEnumValue } from './rowGuards';

export type CreatorProfileRow = InferSelectModel<typeof creatorProfiles>;
export type NewCreatorProfileRow = InferInsertModel<typeof creatorProfiles>;
export type CreatorAccountRow = InferSelectModel<typeof creatorAccounts>;
export type NewCreatorAccountRow = InferInsertModel<typeof creatorAccounts>;

/**
 * `CreatorProfileStatus`/`CreatorAccountStatus` have no exported `isX()`/array in
 * `domain/creator/` (unlike `PlatformKind`, which does), and neither `rehydrateCreatorProfile()`
 * nor `rehydrateCreatorAccount()` checks `status`/`archivedAt` consistency (unlike
 * `domain/content/`'s `rehydrateContentPlan()`) — see `rowGuards.ts` for why both checks live in
 * this mapper layer instead.
 */
const CREATOR_PROFILE_STATUSES = ['ACTIVE', 'ARCHIVED'] as const;
const CREATOR_ACCOUNT_STATUSES = ['ACTIVE', 'PAUSED', 'ARCHIVED'] as const;

/**
 * `entity -> row`. A plain, non-throwing field copy — `entity` is already a validated, frozen
 * domain object (it could only have been built by `createCreatorProfile()`/
 * `rehydrateCreatorProfile()`/a mutation), so there is nothing left to validate here. See
 * `mappers/README.md` "Mapper Responsibility" — no trimming, no re-validation, no SQL.
 */
export function toCreatorProfileRow(entity: CreatorProfile): NewCreatorProfileRow {
  return {
    id: entity.id,
    displayName: entity.displayName,
    status: entity.status,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
    archivedAt: entity.archivedAt,
    deletedAt: entity.deletedAt,
  };
}

/**
 * `row -> entity`. Always goes through `rehydrateCreatorProfile()` — never `row as CreatorProfile`
 * — so an unrecognized `status`, a malformed timestamp, or an empty `displayName` (row corruption,
 * a hand-edited DB, a future schema mismatch) throws instead of silently producing an invalid
 * branded entity. Failures are re-wrapped as `PersistenceMappingError` (see `errors.ts`) — the
 * caller never sees a raw `DomainValidationError` from this boundary.
 */
export function fromCreatorProfileRow(row: CreatorProfileRow): CreatorProfile {
  return mapRowOrThrow('creator_profiles', row, (r): CreatorProfile => {
    assertKnownEnumValue(r.status, CREATOR_PROFILE_STATUSES, 'CreatorProfile status');
    assertArchivedAtConsistency(r.status, r.archivedAt, 'ARCHIVED');
    const snapshot: CreatorProfileSnapshot = {
      id: r.id,
      displayName: r.displayName,
      status: r.status as CreatorProfileSnapshot['status'],
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      archivedAt: r.archivedAt,
      deletedAt: r.deletedAt,
    };
    return rehydrateCreatorProfile(snapshot);
  });
}

export function toCreatorAccountRow(entity: CreatorAccount): NewCreatorAccountRow {
  return {
    id: entity.id,
    creatorProfileId: entity.creatorProfileId,
    name: entity.name,
    platformKind: entity.platformKind,
    platformAccountId: entity.platformAccountId,
    handle: entity.handle,
    status: entity.status,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
    archivedAt: entity.archivedAt,
    deletedAt: entity.deletedAt,
  };
}

export function fromCreatorAccountRow(row: CreatorAccountRow): CreatorAccount {
  return mapRowOrThrow('creator_accounts', row, (r): CreatorAccount => {
    assertKnownEnumValue(r.status, CREATOR_ACCOUNT_STATUSES, 'CreatorAccount status');
    assertArchivedAtConsistency(r.status, r.archivedAt, 'ARCHIVED');
    const snapshot: CreatorAccountSnapshot = {
      id: r.id,
      creatorProfileId: r.creatorProfileId,
      name: r.name,
      platformKind: r.platformKind,
      platformAccountId: r.platformAccountId,
      handle: r.handle,
      status: r.status as CreatorAccountSnapshot['status'],
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      archivedAt: r.archivedAt,
      deletedAt: r.deletedAt,
    };
    return rehydrateCreatorAccount(snapshot);
  });
}
