import test from 'node:test'
import assert from 'node:assert/strict'
import {
  decompileSprite,
  SCHEMA_VERSION,
  SpriteCompiler,
  validateCompiledBundle,
} from '../engine/index.ts'
import type {
  IFootGroundingValidator,
  IJointContinuityValidator,
  MotionDefinition,
  PartDefinitionSet,
  RenderConfig,
  RigDefinition,
  SourceImageData,
} from '../engine/index.ts'

const SOURCE: SourceImageData = {
  schemaVersion: SCHEMA_VERSION,
  id: 'validator-dummy',
  width: 6,
  height: 6,
  format: 'indexed-grid',
  palette: ['#111111', '#44cc88'],
  rows: [
    '......',
    '.aaaa.',
    '.abba.',
    '.abba.',
    '.aaaa.',
    '......',
  ],
}

const PART_DEF: PartDefinitionSet = {
  schemaVersion: SCHEMA_VERSION,
  sourceId: 'validator-dummy',
  defaultPart: 'bottom',
  parts: [
    { id: 'bottom', label: 'Bottom', bounds: null, centroid: null, pixelCount: 0, filledPixelCount: 0 },
    { id: 'top', label: 'Top', bounds: null, centroid: null, pixelCount: 0, filledPixelCount: 0 },
  ],
  rules: [
    { part: 'top', match: { type: 'rect', yMax: 2 } },
    { part: 'bottom', match: { type: 'all' } },
  ],
}

const RIG: RigDefinition = {
  schemaVersion: SCHEMA_VERSION,
  id: 'validator-dummy',
  archetype: 'custom',
  anchor: [3, 4],
  layerOrder: ['bottom', 'top'],
  parts: {
    bottom: { id: 'bottom', pivot: [3, 4] },
    top: { id: 'top', pivot: [3, 2] },
  },
}

const RENDER: RenderConfig = {
  schemaVersion: SCHEMA_VERSION,
  renderer: 'pixel',
  padding: { left: 1, right: 1, top: 1, bottom: 1 },
}

test('QualityValidator detects detached fragments, clipping, duplicates, and loop boundary duplicates', () => {
  const dec = decompileSprite(SOURCE, PART_DEF, { partOrder: RIG.layerOrder })
  const badMotion: MotionDefinition = {
    schemaVersion: SCHEMA_VERSION,
    clips: [
      {
        name: 'broken',
        loop: true,
        defaultFrameMs: 120,
        frames: [
          // Frame 0: normal
          { parts: {} },
          // Frame 1: duplicate consecutive frame
          { parts: {} },
          // Frame 2: detached top part pushed into top border (triggers both DETACHED_FRAGMENT and FRAME_BORDER_TOUCH)
          { parts: { top: { dy: -2 }, bottom: { dy: 2 } } },
          // Frame 3: identical to Frame 0 -> triggers LOOP_DUPLICATE_BOUNDARY
          { parts: {} },
        ],
      },
    ],
  }

  const compiled = new SpriteCompiler().compile(dec, RIG, badMotion, RENDER)
  const report = validateCompiledBundle(compiled, dec, RIG)

  const codes = new Set(report.checks.filter((c) => !c.passed).map((c) => c.code))
  assert.equal(report.automatedStatus, 'fail')
  assert.equal(report.visualReviewStatus, 'pending')
  assert.ok(codes.has('DETACHED_FRAGMENT'), 'must detect detached fragment')
  assert.ok(codes.has('FRAME_BORDER_TOUCH'), 'must detect border clipping risk')
  assert.ok(codes.has('DUPLICATE_CONSECUTIVE_FRAME'), 'must detect consecutive duplicate frame')
  assert.ok(codes.has('LOOP_DUPLICATE_BOUNDARY'), 'must detect loop wrap duplicate')
})

test('QualityValidator invokes optional joint & foot-grounding extension validators', () => {
  const dec = decompileSprite(SOURCE, PART_DEF, { partOrder: RIG.layerOrder })
  const okMotion: MotionDefinition = {
    schemaVersion: SCHEMA_VERSION,
    clips: [
      {
        name: 'idle',
        loop: true,
        defaultFrameMs: 150,
        frames: [{ parts: {} }, { parts: { top: { dy: 1 } } }],
      },
    ],
  }

  const jointValidator: IJointContinuityValidator = {
    id: 'mock-joint',
    validateJoints: () => [
      {
        code: 'EXT_JOINT_OK',
        category: 'joint-extension',
        severity: 'info',
        passed: true,
        message: 'Custom joint extension check executed.',
      },
    ],
  }

  const footValidator: IFootGroundingValidator = {
    id: 'mock-foot',
    validateFootGrounding: () => [
      {
        code: 'EXT_FOOT_OK',
        category: 'foot-grounding-extension',
        severity: 'info',
        passed: true,
        message: 'Custom foot grounding extension check executed.',
      },
    ],
  }

  const compiled = new SpriteCompiler().compile(dec, RIG, okMotion, RENDER)
  const report = validateCompiledBundle(compiled, dec, RIG, {
    jointValidators: [jointValidator],
    footValidators: [footValidator],
  })

  assert.ok(report.checks.some((c) => c.code === 'EXT_JOINT_OK'))
  assert.ok(report.checks.some((c) => c.code === 'EXT_FOOT_OK'))
})
