# DIR couplers, interimage effects, layer structure, masking and dye clouds

Scope: colour negative (C-41 / ECN-2) with notes on reversal (E-6). "Estimate" marks values that no source states
directly. Source keys `[n]` are listed at the end.

## 1. Mechanism

- A colour coupler reacts with oxidised developer (QDI) and forms dye where silver develops. A 4-equivalent coupler
  needs 4 Ag+ per dye molecule, a 2-equivalent coupler needs 2.
- A DIR coupler also releases a development inhibitor. It acts in its own layer (tone compression, smaller dye
  clouds, edge effect / acutance) and diffuses into other layers (interimage effect, IIE: more saturation).
  DIAR (delayed / timed release) couplers release the inhibitor through a timing group, which controls when and how
  far from the coupler it is set free [13].
- Oxidised-developer scavengers in the interlayers block QDI (colour contamination), not the inhibitor.
  Fine-grain (Lippmann) AgBr or colloidal silver can adsorb inhibitor and weaken coupling between layers
  (both estimates, not sourced here).
- In E-6 much of the IIE comes from iodide released in the first (B&W) developer [6][7].

## 2. Interimage strength

Measure: gamma ratio `R = gamma(separation exposure) / gamma(neutral exposure)` per record (Status M). `R = 1`
means independent layers.

| Material | R / G / B | Source |
|---|---|---|
| Kodak conventional negative, masks + DIR (sample 002) | 1.49 / 1.64 / 1.50 | [2] |
| Kodak conventional negative, masks + DIR (sample 102) | 1.15 / 1.42 / 1.29 | [2] |
| Negative for scanning, no masks, weak-IIE DIR (samples 001, 101) | 0.96 to 1.17 | [2] |
| Agfa negative, C / M / Y (examples 1B, 2B) | 1.20-1.30 / 1.30-1.35 / 1.15 | [3] |
| Agfa control without DIR coupler, C / M / Y (example 1A) | 1.10 / 1.08 / 1.05 | [3] |
| Agfa claimed minimum, C / M / Y | >= 1.15 / 1.25 / 1.10 | [3] |

The Agfa films carry an extra black-coupling top layer and were read behind separation filters [3].

Status M is an integral density, so `R` also contains unwanted dye absorption and masking. For green, with the
notation of section 6 (our derivation):

```
R_measured = R_DIR * gamma_M / (gamma_M + (a_CG - m_CG) * gamma_C)
```

Unmasked (`m = 0`) the factor is below 1 (about 0.85), perfectly masked (`m = a`) it is 1.

Reversal [6]: shift in log10 H between neutral and separation exposure at equal analytical density.

| Record | D = 0.5, claimed | D = 1.5, claimed | D = 0.5, control samples 101-105 | D = 1.5, control |
|---|---|---|---|---|
| red (cyan) | 0.20 to 0.40 | 0 to 0.07 | 0.04 to 0.18 | 0.01 to 0.05 |
| green (magenta) | 0.25 to 0.45 | 0 to 0.15 | 0.08 to 0.22 | 0.02 to 0.05 |

The claimed values are a Fuji high-saturation design; the controls were rated low in saturation. In these films IIE
is strong in light tones and weak in shadows. This is not universal: [7] states that first-developer iodide mainly
acts in the high-density areas of the positive.

## 3. Model

All densities below are image densities (without Dmin and mask). `D_j^N(x)` is the datasheet (neutral) curve.
`x_i` is the log exposure of layer `i`, scaled so that equal `x` is neutral. `K_L` is the lateral inhibitor kernel.

```
x_eff,i(r) = x_i(r) + sum_j beta_ij * [ D_j^N(x_i(r)) - (K_L * D_j)(r) ]
D_i(r)     = D_i^N( x_eff,i(r) )
beta_ij    = kappa_ij / gamma_j          gamma_j = neutral gamma of the emitting record j
```

This is our formulation (not from a source). Properties:

- A uniform neutral patch gets zero correction, so datasheet H&D curves stay exact.
- Separation exposure on straight-line curves gives `R_i = (1 + sum_j kappa_ij) / (1 + kappa_ii)`.
- A fine neutral pattern is boosted by up to `1 + sum_j kappa_ij` (edge effect).
- `D_j` depends on `x_eff`: start with `D_j = D_j^N(x_j)` and iterate twice (error about 0.01 log10 H or less
  with the default matrix on straight-line curves).

