import { type Clock, systemClock } from '@/lib/clock';
import { defaultIdGenerator, type IdGenerator } from '@/lib/id';
import { deepFreeze } from '@/lib/deepFreeze';
import type { CreatorAccount, CreatorAccountStatus } from './CreatorAccount';
import type { CreatorProfile, CreatorProfileStatus } from './CreatorProfile';
import {
  createCreatorAccountId,
  createCreatorProfileId,
  toCreatorAccountId,
  toCreatorProfileId,
  type CreatorAccountId,
  type CreatorProfileId,
} from './ids';
import { toPlatformKind, type PlatformKind } from './PlatformKind';
import { validateNonEmptyTrimmed, validateOptionalTrimmed, validateTimestamp } from '../validation';

export interface DomainFactoryDependencies {
  readonly clock?: Clock;
  readonly idGenerator?: IdGenerator;
}

export interface CreateCreatorProfileInput {
  readonly displayName: string;
}

/**
 * Builds a brand-new, valid `CreatorProfile` — always `ACTIVE`, always freshly timestamped and
 * id'd. Never use this to load a persisted row; see `rehydrateCreatorProfile` for that. See
 * README "Entity Construction".
 */
export function createCreatorProfile(
  input: CreateCreatorProfileInput,
  deps: DomainFactoryDependencies = {},
): CreatorProfile {
  const clock = deps.clock ?? systemClock;
  const idGenerator = deps.idGenerator ?? defaultIdGenerator;
  const now = clock.now();

  return deepFreeze({
    id: createCreatorProfileId(idGenerator),
    displayName: validateNonEmptyTrimmed(input.displayName, 'EMPTY_DISPLAY_NAME'),
    status: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    deletedAt: null,
  });
}

/** Plain-data shape of a persisted CreatorProfile, before it's been validated/re-branded. Not a SQL row — see README "Domain State vs Persistence State". */
export interface CreatorProfileSnapshot {
  readonly id: string;
  readonly displayName: string;
  readonly status: CreatorProfileStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
  readonly deletedAt: string | null;
}

/** Rebuilds a `CreatorProfile` from a persisted snapshot. Never mints a new id or timestamps — that's what makes this different from `createCreatorProfile`. Throws `DomainValidationError` on any structurally invalid field. */
export function rehydrateCreatorProfile(snapshot: CreatorProfileSnapshot): CreatorProfile {
  return deepFreeze({
    id: toCreatorProfileId(snapshot.id),
    displayName: validateNonEmptyTrimmed(snapshot.displayName, 'EMPTY_DISPLAY_NAME'),
    status: snapshot.status,
    createdAt: validateTimestamp(snapshot.createdAt),
    updatedAt: validateTimestamp(snapshot.updatedAt),
    archivedAt: snapshot.archivedAt === null ? null : validateTimestamp(snapshot.archivedAt),
    deletedAt: snapshot.deletedAt === null ? null : validateTimestamp(snapshot.deletedAt),
  });
}

export interface CreateCreatorAccountInput {
  readonly creatorProfileId: CreatorProfileId;
  readonly name: string;
  readonly platformKind: PlatformKind;
  readonly platformAccountId?: string | null;
  readonly handle?: string | null;
}

/**
 * Builds a brand-new, valid `CreatorAccount` — always `ACTIVE`, always freshly timestamped and
 * id'd. `creatorProfileId` must reference an existing `CreatorProfile` (a domain-level contract;
 * there is no database FK yet — see README "Profile/Account Relationship").
 */
export function createCreatorAccount(
  input: CreateCreatorAccountInput,
  deps: DomainFactoryDependencies = {},
): CreatorAccount {
  const clock = deps.clock ?? systemClock;
  const idGenerator = deps.idGenerator ?? defaultIdGenerator;
  const now = clock.now();

  return deepFreeze({
    id: createCreatorAccountId(idGenerator),
    creatorProfileId: input.creatorProfileId,
    name: validateNonEmptyTrimmed(input.name, 'EMPTY_ACCOUNT_NAME'),
    platformKind: input.platformKind,
    platformAccountId: validateOptionalTrimmed(input.platformAccountId ?? null),
    handle: validateOptionalTrimmed(input.handle ?? null),
    status: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    deletedAt: null,
  });
}

/** Plain-data shape of a persisted CreatorAccount, before it's been validated/re-branded. */
export interface CreatorAccountSnapshot {
  readonly id: string;
  readonly creatorProfileId: string;
  readonly name: string;
  readonly platformKind: string;
  readonly platformAccountId: string | null;
  readonly handle: string | null;
  readonly status: CreatorAccountStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
  readonly deletedAt: string | null;
}

/** Rebuilds a `CreatorAccount` from a persisted snapshot. Throws `DomainValidationError` on any structurally invalid field (including an unrecognized `platformKind` string). */
export function rehydrateCreatorAccount(snapshot: CreatorAccountSnapshot): CreatorAccount {
  return deepFreeze({
    id: toCreatorAccountId(snapshot.id),
    creatorProfileId: toCreatorProfileId(snapshot.creatorProfileId),
    name: validateNonEmptyTrimmed(snapshot.name, 'EMPTY_ACCOUNT_NAME'),
    platformKind: toPlatformKind(snapshot.platformKind),
    platformAccountId: validateOptionalTrimmed(snapshot.platformAccountId),
    handle: validateOptionalTrimmed(snapshot.handle),
    status: snapshot.status,
    createdAt: validateTimestamp(snapshot.createdAt),
    updatedAt: validateTimestamp(snapshot.updatedAt),
    archivedAt: snapshot.archivedAt === null ? null : validateTimestamp(snapshot.archivedAt),
    deletedAt: snapshot.deletedAt === null ? null : validateTimestamp(snapshot.deletedAt),
  });
}

export type { CreatorAccountId, CreatorProfileId };
