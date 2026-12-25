/**
 * What the light table knows about the development queue beyond the roll store: which photos belong to this round, how long it will
 * take, and where the finished files go. Lives as long as the app, so that the round goes on while the person is in the darkroom.
 */
import { defineStore } from 'pinia'
import { computed, ref, shallowRef, watch } from 'vue'
import type { ExportOptions } from '../../contracts.ts'
import { download, safeFileName } from '../../platform/save.ts'
import { useRoll } from '../../stores/roll.ts'
import { developedFile, useRollFiles } from '../../stores/rollFiles.ts'
import { local, parse, provideServices, services } from '../../stores/services.ts'
import { blend, megapixels, secondsLeft } from './estimate.ts'
import { shareBatch, writeInto, type Folder } from './saving.ts'

export type Destination = { kind: 'download' } | { kind: 'share' } | { kind: 'folder'; folder: Folder }

export type Where = 'toShare' | 'shared' | 'inFolder' | 'folderFailed' | 'inDownloads' | 'saving'

/** What to tell the person about the finished files of a round. Never claim a file has arrived that has not. */
export function whereabouts(round: { kind: Destination['kind']; waiting: number; shared: number; written: number; folderFailed: boolean; downloaded: boolean }): Where {
  if (round.waiting) return 'toShare'
  if (round.kind === 'share') return round.downloaded ? 'inDownloads' : round.shared ? 'shared' : 'saving'
  if (round.kind === 'folder') return round.folderFailed ? 'folderFailed' : round.written ? 'inFolder' : 'saving'
  return 'inDownloads'
}

/** A finished picture waiting for the tap that opens the share sheet. */
export interface Waiting {
  id: string
  name: string
  size: number
  /** Only when the browser could not keep the result; normally it is read from storage again. */
  blob?: Blob
}

const SPEED_KEY = 'bromsilber.roll.speed'
const MIME: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', tif: 'image/tiff' }
const typeOf = (name: string) => MIME[name.slice(name.lastIndexOf('.') + 1)] ?? 'application/octet-stream'

/* The roll store hands each finished file to `services.saveFile`; the files of a round planned here take another way. */
const standard = services.saveFile
let route: typeof standard | undefined
provideServices({ saveFile: (blob, name, photoId) => (route ?? standard)(blob, name, photoId) })

