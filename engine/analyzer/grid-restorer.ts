import { manhattanRgb, rgbToHex } from '../core/color.ts'
import { PALETTE_CHARS } from '../core/pixel-grid.ts'
import type { GridCandidate, RgbaImage, SourceImageData } from '../core/types.ts'
import { SCHEMA_VERSION } from '../core/types.ts'

export interface EdgeProfiles {
  col: Float64Array
  row: Float64Array
}

export interface GridOffsetResult {
  offsetX: number
  offsetY: number
  scoreX: number
  scoreY: number
  score: number
  normalizedScore: number
}

export interface GridRestoreOptions {
  cellSize: number
  offsetX?: number
  offsetY?: number
  mergeDistance?: number
  edgeThreshold?: number
  alphaThreshold?: number
  trimMargin?: number
}

export interface RestoredGridResult {
  width: number
  height: number
  palette: string[]
  rows: string[]
  cellSize: number
  offsetX: number
  offsetY: number
  mergeDistance: number
}

/** Computes horizontal and vertical color-jump histograms across an RGBA image. */
export function computeEdgeProfiles(image: RgbaImage, threshold = 90): EdgeProfiles {
  const { width: w, height: h, data: d } = image
  const diff = (i: number, j: number) =>
    Math.abs(d[i] - d[j]) +
    Math.abs(d[i + 1] - d[j + 1]) +
    Math.abs(d[i + 2] - d[j + 2]) +
    Math.abs(d[i + 3] - d[j + 3])

  const col = new Float64Array(w)
  const row = new Float64Array(h)

  for (let y = 0; y < h; y++) {
    for (let x = 1; x < w; x++) {
      const i = (y * w + x) * 4
      if (diff(i, i - 4) > threshold) col[x]++
    }
  }
  for (let y = 1; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      if (diff(i, i - w * 4) > threshold) row[y]++
    }
  }

  return { col, row }
}

function fitAxisOffset(
  edge: Float64Array,
  length: number,
  cellSize: number,
  step = 0.25,
): { offset: number; score: number; lines: number } {
  let bestScore = -1
  let bestOffset = 0
  let bestLines = 1

  for (let off = 0; off < cellSize; off += step) {
    let score = 0
    let lines = 0
    for (let k = off; k < length; k += cellSize) {
      const r = Math.round(k)
      score += (edge[r] ?? 0) + 0.5 * ((edge[r - 1] ?? 0) + (edge[r + 1] ?? 0))
      lines++
    }
    if (score > bestScore) {
      bestScore = score
      bestOffset = off
      bestLines = Math.max(1, lines)
    }
  }

  return { offset: Number(bestOffset.toFixed(4)), score: bestScore, lines: bestLines }
}

/** Finds the best grid phase (offsetX, offsetY) for a given candidate cell size. */
export function findBestGridOffset(
  image: RgbaImage,
  cellSize: number,
  threshold = 90,
  step = 0.25,
  precomputed?: EdgeProfiles,
): GridOffsetResult {
  if (cellSize <= 0) throw new Error(`cellSize must be > 0, got ${cellSize}`)
  const { col, row } = precomputed ?? computeEdgeProfiles(image, threshold)
  const xFit = fitAxisOffset(col, image.width, cellSize, step)
  const yFit = fitAxisOffset(row, image.height, cellSize, step)
  const score = xFit.score + yFit.score
  const normalizedScore = xFit.score / xFit.lines + yFit.score / yFit.lines
  return {
    offsetX: xFit.offset,
    offsetY: yFit.offset,
    scoreX: xFit.score,
    scoreY: yFit.score,
    score,
    normalizedScore,
  }
}

/**
 * Estimates likely upscaled pixel-art cell sizes using color run-length peaks and
 * normalized edge-grid alignment scores.
 */
