/**
 * Turns the datasheets of colour papers, print films and black-and-white papers into paper/1 files.
 *
 *   node tools/papers/build.ts            all of them, and rewrites packages/engine/src/print/papers.ts
 *   node tools/papers/build.ts <id> …     only these (the list in papers.ts stays as it is)
 *
 * Colour: the datasheet gives status A densities of the processed material. The three dye amounts that produce them are
 * solved through the spectral model, so that amounts put back into the model read the published densities again.
 * Exposure: a curve's x axis is log10 ∫ irradiance·10^sensitivity·t with 0 at the density Dmin + 1.0, the usual criterion
 * of spectral sensitivities. The layers' speeds relative to each other therefore come from the sensitivity curves, not from
 * the sensitometer's unknown filtration.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { lerpPoints } from '../../packages/engine/src/math/interp.ts'
import { solve } from '../../packages/engine/src/math/linalg.ts'
import { readDensity, spectralDensity } from '../../packages/engine/src/film/density.ts'
import { GRID, onGrid } from '../../packages/engine/src/spectral/grid.ts'
import type { Points, Vec3 } from '../../packages/engine/src/types/common.ts'
import type { PaperEmulsion, PaperStock } from '../../packages/engine/src/types/paper.ts'
import { fitMultigrade } from './multigrade.ts'

const root = new URL('../../', import.meta.url)
const SHEETS = new URL('data/datasheets/', root)
const PAPERS = new URL('data/papers/', root)

/** Where a datasheet file says something a paper stock must not copy. */
const OVERRIDES: Record<string, Partial<Pick<PaperStock, 'kind' | 'process' | 'surface'>> & { warning?: string }> = {
  // Black-and-white release positive on a clear base: a print film, not a paper.
  'kodak-2302': { kind: 'print-film' },
  // Silver dye bleach and reversal processing, not the negative-working chromogenic development.
  'ilfochrome-micrographic-m': { process: 'P-3' },
  'kodak-ektachrome-radiance-iii-paper': { process: 'R-3' },
  'kodak-5381': { warning: 'The source of the converted data calls it unreliable.' },
}
/**
 * Stray light on top of the published densities (PaperStock.flare). Glossy paper: none, the status A curves are read at
 * 45°/0° with the surface in place. Luster and matte scatter more than the glossy sheet measured (estimates, unused so far).
 * Film: veiling light of projector and cinema, contrast about 1000:1 (estimate).
 */
const FLARE = { glossy: 0, luster: 0.003, matte: 0.027, film: 0.001 }
/** Base density of glossy fibre paper for sheets that publish densities without it (reflectance 0.89). */
const PAPER_BASE = 0.05
const FILM_BASE = 0.04
/** Net density at which a curve's log exposure is zero. */
const REFERENCE = 1.0
const GRADES: Record<string, number> = { '00': -1, '0': 0, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5 }

interface Sheet {
  id: string
  name: string
  manufacturer: string
  kind: string
  process: string
  character?: string
  curves: Record<string, Points>
  curveFamily?: { label: string; curves: Record<string, Points> }[]
  spectralSensitivity: Record<string, Points>
  dyeDensity?: Record<string, Points>
  quality?: Record<string, string>
}

const round = (v: number, digits = 4) => Number(v.toFixed(digits))
const roundPoints = (p: Points, digits = 4): Points => p.map(([x, y]) => [round(x), round(y, digits)])
const tenNm = (v: ArrayLike<number>): Points => GRID.flatMap((nm, i) => (i % 2 ? [] : [[nm, round(v[i])] as [number, number]]))

/** x where a monotone curve has the value y (the curve may rise or fall). */
function positionOf(curve: Points, y: number): number {
  const rising = curve[curve.length - 1][1] > curve[0][1]
  let lo = curve[0][0], hi = curve[curve.length - 1][0]
  for (let i = 0; i < 50; i++) {
    const m = (lo + hi) / 2
    if (lerpPoints(curve, m) < y === rising) lo = m
    else hi = m
  }
  return (lo + hi) / 2
}

/** Spectrum through three values at the peaks of the status A channels, flat towards the ends. */
const baseSpectrum = ([r, g, b]: number[]): Float64Array =>
  onGrid([[450, b], [545, g], [645, r]])

/** Smallest correction of x so that f(x) = target, by Newton with a numerical Jacobian (3×3). */
function newton3(f: (x: number[]) => number[], target: number[], start: number[]): number[] {
  let x = [...start]
  const miss = (v: number[]) => f(v).map((y, i) => y - target[i])
  let r = miss(x)
  for (let it = 0; it < 40 && Math.hypot(...r) > 1e-7; it++) {
    const columns = x.map((_, j) => miss(x.map((v, k) => (k === j ? v + 1e-5 : v))).map((v, i) => (v - r[i]) / 1e-5))
    const step = solve(r.map((_, i) => columns.map(c => c[i])), r)
    let scale = 1
    for (; scale > 1e-3; scale /= 2) {
      const next = x.map((v, i) => v - scale * step[i])
      const nr = miss(next)
      if (Math.hypot(...nr) < Math.hypot(...r)) { x = next; r = nr; break }
    }
    if (scale <= 1e-3) break
  }
  return x
}

