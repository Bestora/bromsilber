/** `bromsilber film check`: could this film exist, and what would a laboratory measure on it? */
import { compileFilm } from '@bromsilber/engine/film/compile'
import { filmCurves } from '@bromsilber/engine/film/curves'
import { developer } from '@bromsilber/engine/film/developers'
import { describeFilm } from '@bromsilber/engine/film/validate'
import type { FilmStock } from '@bromsilber/engine/types/film'
import { readFilmFile } from './film.ts'
import { EXIT, large, table, usage, type Io } from './io.ts'
import { parse } from './options.ts'
import { isBw } from './recipe.ts'

/** Measured by simulation, in the film's own process and reference developer. */
export function keyNumbers(stock: FilmStock) {
  const developerId = isBw(stock) ? stock.process.developer : undefined
  const compiled = compileFilm(stock, {
    development: { pushStops: 0, celsiusOffset: 0, agitation: stock.process.id === 'BW' ? 'normal' : 'continuous', developerId },
    developer: developerId ? developer(developerId) : undefined,
    shutterS: 0,
  })
  const { speedIso, gamma, rmsGranularity } = filmCurves(compiled, '35mm')
  const { silverGm2, crystalsPerUm2, crystalsPerFrame, emulsionThicknessUm, emulsions } = describeFilm(stock)
  return { speedIso, gamma, rmsGranularity, silverGm2, crystalsPerUm2, crystalsPerFrame, emulsionThicknessUm, emulsions }
}

export async function filmCommand(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(args, { json: { type: 'boolean' } })
  if (positionals[0] !== 'check' || positionals.length !== 2) throw usage('Usage: bromsilber film check my.film.json')
  const path = positionals[1]
  const { stock, issues } = await readFilmFile(path)
  const errors = issues.filter(i => i.severity === 'error').length
  // An impossible film has no numbers worth quoting.
  const numbers = errors ? undefined : keyNumbers(stock)

  if (values.json) io.out(JSON.stringify({ file: path, id: stock.id, name: stock.name, issues, numbers }, null, 2))
  else {
    io.out(`${stock.name} (${stock.id}), ${stock.kind}, ISO ${stock.iso}`)
    for (const issue of issues) io.out(`${issue.severity}: ${issue.path}: ${issue.message}`)
    if (numbers) {
      io.out(table(['speed, simulated', numbers.speedIso > 0 ? `ISO ${Math.round(numbers.speedIso)} (box: ${stock.iso})` : 'not measurable'], [
        ['contrast (gamma)', numbers.gamma.map(g => g.toFixed(2)).join(' ')],
        ['granularity (RMS)', numbers.rmsGranularity.toFixed(1)],
        ['silver', `${numbers.silverGm2.toFixed(2)} g/m²`],
        ['crystals', `${numbers.crystalsPerUm2.toFixed(2)} per µm², ${large(numbers.crystalsPerFrame)} on a 35 mm frame`],
        ['emulsion', `${numbers.emulsionThicknessUm.toFixed(1)} µm`],
      ]))
      io.out('')
      io.out(table(['LAYER', 'SILVER g/m²', 'HALIDE', 'PHOTONS AT MID GREY (per population)'], numbers.emulsions.map(e => [
        e.label, e.silverGm2.toFixed(2), `${(100 * e.volumeFraction).toFixed(0)} %`,
        e.populations.map(p => `${p.label} ${p.photonsAtMidGrey.toPrecision(2)}`).join(', '),
      ])))
    }
    io.out(errors ? `${errors} error(s): this film cannot be used` : issues.length ? `usable, ${issues.length} warning(s)` : 'no problems found')
  }
  return errors ? EXIT.failed : EXIT.ok
}
