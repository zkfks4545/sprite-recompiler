export const SCHEMA_VERSION = '0.1.0' as const

export type Vec2 = [number, number]

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface Padding {
  left: number
  right: number
  top: number
  bottom: number
}

/** Raw 8-bit RGBA image buffer (row-major, 4 bytes per pixel). */
export interface RgbaImage {
  width: number
  height: number
  data: Uint8Array
}

/** Palette/hex pixel layer where null represents a transparent pixel. */
export type PixelLayer = (string | null)[]

/** Source Image common data format. */
export interface SourceImageData {
  schemaVersion: typeof SCHEMA_VERSION
  id: string
  label?: string
  width: number
  height: number
  format: 'indexed-grid' | 'rgba-png'
  facing?: 'left' | 'right' | 'front' | 'back' | 'neutral'
  sourcePath?: string
  palette?: string[]
  rows?: string[]
  repairOutline?: string
  gridRestoration?: {
    cellSize: number
    offsetX: number
    offsetY: number
    mergeDistance: number
  }
}

export interface GridCandidate {
  cellSize: number
  offsetX: number
  offsetY: number
  score: number
  normalizedScore: number
  estimatedCols: number
  estimatedRows: number
}

export interface ImageAnalysisReport {
  width: number
  height: number
  totalPixels: number
  opaquePixels: number
  transparentPixels: number
  hasTransparency: boolean
  opaqueRatio: number
  characterBounds: Rect | null
  uniqueColorCount: number
  topPalette: string[]
  isLikelyPixelArt: boolean
  isUpscaledPixelArt: boolean
  estimatedCellSize: number | null
  gridCandidates: GridCandidate[]
  recommendedStrategy: 'direct-pixel-grid' | 'pixel-grid-restoration' | 'highres-rgba-passthrough'
  notes: string[]
}

/** Declarative geometric matchers for part classification. */
export type PixelMatcher =
  | { type: 'rect'; xMin?: number; xMax?: number; yMin?: number; yMax?: number }
  | { type: 'linearSplit'; yMin?: number; yMax?: number; xAtY0: number; slopePerY: number; yRef: number; side: 'lte' | 'gt' }
  | { type: 'rowBounds'; yStart: number; leftEdges?: number[]; rightEdges?: number[] }
  | { type: 'polygon'; points: Vec2[] }
  | { type: 'ellipse'; cx: number; cy: number; rx: number; ry: number }
  | { type: 'points'; points: Vec2[] }
  | { type: 'all' }

export interface ClassificationRule {
  part: string
  comment?: string
  match: PixelMatcher
  exclude?: PixelMatcher[]
}

export type FillOperation =
  | {
      type: 'fillRect'
      part: string
      x0: number
      y0: number
      x1: number
      y1: number
      color: string
      onlyOver?: string[]
      overwrite?: boolean
    }
  | {
      type: 'paintPixels'
      part: string
      pixels: Array<{ x: number; y: number; color: string }>
      overwrite?: boolean
    }
  | {
      type: 'copyPart'
      fromPart: string
      toPart: string
      overwrite?: boolean
    }
  | {
      type: 'overlapRows'
      targetPart: string
      sourcePart: string
      y0: number
      y1: number
      overwrite?: boolean
    }
  | {
      type: 'fillFromNeighbor'
      part: string
      x0: number
      y0: number
      x1: number
      y1: number
      onlyOver?: string[]
      direction: 'left' | 'right' | 'up' | 'down'
      maxStep?: number
      skipColor?: string
      fallbackColor?: string
    }
  | {
      type: 'fillBehindOwner'
      part: string
      ownerPart: string
      color: string
      overwrite?: boolean
    }

export interface ExtendHiddenConfig {
  depth: number
  outline: string
}

export interface PartMetadata {
  id: string
  label: string
  bounds: Rect | null
  centroid: Vec2 | null
  pixelCount: number
  filledPixelCount: number
  imagePath?: string
}

