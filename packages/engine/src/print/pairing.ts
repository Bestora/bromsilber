/**
 * What a negative is usually printed on. Motion picture negative (ECN-2) goes on print film, stills negative on paper, black
 * and white on black and white paper; among those, the material of the film's own maker, who designed the two as one system.
 * Of Fuji's papers DPII, although made for laser exposure: its curves are vector paths of the datasheet, while the Super
 * Type C scan gives red a D-max 0.3 above blue and with it blue shadows (docs/PHYSICS.md section 8). A convention of the
 * darkroom, not a measurement: every other paper that fits can be chosen.
 */
import type { FilmStock } from '../types/film.ts'
import type { PaperStock } from '../types/paper.ts'

const PARTNERS: Record<string, { cine: string; still: string }> = {
  Kodak: { cine: 'kodak-vision-2383', still: 'kodak-portra-endura-paper' },
  Fujifilm: { cine: 'fuji-eterna-cp-type-3513di', still: 'fuji-crystal-archive-dpii' },
}

/** The usual choice among the materials that can print this film (`fitting`). Other makers' films go the Kodak way. */
export function usualPaper(film: FilmStock, fitting: PaperStock[]): PaperStock | undefined {
  if (film.kind.startsWith('bw')) return fitting[0]
  const cine = film.process.id.startsWith('ECN')
  const partner = (PARTNERS[film.maker ?? ''] ?? PARTNERS.Kodak!)[cine ? 'cine' : 'still']
  return fitting.find(p => p.id === partner) ?? fitting.find(p => (p.kind === 'print-film') === cine) ?? fitting[0]
}
