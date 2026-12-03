import { manhattanRgb, parseColor, rgbToHex } from './color.ts'
import type { PixelLayer, Rect, RgbaImage } from './types.ts'

export const PALETTE_CHARS =
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@$%^&*()-_=+[]{};:,<>/?|~'

export function indexedGridToLayer(
  palette: string[],
  rows: string[],
  repairOutline?: string,
): { width: number; height: number; layer: PixelLayer } {
  const height = rows.length
  const width = height > 0 ? Math.max(...rows.map((r) => r.length)) : 0
  const px: PixelLayer = new Array(width * height).fill(null)

  for (let y = 0; y < height; y++) {
    const row = rows[y]
    const limit = Math.min(row.length, width)
    for (let x = 0; x < limit; x++) {
      const ch = row[x]
      if (ch === '.') continue
      const idx = PALETTE_CHARS.indexOf(ch)
      if (idx >= 0 && idx < palette.length) {
        px[y * width + x] = palette[idx]
      }
    }
  }

  if (!repairOutline) {
    return { width, height, layer: px }
  }

  return { width, height, layer: repairBrokenOutline(px, width, height, repairOutline) }
}

export function repairBrokenOutline(
  layer: PixelLayer,
  width: number,
  height: number,
  outlineColor: string,
): PixelLayer {
  const out = [...layer]
  const dirs: ReadonlyArray<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (layer[y * width + x]) continue
      const touches = dirs.some(([dx, dy]) => {
        const xx = x + dx
        const yy = y + dy
        if (xx < 0 || yy < 0 || xx >= width || yy >= height) return false
        const c = layer[yy * width + xx]
        return c !== null && c !== outlineColor
      })
      if (touches) out[y * width + x] = outlineColor
    }
  }
  return out
}

export function layerToRgbaImage(layer: PixelLayer, width: number, height: number, flipX = false): RgbaImage {
  const data = new Uint8Array(width * height * 4)
  const colorCache = new Map<string, [number, number, number, number]>()

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = layer[y * width + x]
      if (!c) continue
      let rgba = colorCache.get(c)
      if (!rgba) {
        rgba = parseColor(c)
        colorCache.set(c, rgba)
      }
      const dx = flipX ? width - 1 - x : x
      const idx = (y * width + dx) * 4
      data[idx] = rgba[0]
      data[idx + 1] = rgba[1]
      data[idx + 2] = rgba[2]
      data[idx + 3] = rgba[3]
    }
  }

  return { width, height, data }
}

export function rgbaImageToLayer(image: RgbaImage, alphaThreshold = 128): PixelLayer {
  const { width, height, data } = image
  const layer: PixelLayer = new Array(width * height).fill(null)
  for (let i = 0; i < width * height; i++) {
    const o = i * 4
    if (data[o + 3] < alphaThreshold) continue
    layer[i] = rgbToHex(data[o], data[o + 1], data[o + 2])
  }
  return layer
}

export function layerToIndexedGrid(
  layer: PixelLayer,
  width: number,
  height: number,
  mergeDistance = 0,
): { palette: string[]; rows: string[] } {
  const paletteRgb: [number, number, number][] = []

  const getIndex = (rgb: [number, number, number]): number => {
    let bestIdx = -1
    let bestDist = Infinity
    for (let i = 0; i < paletteRgb.length; i++) {
      const dist = manhattanRgb(paletteRgb[i], rgb)
      if (dist < bestDist) {
        bestDist = dist
        bestIdx = i
      }
    }
    if (bestDist <= mergeDistance) return bestIdx
    if (paletteRgb.length >= PALETTE_CHARS.length) {
      return bestIdx >= 0 ? bestIdx : 0
    }
    paletteRgb.push(rgb)
    return paletteRgb.length - 1
  }

  const rows: string[] = []
  for (let y = 0; y < height; y++) {
    let row = ''
    for (let x = 0; x < width; x++) {
      const c = layer[y * width + x]
      if (!c) {
        row += '.'
        continue
      }
      const [r, g, b] = parseColor(c)
      row += PALETTE_CHARS[getIndex([r, g, b])]
    }
    rows.push(row)
  }

  return {
    palette: paletteRgb.map(([r, g, b]) => rgbToHex(r, g, b)),
    rows,
  }
}

export function flipLayerX(layer: PixelLayer, width: number, height: number): PixelLayer {
  const out: PixelLayer = new Array(width * height).fill(null)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      out[y * width + (width - 1 - x)] = layer[y * width + x]
    }
  }
  return out
}

export function computeLayerBounds(layer: PixelLayer, width: number, height: number): Rect | null {
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!layer[y * width + x]) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  if (maxX < minX || maxY < minY) return null
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }
}

export function computeLayerCentroid(layer: PixelLayer, width: number, height: number): [number, number] | null {
  let sx = 0
  let sy = 0
  let count = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!layer[y * width + x]) continue
      sx += x
      sy += y
      count++
    }
  }
  if (count === 0) return null
  return [Number((sx / count).toFixed(2)), Number((sy / count).toFixed(2))]
}

export function scaleNearestRgba(image: RgbaImage, scale: number): RgbaImage {
  const s = Math.max(1, Math.round(scale))
  if (s === 1) return { width: image.width, height: image.height, data: new Uint8Array(image.data) }
  const outW = image.width * s
  const outH = image.height * s
  const out = new Uint8Array(outW * outH * 4)
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const si = (y * image.width + x) * 4
      const r = image.data[si]
      const g = image.data[si + 1]
      const b = image.data[si + 2]
      const a = image.data[si + 3]
      for (let dy = 0; dy < s; dy++) {
        for (let dx = 0; dx < s; dx++) {
          const di = ((y * s + dy) * outW + (x * s + dx)) * 4
          out[di] = r
          out[di + 1] = g
          out[di + 2] = b
          out[di + 3] = a
        }
      }
    }
  }
  return { width: outW, height: outH, data: out }
}

export function composeStripRgba(frames: RgbaImage[]): RgbaImage {
  if (frames.length === 0) {
    throw new Error('Cannot compose an empty frame list into a sprite sheet')
  }
  const fw = frames[0].width
  const fh = frames[0].height
  const width = fw * frames.length
  const height = fh
  const data = new Uint8Array(width * height * 4)
  for (let f = 0; f < frames.length; f++) {
    const src = frames[f]
    if (src.width !== fw || src.height !== fh) {
      throw new Error(`Frame ${f} dimensions (${src.width}x${src.height}) do not match expected ${fw}x${fh}`)
    }
    for (let y = 0; y < fh; y++) {
      const srcRowStart = y * fw * 4
      const dstRowStart = (y * width + f * fw) * 4
      data.set(src.data.subarray(srcRowStart, srcRowStart + fw * 4), dstRowStart)
    }
  }
  return { width, height, data }
}
