import type { PartTransform } from '../core/types.ts'

export type EasingFn = (t: number) => number

export const EASING_FUNCTIONS: Record<string, EasingFn> = {
  step: (t) => (t < 1 ? 0 : 1),
  linear: (t) => t,
  easeInQuad: (t) => t * t,
  easeOutQuad: (t) => t * (2 - t),
  easeInOutQuad: (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  easeInOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  easeOutBack: (t) => {
    const c1 = 1.70158
    const c3 = c1 + 1
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2)
  },
}

/** Canonical list of animation principles supported as metadata/design hooks. */
export const ANIMATION_PRINCIPLES = [
  'squash-and-stretch',
  'anticipation',
  'follow-through',
  'overlapping-action',
  'timing-and-spacing',
  'arcs',
  'exaggeration',
  'slow-in-slow-out',
  'pose-to-pose',
  'smear-frames',
  'part-swap-redraw',
] as const

export type AnimationPrinciple = (typeof ANIMATION_PRINCIPLES)[number]

export function getEasing(name?: string): EasingFn {
  if (!name) return EASING_FUNCTIONS.linear
  return EASING_FUNCTIONS[name] ?? EASING_FUNCTIONS.linear
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

/** Interpolates two PartTransforms using the named easing curve. */
export function interpolatePartTransform(
  a: PartTransform | undefined,
  b: PartTransform | undefined,
  t: number,
  easingName = 'linear',
): PartTransform {
  const e = getEasing(easingName)(Math.max(0, Math.min(1, t)))
  return {
    dx: Number(lerp(a?.dx ?? 0, b?.dx ?? 0, e).toFixed(3)),
    dy: Number(lerp(a?.dy ?? 0, b?.dy ?? 0, e).toFixed(3)),
    rot: Number(lerp(a?.rot ?? 0, b?.rot ?? 0, e).toFixed(3)),
    sx: Number(lerp(a?.sx ?? 1, b?.sx ?? 1, e).toFixed(4)),
    sy: Number(lerp(a?.sy ?? 1, b?.sy ?? 1, e).toFixed(4)),
    solidColor: e < 0.5 ? a?.solidColor : b?.solidColor,
    visible: e < 0.5 ? (a?.visible ?? true) : (b?.visible ?? true),
  }
}
