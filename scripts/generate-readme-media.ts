#!/usr/bin/env node
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  decompileSprite,
  layerToRgbaImage,
  parseColor,
  readJsonFile,
  scaleNearestRgba,
  SpriteCompiler,
  writeGifFile,
  writePngFile,
} from '../engine/index.ts'
import type {
  DecompiledSprite,
  MotionDefinition,
  PartDefinitionSet,
  RgbaImage,
  RigDefinition,
  SourceImageData,
  SpriteProjectManifest,
} from '../engine/index.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const MEDIA_DIR = join(ROOT, 'docs', 'media')

const PART_COLORS = [
  '#7a5cff',
  '#ff8a3a',
  '#4fb0e0',
  '#9cc45e',
  '#5fdf9a',
  '#e05a4a',
  '#f2c14e',
  '#ff5fd0',
]

function makeCanvas(width: number, height: number, fillHex?: string): RgbaImage {
  const data = new Uint8Array(width * height * 4)
  if (fillHex) {
    const [r, g, b, a] = parseColor(fillHex)
    for (let i = 0; i < width * height; i++) {
      const o = i * 4
      data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = a
    }
  }
  return { width, height, data }
}

function setPixel(img: RgbaImage, x: number, y: number, rgba: [number, number, number, number]): void {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return
  const o = (y * img.width + x) * 4
  const alpha = rgba[3] / 255
  if (alpha >= 1) {
    img.data[o] = rgba[0]
    img.data[o + 1] = rgba[1]
    img.data[o + 2] = rgba[2]
    img.data[o + 3] = 255
  } else if (alpha > 0) {
    const inv = 1 - alpha
    img.data[o] = Math.round(rgba[0] * alpha + img.data[o] * inv)
    img.data[o + 1] = Math.round(rgba[1] * alpha + img.data[o + 1] * inv)
    img.data[o + 2] = Math.round(rgba[2] * alpha + img.data[o + 2] * inv)
    img.data[o + 3] = 255
  }
}

function fillCheckerboard(
  img: RgbaImage,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  tile = 12,
  colA = '#231d2e',
  colB = '#2c2539',
): void {
  const a = parseColor(colA)
  const b = parseColor(colB)
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const even = ((Math.floor(x / tile) + Math.floor(y / tile)) & 1) === 0
      setPixel(img, rx + x, ry + y, even ? a : b)
    }
  }
}

function strokeRect(
  img: RgbaImage,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  hex: string,
  thickness = 2,
): void {
  const c = parseColor(hex)
  for (let t = 0; t < thickness; t++) {
    for (let x = rx; x < rx + rw; x++) {
      setPixel(img, x, ry + t, c)
      setPixel(img, x, ry + rh - 1 - t, c)
    }
    for (let y = ry; y < ry + rh; y++) {
      setPixel(img, rx + t, y, c)
      setPixel(img, rx + rw - 1 - t, y, c)
    }
  }
}

function drawCrosshair(img: RgbaImage, cx: number, cy: number, colorHex: string, radius = 5): void {
  const white = parseColor('#ffffff')
  const col = parseColor(colorHex)
  for (let d = -radius; d <= radius; d++) {
    setPixel(img, cx + d, cy - 1, white)
    setPixel(img, cx + d, cy + 1, white)
    setPixel(img, cx - 1, cy + d, white)
    setPixel(img, cx + 1, cy + d, white)
  }
  for (let d = -radius; d <= radius; d++) {
    setPixel(img, cx + d, cy, col)
    setPixel(img, cx, cy + d, col)
  }
}

function blitAlpha(dst: RgbaImage, src: RgbaImage, ox: number, oy: number): void {
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const si = (y * src.width + x) * 4
      const a = src.data[si + 3]
      if (a === 0) continue
      setPixel(dst, ox + x, oy + y, [src.data[si], src.data[si + 1], src.data[si + 2], a])
    }
  }
}

function drawGroundLine(img: RgbaImage, x0: number, x1: number, y: number): void {
  const col = parseColor('#5e4e7a')
  for (let x = x0; x <= x1; x++) {
    if (x % 4 < 2) setPixel(img, x, y, col)
  }
}

function buildPartMapImage(decompiled: DecompiledSprite): RgbaImage {
  const { width, height, owner, partOrder } = decompiled
  const base = layerToRgbaImage(decompiled.sourceLayer, width, height)
  const data = new Uint8Array(base.data)
  for (let i = 0; i < width * height; i++) {
    const partId = owner[i]
    if (!partId) continue
    const idx = partOrder.indexOf(partId)
    const [r, g, b] = parseColor(PART_COLORS[idx % PART_COLORS.length])
    const o = i * 4
    data[o] = Math.round(data[o] * 0.42 + r * 0.58)
    data[o + 1] = Math.round(data[o + 1] * 0.42 + g * 0.58)
    data[o + 2] = Math.round(data[o + 2] * 0.42 + b * 0.58)
    data[o + 3] = 255
  }
  return { width, height, data }
}

function stageGifFrame(frame: RgbaImage, anchorY: number, scale: number): RgbaImage {
  const scaled = scaleNearestRgba(frame, scale)
  const pad = 12
  const w = scaled.width + pad * 2
  const h = scaled.height + pad * 2
  const stage = makeCanvas(w, h, '#191422')
  fillCheckerboard(stage, 2, 2, w - 4, h - 4, 12)
  drawGroundLine(stage, 8, w - 9, pad + anchorY * scale + scale - 1)
  blitAlpha(stage, scaled, pad, pad)
  strokeRect(stage, 0, 0, w, h, '#44365c', 2)
  return stage
}

