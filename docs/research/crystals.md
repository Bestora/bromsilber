# Silver-halide crystal populations

Sizes, shapes, numbers and silver coverage of the light-sensitive grains in camera films, and how many of them a 36 x 24 mm frame holds.

**Status.** Colour-film values rest on layer recipes printed in patents and on a Kodak silver table. No primary source for grain size or silver coverage of current black-and-white films (Tri-X, HP5, T-Max etc.) was found, so all black-and-white defaults are estimates. Patent examples are laboratory coatings, not the composition of any named retail film.

## 1. Terms

| Symbol | Meaning |
|---|---|
| ECD, `D` | equivalent circular diameter: diameter of the circle with the grain's projected area |
| `d` | equivalent sphere diameter (same volume) |
| `t` | tabular grain thickness |
| AR | aspect ratio `D / t` |
| `d50`, `D50` | median (by number) of a log-normal distribution |
| `σ` | standard deviation of `ln(size)` |
| CV | standard deviation / mean of the size |

## 2. Formulas

**Count from silver coverage.** Patents and data sheets quote emulsion coverage as silver mass `m` (g/m²). Silver per volume of AgBr is `6.473 g/cm³ x 107.87/187.77 = 3.72 g/cm³` [S1]. Iodide of a few percent is neglected. Hence

```
solid AgBr volume per area  [µm³/µm²] = 0.269 x m[g/m²]
N [crystals/µm²]                      = 0.269 x m / V_mean[µm³]
```

**Grain volume**

| Habit | Volume | ECD, lying on a face | AR, lying on a face |
|---|---|---|---|
| cube, edge `a` | `a³` | `1.128 a` | 1.13 |
| octahedron, edge `a` | `0.471 a³` | `1.050 a` | 1.29 |
| tabular disc | `(π/4) D² t` | `D` | `D/t` |

These are plain geometry. For a randomly oriented cube the mean projected area is `1.5 a²` (ECD `1.382 a`).

**Log-normal means** (needed because `N` depends on the *mean* volume, not the median):

```
isometric grains:            V_mean = (π/6) d50³ exp(4.5 σ²)
tabular, constant thickness: V_mean = (π/4) t D50² exp(2 σ²)
mean projected area:         A_mean = (π/4) D50² exp(2 σ²)
projected coverage:          c = N x A_mean        (overlapping area per unit film area)
σ = sqrt(ln(1 + CV²))
```

**Per frame.** `N_frame = N_total x 8.64e8 µm²` (36 x 24 mm).

## 3. Size distribution

A log-normal radius is the usual assumption in stochastic grain models [S2]. Real emulsion layers are blends of two or three emulsions, so simulate each component as its own log-normal instead of widening one `σ`.

| Emulsion type | CV | σ (from formula) | Source |
|---|---|---|---|
| monodisperse, reversal films | 8 to 19 % | 0.08 to 0.19 | examples in [S3], [S4] |
| modern tabular | preferably ≤ 25 %, often ≤ 20 % | ≤ 0.25 | [S5], [S6] |
| older tabular | 15 to 38 % reported | 0.15 to 0.37 | prior art cited in [S6] |
| conventional polydisperse B&W | 30 to 60 % | 0.3 to 0.55 | estimate, no measured source |

## 4. Shape and aspect ratio

| Habit | AR | Where used | Source |
|---|---|---|---|
| cubic | about 1 (1.13 by the geometry above) | finest sub-layers; reversal | [S5], [S7] |
| octahedral | about 1.3 | not used in the recipes below | geometry |
| tabular, colour negative | 3 to 25; fast layers 8 to 25 | most layers | tables in [S7], [S8] |
| tabular, reversal | 5 to 8 | low, high and blue layers | table in [S5] |
| tabular, chromogenic test coating | about 9 to 14 (from area and `t`) | 4 sub-layers | [S9] |

## 5. Silver coverage

| Film | Total Ag, g/m² | Kind of value | Source |
|---|---|---|---|
| Kodak Gold 100 / Gold 200 | 5.4 / 5.4 | manufacturer, 1998 | [S10]: 16 tr. oz./1000 ft² |
| Kodak Gold 400 | 8.0 | manufacturer, 1998 | [S10]: 24 tr. oz. |
| Royal Gold 100 / 200 / 400 | 5.7 / 6.0 / 7.4 | manufacturer, 1998 | [S10]: 17 / 18 / 22 tr. oz. |
| commercial ISO 400 colour negative, 1980s | ≥ 9 | statement in a patent | [S11] |
| colour negative patent coating, speed not stated | 5.9 total | recipe | [S8] |
| colour negative patent coating, ISO 1620 | 6.1 (imaging emulsions) | recipe | [S7] |
| colour reversal patent coatings | 4.4 to 4.6 (imaging emulsions) | recipes | [S5], [S3], [S4] |
| tabular dye-image monochrome coating | 3.24 | recipe | [S9] |
| black-and-white camera film | about 2 to 5 | **unverified forum figures** | [S12] |