function colour(sheet: Sheet): { emulsions: PaperEmulsion[]; dmin: Points; notes: string[] } {
  const channels = ['red', 'green', 'blue']
  const curves = channels.map(c => sheet.curves[c])
  const dyes = ['cyan', 'magenta', 'yellow'].map(name => {
    const d = onGrid(sheet.dyeDensity![name])
    const peak = Math.max(...d)
    return d.map(v => Math.max(0, v / peak))
  })
  const lowest = curves.map(c => Math.min(...c.map(p => p[1])))
  const readBase = (nodes: number[]) => readDensity(baseSpectrum(nodes), 'status-A')
  const dminGrid = baseSpectrum(newton3(readBase, lowest, lowest))
  const read = (q: number[]): Vec3 => readDensity(spectralDensity({ dminGrid, dyesGrid: dyes }, q), 'status-A')

  const from = Math.min(...curves.map(c => c[0][0]))
  const to = Math.max(...curves.map(c => c[c.length - 1][0]))
  const xs = Array.from({ length: 64 }, (_, i) => from + ((to - from) * i) / 63)
  const measured = xs.map(x => curves.map(c => lerpPoints(c, x)))
  const rising = curves[1][curves[1].length - 1][1] > curves[1][0][1]

  // Solve from the thin end of the curve upwards, each point starting at its neighbour.
  const order = rising ? xs.map((_, i) => i) : xs.map((_, i) => xs.length - 1 - i)
  const amounts: number[][] = new Array(xs.length)
  let q = [0, 0, 0]
  for (const i of order) {
    q = newton3(read, measured[i], q).map(v => Math.max(0, v))
    amounts[i] = q
  }
  // Dye does not decrease with more exposure (negative) or increase with it (reversal): remove reading noise.
  for (let n = 1; n < order.length; n++) amounts[order[n]] = amounts[order[n]].map((v, c) => Math.max(v, amounts[order[n - 1]][c]))

  let sum = 0, worst = 0
  xs.forEach((_, i) => read(amounts[i]).forEach((d, c) => { const e = d - measured[i][c]; sum += e * e; worst = Math.max(worst, Math.abs(e)) }))
  const rms = Math.sqrt(sum / (3 * xs.length))

  const emulsions = ['Red-sensitive (cyan)', 'Green-sensitive (magenta)', 'Blue-sensitive (yellow)'].map((label, c) => {
    const zero = positionOf(curves[c], lowest[c] + REFERENCE)
    return {
      label,
      sensitivity: roundPoints(sheet.spectralSensitivity[channels[c]], 3),
      curve: roundPoints(xs.map((x, i) => [x - zero, amounts[i][c]])),
      density: tenNm(dyes[c]),
    }
  })
  return {
    emulsions,
    dmin: tenNm(dminGrid),
    notes: [
      `Dye amounts reproduce the published status A densities with rms ${rms.toFixed(3)}, largest miss ${worst.toFixed(2)}.`,
      `Base spectrum is not published: smooth spectrum through the lowest densities ${lowest.map(v => v.toFixed(2)).join(' / ')}.`,
    ],
  }
}

const flat = (v: number): Points => [[380, v], [730, v]]

