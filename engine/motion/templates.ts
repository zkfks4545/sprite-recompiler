import type { MotionClip, MotionFrame, PartTransform } from '../core/types.ts'

/** Moves a group of parts together by (dx, dy) with per-part extra overrides. */
export function composeGroupPose(
  group: string[],
  dy: number,
  extra: Record<string, PartTransform> = {},
  dx = 0,
): Record<string, PartTransform> {
  const parts: Record<string, PartTransform> = {}
  for (const partId of group) {
    parts[partId] = { dx, dy }
  }
  for (const [partId, pose] of Object.entries(extra)) {
    parts[partId] = {
      dx,
      dy,
      ...pose,
      ...(pose.dy !== undefined ? {} : { dy }),
    }
  }
  return parts
}

/**
 * Generates a 4-frame alternating half-side stride cycle:
 * contact -> passing -> opposite contact -> passing.
 */
export function generateWalkStrides(
  toCenter: { front: number; back: number },
  step = 3,
  liftHeight = 1,
): NonNullable<MotionFrame['stride']>[] {
  const steps = [-step, 0, step, 0]
  const lift = [0, 0, 0, liftHeight]
  return steps.map((_, t) => {
    const back = (t + 2) % 4
    return {
      front: { foot: toCenter.front + steps[t], lift: lift[t] },
      back: { foot: toCenter.back + steps[back], lift: lift[back] },
    }
  })
}

/** Optional reusable template: subtle breathing idle clip using a semantic group or explicit part list. */
export function createBreatheIdleTemplate(options: {
  name?: string
  label?: string
  upperParts: string[]
  secondaryRot?: Record<string, [number, number, number, number]>
  frameMs?: number
}): MotionClip {
  const bob = [0, 0, 1, 1]
  const frames: MotionFrame[] = bob.map((dy, i) => {
    const extra: Record<string, PartTransform> = {}
    if (options.secondaryRot) {
      for (const [partId, angles] of Object.entries(options.secondaryRot)) {
        extra[partId] = { rot: angles[i] }
      }
    }
    return { parts: composeGroupPose(options.upperParts, dy, extra) }
  })
  return {
    name: options.name ?? 'idle',
    label: options.label ?? 'Idle (Breathe)',
    loop: true,
    defaultFrameMs: options.frameMs ?? 210,
    principles: ['timing-and-spacing', 'overlapping-action'],
    frames,
  }
}

/** Optional reusable template: squash-and-stretch clip for amorphous / legless characters. */
export function createSquashStretchTemplate(options: {
  name: string
  label?: string
  bodyPart: string
  facePart?: string
  eyeHeight?: number
  loop: boolean
  frameMs: number
  keys: Array<{ sx: number; sy: number; dx?: number; dy?: number; events?: string[] }>
}): MotionClip {
  const eyeHeight = options.eyeHeight ?? 9.5
  const frames: MotionFrame[] = options.keys.map((k) => {
    const dx = k.dx ?? 0
    const dy = k.dy ?? 0
    const parts: Record<string, PartTransform> = {
      [options.bodyPart]: { sx: k.sx, sy: k.sy, dx, dy },
    }
    if (options.facePart) {
      parts[options.facePart] = {
        dx,
        dy: dy + Math.round(eyeHeight * (1 - k.sy)),
      }
    }
    return { parts, events: k.events }
  })

  return {
    name: options.name,
    label: options.label ?? options.name,
    loop: options.loop,
    defaultFrameMs: options.frameMs,
    principles: ['squash-and-stretch', 'anticipation', 'follow-through'],
    frames,
  }
}

/** Optional reusable template: 4-frame quadruped gait (trot/walk) with opposing diagonal leg pairs. */
export function createQuadrupedWalkTemplate(options: {
  name?: string
  label?: string
  upperParts: string[]
  frontNearLeg: string
  frontFarLeg: string
  backNearLeg: string
  backFarLeg: string
  tailPart?: string
  frameMs?: number
  swingDeg?: number
}): MotionClip {
  const deg = options.swingDeg ?? 18
  const bob = [0, 1, 0, 1]
  const phaseA = [deg, 0, -deg, 0]
  const phaseB = [-deg, 0, deg, 0]
  const tail = [-6, 4, 8, -2]

  const frames: MotionFrame[] = bob.map((dy, i) => {
    const extra: Record<string, PartTransform> = {}
    if (options.tailPart) extra[options.tailPart] = { rot: tail[i] }
    return {
      parts: {
        ...composeGroupPose(options.upperParts, dy, extra),
        [options.frontNearLeg]: { rot: phaseA[i] },
        [options.backFarLeg]: { rot: phaseA[i] },
        [options.frontFarLeg]: { rot: phaseB[i] },
        [options.backNearLeg]: { rot: phaseB[i] },
      },
      events: i === 0 || i === 2 ? ['footstep'] : undefined,
    }
  })

  return {
    name: options.name ?? 'walk',
    label: options.label ?? 'Walk (Quadruped)',
    loop: true,
    defaultFrameMs: options.frameMs ?? 150,
    principles: ['timing-and-spacing', 'arcs', 'overlapping-action'],
    frames,
  }
}

/** Optional reusable template: anticipation + strike + follow-through swing action. */
export function createSwingActionTemplate(options: {
  name?: string
  label?: string
  upperParts: string[]
  weaponPart: string
  frameMs?: number
}): MotionClip {
  const configs: Array<{ dx: number; dy: number; rot: number; events?: string[] }> = [
    { dx: 1, dy: 0, rot: 14, events: ['windup'] },
    { dx: 1, dy: 0, rot: 26 },
    { dx: -1, dy: 1, rot: -18, events: ['impact'] },
    { dx: -1, dy: 1, rot: -26 },
    { dx: 0, dy: 0, rot: -10, events: ['recover'] },
  ]
  return {
    name: options.name ?? 'attack',
    label: options.label ?? 'Attack (Swing)',
    loop: false,
    defaultFrameMs: options.frameMs ?? 110,
    principles: ['anticipation', 'arcs', 'follow-through'],
    frames: configs.map((c) => ({
      parts: composeGroupPose(options.upperParts, c.dy, { [options.weaponPart]: { rot: c.rot } }, c.dx),
      events: c.events,
    })),
  }
}

/** Optional reusable template: hit-recoil non-looping reaction. */
export function createRecoilTemplate(options: {
  name?: string
  label?: string
  upperParts: string[]
  headPart?: string
  frameMs?: number
}): MotionClip {
  const keys = [
    { dx: 2, dy: 0, headRot: 8, events: ['hit'] },
    { dx: 3, dy: 1, headRot: 12 },
    { dx: 1, dy: 0, headRot: 4, events: ['recover'] },
  ]
  return {
    name: options.name ?? 'hit',
    label: options.label ?? 'Hit Recoil',
    loop: false,
    defaultFrameMs: options.frameMs ?? 90,
    principles: ['exaggeration', 'follow-through'],
    frames: keys.map((k) => ({
      parts: composeGroupPose(
        options.upperParts,
        k.dy,
        options.headPart ? { [options.headPart]: { rot: k.headRot } } : {},
        k.dx,
      ),
      events: k.events,
    })),
  }
}