export const useDeveloping = defineStore('roll-developing', () => {
  const roll = useRoll()

  const batch = ref<string[]>([])
  const finished = ref(new Set<string>())
  const plan = new Map<string, { destination: Destination; maxSide?: number }>()
  const outbox = ref<Waiting[]>([])
  const saved = ref<{ folder: string; files: number }>()
  const folderFailed = ref(false)
  /** The export folder, chosen once and kept while the app is open. */
  const folder = shallowRef<Folder>()
  const kind = ref<Destination['kind']>('download')
  const shared = ref(0)
  /** Sharing did not work out and the files were downloaded instead. */
  const downloaded = ref(false)
  const speed = ref(parse<number | undefined>(local.get(SPEED_KEY), undefined))

  /* ---- where the files go ---- */
  let writing: Promise<unknown> = Promise.resolve()

  function send(id: string, destination: Exclude<Destination, { kind: 'download' }>, blob: Blob, name: string): void {
    if (destination.kind === 'folder') {
      // One after the other, or two files of the same name would both find it free.
      writing = writing
        .then(() => writeInto(destination.folder, safeFileName(name), blob))
        .then(() => void (saved.value = { folder: destination.folder.name, files: (saved.value?.files ?? 0) + 1 }))
        .catch(error => {
          console.warn('The folder cannot be written; downloading instead', error)
          folderFailed.value = true
          download(blob, name)
        })
    } else {
      const stored = useRollFiles().extras.get(id)?.resultName === name
      outbox.value = [...outbox.value.filter(w => w.id !== id), { id, name, size: blob.size, blob: stored ? undefined : blob }]
    }
  }

  route = (blob, name, id) => {
    const destination = id ? plan.get(id)?.destination : undefined
    if (!id || !destination || destination.kind === 'download') return void download(blob, name)
    send(id, destination, blob, name)
  }

  /* ---- following the queue ---- */
  const started = new Map<string, number>()
  const before = new Map<string, string>()
  const busy = (status: string | undefined) => status === 'queued' || status === 'developing'

  watch(
    () => roll.photos.map(p => `${p.id} ${p.status}`).join(),
    () => {
      const present = new Set<string>()
      for (const photo of roll.photos) {
        present.add(photo.id)
        const was = before.get(photo.id)
        if (was === photo.status) continue
        before.set(photo.id, photo.status)
        if (photo.status === 'developing') started.set(photo.id, Date.now())
        if (busy(photo.status)) {
          if (!busy(was)) join([photo.id])
        } else if (busy(was)) {
          const start = started.get(photo.id)
          if (was === 'developing' && photo.status === 'ready' && start) {
            speed.value = blend(speed.value, (Date.now() - start) / 1000 / megapixels(photo, plan.get(photo.id)?.maxSide))
            local.set(SPEED_KEY, JSON.stringify(speed.value))
          }
          finished.value = new Set(finished.value).add(photo.id)
        }
      }
      if (batch.value.some(id => !present.has(id))) batch.value = batch.value.filter(id => present.has(id))
      if (outbox.value.some(w => !present.has(w.id))) outbox.value = outbox.value.filter(w => present.has(w.id))
    },
    { immediate: true },
  )

  /** Adds photos to the running round, or begins a new one when the last is done. */
  function join(ids: string[]): void {
    if (batch.value.every(id => finished.value.has(id))) {
      batch.value = []
      finished.value = new Set()
      saved.value = undefined
      folderFailed.value = false
      shared.value = 0
      downloaded.value = false
    }
    const known = new Set(batch.value)
    batch.value = [...batch.value, ...ids.filter(id => !known.has(id))]
    if (ids.some(id => finished.value.has(id))) finished.value = new Set([...finished.value].filter(id => !ids.includes(id)))
  }

  function start(ids: string[], options: ExportOptions, destination: Destination): void {
    for (const id of ids) plan.set(id, { destination, maxSide: options.maxSide })
    join(ids)
    kind.value = destination.kind
    roll.queue(ids, options)
  }

  /** Takes pictures off the queue; they leave the round as if they had never been part of it. */
  function cancel(ids: string[]): void {
    for (const id of ids) {
      plan.delete(id)
      started.delete(id)
    }
    batch.value = batch.value.filter(id => !ids.includes(id))
    roll.unqueue(ids)
  }

  /* ---- what the panel shows ---- */
  const photos = computed(() => {
    const byId = new Map(roll.photos.map(p => [p.id, p]))
    return batch.value.flatMap(id => byId.get(id) ?? [])
  })
  const total = computed(() => batch.value.length)
  const done = computed(() => photos.value.filter(p => finished.value.has(p.id)).length)
  const running = computed(() => total.value > done.value)
  /** Still waiting or developing. */
  const remaining = computed(() => batch.value.filter(id => !finished.value.has(id)))
  const failed = computed(() => photos.value.filter(p => finished.value.has(p.id) && p.status === 'error'))
  const current = computed(() => photos.value.find(p => p.status === 'developing'))
  const progress = computed(() => (total.value ? (done.value + (current.value?.progress ?? 0)) / total.value : 0))
  const left = computed(() => {
    const waiting = photos.value
      .filter(p => !finished.value.has(p.id))
      .map(p => ({
        megapixels: megapixels(p, plan.get(p.id)?.maxSide),
        progress: p.status === 'developing' ? p.progress : 0,
        elapsed: p.status === 'developing' ? (Date.now() - (started.get(p.id) ?? Date.now())) / 1000 : 0,
      }))
    return secondsLeft(waiting, speed.value)
  })

  /* ---- sharing ---- */
  /** The files of the next share, read before the tap: the share sheet only opens straight after it. */
  const ready = shallowRef<File[]>([])
  const readyIds = shallowRef<string[]>([])
  let reading = 0
  watch(outbox, async waiting => {
    const ticket = ++reading
    const next = shareBatch(waiting)
    const files = await Promise.all(next.map(async w => {
      const blob = w.blob ?? (await developedFile(w.id))?.blob
      return blob && new File([blob], safeFileName(w.name), { type: typeOf(w.name) })
    }))
    if (ticket !== reading) return
    ready.value = files.filter(f => f !== undefined)
    readyIds.value = next.map(w => w.id)
  })

  let sharing = false
  /** Call from a click. Files the system refuses are downloaded instead, so nothing is lost. */
  async function share(): Promise<void> {
    const files = ready.value
    const ids = readyIds.value
    // A second tap while the sheet is opening would be refused by the system and end in downloads.
    if (!files.length || sharing) return
    sharing = true
    try {
      if (!navigator.canShare?.({ files })) throw new Error('not shareable')
      await navigator.share({ files })
      shared.value += files.length
    } catch (error) {
      if ((error as Error).name === 'AbortError') return
      for (const file of files) download(file, file.name)
      downloaded.value = true
    } finally {
      sharing = false
    }
    ready.value = []
    outbox.value = outbox.value.filter(w => !ids.includes(w.id))
  }

  /** The way out when the share sheet is not wanted: every waiting file as a download. */
  async function downloadWaiting(): Promise<void> {
    const waiting = outbox.value
    outbox.value = []
    ready.value = []
    downloaded.value = true
    for (const { id, name, blob } of waiting) {
      const file = blob ?? (await developedFile(id))?.blob
      if (file) download(file, name)
    }
  }

  const where = computed(() =>
    whereabouts({ kind: kind.value, waiting: outbox.value.length, shared: shared.value, written: saved.value?.files ?? 0, folderFailed: folderFailed.value, downloaded: downloaded.value }),
  )

  /** Puts the finished round away. */
  function dismiss(): void {
    if (running.value) return
    batch.value = []
    finished.value = new Set()
    outbox.value = []
    saved.value = undefined
    plan.clear()
  }

  return { total, done, running, remaining, failed, current, progress, left, speed, outbox, ready, saved, folder, where, start, cancel, share, downloadWaiting, dismiss }
})
