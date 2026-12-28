/**
 * Where the roll and own films live. A small interface with two implementations: IndexedDB (originals in the origin private file
 * system when the browser can write there) and memory, for tests and for browsers that refuse to store anything.
 */
import { openDB, type IDBPDatabase } from 'idb'

export type Table = 'photos' | 'films' | 'meta'

export interface AppStorage {
  all<T>(table: Table): Promise<T[]>
  get<T>(table: Table, key: string): Promise<T | undefined>
  put(table: Table, key: string, value: unknown): Promise<void>
  delete(table: Table, key: string): Promise<void>
  getBlob(key: string): Promise<Blob | undefined>
  putBlob(key: string, blob: Blob): Promise<void>
  deleteBlob(key: string): Promise<void>
  /** Calls back when nothing can be kept (and with `undefined` once it can again); at once if that is already known. */
  watchProblems?(report: (problem: StorageProblem | undefined) => void): void
}

/** `unavailable`: the roll lasts as long as the page. `blocked`: another tab holds the database and everything waits for it. */
export type StorageProblem = 'unavailable' | 'blocked'

export const isQuotaError = (error: unknown): boolean => (error as { name?: string } | undefined)?.name === 'QuotaExceededError'

export function memoryStorage(): AppStorage {
  const tables: Record<Table, Map<string, unknown>> = { photos: new Map(), films: new Map(), meta: new Map() }
  const blobs = new Map<string, Blob>()
  // Copies, as a database would give: a caller that changes an object later must save it again.
  const copy = <T>(v: T): T => structuredClone(v)
  return {
    all: async <T>(table: Table) => [...tables[table].values()].map(v => copy(v) as T),
    get: async <T>(table: Table, key: string) => copy(tables[table].get(key)) as T | undefined,
    put: async (table, key, value) => void tables[table].set(key, copy(value)),
    delete: async (table, key) => void tables[table].delete(key),
    getBlob: async key => blobs.get(key),
    putBlob: async (key, blob) => void blobs.set(key, blob),
    deleteBlob: async key => void blobs.delete(key),
  }
}

/** Originals are large; the file system keeps them out of the database. */
const inFileSystem = (key: string) => key.startsWith('file:')
const fileName = (key: string) => key.replace(/[^\w.-]+/g, '-')

async function originals(): Promise<FileSystemDirectoryHandle | undefined> {
  try {
    const root = await navigator.storage.getDirectory()
    return await root.getDirectoryHandle('originals', { create: true })
  } catch {
    return undefined
  }
}

/** False when the browser cannot write files here (older Safari, private windows): the database takes them then. */
async function writeFile(key: string, blob: Blob): Promise<boolean> {
  const folder = await originals()
  if (!folder) return false
  try {
    const handle = await folder.getFileHandle(fileName(key), { create: true })
    const stream = await handle.createWritable()
    await stream.write(blob)
    await stream.close()
    return true
  } catch (error) {
    await folder.removeEntry(fileName(key)).catch(() => {})
    if (isQuotaError(error)) throw error
    return false
  }
}

async function readFile(key: string): Promise<Blob | undefined> {
  const folder = await originals()
  try {
    return await (await folder?.getFileHandle(fileName(key)))?.getFile()
  } catch {
    return undefined
  }
}

/** What a call on a connection that is gone throws. iOS closes them on pages in the background. */
const LOST = new Set(['InvalidStateError', 'UnknownError'])

interface Connection {
  open(): Promise<IDBPDatabase>
  /** Forget this connection, unless a newer one has taken its place already. */
  drop(lost: Promise<IDBPDatabase>): void
}

function databaseStorage({ open, drop }: Connection): AppStorage {
  /** Every call here may safely be made twice: once more on a new connection when the old one turns out to be dead. */
  async function run<T>(work: (db: IDBPDatabase) => Promise<T>): Promise<T> {
    const connection = open()
    try {
      return await work(await connection)
    } catch (error) {
      if (!LOST.has((error as { name?: string } | undefined)?.name ?? '')) throw error
      drop(connection)
      return work(await open())
    }
  }
  return {
    all: async <T>(table: Table) => (await run(db => db.getAll(table))) as T[],
    get: async <T>(table: Table, key: string) => (await run(db => db.get(table, key))) as T | undefined,
    put: async (table, key, value) => void (await run(db => db.put(table, value, key))),
    delete: async (table, key) => run(db => db.delete(table, key)),
    async getBlob(key) {
      return (inFileSystem(key) ? await readFile(key) : undefined) ?? ((await run(db => db.get('blobs', key))) as Blob | undefined)
    },
    async putBlob(key, blob) {
      if (inFileSystem(key) && (await writeFile(key, blob))) return
      await run(db => db.put('blobs', blob, key))
    },
    async deleteBlob(key) {
      if (inFileSystem(key)) await (await originals())?.removeEntry(fileName(key)).catch(() => {})
      await run(db => db.delete('blobs', key))
    },
  }
}

export function browserStorage(name = 'bromsilber'): AppStorage {
  let problem: StorageProblem | undefined
  const watchers = new Set<(problem: StorageProblem | undefined) => void>()
  const report = (next: StorageProblem | undefined) => {
    problem = next
    watchers.forEach(watcher => watcher(next))
  }
  const watchProblems = (watcher: (problem: StorageProblem | undefined) => void) => {
    watchers.add(watcher)
    if (problem) watcher(problem)
  }
  if (typeof indexedDB === 'undefined') {
    problem = 'unavailable'
    return { ...memoryStorage(), watchProblems }
  }
  let opening: Promise<IDBPDatabase> | undefined
  const drop = (lost: Promise<IDBPDatabase>) => {
    if (opening !== lost) return
    opening = undefined
    void lost.then(db => db.close()).catch(() => {})
  }
  const database = (): Promise<IDBPDatabase> => {
    if (opening) return opening
    // Async, so that a browser that throws instead of rejecting is handled the same way.
    const connection: Promise<IDBPDatabase> = (async () => openDB(name, 1, {
      upgrade(db) {
        for (const store of ['photos', 'films', 'meta', 'blobs']) db.createObjectStore(store)
      },
      // An older version of the app in another tab has to let go first; until then every call waits.
      blocked: () => report('blocked'),
      // A newer version of the app in another tab: let go, reopen on the next call.
      blocking: () => drop(connection),
      terminated: () => drop(connection),
    }))()
    // A failure to open is not kept: the next call tries again.
    connection.catch(() => opening === connection && (opening = undefined))
    return (opening = connection)
  }

  // Some private windows refuse to open a database at all; then the roll lasts as long as the page.
  let chosen: Promise<AppStorage> | undefined
  const storage = () =>
    (chosen ??= database().then(
      () => (problem === 'blocked' && report(undefined), databaseStorage({ open: database, drop })),
      error => (console.warn('nothing can be saved on this device', error), report('unavailable'), memoryStorage()),
    ))
  return {
    watchProblems,
    all: async <T>(table: Table) => (await storage()).all<T>(table),
    get: async <T>(table: Table, key: string) => (await storage()).get<T>(table, key),
    put: async (table, key, value) => (await storage()).put(table, key, value),
    delete: async (table, key) => (await storage()).delete(table, key),
    getBlob: async key => (await storage()).getBlob(key),
    putBlob: async (key, blob) => (await storage()).putBlob(key, blob),
    deleteBlob: async key => (await storage()).deleteBlob(key),
  }
}
