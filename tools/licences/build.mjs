// Writes apps/web/public/THIRD_PARTY.txt, the notices the built app carries: THIRD_PARTY.md as plain text, then the full
// licence texts. Run it after changing THIRD_PARTY.md, a dependency or LibRaw:
//
//   node tools/licences/build.mjs
//
// It stops if a runtime dependency or the LibRaw version is missing from THIRD_PARTY.md, or if jxl-oxide was updated without
// its crate notices: list the crates with `cargo tree -p jxl-oxide-wasm -e normal,no-proc-macro --target
// wasm32-unknown-unknown` in the jxl-oxide source and renew texts/jxl-oxide.txt from their licence files.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'

const root = new URL('../../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8').replace(/\r\n/g, '\n').trim()

/** Packages whose code or files end up in the built app, with the licence files to copy from node_modules. */
const PACKAGES = [
  'vue', '@vue/reactivity', '@vue/runtime-core', '@vue/runtime-dom', '@vue/shared', 'pinia', 'vue-i18n', '@intlify/core-base',
  '@intlify/message-compiler', '@intlify/shared', 'idb', 'pdf-lib', '@pdf-lib/standard-fonts', '@pdf-lib/upng', 'pako',
  'tslib', 'lcms-wasm', '@fontsource-variable/archivo', 'vite', 'rolldown',
]

/** Licence texts that are not found (complete) in an installed package. */
const TEXTS = [
  ['LibRaw and the libraries built into libraw.wasm', 'packages/raw/wasm/LICENSE.LibRaw'],
  ['Emscripten, musl and the Adobe DNG SDK', 'tools/licences/texts/emscripten-musl.txt'],
  ['jxl-oxide-wasm and its Rust crates', 'tools/licences/texts/jxl-oxide.txt'],
  ['Little CMS', 'tools/licences/texts/little-cms.txt'],
  ['zlib code inside pako', 'tools/licences/texts/pako-zlib.txt'],
  ['Adobe font metrics', 'tools/licences/texts/adobe-afm.txt'],
  ['Parts of pdf-lib from pdf.js and Xpdf (Copyright 2012 Mozilla Foundation; 1996-2003 Glyph & Cog, LLC): Apache 2.0',
    'node_modules/jxl-oxide-wasm/LICENSE-APACHE'],
  ['spectral_film_lut', 'tools/licences/texts/spectral_film_lut.txt'],
  ['colour-science', 'tools/scenes/data/LICENSE-colour-science.txt'],
]

const notices = read('THIRD_PARTY.md')

const runtime = ['apps/web', 'packages/engine', 'packages/raw', 'packages/printing']
  .flatMap(folder => Object.keys(JSON.parse(read(`${folder}/package.json`)).dependencies ?? {}))
  .filter(name => !name.startsWith('@bromsilber/'))
const unlisted = runtime.filter(name => !notices.includes(`\`${name}\``))
if (unlisted.length) throw new Error(`THIRD_PARTY.md does not mention: ${unlisted.join(', ')}. Add them there and to this script.`)
const libraw = /^version=(\S+)$/m.exec(read('packages/raw/wasm/build.sh'))?.[1]
if (!libraw || !notices.includes(`LibRaw ${libraw}`)) throw new Error(`THIRD_PARTY.md does not name LibRaw ${libraw}`)

const jxl = JSON.parse(read('node_modules/jxl-oxide-wasm/package.json')).version
if (!read('tools/licences/texts/jxl-oxide.txt').startsWith(`jxl-oxide-wasm ${jxl} `)) {
  throw new Error(`tools/licences/texts/jxl-oxide.txt is not about jxl-oxide-wasm ${jxl}`)
}

/** Markdown without the parts that only mean something when rendered. */
const plain = notices
  .replace(/^\|[-| ]+\|$\n/gm, '')
  .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1 ($2)')
  .replace(/<(https?:[^>]+)>/g, '$1')
  .replace(/`|\*/g, '')

const section = (title, text) => `\n\n${'='.repeat(100)}\n${title}\n${'='.repeat(100)}\n\n${text}`

const fromPackages = PACKAGES.map(name => {
  const folder = `node_modules/${name}`
  if (!existsSync(new URL(folder, root))) throw new Error(`${name} is not installed`)
  const { version, license } = JSON.parse(read(`${folder}/package.json`))
  const files = readdirSync(new URL(folder, root)).filter(file => /^(licen[cs]e|copying|notice)/i.test(file)).sort()
  if (!files.length) throw new Error(`${name} has no licence file`)
  // Vite's file goes on to list what its build tool itself bundles; none of that is in the app.
  const text = files.map(file => read(`${folder}/${file}`).split('# Licenses of bundled dependencies')[0].trim()).join('\n\n')
  return section(`${name} ${version} (${license})`, text)
})

const out = `${plain}${fromPackages.join('')}${TEXTS.map(([title, path]) => section(title, read(path))).join('')}\n`
writeFileSync(new URL('apps/web/public/THIRD_PARTY.txt', root), out)
console.log(`apps/web/public/THIRD_PARTY.txt: ${PACKAGES.length + TEXTS.length} licence texts, ${(out.length / 1024).toFixed(0)} KiB`)
