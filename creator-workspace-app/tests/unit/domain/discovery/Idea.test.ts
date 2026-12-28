import { describe, expect, it } from 'vitest';
import type { Clock } from '@/lib/clock';
import type { IdGenerator } from '@/lib/id';
import { toCreatorAccountId, toCreatorProfileId } from '@/domain/creator/ids';
import { DomainValidationError } from '@/domain/errors';
import type { Idea } from '@/domain/discovery/Idea';
import { createIdea, rehydrateIdea, type IdeaSnapshot } from '@/domain/discovery/factories';
import {
  archiveIdea,
  assignIdeaToCreatorAccount,
  clearIdeaCreatorAccount,
  renameIdea,
  restoreIdea,
  softDeleteIdea,
  updateIdeaNotes,
} from '@/domain/discovery/mutations';

const PROFILE_ID = toCreatorProfileId('55555555-5555-4555-8555-555555555555');
const ACCOUNT_ID = toCreatorAccountId('66666666-6666-4666-8666-666666666666');
const FIXED_ID = '77777777-7777-4777-8777-777777777777';
const fixedIdGenerator: IdGenerator = { generate: () => FIXED_ID };

function fakeClock(...times: string[]): Clock {
  let index = 0;
  return { now: () => times[Math.min(index++, times.length - 1)] as string };
}

function activeIdea(overrides: Partial<Parameters<typeof createIdea>[0]> = {}): Idea {
  return createIdea(
    { creatorProfileId: PROFILE_ID, title: 'Buy-but-never-used courses', ...overrides },
    { clock: fakeClock('2026-01-01T00:00:00.000Z'), idGenerator: fixedIdGenerator },
  );
}

function validSnapshot(overrides: Partial<IdeaSnapshot> = {}): IdeaSnapshot {
  return {
    id: FIXED_ID,
    creatorProfileId: PROFILE_ID,
    creatorAccountId: null,
    title: 'Idea title',
    notes: null,
    status: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    archivedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

describe('createIdea', () => {
  it('1. creates a valid idea', () => {
    expect(activeIdea().title).toBe('Buy-but-never-used courses');
  });

  it('2. trims the title', () => {
    expect(activeIdea({ title: '  Trimmed  ' }).title).toBe('Trimmed');
  });

  it('3. rejects an empty title', () => {
    try {
      activeIdea({ title: '   ' });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(DomainValidationError);
      expect((error as DomainValidationError).code).toBe('EMPTY_IDEA_TITLE');
    }
  });

  it('4. requires creatorProfileId', () => {
    expect(activeIdea().creatorProfileId).toBe(PROFILE_ID);
  });

  it('5. creatorAccountId is nullable — an idea can live in a cross-account inbox', () => {
    expect(activeIdea().creatorAccountId).toBeNull();
  });

  it('idea has no USED/CONVERTED/DONE status — only ACTIVE/ARCHIVED', () => {
    expect(activeIdea().status).toBe('ACTIVE');
  });
});

describe('Idea mutations', () => {
  it('6. assign creator account', () => {
    const assigned = assignIdeaToCreatorAccount(activeIdea(), ACCOUNT_ID, {
      clock: fakeClock('2026-02-01T00:00:00.000Z'),
    });
    expect(assigned.creatorAccountId).toBe(ACCOUNT_ID);
    expect(assigned.updatedAt).toBe('2026-02-01T00:00:00.000Z');
  });

  it('7. clear creator account returns to the cross-account inbox', () => {
    const assigned = assignIdeaToCreatorAccount(activeIdea(), ACCOUNT_ID);
    const cleared = clearIdeaCreatorAccount(assigned);
    expect(cleared.creatorAccountId).toBeNull();
  });

  it('8. rename updates title and updatedAt', () => {
    const renamed = renameIdea(activeIdea(), 'New title', {
      clock: fakeClock('2026-03-01T00:00:00.000Z'),
    });
    expect(renamed.title).toBe('New title');
    expect(renamed.updatedAt).toBe('2026-03-01T00:00:00.000Z');
  });

  it('9. notes update, and can be cleared back to null', () => {
    const withNotes = updateIdeaNotes(activeIdea(), '  some notes  ');
    expect(withNotes.notes).toBe('some notes');
    const cleared = updateIdeaNotes(withNotes, null);
    expect(cleared.notes).toBeNull();
  });

  it('10. archive: ACTIVE -> ARCHIVED', () => {
    const archived = archiveIdea(activeIdea(), { clock: fakeClock('2026-04-01T00:00:00.000Z') });
    expect(archived.status).toBe('ARCHIVED');
    expect(archived.archivedAt).toBe('2026-04-01T00:00:00.000Z');
  });

  it('archiving an already-archived idea is an invalid transition', () => {
    const archived = archiveIdea(activeIdea());
    expect(() => archiveIdea(archived)).toThrow(DomainValidationError);
  });

  it('11. restore: ARCHIVED -> ACTIVE', () => {
    const archived = archiveIdea(activeIdea());
    const restored = restoreIdea(archived, { clock: fakeClock('2026-05-01T00:00:00.000Z') });
    expect(restored.status).toBe('ACTIVE');
    expect(restored.archivedAt).toBeNull();
  });

  it('12. soft delete sets deletedAt', () => {
    const deleted = softDeleteIdea(activeIdea(), { clock: fakeClock('2026-06-01T00:00:00.000Z') });
    expect(deleted.deletedAt).toBe('2026-06-01T00:00:00.000Z');
  });

  it('13. any mutation on a deleted idea is rejected', () => {
    const deleted = softDeleteIdea(activeIdea());
    expect(() => renameIdea(deleted, 'x')).toThrow(DomainValidationError);
    expect(() => updateIdeaNotes(deleted, 'x')).toThrow(DomainValidationError);
    expect(() => assignIdeaToCreatorAccount(deleted, ACCOUNT_ID)).toThrow(DomainValidationError);
    expect(() => clearIdeaCreatorAccount(deleted)).toThrow(DomainValidationError);
    expect(() => archiveIdea(deleted)).toThrow(DomainValidationError);
    expect(() => restoreIdea(deleted)).toThrow(DomainValidationError);
    expect(() => softDeleteIdea(deleted)).toThrow(DomainValidationError);
  });

  it('14. mutation returns a new object — the original entity is unchanged', () => {
    const idea = activeIdea();
    const renamed = renameIdea(idea, 'New title');
    expect(idea.title).toBe('Buy-but-never-used courses');
    expect(renamed).not.toBe(idea);
  });

  it('mutating the returned entity directly throws (frozen)', () => {
    const idea = activeIdea();
    expect(() => {
      // @ts-expect-error deliberately violating readonly to prove runtime immutability
      idea.title = 'Hacked';
    }).toThrow();
  });
});

describe('rehydrateIdea', () => {
  it('rebuilds an idea from a valid snapshot', () => {
    const idea = rehydrateIdea(validSnapshot());
    expect(idea.id).toBe(FIXED_ID);
  });

  it('rejects an invalid snapshot (empty title)', () => {
    expect(() => rehydrateIdea(validSnapshot({ title: '' }))).toThrow(DomainValidationError);
  });

  it('rejects an invalid snapshot (bad timestamp)', () => {
    expect(() => rehydrateIdea(validSnapshot({ createdAt: 'garbage' }))).toThrow(
      DomainValidationError,
    );
  });
});
