# Scanners, enlargers and print viewing

Spectral and optical data for reading negatives (scanner or enlarger) and for looking at prints.
Data files: [`data/spectra/light-sources.json`](../../data/spectra/light-sources.json) and
[`data/spectra/filters.json`](../../data/spectra/filters.json) (380-730 nm, 5 nm, relative power scaled to peak 1, or transmittance 0..1).
Numbers in brackets refer to the source list. "Estimate" means no measured source was found.

## 1. Film scanners

| Scanner | Light | Sensor | Source |
|---|---|---|---|
| Fuji Frontier 330/340 | R, G, B LED, published curves below | area CCD | [1], [2] |
| Fuji Frontier SP-500 / SP-3000 | LED (SP-3000: R, G, B, IR with diffusion box) | area CCD, pixel shift (SP-3000: monochrome) | [2] |
| Noritsu HS-1800 | R, G, B, IR LED unit | linear CCD (from resellers only) | [3] |
| Hasselblad/Imacon Flextight X5 | light tubes (cold cathode according to retailers) | 3 x 8000 CCD | [4] |
| Nikon Coolscan | sequential R, G, B, IR LEDs | CCD | peaks about 450 / 540 / 650 nm, second-hand [5] |
| ARRISCAN (motion picture) | R 660, G 540, B 450 nm LED | area sensor | [6] |
| DFT Scanity (motion picture) | R 660 (neg) or 690 (print), G 530, B 445 nm | line sensor | [6] |

Frontier LED spectra, digitised from the vector curves in [1]:

| Channel | Peak (nm) | FWHM (nm) |
|---|---|---|
| Blue | 462 | 22 |
| Green | 530 | 36 |
| Red, FR330 | 651 | 24 |
| Red, FR340 (moved down for slide film) | 636 | 18 |

No measured SP-3000, Noritsu or Coolscan spectrum was found. Use the FR330 triplet as the "minilab" default. It is a measured minilab, not a proven SP-3000.

**CCD colour filters.** A monochrome sensor behind sequential LEDs (SP-3000) has none: use LED x sensor. For colour line sensors the example is the tri-linear Kodak/ON Semi KLI-2113 (not tied to any scanner above). Its data sheet states peaks of 650, 540 and 460 nm and a 50 % bandwidth of +/-30 nm [7]; in the plotted curves red is in fact long-pass from about 590 nm with its maximum near 675 nm. `ccd_kli2113_*` in `filters.json` are full responsivities (filter x silicon), not transmittances. All three respond in the near infrared (red throughout; green and blue rise again towards 830 nm), so an IR-cut filter is required.

**Signal model.** Per channel c with effective spectrum P_c(lambda) = source x optics x sensor:

```
T_c = sum P_c(l) t_film(l) / sum P_c(l)          D_c = -log10(T_c)
```

With raw data: `T = (S - S_dark) / (S_open_gate - S_dark)`. Veiling flare: `S' = S + f * mean(S)`, f about 0.005 (estimate).

The same integral with the Academy Printing Density responsivities gives APD, a standard "what a motion-picture print film sees" density [8]. Narrow LED bands read the three dyes with less cross-talk than broad filters [6], but they are not the same as printing density [8].

**How lab scans look.** Only descriptions were found, no measurements on grey scales or colour charts:

| Source | Frontier SP-3000 | Noritsu HS-1800 |
|---|---|---|
| A lab that runs both [22] | cooler, cyan and blue shadows, rich blacks, more saturated, golden skin, grain suppressed | warmer and flatter, muted blacks, softer colours, peach or pink skin, sharper grain |
| A photographer's comparison [23] | more contrast, deep and sometimes crushed blacks, warm and saturated, golden skin | flatter, more shadow detail, softer hues |
| A second lab [24] | "the slightest of differences", mostly in magentas; neither warmer nor greener | |

They agree on contrast, disagree on warmth, and give no amounts. So there is one minilab scanner here, not two.

