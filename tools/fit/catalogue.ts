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
  'kodak-verita-200d-5206': 5, 'kodak-vision-320t-5277': 7, 'fuji-neopan-400': 15, 'fuji-neopan-1600': 17, 'konica-impresa-50': 3,
  // Instant prints are seen at their own size: little grain beside their low resolution. The Type 55 negative is very fine.
  'polaroid-55': 8, 'polaroid-55-negative': 6, 'polaroid-600': 14, 'polaroid-664': 10, 'polaroid-667': 16, 'polaroid-669': 12,
}

/**
 * Films that are only ever used behind a filter carry it in their sensitivity, so that they work as they are. Aerochrome is
 * exposed through a minus-blue No. 12; the deep yellow 15 is the closest filter in data/spectra.
 */
export const TAKING_FILTERS: Record<string, string> = { 'kodak-aerochrome-iii-infrared-film-1443': 'wratten_15' }

/**
 * Films with a sound data sheet that the simulation does not render as the real film does, and why. `fit-all.ts` makes them only when named.
 */
export const HELD_BACK: Record<string, string> = Object.fromEntries(
  ['kodak-portra-160nc', 'kodak-portra-160vc', 'kodak-portra-400nc', 'kodak-portra-400vc'].map(id =>
    [id, 'red record sensitised like that of the eye, deep into yellow-green: without its stronger colour correction foliage turns brown (docs/PHYSICS.md section 6)']))

/** Descriptions where the datasheet promises something the simulation cannot show. */
export const DESCRIPTIONS: Record<string, string> = {
  'kodak-portra-160vc':
    'The more vivid version of Portra 160NC: stronger colours and slightly higher contrast, with extremely fine grain. Kodak published its curves, but not how much stronger the colours are; that part is an estimate.',
  'kodak-portra-400vc':
    'The more vivid version of Portra 400NC: stronger colours and slightly higher contrast, for flat or overcast light. Kodak published its curves, but not how much stronger the colours are; that part is an estimate.',
  'kodak-aerochrome-iii-infrared-film-1443':
    'False-colour slide film for aerial survey, behind its deep yellow filter. Real vegetation turns red on it through infrared, which camera files do not hold: here leaves turn blue and red things green.',
  'fuji-eterna-500-vivid':
    'Tungsten-balanced motion picture negative from Fuji, the Vivid version of Eterna 500: stronger colours, more contrast.',
  'fuji-eterna-500':
    'Tungsten-balanced motion picture negative from Fuji, rated ISO 500, with restrained colour and contrast, for interiors and night.',
  'fuji-pro-160c':
    'Professional colour negative film rated ISO 160, the sister of Pro 160S with more contrast and stronger colour.',
  'fuji-pro-160s':
    'Professional colour negative film rated ISO 160 for portraits: soft rendering, natural skin tones.',
  'kodak-5247-ii-alt':
    'Tungsten-balanced motion picture negative from Kodak, rated ISO 125, from the time before EXR and Vision.',
  'kodak-aerocolor-iv-2460':
    'Colour negative film for aerial photography, without an orange mask.',
  'kodak-exr-100t-5248':
    'Fine-grained tungsten-balanced motion picture negative rated ISO 100, from Kodak’s EXR series.',
  'kodak-vericolor-iii':
    'Professional portrait film rated ISO 160, the predecessor of Portra.',
  'kodak-verita-200d-5206':
    'A newer daylight motion picture negative from Kodak, rated ISO 200.',
  'kodak-vision-320t-5277':
    'Tungsten-balanced motion picture negative rated ISO 320, known for its soft, flat rendering.',
  'kodak-high-speed-infrared':
    'Black-and-white infrared film without antihalation layer: coarse grain and a glow around bright things. Camera files hold no infrared, so leaves do not turn white here. A red filter darkens the sky.',
}

