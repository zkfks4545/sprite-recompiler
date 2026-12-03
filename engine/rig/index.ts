import type {
  DecompiledSprite,
  MotionFrame,
  Padding,
  PartTransform,
  RigConnection,
  RigDefinition,
  RigPartSpec,
  Vec2,
} from '../core/types.ts'
import { SCHEMA_VERSION } from '../core/types.ts'
import { composeTransforms, type ResolvedTransform } from './constraints.ts'

export {
  applyTransformConstraints,
  composeTransforms,
  rotatePoint2D,
} from './constraints.ts'
export type {
  IFkHierarchySolver,
  IIkSolver,
  IMeshDeformer,
  ResolvedTransform,
} from './constraints.ts'

export interface RigValidationIssue {
  code: string
  message: string
}

export class RigBuilder {
  private readonly def: RigDefinition

  constructor(id: string, archetype: RigDefinition['archetype'] = 'custom', label?: string) {
    this.def = {
      schemaVersion: SCHEMA_VERSION,
      id,
      label: label ?? id,
      archetype,
      layerOrder: [],
      parts: {},
      connections: [],
    }
  }

  setAnchor(anchor: Vec2): this {
    this.def.anchor = [anchor[0], anchor[1]]
    return this
  }

  addPart(spec: RigPartSpec): this {
    if (!this.def.layerOrder.includes(spec.id)) {
      this.def.layerOrder.push(spec.id)
    }
    this.def.parts[spec.id] = {
      ...spec,
      pivot: [spec.pivot[0], spec.pivot[1]],
    }
    return this
  }

  setLayerOrder(order: string[]): this {
    this.def.layerOrder = [...order]
    return this
  }

  connect(connection: RigConnection): this {
    if (!this.def.connections) this.def.connections = []
    this.def.connections.push({
      ...connection,
      joint: [connection.joint[0], connection.joint[1]],
    })
    return this
  }

  setShearLegs(config: NonNullable<RigDefinition['shearLegs']>): this {
    this.def.shearLegs = { ...config }
    return this
  }

  setStrideHide(config: NonNullable<RigDefinition['strideHide']>): this {
    this.def.strideHide = { ...config }
    return this
  }

  addAttachment(name: string, part: string, point: Vec2): this {
    if (!this.def.attachments) this.def.attachments = {}
    this.def.attachments[name] = { part, point: [point[0], point[1]] }
    return this
  }

  setGlow(config: NonNullable<RigDefinition['glow']>): this {
    this.def.glow = {
      ...config,
      colors: [...config.colors],
      center: [config.center[0], config.center[1]],
    }
    return this
  }

  build(): RigDefinition {
    const issues = validateRigDefinition(this.def)
    if (issues.length > 0) {
      throw new Error(`Invalid RigDefinition "${this.def.id}": ${issues.map((i) => i.message).join('; ')}`)
    }
    return structuredClone(this.def)
  }
}

export function validateRigDefinition(
  rig: RigDefinition,
  decompiled?: DecompiledSprite,
): RigValidationIssue[] {
  const issues: RigValidationIssue[] = []
  if (!rig.id) issues.push({ code: 'RIG_NO_ID', message: 'Rig id is required' })
  if (!Array.isArray(rig.layerOrder) || rig.layerOrder.length === 0) {
    issues.push({ code: 'RIG_EMPTY_ORDER', message: 'Rig layerOrder must contain at least one part' })
  }

  const partIds = new Set(Object.keys(rig.parts ?? {}))
  for (const id of rig.layerOrder ?? []) {
    if (!partIds.has(id)) {
      issues.push({ code: 'RIG_MISSING_PART_SPEC', message: `Part "${id}" in layerOrder is missing from rig.parts` })
    }
    if (decompiled && !decompiled.layers[id]) {
      issues.push({
        code: 'RIG_MISSING_LAYER',
        message: `Part "${id}" in rig.layerOrder does not exist in decompiled sprite "${decompiled.sourceId}"`,
      })
    }
  }

  for (const [id, spec] of Object.entries(rig.parts ?? {})) {
    if (!Array.isArray(spec.pivot) || spec.pivot.length !== 2) {
      issues.push({ code: 'RIG_INVALID_PIVOT', message: `Part "${id}" must define a [x, y] pivot` })
    }
    if (spec.parentId && !partIds.has(spec.parentId)) {
      issues.push({ code: 'RIG_INVALID_PARENT', message: `Part "${id}" references unknown parentId "${spec.parentId}"` })
    }
  }

  for (const conn of rig.connections ?? []) {
    if (!partIds.has(conn.fromPart) || !partIds.has(conn.toPart)) {
      issues.push({
        code: 'RIG_INVALID_CONNECTION',
        message: `Connection (${conn.fromPart} -> ${conn.toPart}) references unknown part`,
      })
    }
  }

  if (rig.shearLegs) {
    if (!partIds.has(rig.shearLegs.front) || !partIds.has(rig.shearLegs.back)) {
      issues.push({
        code: 'RIG_INVALID_SHEAR_LEGS',
        message: `shearLegs references unknown part (${rig.shearLegs.front}, ${rig.shearLegs.back})`,
      })
    }
    if (rig.shearLegs.footRow <= rig.shearLegs.hipRow) {
      issues.push({
        code: 'RIG_INVALID_SHEAR_ROWS',
        message: `shearLegs.footRow (${rig.shearLegs.footRow}) must be greater than hipRow (${rig.shearLegs.hipRow})`,
      })
    }
  }

  return issues
}

