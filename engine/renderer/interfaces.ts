import type {
  DecompiledSprite,
  MotionFrame,
  PixelLayer,
  RenderConfig,
  RgbaImage,
  RigDefinition,
} from '../core/types.ts'

export interface RenderFrameInput {
  decompiled: DecompiledSprite
  rig: RigDefinition
  frame: MotionFrame
  config: RenderConfig
  highlightPart?: string | null
}

export interface RenderedFrameOutput {
  width: number
  height: number
  layer: PixelLayer
  rgba: RgbaImage
}

/** Pluggable frame renderer contract. */
export interface ISpriteRenderer {
  readonly id: RenderConfig['renderer']
  readonly implemented: boolean
  renderFrame(input: RenderFrameInput): RenderedFrameOutput
}

/**
 * Reserved extension point for high-resolution smooth RGBA rendering (bilinear/bicubic/alpha blending).
 * Explicitly NOT implemented in v0.1.
 */
export class HighResRgbaRendererStub implements ISpriteRenderer {
  readonly id = 'highres-rgba' as const
  readonly implemented = false

  renderFrame(): RenderedFrameOutput {
    throw new Error(
      'HighResRgbaRenderer is an extension interface reserved for post-v0.1 and is not implemented yet. Use renderer: "pixel".',
    )
  }
}

/**
 * Reserved extension point for 2D cage / skeletal mesh deformation rendering.
 * Explicitly NOT implemented in v0.1.
 */
export class MeshDeformationRendererStub implements ISpriteRenderer {
  readonly id = 'mesh-deform' as const
  readonly implemented = false

  renderFrame(): RenderedFrameOutput {
    throw new Error(
      'MeshDeformationRenderer is an extension interface reserved for post-v0.1 and is not implemented yet. Use renderer: "pixel".',
    )
  }
}
