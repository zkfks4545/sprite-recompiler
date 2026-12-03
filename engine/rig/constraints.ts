import type { PartTransform, RigDefinition, TransformConstraints, Vec2 } from '../core/types.ts'

export interface ResolvedTransform {
  dx: number
  dy: number
  rot: number
  sx: number
  sy: number
  solidColor?: string
  visible: boolean
}

function clamp(v: number, min?: number, max?: number): number {
  let out = v
  if (min !== undefined && out < min) out = min
  if (max !== undefined && out > max) out = max
  return out
}

export function applyTransformConstraints(
  transform: ResolvedTransform,
  constraints?: TransformConstraints,
): ResolvedTransform {
  if (!constraints) return transform
  return {
    ...transform,
    dx: clamp(transform.dx, constraints.minDx, constraints.maxDx),
    dy: clamp(transform.dy, constraints.minDy, constraints.maxDy),
    rot: clamp(transform.rot, constraints.minRot, constraints.maxRot),
    sx: clamp(transform.sx, constraints.minScaleX, constraints.maxScaleX),
    sy: clamp(transform.sy, constraints.minScaleY, constraints.maxScaleY),
  }
}

export function composeTransforms(
  base?: PartTransform,
  pose?: PartTransform,
  constraints?: TransformConstraints,
): ResolvedTransform {
  const merged: ResolvedTransform = {
    dx: (base?.dx ?? 0) + (pose?.dx ?? 0),
    dy: (base?.dy ?? 0) + (pose?.dy ?? 0),
    rot: (base?.rot ?? 0) + (pose?.rot ?? 0),
    sx: (base?.sx ?? 1) * (pose?.sx ?? 1),
    sy: (base?.sy ?? 1) * (pose?.sy ?? 1),
    solidColor: pose?.solidColor ?? base?.solidColor,
    visible: pose?.visible ?? base?.visible ?? true,
  }
  return applyTransformConstraints(merged, constraints)
}

export function rotatePoint2D(point: Vec2, pivot: Vec2, deg: number): Vec2 {
  const rad = (deg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const ox = point[0] - pivot[0]
  const oy = point[1] - pivot[1]
  return [ox * cos - oy * sin + pivot[0], ox * sin + oy * cos + pivot[1]]
}

/**
 * Extension interface for future hierarchical Forward Kinematics (FK) solver.
 * Not implemented in v0.1 — parts currently compose explicit transforms or helper chains.
 */
export interface IFkHierarchySolver {
  readonly kind: 'fk'
  solveWorldTransforms(
    rig: RigDefinition,
    localTransforms: Record<string, PartTransform>,
  ): Record<string, ResolvedTransform>
}

/**
 * Extension interface for future Inverse Kinematics (IK) solver (e.g. 2-bone limb IK).
 * Not implemented in v0.1.
 */
export interface IIkSolver {
  readonly kind: 'ik'
  solveTarget(
    rig: RigDefinition,
    chainPartIds: string[],
    targetPoint: Vec2,
  ): Record<string, PartTransform>
}

/**
 * Extension interface for future cage / bone-weighted mesh deformation.
 * Not implemented in v0.1.
 */
export interface IMeshDeformer {
  readonly kind: 'mesh'
  deformVertices(
    vertices: Vec2[],
    weights: number[][],
    boneTransforms: Record<string, ResolvedTransform>,
  ): Vec2[]
}