function buildDeconstructStrip(decompiled: DecompiledSprite, rig: RigDefinition, scale: number): RgbaImage {
  const cellW = decompiled.width * scale + 16
  const cellH = decompiled.height * scale + 16
  const gap = 10
  const pad = 12
  const cardCount = 2 + decompiled.partOrder.length
  const totalW = pad * 2 + cardCount * cellW + (cardCount - 1) * gap
  const totalH = pad * 2 + cellH

  const canvas = makeCanvas(totalW, totalH, '#15111d')

  const drawCard = (idx: number, img: RgbaImage, borderHex: string, pivot?: [number, number]) => {
    const x = pad + idx * (cellW + gap)
    const y = pad
    fillCheckerboard(canvas, x + 2, y + 2, cellW - 4, cellH - 4, 10)
    const scaled = scaleNearestRgba(img, scale)
    blitAlpha(canvas, scaled, x + 8, y + 8)
    if (pivot) {
      const px = x + 8 + Math.round((pivot[0] + 0.5) * scale)
      const py = y + 8 + Math.round((pivot[1] + 0.5) * scale)
      drawCrosshair(canvas, px, py, borderHex, 4)
    }
    strokeRect(canvas, x, y, cellW, cellH, borderHex, 2)
  }

  // Card 0: Original Source
  drawCard(0, layerToRgbaImage(decompiled.sourceLayer, decompiled.width, decompiled.height), '#8a7aa8')
  // Card 1: Color-Coded Part Map
  drawCard(1, buildPartMapImage(decompiled), '#b591ff')

  // Card 2..N: Exploded Parts (back -> front) with pivot crosshair
  decompiled.partOrder.forEach((partId, i) => {
    const partImg = layerToRgbaImage(decompiled.layers[partId], decompiled.width, decompiled.height)
    const color = PART_COLORS[i % PART_COLORS.length]
    const pivot = rig.parts[partId]?.pivot
    drawCard(2 + i, partImg, color, pivot)
  })

  return canvas
}

function buildSheetStrip(frames: RgbaImage[], scale: number): RgbaImage {
  const fw = frames[0].width * scale
  const fh = frames[0].height * scale
  const pad = 8
  const totalW = pad * 2 + fw * frames.length
  const totalH = pad * 2 + fh
  const canvas = makeCanvas(totalW, totalH, '#15111d')
  fillCheckerboard(canvas, pad, pad, fw * frames.length, fh, 10)

  const divider = parseColor('#44365c')
  for (let i = 0; i < frames.length; i++) {
    const scaled = scaleNearestRgba(frames[i], scale)
    blitAlpha(canvas, scaled, pad + i * fw, pad)
    if (i > 0) {
      const dx = pad + i * fw
      for (let y = pad; y < pad + fh; y += 2) {
        setPixel(canvas, dx, y, divider)
      }
    }
  }
  strokeRect(canvas, 0, 0, totalW, totalH, '#44365c', 2)
  return canvas
}

const TARGETS = [
  { dir: 'knight-biped', prefix: 'knight', gifScale: 3, decompScale: 2, sheetScale: 2 },
  { dir: 'jelly-blob', prefix: 'jelly', gifScale: 6, decompScale: 5, sheetScale: 3 },
  { dir: 'robo-hound', prefix: 'hound', gifScale: 3, decompScale: 2, sheetScale: 2 },
] as const

mkdirSync(MEDIA_DIR, { recursive: true })
const compiler = new SpriteCompiler()

for (const t of TARGETS) {
  const exDir = join(ROOT, 'examples', t.dir)
  const manifest = readJsonFile<SpriteProjectManifest>(join(exDir, 'project.json'))
  const source = readJsonFile<SourceImageData>(join(exDir, manifest.source))
  const partDef = readJsonFile<PartDefinitionSet>(join(exDir, manifest.partRules!))
  const rig = readJsonFile<RigDefinition>(join(exDir, manifest.rig))
  const motion = readJsonFile<MotionDefinition>(join(exDir, manifest.motion))

  const decompiled = decompileSprite(source, partDef, { partOrder: rig.layerOrder })
  const compiled = compiler.compile(decompiled, rig, motion, manifest.render)

  for (const clip of compiled.clips) {
    const gifPath = join(MEDIA_DIR, `${t.prefix}-${clip.name}.gif`)
    writeGifFile(
      gifPath,
      clip.frames.map((f) => ({
        image: stageGifFrame(f.rgba, compiled.anchor[1], t.gifScale),
        delayMs: f.durationMs,
      })),
      true,
    )
  }

  const deconstructImg = buildDeconstructStrip(decompiled, rig, t.decompScale)
  writePngFile(join(MEDIA_DIR, `${t.prefix}-deconstruct.png`), deconstructImg)

  const sheetImg = buildSheetStrip(compiled.allFrames.map((f) => f.rgba), t.sheetScale)
  writePngFile(join(MEDIA_DIR, `${t.prefix}-sheet.png`), sheetImg)

  console.log(
    `Generated media for ${t.dir}: ${compiled.clips.length} GIFs, deconstruct (${deconstructImg.width}x${deconstructImg.height}), sheet (${sheetImg.width}x${sheetImg.height})`,
  )
}
