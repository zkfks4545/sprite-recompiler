import { normalizeHex } from '../core/color.ts'
import { computeLayerBounds, computeLayerCentroid } from '../core/pixel-grid.ts'
import type {
  CompiledFrame,
  CompiledSpriteBundle,
  DecompiledSprite,
  PixelLayer,
  RigDefinition,
  ValidationCheckResult,
  ValidationReport,
} from '../core/types.ts'
import { SCHEMA_VERSION } from '../core/types.ts'

export interface ConnectedComponent {
  size: number
  minX: number
  minY: number
  maxX: number
  maxY: number
  samplePixel: [number, number]
}

/** Extension interface for future joint-connection continuity validators. */
export interface IJointContinuityValidator {
  readonly id: string
  validateJoints(
    bundle: CompiledSpriteBundle,
    rig: RigDefinition,
    decompiled: DecompiledSprite,
  ): ValidationCheckResult[]
}

/** Extension interface for future foot-grounding / sliding validators. */
export interface IFootGroundingValidator {
  readonly id: string
  validateFootGrounding(
    bundle: CompiledSpriteBundle,
    rig: RigDefinition,
    decompiled: DecompiledSprite,
  ): ValidationCheckResult[]
}

export interface ValidateOptions {
  /** Expected connected-component count in rest pose (defaults to auto-computed from sourceLayer). */
  expectedComponents?: number
  /** Extra colors permitted beyond decompiled palette (e.g. glow/fill/shadow colors). */
  allowedExtraColors?: string[]
  /** Maximum centroid jump (in pixels) allowed across a loop wrap before warning. */
  maxLoopCentroidJump?: number
  /** Maximum bottom-edge drift (in pixels) relative to rest pose before warning (for grounded clips). */
  maxBaselineDrift?: number
  /** Optional custom joint continuity extension validators. */
  jointValidators?: IJointContinuityValidator[]
  /** Optional custom foot grounding extension validators. */
  footValidators?: IFootGroundingValidator[]
}

/** Counts 8-way connected opaque pixel clusters (BFS). */
export function findConnectedComponents(
  layer: PixelLayer,
  width: number,
  height: number,
): ConnectedComponent[] {
  const visited = new Uint8Array(width * height)
  const components: ConnectedComponent[] = []
  const queue = new Int32Array(width * height)

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const start = y * width + x
      if (visited[start] || !layer[start]) continue

      let head = 0
      let tail = 0
      queue[tail++] = start
      visited[start] = 1

      let size = 0
      let minX = x
      let maxX = x
      let minY = y
      let maxY = y

      while (head < tail) {
        const idx = queue[head++]
        const cx = idx % width
        const cy = Math.floor(idx / width)
        size++
        if (cx < minX) minX = cx
        if (cx > maxX) maxX = cx
        if (cy < minY) minY = cy
        if (cy > maxY) maxY = cy

        for (let oy = -1; oy <= 1; oy++) {
          const ny = cy + oy
          if (ny < 0 || ny >= height) continue
          for (let ox = -1; ox <= 1; ox++) {
            if (ox === 0 && oy === 0) continue
            const nx = cx + ox
            if (nx < 0 || nx >= width) continue
            const ni = ny * width + nx
            if (visited[ni] || !layer[ni]) continue
            visited[ni] = 1
            queue[tail++] = ni
          }
        }
      }

      components.push({
        size,
        minX,
        minY,
        maxX,
        maxY,
        samplePixel: [x, y],
      })
    }
  }

  components.sort((a, b) => a.size - b.size)
  return components
}

function layersEqual(a: PixelLayer, b: PixelLayer): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

function layerDiffRatio(a: PixelLayer, b: PixelLayer): number {
  let union = 0
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    if (a[i] || b[i]) {
      union++
      if (a[i] !== b[i]) diff++
    }
  }
  return union > 0 ? diff / union : 0
}

function checkFrameBorderTouch(frame: CompiledFrame): string[] {
  const edges: string[] = []
  const { width: w, height: h, layer } = frame
  for (let x = 0; x < w; x++) {
    if (layer[x]) { edges.push('top'); break }
  }
  for (let x = 0; x < w; x++) {
    if (layer[(h - 1) * w + x]) { edges.push('bottom'); break }
  }
  for (let y = 0; y < h; y++) {
    if (layer[y * w]) { edges.push('left'); break }
  }
  for (let y = 0; y < h; y++) {
    if (layer[y * w + (w - 1)]) { edges.push('right'); break }
  }
  return edges
}

