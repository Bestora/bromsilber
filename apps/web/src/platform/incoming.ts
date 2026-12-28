// Files that reach the app from outside: share sheet, "Open with", the desktop menu, or a drop next to everything.
import { desktopBridge } from './desktop.ts'
import { INCOMING_CACHE, SHARE_PARAM, takeSharedFiles, type ShareOutcome } from './share-target.ts'

export interface IncomingBatch {
  files: File[]
  source: 'share' | 'open' | 'drop'
  /** A share that brought nothing usable. */
  problem?: 'empty' | 'failed'
  /** To be called once the files are kept in the app, or refused: until then a share is still parked. */
  kept?: () => void
}
type Handler = (batch: IncomingBatch) => void

const handlers = new Set<Handler>()
let held: IncomingBatch[] = []

export function deliver(batch: IncomingBatch): void {
  if (!batch.files.length && !batch.problem) return
  if (!handlers.size) held.push(batch)
  else for (const handler of handlers) handler(batch)
}

/** Files that arrived before anyone listened are handed over at once. Returns the function that stops listening. */
export function onIncomingFiles(handler: Handler): () => void {
  handlers.add(handler)
  const early = held
  held = []
  for (const batch of early) handler(batch)
  return () => handlers.delete(handler)
}

interface LaunchQueue {
  setConsumer(consumer: (params: { files?: { getFile(): Promise<File> }[] }) => void): void
}

async function pickUpShare(): Promise<void> {
  const address = new URL(location.href)
  const outcome = address.searchParams.get(SHARE_PARAM) as ShareOutcome | null
  if (outcome) {
    address.searchParams.delete(SHARE_PARAM)
    history.replaceState(history.state, '', address)
  }
  if (!('caches' in globalThis)) return
  // Also without the parameter: a share the app could not pick up last time is still there.
  const { files, forget } = await takeSharedFiles(await caches.open(INCOMING_CACHE))
  const kept = () => void forget().catch(error => console.warn('Shared files stay parked', error))
  deliver({ files, source: 'share', problem: outcome === 'failed' ? 'failed' : outcome === 'empty' ? 'empty' : undefined, kept })
}

/** A drop nobody else took would make the browser leave the app to show the file. */
function catchDrops(): void {
  const carriesFiles = (event: DragEvent) => !event.defaultPrevented && event.dataTransfer?.types.includes('Files')
  window.addEventListener('dragover', event => {
    if (!carriesFiles(event)) return
    event.preventDefault()
    event.dataTransfer!.dropEffect = 'copy'
  })
  window.addEventListener('drop', event => {
    if (!carriesFiles(event)) return
    event.preventDefault()
    deliver({ files: [...event.dataTransfer!.files], source: 'drop' })
  })
}

let started = false

export function startIncoming(): void {
  if (started) return
  started = true
  void pickUpShare().catch(error => {
    console.error('Shared files could not be read', error)
    deliver({ files: [], source: 'share', problem: 'failed' })
  })
  ;(globalThis as { launchQueue?: LaunchQueue }).launchQueue?.setConsumer(async ({ files }) => {
    if (!files?.length) return
    const read = await Promise.allSettled(files.map(handle => handle.getFile()))
    deliver({ files: read.flatMap(result => (result.status === 'fulfilled' ? [result.value] : [])), source: 'open' })
  })
  desktopBridge()?.onFiles(files => {
    deliver({ files: files.map(file => new File([file.data], file.name, { lastModified: file.lastModified })), source: 'open' })
  })
  catchDrops()
}