export function estimateGridCandidates(
  image: RgbaImage,
  options?: {
    minCellSize?: number
    maxCellSize?: number
    edgeThreshold?: number
    maxCandidates?: number
  },
): GridCandidate[] {
  const minCell = Math.max(2, options?.minCellSize ?? 2)
  const maxCell = Math.min(
    Math.floor(Math.min(image.width, image.height) / 6),
    options?.maxCellSize ?? 64,
  )
  if (maxCell < minCell) return []

  const edgeThreshold = options?.edgeThreshold ?? 90
  const profiles = computeEdgeProfiles(image, edgeThreshold)

  // Measure horizontal run-length frequencies to highlight repeating pixel block sizes.
  const runCounts = new Map<number, number>()
  const { width: w, height: h, data: d } = image
  const sampleStepY = Math.max(1, Math.floor(h / 120))
  for (let y = 0; y < h; y += sampleStepY) {
    let run = 1
    for (let x = 1; x < w; x++) {
      const i = (y * w + x) * 4
      const prev = i - 4
      const same =
        Math.abs(d[i] - d[prev]) +
        Math.abs(d[i + 1] - d[prev + 1]) +
        Math.abs(d[i + 2] - d[prev + 2]) +
        Math.abs(d[i + 3] - d[prev + 3]) <= 40
      if (same) {
        run++
      } else {
        if (run >= minCell && run <= maxCell) {
          runCounts.set(run, (runCounts.get(run) ?? 0) + 1)
        }
        run = 1
      }
    }
  }

  const totalEdges =
    profiles.col.reduce((a, b) => a + b, 0) + profiles.row.reduce((a, b) => a + b, 0)
  if (totalEdges === 0) return []

  const candidates: GridCandidate[] = []
  for (let p = minCell; p <= maxCell; p++) {
    const fit = findBestGridOffset(image, p, edgeThreshold, 0.5, profiles)
    // Combine normalized alignment density with run-length support.
    const runBonus = (runCounts.get(p) ?? 0) * 0.15
    candidates.push({
      cellSize: p,
      offsetX: fit.offsetX,
      offsetY: fit.offsetY,
      score: Number(fit.score.toFixed(2)),
      normalizedScore: Number((fit.normalizedScore + runBonus).toFixed(2)),
      estimatedCols: Math.round(image.width / p),
      estimatedRows: Math.round(image.height / p),
    })
  }

  candidates.sort((a, b) => b.normalizedScore - a.normalizedScore || a.cellSize - b.cellSize)
  return candidates.slice(0, options?.maxCandidates ?? 5)
}

/**
 * Restores an upscaled pixel-art RGBA image back to a clean indexed palette + character grid
 * by sampling the inner 40% core of each cell and merging nearby RGB colors.
 */
