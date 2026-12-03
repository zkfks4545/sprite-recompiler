import test from 'node:test'
import assert from 'node:assert/strict'
import {
  decompileSprite,
  SCHEMA_VERSION,
} from '../engine/index.ts'
import type { PartDefinitionSet, RgbaImage, SourceImageData } from '../engine/index.ts'

const SOURCE: SourceImageData = {
  schemaVersion: SCHEMA_VERSION,
  id: 'mini-bot',
  width: 8,
  height: 8,
  format: 'indexed-grid',
  palette: ['#111111', '#ff5555', '#55aaff'],
  rows: [
    '..aaaa..',
    '.abbbba.',
    '.abbbba.',
    '..aaaa..',
    '.acccca.',
    '.acccca.',
    '.acccca.',
    '..aaaa..',
  ],
}

test('ImageDecompiler splits parts with rules, fillOperations, and extendHidden', () => {
  const partDef: PartDefinitionSet = {
    schemaVersion: SCHEMA_VERSION,
    sourceId: 'mini-bot',
    defaultPart: 'body',
    parts: [
      { id: 'body', label: 'Body', bounds: null, centroid: null, pixelCount: 0, filledPixelCount: 0 },
      { id: 'head', label: 'Head', bounds: null, centroid: null, pixelCount: 0, filledPixelCount: 0 },
    ],
    rules: [
      { part: 'head', match: { type: 'rect', yMax: 3 } },
      { part: 'body', match: { type: 'all' } },
    ],
    extendHidden: { depth: 2, outline: 'palette:0' },
  }

  const dec = decompileSprite(SOURCE, partDef)
  assert.equal(dec.parts.length, 2)
  const bodyMeta = dec.parts.find((p) => p.id === 'body')!
  const headMeta = dec.parts.find((p) => p.id === 'head')!

  assert.ok(headMeta.pixelCount > 0)
  assert.ok(bodyMeta.filledPixelCount > 0, 'body (behind head) should extend into head area')
  assert.equal(headMeta.filledPixelCount, 0, 'front-most part should not extend into behind parts')
  // Verify extendHidden did not bleed into transparent empty background (0, 0).
  assert.equal(dec.layers.body[0], null)
})

test('ImageDecompiler supports external color-coded mask image', () => {
  const maskData = new Uint8Array(8 * 8 * 4)
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const i = (y * 8 + x) * 4
      if (y <= 3) {
        maskData.set([255, 0, 0, 255], i)
      } else {
        maskData.set([0, 0, 255, 255], i)
      }
    }
  }
  const maskImage: RgbaImage = { width: 8, height: 8, data: maskData }

  const partDef: PartDefinitionSet = {
    schemaVersion: SCHEMA_VERSION,
    sourceId: 'mini-bot',
    defaultPart: 'body',
    maskColorMap: {
      '#ff0000': 'head',
      '#0000ff': 'body',
    },
    parts: [
      { id: 'body', label: 'Body', bounds: null, centroid: null, pixelCount: 0, filledPixelCount: 0 },
      { id: 'head', label: 'Head', bounds: null, centroid: null, pixelCount: 0, filledPixelCount: 0 },
    ],
  }

  const dec = decompileSprite(SOURCE, partDef, { maskImage })
  assert.equal(dec.owner[1 * 8 + 2], 'head')
  assert.equal(dec.owner[5 * 8 + 2], 'body')
})
