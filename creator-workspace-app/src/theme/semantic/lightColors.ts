import { colorPrimitives } from '../tokens/colors';

const { brand, success, warning, danger, info, neutral } = colorPrimitives;

/**
 * Light semantic colors. Every value traces back to a primitive in tokens/colors.ts.
 * `background` and `surfacePrimary` are the two values explicitly locked in P3; the rest
 * are a reasonable mapping onto the same primitive scale.
 */
export const lightColors = {
  background: neutral[50],
  surfacePrimary: neutral[0],
  surfaceSecondary: neutral[25],
  surfaceTertiary: neutral[100],

  textPrimary: neutral[900],
  textSecondary: neutral[600],
  textMuted: neutral[500],
  textInverse: neutral[0],

  borderDefault: neutral[200],
  borderStrong: neutral[300],

  actionPrimary: brand[600],
  actionPrimaryPressed: brand[700],
  actionPrimaryText: neutral[0],

  focus: brand[500],

  statusSuccessBackground: success[50],
  statusSuccessText: success[700],
  statusSuccessBorder: success[300],

  statusWarningBackground: warning[50],
  statusWarningText: warning[700],
  statusWarningBorder: warning[300],

  statusDangerBackground: danger[50],
  statusDangerText: danger[700],
  statusDangerBorder: danger[300],

  statusInfoBackground: info[50],
  statusInfoText: info[700],
  statusInfoBorder: info[300],

  aiCandidateBackground: brand[50],
  aiCandidateBorder: brand[200],
  aiCandidateText: brand[700],

  disabledBackground: neutral[100],
  disabledText: neutral[400],
  disabledBorder: neutral[200],

  overlay: 'rgba(32, 30, 37, 0.48)',
} as const;
