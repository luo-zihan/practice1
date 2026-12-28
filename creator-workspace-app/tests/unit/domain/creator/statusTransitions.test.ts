import { describe, expect, it } from 'vitest';
import type { CreatorAccountStatus } from '@/domain/creator/CreatorAccount';
import type { CreatorProfileStatus } from '@/domain/creator/CreatorProfile';
import { DomainValidationError } from '@/domain/errors';
import { createCreatorAccount, createCreatorProfile } from '@/domain/creator/factories';
import { toCreatorProfileId } from '@/domain/creator/ids';
import {
  archiveCreatorAccount,
  archiveCreatorProfile,
  pauseCreatorAccount,
  restoreCreatorAccount,
  restoreCreatorProfile,
  resumeCreatorAccount,
} from '@/domain/creator/mutations';

const PROFILE_ID = toCreatorProfileId('44444444-4444-4444-8444-444444444444');

type ProfileAction = 'ARCHIVE' | 'RESTORE';

interface ProfileCase {
  readonly from: CreatorProfileStatus;
  readonly action: ProfileAction;
  readonly expected: 'ALLOWED' | 'REJECTED';
}

const PROFILE_CASES: readonly ProfileCase[] = [
  { from: 'ACTIVE', action: 'ARCHIVE', expected: 'ALLOWED' },
  { from: 'ACTIVE', action: 'RESTORE', expected: 'REJECTED' },
  { from: 'ARCHIVED', action: 'ARCHIVE', expected: 'REJECTED' },
  { from: 'ARCHIVED', action: 'RESTORE', expected: 'ALLOWED' },
];

function profileInStatus(status: CreatorProfileStatus) {
  const active = createCreatorProfile({ displayName: 'Table Driven' });
  return status === 'ARCHIVED' ? archiveCreatorProfile(active) : active;
}

function runProfileAction(profile: ReturnType<typeof profileInStatus>, action: ProfileAction) {
  return action === 'ARCHIVE' ? archiveCreatorProfile(profile) : restoreCreatorProfile(profile);
}

describe('34. CreatorProfile status transition table', () => {
  it.each(PROFILE_CASES)('$from --$action--> $expected', ({ from, action, expected }) => {
    const profile = profileInStatus(from);
    if (expected === 'ALLOWED') {
      expect(() => runProfileAction(profile, action)).not.toThrow();
    } else {
      expect(() => runProfileAction(profile, action)).toThrow(DomainValidationError);
    }
  });
});

type AccountAction = 'PAUSE' | 'RESUME' | 'ARCHIVE' | 'RESTORE';

interface AccountCase {
  readonly from: CreatorAccountStatus;
  readonly action: AccountAction;
  readonly expected: 'ALLOWED' | 'REJECTED';
}

const ACCOUNT_CASES: readonly AccountCase[] = [
  { from: 'ACTIVE', action: 'PAUSE', expected: 'ALLOWED' },
  { from: 'ACTIVE', action: 'RESUME', expected: 'REJECTED' },
  { from: 'ACTIVE', action: 'ARCHIVE', expected: 'ALLOWED' },
  { from: 'ACTIVE', action: 'RESTORE', expected: 'REJECTED' },
  { from: 'PAUSED', action: 'PAUSE', expected: 'REJECTED' },
  { from: 'PAUSED', action: 'RESUME', expected: 'ALLOWED' },
  { from: 'PAUSED', action: 'ARCHIVE', expected: 'ALLOWED' },
  { from: 'PAUSED', action: 'RESTORE', expected: 'REJECTED' },
  { from: 'ARCHIVED', action: 'PAUSE', expected: 'REJECTED' },
  { from: 'ARCHIVED', action: 'RESUME', expected: 'REJECTED' },
  { from: 'ARCHIVED', action: 'ARCHIVE', expected: 'REJECTED' },
  { from: 'ARCHIVED', action: 'RESTORE', expected: 'ALLOWED' },
];

function accountInStatus(status: CreatorAccountStatus) {
  const active = createCreatorAccount({
    creatorProfileId: PROFILE_ID,
    name: 'Table Driven Account',
    platformKind: 'CUSTOM',
  });
  if (status === 'PAUSED') return pauseCreatorAccount(active);
  if (status === 'ARCHIVED') return archiveCreatorAccount(active);
  return active;
}

function runAccountAction(account: ReturnType<typeof accountInStatus>, action: AccountAction) {
  switch (action) {
    case 'PAUSE':
      return pauseCreatorAccount(account);
    case 'RESUME':
      return resumeCreatorAccount(account);
    case 'ARCHIVE':
      return archiveCreatorAccount(account);
    case 'RESTORE':
      return restoreCreatorAccount(account);
  }
}

describe('34. CreatorAccount status transition table', () => {
  it.each(ACCOUNT_CASES)('$from --$action--> $expected', ({ from, action, expected }) => {
    const account = accountInStatus(from);
    if (expected === 'ALLOWED') {
      expect(() => runAccountAction(account, action)).not.toThrow();
    } else {
      expect(() => runAccountAction(account, action)).toThrow(DomainValidationError);
    }
  });
});
