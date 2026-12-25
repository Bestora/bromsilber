// Just enough of Electron to run main.js in Node: records what the shell asks for and lets a test call it back.
import { EventEmitter } from 'node:events'

export const log = { loaded: [], sent: [], handlers: new Map(), external: [], dialogs: {}, printed: [], downloads: '/tmp' }

class Contents extends EventEmitter {
  send(channel, ...args) { log.sent.push([channel, ...args]) }
  setWindowOpenHandler(handler) { log.openHandler = handler }
  print(options, done) {
    log.printed.push(options)
    done(true, '')
  }
}

export class BrowserWindow {
  static all = []
  static getAllWindows() { return BrowserWindow.all }
  constructor(options) {
    this.options = options
    this.webContents = new Contents()
    BrowserWindow.all.push(this)
    app.emit('web-contents-created', {}, this.webContents)
  }
  once() {}
  on() {}
  show() {}
  focus() {}
  isMinimized() { return false }
  destroy() { BrowserWindow.all.splice(BrowserWindow.all.indexOf(this), 1) }
  async loadURL(url) { log.loaded.push(url) }
}

export const app = Object.assign(new EventEmitter(), {
  isPackaged: false,
  commandLine: { appendSwitch: () => {} },
  requestSingleInstanceLock: () => true,
  whenReady: () => Promise.resolve(),
  isReady: () => true,
  getLocale: () => 'de-DE',
  getPath: () => log.downloads,
  quit: () => { log.quit = true },
})
export const ipcMain = {
  on: (channel, handler) => log.handlers.set(channel, handler),
  handle: (channel, handler) => log.handlers.set(channel, handler),
}
export const protocol = {
  registerSchemesAsPrivileged: schemes => { log.schemes = schemes },
  handle: (scheme, handler) => { log.serve = handler },
}
export const session = {
  defaultSession: Object.assign(new EventEmitter(), {
    setPermissionRequestHandler: handler => { log.permission = handler },
    setPermissionCheckHandler: handler => { log.permissionCheck = handler },
  }),
}
export const dialog = {
  showOpenDialog: async () => log.dialogs.open ?? { canceled: true, filePaths: [] },
  showSaveDialog: async () => log.dialogs.save ?? { canceled: true },
  showErrorBox: (title, text) => { log.error = text },
}
export const Menu = { buildFromTemplate: template => template, setApplicationMenu: menu => { log.menu = menu } }
export const shell = { openExternal: async url => { log.external.push(url) } }
export const nativeImage = { createFromBuffer: () => ({ getSize: () => ({ width: 1800, height: 1200 }) }) }
