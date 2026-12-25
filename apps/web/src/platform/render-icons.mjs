// Renders the PNG icons from the SVG drawings with the system Chromium: `node apps/web/src/platform/render-icons.mjs`.
// A development script; nothing imports it, so it is not part of the app.
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const web = `${root}apps/web/public/`
const outputs = [
  ['icon.svg', `${web}icons/icon-192.png`, 192],
  ['icon.svg', `${web}icons/icon-512.png`, 512],
  ['icon.svg', `${web}icons/apple-touch-icon.png`, 180],
  ['icons/maskable.svg', `${web}icons/maskable-192.png`, 192],
  ['icons/maskable.svg', `${web}icons/maskable-512.png`, 512],
  ['icons/monochrome.svg', `${web}icons/monochrome-512.png`, 512],
  ['icon.svg', `${root}apps/desktop/build/icon.png`, 1024],
]

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', args: ['--no-sandbox'] })
const page = await browser.newPage()
for (const [source, target, size] of outputs) {
  const svg = await readFile(web + source, 'utf8')
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>*{margin:0;padding:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`)
  await writeFile(target, await page.screenshot({ omitBackground: true }))
  console.log(target.slice(root.length), size)
}
await browser.close()
