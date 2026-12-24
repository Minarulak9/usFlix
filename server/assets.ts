import type { RequestHandler } from 'express'
import { readdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { promisify } from 'node:util'
import { brotliCompress, constants, gzip } from 'node:zlib'

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}
const small = {
  br: (b: Buffer) =>
    promisify(brotliCompress)(b, { params: { [constants.BROTLI_PARAM_SIZE_HINT]: b.length } }),
  gzip: (b: Buffer) => promisify(gzip)(b, { level: 9 }),
}
type Way = keyof typeof small
type File = { type: string; bytes: Buffer; text: boolean; ready: Partial<Record<Way, Promise<Buffer>>> }

// The pages for guests. They are the same for everybody and travel through ngrok, so each one is
// compressed once and phones keep it. Only files that exist at the start can ever be asked for.
export function pages(folder: string): RequestHandler {
  const files = new Map<string, File>()
  let names: string[] = []
  try {
    names = readdirSync(folder, { recursive: true, encoding: 'utf8' })
  } catch {}
  for (const name of names) {
    const type = types[extname(name)]
    if (!type) continue
    files.set('/' + name.replaceAll('\\', '/'), {
      ...{ type, bytes: readFileSync(join(folder, name)), ready: {} },
      text: !/webp|png|woff/.test(type),
    })
  }
  return async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next()
    const path = req.path === '/' ? '/index.html' : req.path,
      file = files.get(path)
    if (!file) return next()
    // The name changes with the content, so this copy can never be outdated. The page that names
    // them is always asked for again.
    if (path.startsWith('/assets/')) res.set('Cache-Control', 'public, max-age=31536000, immutable')
    res.setHeader('Content-Type', file.type)
    let { bytes } = file
    if (file.text) {
      res.vary('Accept-Encoding')
      // Asked one by one, because browsers list the bigger one first.
      const way = (['br', 'gzip'] as Way[]).find((w) => req.acceptsEncodings(w))
      if (way) {
        bytes = await (file.ready[way] ??= small[way](bytes))
        res.set('Content-Encoding', way)
      }
    }
    res.setHeader('Content-Length', bytes.length)
    res.end(req.method === 'HEAD' ? undefined : bytes)
  }
}
