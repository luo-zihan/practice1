import { describe, expect, it } from 'vitest';
import { err, ok, type Result } from '@/lib/result';

describe('Result', () => {
  it('ok() produces a discriminated success value', () => {
    const result = ok(42);
    expect(result).toEqual({ ok: true, value: 42 });
  });

  it('err() produces a discriminated failure value', () => {
    const result = err('bad');
    expect(result).toEqual({ ok: false, error: 'bad' });
  });

  it('narrows via the ok discriminant, not a separate type guard', () => {
    const result: Result<number, string> = Math.random() > 2 ? ok(1) : err('never');
    if (result.ok) {
      expect(typeof result.value).toBe('number');
    } else {
      expect(typeof result.error).toBe('string');
    }
  });
});
