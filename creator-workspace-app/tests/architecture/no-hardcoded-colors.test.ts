import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { scanForHardcodedColorLiterals } from './scan';

const projectRoot = path.resolve(__dirname, '..', '..');

// The token/semantic layer is the one legitimate place raw hex/rgba values are defined.
const isTokenDefinitionFile = (filePath: string): boolean => {
  const normalized = filePath.split(path.sep).join('/');
  return normalized.includes('/src/theme/tokens/') || normalized.includes('/src/theme/semantic/');
};

describe('no hardcoded color literals in production code', () => {
  it('app/ contains no hex or rgb()/rgba() color literals', () => {
    const violations = scanForHardcodedColorLiterals(
      path.join(projectRoot, 'app'),
      isTokenDefinitionFile,
    );
    expect(violations).toEqual([]);
  });

  it('src/ contains no hex or rgb()/rgba() color literals outside the token layer', () => {
    const violations = scanForHardcodedColorLiterals(
      path.join(projectRoot, 'src'),
      isTokenDefinitionFile,
    );
    expect(violations).toEqual([]);
  });

  it('guard sanity check: a deliberately hardcoded color fixture is actually detected', () => {
    const fixtureDir = path.join(__dirname, 'fixtures', 'hardcoded-color');
    const violations = scanForHardcodedColorLiterals(fixtureDir);
    expect(violations.length).toBeGreaterThan(0);
  });
});
