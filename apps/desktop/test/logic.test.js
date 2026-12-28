import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { assetPath, contentType, CSP } from '../src/assets.js'
import { filesFromArgv, freePath, OPENABLE, safeFileName } from '../src/files.js'
import { menuTemplate } from '../src/menu.js'
import { checkJob, needsTurn, printDocument, printOptions } from '../src/print.js'
import { IMAGE_EXTENSIONS, RAW_EXTENSIONS } from '../../web/src/platform/formats.ts'

const root = path.resolve('/srv/web')

test('the shell opens what the web app takes in', () => {
  assert.deepEqual([...OPENABLE].sort(), [...RAW_EXTENSIONS, ...IMAGE_EXTENSIONS, 'json'].sort())
})

test('requests stay inside the web folder', () => {
  assert.equal(assetPath(root, '/'), path.join(root, 'index.html'))
  assert.equal(assetPath(root, '/assets/a.js'), path.join(root, 'assets/a.js'))
  for (const attack of ['/../../etc/passwd', '/%2e%2e/%2e%2e/etc/passwd', '/..%2f..%2fetc', '/assets/..%5c..%5c..%5cx']) {
    const file = assetPath(root, attack)
    assert.ok(file === null || file.startsWith(root + path.sep), `${attack} → ${file}`)
  }
  assert.equal(assetPath(root, '/%00'), null)
  assert.equal(assetPath(root, '/%zz'), null)
})

test('WebAssembly gets its type, and the policy allows compiling it but no eval', () => {
  assert.equal(contentType('x/libraw.wasm'), 'application/wasm')
  assert.match(CSP, /'wasm-unsafe-eval'/)
  assert.doesNotMatch(CSP, /'unsafe-eval'/)
})

test('only existing pictures and films are taken from the command line', () => {
  const argv = ['/usr/bin/bromsilber', '--ozone-platform=x11', 'a.CR3', '/pics/b.dng', 'notes.txt', 'missing.jpg', 'my.film.json']
  const files = filesFromArgv(argv, '/home/me', file => !file.includes('missing'))
  assert.deepEqual(files, ['/home/me/a.CR3', '/pics/b.dng', '/home/me/my.film.json'].map(f => path.resolve(f)))
})

test('file names cannot name a folder and never overwrite', () => {
  assert.equal(safeFileName('../../etc/frame: 1?.jpg'), 'frame- 1-.jpg')
  assert.equal(safeFileName('..\\..\\boot.ini'), 'boot.ini')
  assert.equal(safeFileName('...'), 'bromsilber')
  const taken = new Set([path.join('/d', 'f.jpg'), path.join('/d', 'f (2).jpg')])
  assert.equal(freePath('/d', 'f.jpg', p => taken.has(p)), path.join('/d', 'f (3).jpg'))
})

const sheet = { data: new ArrayBuffer(8), mimeType: 'image/jpeg', widthMm: 100, heightMm: 148 }

test('a print job is checked and turns the page for a landscape picture', () => {
  const job = checkJob(sheet)
  assert.equal(job.printWidthMm, 100)
  assert.equal(needsTurn(job, { width: 3000, height: 2000 }), true)
  assert.equal(needsTurn(job, { width: 2000, height: 3000 }), false)
  assert.equal(needsTurn(job, { width: 2000, height: 2000 }), false)
  assert.throws(() => checkJob({ ...sheet, mimeType: 'text/html' }))
  assert.throws(() => checkJob({ ...sheet, widthMm: Number.NaN }))
  assert.throws(() => checkJob({ ...sheet, data: 'x' }))
})

test('the page is exactly the paper', () => {
  const job = checkJob({ ...sheet, printWidthMm: 90, printHeightMm: 138 })
  assert.deepEqual(printOptions(job, true).pageSize, { width: 100000, height: 148000 })
  assert.equal(printOptions(job, true).landscape, true)
  assert.match(printDocument(job, false), /@page \{ size: 100mm 148mm; margin: 0 \}[\s\S]*left: 5mm; top: 5mm; width: 90mm; height: 138mm/)
  assert.match(printDocument(job, true), /size: 148mm 100mm[\s\S]*width: 138mm; height: 90mm/)
})

test('a margin that differs between the ends is kept on the page', () => {
  const thick = { ...sheet, widthMm: 210, heightMm: 297, printWidthMm: 204, printHeightMm: 274, printTopMm: 3 }
  assert.match(printDocument(checkJob(thick), false), /left: 3mm; top: 3mm; width: 204mm; height: 274mm/)
  assert.throws(() => checkJob({ ...thick, printTopMm: -1 }))
})

test('the menu speaks German and sends commands', () => {
  const sent = []
  const menu = menuTemplate({ language: 'de', send: command => sent.push(command), open: () => {} })
  assert.equal(menu[0].label, 'Datei')
  const view = menu.find(entry => entry.label === 'Ansicht').submenu
  for (const item of view) item.click?.()
  assert.deepEqual(sent, ['roll', 'film', 'expose', 'develop', 'print', 'paper', 'lab', 'safelight'])
  assert.equal(menuTemplate({ language: 'fr', send() {}, open() {} })[0].label, 'File')
})

test('the menu names the stations as the app does', () => {
  for (const language of ['en', 'de']) {
    const shell = JSON.parse(readFileSync(new URL(`../../web/src/locales/${language}/shell.json`, import.meta.url), 'utf8'))
    const view = menuTemplate({ language, send() {}, open() {} })[2].submenu
    const labels = view.filter(entry => entry.click).map(entry => entry.label)
    const names = [shell.nav.roll, ...['film', 'expose', 'develop', 'print', 'paper'].map(station => shell.station[station]), shell.nav.lab]
    assert.deepEqual(labels.slice(0, names.length), names)
  }
})
