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
  // Same print grain index as Portra 400BW and T400CN, for which Kodak states 9.
  'kodak-bw400cn': 9,
  'bergger-pancro-400': 15, 'foma-retropan-320': 15, 'rollei-ortho-25': 8, 'rollei-pan-25': 8,
  'konica-professional-160': 4, 'polaroid-52': 11, 'polaroid-53': 13, 'polaroid-64t': 10, 'polaroid-665-negative': 7, 'polaroid-665': 9,
  'polaroid-690': 12, 'polaroid-72': 10,
}

/**
 * Films that are only ever used behind a filter carry it in their sensitivity, so that they work as they are. Aerochrome is
 * exposed through a minus-blue No. 12; the deep yellow 15 is the closest filter in data/spectra.
 */
export const TAKING_FILTERS: Record<string, string> = { 'kodak-aerochrome-iii-infrared-film-1443': 'wratten_15' }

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
  'rollei-infrared-400':
    'Black-and-white negative film sensitised into the near infrared (to about 750 nm) on a clear polyester base, fine-grained and sharp. Used with red and infrared filters and for general photography. Camera files hold no infrared, so leaves stay dark here.',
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
  'kodak-ektachrome-100-plus': ['#1f5fa8', '#e8722c'], 'kodak-ektachrome-100': ['#1f5fa8', '#e8e4da'], 'kodak-ektachrome-160t': ['#23406f', '#5f9e8f'],
  'kodak-ektachrome-320t': ['#23406f', '#e2a13a'], 'kodak-ektachrome-400x': ['#1f5fa8', '#b83a24', '#f2c744'],
  'kodak-ektachrome-64t': ['#23406f', '#9fc7e8'], 'kodak-ektachrome-p1600': ['#2a2350', '#e8b23a'], 'kodak-elite-chrome-100': ['#f2b705', '#2456a6'],
  'kodak-elite-chrome-200': ['#f2b705', '#2f7d4f'], 'kodak-elite-chrome-400': ['#f2b705', '#6a3d8f'],
  'kodak-elite-chrome-extra-color-100': ['#f2b705', '#c8312f'],
  'kodak-bw400cn': ['#d9d3c4', '#1b1b1b', '#e8b423'], 'kodak-ektapan': ['#f0b922', '#6b6e72'], 'kodak-elite-color-200': ['#e8ad2e', '#1f4e9a'],
  'kodak-elite-color-400': ['#e8ad2e', '#a8232b'], 'kodak-portra-400bw': ['#e9c77e', '#2b2b2b'], 'kodak-supra-100': ['#f0c04a', '#1f6f5c'],
  'kodak-supra-400': ['#f0c04a', '#23407a'], 'kodak-supra-800': ['#f0c04a', '#5a2350'], 'kodak-t400cn': ['#e8b423', '#3f6f8f'],
  'kodak-tri-x-320': ['#d99a1c', '#4a2a6e', '#1b1b1b'], 'kodak-ultra-color-100uc': ['#e9c77e', '#b3261e'],
  'kodak-ultra-color-400uc': ['#e9c77e', '#6a2c8a'], 'kodak-verichrome-pan': ['#e9b824', '#2f6b46'],
  'bergger-pancro-400': ['#7b1d23', '#ffffff'], 'foma-retropan-320': ['#c9b58a', '#4a2e1f'], 'fomapan-r-100': ['#1b4f9c', '#ffffff', '#c8102e'],
  'orwo-n75': ['#10357a', '#ffffff'], 'rollei-infrared-400': ['#d4116f', '#111111'], 'rollei-ortho-25': ['#ec6b23', '#111111'],
  'rollei-pan-25': ['#f2c300', '#111111'], 'rollei-retro-400s': ['#e4173e', '#ffffff', '#111111'], 'rollei-superpan-200': ['#5b3d8f', '#ffffff'],
  'agfa-scala-200x': ['#111111', '#d7262f'], 'agfachrome-rsx-ii-200': ['#e4572e', '#5b2a86'], 'agfachrome-rsx-ii-50': ['#e4572e', '#20242a'],
  'agfacolor-portrait-160': ['#b5654a', '#efe3d3'],
  'agfacolor-optima-100': ['#c8102e', '#f2f2ee'], 'agfacolor-optima-200': ['#c8102e', '#f0a81c'], 'agfacolor-optima-400': ['#c8102e', '#1f2a44'],
  'fuji-64t-type-ii': ['#5a4a9c', '#1a5c4a'], 'fuji-npz-800': ['#3c6e71', '#d8c3a5'], 'fuji-provia-400f': ['#1a5c8a', '#c9ced3'],
  'fuji-sensia-200': ['#2f7fb5', '#e8a33a'], 'fuji-sensia-400': ['#2f7fb5', '#c8372d'], 'fuji-t64': ['#3b2f6b', '#e9e4da'],
  'fuji-true-definition-400': ['#1f7a4a', '#1d6fb8'], 'fuji-velvia-100f': ['#0f6b4f', '#b8327a'],
  'konica-centuria-super-1600': ['#0a2a66', '#9aa0a6', '#f4f4f0'], 'konica-centuria-super-200': ['#0a4ea2', '#2e9e48', '#f4f4f0'],
  'konica-centuria-super-800': ['#0a4ea2', '#6a2c91', '#f4f4f0'], 'konica-chrome-centuria-100': ['#0d2f6e', '#2e9e48'],
  'konica-chrome-centuria-200': ['#0d2f6e', '#e8b800'], 'konica-chrome-r-100': ['#14539a', '#c2272d'],
  'konica-professional-160': ['#1c78c0', '#8a5a3c', '#111111'], 'konica-vx-100': ['#1565c0', '#2e9e48'], 'konica-vx-super-400': ['#1565c0', '#e8641b'],
  'polaroid-52': ['#111111', '#f2f2ee'], 'polaroid-53': ['#111111', '#d9342b'], 'polaroid-64t': ['#f2f2ee', '#e8861b'],
  'polaroid-665-negative': ['#111111', '#2e9e48'], 'polaroid-665': ['#f2f2ee', '#111111', '#2e9e48'],
  'polaroid-690': ['#f2f2ee', '#111111', '#d9342b'], 'polaroid-72': ['#111111', '#e8b800'],
  'kodak-ektapress-pj100': ['#1d1d1f', '#f2b705', '#c9252d'], 'kodak-ektapress-pj400': ['#1d1d1f', '#f2b705', '#1f6f50'],
  'kodak-ektapress-pj800': ['#1d1d1f', '#f2b705', '#1f4e9c'], 'kodak-high-definition-200': ['#f6b800', '#0f7c8c'],
  'kodak-high-definition-400': ['#f6b800', '#b8441f'], 'kodak-portra-100t': ['#f2b705', '#27508f'], 'kodak-pro-100t': ['#f2b705', '#56637a'],
  'kodak-royal-gold-100': ['#d9a520', '#1f3c88'], 'kodak-royal-gold-1000': ['#d9a520', '#4b2a6b'],
  'kodak-royal-gold-200': ['#d9a520', '#2f6b3a'], 'kodak-royal-gold-25': ['#d9a520', '#1b1b1b'], 'kodak-royal-gold-400': ['#d9a520', '#a3242c'],
  'fuji-eterna-250d-8563': ['#d9801f', '#111111'], 'fuji-eterna-vivid-160-8543': ['#c8102e', '#f39800'], 'fuji-f-125-8532': ['#00965e', '#d0006f'],
  'fuji-f-250d-8562': ['#00965e', '#e60012'], 'fuji-f-250t-8552': ['#00965e', '#f39800'], 'fuji-f-64d-8522': ['#00965e', '#0057b8'],
  'kodak-500t-5230': ['#f2b300', '#333f48'], 'kodak-ektachrome-64t-7280': ['#f2b300', '#0067a5'], 'kodak-exr-200t-5293': ['#c8102e', '#f2b300'],
  'kodak-exr-500t-5298': ['#c8102e', '#111111'], 'kodak-plus-x-reversal-7265': ['#f2b300', '#111111'],
  'kodak-tri-x-reversal-7266': ['#f2b300', '#c8102e'], 'kodak-vision-200t-5274': ['#d81f26', '#f2b300'],
  'kodak-vision-500t-5263': ['#7a8a99', '#f2b300'], 'kodak-vision-800t-5289': ['#111111', '#f2b300'], 'kodak-vision2-100t-5212': ['#f2b300', '#00843d'],
  'kodak-vision2-200t-5217': ['#f2b300', '#6a2c91'], 'kodak-vision2-250d-5205': ['#f2b300', '#0066b3'],
  'kodak-vision2-500t-5218': ['#f2b300', '#c8102e'], 'kodak-vision2-500t-5260': ['#f2b300', '#e35205'],
  'kodak-vision2-50d-5201': ['#f2b300', '#0066b3', '#ffffff'], 'kodak-vision2-expression-500t-5229': ['#f2b300', '#8c8c8c'],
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
  'fuji-64t-type-ii': 'FUJI RTPII', 'fuji-provia-400f': 'FUJI RHPIII', 'fuji-sensia-200': 'FUJI RM', 'fuji-sensia-400': 'FUJI RH',
  'fuji-true-definition-400': 'FUJI TD400', 'fuji-velvia-100f': 'FUJI RVP100F',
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
  'agfacolor-portrait-160': '49-2', 'agfacolor-optima-100': '49-14', 'agfacolor-optima-200': '49-15', 'agfacolor-optima-400': '49-10',
  'konica-centuria-super-1600': '26-4', 'konica-centuria-super-200': '26-3', 'konica-vx-super-400': '28-7',
}