/** Box colours in the spirit of the product, main colour first; not the trademarked artwork. */
const COLOURS: Record<string, string[]> = {
  'kodak-gold-100': ['#e8ad2e', '#7a2a18'], 'kodak-portra-160nc': ['#efd9a7', '#4d5c86'], 'kodak-portra-160vc': ['#efd9a7', '#9c2f45'],
  'kodak-portra-400nc': ['#e9c77e', '#2f5668'], 'kodak-portra-400vc': ['#e9c77e', '#a8432a'],
  'kodak-portra-160': ['#efd9a7', '#7c4a3a'], 'kodak-portra-400': ['#e9c77e', '#6d2f3f'], 'kodak-portra-800': ['#d9a441', '#3f2a44'],
  'kodak-ektar-100': ['#b8232f', '#f3e9d8', '#1e1a18'], 'kodak-gold-200': ['#e8ad2e', '#5b3315'], 'kodak-ultramax-400': ['#27457d', '#f0b63a'],
  'kodak-tri-x-400': ['#e6b422', '#1b1b1b'], 'kodak-t-max-100': ['#3a3f46', '#d5502f'], 'kodak-t-max-400': ['#3a3f46', '#e0a526'],
  'kodak-t-max-p3200': ['#1f2125', '#c43b6b'], 'kodak-ektachrome-100d': ['#1f5fa8', '#f2c744'], 'kodachrome-64': ['#c2402a', '#f4d35e', '#2a2a2a'],
  'kodak-aerochrome-iii-infrared-film-1443': ['#a3173f', '#1d6f63'], 'fuji-velvia-50': ['#0f6b4f', '#d94b7b'], 'fuji-velvia-100': ['#146c5a', '#e2734a'],
  'fuji-provia-100f': ['#1a5c8a', '#8cc1a0'], 'fuji-astia-100f': ['#7aa6a1', '#f1d6cf'], 'fuji-pro-400h': ['#5e8f87', '#efe9dc'],
  'kodachrome-25': ['#f0b323', '#a82a24', '#1f1c1a'], 'kodachrome-200': ['#d8891c', '#6f1d22', '#2a2a2a'],
  'kodak-ektachrome-64': ['#2f6db0', '#f2c744'], 'kodak-ektachrome-e100vs': ['#1c4f9c', '#d8402c'], 'kodak-ektachrome-e200': ['#243f7a', '#e9b23a'],
  'kodak-ektachrome-e100g': ['#2a6aa8', '#e8e4da'],
  'kodak-tri-x-pan': ['#f2b705', '#b3261e', '#1b1b1b'], 'kodak-plus-x-125': ['#f0a92a', '#63307a'],
  'kodak-high-speed-infrared': ['#e8ad2e', '#7d1022'], 'kodak-technical-pan': ['#e8b02c', '#2c3f55'],
  'kodak-vision-500t-5279': ['#1c2a52', '#e8b02a'], 'kodak-vision-250d-5246': ['#e6a823', '#1f6f8b'], 'kodak-exr-50d-5245': ['#f0c230', '#2b6a4a'],
  'kodak-plus-x-5231': ['#f2c531', '#1c1c1c', '#c9372c'],
  'konica-impresa-50': ['#1c2a57', '#c9a54a', '#f4f4f0'], 'konica-centuria-super-100': ['#0a5ca8', '#f0c419', '#f4f4f0'], 'konica-centuria-super-400': ['#0a5ca8', '#d8392b', '#f4f4f0'],
  'harman-phoenix-200': ['#c6521f', '#23150f'], 'ilford-xp2-super': ['#d8d8d4', '#2e5e4e'],
  'fuji-superia-100': ['#1f7a4a', '#eef0ea', '#c8372d'], 'fuji-superia-200': ['#1f7a4a', '#f0b429'], 'fuji-superia-x-tra-800': ['#1f7a4a', '#6a3d8f'],
  'fuji-superia-1600': ['#1f7a4a', '#1c2340'], 'fuji-pro-800z': ['#2f5468', '#e9e4da'],
  'fuji-neopan-400': ['#e9e6de', '#1f7a5c'], 'fuji-neopan-1600': ['#23282c', '#3f9b6e'], 'fuji-neopan-acros-100': ['#d5d8d3', '#20242a'],
  'fuji-provia-400x': ['#14486e', '#d9a23c'], 'fuji-sensia-100': ['#2f7fb5', '#eef0ea'],
  'agfapan-apx-25': ['#e9e6df', '#b7322c', '#1d1d1f'], 'agfapan-apx-100': ['#e9e6df', '#1d1d1f', '#b7322c'], 'agfapan-apx-400': ['#2a2b2e', '#e9e6df', '#b7322c'],
  'agfa-ultra-100': ['#c72c24', '#f2b81b', '#5a2a82'], 'agfachrome-rsx-ii-100': ['#24508c', '#efe7da', '#b7322c'],
  'polaroid-669': ['#f2efe8', '#1d1d1f'], 'polaroid-600': ['#1d1d1f', '#f2efe8'],
  'polaroid-667': ['#e9e6de', '#2b2b2e'], 'polaroid-664': ['#dcd9d2', '#3a3d42'], 'polaroid-55': ['#efece4', '#7a1f24'],
  'polaroid-55-negative': ['#2a2b2e', '#efece4'],
}

