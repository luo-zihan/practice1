/**
 * Injectable id source. Domain factories accept an `IdGenerator` (defaulting to
 * `defaultIdGenerator`) instead of calling `generateUuidV4()` directly, so tests can supply a
 * fixed/sequential generator — see `src/domain/creator/README.md`.
 */
export interface IdGenerator {
  generate(): string;
}

/**
 * `Math.random()`-based UUID v4. Deliberately **not** cryptographically secure — these ids only
 * need to be unique local entity identifiers, never security tokens or secrets, so pulling in a
 * native crypto dependency (e.g. `expo-crypto`, which would require a native rebuild) isn't
 * justified. Swap `defaultIdGenerator` for a crypto-backed `IdGenerator` later without touching
 * any domain code, if a real need appears.
 */
export function generateUuidV4(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const random = (Math.random() * 16) | 0;
    const value = char === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

export const defaultIdGenerator: IdGenerator = {
  generate: generateUuidV4,
};
