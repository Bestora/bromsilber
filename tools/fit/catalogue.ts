/** What the fit needs to know about particular films beyond their datasheets: estimates, families and the look of the box. */
import type { Packaging } from '../../packages/engine/src/types/film.ts'

/** Datasheet whose single dye curves stand in where a film publishes only a midscale neutral. */
export const DYE_FAMILY = 'kodak-vision3-250d-5207'
/** Datasheet whose panchromatic sensitivity stands in where none is published. */
export const SENSITIVITY_FAMILY = 'ilford-hp5-plus'

/**
 * RMS granularity ×1000 (48 µm, visual density 1.0) where the manufacturer publishes none. All estimates: by analogy with a
 * published film of the same speed and technology (Delta 100 ≈ T-Max 100, HP5 Plus ≈ Tri-X, FP4 Plus ≈ Plus-X, ...).
 */
export const RMS_ESTIMATES: Record<string, number> = {
  'adox-chs-100-ii': 9, 'ilford-pan-f-plus': 6, 'ilford-fp4-plus': 9, 'ilford-hp5-plus': 16, 'ilford-delta-100': 8,
  'ilford-delta-400': 11, 'ilford-delta-3200': 18, 'ilford-ortho-plus': 8, 'ilford-sfx-200': 14, 'ilford-xp2-super': 8,
  'kentmere-400': 17, 'fuji-fp-100c': 10, 'fuji-instax-color': 12, 'harman-phoenix-200': 10, 'kodak-exr-100t-5248': 5,
  'kodak-verita-200d-5206': 5, 'kodak-vision-320t-5277': 7,
}

/**
 * Films that are only ever used behind a filter carry it in their sensitivity, so that they work as they are. Aerochrome is
 * exposed through a minus-blue No. 12; the deep yellow 15 is the closest filter in data/spectra.
 */
export const TAKING_FILTERS: Record<string, string> = { 'kodak-aerochrome-iii-infrared-film-1443': 'wratten_15' }

/** Descriptions where the datasheet promises something the simulation cannot show. */
export const DESCRIPTIONS: Record<string, string> = {
  'kodak-aerochrome-iii-infrared-film-1443':
    'False-colour slide film for aerial survey, behind its deep yellow filter. Real vegetation turns red on it through infrared, which camera files do not hold: here leaves turn blue and red things green.',
}

/** Box colours in the spirit of the product, main colour first; not the trademarked artwork. */
const COLOURS: Record<string, string[]> = {
  'kodak-portra-160': ['#efd9a7', '#7c4a3a'], 'kodak-portra-400': ['#e9c77e', '#6d2f3f'], 'kodak-portra-800': ['#d9a441', '#3f2a44'],
  'kodak-ektar-100': ['#b8232f', '#f3e9d8', '#1e1a18'], 'kodak-gold-200': ['#e8ad2e', '#5b3315'], 'kodak-ultramax-400': ['#27457d', '#f0b63a'],
  'kodak-tri-x-400': ['#e6b422', '#1b1b1b'], 'kodak-t-max-100': ['#3a3f46', '#d5502f'], 'kodak-t-max-400': ['#3a3f46', '#e0a526'],
  'kodak-t-max-p3200': ['#1f2125', '#c43b6b'], 'kodak-ektachrome-100d': ['#1f5fa8', '#f2c744'], 'kodachrome-64': ['#c2402a', '#f4d35e', '#2a2a2a'],
  'kodak-aerochrome-iii-infrared-film-1443': ['#a3173f', '#1d6f63'], 'fuji-velvia-50': ['#0f6b4f', '#d94b7b'], 'fuji-velvia-100': ['#146c5a', '#e2734a'],
  'fuji-provia-100f': ['#1a5c8a', '#8cc1a0'], 'fuji-astia-100f': ['#7aa6a1', '#f1d6cf'], 'fuji-pro-400h': ['#5e8f87', '#efe9dc'],
  'harman-phoenix-200': ['#c6521f', '#23150f'], 'ilford-xp2-super': ['#d8d8d4', '#2e5e4e'],
}

const BY_MAKER: Record<string, string[]> = {
  Kodak: ['#e3a92b', '#40302a'], Fujifilm: ['#1f7a5c', '#eef0ea'], Fuji: ['#1f7a5c', '#eef0ea'], Ilford: ['#e8e6e1', '#22262c'],
  Harman: ['#d9d5cb', '#1d1f22'], Foma: ['#c8d0d8', '#203a5c'], Agfa: ['#b7322c', '#efe7da'], Adox: ['#20242a', '#c9a24a'], Rollei: ['#2b2b2b', '#b6402f'],
}

export function packagingFor(id: string, name: string, maker = ''): Packaging {
  const key = Object.keys(BY_MAKER).find(m => maker.includes(m) || name.includes(m))
  return { colors: COLOURS[id] ?? (key ? BY_MAKER[key] : ['#8d8a83', '#1f1f1f']), edgeText: name.toUpperCase() }
}