Conversion: 1 troy oz / 1000 ft² = 0.335 g/m². Kodak's figures are total silver, so they should include any filter and antihalation colloidal silver.

## 6. Layer stacks printed in patents

### 6.1 Colour negative, reported ISO speed 1620 (indicated 800) [S7]

Sizes from the patent's emulsion table (sphere diameter used for volume); `N` and `c` calculated here. The table prints ECD 0.42 µm for one G-slow emulsion whose sphere diameter (0.51) and aspect ratio (9) require about 0.92 µm, so 0.92 is used.

| Layer | Emulsions, ECD x t (µm) | Ag g/m² | N per µm² | Coverage c |
|---|---|---|---|---|
| R slow | 1.0x0.09, 0.85x0.12 | 0.92 | 3.58 | 2.5 |
| R mid | 1.6x0.11, 0.85x0.12 | 0.91 | 1.80 | 2.6 |
| R fast | 2.8x0.11 | 1.05 | 0.54 | 3.3 |
| interlayer-effect donor | 1.6x0.13, 0.53x0.18 | 0.50 | 0.90 | 0.9 |
| G slow | 0.92x0.10, 1.39x0.14, 0.67x0.07 | 0.55 | 3.27 | 1.6 |
| G mid | 1.6x0.11 | 0.34 | 0.41 | 0.8 |
| G fast | 2.8x0.11, 1.39x0.14 | 0.83 | 0.62 | 2.4 |
| B slow | cube 0.19, 0.85x0.16, 0.55x0.12 | 0.54 | 6.06 | 0.8 |
| B fast | 3.2x0.27 | 0.46 | 0.06 | 0.5 |
| **Sum** | | **6.11** | **17.2** | |

### 6.2 Other recipes

| Film | Sizes | Ag g/m² | N per µm² | Per frame |
|---|---|---|---|---|
| colour negative, speed not stated, about ISO 400 by size (estimate) [S8] | ECD 0.19 to 1.54 | 5.6 | 36 (almost half from one 0.19 µm blue emulsion) | 31 billion |
| reversal, > ISO 80 [S5] | 0.25 to 1.10 µm | 4.4 | 32, size read as cube edge (62 as sphere diameter, about 210 as ECD) | 28 billion |
| reversal, speed not stated, R+G only [S3] | 0.3 / 0.5 / 0.6 µm | 2.9 | 22 | 19 billion |
| reversal, ISO 400, R+G only [S4] | 0.45 / 0.60 / 0.80 µm (G mid 0.65) | 2.9 | 7.9 | 6.8 billion |
| tabular monochrome coating [S9] | ECD 0.80 to 1.78, t 0.09 to 0.13 | 3.24 | 7.8 | 6.7 billion |

[S5] does not say which size convention its emulsion table uses; it defines the cube edge only for its cubic grains. [S3] and [S4] give no diameter for their tabular blue layers, so only red and green are counted. Their sizes are treated as sphere diameters.

## 7. Speed and size

Two patent series give speed proportional to about `D²`, i.e. to projected area (at constant thickness):

- [S7]: ECD of the fast red and green emulsions 4.0 / 2.8 / 2.5 / 2.3 / 2.1 µm gives ISO 3205 / 1620 / 1250 / 1025 / 840 (the fast blue grain and the other layers were adjusted too). The end points give an exponent of 2.1, single steps 1.9 to 2.3.
- [S4]: all grain sizes divided by 1.59 turns ISO 400 into ISO 160, an exponent of 2.0.

Working rule for deriving a new stock: `D50(S) = D50(S_ref) x sqrt(S / S_ref)`. It ignores differences in sensitisation and developer, so treat it as a starting point.

## 8. How many crystals are in a 35 mm frame?

AaronFilm advertises 14.7 billion [S13], [S14]. No derivation by its developer was found. Worked backwards:

```
frame area     = 36 mm x 24 mm = 864 mm² = 8.64e8 µm²
N_total        = 14.7e9 / 8.64e8 = 17.0 crystals/µm²
```

