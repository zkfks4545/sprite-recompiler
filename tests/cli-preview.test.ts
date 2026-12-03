import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startPreviewServer } from '../scripts/serve-preview.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'scripts', 'cli.ts')

test('CLI pipeline, analyze, decompile, validate, and standalone preview server work end-to-end', async () => {
  const tmpRoot = mkdtempSync(join(tmpdir(), 'sprite-recompiler-cli-'))
  const bundleDir = join(tmpRoot, 'knight-dist')

  try {
    // 1. pipeline
    const pipelineOut = execFileSync(
      process.execPath,
      [CLI, 'pipeline', join(ROOT, 'examples/knight-biped/project.json'), '--out', bundleDir],
      { encoding: 'utf-8' },
    )
    assert.match(pipelineOut, /Compiled "knight-biped"/)
    assert.ok(existsSync(join(bundleDir, 'sheet.png')))
    assert.ok(existsSync(join(bundleDir, 'preview-bundle.json')))

    // 2. analyze exported rest PNG
    const analyzeOut = execFileSync(
      process.execPath,
      [CLI, 'analyze', join(bundleDir, 'parts/_source.png')],
      { encoding: 'utf-8' },
    )
    const analysis = JSON.parse(analyzeOut)
    assert.equal(analysis.recommendedStrategy, 'direct-pixel-grid')

    // 3. decompile command
    const decompDir = join(tmpRoot, 'decomp')
    execFileSync(
      process.execPath,
      [
        CLI,
        'decompile',
        join(ROOT, 'examples/knight-biped/source.json'),
        '--rules',
        join(ROOT, 'examples/knight-biped/part-rules.json'),
        '--out',
        decompDir,
      ],
      { encoding: 'utf-8' },
    )
    assert.ok(existsSync(join(decompDir, 'head.png')))
    assert.ok(existsSync(join(decompDir, 'parts.json')))

    // 4. validate command
    const valOut = execFileSync(
      process.execPath,
      [CLI, 'validate', join(ROOT, 'examples/robo-hound/project.json')],
      { encoding: 'utf-8' },
    )
    const valReport = JSON.parse(valOut)
    assert.equal(valReport.summary.errors, 0)

    // 5. standalone preview server
    const server = await startPreviewServer(bundleDir, 0)
    try {
      const htmlRes = await fetch(server.url)
      assert.equal(htmlRes.status, 200)
      const html = await htmlRes.text()
      assert.match(html, /Sprite Recompiler/)

      const bundleRes = await fetch(`${server.url}bundle/preview-bundle.json`)
      assert.equal(bundleRes.status, 200)
      const previewBundle = await bundleRes.json()
      assert.equal(previewBundle.id, 'knight-biped')

      const sheetRes = await fetch(`${server.url}bundle/sheet.png`)
      assert.equal(sheetRes.status, 200)
      const sheetBytes = new Uint8Array(await sheetRes.arrayBuffer())
      assert.equal(sheetBytes[0], 137)
      assert.equal(sheetBytes[1], 80)
    } finally {
      server.close()
    }
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true })
  }
})
