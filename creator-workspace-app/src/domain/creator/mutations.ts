import { type Clock, systemClock } from '@/lib/clock';
import { deepFreeze } from '@/lib/deepFreeze';
import type { CreatorAccount } from './CreatorAccount';
import type { CreatorProfile } from './CreatorProfile';
import { DomainValidationError } from '../errors';
import { validateNonEmptyTrimmed, validateOptionalTrimmed } from '../validation';

export interface MutationDependencies {
  readonly clock?: Clock;
}

/**
 * Every mutation function calls this first. A soft-deleted entity is never a valid mutation
 * target — no silent no-op, always a typed rejection. See README "Deleted Entity Guard".
 */
function assertNotDeleted(deletedAt: string | null): void {
  if (deletedAt !== null) {
    throw new DomainValidationError('DELETED_ENTITY_MUTATION');
  }
}

// ── CreatorProfile ──────────────────────────────────────────────────────────

export function renameCreatorProfile(
  profile: CreatorProfile,
  displayName: string,
  deps: MutationDependencies = {},
): CreatorProfile {
  assertNotDeleted(profile.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({
    ...profile,
    displayName: validateNonEmptyTrimmed(displayName, 'EMPTY_DISPLAY_NAME'),
    updatedAt: clock.now(),
  });
}

/** ACTIVE → ARCHIVED only. Archiving an already-archived profile is rejected, not a silent no-op. */
export function archiveCreatorProfile(
  profile: CreatorProfile,
  deps: MutationDependencies = {},
): CreatorProfile {
  assertNotDeleted(profile.deletedAt);
  if (profile.status !== 'ACTIVE') {
    throw new DomainValidationError('INVALID_STATUS_TRANSITION');
  }
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  return deepFreeze({ ...profile, status: 'ARCHIVED', archivedAt: now, updatedAt: now });
}

/** ARCHIVED → ACTIVE only. Restoring a non-archived profile is rejected. */
export function restoreCreatorProfile(
  profile: CreatorProfile,
  deps: MutationDependencies = {},
): CreatorProfile {
  assertNotDeleted(profile.deletedAt);
  if (profile.status !== 'ARCHIVED') {
    throw new DomainValidationError('INVALID_STATUS_TRANSITION');
  }
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...profile, status: 'ACTIVE', archivedAt: null, updatedAt: clock.now() });
}

/** Soft-delete only — never a physical delete. `status` is left as-is; `deletedAt` is the sole signal. No restore path this milestone (see README "Lifecycle"). */
export function softDeleteCreatorProfile(
  profile: CreatorProfile,
  deps: MutationDependencies = {},
): CreatorProfile {
  assertNotDeleted(profile.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...profile, deletedAt: clock.now(), updatedAt: clock.now() });
}

// ── CreatorAccount ──────────────────────────────────────────────────────────

export function renameCreatorAccount(
  account: CreatorAccount,
  name: string,
  deps: MutationDependencies = {},
): CreatorAccount {
  assertNotDeleted(account.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({
    ...account,
    name: validateNonEmptyTrimmed(name, 'EMPTY_ACCOUNT_NAME'),
    updatedAt: clock.now(),
  });
}

/** ACTIVE → PAUSED only. */
export function pauseCreatorAccount(
  account: CreatorAccount,
  deps: MutationDependencies = {},
): CreatorAccount {
  assertNotDeleted(account.deletedAt);
  if (account.status !== 'ACTIVE') {
    throw new DomainValidationError('INVALID_STATUS_TRANSITION');
  }
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...account, status: 'PAUSED', updatedAt: clock.now() });
}

/** PAUSED → ACTIVE only. */
export function resumeCreatorAccount(
  account: CreatorAccount,
  deps: MutationDependencies = {},
): CreatorAccount {
  assertNotDeleted(account.deletedAt);
  if (account.status !== 'PAUSED') {
    throw new DomainValidationError('INVALID_STATUS_TRANSITION');
  }
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...account, status: 'ACTIVE', updatedAt: clock.now() });
}

/** ACTIVE or PAUSED → ARCHIVED. Archiving an already-archived account is rejected. */
export function archiveCreatorAccount(
  account: CreatorAccount,
  deps: MutationDependencies = {},
): CreatorAccount {
  assertNotDeleted(account.deletedAt);
  if (account.status === 'ARCHIVED') {
    throw new DomainValidationError('INVALID_STATUS_TRANSITION');
  }
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  return deepFreeze({ ...account, status: 'ARCHIVED', archivedAt: now, updatedAt: now });
}

/** ARCHIVED → ACTIVE only (never back to PAUSED directly — see README "Lifecycle"). */
export function restoreCreatorAccount(
  account: CreatorAccount,
  deps: MutationDependencies = {},
): CreatorAccount {
  assertNotDeleted(account.deletedAt);
  if (account.status !== 'ARCHIVED') {
    throw new DomainValidationError('INVALID_STATUS_TRANSITION');
  }
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...account, status: 'ACTIVE', archivedAt: null, updatedAt: clock.now() });
}

export function updateCreatorAccountHandle(
  account: CreatorAccount,
  handle: string | null,
  deps: MutationDependencies = {},
): CreatorAccount {
  assertNotDeleted(account.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({
    ...account,
    handle: validateOptionalTrimmed(handle),
    updatedAt: clock.now(),
  });
}

/**
 * Fills in `platformAccountId` from `null` only — never silently re-links an already-linked
 * account to a different external id. See README "Platform Account Id".
 */
export function linkPlatformAccountId(
  account: CreatorAccount,
  platformAccountId: string,
  deps: MutationDependencies = {},
): CreatorAccount {
  assertNotDeleted(account.deletedAt);
  if (account.platformAccountId !== null) {
    throw new DomainValidationError('PLATFORM_ACCOUNT_ID_ALREADY_LINKED');
  }
  const clock = deps.clock ?? systemClock;
  return deepFreeze({
    ...account,
    platformAccountId: validateOptionalTrimmed(platformAccountId),
    updatedAt: clock.now(),
  });
}

/** Soft-delete only — never a physical delete. No restore path this milestone. */
export function softDeleteCreatorAccount(
  account: CreatorAccount,
  deps: MutationDependencies = {},
): CreatorAccount {
  assertNotDeleted(account.deletedAt);
  const clock = deps.clock ?? systemClock;
  return deepFreeze({ ...account, deletedAt: clock.now(), updatedAt: clock.now() });
}
