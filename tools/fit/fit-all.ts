/**
 * Fit every camera film with a datasheet and make the derived and designed films.
 *
 *   node tools/fit/fit-all.ts                 everything
 *   node tools/fit/fit-all.ts kodak-gold-200  some films (datasheet or design ids)
 *
 * Writes data/films/<id>.json and data/films/index.ts, prints how good each film is, and plots the simulated curves over the
 * published ones to $SP/out/fit (or the temporary directory). JOBS sets the number of parallel processes, PY the Python with
 * matplotlib.
 */
import { execFile } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { compileFilm } from '../../packages/engine/src/film/compile.ts'
import { filmCurves } from '../../packages/engine/src/film/curves.ts'
import { fitFilm, measureFit, sensitometryShutter, type Datasheet, type FitQuality } from '../../packages/engine/src/film/fit.ts'
import { lerpPoints } from '../../packages/engine/src/math/interp.ts'
import { GRID } from '../../packages/engine/src/spectral/grid.ts'
import { filter } from '../../packages/engine/src/spectral/library.ts'
import { validateFilm } from '../../packages/engine/src/film/validate.ts'
import type { Points } from '../../packages/engine/src/types/common.ts'
import type { FilmStock } from '../../packages/engine/src/types/film.ts'
import { DESCRIPTIONS, DYE_FAMILY, HELD_BACK, RMS_ESTIMATES, SENSITIVITY_FAMILY, TAKING_FILTERS, packagingFor } from './catalogue.ts'
import { DESIGNS } from './design.ts'

const root = join(import.meta.dirname, '..', '..')
const sheets = join(root, 'data', 'datasheets')
const films = join(root, 'data', 'films')
const out = join(process.env.SP ?? tmpdir(), 'out', 'fit')
const CAMERA = ['color-negative', 'color-reversal', 'bw-negative', 'bw-reversal']

interface Report {
  id: string
  kind: string
  seconds: number
  quality?: FitQuality
  isoBox: number
  isoMeasured: number
  rms: number
  rmsPublished: number | null
  crystals: number
  issues: string[]
}

const read = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T
const sheetOf = (id: string): Datasheet => read(join(sheets, `${id}.json`))
const filmOf = (id: string): FilmStock => read(join(films, `${id}.json`))

/** JSON with every list of numbers or of points on one line. */
function format(value: unknown, indent = ''): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  const flat = (v: unknown): boolean => typeof v !== 'object' || v === null || (Array.isArray(v) && v.every(x => typeof x !== 'object'))
  if (Array.isArray(value) && value.every(flat)) return JSON.stringify(value)
  const inner = `${indent}  `
  const entries = Array.isArray(value)
    ? value.map(v => format(v, inner))
    : Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => `${JSON.stringify(k)}: ${format(v, inner)}`)
  const [open, close] = Array.isArray(value) ? ['[', ']'] : ['{', '}']
  return `${open}\n${inner}${entries.join(`,\n${inner}`)}\n${indent}${close}`
}

/** The datasheet with the sensitivity of the film behind a filter, if it is one that needs it. */
function behindFilter(sheet: Datasheet): Datasheet {
  const name = TAKING_FILTERS[sheet.id]
  if (!name) return sheet
  const transmittance = filter(name)
  const through = (curve: Points): Points =>
    GRID.flatMap((nm, i) => (transmittance[i] > 1e-3 && nm >= curve[0][0] ? [[nm, lerpPoints(curve, nm) + Math.log10(transmittance[i])]] : [])) as Points
  const { red, green, blue } = sheet.spectralSensitivity!
  return { ...sheet, spectralSensitivity: { red: through(red!), green: through(green!), blue: through(blue!) } }
}

function fit(id: string): FilmStock {
  const design = DESIGNS.find(d => d.id === id)
  if (design) return design.make(filmOf, sheetOf)
  const sheet = behindFilter(sheetOf(id))
  const family = sheetOf(DYE_FAMILY).dyeDensity!
  const stock = fitFilm(sheet, {
    dyeFamily: [family.cyan!, family.magenta!, family.yellow!],
    sensitivity: sheet.kind === 'bw-negative' && !sheet.spectralSensitivity?.pan ? sheetOf(SENSITIVITY_FAMILY).spectralSensitivity!.pan : undefined,
    rms: RMS_ESTIMATES[id],
    packaging: packagingFor(id, sheet.name, sheet.manufacturer),
  })
  stock.description = DESCRIPTIONS[id] ?? stock.description
  if (TAKING_FILTERS[id]) stock.provenance!.notes += ' The spectral sensitivity includes the filter the film is exposed through.'
  return stock
}

