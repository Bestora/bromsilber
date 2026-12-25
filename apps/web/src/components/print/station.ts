/** The state the panel and the stage share. One station per app, remembered between visits. */
import { computed, reactive, ref, shallowRef, watch } from 'vue'
import type { Sheet } from './geometry.ts'
import { mediumOf, printerOf, restoreSetup, type PrintSetup } from './options.ts'
import { defaultFileSetup, normalise, type FileSetup } from './files.ts'
import { indexedLibrary, type ColourLibrary, type StoredCalibration, type StoredProfile } from './library.ts'
import type { Conversion } from './pipeline.ts'

const STORAGE = 'bromsilber.paper-station'

function load(): { setup: PrintSetup; file: FileSetup } {
  let stored: { setup?: unknown; file?: Partial<FileSetup> } = {}
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE) ?? '{}')
  } catch {
    // Private browsing or a damaged entry: start with the defaults.
  }
  return { setup: restoreSetup(stored.setup), file: normalise({ ...defaultFileSetup(), ...stored.file }) }
}

const initial = load()
export const setup = reactive<PrintSetup>(initial.setup)
export const file = reactive<FileSetup>(initial.file)

watch([setup, file], () => {
  try {
    localStorage.setItem(STORAGE, JSON.stringify({ setup, file }))
  } catch {
    // Storage full or blocked; the choices just do not survive a reload.
  }
}, { deep: true })

export const printer = computed(() => printerOf(setup))
export const medium = computed(() => mediumOf(setup))

/* ------------------------------------------------------------------ what the stage worked out, for the panel */

/** Stages in the picture area. Without one, the panel shows its own small preview. */
export const stages = ref(0)

export const sheet = shallowRef<Sheet>()
/** Page of the contact sheet or of a long grid, as the index of the first picture on each page. */
export const pageStarts = shallowRef<number[]>([0])
export const page = ref(0)
export const outOfGamut = ref<number>()
/** Something outside the output buttons asks for one of them, e.g. the quick setup; a new object each time. */
export const outputRequest = shallowRef<{ action: 'print' | 'share' }>()

/* ------------------------------------------------------------------ own profiles and calibrations */

let library: ColourLibrary = indexedLibrary()
export const profiles = shallowRef<StoredProfile[]>([])
export const calibrations = shallowRef<StoredCalibration[]>([])

export async function refreshLibrary(): Promise<void> {
  try {
    ;[profiles.value, calibrations.value] = await Promise.all([library.profiles(), library.calibrations()])
  } catch {
    // No IndexedDB (some private windows): the station works without own colour data.
  }
}

export function useLibraryBackend(other: ColourLibrary): void {
  library = other
  void refreshLibrary()
}

export async function addProfile(profile: StoredProfile): Promise<void> {
  await library.putProfile(profile)
  await refreshLibrary()
  setup.colour = `profile:${profile.id}`
}

export async function addCalibration(calibration: StoredCalibration): Promise<void> {
  await library.putCalibration(calibration)
  await refreshLibrary()
  setup.colour = `calibration:${calibration.id}`
}

export async function removeColour(kind: 'profile' | 'calibration', id: string): Promise<void> {
  await library.remove(kind, id)
  if (setup.colour === `${kind}:${id}`) setup.colour = 'printer'
  await refreshLibrary()
}

/** The chosen colour route. Anything that no longer exists falls back to the printer's own. */
export const conversion = computed<Conversion>(() => {
  const [kind, id] = setup.colour.split(':')
  if (kind === 'profile') {
    const found = profiles.value.find((p) => p.id === id)
    if (found) return { kind: 'profile', id: found.id, bytes: found.bytes, intent: setup.intent }
  }
  if (kind === 'calibration') {
    const found = calibrations.value.find((c) => c.id === id)
    if (found) return { kind: 'calibration', id: found.id, calibration: found.calibration, proof: found.proof }
  }
  return { kind: 'printer' }
})
