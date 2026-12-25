import type { Points } from './common.ts'

/** Photographic paper or print film (`paper/1`). Grain-free: described by its curves. */
export interface PaperStock {
  schema: 'paper/1'
  id: string
  name: string
  maker?: string
  description?: string
  kind: 'color-paper' | 'bw-paper' | 'print-film'
  process: string
  /** 1 to 3 emulsions; index = lane. Variable-contrast paper: three emulsions that all make silver. */
  emulsions: PaperEmulsion[]
  /** Spectral density of the unexposed, processed paper relative to a perfect white diffuser. */
  dmin: Points
  surface: 'glossy' | 'luster' | 'matte' | 'film'
  /** Diffuse surface reflection added to everything, limits the black (0.005 glossy, 0.03 matte). */
  flare: number
  provenance?: { datasheets?: string[]; notes?: string }
}

export interface PaperEmulsion {
  label: string
  /** [nm, log10 S], absolute scale: log10 of reciprocal erg/cm² if known, otherwise relative. */
  sensitivity: Points
  /** [log10 exposure, amount]. Exposure = ∫ irradiance·10^sensitivity dλ·t in the units of `sensitivity`. Amount: 1 = peak density 1. */
  curve: Points
  /** Spectral density of the image substance, peak normalised to 1. */
  density: Points
}