For a crystal-level simulation: each developing crystal emits inhibitor `s`; the inhibitor field obeys
`(1 - L^2 * laplacian) I = s` (diffusion with trapping), and the development rate is `k0 / (1 + I)` or
`k0 * exp(-I)` (model choice, estimate).

**Lateral kernel.** Steady-state diffusion with trapping has `MTF(f) = 1 / (1 + (2 pi f L)^2)`,
`L = sqrt(D_inh * tau)`. The 1D line spread is `exp(-|x|/L) / (2L)`, the 2D point spread is `K0(r/L) / (2 pi L^2)`.
A Gaussian with `sigma = L * sqrt(2)` has the same variance and is a good GPU substitute.

**Default kappa** (row = receiving record, column = emitting record; estimate, chosen so that `R` = 1.30 / 1.45 /
1.30, within the range of section 2, with adjacent records coupled twice as strongly as red-blue):

| receiver \ emitter | R | G | B |
|---|---|---|---|
| R | 0.15 | 0.23 | 0.12 |
| G | 0.26 | 0.15 | 0.26 |
| B | 0.12 | 0.23 | 0.15 |

Scale the off-diagonal terms per film (Ektar, Velvia: higher; scanning-oriented or old stocks: lower; estimate).

## 4. Diffusion range

Two independent lines of evidence:

1. Rajkowski and Nowak [4] model microdensitometer edge traces of Kodak Gold 100/200/400 (C-41, green) with a
   chemical spread function `(2.303/Kc) * 10^(-2|x|/Kc)`, `Kc = 90 um`. That is `L = Kc / (2 ln 10) = 19.5 um`. The
   authors call the agreement qualitative. Their chemical weight (2 to 6 %) is defined differently from `a` below.
2. Our own fit (estimate; script not in the repository) to the MTF curves in `data/datasheets/*.json` (Portra
   160/400/800, Ektar 100, four Vision3 films, 2.5 to 80 cycles/mm, state of 2026-12-24). These rise above 100 %
   (up to about 120 % in green) because of the edge effect. Model:
   `MTF(f) = (1 - a*G(f)) / (1 - a) / (1 + (f/f0)^q)`, `G` = inhibitor MTF above; `a`, `L`, `f0`, `q` free.

| Record | median a | median L (exponential) | L interquartile | median sigma (separate Gaussian fit) |
|---|---|---|---|---|
| red | 0.21 | 23 um | 8 to 49 um | 33 um |
| green | 0.37 | 15 um | 13 to 19 um | 24 um |
| blue | 0.35 | 17 um | 12 to 21 um | 25 um |

`a / (1 - a)` corresponds to `sum_j kappa_ij`: about 0.3 to 0.6, consistent with the matrix above
(0.50 / 0.67 / 0.50). The parameters are correlated, and red is poorly constrained (weak peak). Most Fuji sheets give
only one "visual" curve; it was not used.

Recommendation: `L = 15 um` (range 8 to 30 um, estimate). DIAR couplers: towards the upper end (estimate).

**Vertical range.** The emulsion swells during development (swell ratio 1.5 to 4 is preferred practice [8]), almost
only in thickness. So vertical paths are 2.5 to 5 times the dry distances below. With record centres about 6 um
(adjacent) and 13 um (red-blue) apart when dry, the inhibitor reaches all layers but loses strength with distance.
This supports the roughly 2:1 or greater ratio of adjacent to red-blue coupling (estimate).

## 5. Layer order and thickness

Order (top first), common to Kodak multilayers [1][2]: overcoat, UV filter, blue (fast, slow), yellow filter, green
(fast, mid, slow), interlayer, red (fast, mid, slow), antihalation, support.

Thickness below is **our estimate** from the coverages of conventional Kodak sample 002 [2] (dry solids; densities
g/cm3: gelatin 1.35, silver halide 6.4, silver 10.5, organics 1.10).