/** Fit one film, write it, and measure it the way the application will. */
function work(id: string): Report {
  const started = Date.now()
  const stock = fit(id)
  writeFileSync(join(films, `${id}.json`), `${format(stock)}\n`)
  const sheet = DESIGNS.some(d => d.id === id) ? undefined : sheetOf(id)
  const compiled = compileFilm(stock, { development: { pushStops: 0, celsiusOffset: 0, agitation: 'normal' }, shutterS: sheet ? sensitometryShutter(sheet) : 0.01 })
  const curves = filmCurves(compiled, '35mm')
  return {
    id,
    kind: stock.kind,
    seconds: (Date.now() - started) / 1000,
    quality: sheet && measureFit(stock, sheet),
    isoBox: stock.iso,
    isoMeasured: curves.speedIso,
    rms: curves.rmsGranularity,
    rmsPublished: sheet?.granularity?.rms ?? null,
    crystals: curves.crystalsPerFrame,
    issues: validateFilm(stock).map(i => `${i.severity} ${i.path}: ${i.message}`),
  }
}

/** The list of films for the engine, so that it needs no directory listing in the browser. */
function writeIndex(): void {
  const ids = readdirSync(films).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).sort()
  const name = (i: number) => `film${i}`
  writeFileSync(join(films, 'index.ts'), [
    '// Written by tools/fit/fit-all.ts.',
    ...ids.map((id, i) => `import ${name(i)} from './${id}.json' with { type: 'json' }`),
    '',
    `export default [${ids.map((_, i) => name(i)).join(', ')}] as unknown[]`,
    '',
  ].join('\n'))
}

/** Run the films in separate processes, `jobs` at a time. */
async function inParallel(ids: string[], jobs: number): Promise<Report[]> {
  const run = promisify(execFile)
  const reports: Report[] = []
  const queue = [...ids]
  await Promise.all(Array.from({ length: jobs }, async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      try {
        await run(process.execPath, [import.meta.filename, '--worker', id], { maxBuffer: 1 << 24 })
        const report = read<Report>(join(out, `${id}.json`))
        reports.push(report)
        console.log(`${id}: ${report.seconds.toFixed(0)} s`)
      } catch (error) {
        console.error(`${id}: FAILED\n${(error as { stderr?: string }).stderr ?? error}`)
        process.exitCode = 1
      }
    }
  }))
  return reports.sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id))
}

function table(reports: Report[]): string {
  const rows = [['film', 'RMS density', 'ISO measured/box', 'stops', 'granularity sim/publ', 'crystals/frame']]
  for (const r of reports) {
    rows.push([
      r.id,
      r.quality ? r.quality.rms.toFixed(3) : '-',
      `${r.isoMeasured.toFixed(0)}/${r.isoBox}`,
      Math.log2(r.isoMeasured / r.isoBox).toFixed(2),
      `${r.rms.toFixed(1)}/${r.rmsPublished ?? '(est.)'}`,
      `${(r.crystals / 1e9).toFixed(1)} billion`,
    ])
  }
  const width = rows[0].map((_, c) => Math.max(...rows.map(r => r[c].length)))
  return rows.map(r => r.map((v, c) => v.padEnd(width[c])).join('  ')).join('\n')
}

mkdirSync(out, { recursive: true })
mkdirSync(films, { recursive: true })
const [first, second] = process.argv.slice(2)
if (first === '--worker') {
  writeFileSync(join(out, `${second}.json`), JSON.stringify(work(second)))
} else {
  const measured = readdirSync(sheets)
    .filter(f => f.endsWith('.json'))
    .map(f => f.slice(0, -5))
    .filter(id => CAMERA.includes(sheetOf(id).kind) && !(id in HELD_BACK))
  const wanted = process.argv.slice(2)
  const ids = wanted.length ? wanted : [...measured, ...DESIGNS.map(d => d.id)]
  const jobs = Number(process.env.JOBS ?? 4)
  // Derived films need their donors first.
  const fitted = ids.filter(id => !DESIGNS.some(d => d.id === id))
  const designs = DESIGNS.filter(d => ids.includes(d.id))
  const missing = [...new Set(designs.flatMap(d => d.needs))].filter(id => !fitted.includes(id) && !existsSync(join(films, `${id}.json`)))
  const reports = [...await inParallel([...fitted, ...missing], jobs), ...await inParallel(designs.map(d => d.id), jobs)]
  writeIndex()
  const summary = table(reports)
  console.log(`\n${summary}`)
  for (const r of reports) for (const issue of r.issues) console.log(`${r.id}: ${issue}`)
  writeFileSync(join(out, 'summary.txt'), `${summary}\n`)
  const plotted = reports.filter(r => r.quality).map(r => join(out, `${r.id}.json`))
  if (plotted.length) {
    await promisify(execFile)(process.env.PY ?? 'python3', ['-I', join(import.meta.dirname, 'plot.py'), out, ...plotted]).then(
      () => console.log(`plots: ${out}`),
      error => console.error(`no plots: ${(error as { stderr?: string }).stderr ?? error}`),
    )
  }
}
