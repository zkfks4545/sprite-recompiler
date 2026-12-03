#!/usr/bin/env node
import { mkdirSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  analyzeImage,
  buildPartRgbaImages,
  decompileSprite,
  exportSpriteBundle,
  indexedGridToLayer,
  layerToIndexedGrid,
  layerToRgbaImage,
  readJsonFile,
  readPngFile,
  restoredGridToSourceImage,
  restorePixelGrid,
  rgbaImageToLayer,
  SCHEMA_VERSION,
  SpriteCompiler,
  validateCompiledBundle,
  writeJsonFile,
  writePngFile,
} from '../engine/index.ts'
import type {
  MotionDefinition,
  PartDefinitionSet,
  RigDefinition,
  SourceImageData,
  SpriteProjectManifest,
} from '../engine/index.ts'
import { startPreviewServer } from './serve-preview.ts'

function parseArgs(argv: string[]): { positional: string[]; flags: Record<string, string | boolean> } {
  const positional: string[] = []
  const flags: Record<string, string | boolean> = {}
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (token.startsWith('--')) {
      const key = token.slice(2)
      const next = argv[i + 1]
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next
        i++
      } else {
        flags[key] = true
      }
    } else {
      positional.push(token)
    }
  }
  return { positional, flags }
}

function loadSourceFromPath(
  filePath: string,
  gridRestore?: SpriteProjectManifest['gridRestore'],
): { source: SourceImageData; sourceRgba?: ReturnType<typeof readPngFile> } {
  const abs = resolve(filePath)
  if (extname(abs).toLowerCase() === '.json') {
    const source = readJsonFile<SourceImageData>(abs)
    if (source.format === 'rgba-png' && source.sourcePath) {
      const pngPath = resolve(dirname(abs), source.sourcePath)
      return { source, sourceRgba: readPngFile(pngPath) }
    }
    return { source }
  }

  const rgba = readPngFile(abs)
  const id = basename(abs, extname(abs))
  if (gridRestore) {
    const restored = restorePixelGrid(rgba, {
      cellSize: gridRestore.cellSize,
      offsetX: gridRestore.offsetX,
      offsetY: gridRestore.offsetY,
      mergeDistance: gridRestore.mergeDistance ?? 30,
    })
    return { source: restoredGridToSourceImage(id, restored, { sourcePath: filePath }) }
  }

  const layer = rgbaImageToLayer(rgba)
  const grid = layerToIndexedGrid(layer, rgba.width, rgba.height, 0)
  return {
    source: {
      schemaVersion: SCHEMA_VERSION,
      id,
      label: id,
      width: rgba.width,
      height: rgba.height,
      format: 'indexed-grid',
      palette: grid.palette,
      rows: grid.rows,
      sourcePath: filePath,
    },
    sourceRgba: rgba,
  }
}

function runPipelineProject(projectPath: string, outDirArg?: string) {
  const absProject = resolve(projectPath)
  const baseDir = dirname(absProject)
  const manifest = readJsonFile<SpriteProjectManifest>(absProject)

  const sourcePath = resolve(baseDir, manifest.source)
  const rigPath = resolve(baseDir, manifest.rig)
  const motionPath = resolve(baseDir, manifest.motion)
  const partRulesPath = manifest.partRules ? resolve(baseDir, manifest.partRules) : null

  const { source, sourceRgba } = loadSourceFromPath(sourcePath, manifest.gridRestore)
  const rig = readJsonFile<RigDefinition>(rigPath)
  const motion = readJsonFile<MotionDefinition>(motionPath)
  const partDef: PartDefinitionSet = partRulesPath
    ? readJsonFile<PartDefinitionSet>(partRulesPath)
    : {
        schemaVersion: SCHEMA_VERSION,
        sourceId: source.id,
        defaultPart: rig.layerOrder[0],
        parts: rig.layerOrder.map((id) => ({
          id,
          label: rig.parts[id]?.label ?? id,
          bounds: null,
          centroid: null,
          pixelCount: 0,
          filledPixelCount: 0,
        })),
      }

  const maskImage = partDef.maskPath
    ? readPngFile(resolve(partRulesPath ? dirname(partRulesPath) : baseDir, partDef.maskPath))
    : undefined

  const decompiled = decompileSprite(source, partDef, {
    partOrder: rig.layerOrder,
    sourceRgba,
    maskImage,
  })

  const compiler = new SpriteCompiler()
  const compiled = compiler.compile(decompiled, rig, motion, manifest.render)
  const validation = validateCompiledBundle(compiled, decompiled, rig)

  const outDir = resolve(outDirArg ?? join(baseDir, 'dist'))
  const exported = exportSpriteBundle({
    outDir,
    decompiled,
    rig,
    motion,
    renderConfig: manifest.render,
    compiled,
    validation,
  })

  return { manifest, decompiled, compiled, validation, exported }
}

