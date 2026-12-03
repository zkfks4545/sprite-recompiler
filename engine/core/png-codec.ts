import { deflateSync, inflateSync } from 'node:zlib'
import { readFileSync, writeFileSync } from 'node:fs'
import type { RgbaImage } from './types.ts'

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, data.length, false)
  for (let i = 0; i < 4; i++) chunk[4 + i] = type.charCodeAt(i)
  chunk.set(data, 8)
  const crc = crc32(chunk.subarray(4, 8 + data.length))
  view.setUint32(8 + data.length, crc, false)
  return chunk
}

/** Encodes an RGBA image into a deterministic 8-bit RGBA PNG buffer. */
export function encodePng(image: RgbaImage): Uint8Array {
  const { width, height, data } = image
  if (data.length !== width * height * 4) {
    throw new Error(`Invalid RGBA buffer size: expected ${width * height * 4}, got ${data.length}`)
  }

  const ihdr = new Uint8Array(13)
  const ihdrView = new DataView(ihdr.buffer)
  ihdrView.setUint32(0, width, false)
  ihdrView.setUint32(4, height, false)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  ihdr[10] = 0 // compression
  ihdr[11] = 0 // filter
  ihdr[12] = 0 // interlace

  const stride = width * 4
  const raw = new Uint8Array(height * (1 + stride))
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + stride)
    raw[rowStart] = 0 // Filter: None
    raw.set(data.subarray(y * stride, (y + 1) * stride), rowStart + 1)
  }

  const compressed = deflateSync(raw, { level: 6 })
  const ihdrChunk = makeChunk('IHDR', ihdr)
  const idatChunk = makeChunk('IDAT', compressed)
  const iendChunk = makeChunk('IEND', new Uint8Array(0))

  const out = new Uint8Array(
    PNG_SIGNATURE.length + ihdrChunk.length + idatChunk.length + iendChunk.length,
  )
  let offset = 0
  out.set(PNG_SIGNATURE, offset); offset += PNG_SIGNATURE.length
  out.set(ihdrChunk, offset); offset += ihdrChunk.length
  out.set(idatChunk, offset); offset += idatChunk.length
  out.set(iendChunk, offset)
  return out
}

