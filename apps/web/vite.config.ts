import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { headTags, pwaOptions } from './src/platform/manifest.ts'

// Where the app is served from: "/" locally and in the desktop shell, "/<repository>/" on GitHub Pages.
const base = `/${process.env.BASE_PATH ?? ''}/`.replace(/\/{2,}/g, '/')

export default defineConfig({
  base,
  plugins: [vue(), headTags(process.env.SITE_URL), VitePWA(pwaOptions(base))],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  worker: { format: 'es' },
  build: { target: 'es2023' },
  server: {
    // Several tools share one dev server: reload by hand instead of pushing updates.
    hmr: process.env.NO_HMR ? false : undefined,
    // SHARED_MODULES: working copies that share one node_modules folder outside of their own.
    fs: { allow: [fileURLToPath(new URL('../..', import.meta.url))], strict: !process.env.SHARED_MODULES },
  },
})