function printUsage(): void {
  console.log(`Sprite Recompiler CLI v0.1.0
Deconstruct. Rig. Animate. Recompile.

Commands:
  analyze <image.png> [--out <report.json>]
      Analyze resolution, transparency, palette, and pixel-grid candidates.

  restore <image.png> --cell <size> [--ox <n>] [--oy <n>] [--merge <dist>] [--id <id>] [--out <source.json>] [--png <restored.png>]
      Restore an upscaled pixel-art PNG into a clean indexed SourceImage JSON.

  decompile <source.json|image.png> --rules <part-rules.json> [--mask <mask.png>] [--out <dir>]
      Split a source image into editable per-part PNGs and part metadata.

  pipeline <project.json> [--out <dir>]
      Run decompile -> rig -> compile -> validate -> export (PNGs, sheet, GIFs, JSON, preview bundle).

  validate <project.json> [--out <validation.json>]
      Compile a project in memory and print/save the automated validation report.

  preview <bundle-dir> [--port <port>]
      Start the standalone local preview workbench for an exported bundle directory.`)
}

async function main() {
  const [command, ...rest] = process.argv.slice(2)
  if (!command || command === '--help' || command === '-h') {
    printUsage()
    return
  }

  const { positional, flags } = parseArgs(rest)

  switch (command) {
    case 'analyze': {
      const target = positional[0]
      if (!target) throw new Error('Usage: analyze <image.png> [--out <report.json>]')
      const rgba = readPngFile(resolve(target))
      const report = analyzeImage(rgba)
      if (typeof flags.out === 'string') {
        writeJsonFile(resolve(flags.out), report)
        console.log(`Analysis written to ${resolve(flags.out)}`)
      } else {
        console.log(JSON.stringify(report, null, 2))
      }
      break
    }

    case 'restore': {
      const target = positional[0]
      const cellSize = Number(flags.cell)
      if (!target || !Number.isFinite(cellSize) || cellSize <= 0) {
        throw new Error('Usage: restore <image.png> --cell <size> [--ox <n>] [--oy <n>] [--merge <dist>] [--out <source.json>] [--png <restored.png>]')
      }
      const rgba = readPngFile(resolve(target))
      const restored = restorePixelGrid(rgba, {
        cellSize,
        offsetX: flags.ox !== undefined ? Number(flags.ox) : undefined,
        offsetY: flags.oy !== undefined ? Number(flags.oy) : undefined,
        mergeDistance: flags.merge !== undefined ? Number(flags.merge) : 30,
      })
      const id = typeof flags.id === 'string' ? flags.id : basename(target, extname(target))
      const source = restoredGridToSourceImage(id, restored, { sourcePath: target })
      if (typeof flags.out === 'string') {
        writeJsonFile(resolve(flags.out), source)
        console.log(`Restored grid (${source.width}x${source.height}, ${source.palette?.length ?? 0} colors) -> ${resolve(flags.out)}`)
      } else {
        console.log(JSON.stringify(source, null, 2))
      }
      if (typeof flags.png === 'string') {
        const decoded = indexedGridToLayer(source.palette!, source.rows!)
        writePngFile(resolve(flags.png), layerToRgbaImage(decoded.layer, decoded.width, decoded.height))
        console.log(`Restored preview PNG -> ${resolve(flags.png)}`)
      }
      break
    }

    case 'decompile': {
      const target = positional[0]
      const rulesPath = typeof flags.rules === 'string' ? flags.rules : ''
      if (!target || !rulesPath) {
        throw new Error('Usage: decompile <source.json|image.png> --rules <part-rules.json> [--mask <mask.png>] [--out <dir>]')
      }
      const { source, sourceRgba } = loadSourceFromPath(target)
      const partDef = readJsonFile<PartDefinitionSet>(resolve(rulesPath))
      const maskImage = typeof flags.mask === 'string' ? readPngFile(resolve(flags.mask)) : undefined
      const decompiled = decompileSprite(source, partDef, { sourceRgba, maskImage })

      const outDir = resolve(typeof flags.out === 'string' ? flags.out : './decompiled')
      mkdirSync(outDir, { recursive: true })
      const images = buildPartRgbaImages(decompiled)
      for (const [partId, img] of Object.entries(images)) {
        writePngFile(join(outDir, `${partId}.png`), img)
      }
      writeJsonFile(join(outDir, 'parts.json'), {
        ...partDef,
        parts: decompiled.parts.map((p) => ({ ...p, imagePath: `${p.id}.png` })),
      })
      console.log(`Decompiled ${decompiled.parts.length} parts (${decompiled.width}x${decompiled.height}) -> ${outDir}`)
      break
    }

    case 'pipeline': {
      const target = positional[0]
      if (!target) throw new Error('Usage: pipeline <project.json> [--out <dir>]')
      const { compiled, validation, exported } = runPipelineProject(
        target,
        typeof flags.out === 'string' ? flags.out : undefined,
      )
      console.log(
        `Compiled "${compiled.id}": ${compiled.clips.length} clips, ${compiled.allFrames.length} frames (${compiled.frameWidth}x${compiled.frameHeight})`,
      )
      console.log(
        `Validation: automated=${validation.automatedStatus} (passed=${validation.summary.passed}, warnings=${validation.summary.warnings}, errors=${validation.summary.errors}), visual=${validation.visualReviewStatus}`,
      )
      console.log(`Exported bundle -> ${exported.outDir}`)
      break
    }

    case 'validate': {
      const target = positional[0]
      if (!target) throw new Error('Usage: validate <project.json> [--out <validation.json>]')
      const absProject = resolve(target)
      const baseDir = dirname(absProject)
      const manifest = readJsonFile<SpriteProjectManifest>(absProject)
      const { source, sourceRgba } = loadSourceFromPath(resolve(baseDir, manifest.source), manifest.gridRestore)
      const rig = readJsonFile<RigDefinition>(resolve(baseDir, manifest.rig))
      const motion = readJsonFile<MotionDefinition>(resolve(baseDir, manifest.motion))
      const partRulesPath = manifest.partRules ? resolve(baseDir, manifest.partRules) : null
      const partDef: PartDefinitionSet = partRulesPath
        ? readJsonFile<PartDefinitionSet>(partRulesPath)
        : {
            schemaVersion: SCHEMA_VERSION,
            sourceId: source.id,
            defaultPart: rig.layerOrder[0],
            parts: rig.layerOrder.map((id) => ({
              id,
              label: rig.parts[id]?.label ?? id,
              bounds: null,
              centroid: null,
              pixelCount: 0,
              filledPixelCount: 0,
            })),
          }
      const decompiled = decompileSprite(source, partDef, { partOrder: rig.layerOrder, sourceRgba })
      const compiled = new SpriteCompiler().compile(decompiled, rig, motion, manifest.render)
      const report = validateCompiledBundle(compiled, decompiled, rig)
      if (typeof flags.out === 'string') {
        writeJsonFile(resolve(flags.out), report)
        console.log(`Validation report -> ${resolve(flags.out)}`)
      } else {
        console.log(JSON.stringify(report, null, 2))
      }
      if (report.automatedStatus === 'fail') process.exitCode = 1
      break
    }

    case 'preview': {
      const bundleDir = positional[0]
      if (!bundleDir) throw new Error('Usage: preview <bundle-dir> [--port <port>]')
      const port = flags.port !== undefined ? Number(flags.port) : 4173
      await startPreviewServer(resolve(bundleDir), port)
      break
    }

    default:
      throw new Error(`Unknown command "${command}". Run with --help to see available commands.`)
  }
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))

if (isEntrypoint) {
  main().catch((err) => {
    console.error(`[sprite-recompiler] Error: ${err instanceof Error ? err.message : String(err)}`)
    process.exit(1)
  })
}
