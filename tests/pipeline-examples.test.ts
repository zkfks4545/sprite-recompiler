import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  decodePng,
  decompileSprite,
  exportSpriteBundle,
  readJsonFile,
  readPngFile,
  SpriteCompiler,
  validateCompiledBundle,
} from '../engine/index.ts'
import type {
  MotionDefinition,
  PartDefinitionSet,
  RigDefinition,
  SourceImageData,
  SpriteProjectManifest,
} from '../engine/index.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const EXAMPLE_NAMES = ['knight-biped', 'jelly-blob', 'robo-hound'] as const

function loadExample(name: string) {
  const dir = join(ROOT, 'examples', name)
  const manifest = readJsonFile<SpriteProjectManifest>(join(dir, 'project.json'))
  const source = readJsonFile<SourceImageData>(join(dir, manifest.source))
  const partDef = readJsonFile<PartDefinitionSet>(join(dir, manifest.partRules!))
  const rig = readJsonFile<RigDefinition>(join(dir, manifest.rig))
  const motion = readJsonFile<MotionDefinition>(join(dir, manifest.motion))
  return { dir, manifest, source, partDef, rig, motion }
}

test('All 3 generic archetypes (biped, amorphous, quadruped) compile, validate, and export cleanly', () => {
  const compiler = new SpriteCompiler()
  const tmpRoot = mkdtempSync(join(tmpdir(), 'sprite-recompiler-ex-'))

  try {
    for (const name of EXAMPLE_NAMES) {
      const { manifest, source, partDef, rig, motion } = loadExample(name)
      const decompiled = decompileSprite(source, partDef, { partOrder: rig.layerOrder })
      const compiledA = compiler.compile(decompiled, rig, motion, manifest.render)
      const compiledB = compiler.compile(decompiled, rig, motion, manifest.render)

      // Determinism: identical pixel buffers across repeated runs.
      assert.equal(compiledA.allFrames.length, compiledB.allFrames.length)
      for (let i = 0; i < compiledA.allFrames.length; i++) {
        assert.deepEqual(
          compiledA.allFrames[i].rgba.data,
          compiledB.allFrames[i].rgba.data,
          `${name} frame ${i} must be deterministic`,
        )
      }

      // Automated validation passes with zero errors and separates visual review status.
      const report = validateCompiledBundle(compiledA, decompiled, rig)
      assert.equal(
        report.summary.errors,
        0,
        `${name} had validation errors: ${JSON.stringify(report.checks.filter((c) => !c.passed))}`,
      )
      assert.equal(report.visualReviewStatus, 'pending')

      // Export full bundle and check every artifact on disk.
      const outDir = join(tmpRoot, name)
      const exported = exportSpriteBundle({
        outDir,
        decompiled,
        rig,
        motion,
        renderConfig: manifest.render,
        compiled: compiledA,
        validation: report,
      })

      assert.ok(existsSync(exported.sheetPath))
      assert.ok(existsSync(exported.metadataPath))
      assert.ok(existsSync(exported.previewBundlePath))
      assert.equal(exported.framePaths.length, compiledA.allFrames.length)
      for (const fp of exported.framePaths) assert.ok(existsSync(fp))
      for (const gp of Object.values(exported.gifPaths)) assert.ok(existsSync(gp))
      for (const pp of Object.values(exported.partPaths)) assert.ok(existsSync(pp))

      const sheetImg = readPngFile(exported.sheetPath)
      assert.equal(sheetImg.width, compiledA.frameWidth * compiledA.allFrames.length)
      assert.equal(sheetImg.height, compiledA.frameHeight)
    }
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true })
  }
})

test('Motion data can be edited independently without touching source or rig', () => {
  const compiler = new SpriteCompiler()
  const { manifest, source, partDef, rig, motion } = loadExample('jelly-blob')
  const decompiled = decompileSprite(source, partDef, { partOrder: rig.layerOrder })

  const baseline = compiler.compile(decompiled, rig, motion, manifest.render)

  const editedMotion = structuredClone(motion)
  editedMotion.clips[0].frames[1].parts.body = { sx: 1.2, sy: 0.8 }
  const modified = compiler.compile(decompiled, rig, editedMotion, manifest.render)

  assert.notDeepEqual(baseline.allFrames[1].rgba.data, modified.allFrames[1].rgba.data)
  assert.deepEqual(baseline.allFrames[0].rgba.data, modified.allFrames[0].rgba.data)
})

test('Unimplemented future renderer stubs throw explicit errors rather than silently passing', () => {
  const compiler = new SpriteCompiler()
  const { manifest, source, partDef, rig, motion } = loadExample('jelly-blob')
  const decompiled = decompileSprite(source, partDef, { partOrder: rig.layerOrder })

  assert.throws(
    () => compiler.compile(decompiled, rig, motion, { ...manifest.render, renderer: 'highres-rgba' }),
    /not implemented/i,
  )
  assert.throws(
    () => compiler.compile(decompiled, rig, motion, { ...manifest.render, renderer: 'mesh-deform' }),
    /not implemented/i,
  )
})