Worked forwards from the recipe in 6.1:

```
N_total        = 3.58+1.80+0.54+0.90+3.27+0.41+0.62+6.06+0.06 = 17.2 /µm²
N_frame        = 17.2 x 8.64e8 = 14.9e9
```

Using disc volumes `(π/4) D² t` instead of the table's sphere diameters gives 17.4 /µm², or 15.1e9 (with the misprint of 6.1 left in: 20.5 and 17.7e9).

So 14.7 billion is a plausible figure for a multilayer colour negative. The close match does not show how AaronFilm obtained it. It is **not a constant of 35 mm film**: since `N ∝ m / V_mean`, halving every grain diameter at constant thickness quadruples the count (eight times for cubes). The defaults below span 4 to 67 billion per frame. The finest emulsions dominate the count: in 6.1 the 0.19 µm cubes hold 1 % of the silver but 26 % of the crystals.

Also note that non-imaging fine-grain emulsion (0.07 µm, 0.28 g/m² in the protective layer of [S7]) would alone add about 420 /µm², or 360 billion per frame. Do not count or simulate it as sensitive grains.

**Simulator consequence.** A 6000 x 4000 pixel render has 36 µm² per pixel, about 600 crystals per pixel at 17 /µm². Generate grains procedurally per tile from a seed instead of storing them. The number in an area `A` is Poisson with mean `N x A`.

## 9. Recommended defaults

### 9.1 General

| Parameter | Value | Unit | Range | Source |
|---|---|---|---|---|
| silver per AgBr volume | 3.72 | g/cm³ | 3.66 to 3.72 (4 to 0 % iodide, calculated) | [S1] |
| frame area | 8.64e8 | µm² | fixed | 36 x 24 mm |
| size distribution | log-normal per emulsion component | | | [S2] |
| σ, tabular | 0.25 | | 0.2 to 0.35 | [S5], [S6] |
| σ, monodisperse (reversal) | 0.18 | | 0.08 to 0.19 | [S3], [S4] |
| σ, cubic B&W 32 / 100 / 400 | 0.30 / 0.40 / 0.45 | | 0.3 to 0.55 | estimate |
| AR, cubic | 1.0 | | 1.0 to 1.3 | geometry |
| AR, tabular | from `D/t` below (about 2 to 10) | | 3 to 25 in patents | [S5], [S7] |
| speed-size exponent | 2 | `S ∝ D^n` | 1.9 to 2.3 | [S4], [S7] |

### 9.2 Black and white (all estimates)

One emulsion layer per film, sizes are `d50` (cubic) or `D50` (tabular). `N` and frame count follow from section 2.

| Stock class | Size µm | t µm | σ | Ag g/m² | Range Ag | N /µm² | Crystals per frame |
|---|---|---|---|---|---|---|---|
| cubic, slow (ISO 25 to 50) | 0.25 | - | 0.30 | 3.5 | 2 to 6 | 77 | 66e9 |
| cubic, medium (ISO 100 to 125) | 0.40 | - | 0.40 | 4.0 | 2 to 6 | 16 | 13.5e9 |
| cubic, fast (ISO 400) | 0.60 | - | 0.45 | 5.0 | 2 to 8 | 4.8 | 4.1e9 |
| tabular, ISO 100 | 0.70 | 0.10 | 0.25 | 3.5 | 2 to 5 | 22 | 19e9 |
| tabular, ISO 400 | 1.20 | 0.12 | 0.30 | 4.0 | 2 to 6 | 6.6 | 5.7e9 |

Basis: overall size range 0.2 to 2 µm [S15]; tabular sizes guided by [S9]; silver from the weak range in section 5; ordering between speeds guided by section 7 but compressed, since the slow-to-fast ratio there assumes identical technology. Calibrate these against measured granularity and characteristic curves.

### 9.3 Colour negative (estimate, shaped after [S8] and [S7]; all tabular, σ = 0.25)

Layers from top to bottom: blue, green, red. Each cell is `D50 x t (µm) / Ag g/m² / N per µm²`.

