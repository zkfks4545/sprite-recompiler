import { brightenColor, dimColor } from '../core/color.ts'
import { layerToRgbaImage } from '../core/pixel-grid.ts'
import type {
  DecompiledSprite,
  FrameVfxOp,
  LegStridePose,
  PixelLayer,
  RenderConfig,
  RigDefinition,
  Vec2,
} from '../core/types.ts'
import { resolveFramePartTransforms, transformRigPoint } from '../rig/index.ts'
import type { ISpriteRenderer, RenderedFrameOutput, RenderFrameInput } from './interfaces.ts'

const DEFAULT_SPARKLE_OFFSETS: ReadonlyArray<Vec2> = [
  [0, -4],
  [0, 4],
  [-4, 0],
  [4, 0],
  [-3, -3],
  [3, 3],
]
const DEFAULT_SPARKLE_COLOR = '#fbe4ff'

/**
 * Deterministic pixel-art frame renderer.
 * Uses inverse-transform sampling (exact nearest-neighbor at rot=0, subpixel majority voting at rot!=0),
 * optional shear-leg stride rendering, glow brightening, and exposed-fill outline sealing.
 */
export class PixelRenderer implements ISpriteRenderer {
  readonly id = 'pixel' as const
  readonly implemented = true

  renderFrame(input: RenderFrameInput): RenderedFrameOutput {
    const { decompiled, rig, frame, config, highlightPart = null } = input
    const pad = config.padding
    const w = decompiled.width
    const h = decompiled.height
    const frameW = w + pad.left + pad.right
    const frameH = h + pad.top + pad.bottom
    const sub = Math.max(1, config.subpixelSamples ?? 4)
    const threshold = config.majorityThreshold ?? 0.3

    const out: PixelLayer = new Array(frameW * frameH).fill(null)
    const fromFill = new Uint8Array(frameW * frameH)
    const interior = frame.filledOutline
    const interiorColors: PixelLayer | undefined = interior ? new Array(frameW * frameH).fill(null) : undefined

    const transforms = resolveFramePartTransforms(rig, frame)

    // Render behind-character VFX (e.g. ground dust, back speed lines, trailing arcs).
    if (frame.vfx?.length) {
      this.drawFrameVfx(out, frame.vfx.filter((v) => v.layer === 'behind'), frameW, frameH, pad.left, pad.top)
    }

    for (const partId of rig.layerOrder) {
      const bright = !highlightPart || highlightPart === partId
      const customDraw = frame.customParts?.[partId]
      if (customDraw) {
        customDraw((sx, sy, color) => {
          const X = Math.round(sx) + pad.left
          const Y = Math.round(sy) + pad.top
          if (X < 0 || Y < 0 || X >= frameW || Y >= frameH) return
          out[Y * frameW + X] = bright ? color : dimColor(color)
          fromFill[Y * frameW + X] = 0
        })
        continue
      }

      const t = transforms[partId]
      if (!t.visible) continue

      const layer = decompiled.layers[partId]
      if (!layer) continue

      if (
        frame.stride &&
        rig.shearLegs &&
        (partId === rig.shearLegs.front || partId === rig.shearLegs.back)
      ) {
        const stride = partId === rig.shearLegs.front ? frame.stride.front : frame.stride.back
        this.drawStrideLeg(out, layer, stride, rig, decompiled, config, bright, fromFill)
        continue
      }

      const fillMark = decompiled.filled[partId]
      const hideFrom =
        frame.stride && rig.strideHide?.part === partId ? rig.strideHide.fromRow : Infinity
      const { dx, dy, rot, sx, sy, solidColor } = t
      const [px, py] = rig.parts[partId].pivot
      const rad = (-rot * Math.PI) / 180
      const cos = Math.cos(rad)
      const sin = Math.sin(rad)

      const sampleAt = (fx: number, fy: number): string | null => {
        const ox = fx - pad.left - dx - px
        const oy = fy - pad.top - dy - py
        const rx = ox * cos - oy * sin
        const ry = ox * sin + oy * cos
        const srcX = Math.round(rx / sx + px)
        const srcY = Math.round(ry / sy + py)
        if (srcX < 0 || srcY < 0 || srcX >= w || srcY >= h) return null
        if (srcY >= hideFrom) return null
        return layer[srcY * w + srcX]
      }

      const sourceIndexAt = (fx: number, fy: number): number => {
        const ox = fx - pad.left - dx - px
        const oy = fy - pad.top - dy - py
        const srcX = Math.round((ox * cos - oy * sin) / sx + px)
        const srcY = Math.round((ox * sin + oy * cos) / sy + py)
        return srcX >= 0 && srcY >= 0 && srcX < w && srcY < h ? srcY * w + srcX : -1
      }

      for (let Y = 0; Y < frameH; Y++) {
        for (let X = 0; X < frameW; X++) {
          let c: string | null
          if (rot === 0) {
            c = sampleAt(X, Y)
          } else {
            const counts = new Map<string, number>()
            let hits = 0
            for (let j = 0; j < sub; j++) {
              for (let i = 0; i < sub; i++) {
                const s = sampleAt(X + (i + 0.5) / sub - 0.5, Y + (j + 0.5) / sub - 0.5)
                if (!s) continue
                hits++
                counts.set(s, (counts.get(s) ?? 0) + 1)
              }
            }
            c = null
            if (hits >= sub * sub * threshold) {
              let best = 0
              for (const [color, count] of counts) {
                if (count > best) {
                  best = count
                  c = color
                }
              }
            }
          }

          if (!c) continue
          const rawColor = c
          if (solidColor) {
            c = solidColor
          } else if (
            rig.glow &&
            partId === rig.glow.part &&
            frame.glow &&
            rig.glow.colors.includes(c)
          ) {
            c = brightenColor(c, frame.glow * 0.55)
          }
          if (!bright) c = dimColor(c)

          const idx = Y * frameW + X
          const srcIdx = sourceIndexAt(X, Y)
          out[idx] = c
          fromFill[idx] = !solidColor && srcIdx >= 0 && fillMark?.[srcIdx] === 1 ? 1 : 0
          if (interiorColors) {
            const replacement =
              srcIdx >= 0 && interior?.colors.has(rawColor)
                ? interior.replacements[partId]?.[srcIdx]
                : null
            interiorColors[idx] = replacement ? (bright ? replacement : dimColor(replacement)) : null
          }
        }
      }
    }

    // Seal exposed edges of extended hidden-fill pixels with the configured outline color.
    if (decompiled.extendHidden) {
      const line = decompiled.extendHidden.outline
      const edge: number[] = []
      for (let Y = 0; Y < frameH; Y++) {
        for (let X = 0; X < frameW; X++) {
          const i = Y * frameW + X
          if (!fromFill[i] || !out[i]) continue
          const touchesEmpty =
            (X > 0 && !out[i - 1]) ||
            (X < frameW - 1 && !out[i + 1]) ||
            (Y > 0 && !out[i - frameW]) ||
            (Y < frameH - 1 && !out[i + frameW])
          if (touchesEmpty) {
            edge.push(i)
          } else if (interiorColors?.[i]) {
            out[i] = interiorColors[i]
          }
        }
      }
      for (const i of edge) out[i] = line
    }

    // Peak glow sparkle pixels.
    if (rig.glow && (frame.glow ?? 0) >= 1) {
      const [cx, cy] = transformRigPoint(rig, rig.glow.part, rig.glow.center, frame, pad)
      const sparkleColor = rig.glow.sparkleColor ?? DEFAULT_SPARKLE_COLOR
      const offsets = rig.glow.sparkleOffsets ?? DEFAULT_SPARKLE_OFFSETS
      for (const [ox, oy] of offsets) {
        const x = cx + ox
        const y = cy + oy
        if (x >= 0 && y >= 0 && x < frameW && y < frameH) {
          out[y * frameW + x] = sparkleColor
        }
      }
    }

    // Render foreground VFX (e.g. tapered crescent slash smears, impact bursts).
    if (frame.vfx?.length) {
      this.drawFrameVfx(out, frame.vfx.filter((v) => v.layer !== 'behind'), frameW, frameH, pad.left, pad.top)
    }

    const rgba = layerToRgbaImage(out, frameW, frameH, Boolean(config.flipX))
    return { width: frameW, height: frameH, layer: out, rgba }
  }

