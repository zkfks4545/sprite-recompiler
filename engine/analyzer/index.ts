import { rgbToHex } from '../core/color.ts'
import type { ImageAnalysisReport, Rect, RgbaImage } from '../core/types.ts'
import { estimateGridCandidates } from './grid-restorer.ts'

export {
  computeEdgeProfiles,
  estimateGridCandidates,
  findBestGridOffset,
  restorePixelGrid,
  restoredGridToSourceImage,
} from './grid-restorer.ts'
export type {
  EdgeProfiles,
  GridOffsetResult,
  GridRestoreOptions,
  RestoredGridResult,
} from './grid-restorer.ts'

export interface AnalyzeOptions {
  alphaThreshold?: number
  topPaletteLimit?: number
  edgeThreshold?: number
  maxGridCandidates?: number
}

/** Analyzes an RGBA image to determine structure, palette, pixel-art traits, and preprocessing strategy. */
export function analyzeImage(image: RgbaImage, options?: AnalyzeOptions): ImageAnalysisReport {
  const { width, height, data } = image
  const alphaThreshold = options?.alphaThreshold ?? 128
  const topPaletteLimit = options?.topPaletteLimit ?? 16
  const totalPixels = width * height

  let opaquePixels = 0
  let transparentPixels = 0
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1

  const colorFreq = new Map<string, number>()

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const a = data[i + 3]
      if (a < alphaThreshold) {
        transparentPixels++
        continue
      }
      opaquePixels++
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y

      const hex = rgbToHex(data[i], data[i + 1], data[i + 2])
      colorFreq.set(hex, (colorFreq.get(hex) ?? 0) + 1)
    }
  }

  const characterBounds: Rect | null =
    maxX >= minX && maxY >= minY
      ? { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }
      : null

  const sortedColors = Array.from(colorFreq.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const topPalette = sortedColors.slice(0, topPaletteLimit).map(([hex]) => hex)
  const uniqueColorCount = colorFreq.size
  const hasTransparency = transparentPixels > 0
  const opaqueRatio = totalPixels > 0 ? Number((opaquePixels / totalPixels).toFixed(4)) : 0

  // Measure horizontal exact-match continuity to distinguish native pixel grids, upscaled pixel art, and smooth art.
  let exactSameNeighbors = 0
  let opaqueNeighbors = 0
  for (let y = 0; y < height; y++) {
    for (let x = 1; x < width; x++) {
      const i = (y * width + x) * 4
      const p = i - 4
      if (data[i + 3] < alphaThreshold || data[p + 3] < alphaThreshold) continue
      opaqueNeighbors++
      if (data[i] === data[p] && data[i + 1] === data[p + 1] && data[i + 2] === data[p + 2]) {
        exactSameNeighbors++
      }
    }
  }
  const flatRunRatio = opaqueNeighbors > 0 ? exactSameNeighbors / opaqueNeighbors : 0

  const isSmallSprite = width <= 160 && height <= 160
  const gridCandidates =
    !isSmallSprite
      ? estimateGridCandidates(image, {
          minCellSize: 2,
          maxCellSize: Math.min(64, Math.floor(Math.min(width, height) / 8)),
          edgeThreshold: options?.edgeThreshold ?? 90,
          maxCandidates: options?.maxGridCandidates ?? 5,
        })
      : []

  const topCandidate = gridCandidates[0] ?? null
  const isUpscaledPixelArt =
    !isSmallSprite &&
    topCandidate !== null &&
    topCandidate.cellSize >= 2 &&
    (flatRunRatio >= 0.45 || uniqueColorCount <= 256 || topCandidate.normalizedScore >= Math.min(width, height) * 0.15)

  const isLikelyPixelArt =
    (isSmallSprite && uniqueColorCount <= 256) || isUpscaledPixelArt

  let recommendedStrategy: ImageAnalysisReport['recommendedStrategy']
  const notes: string[] = []

  if (!hasTransparency) {
    notes.push('No transparent background detected; background removal is recommended before decompilation.')
  }

  if (isSmallSprite && uniqueColorCount <= 256) {
    recommendedStrategy = 'direct-pixel-grid'
    notes.push(`Native pixel-grid dimensions (${width}x${height}, ${uniqueColorCount} unique colors); direct grid import is suitable.`)
  } else if (isUpscaledPixelArt && topCandidate) {
    recommendedStrategy = 'pixel-grid-restoration'
    notes.push(
      `Upscaled pixel-art pattern detected (top cellSize candidate: ${topCandidate.cellSize}px -> ~${topCandidate.estimatedCols}x${topCandidate.estimatedRows}). Visually compare top candidates before finalizing.`,
    )
  } else {
    recommendedStrategy = 'highres-rgba-passthrough'
    notes.push(
      `High-resolution non-grid image (${width}x${height}, ${uniqueColorCount} colors). Pixel grid restoration may lose fine details; high-res RGBA renderer is a future extension.`,
    )
  }

  return {
    width,
    height,
    totalPixels,
    opaquePixels,
    transparentPixels,
    hasTransparency,
    opaqueRatio,
    characterBounds,
    uniqueColorCount,
    topPalette,
    isLikelyPixelArt,
    isUpscaledPixelArt,
    estimatedCellSize: isUpscaledPixelArt && topCandidate ? topCandidate.cellSize : null,
    gridCandidates,
    recommendedStrategy,
    notes,
  }
}
