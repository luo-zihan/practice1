// Deliberately violates the no-hardcoded-color rule so no-hardcoded-colors.test.ts can
// prove the guard actually detects violations. Test-only fixture, never imported by
// production source.
export const badStyle = {
  backgroundColor: '#FF00FF',
};
