import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { parseColor } from '../core/color.ts'
import { writeGifFile } from '../core/gif-codec.ts'
import { composeStripRgba, layerToRgbaImage, scaleNearestRgba } from '../core/pixel-grid.ts'
import { writePngFile } from '../core/png-codec.ts'
import { writeJsonFile } from '../core/serialize.ts'
import type {
  AnimationMetadata,
  CompiledSpriteBundle,
  DecompiledSprite,
  MotionDefinition,
  RenderConfig,
  RgbaImage,
  RigDefinition,
  ValidationReport,
} from '../core/types.ts'
import { SCHEMA_VERSION } from '../core/types.ts'

const PART_MAP_COLORS = [
  '#7a5cff',
  '#ff8a3a',
  '#4fb0e0',
  '#9cc45e',
  '#5fdf9a',
  '#e05a4a',
  '#f2c14e',
  '#ff5fd0',
  '#9af0ff',
  '#ff5f87',
  '#c7ff5f',
  '#ffa86a',
  '#6ad1ff',
  '#ff82c4',
]

export interface ExportBundleInput {
  outDir: string
  decompiled: DecompiledSprite
  rig: RigDefinition
  motion: MotionDefinition
  renderConfig: RenderConfig
  compiled: CompiledSpriteBundle
  validation: ValidationReport
}

export interface ExportResult {
  outDir: string
  metadataPath: string
  previewBundlePath: string
  sheetPath: string
  framePaths: string[]
  gifPaths: Record<string, string>
  partPaths: Record<string, string>
  metadata: AnimationMetadata
}

function buildPartMapOverlay(decompiled: DecompiledSprite): RgbaImage {
  const { width, height, owner, partOrder } = decompiled
  const base = layerToRgbaImage(decompiled.sourceLayer, width, height)
  const data = new Uint8Array(base.data)

  for (let i = 0; i < width * height; i++) {
    const partId = owner[i]
    if (!partId) continue
    const idx = partOrder.indexOf(partId)
    const hex = PART_MAP_COLORS[idx % PART_MAP_COLORS.length]
    const [r, g, b] = parseColor(hex)
    const o = i * 4
    // Blend 50% overlay tint over source pixel so part boundaries are readable.
    data[o] = Math.round(data[o] * 0.45 + r * 0.55)
    data[o + 1] = Math.round(data[o + 1] * 0.45 + g * 0.55)
    data[o + 2] = Math.round(data[o + 2] * 0.45 + b * 0.55)
    data[o + 3] = 255
  }
  return { width, height, data }
}

