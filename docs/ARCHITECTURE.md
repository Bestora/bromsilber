# Architecture

Everything runs on the user's device. There is no server.

```
packages/engine    film physics: CPU model (compile, fit) + WebGPU stages + FilmSession            no DOM, runs in workers and Node
packages/raw       camera files → SourceImage: LibRaw as WebAssembly, DNG metadata, JPEG XL tiles
packages/printing  printer database, page layout, ICC, colour charts and printer calibration, PDF
packages/cli       `bromsilber develop photo.CR3 --film …` in Node (Dawn)
apps/web           Vue 3 app (PWA): the user interface; engine runs in a worker
apps/desktop       Electron shell around apps/web for Windows, macOS, Linux
data/datasheets    measurements published by manufacturers     data/films   crystal models fitted to them (film/1)
data/papers        papers and print films (paper/1)            data/scanners, data/developers, data/printers, data/spectra
tools/             scripts that build and check the data
```

## Engine modules

| Module | Files (below `packages/engine/src`) |
|---|---|
| base | `types/*`, `contracts.ts`, `math/*`, `gpu/*`, `testing/*`, `spectral/grid.ts` |
| spectral | `spectral/*`, `stages/expose.ts` |
| colour | `color/*`, `stages/encode.ts` |
| film | `film/compile.ts`, `film/latent.ts`, `film/density.ts`, `film/validate.ts` |
| development | `film/neutral.ts`, `stages/bath.ts`, `stages/develop.ts` |
| crystals | `stages/crystals.ts`, `stages/microscope.ts`, `stages/crystal-wgsl.ts` |
| optics | `optics/*`, `stages/blur.ts`, `stages/fft.ts`, `stages/halation.ts` |
| scan | `scan/*`, `stages/scan.ts`, `stages/direct.ts`, `data/scanners` |
| print | `print/*`, `stages/enlarge.ts`, `data/papers`, `tools/papers` |
| source | `source/*`, `stages/demosaic.ts` |
| meter | `stages/meter.ts`, `film/curves.ts` |
| fit | `film/fit.ts`, `tools/fit`, `data/films` |
| looks (how alike two films are, for finding one) | `tools/looks`, `data/looks.json`, `apps/web/src/components/finder` |
| session | `render/*` |
| export | `export/*` |

A picture runs through the stages like this (coarse = whole frame at ≤ 2048 px, tile = part of the frame plus apron):

```
SourceImage ─► proxy (coarse) ─► expose ─► halation.spread ─┐      ─► bath ─┐
      └──────► tile ─► demosaic ─► expose ─► blur (scatter) ─► halation.merge ─► develop ─► crystals ─► blur (dye clouds)
                                                                                 ─► scan | enlarge | direct ─► encode ─► pixels
```

## Rules for the code

* TypeScript, strict, ES modules, imports with the `.ts` ending. Only erasable syntax (no enums, no parameter properties, no namespaces), so Node runs
  the sources directly. JSON imports use `with { type: 'json' }`.
* No new dependencies without a good reason.
* Shaders are template strings next to their stage, prefixed with `COMMON` from `gpu/wgsl.ts`. `@workgroup_size(8, 8)`, bindings in `@group(0)`,
  at most 8 storage buffers, no optional WebGPU features (phones!). Never rely on `f16`, subgroups or float32-filterable textures.
* Every stage has a plain TypeScript reference in double precision (`<stage>.reference.ts`) and a test that compares both on small fields.
* Comments explain why and give units, not what the next line does. Everything is written in English.
* Tests: `npx vitest run <file>`; type check: `npx tsc -p tsconfig.json --noEmit`.
