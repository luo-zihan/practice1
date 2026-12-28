import { describe, expect, it } from 'vitest';
import { toCreatorAccountId, toCreatorProfileId } from '@/domain/creator/ids';
import { DomainValidationError } from '@/domain/errors';
import type { ContentPlan, ContentRecordStatus } from '@/domain/content/ContentPlan';
import { createContentPlan } from '@/domain/content/factories';
import {
  archiveContentPlan,
  cancelContentPlan,
  pauseContentPlan,
  restoreContentPlan,
  resumeContentPlan,
} from '@/domain/content/mutations';

const PROFILE_ID = toCreatorProfileId('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
const ACCOUNT_ID = toCreatorAccountId('cccccccc-cccc-4ccc-8ccc-cccccccccccc');

type Action = 'PAUSE' | 'RESUME' | 'CANCEL' | 'ARCHIVE' | 'RESTORE';

interface Case {
  readonly from: ContentRecordStatus;
  readonly action: Action;
  readonly expected: 'ALLOWED' | 'REJECTED';
}

// Documents the full recordStatus transition table in one place — see
// domain/content/README.md "Pause / Resume / Cancel" for the prose version of these rules.
const CASES: readonly Case[] = [
  { from: 'ACTIVE', action: 'PAUSE', expected: 'ALLOWED' },
  { from: 'ACTIVE', action: 'RESUME', expected: 'REJECTED' },
  { from: 'ACTIVE', action: 'CANCEL', expected: 'ALLOWED' },
  { from: 'ACTIVE', action: 'ARCHIVE', expected: 'ALLOWED' },
  { from: 'ACTIVE', action: 'RESTORE', expected: 'REJECTED' },

  { from: 'PAUSED', action: 'PAUSE', expected: 'REJECTED' },
  { from: 'PAUSED', action: 'RESUME', expected: 'ALLOWED' },
  { from: 'PAUSED', action: 'CANCEL', expected: 'ALLOWED' },
  { from: 'PAUSED', action: 'ARCHIVE', expected: 'ALLOWED' },
  { from: 'PAUSED', action: 'RESTORE', expected: 'REJECTED' },

  { from: 'CANCELLED', action: 'PAUSE', expected: 'REJECTED' },
  { from: 'CANCELLED', action: 'RESUME', expected: 'REJECTED' },
  { from: 'CANCELLED', action: 'CANCEL', expected: 'REJECTED' },
  { from: 'CANCELLED', action: 'ARCHIVE', expected: 'ALLOWED' },
  { from: 'CANCELLED', action: 'RESTORE', expected: 'REJECTED' },

  { from: 'ARCHIVED', action: 'PAUSE', expected: 'REJECTED' },
  { from: 'ARCHIVED', action: 'RESUME', expected: 'REJECTED' },
  { from: 'ARCHIVED', action: 'CANCEL', expected: 'REJECTED' },
  { from: 'ARCHIVED', action: 'ARCHIVE', expected: 'REJECTED' },
  { from: 'ARCHIVED', action: 'RESTORE', expected: 'ALLOWED' },
];

function planInStatus(status: ContentRecordStatus): ContentPlan {
  const active = createContentPlan({
    creatorProfileId: PROFILE_ID,
    creatorAccountId: ACCOUNT_ID,
    title: 'Table driven plan',
    contentType: 'OTHER',
  });
  switch (status) {
    case 'ACTIVE':
      return active;
    case 'PAUSED':
      return pauseContentPlan(active);
    case 'CANCELLED':
      return cancelContentPlan(active);
    case 'ARCHIVED':
      return archiveContentPlan(active);
  }
}

function run(plan: ContentPlan, action: Action): ContentPlan {
  switch (action) {
    case 'PAUSE':
      return pauseContentPlan(plan);
    case 'RESUME':
      return resumeContentPlan(plan);
    case 'CANCEL':
      return cancelContentPlan(plan);
    case 'ARCHIVE':
      return archiveContentPlan(plan);
    case 'RESTORE':
      return restoreContentPlan(plan);
  }
}

describe('ContentPlan recordStatus transition table', () => {
  it.each(CASES)('$from --$action--> $expected', ({ from, action, expected }) => {
    const plan = planInStatus(from);
    if (expected === 'ALLOWED') {
      expect(() => run(plan, action)).not.toThrow();
    } else {
      expect(() => run(plan, action)).toThrow(DomainValidationError);
    }
  });
});