| Layer | Thickness um | Depth um | Ag g/m2 | Grains ECD x t um |
|---|---|---|---|---|
| Overcoat | 0.8 | 0-0.8 | - | - |
| UV filter | 0.9 | 0.8-1.7 | 0.22 (Lippmann) | - |
| Blue fast | 1.9 | 1.7-3.6 | 0.75 | 1.04 |
| Blue slow | 3.3 | 3.6-6.9 | 0.79 | 0.55-1.25 x 0.08-0.14 |
| Yellow filter (dye) | 0.6 | 6.9-7.5 | - | - |
| Green fast | 1.8 | 7.5-9.3 | 0.91 | 2.49 x 0.14 |
| Green mid | 2.2 | 9.3-11.5 | 1.43 | 0.92-1.22 x 0.11 |
| Green slow | 1.7 | 11.5-13.3 | 0.36 | 0.81-0.92 x 0.12 |
| Interlayer | 0.6 | 13.3-13.9 | - | - |
| Red fast | 2.1 | 13.9-15.9 | 1.06 | 2.61 x 0.12 |
| Red mid | 1.8 | 15.9-17.7 | 1.16 | 1.30 x 0.12 |
| Red slow | 2.3 | 17.7-20.0 | 0.68 | 0.55-0.66 x 0.08-0.12 |
| Antihalation | 2.7 | 20.0-22.7 | - | - |

Total about 23 um. Cross-checks: sample 001 of [1] gives 19 um by the same method; Fuji prefers <= 28, better <= 23
or <= 18 um for all emulsion-side layers [8]. Equilibrium moisture adds roughly 10 to 15 % (estimate).

## 6. Coloured masking couplers

A masking coupler is coloured before development. It loses that colour as it couples, leaving a positive image that
cancels the unwanted absorption of the image dye. Yellow-coloured magenta coupler corrects magenta's blue
absorption; reddish (magenta) coloured cyan coupler corrects cyan's green and blue absorption [2][9].

Per record, with `x` = consumed fraction of the coloured coupler (proportional to image dye formed):

```
mask(lambda, x) = mask0(lambda) * (1 - x)

D_R = Dmin_R + D_C + a_MR * D_M + a_YR * D_Y
D_G = Dmin_G + D_M + (a_CG - m_CG) * D_C + a_YG * D_Y
D_B = Dmin_B + D_Y + (a_MB - m_MB) * D_M + (a_CB - m_CB) * D_C
```

`D_C, D_M, D_Y` = peak image densities, `a` = unwanted absorption of the dye, `m` = mask density lost per unit of dye
density. Perfect masking: `m = a`. Clamp the remaining mask to >= 0.

- Unwanted absorption, as peak ratios of reversal dye curves (no masks) in our datasheet set [10], an approximation
  for negative dyes and for Status M:

  | Film | `a_MB` (450 nm) | `a_CG` (540 nm) | `a_CB` (450 nm) |
  |---|---|---|---|
  | Provia 100F, Velvia 50, Ektachrome 100D | 0.14 to 0.21 | 0.15 to 0.20 | 0.05 to 0.14 |
  | Kodachrome 64 (different dye chemistry) | 0.22 | 0.03 | 0.04 |
  | Astia 100F, Velvia 100 | 0.05 | 0.09 | 0.03 |

  The same curves give `a_YG` (540 nm) 0.02 to 0.12 and `a_MR` (650 nm) 0.02 to 0.09; `a_YR` is 0.03 or less.
- Dmin, Status M, median of 25 masked colour negative datasheets [10] (without Aerocolor IV and Harman Phoenix):
  R 0.20, G 0.58, B 0.87 (10-90 %: 0.15-0.28, 0.47-0.70, 0.74-0.99). The unmasked Aerocolor IV has
  0.21 / 0.27 / 0.27 (third-party digitisation), so the mask adds about 0.3 in G and 0.6 in B.
- Loading: masking couplers are used above 0.12, typically above 0.25 mmol/m2 [2]. In sample 002 coloured coupler
  is about 30 % (magenta) and 8 % (cyan) of the coupler mass, DIR coupler 8 to 11 % [2].
- Warning: Vision3 "dye density" curves show no blue absorption for magenta (-0.03 to 0.03 at 450 nm). They seem to
  be net of masking (our inference). Do not apply `a - m` again to such curves.

## 7. Dye clouds and dye yield

**Size.** Film dye clouds are about 1 to 6 um, clumps up to 10 um [11] (secondary source, citing Kodak H-1
micrographs). Kodak colour *paper* clouds are 1.25 to 4 um, yellow larger [12]. Larger grains give larger clouds;
competing couplers make them smaller [11]. DIR couplers, which stop development early, should do the same in
negatives (estimate).

