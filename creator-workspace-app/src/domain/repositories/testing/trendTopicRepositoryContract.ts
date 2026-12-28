import { describe, expect, it } from 'vitest';
import { createTrendTopic } from '@/domain/discovery/factories';
import { toTrendTopicId } from '@/domain/discovery/ids';
import { toCreatorProfileId } from '@/domain/creator/ids';
import type { Clock } from '@/lib/clock';
import type { TrendTopicRepository } from '../TrendTopicRepository';

const PROFILE_ID = toCreatorProfileId('11111111-1111-4111-8111-111111111111');

function fakeClock(time: string): Clock {
  return { now: () => time };
}

export function defineTrendTopicRepositoryContract(
  label: string,
  createRepository: () => TrendTopicRepository,
): void {
  describe(`TrendTopicRepository contract (${label})`, () => {
    it('getById() returns null for an unknown id', () => {
      expect(createRepository().getById(toTrendTopicId('unknown'))).toBeNull();
    });

    it('insert() then getById() returns the same trend', () => {
      const repository = createRepository();
      const trend = createTrendTopic({
        creatorProfileId: PROFILE_ID,
        title: 'Trend',
        sourceType: 'PLATFORM',
        sourceRef: 'xhs',
        evidence: 'spike',
        observedAt: '2026-01-01T00:00:00.000Z',
      });
      repository.insert(trend);
      expect(repository.getById(trend.id)).toEqual(trend);
    });

    it('insert() throws on a duplicate id', () => {
      const repository = createRepository();
      const trend = createTrendTopic({
        creatorProfileId: PROFILE_ID,
        title: 'Trend',
        sourceType: 'PLATFORM',
        sourceRef: 'xhs',
        evidence: 'spike',
        observedAt: '2026-01-01T00:00:00.000Z',
      });
      repository.insert(trend);
      expect(() => repository.insert(trend)).toThrow();
    });

    it('a soft-deleted trend is invisible by default; visible with includeDeleted', () => {
      const repository = createRepository();
      const trend = createTrendTopic({
        creatorProfileId: PROFILE_ID,
        title: 'Trend',
        sourceType: 'PLATFORM',
        sourceRef: 'xhs',
        evidence: 'spike',
        observedAt: '2026-01-01T00:00:00.000Z',
      });
      repository.insert(trend);
      repository.update({ ...trend, deletedAt: '2026-01-02T00:00:00.000Z' });
      expect(repository.getById(trend.id)).toBeNull();
      expect(repository.getById(trend.id, { includeDeleted: true })).not.toBeNull();
    });

    it('listRecent() sorts observedAt DESC by default, never by createdAt', () => {
      const repository = createRepository();
      const older = createTrendTopic(
        {
          creatorProfileId: PROFILE_ID,
          title: 'Older',
          sourceType: 'PLATFORM',
          sourceRef: 'xhs',
          evidence: 'e',
          observedAt: '2026-01-01T00:00:00.000Z',
        },
        { clock: fakeClock('2026-03-01T00:00:00.000Z') },
      );
      const newer = createTrendTopic(
        {
          creatorProfileId: PROFILE_ID,
          title: 'Newer',
          sourceType: 'PLATFORM',
          sourceRef: 'xhs',
          evidence: 'e',
          observedAt: '2026-01-04T00:00:00.000Z',
        },
        { clock: fakeClock('2026-01-05T00:00:00.000Z') },
      );
      // `newer` has an earlier createdAt than `older` but a later observedAt — proves recency
      // ordering follows observedAt, not createdAt.
      repository.insert(older);
      repository.insert(newer);
      const result = repository.listRecent(PROFILE_ID);
      expect(result.map((t) => t.id)).toEqual([newer.id, older.id]);
    });

    it('listRecent() notExpiredAt excludes expired trends', () => {
      const repository = createRepository();
      const expired = createTrendTopic({
        creatorProfileId: PROFILE_ID,
        title: 'Expired',
        sourceType: 'PLATFORM',
        sourceRef: 'xhs',
        evidence: 'e',
        observedAt: '2020-01-01T00:00:00.000Z',
        expiresAt: '2020-02-01T00:00:00.000Z',
      });
      const notExpired = createTrendTopic({
        creatorProfileId: PROFILE_ID,
        title: 'Fresh',
        sourceType: 'PLATFORM',
        sourceRef: 'xhs',
        evidence: 'e',
        observedAt: '2026-01-01T00:00:00.000Z',
      });
      repository.insert(expired);
      repository.insert(notExpired);
      const result = repository.listRecent(PROFILE_ID, { notExpiredAt: true });
      expect(result.map((t) => t.id)).toEqual([notExpired.id]);
    });

    it('listRecent() observedAfter filters out earlier trends', () => {
      const repository = createRepository();
      const early = createTrendTopic({
        creatorProfileId: PROFILE_ID,
        title: 'Early',
        sourceType: 'PLATFORM',
        sourceRef: 'xhs',
        evidence: 'e',
        observedAt: '2026-01-01T00:00:00.000Z',
      });
      const late = createTrendTopic({
        creatorProfileId: PROFILE_ID,
        title: 'Late',
        sourceType: 'PLATFORM',
        sourceRef: 'xhs',
        evidence: 'e',
        observedAt: '2026-06-01T00:00:00.000Z',
      });
      repository.insert(early);
      repository.insert(late);
      const result = repository.listRecent(PROFILE_ID, {
        observedAfter: '2026-03-01T00:00:00.000Z',
      });
      expect(result.map((t) => t.id)).toEqual([late.id]);
    });
  });
}
