# Interface design

## Idea

The interface is a **darkroom**: whatever is not a picture, film or a light table stays in the dark, neutral and calm, so that the photo and the film
boxes are the only things that shine. The one thing people should remember is that everything they see is drawn from the physics: the bands on a film
box are the real colours of its dyes, the cross-section in the emulsion lab is to scale, the pictures on the first page were developed by the app
itself, and zooming into a picture never stops at pixels but ends at single silver crystals.

Real things look real: a film box has a lid and a side and stands on a board, film has thickness and holes, the light table is brightest above its
lamps. The interface around them is flat: no shadows, no gradients.

There are two other lights. The **grey card** is the most honest surround for judging brightness and colour, because photographers judge both against
18 % grey. The **safelight** is red and dark, for working at night.

For photographers who shoot digital and love film. First job: turn a RAW file into a frame that looks exposed on real film, within a minute, on a phone or
a desktop. Second job: let people build films that never existed. Third: get the result on paper in the right colours.

## Tokens (`styles/tokens.css`)

| Token | Dark (default) | Grey card | Safelight |
|---|---|---|---|
| `--card` surround of the picture, app background | `#141414` | `#777777` | `#000000` |
| `--panel` controls | `#1f1f1f` | `#8f8f8f` | `#140200` |
| `--panel-raised` fields, menus, sheets | `#363636` | `#b4b4b4` | `#260500` |
| `--groove` slider tracks, wells, dividers | `#474747` | `#5e5e5e` | `#3a0800` |
| `--ink` text and icons | `#f4f4f4` | `#000000` | `#ff4a26` |
| `--ink-soft` secondary text (only on panel and raised) | `#b6b6b6` | `#1f1f1f` | `#e53e1f` |
| `--paper` prints, `--table` the light table with its falloff | `#f7f7f7` | `#f7f7f7` | `#ff4a26` |
| `--film` colour of the loaded film's box, set at run time | from the film | from the film | `#ff4a26` |
| `--film-ink` readable text on `--film` | black or white | black or white | `#000000` |
| `--focus` | `#ffffff` with a 2 px `#000000` ring | `#000000` with a 2 px `#ffffff` ring | `#ff9a80` |

Greys are strictly neutral (R = G = B). The safelight theme turns the chrome red and dark for working at night; pictures keep their colours.
No other accent colours. Errors use words and an icon, not only colour.

**Type.** One variable family, Archivo, and its width axis does the work: expanded and heavy (`wdth 125, wght 800`) for the numbers on film boxes and the
name of the current film; normal (`wdth 100`) for text; condensed (`wdth 80, wght 500`) for control names and values in tight panels, with tabular
figures. Sizes: 12, 14, 16, 20, 28, 44 px. Sentence case everywhere. Capitals only where film has them: edge print and film codes.

**Space and shape.** 4 px grid. Radius 2 px for controls, 0 for prints, boxes and panels, and the rounded rectangle of a film perforation (r = 25 % of the
height) for toggles and frame selection. No shadows except under things that lie on the light table or stand on a board.
Touch targets at least 44 px, on desktop at least 28 px high.

**Motion.** Only in answer to an action, 120 to 200 ms. One special moment: when a photo is developed for the first time the picture comes up in the tray
over 1.2 s, as it does on paper in the developer (shadows first). Respect `prefers-reduced-motion`.

## Layout

Developing is a real sequence, so the five stations are the navigation: **Film, Expose, Develop, Print, Paper**.
("Print" = scan or darkroom print of the negative. "Paper" = output on a real printer or as a file.)

Desktop (from 960 px)                                         Phone

```
┌───────────────────────────────────────────────────────────┐  ┌──────────────────┐
│ Roll   Film  Expose  Develop  Print  Paper      Undo Export│  │ ‹ Roll    Export │
├──────────────────────────────────────────┬────────────────┤  │                  │
│                                          │ film box       │  │     picture      │
│                                          │ controls of    │  │                  │
│            picture on grey               │ this station   │  │                  │
│                                          │                │  ├──────────────────┤
│ ├──┤ 500 µm            100 %   Compare   │ graph          │  │ controls         │
├──────────────────────────────────────────┴────────────────┤  │ (scrolls)        │
│ film strip with the frames of this roll                   │  ├──────────────────┤
└───────────────────────────────────────────────────────────┘  │ Film Expose … Paper│
                                                               └──────────────────┘
```

Left aligned throughout. The panel is 340 px wide. The film strip shows perforations, edge print and frame numbers of the loaded film.

Other views: **Roll** (light table with all photos), **Film shelf** (inside the Film station: boxes on shelves; the names of the boards stay on top and lead to them), **Emulsion lab** (full screen).

**Find a film** (`finder/`): 211 boxes are too many to choose from, and most people know the names of three. So the app asks what an optician asks: two
pictures of the open photo, "Better like this… or like this?". The question stands above the pictures it is about, and nothing else on the screen
competes with them. The better picture stays where it is; only the other one changes. Names are told at the end, because people choose brands when they
see them: then the box takes the place of the picture that lost.

* **Everybody has to see the difference, and it has to be the film.** How bright a picture is as a whole does not count: it can be set for every film,
  and a darker copy looks like the same film. Neither does grain, which cannot be seen at this size. In colour and contrast a photo differs by less than
  7 units of CIELAB on half of all pairs of colour films, and then one has to search. So the test begins with two opposite tastes, and shows only pairs
  that lie above 11 (8 in black and white, which differs less by nature; on a photo that is nearly black, close to the most films can do).
* **Where to look** stands beside the question in a word or two ("warmer, paler"), measured on the two pictures themselves (`difference.ts`).
* **The next question** is the one whose answer tells the most (`duel.ts`). Films are points in a space of measured colour differences
  (`data/looks.json`), and each colour counts as much as there is of it in the photo; the photo is looked at on a colour film for that, also when black
  and white is asked for, because there sky and stone may be the same grey. What is foretold is within a fifth of what real pictures show.
