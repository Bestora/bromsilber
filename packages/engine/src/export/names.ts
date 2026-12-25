/** Names of exported files, valid on Windows, macOS, Linux and phones. */

/** File systems allow 255 bytes; this leaves room for " (2)" and the like that other programs append. */
const MAX_BYTES = 200
/** Films can be named by the user; this much of the name is kept. */
const MAX_FILM_BYTES = 80

/** Characters no file name may contain, plus control characters. */
const FORBIDDEN = /[\\/:*?"<>|\x00-\x1f\x7f]+/g

/** Windows refuses these names with any extension, also behind a further dot. */
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i

/** `text` cut between two characters to at most `max` bytes of UTF-8. */
function cut(text: string, max: number): string {
  const characters = [...text]
  while (new TextEncoder().encode(characters.join('')).length > max) characters.pop()
  return characters.join('').trim()
}

/**
 * `exportName('IMG_1234.CR3', 'Portra 400', 1, 'tif')` → "IMG_1234 Portra 400 push1.tif".
 * The source name keeps its spelling; folder and extension are removed.
 */
export function exportName(source: string, film: string, pushStops: number, extension: 'tif' | 'png' | 'jpg'): string {
  const photo = source.replace(/^.*[\\/]/, '').replace(/(?<=.)\.[^.]*$/, '')
  // one decimal is enough for third stops: push0.3
  const stops = Math.round(pushStops * 10) / 10
  const development = stops > 0 ? `push${stops}` : stops < 0 ? `pull${-stops}` : ''
  const clean = (text: string) => text.replace(FORBIDDEN, '-').replace(/\s+/g, ' ').trim()
  // a leading dot would hide the file
  const name = (clean(photo).replace(/^\.+/, '') || 'photo').replace(RESERVED, '$1_')
  const suffix = [cut(clean(film), MAX_FILM_BYTES), development].filter(Boolean).join(' ')
  const room = MAX_BYTES - new TextEncoder().encode(` ${suffix}`).length
  return `${[cut(name, room), suffix].filter(Boolean).join(' ')}.${extension}`
}
