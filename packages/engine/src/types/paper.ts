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
  /**
   * Stray light added to everything, on top of the measured densities. A reflection densitometer (45°/0°) already reads the
   * surface of glossy paper, so it is 0 there; for print film it is the veiling light in the cinema.
   */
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
