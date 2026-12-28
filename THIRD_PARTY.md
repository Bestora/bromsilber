# Third-party software, data and names

bromsilber's own code is under the MIT licence (© Dennis Rehbehn, see `LICENSE`). This file lists what ships with it that
somebody else made, and on what terms. The web app carries it as `THIRD_PARTY.txt`, followed by the full licence texts
(`node tools/licences/build.mjs` writes that file; run it after changing this one or a dependency).

## Software inside the app

| Software | Licence | Used for |
|---|---|---|
| LibRaw 0.22.3 (WebAssembly), with its DCB, FBDD, X3F and Adobe DNG SDK parts | CDDL 1.0 (also offered under LGPL 2.1) | reading camera files |
| libjpeg (Independent JPEG Group), zlib | IJG, zlib | compressed data inside camera files |
| jxl-oxide (`jxl-oxide-wasm`) and the Rust crates in it | MIT and others, see the texts | JPEG XL inside DNG files |
| Little CMS 2.16, built as `lcms-wasm` (Matt DesLauriers) | MIT | colour profiles |
| `pdf-lib`, `@pdf-lib/standard-fonts`, `@pdf-lib/upng` | MIT; parts from pdf.js and Xpdf under Apache 2.0; font metrics © Adobe | PDF |
| `pako`, `tslib` | MIT and zlib; 0BSD | used by `pdf-lib` |
| `vue`, `pinia`, `vue-i18n` | MIT | interface |
| `idb` | ISC | storage in the browser |
| `@fontsource-variable/archivo`: Archivo, © 2020 The Archivo Project Authors | SIL Open Font License 1.1 | typeface |
| Emscripten runtime, musl, libc++ | MIT, Apache 2.0 with LLVM exception | inside the WebAssembly files |
| Small helpers that Vite and Rolldown add to the built code | MIT | loading the parts of the app |

This software is based in part on the work of the Independent JPEG Group.

The icons and the app mark are drawn for bromsilber.

## LibRaw: the source, and how to replace it

`libraw.wasm` and `libraw.mjs` hold LibRaw 0.22.3. LibRaw offers a choice of the LGPL 2.1 and the CDDL 1.0; bromsilber
passes it on under the CDDL 1.0. Both texts come with the app.

- Source: <https://github.com/LibRaw/LibRaw/archive/refs/tags/0.22.3.tar.gz>, SHA-256
  `7edf96c5b70cff88980a02ab0fc8af125cb6a4a377985573c654439d9d02355c`.
- One change by the bromsilber authors (December 2026): one line of `src/demosaic/xtrans_demosaic.cpp`, which copied past
  the end of a buffer. The exact edit is in `packages/raw/wasm/build.sh`.
- The bridge to JavaScript (`packages/raw/wasm/wrapper.cpp`) is bromsilber's own, MIT.
- None of LibRaw's GPL demosaic packs are included.

To use your own LibRaw: change `packages/raw/wasm/build.sh` (version and checksum, or a further edit of the sources), run it,
then `npm run build`. The two files are separate from the rest of the app and nothing checks which build they are. You may
take the app apart to debug such a change.

## Colour science data: CIE, CC BY-SA 4.0

© International Commission on Illumination (CIE), <https://cie.co.at/data-tables>, licensed
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

| File | What in it is CIE data | CIE datasets (`https://doi.org/10.25039/CIE.DS.` + …) |
|---|---|---|
| `data/spectra/observer.json` | all of it: CIE 1931 2° observer and V(λ) | `xvudnb9b`, `dktna2s3` |
| `data/spectra/illuminants.json` | A, D50, D55, D65, F2, F11, LED-B3, S0, S1, S2 | `8jsxjrsn`, `etgmuqt5`, `qewfb3kp`, `hjfjmt59`, `ukaymjdn`, `vgssnyfg`, `w7zunnny` |
| `data/spectra/light-sources.json` | `halogen_2856k`, `led_white`, `fluorescent_cool_white`, `sodium_high_pressure`, `d50` | `8jsxjrsn`, `vgssnyfg`, `ukaymjdn`, `f6rvvnev`, `etgmuqt5` |
| `data/spectra/densitometry.json` | `visual` (V(λ) × illuminant A) | `dktna2s3`, `8jsxjrsn` |

Changes: cut to 380 to 730 nm, sampled every 5 nm, some rescaled (to a peak or a sum of 1).

What share-alike means here, as we read it: these tables stay under CC BY-SA 4.0. If you pass them on, edited, resampled or
merged into another table, do so under CC BY-SA 4.0, name the CIE and say what you changed. The code that reads them stays
under the MIT licence, and pictures developed with it are not copies of the tables.

## Films, papers, developers and printers

- `data/datasheets/` holds numbers read from datasheets and articles that manufacturers and others have published. Each file
  lists its sources. No documents or figures are copied into the repository. `data/films/` and `data/papers/` are computed
  from these numbers; a few films are invented by us.
