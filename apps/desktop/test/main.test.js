// The main process against a stand-in for Electron: what it serves, what it refuses, how files travel.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

const stub = new URL('./electron-stub.js', import.meta.url).href
registerHooks({ resolve: (specifier, context, next) => (specifier === 'electron' ? { url: stub, shortCircuit: true } : next(specifier, context)) })

const folder = await mkdtemp(path.join(os.tmpdir(), 'bromsilber-desktop-'))
const raw = path.join(folder, 'frame.dng')
await writeFile(raw, 'raw bytes')
await writeFile(path.join(folder, 'index.html'), '<!doctype html>')
process.env.BROMSILBER_WEB_ROOT = folder
process.argv.push(raw)
after(() => rm(folder, { recursive: true, force: true }))

const { log, BrowserWindow } = await import(stub)
await import('../src/main.js')
await new Promise(resolve => setImmediate(resolve))

const event = { senderFrame: { url: 'bromsilber://app/index.html' } }
const stranger = { senderFrame: { url: 'https://example.com/' } }
const call = (channel, ...args) => log.handlers.get(channel)(...args)
const until = async condition => { for (let i = 0; i < 200 && !condition(); i++) await new Promise(r => setTimeout(r, 5)) }

test('the window is locked down', () => {
  const [window] = BrowserWindow.all
  const { contextIsolation, nodeIntegration, sandbox } = window.options.webPreferences
  assert.deepEqual({ contextIsolation, nodeIntegration, sandbox }, { contextIsolation: true, nodeIntegration: false, sandbox: true })
  assert.deepEqual(log.loaded, ['bromsilber://app/index.html'])
  assert.deepEqual(log.openHandler({ url: 'https://example.com/' }), { action: 'deny' })
  assert.deepEqual(log.external, ['https://example.com/'])
  let granted
  log.permission(null, 'geolocation', answer => (granted = answer), { requestingUrl: 'bromsilber://app/' })
  assert.equal(granted, false)
  log.permission(null, 'fullscreen', answer => (granted = answer), { requestingUrl: 'bromsilber://app/index.html' })
  assert.equal(granted, true)
  assert.equal(log.permissionCheck(null, 'fullscreen', 'bromsilber://app'), true)
  assert.equal(log.permissionCheck(null, 'fullscreen', 'bromsilber://apps.example'), false)
  assert.equal(log.menu[0].label, 'Datei')

  const leaves = url => {
    let stopped = false
    window.webContents.emit('will-navigate', { url, preventDefault: () => (stopped = true) })
    return stopped
  }
  assert.equal(leaves('bromsilber://app/index.html#/roll'), false)
  assert.equal(leaves('file:///etc/passwd'), true)
  assert.equal(leaves('https://example.org/'), true)
  assert.deepEqual(log.external, ['https://example.com/', 'https://example.org/'])
})

test('the protocol serves the build and nothing else', async () => {
  const page = await log.serve(new Request('bromsilber://app/index.html'))
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-security-policy'), /default-src 'self'/)
  assert.equal((await log.serve(new Request('bromsilber://app/%2e%2e%2fpackage.json'))).status === 200, false)
  assert.equal((await log.serve(new Request('bromsilber://other/index.html'))).status, 404)
})

test('a file from the command line waits until the window listens', async () => {
  assert.equal(log.sent.length, 0)
  call('listening', stranger)
  call('listening', event)
  await until(() => log.sent.length)
  const [channel, files] = log.sent[0]
  assert.equal(channel, 'files')
  assert.equal(files[0].name, 'frame.dng')
  assert.equal(Buffer.from(files[0].data).toString(), 'raw bytes')
})

test('saving goes through a ticket that works once, only for the app', async () => {
  const target = path.join(folder, 'out.jpg')
  log.dialogs.save = { canceled: false, filePath: target }
  await assert.rejects(async () => call('choose-save', stranger, 'x.jpg'))
  const ticket = await call('choose-save', event, 'x.jpg')
  await call('write-save', event, ticket, new TextEncoder().encode('jpeg').buffer)
  assert.equal(await readFile(target, 'utf8'), 'jpeg')
  await assert.rejects(async () => call('write-save', event, ticket, new ArrayBuffer(1)))
  await assert.rejects(async () => call('write-save', event, target, new ArrayBuffer(1)))
})

test('printing opens a bare page with the exact paper', async () => {
  const done = await call('print', event, { data: new ArrayBuffer(4), mimeType: 'image/jpeg', widthMm: 100, heightMm: 148 })
  assert.equal(done, true)
  assert.match(log.loaded.at(-1), /^bromsilber:\/\/app\/__print\/[0-9a-f-]+\/page$/)
  assert.deepEqual(log.printed[0].pageSize, { width: 100000, height: 148000 })
  assert.equal(log.printed[0].landscape, true)
  assert.equal(BrowserWindow.all.length, 1)
  assert.equal((await log.serve(new Request(log.loaded.at(-1)))).status, 404)
})
