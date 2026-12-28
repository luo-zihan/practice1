import { describe, expect, it } from 'vitest';
import { projectBaselineLabel } from '@/lib/baseline';

describe('project baseline', () => {
  it('reports the current milestone label', () => {
    expect(projectBaselineLabel()).toBe('P4.1');
  });
});
