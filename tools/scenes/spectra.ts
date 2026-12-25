/**
 * Takes the reflectance spectra the synthetic scenes need out of their published sources and writes them to tools/scenes/data/.
 * Only needed again when the selection changes; the results are checked in.
 *
 *   node tools/scenes/spectra.ts <nist-skin.csv> <colour-science sds.py>
 *
 * NIST skin: https://opendata.nist.gov/1832_Data_JResNIST_skinrefl%20v3.txt (DOI 10.18434/M38597)
 * ColorChecker: https://github.com/colour-science/colour → colour/characterisation/datasets/colour_checkers/sds.py
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { colorOf } from './colorimetry.ts'

const [skinFile, checkerFile] = process.argv.slice(2)
if (!skinFile || !checkerFile) throw new Error('usage: node tools/scenes/spectra.ts <nist-skin.csv> <sds.py>')
const out = new URL('./data/', import.meta.url)
const round = (v: number) => Math.round(v * 1e4) / 1e4

/* ---------------------------------------------------------------- skin: 100 subjects, 250 … 2500 nm in 3 nm steps */

const rows = readFileSync(skinFile, 'latin1').split(/\r?\n/).map(r => r.split(',')).filter(r => /^\d+$/.test(r[0]!))
const wavelength = rows.map(r => Number(r[0]))
const at = (column: number, nm: number): number => {
  const i = wavelength.findIndex(w => w >= nm)
  const a = Number(rows[i - 1]![column]), b = Number(rows[i]![column])
  return a + ((b - a) * (nm - wavelength[i - 1]!)) / (wavelength[i]! - wavelength[i - 1]!)
}
const grid = Array.from({ length: 71 }, (_, i) => 380 + i * 5)
// Columns per subject: R1, R2, R3, Average.
const subjects = Array.from({ length: 100 }, (_, s) => {
  const reflectance = grid.map(nm => round(at(4 + s * 4, nm)))
  return { subject: s + 1, reflectance, Y: colorOf(reflectance, 5503).Y }
}).sort((a, b) => b.Y - a.Y)

// Evenly spaced in luminance from the lightest to the darkest measured skin, so that the still life covers the whole range.
const [top, bottom] = [subjects[0]!.Y, subjects.at(-1)!.Y]
const picks = [...new Set(Array.from({ length: 7 }, (_, i) => {
  const target = top * (bottom / top) ** (i / 6)
  return subjects.reduce((best, s) => (Math.abs(s.Y - target) < Math.abs(best.Y - target) ? s : best))
}))]
writeFileSync(new URL('skin-reflectance.json', out), JSON.stringify({
  source: 'Cooksey C.C., Tsai B.K., Allen D.W. (2017), Reference Data Set of Human Skin Reflectance, NIST, https://doi.org/10.18434/M38597',
  licence: 'Public domain (work of the US government, 17 U.S.C. §105); acknowledgement requested: National Institute of Standards and Technology',
  nm: { from: 380, to: 730, step: 5 },
  note: 'Mean of three readings per subject, linearly interpolated from 3 nm. Subjects of the 100 evenly spaced in luminance (under 5503 K), lightest first.',
  luminanceRange: [round(subjects.at(-1)!.Y), round(subjects[0]!.Y)],
  samples: picks.map(({ subject, reflectance, Y }) => ({ subject, luminance: round(Y), reflectance })),
}) + '\n')

/* ---------------------------------------------------------------- ColorChecker: BabelColor average of 30 charts */

const source = readFileSync(checkerFile, 'utf8')
const block = source.slice(source.indexOf('DATA_BABELCOLOR_AVERAGE: dict'), source.indexOf('SDS_BABELCOLOR_AVERAGE: LazyCanonicalMapping'))
const patches = [...block.matchAll(/"([^"]+)": \{([^}]*)\}/g)].map(([, name, body]) => ({
  name: name!,
  reflectance: [...body!.matchAll(/(\d+): ([0-9.]+)/g)].filter(m => Number(m[1]) <= 730).map(m => Number(m[2])),
}))
if (patches.length !== 24 || patches.some(p => p.reflectance.length !== 36)) throw new Error(`expected 24 patches of 36 samples, got ${patches.length}`)
writeFileSync(new URL('colorchecker.json', out), JSON.stringify({
  source: 'BabelColor average of 30 ColorChecker Classic charts (D. Pascale), as distributed by colour-science (https://github.com/colour-science/colour)',
  licence: 'BSD-3-Clause (colour-science), Copyright 2013 Colour Developers',
  nm: { from: 380, to: 730, step: 10 },
  patches,
}) + '\n')

console.log('skin Y', picks.map(p => p.Y.toFixed(3)).join(' '), 'range', subjects.at(-1)!.Y.toFixed(3), subjects[0]!.Y.toFixed(3))