/**
 * The size a film is mainly sold in, where that is not 35 mm: a film that was ever sold in 35 mm cartridges counts as small format, every other
 * one as the smallest size of its data sheet, roll film as 6 × 6. Colour film for the cinema goes by its process.
 */
const MAIN_FORMAT: Record<string, Packaging['format']> = {
  // Rolls of 120, some of them sheets as well (Kodak F-7, F-4017, E-29)
  'kodak-verichrome-pan': '6x6', 'kodak-tri-x-320': '6x6', 'kodak-pro-100t': '6x6',
  // Rolls 70 mm wide, for cameras in aircraft
  'kodak-aerochrome-iii-infrared-film-1443': '6x6', 'kodak-aerocolor-iv-2460': '6x6',
  // Sheets (F-10)
  'kodak-ektapan': '4x5',
  // Cinema
  'kodak-5222': 'super-35', 'kodak-plus-x-5231': 'super-35', 'orwo-un-54': 'super-35', 'orwo-n75': 'super-35',
  'kodak-plus-x-reversal-7265': 'super-8', 'kodak-tri-x-reversal-7266': 'super-8', 'kodak-ektachrome-64t-7280': 'super-8',
  // Instant film has no other size
  'fuji-fp-100c': 'pack-film', 'fuji-instax-color': 'instax-mini', 'polaroid-55': '4x5', 'polaroid-55-negative': '4x5', 'polaroid-600': 'polaroid',
  'polaroid-664': 'pack-film', 'polaroid-667': 'pack-film', 'polaroid-669': 'pack-film',
  'polaroid-52': '4x5', 'polaroid-53': '4x5', 'polaroid-64t': '4x5', 'polaroid-665-negative': 'pack-film', 'polaroid-665': 'pack-film',
  'polaroid-690': 'pack-film', 'polaroid-72': '4x5',
}

export function packagingFor(id: string, name: string, maker = '', process = ''): Packaging {
  const format = MAIN_FORMAT[id] ?? (process === 'ECN-2' ? 'super-35' : undefined)
  const key = Object.keys(BY_MAKER).find(m => maker.includes(m) || name.includes(m))
  return { colors: COLOURS[id] ?? (key ? BY_MAKER[key] : ['#8d8a83', '#1f1f1f']), edgeText: EDGE_TEXT[id] ?? name.toUpperCase(), ...(DX_NUMBERS[id] ? { dx: DX_NUMBERS[id] } : {}), ...(format ? { format } : {}) }
}
