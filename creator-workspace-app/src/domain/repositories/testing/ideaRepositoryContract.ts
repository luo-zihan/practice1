import { describe, expect, it } from 'vitest';
import { createIdea } from '@/domain/discovery/factories';
import { toIdeaId } from '@/domain/discovery/ids';
import { toCreatorAccountId, toCreatorProfileId } from '@/domain/creator/ids';
import type { IdeaRepository } from '../IdeaRepository';

const PROFILE_ID = toCreatorProfileId('11111111-1111-4111-8111-111111111111');
const ACCOUNT_ID = toCreatorAccountId('22222222-2222-4222-8222-222222222222');
const OTHER_ACCOUNT_ID = toCreatorAccountId('33333333-3333-4333-8333-333333333333');

export function defineIdeaRepositoryContract(
  label: string,
  createRepository: () => IdeaRepository,
): void {
  describe(`IdeaRepository contract (${label})`, () => {
    it('getById() returns null for an unknown id', () => {
      expect(createRepository().getById(toIdeaId('unknown'))).toBeNull();
    });

    it('insert() then getById() returns the same idea', () => {
      const repository = createRepository();
      const idea = createIdea({ creatorProfileId: PROFILE_ID, title: 'Idea' });
      repository.insert(idea);
      expect(repository.getById(idea.id)).toEqual(idea);
    });

    it('insert() throws on a duplicate id', () => {
      const repository = createRepository();
      const idea = createIdea({ creatorProfileId: PROFILE_ID, title: 'Idea' });
      repository.insert(idea);
      expect(() => repository.insert(idea)).toThrow();
    });

    it('update() returns true for existing, false for missing', () => {
      const repository = createRepository();
      const idea = createIdea({ creatorProfileId: PROFILE_ID, title: 'Idea' });
      expect(repository.update(idea)).toBe(false);
      repository.insert(idea);
      expect(repository.update({ ...idea, title: 'Renamed' })).toBe(true);
    });

    it('a soft-deleted idea is invisible by default; visible with includeDeleted', () => {
      const repository = createRepository();
      const idea = createIdea({ creatorProfileId: PROFILE_ID, title: 'Idea' });
      repository.insert(idea);
      repository.update({ ...idea, deletedAt: '2026-01-01T00:00:00.000Z' });
      expect(repository.getById(idea.id)).toBeNull();
      expect(repository.getById(idea.id, { includeDeleted: true })).not.toBeNull();
    });

    it('listByProfile() with includeUnassigned includes null-account ideas alongside the given account', () => {
      const repository = createRepository();
      const assigned = createIdea({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        title: 'Assigned',
      });
      const unassigned = createIdea({ creatorProfileId: PROFILE_ID, title: 'Unassigned' });
      const otherAccount = createIdea({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: OTHER_ACCOUNT_ID,
        title: 'Other',
      });
      repository.insert(assigned);
      repository.insert(unassigned);
      repository.insert(otherAccount);

      const result = repository.listByProfile(PROFILE_ID, {
        creatorAccountId: ACCOUNT_ID,
        includeUnassigned: true,
      });
      expect(new Set(result.map((i) => i.id))).toEqual(new Set([assigned.id, unassigned.id]));
    });

    it('listByProfile() with status filters correctly', () => {
      const repository = createRepository();
      const active = createIdea({ creatorProfileId: PROFILE_ID, title: 'Active' });
      repository.insert(active);
      expect(repository.listByProfile(PROFILE_ID, { status: 'ARCHIVED' })).toHaveLength(0);
      expect(repository.listByProfile(PROFILE_ID, { status: 'ACTIVE' })).toHaveLength(1);
    });

    it('listByAccount() scopes strictly to that account (no unassigned)', () => {
      const repository = createRepository();
      const assigned = createIdea({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        title: 'Assigned',
      });
      const unassigned = createIdea({ creatorProfileId: PROFILE_ID, title: 'Unassigned' });
      repository.insert(assigned);
      repository.insert(unassigned);
      expect(repository.listByAccount(ACCOUNT_ID).map((i) => i.id)).toEqual([assigned.id]);
    });

    it('rejects a malformed pagination input', () => {
      const repository = createRepository();
      expect(() => repository.listByProfile(PROFILE_ID, { offset: -1 })).toThrow();
    });
  });
}