  private drawFrameVfx(
    out: PixelLayer,
    ops: FrameVfxOp[],
    frameW: number,
    frameH: number,
    padL: number,
    padT: number,
  ): void {
    const plot = (x: number, y: number, color: string) => {
      const ix = Math.round(x) + padL
      const iy = Math.round(y) + padT
      if (ix >= 0 && iy >= 0 && ix < frameW && iy < frameH) {
        out[iy * frameW + ix] = color
      }
    }

    const plotLine = (x0: number, y0: number, x1: number, y1: number, color: string) => {
      let ax = Math.round(x0), ay = Math.round(y0)
      const bx = Math.round(x1), by = Math.round(y1)
      const dx = Math.abs(bx - ax), dy = -Math.abs(by - ay)
      const sx = ax < bx ? 1 : -1, sy = ay < by ? 1 : -1
      let err = dx + dy
      for (;;) {
        plot(ax, ay, color)
        if (ax === bx && ay === by) break
        const e2 = 2 * err
        if (e2 >= dy) { err += dy; ax += sx }
        if (e2 <= dx) { err += dx; ay += sy }
      }
    }

    for (const op of ops) {
      if (op.type === 'slashArc') {
        // Rasterize tapered crescent smear arc into a local buffer so outline wraps cleanly.
        const vfxBuf: PixelLayer = new Array(frameW * frameH).fill(null)
        const setLocal = (x: number, y: number, color: string) => {
          const ix = Math.round(x) + padL
          const iy = Math.round(y) + padT
          if (ix >= 0 && iy >= 0 && ix < frameW && iy < frameH) {
            vfxBuf[iy * frameW + ix] = color
          }
        }
        const steps = Math.max(48, Math.round(Math.abs(op.endDeg - op.startDeg) * 1.5))
        for (let s = 0; s <= steps; s++) {
          const t = s / steps
          const deg = op.startDeg + (op.endDeg - op.startDeg) * t
          const rad = (deg * Math.PI) / 180
          const cos = Math.cos(rad)
          const sin = Math.sin(rad)
          // Tapered crescent profile: thin tail at startDeg, widest near leading edge, crisp tip at endDeg.
          const width = op.thickness * Math.sin(Math.PI * Math.pow(t, 0.72))
          const radialSteps = Math.max(1, Math.ceil(width * 2))
          for (let r = 0; r <= radialSteps; r++) {
            const rt = r / radialSteps
            const inset = rt * width
            const rx = Math.max(0, op.radiusX - inset)
            const ry = Math.max(0, op.radiusY - inset)
            const px = op.cx + cos * rx
            const py = op.cy + sin * ry
            const isLeadingHighlight = op.highlightColor && rt <= 0.34 && t >= 0.25
            setLocal(px, py, isLeadingHighlight ? op.highlightColor! : op.color)
          }
        }
        if (op.outlineColor) {
          const dirs: ReadonlyArray<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]]
          for (let y = 0; y < frameH; y++) {
            for (let x = 0; x < frameW; x++) {
              const i = y * frameW + x
              if (vfxBuf[i]) continue
              const touches = dirs.some(([dx, dy]) => {
                const nx = x + dx, ny = y + dy
                return nx >= 0 && ny >= 0 && nx < frameW && ny < frameH && vfxBuf[ny * frameW + nx] !== null
              })
              if (touches) out[i] = op.outlineColor
            }
          }
        }
        for (let i = 0; i < vfxBuf.length; i++) {
          if (vfxBuf[i]) out[i] = vfxBuf[i]
        }
      } else if (op.type === 'burst') {
        const rays = op.rays ?? 8
        for (let r = 0; r < rays; r++) {
          const rad = (r * 2 * Math.PI) / rays
          const len = r % 2 === 0 ? op.radius : Math.max(2, Math.round(op.radius * 0.6))
          plotLine(op.cx, op.cy, op.cx + Math.cos(rad) * len, op.cy + Math.sin(rad) * len, op.color)
        }
        if (op.coreColor) {
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (Math.abs(dx) + Math.abs(dy) <= 1) plot(op.cx + dx, op.cy + dy, op.coreColor)
            }
          }
        }
      } else if (op.type === 'speedLines') {
        for (const l of op.lines) {
          plotLine(l.x0, l.y0, l.x1, l.y1, op.color)
        }
      }
    }
  }

  private drawStrideLeg(
    out: PixelLayer,
    layer: PixelLayer,
    stride: LegStridePose,
    rig: RigDefinition,
    decompiled: DecompiledSprite,
    config: RenderConfig,
    bright: boolean,
    fromFill: Uint8Array,
  ): void {
    const legs = rig.shearLegs!
    const w = decompiled.width
    const h = decompiled.height
    const pad = config.padding
    const frameW = w + pad.left + pad.right
    const frameH = h + pad.top + pad.bottom

    for (let sy = 0; sy < h; sy++) {
      const t = Math.max(0, Math.min(1, (sy - legs.hipRow) / (legs.footRow - legs.hipRow)))
      const hip = stride.foot * legs.hipFollow
      const dx = Math.round(hip + (stride.foot - hip) * t)
      const dy = sy >= legs.kneeRow ? -(stride.lift ?? 0) : 0

      for (let sx = 0; sx < w; sx++) {
        const c = layer[sy * w + sx]
        if (!c) continue
        const X = sx + dx + pad.left
        const Y = sy + dy + pad.top
        if (X < 0 || Y < 0 || X >= frameW || Y >= frameH) continue
        out[Y * frameW + X] = bright ? c : dimColor(c)
        fromFill[Y * frameW + X] = 0
      }
    }
  }
}
