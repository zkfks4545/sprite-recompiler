import test from 'node:test'
import assert from 'node:assert/strict'
import { decodePng, encodeAnimatedGif, encodePng } from '../engine/index.ts'
import type { RgbaImage } from '../engine/index.ts'

test('PNG codec roundtrip preserves exact RGBA pixels and is deterministic', () => {
  const width = 4
  const height = 3
  const data = new Uint8Array(width * height * 4)
  // Pixel (0,0): transparent
  // Pixel (1,0): red opaque
  data.set([255, 20, 40, 255], 1 * 4)
  // Pixel (2,1): semi-transparent cyan
  data.set([0, 220, 255, 128], (1 * width + 2) * 4)
  // Pixel (3,2): dark outline
  data.set([20, 10, 30, 255], (2 * width + 3) * 4)

  const img: RgbaImage = { width, height, data }
  const pngA = encodePng(img)
  const pngB = encodePng(img)

  assert.deepEqual(pngA, pngB, 'PNG encoding must be deterministic')

  const decoded = decodePng(pngA)
  assert.equal(decoded.width, width)
  assert.equal(decoded.height, height)
  assert.deepEqual(decoded.data, data)
})

test('GIF89a codec produces valid deterministic animated GIF with transparency', () => {
  const mkFrame = (x: number): RgbaImage => {
    const data = new Uint8Array(6 * 6 * 4)
    data.set([240, 80, 90, 255], (2 * 6 + x) * 4)
    data.set([20, 20, 40, 255], (3 * 6 + x) * 4)
    return { width: 6, height: 6, data }
  }

  const frames = [
    { image: mkFrame(1), delayMs: 120 },
    { image: mkFrame(3), delayMs: 180 },
  ]

  const gifA = encodeAnimatedGif(frames, true)
  const gifB = encodeAnimatedGif(frames, true)

  assert.deepEqual(gifA, gifB, 'GIF encoding must be deterministic')
  assert.equal(String.fromCharCode(...gifA.subarray(0, 6)), 'GIF89a')
  assert.equal(gifA[gifA.length - 1], 0x3b, 'GIF must end with trailer byte 0x3B')
  assert.ok(gifA.length > 60)
})
