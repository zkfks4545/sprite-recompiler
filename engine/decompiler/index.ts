import { normalizeHex, rgbToHex } from '../core/color.ts'
import {
  computeLayerBounds,
  computeLayerCentroid,
  indexedGridToLayer,
  layerToRgbaImage,
  repairBrokenOutline,
  rgbaImageToLayer,
} from '../core/pixel-grid.ts'
import type {
  DecompiledSprite,
  ExtendHiddenConfig,
  FillOperation,
  PartDefinitionSet,
  PartMetadata,
  PixelLayer,
  RgbaImage,
  SourceImageData,
} from '../core/types.ts'
import { createRuleClassifier } from './rule-engine.ts'

export { createRuleClassifier, matchesPixel } from './rule-engine.ts'

export interface DecompileOptions {
  /** Explicit part layer order (back to front). Falls back to partDef.parts order. */
  partOrder?: string[]
  /** Optional raw RGBA image when source.format === 'rgba-png'. */
  sourceRgba?: RgbaImage
  /** Optional external color-coded mask image for pixel-to-part mapping. */
  maskImage?: RgbaImage
  /** Optional programmatic classifier callback (highest priority if provided). */
  classifier?: (x: number, y: number) => string
  /** Optional programmatic hidden-region fill hook (runs before extendHidden). */
  fillHook?: (layers: Record<string, PixelLayer>, owner: (string | null)[], width: number, height: number) => void
}

function resolveColorRef(colorRef: string, palette: string[]): string {
  if (colorRef.startsWith('palette:')) {
    const idx = Number(colorRef.slice('palette:'.length))
    if (!Number.isInteger(idx) || idx < 0 || idx >= palette.length) {
      throw new Error(`Invalid palette reference "${colorRef}" (palette size ${palette.length})`)
    }
    return palette[idx]
  }
  return colorRef
}

function applyFillOperations(
  ops: FillOperation[],
  layers: Record<string, PixelLayer>,
  owner: (string | null)[],
  width: number,
  height: number,
  palette: string[],
): void {
  for (const op of ops) {
    switch (op.type) {
      case 'fillRect': {
        const layer = layers[op.part]
        if (!layer) throw new Error(`fillRect targets unknown part "${op.part}"`)
        const color = resolveColorRef(op.color, palette)
        const onlyOver = op.onlyOver ? new Set(op.onlyOver) : null
        for (let y = Math.max(0, op.y0); y <= Math.min(height - 1, op.y1); y++) {
          for (let x = Math.max(0, op.x0); x <= Math.min(width - 1, op.x1); x++) {
            const i = y * width + x
            if (!op.overwrite && layer[i]) continue
            if (onlyOver && (!owner[i] || !onlyOver.has(owner[i]!))) continue
            layer[i] = color
          }
        }
        break
      }
      case 'paintPixels': {
        const layer = layers[op.part]
        if (!layer) throw new Error(`paintPixels targets unknown part "${op.part}"`)
        for (const p of op.pixels) {
          if (p.x < 0 || p.y < 0 || p.x >= width || p.y >= height) continue
          const i = p.y * width + p.x
          if (!op.overwrite && layer[i]) continue
          layer[i] = resolveColorRef(p.color, palette)
        }
        break
      }
      case 'copyPart': {
        const from = layers[op.fromPart]
        const to = layers[op.toPart]
        if (!from || !to) throw new Error(`copyPart references unknown part (${op.fromPart} -> ${op.toPart})`)
        for (let i = 0; i < owner.length; i++) {
          if (owner[i] === op.fromPart && (op.overwrite || !to[i])) {
            to[i] = from[i]
          }
        }
        break
      }
      case 'overlapRows': {
        const target = layers[op.targetPart]
        const source = layers[op.sourcePart]
        if (!target || !source) {
          throw new Error(`overlapRows references unknown part (${op.sourcePart} -> ${op.targetPart})`)
        }
        for (let y = Math.max(0, op.y0); y <= Math.min(height - 1, op.y1); y++) {
          for (let x = 0; x < width; x++) {
            const i = y * width + x
            if (owner[i] === op.sourcePart && (op.overwrite || !target[i])) {
              target[i] = source[i]
            }
          }
        }
        break
      }
      case 'fillFromNeighbor': {
        const layer = layers[op.part]
        if (!layer) throw new Error(`fillFromNeighbor targets unknown part "${op.part}"`)
        const onlyOver = op.onlyOver ? new Set(op.onlyOver) : null
        const maxStep = op.maxStep ?? 2
        const skipColor = op.skipColor ? resolveColorRef(op.skipColor, palette) : null
        const fallbackColor = op.fallbackColor ? resolveColorRef(op.fallbackColor, palette) : null
        const stepX = op.direction === 'left' ? -1 : op.direction === 'right' ? 1 : 0
        const stepY = op.direction === 'up' ? -1 : op.direction === 'down' ? 1 : 0

        for (let y = Math.max(0, op.y0); y <= Math.min(height - 1, op.y1); y++) {
          for (let x = Math.max(0, op.x0); x <= Math.min(width - 1, op.x1); x++) {
            const i = y * width + x
            if (layer[i]) continue
            if (onlyOver && (!owner[i] || !onlyOver.has(owner[i]!))) continue
            let sample: string | null = null
            for (let s = 1; s <= maxStep; s++) {
              const nx = x + stepX * s
              const ny = y + stepY * s
              if (nx < 0 || ny < 0 || nx >= width || ny >= height) break
              const candidate = layer[ny * width + nx]
              if (candidate) {
                sample = candidate
                break
              }
            }
            if (sample) {
              layer[i] = skipColor && sample === skipColor && fallbackColor ? fallbackColor : sample
            }
          }
        }
        break
      }
      case 'fillBehindOwner': {
        const layer = layers[op.part]
        if (!layer) throw new Error(`fillBehindOwner targets unknown part "${op.part}"`)
        const color = resolveColorRef(op.color, palette)
        for (let i = 0; i < owner.length; i++) {
          if (owner[i] === op.ownerPart && (op.overwrite || !layer[i])) {
            layer[i] = color
          }
        }
        break
      }
    }
  }
}

