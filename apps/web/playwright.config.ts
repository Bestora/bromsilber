/**
 * End-to-end tests in the system's Chromium.
 *
 *   npm run e2e -- --project=desktop --project=phone    the interface with the stand-in engine (`?fake`), fast
 *   npm run e2e -- --project=real                       `@real`: the film simulation on the software rasteriser, slow
 *
 * The app is built and served for the run. `E2E_URL=http://127.0.0.1:5180` tests a server that is already running instead,
 * `E2E_PORT` moves the preview server, `CHROMIUM` names another browser. With `CI` set, the browser of
 * `npx playwright install chromium` is used.
 */
import { defineConfig } from '@playwright/test'

const running = process.env.E2E_URL
const port = Number(process.env.E2E_PORT ?? 4180)
const address = `http://127.0.0.1:${port}`

const desktop = { viewport: { width: 1280, height: 800 } }
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e/.results',
  // One browser at a time: the software rasteriser uses every core it gets.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  // A test that passes at the second try is reported as flaky, not hidden.
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  // 'github' writes what failed onto the page of the run, where it can be read without downloading the report.
  reporter: process.env.CI ? [['list'], ['github'], ['html', { outputFolder: 'e2e/.report', open: 'never' }]] : 'list',
  use: {
    baseURL: running ?? address,
    launchOptions: {
      // CI brings Playwright's own browser.
      executablePath: process.env.CHROMIUM ?? (process.env.CI ? undefined : '/usr/bin/chromium'),
      args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--no-sandbox', '--disable-dev-shm-usage'],
    },
    locale: 'en-US',
    colorScheme: 'light',
    contextOptions: { reducedMotion: 'reduce' },
    actionTimeout: 15_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', grepInvert: /@real/, use: desktop },
    { name: 'phone', grepInvert: /@real/, use: phone },
    { name: 'real', grep: /@real/, use: { ...desktop, actionTimeout: 120_000 }, timeout: 900_000, expect: { timeout: 180_000 } },
  ],
  webServer: running
    ? undefined
    : {
        command: `npx vite build --outDir e2e/.build --emptyOutDir && npx vite preview --outDir e2e/.build --host 127.0.0.1 --port ${port} --strictPort`,
        url: address,
        // Ports are not ours alone on a shared machine: never test whatever happens to answer there.
        reuseExistingServer: false,
        timeout: 300_000,
      },
})
