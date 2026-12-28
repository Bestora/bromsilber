import cameraScan from '../../../../data/scanners/camera-scan.json' with { type: 'json' }
import drum from '../../../../data/scanners/drum.json' with { type: 'json' }
import filmScanner from '../../../../data/scanners/film-scanner.json' with { type: 'json' }
import flatbed from '../../../../data/scanners/flatbed.json' with { type: 'json' }
import minilab from '../../../../data/scanners/minilab.json' with { type: 'json' }
import type { Scanner } from '../contracts.ts'
import type { Mat3 } from '../types/common.ts'

export interface ScannerDefinition extends Scanner {
  /** Where the numbers come from and which of them are estimates. */
  notes?: string
  /**
   * Fixed colour matrix for negatives, row by row: relative exposures recorded by the lanes (red, green, blue) → linear Rec.2020.
   * Rows sum to 1, so greys stay grey. Fitted once over several films (scan/optimise.run.ts). Without it: identity.
   */
  matrix?: Mat3
  /**
   * A lab machine: scan density per log10 exposure of the colour negative it is set up for. It reads every colour negative with
   * this one slope, so a film's own contrast, toe and shoulder stay in the picture, and it takes black from the unexposed film.
   * Without it the scanner undoes each film's own curve.
   */
  gamma?: number
}

export const scanners = [minilab, filmScanner, drum, flatbed, cameraScan] as unknown as ScannerDefinition[]

export function scanner(id: string): ScannerDefinition {
  const found = scanners.find(s => s.id === id)
  if (!found) throw new Error(`unknown scanner "${id}"`)
  return found
}