That a lab machine keeps a hard film hard unless the operator steps in shows with Harman Phoenix 200: Harman advises against the SP-3000's default
settings and suggests gradation −4 in the shadows, −2 in the mid tones and saturation −3 (in the machine's own, unpublished units), which still give
"high contrast, high saturation scans" [25].

## 2. Inversion maths

**1. Remove the base and orange mask**, per channel, using Dmin from unexposed film: `d_c = D_c - Dmin_c`.

**2. Optional standard encodings.**
ADX, SMPTE ST 2065-3 [9] (d from APD densities):

```
ADX16 = round(k_c * d_c * 8000 + 1520)     ADX10 = round(k_c * d_c * 500 + 95)
k_R = 1.00, k_G = 0.92, k_B = 0.95
```

Cineon 10-bit (0.002 D per code value, negative gamma 0.6, black 95, white 685) [10]:

```
b = 10^((95 - 685)/300)
lin = (10^((CV - 685)/300) - b) / (1 - b)
```

**3. Invert to scene-like exposure.** With the film gamma per channel (from the stock's characteristic curves):

```
log10 H_c = d_c / gamma_c + const_c
lin_c     = 10^(log10 H_c - log10 H_white,c)
```

This is valid on the straight line only. For toe and shoulder, invert the real characteristic curve. Then apply the tone curve of the output (a simulated paper, or a minilab-style S-curve).

**4. Auto density and colour balance (minilab).** Printers measure the large area transmittance density (LATD, the frame mean per channel) and control exposure by "integration to grey"; frames dominated by one colour or tone ("subject failure") are corrected by scene analysis and by the operator [11]. With slope S around a reference negative D0:

```
log10 t_c = log10 t0_c + S_c * (LATD_c - D0_c)
```

S = 1 is pure integration to grey; [11] shows S = 1.3 as a slope a user would normally set on an optical printer (it also covers paper reciprocity) and S = 0.7 as an example of "inverted" slope (under-correction). In a digital pipeline without reciprocity, use S = 1 for density and S = 0.7 for colour (estimate). The proprietary Frontier and Noritsu scene analysis is not published.

## 3. Enlarger

**Lamp.** Tungsten halogen, 3200 K default (estimate; `halogen_3200k`, Planck approximation). Multigrade papers are designed for tungsten or tungsten halogen light [12]. A heat filter sits behind the lamp; `heat_kg3_2mm` is Schott KG3 (internal transmittance x 0.920) [13]. Add `wratten_2b` for UV.

**Colour head.** `dichroic_*_full` are the manufacturer's curves of subtractive dichroic filters (Edmund Optics) [14]. The curves do not match the catalogue edges everywhere:

| Filter | Catalogue 50 % edges (nm, +/-15) | 50 % points of the curve in the data file |
|---|---|---|
| Yellow | cut-on 520 | 518 |
| Magenta | cut-off 485, cut-on 615 | 461, 623 |
| Cyan | cut-off 590 | 557 |

The files follow the curves. The cyan curve therefore also absorbs some yellow-green (T = 0.31 at 560 nm, 0.08 at 570 nm).

**Kodak CC units:** CC value / 100 = peak density (CC30M = 0.30) [15]. A dichroic head pushes a full filter partly into the beam, so for a setting of density D:

```
f = (1 - 10^-D) / (1 - T_block)          T(l) = (1 - f) + f * T_full(l)
```

T_block is the mean transmittance of the fully inserted filter in its blocking band (0.0006-0.0034), so D tops out at 2.5 (cyan, yellow) to 3.2 (magenta). Pass bands transmit about 0.9-0.98. Durst, Kodak and Meopta dial units differ; treat the Kodak scale as CC units (assumption).

**Multigrade (Ilford) with a colour head** [12] (yellow Y, magenta M):

| Grade | Kodak | Durst (max 170M) |
|---|---|---|
| 00 | 162Y | 115Y |
| 0 | 90Y | 100Y 5M |
| 1 | 68Y 10M | 75Y 10M |
| 2 | 41Y 32M | 52Y 20M |
| 3 | 23Y 56M | 34Y 45M |
| 4 | 6Y 102M | 17Y 76M |
| 5 | not given | 170M |

Ilford's MULTIGRADE filters 00-3 1/2 need the same exposure time, 4-5 need double [12]. Their spectra are not published.

**Wratten filters.** All listed Wrattens come from the Kodak data book tables [15] (400-700 nm, 10 nm). Computed luminous transmittance and chromaticity under illuminant A reproduce Kodak's printed values (within 0.1 % and 0.002), except No. 15 (76.5 % against 75.5 %). Below 400 nm and above 700 nm see the `source` string of each entry. `wratten_87` is zero on this grid. Mired shifts quoted for conversion filters (85B +131, 80A -131) are photographic values; a colorimetric calculation from the spectra differs (85B on 5500 K gives about 2760 K). Simulate with the spectra, not the mired numbers.

## 4. Callier effect

`Q = D_specular / D_diffuse >= 1` [6]. Light scattered by silver grains misses the lens of a condenser system but is collected by a diffuse one.

* Dye images (C-41, E-6, XP2): Q = 1.0. Ilford reports little contrast change for XP2 [12]; for tinted and toned films, which contain silver, a wavelength dependence is suspected [6].
* Silver images, fully directed against diffuse light, typical film [6, Fig. 15], read from the graph:

| D_diffuse | 0.06 | 0.09 | 0.15 | 0.24 | 0.36 | 0.57 | 0.8 | 1.2 | 1.6 | 2.0 |
|---|---|---|---|---|---|---|---|---|---|---|
| Q | 1.08 | 1.33 | 1.48 | 1.54 | 1.55 | 1.53 | 1.50 | 1.45 | 1.41 | 1.39 |

* A real condenser enlarger is only partly directed. It prints about one grade harder than a diffusion head [12]; Kodak's development starting points aim at diffusion enlargers and suggest less development for condensers [16]. Effective Q = 1.3 (estimate, 1.1-1.4). Fine grain gives lower Q.

For the grain simulation the effect can be derived instead of tabulated (simplified model, an assumption): with absorption a, scattering s and collected scatter fraction h (0 specular, near 1 diffuse), `D proportional to a + (1 - h) s`.

## 5. Viewing the print

* **Light:** CIE D50 (`d50`). ISO 3664:2009: P1 2000 +/- 500 lx for critical comparison, P2 500 +/- 125 lx for practical appraisal [17]. ICC reference viewing: P2, 20 % neutral surround, flare 0.75 % [18].
* **Flare:** `R_seen = (R + k) / (1 + k)`, k = 0.0075 [18].
* **ICC reference print medium:** white 0.89, black 0.0030911, density range 2.459 [18].
* **Paper white:** reflectance = 10^-Dmin. RA-4 papers have Status A Dmin 0.06-0.15 (R = 0.71-0.87), for example Endura Premier 0.10/0.10/0.08 [19]. One B&W fibre paper (Polymax Fine-Art) has visual Dmin 0.037 (R = 0.92) [20].
* **Surface reflection:** Fresnel at normal incidence, `r_s = ((n-1)/(n+1))^2 = 0.04` for n = 1.5. Internal diffuse reflectance r_i is about 0.60 (0.61 for n = 1.53) [21]. Saunderson form, sphere geometry, rho = internal body reflectance:

```
R = r_s + (1 - r_s)(1 - r_i) rho / (1 - r_i rho)
```

In 45/0 or a booth with glossy paper, the mirror reflection misses the eye (drop the r_s term). Matte paper scatters part of it into the eye and lifts the black. Measured paper curves already include these effects; do not add them twice.

## Recommended defaults

| Quantity | Value | Unit | Range | Source |
|---|---|---|---|---|
| Scanner LED peaks R / G / B | 651 / 530 / 462 | nm | R 636-690, G 520-540, B 445-462 | [1], [6] |
| Scanner LED FWHM R / G / B | 24 / 36 / 22 | nm | 18-36 | [1] |
| CCD filter peaks R / G / B | 650 / 540 / 460 | nm | half width +/-30; red is long-pass | [7] |
| Scanner veiling flare f | 0.005 | - | 0.002-0.02 | estimate |
| Enlarger lamp temperature | 3200 | K | 3000-3400 | estimate ([12]: tungsten or halogen) |
| Heat filter | KG3, 2 mm | - | KG1-KG5 (estimate) | [13] |
| CC unit | D = CC/100 | density | head range 0-2.0 (estimate) | [15] |
| Enlarger flare | 0.01 | - | 0.005-0.03 | estimate |
| Q, dye image | 1.0 | - | 1.0-1.05 | [12], range estimate |
| Q, silver, directed light | 1.5 at D 0.2-0.8 | - | 1.1-1.55 | [6] |
| Q, silver, condenser enlarger | 1.3 | - | 1.1-1.4 | estimate from [12], [16] |
| ADX16 offset / scale | 1520 / 8000 | CV, CV/D | fixed | [9] |
| Cineon black / white | 95 / 685 | CV | fixed | [10] |
| Auto correction slope S, colour | 0.7 | - | 0.5-1.0 | estimate, [11] |
| Auto correction slope S, density | 1.0 | - | 0.7-1.3 | [11] |
| Viewing illuminant | D50 | - | fixed | [17] |
| Illuminance | 500 | lx | 375-625 (P2); 2000 for P1 | [17] |
| Viewing flare k | 0.0075 | - | 0.005-0.02 | [18], range estimate |
| Paper white, RA-4 | 0.79 | reflectance | 0.71-0.87 | [19] |
| Paper white, B&W fibre | 0.90 | reflectance | 0.85-0.92 | [20]; 0.90 and range estimate |
| Paper white, inkjet / dye-sub glossy | 0.89 | reflectance | 0.83-0.92 | estimate |
| Dmax, RA-4 glossy | 2.5 | density | 2.4-2.9 | [19] |
| Dmax, B&W glossy | 2.1 | density | 1.9-2.3 | [20], range estimate |
| r_s / r_i | 0.04 / 0.60 | - | n = 1.49-1.53 | [21] |

## Licences of the data

CIE tables (A, D50, FL2, HP1, LED-B4) are CC BY-SA 4.0: keep the attribution, and the share-alike condition applies to those entries. The xenon measurement comes through colour-science (BSD-3-Clause, keep its notice). Kodak, Edmund Optics, Schott, ON Semi and Fujifilm values are transcribed or digitised from published documents; no explicit reuse licence was found.

## Sources

1. FUJIFILM Research & Development No.49 (2004), Frontier 340E: https://asset.fujifilm.com/www/jp/files/2019-10/da0eca2de68480ca18c6c08713c5855c/rd_report_ff_rd049_004.pdf
2. Fujifilm Frontier 330 specification sheet: https://www.minilab.ca/dat/files/224.pdf ; SP-500 specifications: https://www.fujifilm.com/co/en/business/photofinishing/digital-lab-solutions/frontier-sp500/specifications ; SP-3000 instruction manual (reseller copy): https://fotobrell.com/wp-content/uploads/pp3-b1271e2-1.pdf
3. Noritsu service manual (HS-1800, LS-600, LS-1100): http://www.gostreetphoto.com/wp-content/uploads/NORITSU-SERVICE-MANUAL-APRIL-2007.pdf ; brochure: https://footprintsequipment.com/images/brochures/Noritsu/Scanners/HS-1800FilmScanner.pdf
4. Flextight X5/X1 manual: https://cdn.hasselblad.com/a99c4b40-9059-4122-afd2-04e004395e55_x1-x5-scanner-manual-v1.5_eng.pdf ; lamp type: https://www.bhphotovideo.com/c/product/463800-REG/Hasselblad_70380301_Flextight_X5_Scanner.html
5. Koraks, "Peaks or plateaus" (quoting A. Maschas): https://tinker.koraks.nl/photography/peaks-or-plateaus-light-sources-for-dslr-scanning-color-negatives/
6. Flueckiger et al. (2018), Investigation of film material-scanner interaction: https://diastor.ch/wp-content/uploads/2018/02/flueckigeretal_investigationfilmmaterialscannerinteraction_2018_v_1-1b.pdf
7. ON Semiconductor KLI-2113 data sheet: https://www.onsemi.com/pdf/datasheet/kli-2113-d.pdf
8. SMPTE ST 2065-2:2020 (APD): https://pub.smpte.org/doc/st2065-2/20200527-pub/st2065-2-2020.pdf
9. SMPTE ST 2065-3:2020 (ADX): https://pub.smpte.org/doc/st2065-3/20200909-pub/st2065-3-2020.pdf
10. Cineon transfer function: https://colour.readthedocs.io/en/v0.3.13/_modules/colour/models/rgb/transfer_functions/cineon.html ; https://learn.foundry.com/nuke/content/reference_guide/color_nodes/log2lin.html
11. US 4149799, Photographic printer with automatic slope compensation: https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/4149799
12. Ilford, Contrast control for Multigrade papers (2001): https://www.physics.wisc.edu/instructional/phys109/yoshi/Photography_Lab/ILFORD_Info/ILFORD_Contrast_Control.pdf
13. Schott KG3 data sheet: https://www.uqgoptics.com/wp-content/uploads/2019/08/Schott-KG3.pdf
14. Edmund Optics subtractive dichroics (curve export): https://www.edmundoptics.com/p/50mm-square-cyan-dichroic-filter/4596/ , https://www.edmundoptics.com/p/50mm-square-magenta-dichroic-filter/4597/ , https://www.edmundoptics.com/p/50mm-square-yellow-dichroic-filter/1903/
15. Kodak Wratten Filters for Scientific and Technical Use, 22nd ed.: https://www.pacificrimcamera.com/rl/03844/03844.pdf
16. Kodak F-4017, Tri-X: https://125px.com/docs/unsorted/kodak/f4017.pdf
17. ISO 3664:2009 (preview): https://cdn.standards.iteh.ai/samples/43234/d3de25012f6b433e886679d3a450499f/ISO-3664-2009.pdf ; illuminance levels: https://babelcolor.com/cta_iso3664-1.htm
18. ICC.1:2022: https://www.color.org/specification/ICC.1-2022-05.pdf
19. Kodak E-4070, Endura Premier: https://business.kodakmoments.com/sites/default/files/files/products/e4070.pdf ; other RA-4 papers: `data/datasheets/*.json`
20. `data/datasheets/kodak-professional-polymax-fine-art-paper.json` (from https://github.com/JanLohse/spectral_film_lut)
21. Hebert and Hersch (2005), Extending the Clapper-Yule model to rough printing supports: https://lspwww.epfl.ch/publications/colour/etcymtrps_05.pdf
22. Carmencita Film Lab, Frontier vs Noritsu: https://carmencitafilmlab.com/?p=35292
23. J. B. Flanc, The art of film scanning, Frontier vs. Noritsu: https://jbflanc.substack.com/p/the-art-of-film-scanning-frontier
24. Richard Photo Lab, It's back: Noritsu vs. Frontier: https://www.richardphotolab.com/blog/post/its-back-noritsu-vs-frontier
25. HARMAN, Recommended scanning parameters, Phoenix 200 (October 2024): https://harmanphoto.co.uk/wp/wp-content/uploads/sites/3/2024/10/Phoenix-Scanning-Parameters-011024.pdf