/**
 * Extends each part's layer into pixels covered by higher-rank (in-front) parts
 * using iterative 4-neighbor majority voting (excluding outline color).
 */
export function applyExtendHidden(
  layers: Record<string, PixelLayer>,
  owner: (string | null)[],
  partOrder: string[],
  width: number,
  height: number,
  config: ExtendHiddenConfig,
): void {
  const rank = new Map(partOrder.map((p, i) => [p, i]))
  const dirs: ReadonlyArray<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]

  for (const part of partOrder) {
    const layer = layers[part]
    const mine = rank.get(part)
    if (!layer || mine === undefined) continue

    for (let step = 0; step < config.depth; step++) {
      const additions: [number, string][] = []
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = y * width + x
          if (layer[i]) continue
          const over = owner[i]
          if (!over) continue
          const overRank = rank.get(over)
          if (overRank === undefined || overRank <= mine) continue

          const counts = new Map<string, number>()
          for (const [ox, oy] of dirs) {
            const xx = x + ox
            const yy = y + oy
            if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue
            const c = layer[yy * width + xx]
            if (c && c !== config.outline) {
              counts.set(c, (counts.get(c) ?? 0) + 1)
            }
          }

          let best: string | null = null
          let bestCount = 0
          for (const [c, k] of counts) {
            if (k > bestCount) {
              bestCount = k
              best = c
            }
          }
          if (best) additions.push([i, best])
        }
      }
      if (additions.length === 0) break
      for (const [i, c] of additions) layer[i] = c
    }
  }
}

