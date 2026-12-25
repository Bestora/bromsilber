import lightSources from '../../../../data/spectra/light-sources.json' with { type: 'json' }
import filters from '../../../../data/spectra/filters.json' with { type: 'json' }
import { onGrid } from './grid.ts'
import { unitLuminance } from './tables.ts'

/** Measured light sources and filters. Sources and accuracy: docs/research/scanners-and-enlargers.md. */
export interface LibraryItem { id: string; name: string }
/** kind 'filter': on the lens. 'lamp-filter': in an enlarger. 'sensor': response of a scanner channel. 'infrared': no curve. */
type Entry = LibraryItem & { kind: string; nm?: number[]; value?: number[] }

function spectrum(entries: Entry[], kind: string, id: string): Float64Array {
  const entry = entries.find(e => e.id === id)
  if (!entry) throw new Error(`Unknown ${kind} '${id}'`)
  const { nm, value } = entry
  // Infrared filters are listed without a curve: they pass nothing below the end of the wavelength grid.
  if (!nm || !value) throw new Error(`Unsupported ${kind} '${id}': infrared, the model ends at 730 nm`)
  return onGrid(nm.map((x, i) => [x, value[i]]))
}

const items = (entries: Entry[]): LibraryItem[] => entries.map(({ id, name }) => ({ id, name }))

/** Spectral power on GRID, scaled so that ∫ L·ȳ dλ = 1. */
export const lightSource = (id: string): Float64Array => unitLuminance(spectrum(lightSources, 'light source', id))

/** Transmittance 0..1 on GRID (kind 'sensor': relative response). Throws on unknown and on infrared filters. */
export const filter = (id: string): Float64Array => spectrum(filters, 'filter', id)

export const listLightSources = (): LibraryItem[] => items(lightSources)
/** Filters that can be put on the lens. */
export const listFilters = (): LibraryItem[] => items(filters.filter(f => f.kind === 'filter'))
