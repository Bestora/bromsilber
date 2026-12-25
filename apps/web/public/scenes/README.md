# Sample scenes

Small pictures of scene light with real dynamic range. The app shows what a film does with them before anybody has loaded a
photo. Decoder: `tools/scenes/load.ts`. Builder: `tools/scenes/build.ts`.

All scenes are 768 × 512 (3:2). `night-large.bin` is the night street in 1536 × 1024 for the first-start sample.

| File | What it shows | Light (`whiteXy`) | Brightest, stops above mid grey |
|---|---|---|---|
| `night.bin`, `night-large.bin` | Night street, neon sign, lamps, shop windows | 3600 K, estimated | 16 (clipped there) |
| `landscape.bin` | Garden under a sky with clouds | 5539 K | 3 |
| `interior.bin` | Painter's studio in window light | 5503 K, estimated | 6.5 |
| `portrait.bin` | Skin tones: still life with eggs and flat swatches, no person | 5503 K | 3.5 |
| `chart.bin` | 24 colour patches and a wedge from −6 to +6 stops | 5503 K | 6 |
| `wedge.bin` | Grey wedge from −8 to +8 stops, as steps and as a ramp | 5503 K | 8.5 |

## Format

```
bytes 0–3     "BSCN"
bytes 4–7     n, length of the header (unsigned 32 bit, little endian)
bytes 8–8+n   header, JSON in UTF-8
rest          zlib stream (RFC 1950, `DecompressionStream('deflate')`)
```

Header: `width`, `height`, `whiteXy`, `toXyz` (row-major 3×3), `peak` (largest decoded value), `focalLengthMm` (photographs
and still life only).

### Samples

The stream holds `6 · width · height` bytes: first the high bytes of all samples, then the low bytes, both in the same order.
There are three planes, one after the other, each row by row from the top left: **G**, **R − G**, **B − G**.

Each sample is stored as its difference to a prediction from its neighbours in the same plane, modulo 65536
(a neighbour outside the picture counts as 0):

```
plane[x, y] = stored + plane[x−1, y] + plane[x, y−1] − plane[x−1, y−1]        (mod 65536)
R = G + (R−G),  B = G + (B−G)                                                 (mod 65536)
```

### Decoding formula

A 16-bit code `c` of R, G or B is a linear value `v`:

```
v = 0                                 if c = 0
v = 0.18 · 2^((c − 32768) / 2048)     otherwise
c = round(32768 + 2048 · log2(v / 0.18))
```

2048 codes are one stop, the range is ±16 stops around mid grey. The files use multiples of 16 (128 steps per stop, 0.54 %
apart), which is about as precise as the RGBE panoramas and compresses much better.

### Scale and colour

* **Mid grey is 0.18**: an 18 % grey card under the exposure a photographer would meter for this picture. EV 0 is that
  exposure; for the night scene this means shadows stay dark, so do not re-meter the samples automatically.
* Values are **linear Rec.2020, white balanced**: R = G = B is the light of the scene (`whiteXy`).
* `toXyz` takes a sample to XYZ as seen in the scene, not adapted (Rec.2020 → XYZ, then Bradford from D65 to `whiteXy`). So
  daylight film turns the lamps of the night street orange, as it would.
* For the engine (`SourceImage`): `layout: 'rgb'`, floating point, `black` 0, `white = max(1, 1.25 · peak)` so that no lamp is
  mistaken for a clipped sensor, `midGrey = 0.18 / white`, `neutral = [1, 1, 1]`, upright.

```ts
import { loadScene, decodeScene } from '…/tools/scenes/load.ts'

const source = await loadScene('night', { base: import.meta.env.BASE_URL, large: true }) // browser, worker
const same = await decodeScene(await readFile('apps/web/public/scenes/night.bin'))       // Node
```

## Sources, authors, licences

### Photographs

Perspective views cut out of high dynamic range panoramas from [Poly Haven](https://polyhaven.com), all **CC0 1.0** (public
domain). The panoramas are taken as linear Rec.709 with D65, which is what Poly Haven publishes; the files name no primaries.

| File | Source | Author | View: yaw, pitch, focal length, shift | Log average |
|---|---|---|---|---|
| night | <https://polyhaven.com/a/hansaplatz> | Greg Zaal | 90°, 0°, 40 mm, 5 mm | 0.042 |
| landscape | <https://polyhaven.com/a/symmetrical_garden_02> | Dimitrios Savva (photography), Jarod Guest (processing) | −170°, 0°, 30 mm, 2.5 mm | 0.165 |
| interior | <https://polyhaven.com/a/artist_workshop> | Oliksiy Yakovlyev | 88°, −4°, 26 mm | 0.11 |

Focal length and shift refer to a 36 × 24 mm frame. "Log average" is the geometric mean luminance each picture was scaled to
(0.18 would be mid grey); it sets the absolute scale, which the panoramas do not have.

White balance: Poly Haven records 5539 K for the garden. It records none for the other two; 3600 K (street lamps) and 5503 K
(daylight at the window) are our estimates.

### Skin-tone still life

There is no portrait here because we found no camera raw of a person that is clearly free to use, including the rights of the
person shown. `portrait.bin` is rendered by `tools/scenes/stillLife.ts` (path tracer, window light, depth of field; part of
this repository, MIT). The Monte Carlo noise is filtered out of the light (`denoise.ts`), so that the grain seen on this
picture is the film's. Its skin colours are measured:

> Cooksey C.C., Tsai B.K., Allen D.W. (2017), *Reference Data Set of Human Skin Reflectance*, National Institute of Standards
> and Technology, <https://doi.org/10.18434/M38597>. Public domain as a work of the US government
> ([NIST licence statement](https://www.nist.gov/open/license)).

Seven of the 100 subjects, evenly spaced from the lightest to the darkest (luminance 0.47 to 0.14). The sample of that study
does not reach the darkest skin there is. The flat swatches in front, lightest on the left, show the seven spectra as they
are (their chromaticity in the picture is within 3 % of the measurement; the brightness falls off with the distance from the
window). The mottle, pores and freckles on the eggs are procedural and stay between the measured spectra; surroundings are
invented (grey paper, white plaster, black glaze).

### Colour chart and wedge

Made by `tools/scenes/chart.ts`. The patch colours are computed from the **BabelColor average** of spectral measurements of 30
ColorChecker Classic charts (D. Pascale), taken from [colour-science](https://github.com/colour-science/colour), BSD-3-Clause,
Copyright 2013 Colour Developers (licence text: `tools/scenes/data/LICENSE-colour-science.txt`). "ColorChecker" is a trademark
of its owner; this is a synthetic chart, not a product. Steps of the wedges above +2.4 stops are brighter than any reflective
surface: they stand for lights.

## Rebuilding

```sh
node tools/scenes/build.ts <download-dir> [--previews <dir>] [--only night,chart]
```

downloads the 8k panoramas (about 100 MB each) into `<download-dir>` and writes this folder. The still life takes about
five minutes on four cores. The reflectance data in `tools/scenes/data/` comes from `tools/scenes/spectra.ts`.

Tests: `npx vitest run --config tools/scenes/vitest.config.ts`.