/** Runs automated quality checks on a compiled sprite bundle, separating automated status from visual review. */
export function validateCompiledBundle(
  bundle: CompiledSpriteBundle,
  decompiled: DecompiledSprite,
  rig: RigDefinition,
  options?: ValidateOptions,
): ValidationReport {
  const checks: ValidationCheckResult[] = []

  const restComponents = findConnectedComponents(
    decompiled.sourceLayer,
    decompiled.width,
    decompiled.height,
  )
  const expectedComponents = options?.expectedComponents ?? restComponents.length

  // Build allowed color set (source palette + extendHidden outline + glow sparkle + solidColor overrides + extras).
  const allowedColors = new Set<string>()
  for (const c of decompiled.palette) allowedColors.add(normalizeHex(c).toLowerCase())
  for (const partId of decompiled.partOrder) {
    for (const c of decompiled.layers[partId]) {
      if (c) allowedColors.add(normalizeHex(c).toLowerCase())
    }
  }
  if (decompiled.extendHidden) {
    allowedColors.add(normalizeHex(decompiled.extendHidden.outline).toLowerCase())
  }
  if (rig.glow?.sparkleColor) {
    allowedColors.add(normalizeHex(rig.glow.sparkleColor).toLowerCase())
  }
  allowedColors.add('#fbe4ff')
  for (const extra of options?.allowedExtraColors ?? []) {
    allowedColors.add(normalizeHex(extra).toLowerCase())
  }

  // 1. Anchor sanity check
  const [ax, ay] = bundle.anchor
  const anchorInBounds = ax >= 0 && ax < bundle.frameWidth && ay >= 0 && ay < bundle.frameHeight
  checks.push({
    code: 'ANCHOR_BOUNDS',
    category: 'anchor',
    severity: anchorInBounds ? 'info' : 'error',
    passed: anchorInBounds,
    message: anchorInBounds
      ? `Anchor [${ax}, ${ay}] is within frame bounds (${bundle.frameWidth}x${bundle.frameHeight}).`
      : `Anchor [${ax}, ${ay}] is outside frame bounds (${bundle.frameWidth}x${bundle.frameHeight}).`,
    details: { anchor: bundle.anchor, frameWidth: bundle.frameWidth, frameHeight: bundle.frameHeight },
  })

  const maxLoopJump = options?.maxLoopCentroidJump ?? Math.max(6, Math.round(decompiled.width * 0.25))

  for (const clip of bundle.clips) {
    let prevFrame: CompiledFrame | null = null
    let clipFragErrors = 0
    let clipClippedFrames = 0

    for (const frame of clip.frames) {
      const bounds = computeLayerBounds(frame.layer, frame.width, frame.height)

      // 2. Transparency / empty frame check
      if (!bounds) {
        checks.push({
          code: 'EMPTY_FRAME',
          category: 'transparency',
          severity: 'error',
          passed: false,
          clipName: clip.name,
          frameIndex: frame.localIndex,
          message: `Clip "${clip.name}" frame ${frame.localIndex} is completely transparent.`,
        })
        continue
      }

      let transparentCount = 0
      for (const px of frame.layer) if (!px) transparentCount++
      if (transparentCount === 0) {
        checks.push({
          code: 'NO_TRANSPARENCY',
          category: 'transparency',
          severity: 'warn',
          passed: false,
          clipName: clip.name,
          frameIndex: frame.localIndex,
          message: `Clip "${clip.name}" frame ${frame.localIndex} has zero transparent pixels (opaque background risk).`,
        })
      }

      // 3. Frame clipping check (touching canvas borders)
      const touched = checkFrameBorderTouch(frame)
      if (touched.length > 0) {
        clipClippedFrames++
        checks.push({
          code: 'FRAME_BORDER_TOUCH',
          category: 'clipping',
          severity: 'warn',
          passed: false,
          clipName: clip.name,
          frameIndex: frame.localIndex,
          message: `Clip "${clip.name}" frame ${frame.localIndex} touches frame border (${touched.join(', ')}); increase padding if pixels are clipped.`,
          details: { edges: touched, bounds },
        })
      }

      // 4. Connected components / floating fragment check
      const comps = findConnectedComponents(frame.layer, frame.width, frame.height)
      const hasSparkle = rig.glow !== undefined && frame.layer.includes(rig.glow.sparkleColor ?? '#fbe4ff')
      if (comps.length > expectedComponents && !hasSparkle && !frame.hasVfx) {
        clipFragErrors++
        const smallest = comps[0]
        checks.push({
          code: 'DETACHED_FRAGMENT',
          category: 'fragmentation',
          severity: 'error',
          passed: false,
          clipName: clip.name,
          frameIndex: frame.localIndex,
          message: `Clip "${clip.name}" frame ${frame.localIndex} has ${comps.length} connected components (expected <= ${expectedComponents}); smallest cluster (${smallest.size}px) near [${smallest.samplePixel[0]}, ${smallest.samplePixel[1]}].`,
          details: {
            componentCount: comps.length,
            expectedComponents,
            smallestComponent: smallest,
          },
        })
      }

      // 5. Duplicate consecutive frame check
      if (prevFrame && layersEqual(prevFrame.layer, frame.layer)) {
        checks.push({
          code: 'DUPLICATE_CONSECUTIVE_FRAME',
          category: 'duplicate-frame',
          severity: 'warn',
          passed: false,
          clipName: clip.name,
          frameIndex: frame.localIndex,
          message: `Clip "${clip.name}" frame ${frame.localIndex} is pixel-identical to frame ${prevFrame.localIndex}.`,
        })
      }

      // 6. Palette / stray color check (skip brightened rgb(...) glow pixels and declared VFX colors)
      const frameVfxColors = new Set((frame.vfxColors ?? []).map((c) => normalizeHex(c).toLowerCase()))
      const strayColors: string[] = []
      for (const px of frame.layer) {
        if (!px || px.startsWith('rgb(')) continue
        const norm = normalizeHex(px).toLowerCase()
        if (!allowedColors.has(norm) && !frameVfxColors.has(norm) && !strayColors.includes(norm)) {
          strayColors.push(norm)
        }
      }
      if (strayColors.length > 0) {
        checks.push({
          code: 'UNEXPECTED_COLORS',
          category: 'palette',
          severity: 'warn',
          passed: false,
          clipName: clip.name,
          frameIndex: frame.localIndex,
          message: `Clip "${clip.name}" frame ${frame.localIndex} contains ${strayColors.length} color(s) outside the source/fill palette.`,
          details: { strayColors: strayColors.slice(0, 12) },
        })
      }

      prevFrame = frame
    }

    if (clipFragErrors === 0) {
      checks.push({
        code: 'FRAGMENTATION_OK',
        category: 'fragmentation',
        severity: 'info',
        passed: true,
        clipName: clip.name,
        message: `Clip "${clip.name}" passed connected-component integrity across ${clip.frames.length} frame(s) (baseline <= ${expectedComponents}).`,
      })
    }

    if (clipClippedFrames === 0) {
      checks.push({
        code: 'CLIPPING_OK',
        category: 'clipping',
        severity: 'info',
        passed: true,
        clipName: clip.name,
        message: `Clip "${clip.name}" has no frame-border clipping across ${clip.frames.length} frame(s).`,
      })
    }

    // 7. Loop continuity check
    if (clip.loop && clip.frames.length >= 2) {
      const first = clip.frames[0]
      const last = clip.frames[clip.frames.length - 1]
      if (layersEqual(first.layer, last.layer)) {
        checks.push({
          code: 'LOOP_DUPLICATE_BOUNDARY',
          category: 'loop-continuity',
          severity: 'warn',
          passed: false,
          clipName: clip.name,
          message: `Looping clip "${clip.name}" has identical first and last frames (may cause a double-hold hitch on wrap).`,
        })
      } else {
        const cFirst = computeLayerCentroid(first.layer, first.width, first.height)
        const cLast = computeLayerCentroid(last.layer, last.width, last.height)
        const jump =
          cFirst && cLast ? Math.hypot(cLast[0] - cFirst[0], cLast[1] - cFirst[1]) : 0
        const diffRatio = layerDiffRatio(first.layer, last.layer)
        const smooth = jump <= maxLoopJump
        checks.push({
          code: smooth ? 'LOOP_CONTINUITY_OK' : 'LOOP_CENTROID_JUMP',
          category: 'loop-continuity',
          severity: smooth ? 'info' : 'warn',
          passed: smooth,
          clipName: clip.name,
          message: smooth
            ? `Looping clip "${clip.name}" wrap centroid delta is ${jump.toFixed(2)}px (pixel diff ${(diffRatio * 100).toFixed(1)}%).`
            : `Looping clip "${clip.name}" has a large wrap jump (${jump.toFixed(2)}px > ${maxLoopJump}px).`,
          details: { centroidJumpPx: Number(jump.toFixed(2)), pixelDiffRatio: Number(diffRatio.toFixed(4)) },
        })
      }
    }
  }

  // 8. Optional extension validators (joint continuity & foot grounding)
  for (const jv of options?.jointValidators ?? []) {
    checks.push(...jv.validateJoints(bundle, rig, decompiled))
  }
  for (const fv of options?.footValidators ?? []) {
    checks.push(...fv.validateFootGrounding(bundle, rig, decompiled))
  }

  const errors = checks.filter((c) => !c.passed && c.severity === 'error').length
  const warnings = checks.filter((c) => !c.passed && c.severity === 'warn').length
  const passed = checks.filter((c) => c.passed).length
  const automatedStatus: ValidationReport['automatedStatus'] =
    errors > 0 ? 'fail' : warnings > 0 ? 'warn' : 'pass'

  return {
    schemaVersion: SCHEMA_VERSION,
    targetId: bundle.id,
    automatedStatus,
    visualReviewStatus: 'pending',
    visualReviewNotes: [
      'Automated checks verify structural integrity only. Visually inspect magnified frames (6x+) and 1x playback before marking visualReviewStatus as "approved".',
    ],
    summary: {
      totalChecks: checks.length,
      passed,
      warnings,
      errors,
    },
    checks,
  }
}