export interface PartDefinitionSet {
  schemaVersion: typeof SCHEMA_VERSION
  sourceId: string
  defaultPart?: string
  maskPath?: string
  maskColorMap?: Record<string, string>
  parts: PartMetadata[]
  rules?: ClassificationRule[]
  fillOperations?: FillOperation[]
  extendHidden?: ExtendHiddenConfig
}

export interface DecompiledSprite {
  sourceId: string
  width: number
  height: number
  palette: string[]
  sourceLayer: PixelLayer
  partOrder: string[]
  layers: Record<string, PixelLayer>
  owner: (string | null)[]
  filled: Record<string, Uint8Array>
  parts: PartMetadata[]
  extendHidden?: ExtendHiddenConfig
}

/** Rig definitions */
export interface PartTransform {
  dx?: number
  dy?: number
  /** Degrees, clockwise positive in screen coordinates (+y down). */
  rot?: number
  sx?: number
  sy?: number
  /** Render the part silhouette in a single flat color. */
  solidColor?: string
  /** Optional visibility toggle (defaults to true). */
  visible?: boolean
}

export interface TransformConstraints {
  minRot?: number
  maxRot?: number
  minScaleX?: number
  maxScaleX?: number
  minScaleY?: number
  maxScaleY?: number
  minDx?: number
  maxDx?: number
  minDy?: number
  maxDy?: number
}

export interface RigPartSpec {
  id: string
  label?: string
  pivot: Vec2
  parentId?: string | null
  groups?: string[]
  baseTransform?: PartTransform
  constraints?: TransformConstraints
}

export interface RigConnection {
  fromPart: string
  toPart: string
  joint: Vec2
  type?: 'hinge' | 'rigid' | 'stretch' | 'socket'
}

export interface ShearLegConfig {
  front: string
  back: string
  hipRow: number
  kneeRow: number
  footRow: number
  hipFollow: number
}

export interface StrideHideConfig {
  part: string
  fromRow: number
}

export interface GlowConfig {
  part: string
  colors: string[]
  center: Vec2
  sparkleColor?: string
  sparkleOffsets?: Vec2[]
}

export interface AttachmentSpec {
  part: string
  point: Vec2
}

/** Extension contracts reserved for future versions (NOT implemented in v0.1). */
export interface SkeletonExtensionSlot {
  implemented: false
  mode?: 'fk' | 'ik' | 'hybrid'
  notes?: string
}

export interface MeshDeformExtensionSlot {
  implemented: false
  notes?: string
}

export interface RigDefinition {
  schemaVersion: typeof SCHEMA_VERSION
  id: string
  label?: string
  archetype: 'biped' | 'quadruped' | 'amorphous' | 'winged' | 'mechanical' | 'custom'
  anchor?: Vec2
  layerOrder: string[]
  parts: Record<string, RigPartSpec>
  connections?: RigConnection[]
  shearLegs?: ShearLegConfig
  strideHide?: StrideHideConfig
  attachments?: Record<string, AttachmentSpec>
  glow?: GlowConfig
  extensions?: {
    skeleton?: SkeletonExtensionSlot
    meshDeform?: MeshDeformExtensionSlot
  }
}

/** Motion definitions */
export interface LegStridePose {
  foot: number
  lift?: number
}

export interface FilledOutlineReplacement {
  colors: ReadonlySet<string>
  replacements: Partial<Record<string, PixelLayer>>
}

/** Declarative pixel-art motion VFX primitives (smear arcs, impact bursts, speed lines). */
export type FrameVfxOp =
  | {
      type: 'slashArc'
      cx: number
      cy: number
      radiusX: number
      radiusY: number
      startDeg: number
      endDeg: number
      thickness: number
      color: string
      highlightColor?: string
      outlineColor?: string
      layer?: 'behind' | 'front'
    }
  | {
      type: 'burst'
      cx: number
      cy: number
      radius: number
      rays?: number
      color: string
      coreColor?: string
      layer?: 'behind' | 'front'
    }
  | {
      type: 'speedLines'
      lines: Array<{ x0: number; y0: number; x1: number; y1: number }>
      color: string
      layer?: 'behind' | 'front'
    }