/** Exports engine-agnostic PNG sequences, sprite sheet, GIF previews, part PNGs, and JSON metadata. */
export function exportSpriteBundle(input: ExportBundleInput): ExportResult {
  const { outDir, decompiled, rig, motion, renderConfig, compiled, validation } = input

  const framesDir = join(outDir, 'frames')
  const gifsDir = join(outDir, 'gifs')
  const partsDir = join(outDir, 'parts')
  mkdirSync(framesDir, { recursive: true })
  mkdirSync(gifsDir, { recursive: true })
  mkdirSync(partsDir, { recursive: true })

  // 1. Export individual frame PNG sequence
  const frameRelPaths: string[] = []
  const frameAbsPaths: string[] = []
  for (const frame of compiled.allFrames) {
    const idxStr = String(frame.localIndex).padStart(2, '0')
    const rel = `frames/${frame.clipName}-${idxStr}.png`
    const abs = join(outDir, rel)
    writePngFile(abs, frame.rgba)
    frameRelPaths.push(rel)
    frameAbsPaths.push(abs)
  }

  // 2. Export horizontal sprite sheet PNG
  const sheetRgba = composeStripRgba(compiled.allFrames.map((f) => f.rgba))
  const sheetRel = 'sheet.png'
  const sheetAbs = join(outDir, sheetRel)
  writePngFile(sheetAbs, sheetRgba)

  // 3. Export animated GIF preview per clip
  const gifScale = Math.max(1, renderConfig.gifScale ?? 4)
  const gifRelPaths: Record<string, string> = {}
  const gifAbsPaths: Record<string, string> = {}
  for (const clip of compiled.clips) {
    const rel = `gifs/${clip.name}.gif`
    const abs = join(outDir, rel)
    writeGifFile(
      abs,
      clip.frames.map((f) => ({
        image: scaleNearestRgba(f.rgba, gifScale),
        delayMs: f.durationMs,
      })),
      clip.loop,
    )
    gifRelPaths[clip.name] = rel
    gifAbsPaths[clip.name] = abs
  }

  // 4. Export individual decompiled part PNGs + source rest + part-map overlay
  const partRelPaths: Record<string, string> = {}
  const partAbsPaths: Record<string, string> = {}
  for (const partId of decompiled.partOrder) {
    const rel = `parts/${partId}.png`
    const abs = join(outDir, rel)
    writePngFile(abs, layerToRgbaImage(decompiled.layers[partId], decompiled.width, decompiled.height))
    partRelPaths[partId] = rel
    partAbsPaths[partId] = abs
  }
  const restRel = 'parts/_source.png'
  const partMapRel = 'parts/_part-map.png'
  writePngFile(
    join(outDir, restRel),
    layerToRgbaImage(decompiled.sourceLayer, decompiled.width, decompiled.height),
  )
  writePngFile(join(outDir, partMapRel), buildPartMapOverlay(decompiled))

  // 5. Export decoupled data files (rig, motion, validation, render config)
  const rigRel = 'rig.json'
  const motionRel = 'motion.json'
  const validationRel = 'validation.json'
  const renderRel = 'render-config.json'
  writeJsonFile(join(outDir, rigRel), rig)
  writeJsonFile(join(outDir, motionRel), motion)
  writeJsonFile(join(outDir, validationRel), validation)
  writeJsonFile(join(outDir, renderRel), renderConfig)

  // 6. Export standardized AnimationMetadata JSON
  const metadata: AnimationMetadata = {
    schemaVersion: SCHEMA_VERSION,
    id: compiled.id,
    label: compiled.label,
    renderer: compiled.renderer,
    frameWidth: compiled.frameWidth,
    frameHeight: compiled.frameHeight,
    totalFrames: compiled.allFrames.length,
    sheetWidth: sheetRgba.width,
    sheetHeight: sheetRgba.height,
    flipX: compiled.flipX,
    displayScale: compiled.displayScale,
    anchor: compiled.anchor,
    clips: compiled.clips.map((clip) => ({
      name: clip.name,
      label: clip.label,
      loop: clip.loop,
      frames: clip.frames.map((f) => f.globalIndex),
      durationsMs: clip.frames.map((f) => f.durationMs),
      events: clip.frames.flatMap((f) =>
        f.events.map((name) => ({ frameIndex: f.localIndex, name })),
      ),
    })),
    attachments: compiled.attachments,
    files: {
      sheet: sheetRel,
      frames: frameRelPaths,
      gifs: gifRelPaths,
      parts: partRelPaths,
      rig: rigRel,
      motion: motionRel,
      validation: validationRel,
    },
  }

  const metadataPath = join(outDir, 'metadata.json')
  writeJsonFile(metadataPath, metadata)

  // 7. Export preview workbench bundle manifest
  const previewBundlePath = join(outDir, 'preview-bundle.json')
  writeJsonFile(previewBundlePath, {
    schemaVersion: SCHEMA_VERSION,
    id: compiled.id,
    label: compiled.label,
    sourceWidth: decompiled.width,
    sourceHeight: decompiled.height,
    padding: renderConfig.padding,
    flipX: compiled.flipX,
    frameWidth: compiled.frameWidth,
    frameHeight: compiled.frameHeight,
    anchor: compiled.anchor,
    sourceImage: restRel,
    partMapImage: partMapRel,
    parts: decompiled.parts.map((p, idx) => ({
      ...p,
      color: PART_MAP_COLORS[idx % PART_MAP_COLORS.length],
      pivot: rig.parts[p.id]?.pivot ?? null,
      image: partRelPaths[p.id],
    })),
    metadata,
    validation,
  })

  return {
    outDir,
    metadataPath,
    previewBundlePath,
    sheetPath: sheetAbs,
    framePaths: frameAbsPaths,
    gifPaths: gifAbsPaths,
    partPaths: partAbsPaths,
    metadata,
  }
}
