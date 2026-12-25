// Serving the built web app from disk under bromsilber://app/. No Electron here, so it can be tested.
import path from 'node:path'

const TYPES = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json',
  webmanifest: 'application/manifest+json',
  wasm: 'application/wasm',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
  woff2: 'font/woff2',
  txt: 'text/plain; charset=utf-8',
}

export const contentType = file => TYPES[path.extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream'

/** Only the app's own files run; nothing is loaded from the network. */
export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  "connect-src 'self' blob: data:",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ')

export const headersFor = file => ({
  'content-type': contentType(file),
  'content-security-policy': CSP,
  'x-content-type-options': 'nosniff',
  // Cross-origin isolation, for WebAssembly threads.
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-embedder-policy': 'require-corp',
})

/** The file for a request path, or null when the path tries to leave the folder. */
export function assetPath(root, pathname) {
  let decoded
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null
  }
  if (decoded.includes('\0')) return null
  const file = path.resolve(root, `.${path.posix.join('/', decoded.replace(/\\/g, '/'))}`)
  const inside = path.relative(root, file)
  if (inside.startsWith('..') || path.isAbsolute(inside)) return null
  return inside ? file : path.join(root, 'index.html')
}
