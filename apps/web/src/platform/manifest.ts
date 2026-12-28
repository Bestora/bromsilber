// The web app manifest and the settings of vite-plugin-pwa. Read by vite.config.ts at build time.
import type { Plugin } from 'vite'
import type { ManifestOptions, VitePWAOptions } from 'vite-plugin-pwa'
import { HANDLED_TYPES, SHARE_ACCEPT } from './formats.ts'
import { SHARE_ACTION, SHARE_FIELD } from './share-target.ts'

/** The dark room behind the pictures (`--card` and `--panel` in tokens.css). */
export const ROOM = '#141414'
/** The top bar; the window frame continues it (the running app follows the theme itself). */
export const PANEL = '#1f1f1f'

/**
 * The page may run and load only what came with it: a film or picture from a stranger cannot make it call home.
 * GitHub Pages sends no headers, so it travels in the page. A meta tag does not reach the workers the page starts from
 * files (engine, decoder, print): they are only held to this in the desktop shell, which sends it as a header.
 */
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

/** The picture a shared link shows. Only web crawlers fetch it, so it stays out of the offline copy. */
export const SOCIAL_IMAGE = { file: 'social.jpg', width: 1200, height: 630 }

const png = (file: string, size: number, purpose: 'any' | 'maskable' | 'monochrome') =>
  ({ src: `icons/${file}`, sizes: `${size}x${size}`, type: 'image/png', purpose })

/** All addresses are relative to the manifest, so the app works from any folder (GitHub Pages). */
export function webManifest(base: string): Partial<ManifestOptions> {
  return {
    id: base,
    name: 'bromsilber',
    short_name: 'bromsilber',
    description: 'Develop RAW photos on physically simulated film.',
    lang: 'en',
    start_url: '.',
    scope: '.',
    display: 'standalone',
    // No `orientation`: "any" would turn the app on Android even with the rotation lock on.
    background_color: ROOM,
    theme_color: PANEL,
    categories: ['photo', 'graphics'],
    icons: [
      png('icon-192.png', 192, 'any'),
      png('icon-512.png', 512, 'any'),
      { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      png('maskable-192.png', 192, 'maskable'),
      png('maskable-512.png', 512, 'maskable'),
      png('monochrome-512.png', 512, 'monochrome'),
    ],
    // Long press on the icon.
    shortcuts: [
      { name: 'Roll', url: './#/roll', icons: [png('icon-192.png', 192, 'any')] },
      { name: 'Emulsion lab', url: './#/lab', icons: [png('icon-192.png', 192, 'any')] },
    ],
    share_target: {
      action: SHARE_ACTION,
      method: 'POST',
      enctype: 'multipart/form-data',
      params: { files: [{ name: SHARE_FIELD, accept: SHARE_ACCEPT }] },
    },
    // JPEG is listed here only: HANDLED_TYPES are camera files to the rest of the app.
    file_handlers: [{ action: '.', accept: { ...HANDLED_TYPES, 'image/jpeg': ['.jpg', '.jpeg'] } }],
    // One window, so that two copies never work on the same roll. It has to be navigated, not merely focused: a
    // share arrives as a form POST, and Chromium drops its files when it only brings an open window to the front.
    // The queue picks up where it was after the reload.
    launch_handler: { client_mode: ['navigate-existing', 'auto'] },
  }
}

export function pwaOptions(base: string): Partial<VitePWAOptions> {
  return {
    strategies: 'injectManifest',
    srcDir: 'src/platform',
    filename: 'sw.ts',
    registerType: 'prompt',
    // The app registers the worker itself (platform/update.ts), and not inside the desktop shell.
    injectRegister: false,
    includeManifestIcons: false,
    manifest: webManifest(base),
    injectManifest: {
      rollupFormat: 'iife',
      // Everything the app can ask for: code, WebAssembly, film and printer data, fonts, scenes.
      globPatterns: ['**/*.{js,mjs,css,html,wasm,json,bin,dng,icc,cube,txt,woff2,png,jpg,jpeg,webp,avif,svg}'],
      globIgnores: [SOCIAL_IMAGE.file],
      maximumFileSizeToCacheInBytes: 64 * 1024 * 1024,
    },
  }
}

/**
 * Favicon, home screen icon and toolbar colour, added to index.html unless it brings its own. A build also gets the
 * content security policy (the dev server needs inline scripts and a socket) and, when `site` says where it will be
 * published, the address and picture for link previews: crawlers only take absolute ones.
 */
export function headTags(site?: string): Plugin {
  let base = '/'
  let build = false
  return {
    name: 'bromsilber:head-tags',
    configResolved(config) {
      base = config.base
      build = config.command === 'build'
    },
    transformIndexHtml(html) {
      const tags = []
      if (!/rel=["']icon["']/.test(html)) tags.push({ tag: 'link', attrs: { rel: 'icon', type: 'image/svg+xml', href: `${base}icon.svg` }, injectTo: 'head' as const })
      if (!/rel=["']apple-touch-icon["']/.test(html)) tags.push({ tag: 'link', attrs: { rel: 'apple-touch-icon', href: `${base}icons/apple-touch-icon.png` }, injectTo: 'head' as const })
      if (!/name=["']theme-color["']/.test(html)) tags.push({ tag: 'meta', attrs: { name: 'theme-color', content: PANEL }, injectTo: 'head' as const })
      // Before everything it has to govern.
      if (build) tags.push({ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' as const })
      if (site) {
        const address = `${site.replace(/\/+$/, '')}/`
        const property = (name: string, content: string) => ({ tag: 'meta', attrs: { property: name, content }, injectTo: 'head' as const })
        tags.push(
          property('og:url', address),
          property('og:image', `${address}${SOCIAL_IMAGE.file}`),
          property('og:image:width', `${SOCIAL_IMAGE.width}`),
          property('og:image:height', `${SOCIAL_IMAGE.height}`),
        )
      }
      return tags
    },
  }
}
