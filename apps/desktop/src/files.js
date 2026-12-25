// Which paths the shell opens and where it writes. No Electron here, so it can be tested.
import path from 'node:path'

/** Keep in step with apps/web/src/platform/formats.ts (a test compares them). */
export const OPENABLE = [
  '3fr', 'arw', 'cr2', 'cr3', 'crw', 'dng', 'erf', 'fff', 'iiq', 'kdc', 'mef', 'mos', 'mrw', 'nef', 'nrw', 'orf', 'pef', 'raf',
  'raw', 'rw2', 'rwl', 'sr2', 'srf', 'srw', 'x3f', 'jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff', 'heic', 'heif', 'avif', 'json',
]

export const isOpenable = file => OPENABLE.includes(path.extname(file).slice(1).toLowerCase())

/**
 * Files named on the command line (double click and "Open with" on Windows and Linux).
 * Switches and anything that is not an existing picture or film file are ignored.
 */
export function filesFromArgv(argv, cwd, isFile) {
  return argv.slice(1)
    .filter(argument => !argument.startsWith('-') && isOpenable(argument))
    .map(argument => path.resolve(cwd, argument))
    .filter(isFile)
}

/** A bare file name that every system accepts; folders in it are dropped. */
export function safeFileName(name) {
  const clean = path.basename(String(name).replace(/\\/g, '/')).replace(/[:*?"<>|\u0000-\u001f]+/g, '-').replace(/^\.+/, '').trim()
  return clean || 'bromsilber'
}

/** Never overwrite: "frame.jpg", "frame (2).jpg", … */
export function freePath(folder, name, exists) {
  const extension = path.extname(name)
  const stem = name.slice(0, name.length - extension.length)
  let candidate = path.join(folder, name)
  for (let n = 2; exists(candidate); n++) candidate = path.join(folder, `${stem} (${n})${extension}`)
  return candidate
}
