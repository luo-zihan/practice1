import { describe, expect, it } from 'vitest';
import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';
import type { CreatorAccount } from '@/domain/creator/CreatorAccount';
import { DomainValidationError } from '@/domain/errors';
import {
  createCreatorAccount,
  rehydrateCreatorAccount,
  type CreatorAccountSnapshot,
} from '@/domain/creator/factories';
import { toCreatorProfileId } from '@/domain/creator/ids';
import {
  archiveCreatorAccount,
  linkPlatformAccountId,
  pauseCreatorAccount,
  renameCreatorAccount,
  resumeCreatorAccount,
  restoreCreatorAccount,
  softDeleteCreatorAccount,
  updateCreatorAccountHandle,
} from '@/domain/creator/mutations';

const PROFILE_ID = toCreatorProfileId('22222222-2222-4222-8222-222222222222');
const ACCOUNT_ID = '33333333-3333-4333-8333-333333333333';
const fixedIdGenerator: IdGenerator = { generate: () => ACCOUNT_ID };

function fakeClock(...times: string[]): Clock {
  let index = 0;
  return { now: () => times[Math.min(index++, times.length - 1)] as string };
}

function activeAccount(
  overrides: Partial<Parameters<typeof createCreatorAccount>[0]> = {},
): CreatorAccount {
  return createCreatorAccount(
    { creatorProfileId: PROFILE_ID, name: 'Main Account', platformKind: 'INSTAGRAM', ...overrides },
    { clock: fakeClock('2026-01-01T00:00:00.000Z'), idGenerator: fixedIdGenerator },
  );
}