- Datasheet files that list `spectral_film_lut` among their sources take numbers from
  [that project's data](https://github.com/JanLohse/spectral_film_lut), MIT licence, © 2026 Jan Lohse: in most of them all the
  curves, in a few only single facts (`usedFor` says which). Films and papers made from them contain those numbers.
- `data/developers/` holds published development times next to our own estimates.
- Most DX numbers in the films (`DX_NUMBERS` in `tools/fit/catalogue.ts`) are single facts looked up in
  [The Big Film Database](https://github.com/merinorus/Open-source-film-database),
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); changed: written as the two parts of the number.
- `data/printers/` holds facts about printers, with sources. No profiles or drivers are included.

## Other spectra

`data/spectra/filters.json` and `light-sources.json` name the source of every entry: transmission curves published by
Edmund Optics, the Kodak Wratten handbook, SCHOTT (KG3), ON Semiconductor (KLI-2113 sensor) and Fujifilm R&D No. 49, the
NIST Atomic Spectra Database, and our own calculations and estimates. The scanners in `data/scanners/` take their curves
from the same places or from estimates of ours, as each file says. The `xenon` spectrum is the measured "Kinoton 75P"
from [colour-science](https://github.com/colour-science/colour) (BSD 3-Clause).

`tools/scenes/data/leaves.json` holds the reflectance of twelve plants, for the tests only, from the USGS Spectral Library Version 7: Kokaly R.F. et
al. (2017), U.S. Geological Survey Data Series 1035, <https://doi.org/10.3133/ds1035>, public domain; resampled to 5 nm. How the engine treats greens
was checked against this library.

The status M and status A weights in `data/spectra/densitometry.json` are computed from the tables of ANSI/ISO 5-3:1995 as
[reprinted for US regulation](https://law.resource.org/pub/us/cfr/ibr/001/aimm.it2.18.1996.pdf). We treat the values as
facts; this has not been checked by a lawyer.

## Sample pictures (`apps/web/public/scenes/`)

- Night street, garden and studio: views cut from panoramas of [Poly Haven](https://polyhaven.com), CC0 1.0:
  [Hansaplatz](https://polyhaven.com/a/hansaplatz) by Greg Zaal,
  [Symmetrical Garden 02](https://polyhaven.com/a/symmetrical_garden_02) by Dimitrios Savva and Jarod Guest,
  [Artist Workshop](https://polyhaven.com/a/artist_workshop) by Oliksiy Yakovlyev.
- Still life: rendered by bromsilber. Skin colours: Cooksey C.C., Tsai B.K., Allen D.W. (2017), *Reference Data Set of Human
  Skin Reflectance*, National Institute of Standards and Technology (NIST), <https://doi.org/10.18434/M38597>. Created by
  NIST employees and not subject to copyright in the United States; it may be subject to foreign copyright, for which NIST
  grants a royalty-free licence ([terms](https://www.nist.gov/open/license)); provided "as is". We changed it in December
  2026: seven of the 100 subjects, three readings averaged, resampled to 5 nm.
- Colour chart: computed from the BabelColor average of 30 ColorChecker Classic charts (D. Pascale), taken from
  colour-science, BSD 3-Clause, © 2013 Colour Developers.
- Grey wedge: computed.

The pictures on the strips of film of the first page (`apps/web/src/components/roll/start/`) were developed by bromsilber from these scenes and from
two camera files of [raw.pixls.us](https://raw.pixls.us), CC0 1.0: Samsung Galaxy S23 (mountains) and Google Pixel 8 Pro (lake).

No camera RAW files are part of the repository.

## Methods from papers

Among the published methods the code implements: gradient based demosaicing (Pekkucuksen and Altunbasak, 2010), CAT16 (Li et
al., 2017), Oklab (Björn Ottosson), the inverse normal distribution (Peter J. Acklam) and the PCG hash (M. E. O'Neill).

## Desktop installers

The installers add Electron (MIT) with Chromium and the libraries in it. The build tool puts their notices into every
installation, as `LICENSE.electron.txt` and `LICENSES.chromium.html`.

Tools that only build and test the project (Vite, TypeScript, Vitest, Playwright and so on) are not shipped.

## Nothing from GPL projects

bromsilber contains no code or data from spektrafilm (agx-emulsion), Negs, Filmulator, darktable, RawTherapee or G'MIC. In
December 2026 its sources and data were compared with theirs, looking for shared runs of numbers, comment words and code.
What they share are standard constants (sRGB, Bradford, CAT16, Oklab, CIE and ISO tables, TIFF tags) and everyday
boilerplate. The same holds for the data of `spectral_film_lut` against spektrafilm and Negs.

Please keep it that way: see `CONTRIBUTING.md`.

## Names and trademarks

Film, paper, filter, developer, printer, camera and software names (Kodak, Portra, Fujifilm, Velvia, Ilford, Harman, Foma,
Adox, Agfa, Rollei, Canon, SELPHY, Epson, Xiaomi, ColorChecker and others) belong to their owners. bromsilber uses them only
to say which published data a simulation was fitted to, or which device a set of facts describes. It is not affiliated with,
sponsored or endorsed by any of them. A simulation is not the product: results may differ from the real material, and they
should not be presented as made on it. Box colours and the invented films are our own.
