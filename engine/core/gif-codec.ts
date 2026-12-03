import { writeFileSync } from 'node:fs'
import type { RgbaImage } from './types.ts'

export interface GifFrameInput {
  image: RgbaImage
  delayMs: number
}

interface QuantizedPalette {
  colors: Uint8Array // length = tableSize * 3
  tableSize: number  // power of 2 in [2..256]
  colorTableBits: number // 0..7 where tableSize = 2^(bits+1)
  transparentIndex: number
  mapRgbaToIndex: (r: number, g: number, b: number, a: number) => number
}

function buildGlobalPalette(frames: GifFrameInput[]): QuantizedPalette {
  // Collect exact unique opaque RGB colors deterministically in appearance order.
  const exactMap = new Map<number, number>()
  const rgbList: [number, number, number][] = []

  for (const { image } of frames) {
    const d = image.data
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue
      const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]
      if (!exactMap.has(key)) {
        exactMap.set(key, rgbList.length)
        rgbList.push([d[i], d[i + 1], d[i + 2]])
      }
    }
  }

  // Reserve 1 slot for transparent index.
  if (rgbList.length <= 255) {
    const needed = Math.max(2, rgbList.length + 1)
    let bits = 0
    while ((1 << (bits + 1)) < needed && bits < 7) bits++
    const tableSize = 1 << (bits + 1)
    const transparentIndex = tableSize - 1
    const colors = new Uint8Array(tableSize * 3)
    for (let i = 0; i < rgbList.length; i++) {
      colors[i * 3] = rgbList[i][0]
      colors[i * 3 + 1] = rgbList[i][1]
      colors[i * 3 + 2] = rgbList[i][2]
    }
    return {
      colors,
      tableSize,
      colorTableBits: bits,
      transparentIndex,
      mapRgbaToIndex(r, g, b, a) {
        if (a < 128) return transparentIndex
        const key = (r << 16) | (g << 8) | b
        return exactMap.get(key) ?? 0
      },
    }
  }

  // Fallback deterministic 6x7x6 RGB cube (252 colors) + transparent at 255.
  const tableSize = 256
  const transparentIndex = 255
  const colors = new Uint8Array(tableSize * 3)
  let idx = 0
  for (let ri = 0; ri < 6; ri++) {
    for (let gi = 0; gi < 7; gi++) {
      for (let bi = 0; bi < 6; bi++) {
        colors[idx * 3] = Math.round((ri * 255) / 5)
        colors[idx * 3 + 1] = Math.round((gi * 255) / 6)
        colors[idx * 3 + 2] = Math.round((bi * 255) / 5)
        idx++
      }
    }
  }
  return {
    colors,
    tableSize,
    colorTableBits: 7,
    transparentIndex,
    mapRgbaToIndex(r, g, b, a) {
      if (a < 128) return transparentIndex
      const ri = Math.round((r * 5) / 255)
      const gi = Math.round((g * 6) / 255)
      const bi = Math.round((b * 5) / 255)
      return ri * 42 + gi * 6 + bi
    },
  }
}

function lzwEncode(indices: Uint8Array, minCodeSize: number): Uint8Array {
  const clearCode = 1 << minCodeSize
  const eoiCode = clearCode + 1

  const outBytes: number[] = []
  let bitBuffer = 0
  let bitCount = 0

  const emitCode = (code: number, width: number) => {
    bitBuffer |= code << bitCount
    bitCount += width
    while (bitCount >= 8) {
      outBytes.push(bitBuffer & 0xff)
      bitBuffer >>>= 8
      bitCount -= 8
    }
  }

  let codeSize = minCodeSize + 1
  let nextCode = eoiCode + 1
  let dict = new Map<number, number>()

  const resetDict = () => {
    dict = new Map<number, number>()
    codeSize = minCodeSize + 1
    nextCode = eoiCode + 1
  }

  emitCode(clearCode, codeSize)
  if (indices.length === 0) {
    emitCode(eoiCode, codeSize)
  } else {
    let prefix = indices[0]
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i]
      const pairKey = (prefix << 8) | k
      const existing = dict.get(pairKey)
      if (existing !== undefined) {
        prefix = existing
      } else {
        emitCode(prefix, codeSize)
        if (nextCode < 4096) {
          dict.set(pairKey, nextCode++)
          if (nextCode > (1 << codeSize) && codeSize < 12) {
            codeSize++
          }
        } else {
          emitCode(clearCode, codeSize)
          resetDict()
        }
        prefix = k
      }
    }
    emitCode(prefix, codeSize)
    emitCode(eoiCode, codeSize)
  }

  if (bitCount > 0) {
    outBytes.push(bitBuffer & 0xff)
  }

  // Pack into GIF sub-blocks (max 255 bytes each) + block terminator 0x00.
  const subBlocks: number[] = []
  let pos = 0
  while (pos < outBytes.length) {
    const chunkLen = Math.min(255, outBytes.length - pos)
    subBlocks.push(chunkLen)
    for (let i = 0; i < chunkLen; i++) subBlocks.push(outBytes[pos + i])
    pos += chunkLen
  }
  subBlocks.push(0x00)
  return new Uint8Array(subBlocks)
}

