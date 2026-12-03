import type {
  AnimationMetadata,
  DecompiledSprite,
  MotionDefinition,
  PartDefinitionSet,
  RgbaImage,
  SourceImageData,
  ValidationReport,
} from '../engine/core/types.ts'

/**
 * Optional extension hook contracts for integrating external skills, image generators,
 * segmentation services, or game-engine exporters without making them core dependencies.
 *
 * Core Sprite Recompiler works 100% without any of these adapters registered.
 */

export interface IExternalPartSegmenter {
  readonly id: string
  segmentParts(image: RgbaImage): Promise<PartDefinitionSet>
}

export interface IExternalInpainter {
  readonly id: string
  inpaintOccludedPart(
    decompiled: DecompiledSprite,
    partId: string,
  ): Promise<RgbaImage>
}

export interface IExternalVisualReviewer {
  readonly id: string
  reviewBundle(
    metadata: AnimationMetadata,
    report: ValidationReport,
  ): Promise<{ status: 'approved' | 'rejected'; notes: string[] }>
}

export interface IEngineExportAdapter {
  readonly targetEngine: string
  readonly implemented: boolean
  exportMetadata(metadata: AnimationMetadata, outDir: string): Promise<string[]>
}

export interface IExternalMotionDesigner {
  readonly id: string
  proposeMotion(source: SourceImageData, partIds: string[], actionName: string): Promise<MotionDefinition>
}