* **Four questions** are usually enough, and then many films are still possible, because pictures that differ clearly say nothing about small differences.
  So six films are shown at the end that stand for all of them: for nine in ten simulated people with a secret favourite one of them looks the same.

**Contact sheet** (`FilmShelf.vue` with `shelfView: 'photo'`): the same shelf, with the open photo on every film in place of its box, the way photographers
compare pictures. No boards, no shadows, nothing but pictures and names; the loaded film has the mark of the grease pencil. Upright photos stand closer
together. Only pictures on screen are developed, and what is about to come into view (`useContactSheet.ts`, `useInView.ts`); tiles, contact sheet and the
finder all show exactly what loading the film gives (`photoOnFilm.ts`).

**First page** (`EmptyTable.vue`): three strips of film lie across the light table, with pictures the app has developed on them (`tools/render/start.ts`);
the words stand beside their cut ends. The strips being laid down is the only thing that moves.

**Film box** (`FilmBox.vue`): drawn as SVG from the film's data, seen a little from above and from the right. Front panel in the box colour, the ISO number huge and expanded, the name below, and
three bands whose colours are computed from the emulsion's dye spectra in white light and whose heights follow the maximum density of each layer.
Black-and-white films get bands of grey that follow their characteristic curve. Works from 40 px (icon) to 400 px.

**Emulsion lab**: the cross-section is the control. Layers are drawn to scale in µm with real crystals (sizes, shapes, coverage from the data); drag a layer's edge
to change its thickness, tap a layer to edit crystals, sensitivity and dye. Characteristic curve, grain sample and a test picture update live.
Problems found by `validateFilm` appear next to the layer they concern.

## Pictures for Instagram (`components/share`)

The photo is what counts, the film is what makes it ours. Film is looked at on a light table: light comes from below, through the perforations,
and a little into the film around every hole.

- **Film**, the default: the photo fills the format, and the edges of a film lie over it, dark but not so dark that the photo ends there. The
  perforations are a good third smaller than to scale, so that at least 78 % of the photo stay clear. What the photo loses can be chosen ("Crop").
- **Light table**: the whole photo as one frame, to scale. Upright photos stand on half-frame film, which is made for them; there the film fills a
  story, with its perforations where Instagram has its controls. On film without antihalation layer bright lights shine beyond the frame.
- **Print**: white paper, the black edge of a negative carrier filed out by hand, title, film and address below like a caption.
- **Photo only**: only title and address, in white.
- Everything written on film is print along its edge, amber on colour film, white on black and white: the title, the name of the film, the frame
  numbers, and the address.
- The edge is that of the real film: its own lettering ("KODAK 400TX", "FUJI RVP50"; our name where no source shows it), in the maker's manner
  as far as Archivo goes, "12" and "▸12A" every half frame, and on negative film behind each number the DX barcode with the film's number,
  correctly encoded. Films without a known number or without that barcode (slide, motion picture, instant, our own designs) get the numbers alone. The barcode is factory
  print: it may run into the parts of a story that Instagram covers. The same holds for the strip at the bottom of the app.
- On the light table, title and name stand on the upper edge of a sideways frame, numbers, barcode and address on the lower one.
- The address is the whole watermark: the mark and `bestora.github.io/bromsilber`, in full and in lower case, as it has to be typed. It says where
  to find the app and makes no claims. On by default, one switch turns it off.
- Long titles are set narrower first, as Archivo can, and only then smaller. They are never changed or cut off.
- A story keeps title and address out of the top 250 and the bottom 340 pixels, where Instagram puts its own controls.

`layout.test.ts` and `draw.test.ts` check this for every format, look and aspect ratio.

## Words

English is the source language, German is the second one (`locales/en.json`, `locales/de.json`). Plain verbs, sentence case, no marketing.
Use the words of the darkroom where people know them and explain them once in a tooltip (push, grade, dodge, burn, base plus fog).
A button says what happens: "Develop full size", "Save as TIFF", "Print test chart". Errors say what is wrong and what to do.
Numbers carry units: stops, °C, µm, lux·s, ISO.

## Components (`components/ui`, all controlled with `v-model`)

| Component | Props | Notes |
|---|---|---|
| `UiSlider` | `label, min, max, step, unit?, default?, format?, marks?, help?` | value editable as text; double click or button resets; arrow keys, Shift = ×10; `@preview` while dragging, `update:modelValue` always |
| `UiStepper` | `label, options: {value,label}[]` | for stops, grades, time: discrete steps like an enlarger dial |
| `UiSegments` | `label, options` | 2 to 4 exclusive choices |
| `UiSelect` | `label, options, groups?` | native select on phones |
| `UiToggle` | `label, help?` | perforation shape |
| `UiButton` | `kind: 'primary' \| 'plain' \| 'quiet', icon?, busy?, disabled?` | primary uses `--ink` on `--panel-raised` inverted |
| `UiField` | `label, help?, error?` | wraps any input |
| `UiPanel` | `title, collapsible?` | section inside the control panel |
| `UiSheet` | `open, title` | side sheet on desktop, bottom sheet on phones |
| `UiDialog` | `open, title` | native `<dialog>` |
| `UiToast` | through `useToasts().show({ text, action? })` | |
| `UiProgress` | `value, label` | |
| `UiIcon` | `name` | own small stroke set, 20 px grid |

Graphs (`components/graphs`): `CurveGraph`, `SpectrumGraph`, `HistogramGraph`, `GrainGraph`. Lines in `--ink`; colour layers use the real dye or light colour with a
label on the line, never colour alone.
