// Screenshot of a page in headless Chromium with WebGPU (software). Prints console errors.
// node tools/shots/shot.mjs <url> <out.png> [--size 1280x800] [--phone] [--dpr 1] [--theme safelight] [--wait 800] [--full] [--do script.mjs]
// The optional script exports `default async (page, { shot }) => {}`; `shot(name)` saves <out>-<name>.png.
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

const [url, out, ...rest] = process.argv.slice(2)
const opt = Object.fromEntries(rest.flatMap((a, i) => (a.startsWith('--') ? [[a.slice(2), rest[i + 1]?.startsWith('--') || rest[i + 1] === undefined ? true : rest[i + 1]]] : [])))
const phone = Boolean(opt.phone)
const [width, height] = String(opt.size ?? (phone ? '390x844' : '1280x800')).split('x').map(Number)
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--no-sandbox', '--disable-dev-shm-usage'] })
const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: Number(opt.dpr ?? (phone ? 2 : 1)), hasTouch: phone, isMobile: phone, colorScheme: 'light', reducedMotion: 'reduce' })
if (opt.theme) await context.addInitScript(t => { try { localStorage.setItem('theme', t) } catch {} addEventListener('DOMContentLoaded', () => { document.documentElement.dataset.theme = t }) }, opt.theme)
const page = await context.newPage()
let errors = 0
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') { errors += m.type() === 'error'; console.log(`[${m.type()}] ${m.text().slice(0, 400)}`) } })
page.on('pageerror', e => { errors++; console.log(`[exception] ${String(e.stack ?? e).slice(0, 600)}`) })
page.setDefaultTimeout(30000)
try {
  await page.goto(url, { waitUntil: 'load' })
  await page.waitForTimeout(Number(opt.wait ?? 800))
  const shot = async name => { const file = out.replace(/\.png$/, `-${name}.png`); await page.screenshot({ path: file, fullPage: Boolean(opt.full) }); console.log('saved', file) }
  if (opt.do) await (await import(pathToFileURL(path.resolve(String(opt.do))).href)).default(page, { shot, context })
  await page.screenshot({ path: out, fullPage: Boolean(opt.full) })
  console.log('saved', out, errors ? `(${errors} errors)` : '')
} catch (e) { console.log('FAILED', e.message); process.exitCode = 1 }
await browser.close()