export interface MotionFrame {
  durationMs?: number
  events?: string[]
  glow?: number
  stride?: {
    front: LegStridePose
    back: LegStridePose
  }
  parts: Record<string, PartTransform>
  /** Optional declarative pixel smear arcs / impact VFX in source coordinates. */
  vfx?: FrameVfxOp[]
  /** Optional runtime-only hooks (not required for JSON serialization). */
  customParts?: Partial<Record<string, (paint: (x: number, y: number, color: string) => void) => void>>
  filledOutline?: FilledOutlineReplacement
}

export interface MotionClip {
  name: string
  label?: string
  loop: boolean
  defaultFrameMs: number
  easing?: string
  principles?: string[]
  frames: MotionFrame[]
}

export interface MotionDefinition {
  schemaVersion: typeof SCHEMA_VERSION
  id?: string
  clips: MotionClip[]
}

/** Render configuration */
export interface RenderConfig {
  schemaVersion: typeof SCHEMA_VERSION
  renderer: 'pixel' | 'highres-rgba' | 'mesh-deform'
  padding: Padding
  flipX?: boolean
  subpixelSamples?: number
  majorityThreshold?: number
  displayScale?: number
  gifScale?: number
  sheetLayout?: 'horizontal-strip' | 'grid'
}

export interface CompiledFrame {
  clipName: string
  localIndex: number
  globalIndex: number
  durationMs: number
  events: string[]
  hasVfx?: boolean
  vfxColors?: string[]
  width: number
  height: number
  layer: PixelLayer
  rgba: RgbaImage
}

export interface CompiledClip {
  name: string
  label: string
  loop: boolean
  frames: CompiledFrame[]
}

export interface CompiledSpriteBundle {
  id: string
  label: string
  renderer: string
  sourceWidth: number
  sourceHeight: number
  frameWidth: number
  frameHeight: number
  flipX: boolean
  displayScale: number
  anchor: Vec2
  clips: CompiledClip[]
  allFrames: CompiledFrame[]
  attachments: Record<string, Record<string, Vec2[]>>
}

/** Animation metadata exported to JSON */
export interface AnimationMetadata {
  schemaVersion: typeof SCHEMA_VERSION
  id: string
  label: string
  renderer: string
  frameWidth: number
  frameHeight: number
  totalFrames: number
  sheetWidth: number
  sheetHeight: number
  flipX: boolean
  displayScale: number
  anchor: Vec2
  clips: Array<{
    name: string
    label: string
    loop: boolean
    frames: number[]
    durationsMs: number[]
    events: Array<{ frameIndex: number; name: string }>
  }>
  attachments: Record<string, Record<string, Vec2[]>>
  files: {
    sheet: string
    frames: string[]
    gifs: Record<string, string>
    parts: Record<string, string>
    rig: string
    motion: string
    validation: string
  }
}

/** Validation Report */
export interface ValidationCheckResult {
  code: string
  category:
    | 'fragmentation'
    | 'clipping'
    | 'transparency'
    | 'duplicate-frame'
    | 'anchor'
    | 'palette'
    | 'loop-continuity'
    | 'joint-extension'
    | 'foot-grounding-extension'
  severity: 'info' | 'warn' | 'error'
  passed: boolean
  clipName?: string
  frameIndex?: number
  message: string
  details?: Record<string, unknown>
}

export interface ValidationReport {
  schemaVersion: typeof SCHEMA_VERSION
  targetId: string
  automatedStatus: 'pass' | 'warn' | 'fail'
  visualReviewStatus: 'pending' | 'approved' | 'rejected'
  visualReviewNotes: string[]
  summary: {
    totalChecks: number
    passed: number
    warnings: number
    errors: number
  }
  checks: ValidationCheckResult[]
}

/** Unified project manifest for end-to-end CLI execution. */
export interface SpriteProjectManifest {
  schemaVersion: typeof SCHEMA_VERSION
  id: string
  label?: string
  source: string
  partRules?: string
  rig: string
  motion: string
  render: RenderConfig
  gridRestore?: {
    cellSize: number
    offsetX?: number
    offsetY?: number
    mergeDistance?: number
  }
}