Model (estimate): `d_cloud = d_grain + 2 * r_ox`, `r_ox` = 0.5 to 1 um (QDI travel before coupling). With `r_ox` =
0.5 um and the grains of section 5 this gives about 1.5 / 2.5 / 4 um for slow / mid / fast layers, yellow x 1.3.
Soft edge (Gaussian-like profile).

**Yield.** For a tabular grain of diameter `d` and thickness `t` in um:

```
N_Ag  = 2.1e10 * (pi/4) * d^2 * t                       (Ag atoms, pure AgBr, density 6.47)
N_dye = min( eta * f_dev * N_Ag / e , coupler within the cloud )      e = 4 or 2
D     = 0.1 * eps * Gamma          (eps in L/(mol cm), Gamma = dye coverage in mol/m2)
```

Examples: 0.55 x 0.08 um grain: 4e8 Ag; 2.61 x 0.12 um grain: 1.3e10 Ag. `f_dev` = developed fraction of the
grain, `eta` = share of QDI that forms dye (rest lost to sulfite, scavenger, competing couplers): default 0.5,
range 0.2 to 0.9 (estimate, no measured value found).

Fast layers are deliberately coated with less than the stoichiometric amount of coupler to limit granularity [2].
So dye per crystal saturates there and does not grow with grain volume.

## Recommended defaults

| Parameter | Value | Unit | Range | Source |
|---|---|---|---|---|
| Gamma ratio R / G / B, colour negative | 1.30 / 1.45 / 1.30 | - | 1.1-1.65 | [2][3], choice |
| `kappa_ii` (own record) | 0.15 | - | 0-0.4 | estimate; row sum matches MTF fit |
| `kappa` adjacent records | 0.23-0.26 | - | 0.1-0.4 | derived from R (estimate) |
| `kappa` red-blue | 0.12 | - | 0.05-0.2 | estimate |
| Reversal IIE shift at D 0.5 (R, G), high saturation | 0.30, 0.35 | log10 H | 0.20-0.45 | [6] |
| Reversal IIE shift at D 1.5 (R, G), high saturation | 0.04, 0.08 | log10 H | 0-0.15 | [6] |
| Reversal IIE shift at D 0.5 (R, G), moderate | 0.12, 0.17 | log10 H | 0.04-0.22 | [6], median of controls |
| Inhibitor lateral range `L` | 15 | um | 8-30 | [4], MTF fit of [10] |
| Gaussian substitute `sigma` | 21 | um | 11-42 | `L*sqrt(2)` |
| Emulsion-side dry thickness, colour negative | 22 | um | 18-28 | [1][2][8], estimate |
| Record centre depths B / G / R | 4 / 10 / 17 | um | +/- 2 | from [2], estimate |
| Swell factor in developer (thickness) | 3.5 | x | 2.5-5 | [8] |
| Total silver, ISO 400 negative | 7 | g/m2 | 4-8 | [1][2], range is an estimate |
| Unwanted absorption `a_MB` | 0.19 | - | 0.05-0.22 | [10], choice |
| Unwanted absorption `a_CG` / `a_CB` | 0.17 / 0.08 | - | 0.03-0.20 / 0.03-0.14 | [10], choice |
| Unwanted absorption `a_YG` / `a_MR` | 0.05 / 0.07 | - | 0.02-0.12 / 0.02-0.09 | [10], choice |
| Mask efficiency `m / a` | 1.0 | - | 0.7-1.1 | estimate |
| Dmin Status M R / G / B | 0.20 / 0.58 / 0.87 | D | see section 6 | [10] |
| Dye cloud diameter slow / mid / fast | 1.5 / 2.5 / 4 | um | 1-10 | [11][12], estimate |
| QDI travel `r_ox` | 0.5 | um | 0.5-1 | estimate |
| Coupling efficiency `eta` | 0.5 | - | 0.2-0.9 | estimate |

## Open points

- No direct measurement of the inhibitor diffusion coefficient, of the vertical coupling per layer pair, or of
  dye molecules per crystal was found. The relevant textbook chapters (James, *The Theory of the Photographic
  Process*, 4th ed.; Hunt, *The Reproduction of Colour*, ch. 15) were not accessible.
- No published per-layer cross section of a current commercial film was found. Thicknesses come from patent
  example coatings.
- Patent examples are not the commercial products. Fit `kappa` and `L` per film where data allow.

## Sources