function blackAndWhite(sheet: Sheet, film: boolean): { emulsions: PaperEmulsion[]; dmin: Points; notes: string[] } {
  const family = sheet.curveFamily ?? []
  const grades = family.flatMap(f => {
    const grade = GRADES[f.label.replace('Grade ', '')]
    return grade === undefined ? [] : [{ grade, curve: f.curves.visual }]
  })
  const published = sheet.curves.visual
  const lowest = Math.min(...published.map(p => p[1]))
  // Sheets whose toe reaches zero were drawn without the base of the material.
  const base = lowest > 0.02 ? lowest : film ? FILM_BASE : PAPER_BASE
  const net = (p: Points): Points => p.map(([x, y]) => [x, Math.max(0, lowest > 0.02 ? y - lowest : y)])
  const notes = [lowest > 0.02 ? `Base density ${base.toFixed(3)} from the curve.` : `Curves are published without base density: ${base} assumed.`]

  if (grades.length > 1) {
    const fit = fitMultigrade(sheet.spectralSensitivity.pan, grades.map(g => ({ grade: g.grade, curve: net(g.curve) })))
    const name = (g: number) => (g < 0 ? '00' : String(g))
    notes.push(
      `Three emulsions fitted to the grades with a dichroic head on a 3200 K lamp: rms ${fit.rms.toFixed(3)} D.`,
      'ISO range R published/model: ' + fit.report.map(r => `${name(r.grade)}: ${r.rangePublished.toFixed(0)}/${r.rangeFitted.toFixed(0)}`).join(', ') + '.',
      'Speed of the head settings against the published speed, stops: ' + fit.report.map(r => `${name(r.grade)}: ${r.speedStops.toFixed(1)}`).join(', ') + '.',
      `Green sensitivity of the emulsions relative to the published spectrogram, log10: ${fit.green.map(g => g.toFixed(2)).join(', ')}.`,
    )
    // Same zero as colour paper: net density 1 when all three get the same exposure (blue light).
    const total = (x: number) => fit.emulsions.reduce((d, e) => d + lerpPoints(e.curve, x), 0)
    let lo = fit.emulsions[0].curve[0][0], hi = fit.emulsions[0].curve[79][0]
    for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (total(m) < REFERENCE) lo = m; else hi = m }
    return {
      dmin: flat(base),
      notes,
      emulsions: fit.emulsions.map((e, k) => ({
        label: ['Emulsion most sensitive to green', 'Emulsion medium sensitive to green', 'Emulsion least sensitive to green'][k],
        sensitivity: roundPoints(e.sensitivity, 3),
        curve: roundPoints(e.curve.map(([x, y]) => [x - lo, y])),
        density: flat(1),
      })),
    }
  }

  let most = 0
  const curve: Points = net(published).map(([x, y]) => [x, (most = Math.max(most, y))])
  const zero = positionOf(curve, REFERENCE)
  return {
    dmin: flat(base),
    notes,
    emulsions: [{ label: 'Silver', sensitivity: roundPoints(sheet.spectralSensitivity.pan, 3), curve: roundPoints(curve.map(([x, y]) => [x - zero, y])), density: flat(1) }],
  }
}

export function buildPaper(sheet: Sheet): PaperStock {
  const override = OVERRIDES[sheet.id] ?? {}
  const kind = override.kind ?? (sheet.kind as PaperStock['kind'])
  const surface = override.surface ?? (kind === 'print-film' ? 'film' : 'glossy')
  const bw = !sheet.curves.red?.length
  const built = bw ? blackAndWhite(sheet, kind === 'print-film') : colour(sheet)
  const quality = Object.entries(sheet.quality ?? {}).filter(([k, v]) => k !== 'notes' && v !== 'missing').map(([k, v]) => `${k} ${v}`)
  return {
    schema: 'paper/1',
    id: sheet.id,
    name: sheet.name,
    maker: sheet.manufacturer,
    description: sheet.character,
    kind,
    process: override.process ?? sheet.process,
    emulsions: built.emulsions,
    dmin: built.dmin,
    surface,
    flare: FLARE[surface],
    provenance: { datasheets: [sheet.id], notes: [...built.notes, `Datasheet data: ${quality.join(', ')}.`, ...(override.warning ? [override.warning] : [])].join(' ') },
  }
}

/** JSON with every [x, y] pair on one line. */
const serialise = (value: unknown): string => JSON.stringify(value, null, 1).replace(/\[\s+(-?[\d.e-]+),\s+(-?[\d.e-]+)\s+\]/g, '[$1, $2]') + '\n'

function writeIndex(ids: string[]): void {
  const variable = (id: string) => id.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())
  writeFileSync(new URL('packages/engine/src/print/papers.ts', root), [
    '// Generated by tools/papers/build.ts. Do not edit: run `node tools/papers/build.ts`.',
    ...ids.map(id => `import ${variable(id)} from '../../../../data/papers/${id}.json' with { type: 'json' }`),
    "import type { PaperStock } from '../types/paper.ts'",
    '',
    '/** The built-in papers and print films. */',
    `export const papers = [\n${ids.map(id => `  ${variable(id)},`).join('\n')}\n] as unknown as PaperStock[]`,
    '',
    'export function paper(id: string): PaperStock {',
    '  const found = papers.find(p => p.id === id)',
    '  if (!found) throw new Error(`unknown paper "${id}"`)',
    '  return found',
    '}',
    '',
  ].join('\n'))
}

const wanted = process.argv.slice(2)
const built: string[] = []
for (const file of readdirSync(SHEETS).filter(f => f.endsWith('.json')).sort()) {
  const sheet = JSON.parse(readFileSync(new URL(file, SHEETS), 'utf8')) as Sheet
  if (!['color-paper', 'bw-paper', 'print-film'].includes(sheet.kind) || (wanted.length && !wanted.includes(sheet.id))) continue
  const stock = buildPaper(sheet)
  writeFileSync(new URL(file, PAPERS), serialise(stock))
  built.push(stock.id)
  console.log(`${stock.id}: ${stock.provenance!.notes}\n`)
}
if (!wanted.length) writeIndex(built)
