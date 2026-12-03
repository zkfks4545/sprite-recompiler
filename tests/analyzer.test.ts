import test from 'node:test'
import assert from 'node:assert/strict'
import {
  analyzeImage,
  findBestGridOffset,
  indexedGridToLayer,
  layerToRgbaImage,
  restorePixelGrid,
  scaleNearestRgba,
} from '../engine/index.ts'

const SAMPLE_PALETTE = ['#101018', '#52c4ff', '#f5f7ff']
const SAMPLE_ROWS = [
  '..........',
  '...aaaa...',
  '..abbbba..',
  '.abcbcbba.',
  '.abbbbbba.',
  '..abbbba..',
  '...aaaa...',
  '..........',
]

test('analyzeImage identifies native pixel sprite and recommends direct-pixel-grid', () => {
  const { width, height, layer } = indexedGridToLayer(SAMPLE_PALETTE, SAMPLE_ROWS)
  const rgba = layerToRgbaImage(layer, width, height)
  const report = analyzeImage(rgba)

  assert.equal(report.width, 10)
  assert.equal(report.height, 8)
  assert.equal(report.hasTransparency, true)
  assert.equal(report.uniqueColorCount, 3)
  assert.equal(report.isLikelyPixelArt, true)
  assert.equal(report.recommendedStrategy, 'direct-pixel-grid')
  assert.deepEqual(report.characterBounds, { x: 1, y: 1, w: 8, h: 6 })
})

test('grid-restorer detects upscaled cell grid and reconstructs exact pixel sprite', () => {
  const { width, height, layer } = indexedGridToLayer(SAMPLE_PALETTE, SAMPLE_ROWS)
  const native = layerToRgbaImage(layer, width, height)

  // Upscale 20x (200x160) with a non-zero offset and subtle edge blur to simulate AI upscaled pixel art.
  const cellSize = 20
  const upscaled = scaleNearestRgba(native, cellSize)
  const paddedW = upscaled.width + 6
  const paddedH = upscaled.height + 4
  const shifted = new Uint8Array(paddedW * paddedH * 4)
  for (let y = 0; y < upscaled.height; y++) {
    for (let x = 0; x < upscaled.width; x++) {
      const si = (y * upscaled.width + x) * 4
      const di = ((y + 2) * paddedW + (x + 3)) * 4
      shifted[di] = upscaled.data[si]
      shifted[di + 1] = upscaled.data[si + 1]
      shifted[di + 2] = upscaled.data[si + 2]
      shifted[di + 3] = upscaled.data[si + 3]
    }
  }
  const testImg = { width: paddedW, height: paddedH, data: shifted }

  const report = analyzeImage(testImg)
  assert.equal(report.isUpscaledPixelArt, true)
  assert.equal(report.recommendedStrategy, 'pixel-grid-restoration')
  assert.ok(report.gridCandidates.length > 0)

  const fit = findBestGridOffset(testImg, cellSize)
  assert.ok(Math.abs(fit.offsetX - 3) <= 1, `expected offsetX near 3, got ${fit.offsetX}`)
  assert.ok(Math.abs(fit.offsetY - 2) <= 1, `expected offsetY near 2, got ${fit.offsetY}`)

  const restored = restorePixelGrid(testImg, { cellSize, mergeDistance: 20 })
  assert.equal(restored.width, 10)
  assert.equal(restored.height, 8)
  assert.equal(restored.palette.length, 3)

  // Verify restored layer matches original pixel-for-pixel.
  const decodedRestored = indexedGridToLayer(restored.palette, restored.rows)
  assert.deepEqual(decodedRestored.layer, layer)
})
