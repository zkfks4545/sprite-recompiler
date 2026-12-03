import type {
  CompiledClip,
  CompiledFrame,
  CompiledSpriteBundle,
  DecompiledSprite,
  MotionDefinition,
  RenderConfig,
  RigDefinition,
  Vec2,
} from '../core/types.ts'
import { validateMotionDefinition } from '../motion/index.ts'
import { resolveDefaultAnchor, transformRigPoint, validateRigDefinition } from '../rig/index.ts'
import {
  HighResRgbaRendererStub,
  MeshDeformationRendererStub,
  type ISpriteRenderer,
} from './interfaces.ts'
import { PixelRenderer } from './pixel-renderer.ts'

export {
  HighResRgbaRendererStub,
  MeshDeformationRendererStub,
} from './interfaces.ts'
export type { ISpriteRenderer, RenderedFrameOutput, RenderFrameInput } from './interfaces.ts'
export { PixelRenderer } from './pixel-renderer.ts'

export class RendererRegistry {
  private readonly renderers = new Map<string, ISpriteRenderer>()

  constructor() {
    this.register(new PixelRenderer())
    this.register(new HighResRgbaRendererStub())
    this.register(new MeshDeformationRendererStub())
  }

  register(renderer: ISpriteRenderer): void {
    this.renderers.set(renderer.id, renderer)
  }

  get(id: string): ISpriteRenderer {
    const renderer = this.renderers.get(id)
    if (!renderer) {
      throw new Error(`Unknown renderer "${id}". Registered renderers: ${Array.from(this.renderers.keys()).join(', ')}`)
    }
    return renderer
  }

  list(): Array<{ id: string; implemented: boolean }> {
    return Array.from(this.renderers.values()).map((r) => ({ id: r.id, implemented: r.implemented }))
  }
}

export class SpriteCompiler {
  readonly registry: RendererRegistry

  constructor(registry = new RendererRegistry()) {
    this.registry = registry
  }

  compile(
    decompiled: DecompiledSprite,
    rig: RigDefinition,
    motion: MotionDefinition,
    config: RenderConfig,
  ): CompiledSpriteBundle {
    const rigIssues = validateRigDefinition(rig, decompiled)
    if (rigIssues.length > 0) {
      throw new Error(`Rig validation failed: ${rigIssues.map((i) => i.message).join('; ')}`)
    }
    const motionErrors = validateMotionDefinition(motion)
    if (motionErrors.length > 0) {
      throw new Error(`Motion validation failed: ${motionErrors.join('; ')}`)
    }

    const renderer = this.registry.get(config.renderer)
    const frameWidth = decompiled.width + config.padding.left + config.padding.right
    const frameHeight = decompiled.height + config.padding.top + config.padding.bottom
    const flipX = Boolean(config.flipX)

    const rawAnchor = resolveDefaultAnchor(rig, decompiled.width, decompiled.height, config.padding)
    const anchor: Vec2 = flipX ? [frameWidth - 1 - rawAnchor[0], rawAnchor[1]] : rawAnchor

    const clips: CompiledClip[] = []
    const allFrames: CompiledFrame[] = []
    const attachments: Record<string, Record<string, Vec2[]>> = {}

    if (rig.attachments) {
      for (const attName of Object.keys(rig.attachments)) {
        attachments[attName] = {}
      }
    }

    let globalIndex = 0
    for (const clip of motion.clips) {
      const compiledFrames: CompiledFrame[] = []
      if (rig.attachments) {
        for (const attName of Object.keys(rig.attachments)) {
          attachments[attName][clip.name] = []
        }
      }

      for (let localIndex = 0; localIndex < clip.frames.length; localIndex++) {
        const frame = clip.frames[localIndex]
        const rendered = renderer.renderFrame({
          decompiled,
          rig,
          frame,
          config,
        })

        const vfxColors: string[] = []
        for (const v of frame.vfx ?? []) {
          vfxColors.push(v.color)
          if (v.type === 'slashArc') {
            if (v.highlightColor) vfxColors.push(v.highlightColor)
            if (v.outlineColor) vfxColors.push(v.outlineColor)
          } else if (v.type === 'burst' && v.coreColor) {
            vfxColors.push(v.coreColor)
          }
        }

        const compiled: CompiledFrame = {
          clipName: clip.name,
          localIndex,
          globalIndex,
          durationMs: frame.durationMs ?? clip.defaultFrameMs,
          events: frame.events ? [...frame.events] : [],
          hasVfx: Boolean(frame.vfx && frame.vfx.length > 0),
          vfxColors: vfxColors.length > 0 ? vfxColors : undefined,
          width: rendered.width,
          height: rendered.height,
          layer: rendered.layer,
          rgba: rendered.rgba,
        }
        compiledFrames.push(compiled)
        allFrames.push(compiled)
        globalIndex++

        if (rig.attachments) {
          for (const [attName, attSpec] of Object.entries(rig.attachments)) {
            const [ax, ay] = transformRigPoint(rig, attSpec.part, attSpec.point, frame, config.padding)
            attachments[attName][clip.name].push(flipX ? [frameWidth - 1 - ax, ay] : [ax, ay])
          }
        }
      }

      clips.push({
        name: clip.name,
        label: clip.label ?? clip.name,
        loop: clip.loop,
        frames: compiledFrames,
      })
    }

    return {
      id: rig.id,
      label: rig.label ?? rig.id,
      renderer: renderer.id,
      sourceWidth: decompiled.width,
      sourceHeight: decompiled.height,
      frameWidth,
      frameHeight,
      flipX,
      displayScale: config.displayScale ?? 1,
      anchor,
      clips,
      allFrames,
      attachments,
    }
  }
}
