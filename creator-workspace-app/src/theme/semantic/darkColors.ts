import { colorPrimitives } from '../tokens/colors';

const { brand, success, warning, danger, info } = colorPrimitives;

/**
 * Dark semantic colors. Same key set as lightColors.ts (enforced by a test).
 *
 * `background`, `surfacePrimary`, `surfaceSecondary`, `surfaceTertiary`, `borderDefault`,
 * `textPrimary`, `textSecondary`, and `actionPrimary` are the values explicitly locked in
 * P3 — they sit below/outside the light-oriented `neutral` primitive scale, so they are
 * dark-specific literals here rather than primitive references (`actionPrimary` does reuse
 * `brand[400]`, which happens to equal the locked value).
 *
 * `borderStrong` and `textMuted` are not in the P3 lock list. They continue the same locked
 * dark-neutral ramp (#18171C → #222027 → #2B2931 → #35323C → #44414B → ...) one step further
 * in each direction — low-saturation greys, not a new hue, so this is a minimal, consistent
 * extension rather than an arbitrary new color.
 *
 * Status / AI-candidate colors reuse existing hue-family primitives at darker/lighter steps
 * (no new hues introduced) so they read correctly against dark surfaces.
 */
export const darkColors = {
  background: '#18171C',
  surfacePrimary: '#222027',
  surfaceSecondary: '#2B2931',
  surfaceTertiary: '#35323C',

  textPrimary: '#F1EFF4',
  textSecondary: '#C8C4CE',
  textMuted: '#948FA0',
  textInverse: colorPrimitives.neutral[900],

  borderDefault: '#44414B',
  borderStrong: '#55515C',

  actionPrimary: brand[400],
  actionPrimaryPressed: brand[300],
  actionPrimaryText: colorPrimitives.neutral[900],

  focus: brand[300],

  statusSuccessBackground: success[700],
  statusSuccessText: success[300],
  statusSuccessBorder: success[600],

  statusWarningBackground: warning[700],
  statusWarningText: warning[300],
  statusWarningBorder: warning[600],

  statusDangerBackground: danger[700],
  statusDangerText: danger[300],
  statusDangerBorder: danger[600],

  statusInfoBackground: info[700],
  statusInfoText: info[300],
  statusInfoBorder: info[600],

  aiCandidateBackground: brand[800],
  aiCandidateBorder: brand[600],
  aiCandidateText: brand[300],

  disabledBackground: '#35323C',
  disabledText: '#948FA0',
  disabledBorder: '#44414B',

  overlay: 'rgba(0, 0, 0, 0.6)',
} as const;
