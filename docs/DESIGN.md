# Interface design

## Idea

The interface is a **grey card**. Photographers judge exposure and colour against 18 % grey, so the whole app is that grey: neutral, calm, and the
only honest surround for a picture. Colour belongs to the pictures and to the film boxes. The one thing people should remember is that everything
they see is drawn from the physics: the bands on a film box are the real colours of its dyes, the cross-section in the emulsion lab is to scale,
and zooming into a picture never stops at pixels but ends at single silver crystals.

For photographers who shoot digital and love film. First job: turn a RAW file into a frame that looks exposed on real film, within a minute, on a phone or
a desktop. Second job: let people build films that never existed. Third: get the result on paper in the right colours.

## Tokens (`styles/tokens.css`)

| Token | Grey card (default) | Safelight |
|---|---|---|
| `--card` surround of the picture, app background | `#777777` | `#000000` |
| `--panel` controls | `#8f8f8f` | `#140200` |
| `--panel-raised` fields, menus, sheets | `#b4b4b4` | `#260500` |
| `--groove` slider tracks, wells, dividers | `#5e5e5e` | `#3a0800` |
| `--ink` text and icons | `#000000` | `#ff4a26` |
| `--ink-soft` secondary text (only on panel and raised) | `#1f1f1f` | `#e53e1f` |
| `--paper` light table, prints | `#f7f7f7` | `#ff4a26` |
| `--film` colour of the loaded film's box, set at run time | from the film | `#ff4a26` |
| `--film-ink` readable text on `--film` | black or white | `#000000` |
| `--focus` | `#000000` with a 2 px `#ffffff` ring | `#ff9a80` |

Greys are strictly neutral (R = G = B). The safelight theme turns the chrome red and dark for working at night; pictures keep their colours.
No other accent colours. Errors use words and an icon, not only colour.

**Type.** One variable family, Archivo, and its width axis does the work: expanded and heavy (`wdth 125, wght 800`) for the numbers on film boxes and the
name of the current film; normal (`wdth 100`) for text; condensed (`wdth 80, wght 500`) for control names and values in tight panels, with tabular
figures. Sizes: 12, 14, 16, 20, 28, 44 px. Sentence case everywhere. Capitals only where film has them: edge print and film codes.

**Space and shape.** 4 px grid. Radius 2 px for controls, 0 for prints, boxes and panels, and the rounded rectangle of a film perforation (r = 25 % of the
height) for toggles and frame selection. No shadows except under things that lie on the light table. No gradients except the ones in photographs.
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

Other views: **Roll** (light table with all photos), **Film shelf** (inside the Film station: boxes on shelves), **Emulsion lab** (full screen).

**Film box** (`FilmBox.vue`): drawn as SVG from the film's data. Front panel in the box colour, the ISO number huge and expanded, the name below, and
three bands whose colours are computed from the emulsion's dye spectra in white light and whose heights follow the maximum density of each layer.
Black-and-white films get bands of grey that follow their characteristic curve. Works from 40 px (icon) to 400 px.

**Emulsion lab**: the cross-section is the control. Layers are drawn to scale in µm with real crystals (sizes, shapes, coverage from the data); drag a layer's edge
to change its thickness, tap a layer to edit crystals, sensitivity and dye. Characteristic curve, grain sample and a test picture update live.
Problems found by `validateFilm` appear next to the layer they concern.

## Pictures for Instagram (`components/share`)

Film has always carried print along its edge. Everything we write on film is such print, exposed like the photo, so it glows a little: amber on
colour film, white on black-and-white film, dark on the negative. The edge of the photo says what it is: title and film. The edge of the negative
says where it was made. That is the watermark: the mark and the address, in full and in lower case, as it has to be typed. No claims, no numbers.
On by default, one switch turns it off.

- **Film strip**: 35 mm film to scale, the photo with its negative. The negative comes second, so that where it is cut off its upper part stays,
  which is where the faces are. At least half of it can be seen, in a landscape story all of it. Upright photos in a post or square lie next to
  their negative, on half-frame film, which is made for upright pictures.
- **Print**: white paper, a thin black edge as from a filed-out negative carrier, title, film and address below like a caption.
- **Full picture**: the only look with print on the photo, and only title and address.
- Long titles are set narrower first, as Archivo can, and only then smaller. They are never changed or cut off.
- A story keeps everything that has to be read out of the top 250 and the bottom 340 pixels, where Instagram puts its own controls.

`layout.test.ts` and `draw.test.ts` check all of this for every format, look and aspect ratio.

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
