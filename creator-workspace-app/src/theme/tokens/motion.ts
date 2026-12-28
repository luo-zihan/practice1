/**
 * Minimal duration scale, not an animation system. Chosen values and why:
 * - durationFast (150ms): micro-interactions (press/hover feedback) — fast enough to
 *   read as instant, still perceptible.
 * - durationNormal (250ms): standard enter/exit transitions (mid of the 200-300ms range).
 * - durationSlow (450ms): larger surface transitions (sheets/dialogs) that benefit from
 *   more perceptible motion (mid of the 400-600ms range).
 * - reducedMotionDuration (0ms): honors OS-level reduce-motion preference; consumers are
 *   expected to substitute this in place of the above when reduced motion is requested.
 */
export const motion = {
  durationFast: 150,
  durationNormal: 250,
  durationSlow: 450,
  reducedMotionDuration: 0,
} as const;
