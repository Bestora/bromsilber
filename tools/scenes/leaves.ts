/**
 * Takes the reflectance spectra of living plants out of the USGS Spectral Library and writes them to tools/scenes/data/leaves.json. The tests
 * of the engine compare with them what film sees of the spectra it rebuilds from a colour. Only needed again when the selection changes.
 *
 *   node tools/scenes/leaves.ts <folder ChapterV_Vegetation> <folder with the files splib07a_Wavelengths_…>
 *
 * Both are in ASCIIdata_splib07a.zip, https://www.sciencebase.gov/catalog/item/5807a2a2e4b0841e59e3a18d
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const PLANTS: [name: string, file: string][] = [
  ['lawn grass', 'Lawn_Grass_GDS91_green_BECKa_AREF'],
  ['maple', 'Maple_Leaves_DW92-1_BECKa_AREF'],
  ['aspen', 'Aspen_Leaf-A_DW92-2_BECKa_AREF'],
  ['walnut', 'Walnut_Leaf_SUN_(Green)_BECKa_AREF'],
  ['oak', 'Oak_Oak-Leaf-1_fresh_ASDFRa_AREF'],
  ['juniper', 'Juniper_IH91-4B_BECKa_AREF'],
  ['spruce needles', 'Engelmann-Spruce_ES-Needls-1_ASDFRa_AREF'],
  ['pine needles', 'Lodgepole-Pine_LP-Needles-3_ASDFRa_AREF'],
  ['manzanita', 'Manzanita_CA01-ARVI-7_leaves_ASDFRa_AREF'],
  ['water hyacinth', 'Hyacinth_DWO-3-DEL-2_leaf.a_ASDFRa_AREF'],
  ['cordgrass', 'Spar.patens_CRMS322v06_grn.a_ASDFRa_AREF'],
  ['leafy spurge', 'LeafySpurge_Spurge-A1-Jun98_ASDFRa_AREF'],
]
const [folder, axes] = process.argv.slice(2)
if (!folder || !axes) throw new Error('usage: node tools/scenes/leaves.ts <ChapterV_Vegetation> <folder of the wavelength files>')

/** One title line, then one number per channel. */
const numbers = (file: string) => readFileSync(file, 'latin1').split(/\r?\n/).slice(1).filter(Boolean).map(Number)
const nanometres = (file: string) => numbers(path.join(axes, file)).map(micrometres => micrometres * 1000)
const beckman = nanometres('splib07a_Wavelengths_BECK_Beckman_0.2-3.0_microns.txt')
const asd = nanometres('splib07a_Wavelengths_ASD_0.35-2.5_microns_2151_ch.txt')

const samples = PLANTS.map(([plant, file]) => {
  const values = numbers(path.join(folder, `splib07a_${file}.txt`))
  const wavelength = file.includes('BECK') ? beckman : asd
  if (values.length !== wavelength.length) throw new Error(`${file}: ${values.length} values for ${wavelength.length} wavelengths`)
  // Channels that failed hold -1.23e34.
  const points = values.map((v, i) => [wavelength[i]!, v] as const).filter(([, v]) => v > 0)
  const at = (nm: number) => {
    const i = points.findIndex(([w]) => w >= nm)
    const [a, before] = points[i - 1]!, [b, after] = points[i]!
    if (b - a > 15) throw new Error(`${file}: nothing between ${a} and ${b} nm`)
    return Math.round((before + ((after - before) * (nm - a)) / (b - a)) * 1e4) / 1e4
  }
  return { plant, reflectance: Array.from({ length: 71 }, (_, i) => at(380 + i * 5)) }
})
writeFileSync(new URL('./data/leaves.json', import.meta.url), JSON.stringify({
  source: 'Kokaly R.F. et al. (2017), USGS Spectral Library Version 7, U.S. Geological Survey Data Series 1035, https://doi.org/10.3133/ds1035',
  licence: 'Public domain (work of the US government, 17 U.S.C. §105)',
  nm: { from: 380, to: 730, step: 5 },
  note: 'Fresh leaves, needles and grass, linearly interpolated.',
  samples,
}) + '\n')
console.log(samples.length, 'plants')
