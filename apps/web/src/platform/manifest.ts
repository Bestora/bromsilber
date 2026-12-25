// The web app manifest and the settings of vite-plugin-pwa. Read by vite.config.ts at build time.
import type { Plugin } from 'vite'
import type { ManifestOptions, VitePWAOptions } from 'vite-plugin-pwa'
import { HANDLED_TYPES, SHARE_ACCEPT } from './formats.ts'
import { SHARE_ACTION, SHARE_FIELD } from './share-target.ts'

/** The 18 % grey card. */
export const CARD_GREY = '#777777'
/** The top bar; the window frame continues it (the running app follows the theme itself). */
export const PANEL_GREY = '#8f8f8f'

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
    orientation: 'any',
    background_color: CARD_GREY,
    theme_color: PANEL_GREY,
    categories: ['photo', 'graphics'],
    icons: [
      png('icon-192.png', 192, 'any'),
      png('icon-512.png', 512, 'any'),
      { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      png('maskable-192.png', 192, 'maskable'),
      png('maskable-512.png', 512, 'maskable'),
      png('monochrome-512.png', 512, 'monochrome'),
    ],
    share_target: {
      action: SHARE_ACTION,
      method: 'POST',
      enctype: 'multipart/form-data',
      params: { files: [{ name: SHARE_FIELD, accept: SHARE_ACCEPT }] },
    },
    file_handlers: [{ action: '.', accept: HANDLED_TYPES }],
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
      maximumFileSizeToCacheInBytes: 64 * 1024 * 1024,
    },
  }
}

/** Favicon, home screen icon and toolbar colour, added to index.html unless it brings its own. */
export function headTags(): Plugin {
  let base = '/'
  return {
    name: 'bromsilber:head-tags',
    configResolved(config) { base = config.base },
    transformIndexHtml(html) {
      const tags = []
      if (!/rel=["']icon["']/.test(html)) tags.push({ tag: 'link', attrs: { rel: 'icon', type: 'image/svg+xml', href: `${base}icon.svg` }, injectTo: 'head' as const })
      if (!/rel=["']apple-touch-icon["']/.test(html)) tags.push({ tag: 'link', attrs: { rel: 'apple-touch-icon', href: `${base}icons/apple-touch-icon.png` }, injectTo: 'head' as const })
      if (!/name=["']theme-color["']/.test(html)) tags.push({ tag: 'meta', attrs: { name: 'theme-color', content: PANEL_GREY }, injectTo: 'head' as const })
      return tags
    },
  }
}
