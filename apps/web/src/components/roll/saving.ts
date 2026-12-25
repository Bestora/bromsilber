/** Getting finished files out of the app: into a folder, through the share sheet, or as a download. Plain browser APIs. */

/** Chromium refuses a share with more than ten files or more than 50 MB; we stay inside both. */
export const SHARE_MAX_FILES = 10
export const SHARE_MAX_BYTES = 50 * 1024 * 1024

/** The next handful that fits into one share. A single file over the limit goes alone (the system then says no, and we download). */
export function shareBatch<T extends { size: number }>(files: readonly T[]): T[] {
  const batch: T[] = []
  let bytes = 0
  for (const file of files) {
    if (batch.length && (batch.length >= SHARE_MAX_FILES || bytes + file.size > SHARE_MAX_BYTES)) break
    batch.push(file)
    bytes += file.size
  }
  return batch
}

export interface Folder {
  name: string
  getFileHandle(name: string, options?: { create?: boolean }): Promise<{ createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }> }>
}

async function exists(folder: Folder, name: string): Promise<boolean> {
  try {
    await folder.getFileHandle(name)
    return true
  } catch (error) {
    // A folder with that name is also in the way.
    return (error as Error).name === 'TypeMismatchError'
  }
}

/** Writes without ever replacing a file that is already there: "name (2).jpg". Returns the name used. */
export async function writeInto(folder: Folder, fileName: string, blob: Blob): Promise<string> {
  const dot = fileName.lastIndexOf('.')
  const [stem, ending] = dot > 0 ? [fileName.slice(0, dot), fileName.slice(dot)] : [fileName, '']
  let name = fileName
  for (let n = 2; await exists(folder, name); n++) name = `${stem} (${n})${ending}`
  const handle = await folder.getFileHandle(name, { create: true })
  const stream = await handle.createWritable()
  await stream.write(blob)
  await stream.close()
  return name
}
