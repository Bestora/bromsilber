// Which files the app takes in. Used by the manifest, the service worker, the running app and the tests of the desktop shell.

/** Camera files LibRaw reads (the same list the file dialog offers). */
export const RAW_EXTENSIONS = [
  '3fr', 'arw', 'cr2', 'cr3', 'crw', 'dng', 'erf', 'fff', 'iiq', 'kdc', 'mef', 'mos', 'mrw', 'nef', 'nrw', 'orf', 'pef', 'raf',
  'raw', 'rw2', 'rwl', 'sr2', 'srf', 'srw', 'x3f',
] as const

/** Pictures a browser may be able to decode. Whether this one can is found out when the file is opened. */
export const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff', 'heic', 'heif', 'avif'] as const

/** What the installed app registers for with the operating system ("Open with"): MIME type → endings. */
export const HANDLED_TYPES: Record<string, string[]> = {
  'image/x-adobe-dng': ['.dng'],
  'image/x-canon-cr2': ['.cr2'],
  'image/x-canon-cr3': ['.cr3'],
  'image/x-nikon-nef': ['.nef'],
  'image/x-sony-arw': ['.arw'],
  'image/x-fuji-raf': ['.raf'],
  'image/x-olympus-orf': ['.orf'],
  'image/x-panasonic-rw2': ['.rw2'],
  'application/json': ['.film.json'],
}

/**
 * What the share sheet may hand over. Android matches by MIME type and often knows none for RAW files, hence
 * `application/octet-stream`: the app then looks at the ending and says so when it is something else.
 */
export const SHARE_ACCEPT: string[] = [
  'image/*',
  ...Object.keys(HANDLED_TYPES),
  'image/dng',
  'application/octet-stream',
  ...RAW_EXTENSIONS.map(extension => `.${extension}`),
  '.film.json',
]

export type FileKind = 'raw' | 'image' | 'film' | 'unsupported'

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
}

export function kindOf(file: { name: string; type?: string }): FileKind {
  const extension = extensionOf(file.name)
  const type = file.type ?? ''
  // Phones rename `.film.json` to all sorts of things; the film check reads the content anyway.
  if (extension === 'json' || type === 'application/json') return 'film'
  if ((RAW_EXTENSIONS as readonly string[]).includes(extension)) return 'raw'
  if (type !== 'application/json' && HANDLED_TYPES[type]) return 'raw'
  if (type === 'image/dng') return 'raw'
  if ((IMAGE_EXTENSIONS as readonly string[]).includes(extension)) return 'image'
  if (type.startsWith('image/') && type !== 'image/svg+xml' && type !== 'image/gif') return 'image'
  return 'unsupported'
}
