import { describe, expect, it } from 'vitest';
import { createTopic } from '@/domain/discovery/factories';
import { toTopicId } from '@/domain/discovery/ids';
import { toCreatorAccountId, toCreatorProfileId } from '@/domain/creator/ids';
import type { TopicRepository } from '../TopicRepository';

const PROFILE_ID = toCreatorProfileId('11111111-1111-4111-8111-111111111111');
const ACCOUNT_ID = toCreatorAccountId('22222222-2222-4222-8222-222222222222');

export function defineTopicRepositoryContract(
  label: string,
  createRepository: () => TopicRepository,
): void {
  describe(`TopicRepository contract (${label})`, () => {
    it('getById() returns null for an unknown id', () => {
      expect(createRepository().getById(toTopicId('unknown'))).toBeNull();
    });

    it('insert() then getById() returns the same topic', () => {
      const repository = createRepository();
      const topic = createTopic({ creatorProfileId: PROFILE_ID, title: 'Topic' });
      repository.insert(topic);
      expect(repository.getById(topic.id)).toEqual(topic);
    });

    it('insert() throws on a duplicate id', () => {
      const repository = createRepository();
      const topic = createTopic({ creatorProfileId: PROFILE_ID, title: 'Topic' });
      repository.insert(topic);
      expect(() => repository.insert(topic)).toThrow();
    });

    it('update() returns true for existing, false for missing', () => {
      const repository = createRepository();
      const topic = createTopic({ creatorProfileId: PROFILE_ID, title: 'Topic' });
      expect(repository.update(topic)).toBe(false);
      repository.insert(topic);
      expect(repository.update({ ...topic, title: 'Renamed' })).toBe(true);
    });

    it('a soft-deleted topic is invisible by default; visible with includeDeleted', () => {
      const repository = createRepository();
      const topic = createTopic({ creatorProfileId: PROFILE_ID, title: 'Topic' });
      repository.insert(topic);
      repository.update({ ...topic, deletedAt: '2026-01-01T00:00:00.000Z' });
      expect(repository.getById(topic.id)).toBeNull();
      expect(repository.getById(topic.id, { includeDeleted: true })).not.toBeNull();
    });

    it('listByAccount() scopes to the given account', () => {
      const repository = createRepository();
      const assigned = createTopic({
        creatorProfileId: PROFILE_ID,
        creatorAccountId: ACCOUNT_ID,
        title: 'A',
      });
      const unassigned = createTopic({ creatorProfileId: PROFILE_ID, title: 'B' });
      repository.insert(assigned);
      repository.insert(unassigned);
      expect(repository.listByAccount(ACCOUNT_ID).map((t) => t.id)).toEqual([assigned.id]);
    });

    it('listByProfile() with includeUnassigned includes null-account topics', () => {
      const repository = createRepository();
      const unassigned = createTopic({ creatorProfileId: PROFILE_ID, title: 'B' });
      repository.insert(unassigned);
      expect(repository.listByProfile(PROFILE_ID, { includeUnassigned: true })).toHaveLength(1);
      expect(repository.listByProfile(PROFILE_ID, {})).toHaveLength(1);
    });
  });
}