export function restorePixelGrid(
  image: RgbaImage,
  options: GridRestoreOptions,
): RestoredGridResult {
  const { width: w, height: h, data: d } = image
  const p = options.cellSize
  if (p <= 0) throw new Error(`cellSize must be > 0, got ${p}`)

  const edgeThreshold = options.edgeThreshold ?? 90
  const alphaThreshold = options.alphaThreshold ?? 128
  const mergeDist = options.mergeDistance ?? 30
  const trimMargin = options.trimMargin ?? 1

  let ox = options.offsetX
  let oy = options.offsetY
  if (ox === undefined || oy === undefined) {
    const fit = findBestGridOffset(image, p, edgeThreshold)
    ox = ox ?? fit.offsetX
    oy = oy ?? fit.offsetY
  }

  const cols = Math.ceil((w - ox) / p) + 1
  const rowsN = Math.ceil((h - oy) / p) + 1
  const grid: ([number, number, number] | null)[][] = []

  for (let r = 0; r < rowsN; r++) {
    const line: ([number, number, number] | null)[] = []
    for (let q = 0; q < cols; q++) {
      const x0 = ox + (q - 1) * p
      const y0 = oy + (r - 1) * p
      const counts = new Map<number, [number, number, number, number]>()
      let transparent = 0
      let total = 0

      // Sample center 40% of each cell to avoid edge bleeding/anti-aliasing.
      const yStart = Math.round(y0 + p * 0.3)
      const yEnd = y0 + p * 0.7
      const xStart = Math.round(x0 + p * 0.3)
      const xEnd = x0 + p * 0.7

      for (let yy = yStart; yy < yEnd; yy++) {
        for (let xx = xStart; xx < xEnd; xx++) {
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
          const i = (yy * w + xx) * 4
          total++
          if (d[i + 3] < alphaThreshold) {
            transparent++
            continue
          }
          const bucketKey = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4)
          let entry = counts.get(bucketKey)
          if (!entry) {
            entry = [0, 0, 0, 0]
            counts.set(bucketKey, entry)
          }
          entry[0]++
          entry[1] += d[i]
          entry[2] += d[i + 1]
          entry[3] += d[i + 2]
        }
      }

      let best: [number, number, number, number] | null = null
      for (const entry of counts.values()) {
        if (!best || entry[0] > best[0]) best = entry
      }
      if (!best || transparent > total / 2) {
        line.push(null)
        continue
      }
      line.push([
        Math.round(best[1] / best[0]),
        Math.round(best[2] / best[0]),
        Math.round(best[3] / best[0]),
      ])
    }
    grid.push(line)
  }

  // Trim empty border rows and columns while preserving the requested margin.
  const usedRow = (r: number) => grid[r].some(Boolean)
  const usedCol = (q: number) => grid.some((line) => Boolean(line[q]))

  let top = 0
  while (top < grid.length && !usedRow(top)) top++
  if (top === grid.length) {
    return {
      width: 0,
      height: 0,
      palette: [],
      rows: [],
      cellSize: p,
      offsetX: ox,
      offsetY: oy,
      mergeDistance: mergeDist,
    }
  }
  let bottom = grid.length - 1
  while (bottom > top && !usedRow(bottom)) bottom--
  let left = 0
  while (left < cols && !usedCol(left)) left++
  let right = cols - 1
  while (right > left && !usedCol(right)) right--

  top = Math.max(0, top - trimMargin)
  left = Math.max(0, left - trimMargin)
  bottom = Math.min(grid.length - 1, bottom + trimMargin)
  right = Math.min(cols - 1, right + trimMargin)

  const paletteRgb: [number, number, number][] = []
  const getPaletteIndex = (c: [number, number, number]): number => {
    let bestIndex = -1
    let bestDist = Infinity
    for (let i = 0; i < paletteRgb.length; i++) {
      const dd = manhattanRgb(paletteRgb[i], c)
      if (dd < bestDist) {
        bestDist = dd
        bestIndex = i
      }
    }
    if (bestDist <= mergeDist) return bestIndex
    if (paletteRgb.length >= PALETTE_CHARS.length) {
      return bestIndex >= 0 ? bestIndex : 0
    }
    paletteRgb.push(c)
    return paletteRgb.length - 1
  }

  const rows: string[] = []
  for (let r = top; r <= bottom; r++) {
    let s = ''
    for (let q = left; q <= right; q++) {
      const c = grid[r][q]
      s += c ? PALETTE_CHARS[getPaletteIndex(c)] : '.'
    }
    rows.push(s)
  }

  return {
    width: right - left + 1,
    height: bottom - top + 1,
    palette: paletteRgb.map(([r, g, b]) => rgbToHex(r, g, b)),
    rows,
    cellSize: p,
    offsetX: ox,
    offsetY: oy,
    mergeDistance: mergeDist,
  }
}

export function restoredGridToSourceImage(
  id: string,
  restored: RestoredGridResult,
  options?: { label?: string; facing?: SourceImageData['facing']; sourcePath?: string; repairOutline?: string },
): SourceImageData {
  return {
    schemaVersion: SCHEMA_VERSION,
    id,
    label: options?.label ?? id,
    width: restored.width,
    height: restored.height,
    format: 'indexed-grid',
    facing: options?.facing ?? 'left',
    sourcePath: options?.sourcePath,
    palette: restored.palette,
    rows: restored.rows,
    repairOutline: options?.repairOutline,
    gridRestoration: {
      cellSize: restored.cellSize,
      offsetX: restored.offsetX,
      offsetY: restored.offsetY,
      mergeDistance: restored.mergeDistance,
    },
  }
}