| Sub-layer | ISO 100 | ISO 400 |
|---|---|---|
| B fast | 0.60x0.12 / 0.32 / 2.2 | 1.20x0.15 / 0.45 / 0.6 |
| B slow | 0.25x0.11 / 0.39 / 17 | 0.50x0.14 / 0.55 / 4.8 |
| G fast | 0.60x0.12 / 0.39 / 2.7 | 1.20x0.15 / 0.55 / 0.8 |
| G mid | 0.45x0.10 / 0.56 / 8.4 | 0.90x0.13 / 0.80 / 2.3 |
| G slow | 0.30x0.11 / 0.63 / 19 | 0.60x0.14 / 0.90 / 5.4 |
| R fast | 0.72x0.12 / 0.45 / 2.2 | 1.45x0.15 / 0.65 / 0.6 |
| R mid | 0.47x0.10 / 0.59 / 8.1 | 0.95x0.13 / 0.85 / 2.2 |
| R slow | 0.28x0.10 / 0.45 / 17 | 0.55x0.13 / 0.65 / 5.0 |
| **Imaging Ag, g/m²** | **3.8** (range 3.5 to 5.4) | **5.4** (range 4 to 8) |
| **N total per µm²** | **77** | **22** |
| **Per frame** | **67e9** | **19e9** |

ISO 100 is derived from ISO 400 with half the diameters (section 7), slightly thinner grains and 0.7 x silver (Gold 100 / Gold 400 = 0.67 [S10]). Its count is the least certain number here. Black colloidal silver and yellow filter silver are extra.

### 9.4 Colour reversal, about ISO 100 (estimate, shaped after [S3] and [S5])

Same three sub-layers for each of B, G, R; isometric grains, σ = 0.18.

| Sub-layer (per colour) | d50 µm | Range | Ag g/m² each | N /µm² each |
|---|---|---|---|---|
| fast | 0.55 | 0.5 to 1.1 | 0.50 | 1.3 |
| medium | 0.40 | 0.35 to 0.6 | 0.50 | 3.5 |
| slow | 0.25 | 0.2 to 0.35 | 0.50 | 14 |
| **All 9** | | | **4.5 total** (range 4.4 to 4.6) | **57 total** (49e9 per frame) |

## 10. Open points

- No electron-microscope size statistics for current retail films.
- No primary silver coverage for black-and-white camera films. Measuring one (XRF or silver assay) would fix the largest gap.
- Silver figures from [S10] date from 1998; current films may carry less.
- Patent size columns use different conventions (ECD, sphere diameter, cube edge). Counts change by large factors if misread, as 6.2 shows for [S5].
- How grains are distributed in depth and how tabular grains tilt is not covered here.

## Sources

| Id | Source |
|---|---|
| S1 | Silver bromide, density 6.473 g/cm³: https://en.wikipedia.org/wiki/Silver_bromide |
| S2 | Newson, Delon, Galerne, "Realistic Film Grain Rendering", IPOL 2017: https://www.ipol.im/pub/art/2017/192/article.pdf |
| S3 | US 5213942 (Fuji, reversal): https://patents.google.com/patent/US5213942 |
| S4 | US 5024925 (Fuji, reversal): https://patents.google.com/patent/US5024925 |
| S5 | US 7022468 (Konica, reversal): https://patents.google.com/patent/US7022468 |
| S6 | US 5250403 (Kodak, uniform tabular emulsions): https://patents.google.com/patent/US5250403 |
| S7 | US 6783923 (Fuji, colour negative): https://patents.google.com/patent/US6783923 |
| S8 | US 7074550 (Fuji, colour negative): https://patents.google.com/patent/US7074550 |
| S9 | US 5314794 (tabular dye-image coatings): https://patents.google.com/patent/US5314794 |
| S10 | Kodak J-210, "Sources of Silver in Photographic Processing Facilities", 1998 (third-party copy): https://125px.com/docs/unsorted/kodak/J210.pdf |
| S11 | US 4952485 (Fuji, colour negative): https://patents.google.com/patent/US4952485 |
| S12 | Photrio, "Silver content of BW film" (about 3 to 5 g/m²; other posts imply less). Page refused automated access; read only as a search-result summary, not verified: https://www.photrio.com/forum/threads/silver-content-of-bw-film-in-g-cm2.80776/ |
| S13 | PetaPixel on AaronFilm, 2026-12-15: https://petapixel.com/2026/12/15/this-film-loving-iphone-camera-app-simulates-14-7-billion-silver-halide-crystals/ |
| S14 | CineD on AaronFilm: https://www.cined.com/aaronfilm-iphone-app-simulates-film-physics-down-to-the-silver-halide-crystal/ |
| S15 | "Film Grain, Resolution and Fundamental Film Particles" (0.2 to 2.0 µm): https://cool.culturalheritage.org/videopreservation/library/film_grain_resolution_and_perception_v24.pdf |