const BY_MAKER: Record<string, string[]> = {
  Kodak: ['#e3a92b', '#40302a'], Fujifilm: ['#1f7a5c', '#eef0ea'], Fuji: ['#1f7a5c', '#eef0ea'], Ilford: ['#e8e6e1', '#22262c'],
  Harman: ['#d9d5cb', '#1d1f22'], Foma: ['#c8d0d8', '#203a5c'], Agfa: ['#b7322c', '#efe7da'], Adox: ['#20242a', '#c9a24a'], Rollei: ['#2b2b2b', '#b6402f'],
  Konica: ['#0a5ca8', '#f4f4f0'], ORWO: ['#1b2a63', '#f2efe6'],
}

/**
 * What the maker prints along the edge, where it differs from our name and a source shows it. Every other film keeps its name.
 * Sources: (F) the figures and tables of edge markings in Fujifilm's Professional Film Data Guide (sections 1-3 and 3-3) and
 * product information bulletins, (A) Agfa F-AF-E7 "margin marks", (K) Kodak's technical data: the product code and the film's
 * letters "are visible along the length of the film", (P) edge print reported from processed film (Photrio; the VueScan film
 * list), (W) Wikipedia "Kodak T-MAX": the edge marking reads TMX, TMY or TMZ.
 */
export const EDGE_TEXT: Record<string, string> = {
  'agfa-vista-100': 'AGFA VISTA 100 3.0', // A
  'agfa-ultra-100': 'AGFA ULTRA 100', // A: margin mark
  'fuji-astia-100f': 'FUJI RAP100F', // F
  'fuji-c200': 'FUJI 200', // F: type designation "200"
  'fuji-neopan-1600': 'FUJI 1600PR', // F
  'fuji-neopan-400': 'FUJI 400PR', // F
  'fuji-neopan-acros-100': 'FUJI 100 ACROS', // F
  'fuji-pro-400h': 'FUJI 400', // F: film type "400"
  'fuji-pro-800z': 'FUJI PRO800Z', // F
  'fuji-provia-100f': 'FUJI RDPIII', // F
  'fuji-provia-400x': 'FUJI RXP', // F
  'fuji-sensia-100': 'FUJI RA', // F
  'fuji-superia-100': 'FUJI S-100', // F: type designation "S-100"
  'fuji-superia-1600': 'FUJI S-1600', // F: type designation "S-1600"
  'fuji-superia-200': 'FUJI S-200', // F: type designation "S-200"
  'fuji-superia-reala': 'FUJI REALA', // F: film type "REALA"
  'fuji-superia-x-tra-400': 'FUJI S-400', // F: type designation "S-400"
  'fuji-velvia-100': 'FUJI RVP100', // F
  'fuji-velvia-50': 'FUJI RVP50', // F
  'kodak-5222': 'EASTMAN 5222', // K
  'kodak-gold-200': 'KODAK GOLD 200-6', // P: "GOLD 200-6 KODAK FILM"
  'kodak-t-max-100': 'KODAK 100TMX', // W, K: Kodak's code for the film
  'kodak-t-max-400': 'KODAK 400TMY-2', // P
  'kodak-t-max-p3200': 'KODAK P3200TMZ', // P
  'kodak-tri-x-400': 'KODAK 400TX', // P
  'kodak-vision3-200t-5213': 'KODAK 5213 EO', // K
  'kodak-vision3-500t-5219': 'KODAK 5219 EJ', // K
}

