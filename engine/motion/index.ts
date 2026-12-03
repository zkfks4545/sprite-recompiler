import type { MotionClip, MotionDefinition, MotionFrame } from '../core/types.ts'
import { SCHEMA_VERSION } from '../core/types.ts'
import { interpolatePartTransform } from './easing.ts'

export {
  ANIMATION_PRINCIPLES,
  EASING_FUNCTIONS,
  getEasing,
  interpolatePartTransform,
} from './easing.ts'
export type { AnimationPrinciple, EasingFn } from './easing.ts'
export {
  composeGroupPose,
  createBreatheIdleTemplate,
  createQuadrupedWalkTemplate,
  createRecoilTemplate,
  createSquashStretchTemplate,
  createSwingActionTemplate,
  generateWalkStrides,
} from './templates.ts'

export class MotionComposer {
  private readonly id: string
  private readonly clips: MotionClip[] = []

  constructor(id = 'motion-set') {
    this.id = id
  }

  addClip(clip: MotionClip): this {
    if (clip.frames.length === 0) {
      throw new Error(`MotionClip "${clip.name}" must contain at least one frame`)
    }
    this.clips.push(structuredClone(clip))
    return this
  }

  build(): MotionDefinition {
    if (this.clips.length === 0) {
      throw new Error(`MotionDefinition "${this.id}" must contain at least one clip`)
    }
    return {
      schemaVersion: SCHEMA_VERSION,
      id: this.id,
      clips: structuredClone(this.clips),
    }
  }
}

/**
 * Generates intermediate in-between frames between consecutive keyposes using the given easing curve.
 * Useful as an optional pose-to-pose interpolation helper while keeping frame output deterministic.
 */
export function interpolateClipKeyposes(
  clip: MotionClip,
  inbetweensPerSpan: number,
  easingName = clip.easing ?? 'linear',
): MotionClip {
  if (inbetweensPerSpan <= 0 || clip.frames.length <= 1) {
    return structuredClone(clip)
  }

  const outFrames: MotionFrame[] = []
  const count = clip.frames.length
  const spanCount = clip.loop ? count : count - 1

  for (let i = 0; i < spanCount; i++) {
    const a = clip.frames[i]
    const b = clip.frames[(i + 1) % count]
    const spanDuration = a.durationMs ?? clip.defaultFrameMs
    const subDuration = Math.max(10, Math.round(spanDuration / (inbetweensPerSpan + 1)))

    outFrames.push({ ...structuredClone(a), durationMs: subDuration })

    const partKeys = new Set([...Object.keys(a.parts), ...Object.keys(b.parts)])
    for (let s = 1; s <= inbetweensPerSpan; s++) {
      const t = s / (inbetweensPerSpan + 1)
      const parts: MotionFrame['parts'] = {}
      for (const k of partKeys) {
        parts[k] = interpolatePartTransform(a.parts[k], b.parts[k], t, easingName)
      }
      outFrames.push({
        durationMs: subDuration,
        parts,
        glow:
          a.glow !== undefined || b.glow !== undefined
            ? Number((((a.glow ?? 0) * (1 - t)) + ((b.glow ?? 0) * t)).toFixed(3))
            : undefined,
      })
    }
  }

  if (!clip.loop) {
    outFrames.push(structuredClone(clip.frames[count - 1]))
  }

  return {
    ...clip,
    frames: outFrames,
  }
}

export function validateMotionDefinition(motion: MotionDefinition): string[] {
  const errors: string[] = []
  if (!Array.isArray(motion.clips) || motion.clips.length === 0) {
    errors.push('MotionDefinition must contain at least one clip')
    return errors
  }
  const seen = new Set<string>()
  for (const clip of motion.clips) {
    if (!clip.name) errors.push('Motion clip is missing name')
    if (seen.has(clip.name)) errors.push(`Duplicate clip name "${clip.name}"`)
    seen.add(clip.name)
    if (!Array.isArray(clip.frames) || clip.frames.length === 0) {
      errors.push(`Clip "${clip.name}" must contain at least one frame`)
    }
    if (clip.defaultFrameMs < 10) {
      errors.push(`Clip "${clip.name}" defaultFrameMs (${clip.defaultFrameMs}) must be >= 10`)
    }
  }
  return errors
}