/** Decodes a standard non-interlaced PNG buffer (color types 0, 2, 3, 4, 6) into RGBA. */
export function decodePng(buffer: Uint8Array): RgbaImage {
  if (buffer.length < 24) throw new Error('PNG buffer too small')
  for (let i = 0; i < 8; i++) {
    if (buffer[i] !== PNG_SIGNATURE[i]) throw new Error('Invalid PNG signature')
  }

  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  let offset = 8
  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = 0
  let interlace = 0
  let palette: Uint8Array | null = null
  let trns: Uint8Array | null = null
  const idatParts: Uint8Array[] = []

  while (offset + 8 <= buffer.length) {
    const len = view.getUint32(offset, false)
    const type = String.fromCharCode(
      buffer[offset + 4],
      buffer[offset + 5],
      buffer[offset + 6],
      buffer[offset + 7],
    )
    const dataStart = offset + 8
    const dataEnd = dataStart + len
    if (dataEnd + 4 > buffer.length) throw new Error(`Truncated PNG chunk: ${type}`)
    const chunkData = buffer.subarray(dataStart, dataEnd)

    if (type === 'IHDR') {
      const iv = new DataView(chunkData.buffer, chunkData.byteOffset, chunkData.byteLength)
      width = iv.getUint32(0, false)
      height = iv.getUint32(4, false)
      bitDepth = chunkData[8]
      colorType = chunkData[9]
      interlace = chunkData[12]
      if (interlace !== 0) {
        throw new Error('Interlaced (Adam7) PNGs are not supported in v0.1 core codec')
      }
    } else if (type === 'PLTE') {
      palette = new Uint8Array(chunkData)
    } else if (type === 'tRNS') {
      trns = new Uint8Array(chunkData)
    } else if (type === 'IDAT') {
      idatParts.push(chunkData)
    } else if (type === 'IEND') {
      break
    }
    offset = dataEnd + 4
  }

  if (width <= 0 || height <= 0) throw new Error('Missing or invalid IHDR chunk')

  const totalIdatLen = idatParts.reduce((sum, p) => sum + p.length, 0)
  const compressed = new Uint8Array(totalIdatLen)
  let idatOffset = 0
  for (const part of idatParts) {
    compressed.set(part, idatOffset)
    idatOffset += part.length
  }

  const inflated = inflateSync(compressed)
  const channels =
    colorType === 0 ? 1 :
    colorType === 2 ? 3 :
    colorType === 3 ? 1 :
    colorType === 4 ? 2 :
    colorType === 6 ? 4 : -1

  if (channels === -1) throw new Error(`Unsupported PNG colorType: ${colorType}`)
  if (bitDepth !== 8 && !(colorType === 3 && (bitDepth === 1 || bitDepth === 2 || bitDepth === 4))) {
    throw new Error(`Unsupported PNG bitDepth ${bitDepth} for colorType ${colorType}`)
  }

  const bitsPerPixel = channels * bitDepth
  const bpp = Math.max(1, Math.ceil(bitsPerPixel / 8))
  const scanlineBytes = Math.ceil((width * bitsPerPixel) / 8)
  const reconstructed = new Uint8Array(height * scanlineBytes)

  let inPos = 0
  for (let y = 0; y < height; y++) {
    const filter = inflated[inPos++]
    const rowOut = y * scanlineBytes
    const prevRowOut = (y - 1) * scanlineBytes
    for (let x = 0; x < scanlineBytes; x++) {
      const rawByte = inflated[inPos++]
      const a = x >= bpp ? reconstructed[rowOut + x - bpp] : 0
      const b = y > 0 ? reconstructed[prevRowOut + x] : 0
      const c = y > 0 && x >= bpp ? reconstructed[prevRowOut + x - bpp] : 0
      let val = rawByte
      if (filter === 1) val = (rawByte + a) & 0xff
      else if (filter === 2) val = (rawByte + b) & 0xff
      else if (filter === 3) val = (rawByte + ((a + b) >>> 1)) & 0xff
      else if (filter === 4) val = (rawByte + paethPredictor(a, b, c)) & 0xff
      else if (filter !== 0) throw new Error(`Unsupported PNG scanline filter: ${filter}`)
      reconstructed[rowOut + x] = val
    }
  }

  const rgba = new Uint8Array(width * height * 4)

  if (colorType === 6) {
    rgba.set(reconstructed.subarray(0, width * height * 4))
  } else if (colorType === 2) {
    const tr = trns && trns.length >= 6 ? trns[1] : -1
    const tg = trns && trns.length >= 6 ? trns[3] : -1
    const tb = trns && trns.length >= 6 ? trns[5] : -1
    for (let i = 0; i < width * height; i++) {
      const r = reconstructed[i * 3]
      const g = reconstructed[i * 3 + 1]
      const b = reconstructed[i * 3 + 2]
      const o = i * 4
      rgba[o] = r
      rgba[o + 1] = g
      rgba[o + 2] = b
      rgba[o + 3] = r === tr && g === tg && b === tb ? 0 : 255
    }
  } else if (colorType === 4) {
    for (let i = 0; i < width * height; i++) {
      const g = reconstructed[i * 2]
      const a = reconstructed[i * 2 + 1]
      const o = i * 4
      rgba[o] = g; rgba[o + 1] = g; rgba[o + 2] = g; rgba[o + 3] = a
    }
  } else if (colorType === 0) {
    const tGray = trns && trns.length >= 2 ? trns[1] : -1
    for (let i = 0; i < width * height; i++) {
      const g = reconstructed[i]
      const o = i * 4
      rgba[o] = g; rgba[o + 1] = g; rgba[o + 2] = g; rgba[o + 3] = g === tGray ? 0 : 255
    }
  } else if (colorType === 3) {
    if (!palette) throw new Error('Indexed PNG missing PLTE chunk')
    const mask = (1 << bitDepth) - 1
    for (let y = 0; y < height; y++) {
      const rowStart = y * scanlineBytes
      for (let x = 0; x < width; x++) {
        let idx: number
        if (bitDepth === 8) {
          idx = reconstructed[rowStart + x]
        } else {
          const pixelsPerByte = 8 / bitDepth
          const byte = reconstructed[rowStart + Math.floor(x / pixelsPerByte)]
          const shift = 8 - bitDepth * ((x % pixelsPerByte) + 1)
          idx = (byte >>> shift) & mask
        }
        const o = (y * width + x) * 4
        rgba[o] = palette[idx * 3] ?? 0
        rgba[o + 1] = palette[idx * 3 + 1] ?? 0
        rgba[o + 2] = palette[idx * 3 + 2] ?? 0
        rgba[o + 3] = trns && idx < trns.length ? trns[idx] : 255
      }
    }
  }

  return { width, height, data: rgba }
}

export function readPngFile(filePath: string): RgbaImage {
  return decodePng(new Uint8Array(readFileSync(filePath)))
}

export function writePngFile(filePath: string, image: RgbaImage): void {
  writeFileSync(filePath, encodePng(image))
}
