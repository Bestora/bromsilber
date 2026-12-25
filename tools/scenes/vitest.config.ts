// The root configuration only picks up packages/ and apps/: run these with
//   npx vitest run --config tools/scenes/vitest.config.ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  root: new URL('.', import.meta.url).pathname,
  cacheDir: new URL('../../node_modules/.vite/scenes', import.meta.url).pathname,
  test: { include: ['*.test.ts'] },
})