/** Encodes a sequence of RGBA frames into a deterministic animated GIF89a buffer. */
export function encodeAnimatedGif(frames: GifFrameInput[], loop = true): Uint8Array {
  if (frames.length === 0) throw new Error('Cannot encode an animated GIF with 0 frames')
  const width = frames[0].image.width
  const height = frames[0].image.height
  for (let i = 0; i < frames.length; i++) {
    if (frames[i].image.width !== width || frames[i].image.height !== height) {
      throw new Error(`GIF frame ${i} dimensions mismatch expected ${width}x${height}`)
    }
  }

  const palette = buildGlobalPalette(frames)
  const minCodeSize = Math.max(2, palette.colorTableBits + 1)
  const parts: Uint8Array[] = []

  const pushBytes = (bytes: number[]) => parts.push(new Uint8Array(bytes))

  // Header: GIF89a
  pushBytes([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])

  // Logical Screen Descriptor
  const packedGct = 0x80 | (7 << 4) | palette.colorTableBits
  pushBytes([
    width & 0xff, (width >>> 8) & 0xff,
    height & 0xff, (height >>> 8) & 0xff,
    packedGct,
    palette.transparentIndex,
    0,
  ])

  // Global Color Table
  parts.push(palette.colors)

  // NETSCAPE2.0 Application Extension for looping
  if (loop) {
    pushBytes([
      0x21, 0xff, 0x0b,
      0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30,
      0x03, 0x01, 0x00, 0x00, 0x00,
    ])
  }

  for (const frame of frames) {
    const delayCs = Math.max(1, Math.round(frame.delayMs / 10))
    // Graphics Control Extension: disposal=2 (restore to background), transparent color enabled
    pushBytes([
      0x21, 0xf9, 0x04,
      0x09, // disposal 2 (0b010 << 2) | transparency flag (0b1)
      delayCs & 0xff, (delayCs >>> 8) & 0xff,
      palette.transparentIndex,
      0x00,
    ])

    // Image Descriptor
    pushBytes([
      0x2c,
      0x00, 0x00, 0x00, 0x00,
      width & 0xff, (width >>> 8) & 0xff,
      height & 0xff, (height >>> 8) & 0xff,
      0x00, // no local color table, non-interlaced
    ])

    const indices = new Uint8Array(width * height)
    const d = frame.image.data
    for (let i = 0; i < width * height; i++) {
      const o = i * 4
      indices[i] = palette.mapRgbaToIndex(d[o], d[o + 1], d[o + 2], d[o + 3])
    }

    pushBytes([minCodeSize])
    parts.push(lzwEncode(indices, minCodeSize))
  }

  // Trailer
  pushBytes([0x3b])

  const totalLen = parts.reduce((sum, p) => sum + p.length, 0)
  const out = new Uint8Array(totalLen)
  let offset = 0
  for (const p of parts) {
    out.set(p, offset)
    offset += p.length
  }
  return out
}

export function writeGifFile(filePath: string, frames: GifFrameInput[], loop = true): void {
  writeFileSync(filePath, encodeAnimatedGif(frames, loop))
}
