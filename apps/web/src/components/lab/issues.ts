/** Sort the findings of `validateFilm` to the layer they concern. Paths look like `emulsions[1].crystals[0].threshold`. */
import type { FilmIssue } from '@bromsilber/engine/contracts'
import { describeFilm } from '@bromsilber/engine/film/validate'
import type { CrystalPopulation, Emulsion, FilmStock } from '@bromsilber/engine/types/film'
import { formatNumber } from '../../i18n.ts'

export const WHOLE_FILM = -1

export function layerOf(path: string, film: FilmStock): number {
  const match = /^\/?emulsions[[./]([^\].[/]+)/.exec(path)
  if (!match) return WHOLE_FILM
  const key = match[1]
  const index = /^\d+$/.test(key) ? Number(key) : film.emulsions.findIndex(e => e.id === key)
  return index >= 0 && index < film.emulsions.length ? index : WHOLE_FILM
}

export function groupIssues(issues: FilmIssue[], film: FilmStock): Map<number, FilmIssue[]> {
  const groups = new Map<number, FilmIssue[]>()
  for (const issue of issues) {
    const layer = layerOf(issue.path, film)
    groups.set(layer, [...(groups.get(layer) ?? []), issue])
  }
  return groups
}

type Named = Record<string, unknown>

/**
 * `validateFilm` gives English sentences and no codes. A finding is recognised by where it points and how grave it is, and
 * its numbers are read from the film itself, so that rewording a sentence in the engine does not lose the translation. Only
 * where one place has several findings, one word of the sentence decides.
 */
interface Rule {
  key: string
  path: RegExp
  severity: FilmIssue['severity']
  /** Tells apart findings that share a path. */
  says?: RegExp
  values?: (at: Place) => number[]
}

interface Place {
  film: FilmStock
  emulsion: Emulsion
  crystal: CrystalPopulation
  message: string
  /** Lane named in a path like `process.fog[1]`. */
  lane: number
  describe: () => ReturnType<typeof describeFilm>['emulsions'][number]
}

const LAYER = String.raw`^emulsions\[\d+\]`
const CRYSTAL = String.raw`${LAYER}\.crystals\[\d+\]`
const layerPath = (rest: string) => new RegExp(`${LAYER}\\.${rest}$`)
const crystalPath = (rest: string) => new RegExp(`${CRYSTAL}\\.${rest}$`)

const fill = (at: Place) => [Math.round(at.describe().volumeFraction * 100)]
const photons = (at: Place) => at.describe().populations.map(p => p.photonsAtMidGrey)

const RULES: Rule[] = [
  { key: 'spread', path: crystalPath('sizeSpread'), severity: 'warning', values: at => [at.crystal.sizeSpread] },
  { key: 'compact', path: crystalPath('aspectRatio'), severity: 'warning' },
  { key: 'efficiency', path: crystalPath('quantumEfficiency'), severity: 'warning', values: at => [at.crystal.quantumEfficiency * 100] },
  { key: 'tooThick', path: crystalPath('diameterUm'), severity: 'error', says: /fit/, values: at => [+(at.crystal.diameterUm / at.crystal.aspectRatio).toFixed(2), at.emulsion.thicknessUm] },
  { key: 'full', path: layerPath('crystals'), severity: 'error', says: /fill/, values: fill },
  { key: 'crowded', path: layerPath('crystals'), severity: 'warning', says: /fill/, values: fill },
  { key: 'tooSlow', path: layerPath('crystals'), severity: 'warning', says: /slow/, values: at => [at.film.iso, +Math.max(...photons(at)).toFixed(2)] },
  { key: 'tooFast', path: layerPath('crystals'), severity: 'warning', says: /photons/, values: at => [at.film.iso, Math.round(Math.min(...photons(at)))] },
  // The density it reaches is computed inside the check; it is the one number in the sentence that ends in two decimals.
  { key: 'density', path: layerPath('crystals'), severity: 'warning', says: /density/, values: at => [Number(/\d+\.\d\d/.exec(at.message)?.[0] ?? 0)] },
  { key: 'dyePeak', path: layerPath('image\\.density'), severity: 'warning', values: at => [+Math.max(...at.emulsion.image.density.map(p => p[1])).toFixed(2)] },
  { key: 'silverCloud', path: layerPath('image\\.cloudUm'), severity: 'warning' },
  { key: 'couplerSilver', path: layerPath('image\\.couplerRatio'), severity: 'warning', says: /ignored/ },
  { key: 'couplerScarce', path: layerPath('image\\.couplerRatio'), severity: 'warning' },
  { key: 'blind', path: layerPath('sensitivity'), severity: 'error', says: /no sensitivity/ },
  { key: 'outside', path: layerPath('sensitivity'), severity: 'warning' },
  { key: 'needsSilver', path: layerPath('image\\.type'), severity: 'warning', says: /forms silver/ },
  { key: 'needsDye', path: layerPath('image\\.type'), severity: 'warning' },
  { key: 'fog', path: /^process\.fog\[\d\]$/, severity: 'warning', values: at => [Math.round(at.film.process.fog[at.lane] * 100)] },
  { key: 'induction', path: /^process\.inductionMinutes$/, severity: 'error' },
  { key: 'oneLayer', path: /^emulsions$/, severity: 'warning' },
]

export function issueText(issue: FilmIssue, film: FilmStock, t: (key: string, named?: Named) => string): string {
  const rule = RULES.find(r => r.severity === issue.severity && r.path.test(issue.path) && (!r.says || r.says.test(issue.message)))
  if (!rule) return issue.message
  const emulsion = film.emulsions[Number(/^emulsions\[(\d+)\]/.exec(issue.path)?.[1] ?? 0)]
  const crystal = emulsion?.crystals[Number(/crystals\[(\d+)\]/.exec(issue.path)?.[1] ?? 0)]
  const at: Place = {
    film,
    emulsion,
    crystal,
    message: issue.message,
    lane: Number(/\[(\d)\]$/.exec(issue.path)?.[1] ?? 0),
    describe: () => describeFilm(film).emulsions[film.emulsions.indexOf(emulsion)],
  }
  const [a, b] = (rule.values?.(at) ?? []).map(v => formatNumber(v))
  return t(`lab.issue.${rule.key}`, { a, b })
}
