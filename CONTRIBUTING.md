# Contributing to bromsilber

Glad you are here. Bug reports, better measurements, new films and printers, translations and code are all welcome. For
anything large, open an issue first so that nobody does the same work twice.

## Set up

You need Node 24 (what CI uses) and a browser with WebGPU.

```sh
git clone https://github.com/Bestora/bromsilber.git && cd bromsilber
npm ci
npm run dev                              # the app, with a local address to open
npx vitest run <file>                    # one test file; `npm test` runs all
npm run typecheck                        # engine, packages, tools
npm run typecheck -w @bromsilber/web     # the Vue app
```

The engine's tests use WebGPU in Node. On Linux without a graphics card, install Mesa's software Vulkan driver
(`mesa-vulkan-drivers`, `libvulkan1`). The plots below need Python with `matplotlib`.

`docs/ARCHITECTURE.md` says where things live, `docs/PHYSICS.md` how the film works, `docs/DESIGN.md` how the interface looks.

## Rules of the code

- TypeScript, strict, ES modules, imports ending in `.ts`. Only erasable syntax: no enums, parameter properties or namespaces.
- No new dependency without a good reason. If you add one, list it in `THIRD_PARTY.md` and `tools/licences/build.mjs`, then
  run that script.
- Every GPU stage has a plain TypeScript reference in double precision (`<stage>.reference.ts`) and a test comparing both.
- Shaders use `@workgroup_size(8, 8)`, at most 8 storage buffers and no optional WebGPU features: phones must run them.
- Comments say why and give units. Everything is written in English.
- Interface texts come from `apps/web/src/locales`, in English and German.

**Where code and numbers may come from.** bromsilber is MIT, so nothing may be copied or translated from GPL projects
(spektrafilm / agx-emulsion, Negs, Filmulator, darktable, RawTherapee, G'MIC), from *Numerical Recipes*, or from anywhere
else without a licence that allows it. Every number in `data/` names its source; an estimate says that it is one. Do not commit
camera files, vendor ICC profiles, datasheet PDFs or pictures you do not hold the rights to. What you contribute is under the
MIT licence (CIE tables stay CC BY-SA 4.0, see `THIRD_PARTY.md`).

## Add a film from a datasheet

1. Write `data/datasheets/<id>.json` as described in `data/datasheets/README.md`: the published curves, spectral
   sensitivities, dye densities and granularity, with `sources` and `quality`.
2. Check it and look at it next to the original graphs:
   ```sh
   node tools/datasheets/validate.mjs <id>
   python3 tools/datasheets/plot.py <id> plot.png
   ```
3. In `tools/fit/catalogue.ts` give the box its colours, and an estimate in `RMS_ESTIMATES` if no granularity is published. If you have a
   source for what is printed along the film's edge, or for its DX number, add them to `EDGE_TEXT` and `DX_NUMBERS` there.
4. Fit the crystal model: `node tools/fit/fit-all.ts <id>`. It writes `data/films/<id>.json` and the film list, and prints how
   far the simulation is from the datasheet. Do not edit the fitted file by hand.
5. Add a German description under `about.films.<id>` in `apps/web/src/locales/de/data.json`.
6. Measure what its pictures look like, so that "Find a film" knows it: `node tools/looks/build.ts` (all films, a few minutes).
7. `npx vitest run apps/web/src/data-text.test.ts apps/web/src/components/film/box.test.ts apps/web/src/components/finder`

For papers and print films do steps 1 and 2, then run `node tools/papers/build.ts` (without ids, so that the list of papers is
rewritten), describe them under `about.papers` and run the tests of step 7.

## Design a film

No code needed: open the **Emulsion lab** in the app, start from a film, change its layers and crystals, watch the curves, and
share the result as a `.film.json` file.

To ship one with the app, add an entry to `DESIGNS` in `tools/fit/design.ts`. Either change a fitted film (`needs` names it)
or, for black and white, call `invent()` with a few numbers for the curve, a spectral sensitivity and a granularity. Give it a
name of its own, not somebody's trademark. Then run `node tools/fit/fit-all.ts <id>` and do steps 5 to 7 above.

## Add a printer

1. Copy the closest file in `data/printers/` to `<id>.json`. The fields are the `Printer` and `Medium` types in
   `packages/printing/src/printers.ts`; lengths are millimetres. Name your `sources`, and put everything you could not verify
   into `unverified` so that the app can say so.
2. Import it in `printers.ts` and add it to the end of `PRINTERS` (a test expects the first two to stay where they are).
3. A profile name with a note in brackets needs its German under `names.profiles` in `locales/de/data.json`.
4. Add its printing instructions to `packages/printing/src/guides.ts`, in English and German; every printer has them.
5. Run `npx vitest run packages/printing/test apps/web/src/data-text.test.ts`.

If you own the printer, tell us how large it really prints and what it cuts off at the edges: that beats any specification.

## Add a language

1. Copy `apps/web/src/locales/en/` to `locales/<lang>/` and translate. For `data.json` use the German file as the pattern: it
   also holds the descriptions of films and papers, which English reads from the data files.
2. Add the language where `'en' | 'de'` is spelled out: `i18n.ts` (also `LANGUAGES`), `stores/text.ts` (also loads
   `state.json`), `stores/settings.ts` (detection), `contracts.ts` and `components/shell/SettingsDialog.vue`, where the
   language is listed under its own name.
3. Printing guides (`packages/printing/src/guides.ts`, `components/print/GuideSheet.vue`) and the desktop menu
   (`apps/desktop/src/menu.js`, `main.js`) hold their own texts. Without them they stay English.
4. `npm run typecheck -w @bromsilber/web`, then click through the app on a narrow screen too: long words are what breaks.

## Pull requests

Keep them small and say what changes for the person using the app. Run the tests you touched and the two type checks. For
interface changes add screenshots from the running app, desktop and phone.