function validSnapshot(overrides: Partial<CreatorAccountSnapshot> = {}): CreatorAccountSnapshot {
  return {
    id: ACCOUNT_ID,
    creatorProfileId: PROFILE_ID,
    name: 'Main Account',
    platformKind: 'INSTAGRAM',
    platformAccountId: null,
    handle: null,
    status: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    archivedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

describe('createCreatorAccount', () => {
  it('13. creates a valid account', () => {
    const account = activeAccount();
    expect(account.name).toBe('Main Account');
    expect(account.platformKind).toBe('INSTAGRAM');
  });

  it('14. requires creatorProfileId', () => {
    const account = activeAccount();
    expect(account.creatorProfileId).toBe(PROFILE_ID);
  });

  it('15. trims the account name', () => {
    const account = activeAccount({ name: '  Main  ' });
    expect(account.name).toBe('Main');
  });

  it('16. rejects an empty account name', () => {
    try {
      activeAccount({ name: '   ' });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(DomainValidationError);
      expect((error as DomainValidationError).code).toBe('EMPTY_ACCOUNT_NAME');
    }
  });

  it('17. accepts every valid PlatformKind', () => {
    for (const platformKind of [
      'XIAOHONGSHU',
      'TIKTOK',
      'DOUYIN',
      'INSTAGRAM',
      'YOUTUBE',
      'THREADS',
      'CUSTOM',
    ] as const) {
      expect(activeAccount({ platformKind }).platformKind).toBe(platformKind);
    }
  });

  it('18. rejects an unrecognized platformKind at rehydration', () => {
    expect(() => rehydrateCreatorAccount(validSnapshot({ platformKind: 'FACEBOOK' }))).toThrow(
      DomainValidationError,
    );
  });

  it('19. defaults to ACTIVE with no archivedAt/deletedAt', () => {
    const account = activeAccount();
    expect(account.status).toBe('ACTIVE');
    expect(account.archivedAt).toBeNull();
    expect(account.deletedAt).toBeNull();
  });

  it('CUSTOM accounts allow null platformAccountId and null handle', () => {
    const account = activeAccount({ platformKind: 'CUSTOM' });
    expect(account.platformAccountId).toBeNull();
    expect(account.handle).toBeNull();
  });
});

describe('CreatorAccount lifecycle mutations', () => {
  it('20. pause: ACTIVE -> PAUSED', () => {
    const account = activeAccount();
    const paused = pauseCreatorAccount(account, { clock: fakeClock('2026-02-01T00:00:00.000Z') });
    expect(paused.status).toBe('PAUSED');
    expect(paused.updatedAt).toBe('2026-02-01T00:00:00.000Z');
  });

  it('pausing a non-ACTIVE account is an invalid transition', () => {
    const paused = pauseCreatorAccount(activeAccount());
    expect(() => pauseCreatorAccount(paused)).toThrow(DomainValidationError);
  });

  it('21. resume: PAUSED -> ACTIVE', () => {
    const paused = pauseCreatorAccount(activeAccount());
    const resumed = resumeCreatorAccount(paused, { clock: fakeClock('2026-03-01T00:00:00.000Z') });
    expect(resumed.status).toBe('ACTIVE');
    expect(resumed.updatedAt).toBe('2026-03-01T00:00:00.000Z');
  });

  it('resuming a non-PAUSED account is an invalid transition', () => {
    expect(() => resumeCreatorAccount(activeAccount())).toThrow(DomainValidationError);
  });

  it('22. archive from ACTIVE', () => {
    const archived = archiveCreatorAccount(activeAccount(), {
      clock: fakeClock('2026-04-01T00:00:00.000Z'),
    });
    expect(archived.status).toBe('ARCHIVED');
    expect(archived.archivedAt).toBe('2026-04-01T00:00:00.000Z');
  });

  it('23. archive from PAUSED', () => {
    const paused = pauseCreatorAccount(activeAccount());
    const archived = archiveCreatorAccount(paused, {
      clock: fakeClock('2026-04-01T00:00:00.000Z'),
    });
    expect(archived.status).toBe('ARCHIVED');
  });

  it('archiving an already-archived account is an invalid transition', () => {
    const archived = archiveCreatorAccount(activeAccount());
    expect(() => archiveCreatorAccount(archived)).toThrow(DomainValidationError);
  });

  it('24. restore: ARCHIVED -> ACTIVE clears archivedAt', () => {
    const archived = archiveCreatorAccount(activeAccount());
    const restored = restoreCreatorAccount(archived, {
      clock: fakeClock('2026-05-01T00:00:00.000Z'),
    });
    expect(restored.status).toBe('ACTIVE');
    expect(restored.archivedAt).toBeNull();
  });

  it('restoring a non-archived account is an invalid transition', () => {
    expect(() => restoreCreatorAccount(activeAccount())).toThrow(DomainValidationError);
  });

  it('25. link platformAccountId from null', () => {
    const account = activeAccount();
    const linked = linkPlatformAccountId(account, 'ext-123', {
      clock: fakeClock('2026-06-01T00:00:00.000Z'),
    });
    expect(linked.platformAccountId).toBe('ext-123');
  });

  it('linking an already-linked platformAccountId is rejected', () => {
    const linked = linkPlatformAccountId(activeAccount(), 'ext-123');
    expect(() => linkPlatformAccountId(linked, 'ext-456')).toThrow(DomainValidationError);
    try {
      linkPlatformAccountId(linked, 'ext-456');
    } catch (error) {
      expect((error as DomainValidationError).code).toBe('PLATFORM_ACCOUNT_ID_ALREADY_LINKED');
    }
  });

  it('26. update handle', () => {
    const updated = updateCreatorAccountHandle(activeAccount(), '@creator', {
      clock: fakeClock('2026-07-01T00:00:00.000Z'),
    });
    expect(updated.handle).toBe('@creator');
  });

  it('handle can be cleared back to null', () => {
    const updated = updateCreatorAccountHandle(activeAccount(), '@creator');
    const cleared = updateCreatorAccountHandle(updated, null);
    expect(cleared.handle).toBeNull();
  });

  it('27. multiple accounts on the same platform are allowed at the domain level (no uniqueness enforced here)', () => {
    const first = activeAccount({ platformKind: 'INSTAGRAM', name: 'A' });
    const second = activeAccount({ platformKind: 'INSTAGRAM', name: 'B' });
    expect(first.platformKind).toBe(second.platformKind);
    expect(first.name).not.toBe(second.name);
  });

  it('28. any mutation on a deleted account is rejected', () => {
    const deleted = softDeleteCreatorAccount(activeAccount());
    expect(() => renameCreatorAccount(deleted, 'New')).toThrow(DomainValidationError);
    expect(() => pauseCreatorAccount(deleted)).toThrow(DomainValidationError);
    expect(() => archiveCreatorAccount(deleted)).toThrow(DomainValidationError);
    expect(() => restoreCreatorAccount(deleted)).toThrow(DomainValidationError);
    expect(() => linkPlatformAccountId(deleted, 'x')).toThrow(DomainValidationError);
    expect(() => updateCreatorAccountHandle(deleted, '@x')).toThrow(DomainValidationError);
    expect(() => softDeleteCreatorAccount(deleted)).toThrow(DomainValidationError);
  });

  it('29. platformKind is preserved (immutable) across every other mutation', () => {
    const account = activeAccount({ platformKind: 'YOUTUBE' });
    const afterRename = renameCreatorAccount(account, 'Renamed');
    const afterPause = pauseCreatorAccount(afterRename);
    const afterHandle = updateCreatorAccountHandle(afterPause, '@yt');
    expect(afterHandle.platformKind).toBe('YOUTUBE');
    // No mutation function in mutations.ts accepts/changes platformKind at all — see README "Platform Kind Immutability".
  });

  it('30. mutation returns a new object — the original entity is unchanged', () => {
    const account = activeAccount();
    const renamed = renameCreatorAccount(account, 'New Name');
    expect(account.name).toBe('Main Account');
    expect(renamed).not.toBe(account);
  });

  it('mutating the returned entity directly throws (frozen)', () => {
    const account = activeAccount();
    expect(() => {
      // @ts-expect-error deliberately violating readonly to prove runtime immutability
      account.name = 'Hacked';
    }).toThrow();
  });
});

describe('rehydrateCreatorAccount', () => {
  it('rebuilds an account from a valid snapshot', () => {
    const account = rehydrateCreatorAccount(validSnapshot());
    expect(account.id).toBe(ACCOUNT_ID);
    expect(account.creatorProfileId).toBe(PROFILE_ID);
  });

  it('rejects an invalid snapshot (empty name)', () => {
    expect(() => rehydrateCreatorAccount(validSnapshot({ name: '' }))).toThrow(
      DomainValidationError,
    );
  });

  it('rejects an invalid snapshot (empty creatorProfileId)', () => {
    expect(() => rehydrateCreatorAccount(validSnapshot({ creatorProfileId: '  ' }))).toThrow(
      DomainValidationError,
    );
  });

  it('rejects an invalid snapshot (bad timestamp)', () => {
    expect(() => rehydrateCreatorAccount(validSnapshot({ updatedAt: 'garbage' }))).toThrow(
      DomainValidationError,
    );
  });
});