1. US 6,620,580 (Eastman Kodak), multilayer colour negative examples. https://patents.google.com/patent/US6620580
2. US 6,686,136 (Eastman Kodak), samples 001-102, gamma ratios, masking couplers. https://patents.google.com/patent/US6686136
3. US 4,830,954 (Agfa-Gevaert), interimage percentages (definition after James, 4th ed.). https://patents.google.com/patent/US4830954
4. B. Rajkowski, P. Nowak, "Numerical investigation of sharpness in photographic layers containing DIR compounds",
   Optica Applicata 29(3), 1999, 275-283. https://dbc.wroc.pl/Content/40473/PDF/optappl_2903p275.pdf
5. C. R. Barr, J. R. Thirtle, P. W. Vittum, "Development-inhibitor-releasing (DIR) couplers in color photography",
   Phot. Sci. Eng. 13 (1969) 74 (cited via [4] and [7]; not read).
6. US 5,262,287 (Fuji), reversal interimage in delta log E. https://patents.google.com/patent/US5262287
7. US 4,729,943 (Kodak), reversal interimage, first-developer iodide vs DIR. https://patents.google.com/patent/US4729943
8. US 6,280,918 (Fuji), layer thickness and swelling ranges. https://patents.google.com/patent/US6280918
9. US 2,449,966, integral mask for colour film. https://patents.google.com/patent/US2449966A
10. Manufacturer datasheets as digitised in `data/datasheets/*.json` (source URL in each file), e.g.
    https://www.kodakprofessional.com/sites/default/files/2025-07/e4050.pdf (Portra 400),
    https://www.kodak.com/content/products-brochures/Film/VISION3-500T-Color-Negative-Film-7219-TECHNICAL-DATA.pdf
11. T. Vitale, "Film Grain, Resolution and Fundamental Film Particles", 2007/2009.
    https://cool.culturalheritage.org/videopreservation/library/film_grain_resolution_and_perception_v24.pdf
12. G. Weaver, Z. Long, "Chromogenic Characterization: A Study of Kodak Color Prints, 1942-2008", 2009.
    https://resources.culturalheritage.org/pmgtopics/2009-volume-thirteen/13_13_Weaver.html
13. EP 0 255 085 B2 (Eastman Kodak), couplers with two timing groups.
    https://data.epo.org/publication-server/rest/v1.2/patents/EP0255085NWB2/document.xml

## Slide films: state of the fit (2026-12-28)

Mean chroma of the 18 coloured ColorChecker patches relative to the original, simulated with the profiled scan (model
output, not a measurement of film):

| Film | before | after | interimage shift R / G at D 0.5, after |
|---|---|---|---|
| Velvia 100 | 1.20 | 1.36 | 0.16 / 0.26 |
| Provia 100F | 0.80 | 0.91 | 0.12 / 0.15 |
| Kodachrome 64 | 0.89 | 1.00 | 0.12 / 0.18 |

The cause of the low values: the reversal films in `data/films` were fitted with the first film model. In today's engine their
inhibitor gives a shift of only 0.01 to 0.08 log H, against class targets of 0.07 to 0.25. A refit reaches the targets.

Still with the old fit, because the refit does not meet the datasheet: Velvia 50 (density RMS 0.026, but speed 34 instead of
ISO 50), Astia 100F (RMS 0.21), Ektachrome 100D (RMS 0.07). The other slide films (FP-100C, Instax, Aerochrome) are old too.

No published per-patch chroma of these films was found or searched for in depth; what each film should reach is an estimate
from its reputation. Provia should end slightly above 1.

What the refit costs (measured against the datasheet curves with `measureFit`, and `filmCurves` for the speed):

| Film | density RMS before / after | largest error after | measured ISO before / after | box |
|---|---|---|---|---|
| Velvia 100 | 0.014 / 0.025 | about 0.08 | 108 / 78 | 100 |
| Provia 100F | 0.007 / 0.028 | about 0.10 (red) | 107 / 93 | 100 |
| Kodachrome 64 | 0.009 / 0.016 | about 0.07 (blue) | 69 / 57 | 64 |

The new curves ripple around the published ones; the old ones followed them more closely. Both are inside the limits of
`fit.test.ts`. The refits also put quantum efficiency at its bound and contain populations that form almost no dye, so the
crystals of these three films are less believable than their curves. On Kodachrome 64 the green patch gains chroma (0.92 to
1.13), against its reputation for restrained greens, and on Velvia 100 the dark skin patch reaches 1.88. Zweiklang 100 is
made from Provia 100F and was made again.