/**
 * DX number (part 1 - part 2) of the 135 negative films, which carry it as a barcode below the frame numbers. Sources:
 * Fujifilm's bulletins ("latent image bar code": C200, Superia X-TRA 400), Agfa F-AF-E7 ("negative code"), otherwise the
 * four-digit DX extract in The Big Film Database (CC BY-SA 4.0, github.com/merinorus/Open-source-film-database),
 * extract = 16 × part 1 + part 2.
 * Left out: reversal film (Fujifilm's data guide prints DX codes on colour negatives only, its Fujichrome strips carry numbers
 * alone; for Kodachrome and Ektachrome no strip or sheet showing the barcode was found), films without a certain number
 * (Portra 800, Acros II, Foma, Rollei, Adox), and motion picture (KeyKode instead), instant, aerial and infrared film.
 */
export const DX_NUMBERS: Record<string, string> = {
  'agfa-vista-100': '113-11',
  'fuji-c200': '39-1', 'fuji-natura-1600': '39-10', 'fuji-pro-160c': '10-1', 'fuji-pro-160s': '10-0',
  'fuji-pro-400h': '36-8', 'fuji-superia-reala': '36-7', 'fuji-superia-x-tra-400': '39-2', 'fuji-superia-1600': '39-8',
  'harman-phoenix-200': '105-1',
  'ilford-delta-100': '109-15', 'ilford-delta-3200': '108-10', 'ilford-delta-400': '109-8', 'ilford-fp4-plus': '109-12',
  'ilford-hp5-plus': '109-9', 'ilford-ortho-plus': '109-14', 'ilford-pan-f-plus': '109-13', 'ilford-sfx-200': '108-7',
  'ilford-xp2-super': '110-4', 'kentmere-400': '110-10',
  'kodak-ektar-100': '95-12', 'kodak-gold-200': '78-2',
  'kodak-portra-160': '95-14', 'kodak-portra-400': '95-13', 'kodak-proimage-100': '78-9', 'kodak-t-max-100': '67-1',
  'kodak-t-max-400': '67-2', 'kodak-t-max-p3200': '67-9', 'kodak-tri-x-400': '64-5', 'kodak-ultramax-400': '95-7',
  'kodak-vericolor-iii': '112-1',
}

/** Picture sizes of the instant films, from their data sheets: 600 integral, 660-type packs, 4 × 5 inch single sheets. */
const INSTANT_FORMAT: Record<string, Packaging['format']> = {
  'fuji-fp-100c': 'pack-film', 'fuji-instax-color': 'instax-mini', 'polaroid-55': '4x5', 'polaroid-55-negative': '4x5', 'polaroid-600': 'polaroid',
  'polaroid-664': 'pack-film', 'polaroid-667': 'pack-film', 'polaroid-669': 'pack-film',
}

export function packagingFor(id: string, name: string, maker = ''): Packaging {
  const key = Object.keys(BY_MAKER).find(m => maker.includes(m) || name.includes(m))
  return { colors: COLOURS[id] ?? (key ? BY_MAKER[key] : ['#8d8a83', '#1f1f1f']), edgeText: EDGE_TEXT[id] ?? name.toUpperCase(), ...(DX_NUMBERS[id] ? { dx: DX_NUMBERS[id] } : {}), ...(INSTANT_FORMAT[id] ? { format: INSTANT_FORMAT[id] } : {}) }
}
