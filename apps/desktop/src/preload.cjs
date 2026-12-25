// The only door between the window and the system. Type of the object: apps/web/src/platform/desktop.ts.
const { contextBridge, ipcRenderer } = require('electron')

let filesListener
const early = []
ipcRenderer.on('files', (_event, files) => (filesListener ? filesListener(files) : early.push(files)))

contextBridge.exposeInMainWorld('bromsilberDesktop', {
  platform: process.platform,
  onFiles(listener) {
    filesListener = listener
    for (const files of early.splice(0)) listener(files)
    ipcRenderer.send('listening')
    return () => { filesListener = undefined }
  },
  onCommand(listener) {
    const forward = (_event, command) => listener(command)
    ipcRenderer.on('command', forward)
    return () => ipcRenderer.removeListener('command', forward)
  },
  chooseSaveTarget: name => ipcRenderer.invoke('choose-save', name),
  writeSaveTarget: (ticket, data) => ipcRenderer.invoke('write-save', ticket, data),
  print: job => ipcRenderer.invoke('print', job),
  setLanguage: language => ipcRenderer.send('language', language),
})
