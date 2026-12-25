/** Own colour data: loaded ICC profiles and measured calibrations, kept on this device. */
import { openDB, type IDBPDatabase } from 'idb'
import type { PrinterCalibration } from '@bromsilber/printing/calibration/fit'
import type { Sample } from '@bromsilber/printing/calibration/model'
import type { CalibrationProof } from './pipeline.ts'

export interface StoredProfile {
  id: string
  name: string
  bytes: Uint8Array
  addedAt: number
}

export interface StoredCalibration {
  id: string
  name: string
  calibration: PrinterCalibration
  /** The readings, kept so that a later version can fit them again. */
  samples: Sample[]
  proof: CalibrationProof
  addedAt: number
}

export interface ColourLibrary {
  profiles(): Promise<StoredProfile[]>
  calibrations(): Promise<StoredCalibration[]>
  putProfile(profile: StoredProfile): Promise<void>
  putCalibration(calibration: StoredCalibration): Promise<void>
  remove(kind: 'profile' | 'calibration', id: string): Promise<void>
}

export function indexedLibrary(name = 'bromsilber-print'): ColourLibrary {
  let db: Promise<IDBPDatabase> | undefined
  const open = () => (db ??= openDB(name, 1, {
    upgrade(database) {
      database.createObjectStore('profile', { keyPath: 'id' })
      database.createObjectStore('calibration', { keyPath: 'id' })
    },
  }))
  const byAge = <T extends { addedAt: number }>(list: T[]) => list.sort((a, b) => a.addedAt - b.addedAt)
  return {
    profiles: async () => byAge((await (await open()).getAll('profile')) as StoredProfile[]),
    calibrations: async () => byAge((await (await open()).getAll('calibration')) as StoredCalibration[]),
    putProfile: async (profile) => void (await (await open()).put('profile', profile)),
    putCalibration: async (calibration) => void (await (await open()).put('calibration', calibration)),
    remove: async (kind, id) => (await open()).delete(kind, id),
  }
}

/** The name an ICC file carries inside, read from its `desc` tag; the file name if there is none. */
export function profileName(bytes: Uint8Array, fileName: string): string {
  const fallback = fileName.replace(/\.(icc|icm)$/i, '')
  if (bytes.length < 132) return fallback
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const text = (at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length))
  const count = view.getUint32(128)
  for (let i = 0; i < count && 144 + 12 * i <= bytes.length; i++) {
    if (text(132 + 12 * i, 4) !== 'desc') continue
    const at = view.getUint32(136 + 12 * i)
    if (at + 28 > bytes.length) break
    let name = ''
    if (text(at, 4) === 'desc') name = text(at + 12, Math.max(0, view.getUint32(at + 8) - 1))
    else if (text(at, 4) === 'mluc') {
      const length = view.getUint32(at + 20)
      const offset = at + view.getUint32(at + 24)
      for (let c = 0; c + 1 < length && offset + c + 1 < bytes.length; c += 2) name += String.fromCharCode(view.getUint16(offset + c))
    }
    return name.replaceAll('\0', '').trim() || fallback
  }
  return fallback
}
