#!/usr/bin/env node
import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
}

function safeResolveUnder(rootDir: string, reqPath: string): string | null {
  const cleaned = normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, '')
  const full = resolve(rootDir, cleaned)
  if (!full.startsWith(resolve(rootDir))) return null
  return full
}

export function startPreviewServer(bundleDir: string, port = 4173): Promise<{ close: () => void; url: string }> {
  const scriptDir = dirname(fileURLToPath(import.meta.url))
  const previewDir = resolve(scriptDir, '../preview')
  const absBundleDir = resolve(bundleDir)

  if (!existsSync(join(absBundleDir, 'preview-bundle.json'))) {
    throw new Error(
      `No preview-bundle.json found in "${absBundleDir}". Run "node scripts/cli.ts pipeline <project.json> --out <dir>" first.`,
    )
  }

  return new Promise((resolvePromise, rejectPromise) => {
    const server = createServer((req, res) => {
      const urlPath = (req.url ?? '/').split('?')[0]

      let targetFile: string | null = null
      if (urlPath === '/' || urlPath === '/index.html') {
        targetFile = join(previewDir, 'index.html')
      } else if (urlPath.startsWith('/bundle/')) {
        targetFile = safeResolveUnder(absBundleDir, urlPath.slice('/bundle/'.length))
      } else {
        targetFile = safeResolveUnder(previewDir, urlPath.replace(/^\//, ''))
      }

      if (!targetFile || !existsSync(targetFile) || !statSync(targetFile).isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('Not found')
        return
      }

      const ext = extname(targetFile).toLowerCase()
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
      })
      res.end(readFileSync(targetFile))
    })

    server.on('error', rejectPromise)
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address()
      const actualPort = typeof addr === 'object' && addr ? addr.port : port
      const url = `http://127.0.0.1:${actualPort}/`
      console.log(`Sprite Recompiler Preview running at ${url}`)
      console.log(`Serving exported bundle from: ${absBundleDir}`)
      resolvePromise({
        url,
        close: () => server.close(),
      })
    })
  })
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))

if (isEntrypoint) {
  const bundleDir = process.argv[2]
  const port = process.argv[3] ? Number(process.argv[3]) : 4173
  if (!bundleDir) {
    console.error('Usage: node scripts/serve-preview.ts <exported-bundle-dir> [port]')
    process.exit(1)
  }
  startPreviewServer(resolve(bundleDir), port).catch((err) => {
    console.error(err instanceof Error ? err.message : String(err))
    process.exit(1)
  })
}