/** Decompiles a source image into editable per-part layers, masks, bounds, and restored hidden regions. */
export function decompileSprite(
  source: SourceImageData,
  partDef: PartDefinitionSet,
  options?: DecompileOptions,
): DecompiledSprite {
  let width: number
  let height: number
  let sourceLayer: PixelLayer
  let palette: string[]

  if (source.format === 'indexed-grid') {
    if (!source.palette || !source.rows) {
      throw new Error(`SourceImage "${source.id}" with format "indexed-grid" must provide palette and rows`)
    }
    const decoded = indexedGridToLayer(source.palette, source.rows, source.repairOutline)
    width = decoded.width
    height = decoded.height
    sourceLayer = decoded.layer
    palette = [...source.palette]
  } else {
    if (!options?.sourceRgba) {
      throw new Error(`SourceImage "${source.id}" with format "rgba-png" requires options.sourceRgba`)
    }
    width = options.sourceRgba.width
    height = options.sourceRgba.height
    const raw = rgbaImageToLayer(options.sourceRgba)
    sourceLayer = source.repairOutline
      ? repairBrokenOutline(raw, width, height, source.repairOutline)
      : raw
    const unique = new Set<string>()
    for (const c of sourceLayer) if (c) unique.add(c)
    palette = Array.from(unique)
  }

  const partOrder = options?.partOrder ?? partDef.parts.map((p) => p.id)
  if (partOrder.length === 0) {
    throw new Error(`PartDefinitionSet for "${source.id}" must declare at least one part`)
  }
  const partSet = new Set(partOrder)
  const defaultPart = partDef.defaultPart ?? partOrder[partOrder.length - 1]
  if (!partSet.has(defaultPart)) {
    throw new Error(`defaultPart "${defaultPart}" is not present in partOrder`)
  }

  // Build classifier function from callback, external mask image, or declarative rules.
  let classify: (x: number, y: number) => string
  if (options?.classifier) {
    classify = options.classifier
  } else if (options?.maskImage && partDef.maskColorMap) {
    const mask = options.maskImage
    if (mask.width !== width || mask.height !== height) {
      throw new Error(
        `Mask dimensions (${mask.width}x${mask.height}) do not match source (${width}x${height})`,
      )
    }
    const normalizedMap = new Map<string, string>()
    for (const [hex, partId] of Object.entries(partDef.maskColorMap)) {
      normalizedMap.set(normalizeHex(hex).toLowerCase(), partId)
    }
    const fallbackRule = partDef.rules ? createRuleClassifier(partDef.rules, defaultPart) : null
    classify = (x, y) => {
      const i = (y * width + x) * 4
      if (mask.data[i + 3] >= 128) {
        const hex = rgbToHex(mask.data[i], mask.data[i + 1], mask.data[i + 2]).toLowerCase()
        const mapped = normalizedMap.get(hex)
        if (mapped) return mapped
      }
      return fallbackRule ? fallbackRule(x, y) : defaultPart
    }
  } else {
    classify = createRuleClassifier(partDef.rules ?? [], defaultPart)
  }

  const layers: Record<string, PixelLayer> = {}
  for (const id of partOrder) {
    layers[id] = new Array(width * height).fill(null)
  }
  const owner: (string | null)[] = new Array(width * height).fill(null)

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const color = sourceLayer[i]
      if (!color) continue
      const partId = classify(x, y)
      if (!partSet.has(partId)) {
        throw new Error(`Classifier returned unknown part "${partId}" at (${x}, ${y})`)
      }
      layers[partId][i] = color
      owner[i] = partId
    }
  }

  if (partDef.fillOperations && partDef.fillOperations.length > 0) {
    applyFillOperations(partDef.fillOperations, layers, owner, width, height, palette)
  }

  if (options?.fillHook) {
    options.fillHook(layers, owner, width, height)
  }

  let resolvedExtendHidden: ExtendHiddenConfig | undefined
  if (partDef.extendHidden) {
    resolvedExtendHidden = {
      depth: partDef.extendHidden.depth,
      outline: resolveColorRef(partDef.extendHidden.outline, palette),
    }
    applyExtendHidden(layers, owner, partOrder, width, height, resolvedExtendHidden)
  }

  const filled: Record<string, Uint8Array> = {}
  const labelMap = new Map(partDef.parts.map((p) => [p.id, p.label]))
  const parts: PartMetadata[] = []

  for (const id of partOrder) {
    const layer = layers[id]
    const mark = new Uint8Array(width * height)
    let pixelCount = 0
    let filledPixelCount = 0

    for (let i = 0; i < layer.length; i++) {
      if (!layer[i]) continue
      pixelCount++
      if (owner[i] !== id) {
        mark[i] = 1
        filledPixelCount++
      }
    }

    filled[id] = mark
    parts.push({
      id,
      label: labelMap.get(id) ?? id,
      bounds: computeLayerBounds(layer, width, height),
      centroid: computeLayerCentroid(layer, width, height),
      pixelCount,
      filledPixelCount,
    })
  }

  return {
    sourceId: source.id,
    width,
    height,
    palette,
    sourceLayer,
    partOrder: [...partOrder],
    layers,
    owner,
    filled,
    parts,
    extendHidden: resolvedExtendHidden,
  }
}

/** Renders each decompiled part into an independent RGBA image (same canvas size for alignment). */
export function buildPartRgbaImages(decompiled: DecompiledSprite): Record<string, RgbaImage> {
  const result: Record<string, RgbaImage> = {}
  for (const id of decompiled.partOrder) {
    result[id] = layerToRgbaImage(decompiled.layers[id], decompiled.width, decompiled.height)
  }
  return result
}
