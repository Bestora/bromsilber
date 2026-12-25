// The desktop shell: one window on the built web app, served by its own protocol, plus what a browser cannot do
// (files from the system, a native save dialog, printing on an exact page size). The window has no Node access.
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, protocol, session, shell } from 'electron'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { assetPath, CSP, headersFor } from './assets.js'
import { filesFromArgv, freePath, isOpenable, OPENABLE, safeFileName } from './files.js'
import { menuTemplate } from './menu.js'
import { checkJob, needsTurn, printDocument, printOptions } from './print.js'

const SCHEME = 'bromsilber'
const ORIGIN = `${SCHEME}://app`
const MAX_OPEN_BYTES = 1024 ** 3
const here = path.dirname(fileURLToPath(import.meta.url))
// Packaged: the build next to the program. In development: apps/web/dist, or another folder for a test.
const webRoot = app.isPackaged ? path.join(process.resourcesPath, 'web') : process.env.BROMSILBER_WEB_ROOT ?? path.join(here, '../../web/dist')

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
])

// WebGPU is on by default on Windows and macOS; Chromium on Linux still wants to be asked.
if (process.platform === 'linux' && !process.env.BROMSILBER_NO_VULKAN) {
  app.commandLine.appendSwitch('enable-unsafe-webgpu')
  app.commandLine.appendSwitch('enable-features', 'Vulkan,VulkanFromANGLE,DefaultANGLEVulkan')
  app.commandLine.appendSwitch('use-angle', 'vulkan')
}

let window
let listening = false
let language = 'en'
let toOpen = []
/** Save dialogs hand out a ticket; the window never sees or chooses a path. */
const tickets = new Map()
/** Pages being printed, by random name. */
const printJobs = new Map()

const isApp = url => url === ORIGIN || url.startsWith(`${ORIGIN}/`)
const fromApp = event => event.senderFrame?.url.startsWith(`${ORIGIN}/`) === true

function openExternal(url) {
  if (url.startsWith('https://')) void shell.openExternal(url)
}

async function readForWindow(file) {
  try {
    const info = await stat(file)
    if (!info.isFile() || info.size > MAX_OPEN_BYTES) return undefined
    const bytes = await readFile(file)
    return { name: path.basename(file), lastModified: Math.round(info.mtimeMs), data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }
  } catch (error) {
    dialog.showErrorBox('bromsilber', `${path.basename(file)}: ${error.message}`)
    return undefined
  }
}

async function sendFiles() {
  if (!listening || !window || !toOpen.length) return
  const paths = toOpen
  toOpen = []
  const files = (await Promise.all(paths.map(readForWindow))).filter(Boolean)
  if (files.length) window?.webContents.send('files', files)
}

function open(paths) {
  toOpen.push(...paths.filter(isOpenable))
  void sendFiles()
}

async function openDialog() {
  if (!window) return createWindow()
  const { canceled, filePaths } = await dialog.showOpenDialog(window, {
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'RAW, JPEG, .film.json', extensions: OPENABLE }, { name: '*', extensions: ['*'] }],
  })
  if (!canceled) open(filePaths)
}

function homepage() {
  try {
    return JSON.parse(readFileSync(path.join(here, '../package.json'), 'utf8')).homepage
  } catch {
    return undefined
  }
}

function buildMenu() {
  const url = homepage()
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate({
    language,
    mac: process.platform === 'darwin',
    development: !app.isPackaged,
    send: command => window?.webContents.send('command', command),
    open: () => void openDialog(),
    website: url ? () => openExternal(url) : undefined,
  })))
}

function createWindow() {
  listening = false
  const created = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 360,
    minHeight: 560,
    show: false,
    backgroundColor: '#777777',
    title: 'bromsilber',
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: false,
    },
  })
  window = created
  // Not through `window`: it is gone when the window was closed before its first picture.
  created.once('ready-to-show', () => created.show())
  created.on('closed', () => { window = undefined; listening = false })
  const contents = window.webContents
  // After a reload the new page has to say again that it listens.
  contents.on('did-start-navigation', details => { if (details.isMainFrame && !details.isSameDocument) listening = false })
  void window.loadURL(`${ORIGIN}/index.html`)
}

/** Holds for every page: it stays on the app, opens no window and embeds no webview. Web links go to the browser. */
function guardContents(contents) {
  contents.on('will-navigate', details => {
    if (isApp(details.url)) return
    details.preventDefault()
    openExternal(details.url)
  })
  contents.setWindowOpenHandler(({ url }) => {
    openExternal(url)
    return { action: 'deny' }
  })
  contents.on('will-attach-webview', event => event.preventDefault())
}

