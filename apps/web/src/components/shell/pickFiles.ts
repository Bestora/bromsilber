import { IMAGE_EXTENSIONS, RAW_EXTENSIONS } from '../../platform/formats.ts'
import { deliver } from '../../platform/incoming.ts'

/** Camera files, pictures and `.film.json`. */
export const ACCEPT = [...RAW_EXTENSIONS, ...IMAGE_EXTENSIONS, 'json'].map(extension => `.${extension}`).join(',')

/**
 * Opens the system's file dialog. Unless the caller takes the files itself, they go the same way as a drop or a share
 * (photos to the roll, films to the shelf). Phones get no filter: Android greys out RAW endings it has no type for, and `image/*` makes iOS
 * hand over a converted JPEG instead of the DNG.
 */
export function pickFiles(onFiles: (files: File[]) => void = files => deliver({ files, source: 'open' })): void {
  const input = document.createElement('input')
  input.type = 'file'
  input.multiple = true
  if (!matchMedia('(pointer: coarse)').matches) input.accept = ACCEPT
  // It has to be in the page: iOS and a busy garbage collector otherwise lose the answer.
  input.hidden = true
  input.addEventListener('cancel', () => input.remove())
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])]
    input.remove()
    if (files.length) onFiles(files)
  })
  document.body.append(input)
  input.click()
}