/** Collects part IDs belonging to a named semantic group on the rig (e.g. "upper", "limbs"). */
export function getRigGroupParts(rig: RigDefinition, groupName: string): string[] {
  return rig.layerOrder.filter((id) => rig.parts[id]?.groups?.includes(groupName))
}

/**
 * Resolves a MotionFrame's part transforms against a RigDefinition, expanding `@groupName`
 * semantic targets into individual part transforms before merging base transforms & constraints.
 */
export function resolveFramePartTransforms(
  rig: RigDefinition,
  frame: MotionFrame,
): Record<string, ResolvedTransform> {
  const expanded: Record<string, PartTransform> = {}

  // Expand group targets first (`@groupName`), so explicit part keys override group defaults.
  for (const [key, transform] of Object.entries(frame.parts)) {
    if (!key.startsWith('@')) continue
    const groupName = key.slice(1)
    const members = getRigGroupParts(rig, groupName)
    for (const partId of members) {
      const prev = expanded[partId] ?? {}
      expanded[partId] = {
        ...prev,
        dx: (prev.dx ?? 0) + (transform.dx ?? 0),
        dy: (prev.dy ?? 0) + (transform.dy ?? 0),
        rot: (prev.rot ?? 0) + (transform.rot ?? 0),
        sx: (prev.sx ?? 1) * (transform.sx ?? 1),
        sy: (prev.sy ?? 1) * (transform.sy ?? 1),
        solidColor: transform.solidColor ?? prev.solidColor,
        visible: transform.visible ?? prev.visible,
      }
    }
  }

  // Apply explicit part overrides.
  for (const [key, transform] of Object.entries(frame.parts)) {
    if (key.startsWith('@')) continue
    const prev = expanded[key]
    if (!prev) {
      expanded[key] = transform
    } else {
      expanded[key] = {
        dx: transform.dx !== undefined ? transform.dx : prev.dx,
        dy: transform.dy !== undefined ? transform.dy : prev.dy,
        rot: transform.rot !== undefined ? transform.rot : prev.rot,
        sx: transform.sx !== undefined ? transform.sx : prev.sx,
        sy: transform.sy !== undefined ? transform.sy : prev.sy,
        solidColor: transform.solidColor ?? prev.solidColor,
        visible: transform.visible ?? prev.visible,
      }
    }
  }

  const resolved: Record<string, ResolvedTransform> = {}
  for (const id of rig.layerOrder) {
    const spec = rig.parts[id]
    resolved[id] = composeTransforms(spec?.baseTransform, expanded[id], spec?.constraints)
  }
  return resolved
}

/** Transforms a source-space point attached to a part into padded frame coordinates. */
export function transformRigPoint(
  rig: RigDefinition,
  partId: string,
  point: Vec2,
  frame: MotionFrame,
  padding: Padding,
): Vec2 {
  const spec = rig.parts[partId]
  if (!spec) throw new Error(`Unknown part "${partId}" in rig "${rig.id}"`)
  const resolved = resolveFramePartTransforms(rig, frame)[partId]
  const [px, py] = spec.pivot
  const ox = (point[0] - px) * resolved.sx
  const oy = (point[1] - py) * resolved.sy
  const rad = (resolved.rot * Math.PI) / 180
  const x = ox * Math.cos(rad) - oy * Math.sin(rad) + px + resolved.dx
  const y = ox * Math.sin(rad) + oy * Math.cos(rad) + py + resolved.dy
  return [Math.round(x) + padding.left, Math.round(y) + padding.top]
}

export function resolveDefaultAnchor(
  rig: RigDefinition,
  sourceWidth: number,
  sourceHeight: number,
  padding: Padding,
): Vec2 {
  if (rig.anchor) {
    return [rig.anchor[0] + padding.left, rig.anchor[1] + padding.top]
  }
  return [Math.floor(sourceWidth / 2) + padding.left, sourceHeight - 1 + padding.top]
}