async function serve(request) {
  const url = new URL(request.url)
  if (url.host !== 'app') return new Response(null, { status: 404 })

  const [, area, id, part] = url.pathname.split('/')
  if (area === '__print') {
    const job = printJobs.get(id)
    if (!job) return new Response(null, { status: 404 })
    return part === 'picture'
      ? new Response(job.data, { headers: { 'content-type': job.mimeType } })
      : new Response(job.html, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP } })
  }

  const file = assetPath(webRoot, url.pathname)
  if (!file) return new Response(null, { status: 403 })
  try {
    return new Response(await readFile(file), { headers: headersFor(file) })
  } catch {
    return new Response('Not found', { status: 404 })
  }
}

async function print(request) {
  const job = checkJob(request)
  const bytes = Buffer.from(job.data)
  const picture = nativeImage.createFromBuffer(bytes).getSize()
  const turn = needsTurn(job, picture)
  const id = randomUUID()
  printJobs.set(id, { data: bytes, mimeType: job.mimeType, html: printDocument(job, turn) })
  const sheet = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } })
  try {
    // Resolves once the picture has loaded too.
    await sheet.loadURL(`${ORIGIN}/__print/${id}/page`)
    return await new Promise((resolve, reject) => {
      sheet.webContents.print(printOptions(job, turn), (success, reason) => {
        if (success) resolve(true)
        else if (/cancel/i.test(reason)) resolve(false)
        else reject(new Error(`Printing failed: ${reason}`))
      })
    })
  } finally {
    printJobs.delete(id)
    sheet.destroy()
  }
}

function connect() {
  ipcMain.on('listening', event => {
    if (!fromApp(event)) return
    listening = true
    void sendFiles()
  })
  ipcMain.on('language', (event, next) => {
    if (!fromApp(event) || next === language || (next !== 'en' && next !== 'de')) return
    language = next
    buildMenu()
  })
  ipcMain.handle('choose-save', async (event, name) => {
    if (!fromApp(event) || !window) throw new Error('Not allowed.')
    const fileName = safeFileName(name)
    const extension = path.extname(fileName).slice(1)
    const { canceled, filePath } = await dialog.showSaveDialog(window, {
      defaultPath: path.join(app.getPath('pictures'), fileName),
      filters: extension ? [{ name: extension.toUpperCase(), extensions: [extension] }] : [],
    })
    if (canceled || !filePath) return undefined
    const ticket = randomUUID()
    tickets.set(ticket, filePath)
    return ticket
  })
  ipcMain.handle('write-save', async (event, ticket, data) => {
    const target = tickets.get(ticket)
    if (!fromApp(event) || !target) throw new Error('Not allowed.')
    tickets.delete(ticket)
    await writeFile(target, new Uint8Array(data))
  })
  ipcMain.handle('print', (event, job) => {
    if (!fromApp(event)) throw new Error('Not allowed.')
    return print(job)
  })
}

function guardSession() {
  const allowed = new Set(['clipboard-sanitized-write', 'fullscreen', 'persistent-storage', 'screen-wake-lock'])
  session.defaultSession.setPermissionRequestHandler((_contents, permission, answer, details) => answer(allowed.has(permission) && isApp(details.requestingUrl)))
  session.defaultSession.setPermissionCheckHandler((_contents, permission, origin) => allowed.has(permission) && isApp(origin))
  // The batch queue hands over finished pictures as downloads: into the Downloads folder, without a dialog each.
  session.defaultSession.on('will-download', (_event, item) => {
    item.setSavePath(freePath(app.getPath('downloads'), safeFileName(item.getFilename()), existsSync))
  })
}

const isFile = file => {
  try { return statSync(file).isFile() } catch { return false }
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  // macOS announces files by event, possibly before the app is ready.
  app.on('open-file', (event, file) => {
    event.preventDefault()
    open([file])
    if (app.isReady() && !window) createWindow()
  })
  app.on('second-instance', (_event, argv, cwd) => {
    if (!window) createWindow()
    else {
      if (window.isMinimized()) window.restore()
      window.focus()
    }
    open(filesFromArgv(argv, cwd, isFile))
  })
  app.on('web-contents-created', (_event, contents) => guardContents(contents))
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })

  void app.whenReady().then(() => {
    language = app.getLocale().startsWith('de') ? 'de' : 'en'
    if (!existsSync(path.join(webRoot, 'index.html'))) {
      dialog.showErrorBox('bromsilber', `The web app is missing at ${webRoot}. Build it first: npm run build`)
      return app.quit()
    }
    protocol.handle(SCHEME, serve)
    guardSession()
    connect()
    buildMenu()
    open(filesFromArgv(process.argv, process.cwd(), isFile))
    createWindow()
    app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow() })
  })
}
