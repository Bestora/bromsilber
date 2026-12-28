// The application menu, in the language of the app. Commands travel to the window; see platform/commands.ts.

const TEXT = {
  en: {
    file: 'File', open: 'Open…', edit: 'Edit', undo: 'Undo', redo: 'Redo', view: 'View', roll: 'Roll', film: 'Film',
    expose: 'Expose', develop: 'Develop', print: 'Print', paper: 'Paper', lab: 'Emulsion lab', safelight: 'Safelight',
    help: 'Help', website: 'Project website',
  },
  de: {
    file: 'Datei', open: 'Öffnen…', edit: 'Bearbeiten', undo: 'Rückgängig', redo: 'Wiederholen', view: 'Ansicht', roll: 'Rolle',
    film: 'Film', expose: 'Belichtung', develop: 'Entwicklung', print: 'Abzug', paper: 'Papier', lab: 'Emulsionslabor',
    safelight: 'Dunkelkammerlicht', help: 'Hilfe', website: 'Projektseite',
  },
}

export function menuTemplate({ language = 'en', mac = false, development = false, send, open, website }) {
  const t = TEXT[language] ?? TEXT.en
  const command = (name, accelerator) => ({ label: t[name], accelerator, click: () => send(name) })
  return [
    ...(mac ? [{ role: 'appMenu' }] : []),
    {
      label: t.file,
      submenu: [
        { label: t.open, accelerator: 'CmdOrCtrl+O', click: open },
        { type: 'separator' },
        { role: mac ? 'close' : 'quit' },
      ],
    },
    {
      label: t.edit,
      // The window sees these keys first; the menu only acts when it did not take them.
      submenu: [
        command('undo', 'CmdOrCtrl+Z'),
        command('redo', 'Shift+CmdOrCtrl+Z'),
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: t.view,
      submenu: [
        command('roll'),
        { type: 'separator' },
        command('film'),
        command('expose'),
        command('develop'),
        command('print'),
        command('paper'),
        { type: 'separator' },
        command('lab'),
        command('safelight'),
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { role: 'togglefullscreen' },
        ...(development ? [{ role: 'reload' }, { role: 'toggleDevTools' }] : []),
      ],
    },
    { role: 'windowMenu' },
    ...(website ? [{ label: t.help, role: 'help', submenu: [{ label: t.website, click: website }] }] : []),
  ]
}
