/** Whole folders: dropped onto the table, or chosen with the folder button on a computer. */

/** Camera cards are nested DCIM/100CANON; deeper than this is not a photo folder. */
const MAX_DEPTH = 6
const MAX_FILES = 5000

export interface Gathered {
  files: File[]
  /** At least one folder was among them: side files are then passed over silently. */
  folder: boolean
}

async function walkEntry(entry: FileSystemEntry, out: File[], depth: number): Promise<void> {
  if (out.length >= MAX_FILES || entry.name.startsWith('.')) return
  if (entry.isFile) {
    out.push(await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject)))
  } else if (depth < MAX_DEPTH) {
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    // readEntries hands out a hundred at a time until it returns none.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
      if (!batch.length) break
      for (const child of batch) await walkEntry(child, out, depth + 1).catch(error => console.warn('Skipped', child.name, error))
    }
  }
}

/** Call directly in the drop handler: the browser empties the list once the handler returns. */
export async function filesFromDrop(data: DataTransfer): Promise<Gathered> {
  const entries = [...(data.items ?? [])].flatMap(item => (item.kind === 'file' ? [item.webkitGetAsEntry?.()] : []))
  const loose = [...data.files]
  if (!entries.some(entry => entry?.isDirectory)) return { files: loose, folder: false }
  const files: File[] = []
  for (const entry of entries) if (entry) await walkEntry(entry, files, 0).catch(() => {})
  return { files, folder: true }
}

interface DirectoryHandle {
  name: string
  values(): AsyncIterable<{ kind: 'file' | 'directory'; name: string; getFile?(): Promise<File> } & Partial<DirectoryHandle>>
}

export async function filesInFolder(folder: DirectoryHandle, out: File[] = [], depth = 0): Promise<File[]> {
  for await (const handle of folder.values()) {
    if (out.length >= MAX_FILES || handle.name.startsWith('.')) continue
    // One file or subfolder that cannot be opened must not cost the whole card.
    if (handle.kind === 'file') await handle.getFile!().then(file => out.push(file), error => console.warn('Skipped', handle.name, error))
    else if (depth < MAX_DEPTH) await filesInFolder(handle as DirectoryHandle, out, depth + 1).catch(error => console.warn('Skipped', handle.name, error))
  }
  return out
}

type DirectoryPicker = (options?: { id?: string; mode?: 'read' | 'readwrite' }) => Promise<DirectoryHandle & import('./saving.ts').Folder>

export const directoryPicker = (): DirectoryPicker | undefined => (globalThis as { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker

/** Opens the folder dialog; closing it calls neither function. Call from a click. */
export function pickFolder(onFiles: (files: File[]) => void, onError: () => void): void {
  const picker = directoryPicker()
  if (picker) {
    void picker({ id: 'bromsilber-import' })
      .then(folder => filesInFolder(folder))
      .then(onFiles)
      .catch(error => {
        if ((error as Error).name === 'AbortError') return
        console.warn('The folder could not be read', error)
        onError()
      })
    return
  }
  const input = document.createElement('input')
  input.type = 'file'
  input.multiple = true
  input.webkitdirectory = true
  // It has to be in the page: iOS and a busy garbage collector otherwise lose the answer.
  input.hidden = true
  input.addEventListener('cancel', () => input.remove())
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])]
    input.remove()
    onFiles(files)
  })
  document.body.append(input)
  input.click()
}
