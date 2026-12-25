# Granularity

How film grain is measured, how it follows from crystals and dye, and what the simulator should use.
Tags like [F4017] point to the source list at the end.

## 1. Measures

**RMS granularity (diffuse rms).** Standard deviation of diffuse density, read with a microdensitometer through a circular aperture of 48 µm diameter (area `A48 = 1809.6 µm²`) on a uniformly exposed patch, times 1000 [F4017] [F4016]. The standard method is ISO 10505 [ISO10505] (text not read).

```
G = 1000 * sigma_D
```

The reference density is not the same everywhere:

| Publisher / film type | Reference density |
|---|---|
| Kodak B&W negative [F4017] [F4016] | net 1.0 |
| Kodak still reversal [E4000] | gross 1.0 (visual) |
| Fujifilm [SUPERIA] | 1.0 above minimum |

**Selwyn law.** For apertures much larger than the grain structure, `sigma_D * sqrt(A)` is constant. Selwyn granularity is `S = sigma_D * sqrt(2A)` [P810, eq. 18]. Conversion between aperture diameters: `sigma(d) = G48/1000 * 48/d`.

**Wiener spectrum** `W(u,v)` (µm²): power spectrum of the density fluctuation per unit area. Seen through an aperture with normalised transfer function `H`:

```
sigma_D^2 = integral W(f) |H(f)|^2 d2f
H(f) = 2 J1(pi f d) / (pi f d)        circular aperture, diameter d
W(0) = A48 * sigma_48^2 = S^2 / 2     (large-aperture limit)
```

For independent identical clouds (shot noise) `W(f) = n <|Q(f)|^2>`, where `n` is clouds per µm² and `Q` the Fourier transform of one cloud's density profile. Uniform disc of radius `r`: `Q = q * 2J1(2 pi f r)/(2 pi f r)`. Gaussian cloud with standard deviation `s`: `Q = q * exp(-2 pi^2 s^2 f^2)`.

## 2. Crystals, dye and RMS: the compound-Poisson formula

One developed crystal produces an **integrated density** `q = integral of D(x) over the area` (µm²). This is "dye per crystal" (or silver per crystal). Developed crystals are Poisson points with `n` per µm²; `q` is random and independent of position.

In aperture `A` there are `N ~ Poisson(n A)` clouds and the density is `D_A = (q_1 + ... + q_N) / A`. Therefore

```
D       = n E[q]
var(D_A)= n E[q^2] / A
G       = 1000 * sqrt( D * q_eff / A )          q_eff = E[q^2]/E[q] = E[q] (1 + c^2)
q_eff   = A (G/1000)^2 / D                      (inverse)
n       = D / E[q] = D (1 + c^2) / q_eff
```

`c` is the coefficient of variation of `q`. For log-normal grain diameter with log-standard-deviation `s_d`: `1 + c^2 = exp(k^2 s_d^2)` with `k = 2` if `q` scales with projected area and `k = 3` if it scales with volume.

For randomly placed opaque grains of projected area `a`, Nutting's relation `D = 0.4343 n a` gives the mean density, so `q = 0.4343 a` (the variance formula above holds only at low coverage, see below). Nutting is credited as the first to study this random-dot model [IPOL].

**Dye amount from `q`** (Beer-Lambert): moles per cloud `m = q[cm²] / (1000 * eps)`, `eps` = decadic molar absorption coefficient in L mol⁻¹ cm⁻¹.

**Sums.** Independent sub-layers add in density and in variance: `G^2 = 10^6 * sum(D_i q_eff_i) / A`.

### Corrections

- **Cloud size vs. aperture.** For a Gaussian cloud of standard deviation `s` and aperture radius `R = 24 µm`, `var` is multiplied by about `1 - 1.13 s/R` (small `s/R`, own derivation). Below 3 % in sigma for `s < 1 µm`.
- **Fixed crystal positions.** If each of a fixed number of crystals develops with probability `p` (instead of Poisson thinning), replace `1 + c^2` with `1 + c^2 - p`.
- **Grains that are not additive (overlap).** For discs of transmittance `t` in one plane (own derivation from the Boolean model):

```
T = exp(-n a (1-t))                D = 0.4343 n a (1-t)
var(D_A) = 0.4343^2 / A * integral ( exp(n (1-t)^2 gamma(h)) - 1 ) d2h
```

`gamma(h)` is the overlap area of two grains at distance `h`. `t -> 1` gives the compound-Poisson formula. `t = 0` is the opaque Boolean model, where the variance is larger than Nutting's `0.4343 a D / A` by a factor `f(D)` (computed numerically, equal discs):

| D | 0.1 | 0.3 | 0.6 | 1.0 | 1.5 | 2.0 |
|---|---|---|---|---|---|---|
| f | 1.06 | 1.18 | 1.43 | 1.89 | 2.86 | 4.66 |

So opaque equal discs make `sigma_D` rise much faster than measured films do (section 3). Use them only where single grains are resolved, and never as the only size class.

### Check against three films, D = 1.0

`E[q]` and `n` below assume `1 + c^2 = 1.5` (estimate).

| Film | G | q_eff µm² | E[q] µm² | n developed per µm² | Crystals per µm² available (estimate, `crystals.md`) |
|---|---|---|---|---|---|
| Tri-X 400 | 17 [F4017] | 0.523 | 0.35 | 2.9 | 4.8 (cubic ISO 400) |
| T-Max 100 | 8 [F4016] | 0.116 | 0.077 | 13 | 22 (tabular ISO 100) |
| Portra 400, green | 7 (**estimate**) | 0.089 | 0.059 | 17 | 8.5 (three green sub-layers, ISO 400) |

- **Black and white is consistent only for a narrow size spread.** With `1 + c^2 = 1.5` about 60 % of the crystals are developed at D = 1, which is plausible. With `1 + c^2 = 2.25` (the σ = 0.45 that `crystals.md` assumes for cubic ISO 400, `q` proportional to area) Tri-X would need 4.3 of 4.8 (90 %), which is tight.
- **Equivalent opaque disc** (monodisperse, with `f(1) = 1.89`): diameter 0.90 µm for Tri-X, 0.42 µm for T-Max 100. These are plausible grain sizes.
- **Colour does not close.** With 4 developed green crystals per µm² at D = 1, the formula gives `G` of about 14, twice the estimate and about twice the Kodak curves in section 3. Even with all 8.5 developed it would be about 10. Possible causes: DIR inhibition making neighbouring crystals anticorrelated, coupler starvation, more even than Poisson crystal placement, or too few crystals in the recipe. **Open point:** the simulator must calibrate `q`, crystal count and an inhibition term against the measured curve; crystal count alone will not give the right grain.

**Monte Carlo verification** (own run, 0.1 µm grid, 400 apertures of 48 µm, standard error of sigma about 3.5 %):

| Case | Simulated G | Formula |
|---|---|---|
| opaque discs, D = 1, pixelised disc area 0.57 µm² | 15.8 | 16.1 (with f) |
| opaque discs, D = 1, pixelised disc area 0.17 µm² | 8.3 | 8.8 (with f) |
| Gaussian clouds, s = 0.6 µm, q_eff for G = 6 | 5.9 | 5.9 |
| Gaussian clouds, s = 1.5 µm, same q_eff | 5.6 | 5.8 (with aperture factor) |

## 3. Granularity versus density

### B&W negative

`sigma_D` grows about as `D^0.4` to `D^0.5` [BBC54] (the monograph states signal-to-noise falls as `D^-0.4` to `D^-0.5`). Compound Poisson with constant `q_eff` gives 0.5.

### Colour negative

It does **not** grow with density. It peaks in the toe (likely because only the largest crystals of the fast layers develop there; our interpretation), then stays flat or falls. Status M values digitised from Kodak curves (ECN-2, "modified measuring techniques"; reading accuracy about ±10 %). Net density = above D-min of that channel.

| RMS x1000, R / G / B | D-min | toe peak (net about 0.2) | net 1.0 | top of scale |
|---|---|---|---|---|
| Vision3 250D [V250] | 5 / 5 / 12 | 11 / 10 / 16 | 5.4 / 6.4 / 13 | 4 / 5 / 7 |
| Vision3 500T [V500] | 5.5 / 7.5 / 27 | 10 / 14 / 31 | 6.4 / 7.1 / 19 | 5 / 6 / 11 |

Consequences: one size class cannot reproduce this. Use fast/mid/slow sub-layers with `q` decreasing from fast to slow, DIR inhibition, and a D-min noise floor. At net 1.0 blue is about 2 to 3 times grainier than red and green. `data/datasheets/` holds the full curves.

### Colour reversal

It rises with density (levelling off near D-max), because high positive density also contains the large crystals. Ektachrome 100D 5285, gross Status A density, digitised from the vector curves in [E5285]:

| channel, rms x1000 at D = | 0.4 | 1.0 | 2.0 | 3.0 |
|---|---|---|---|---|
| R | 8 | 19 | 30 | 38 |
| G | 6 | 12 | 26 | 37 |
| B | 9 | 25 | 51 | 72 |

Log-log exponents between D = 0.4 and 1.0, and between 1.0 and 2.0, are about 0.6 to 1.1. [BBC54] *expects* 0.6 to 0.7 for reversal processing (black and white, not measured). The curves come from "modified measuring techniques" and are per channel; they are not comparable with a single visual data-sheet number (the different still film E100 states rms 8 [E4000]), so use them for shape and channel ratios, not absolute level. The curve of the current 100D (5294) in `data/datasheets/` has a similar shape. A reversal simulation (second development of the crystals left over) should produce this rise by itself; use it as a test.

## 4. Spatial models

### Boolean model (Newson, Delon, Galerne 2017) [CGF] [IPOL]

Grains are discs at Poisson positions, the image is their union. For a target coverage `u` in [0,1):

```
lambda = ln(1/(1-u)) / (pi (mu_r^2 + sigma_r^2))
```

Radii are constant or log-normal (`mu_r`, `sigma_r`, in input pixels). The output is the union filtered with a Gaussian of standard deviation `sigma` (in output pixels), evaluated by Monte Carlo with `N` points. It is resolution independent. The IPOL tests use `mu_r` = 0.025 to 0.3 pixel. Physically, for a negative, `u = 1 - 10^-D`.

Covariance of the union (homogeneous case) [P810, eq. 4 and 5]:

```
C(h) = (1-u)^2 (exp(lambda gamma(h)) - 1)
```

### Analytic statistics (Zhang et al. 2023) [ZHANG] [P810]

The paper replaces Monte Carlo rendering by the variance and correlation of the filtered Boolean model and adds correlated, signal-dependent Gaussian noise. The full text was not accessible; the equations were read in the authors' patent [P810]. For a Gaussian filter:

```
var = 1/(2 sigma^2) * integral_0^inf exp(-x^2/(4 sigma^2)) C(x) x dx
corr(Delta) ~= exp(-Delta^2/(4 sigma^2))            small grains compared with sigma
```

> **Patent warning.** US 12,705,810 B2 (Northwestern University, granted 11 Aug 2026) claims rendering grain by deriving second-order statistics of modelled grains from constant image regions and synthesising them as correlated signal-dependent noise [P810, claim 1]. Do not ship such a "fast grain" shortcut without legal review. This is not legal advice.

The IPOL code and article have their own licences. Implement from the equations, do not copy code.

### Dye clouds

- Dye forms in a cloud around each developing site. A Gaussian density profile fits measured noise-power spectra of model coatings better than a sharp disc, and two cloud sizes fit best [GS85] (abstract only).
- The density contribution per developed grain was constant over density for image couplers, and fell at high density with some DIR couplers. Grain size spread matters: the author postulates that for a typical spread 40 % of the developed grains produce 95 % of the granularity [BROAD] (abstract only). For log-normal `q` this corresponds to `1 + c^2` of about 2.5 (own calculation).
- Cloud diffusion links MTF, noise-power spectrum and granularity [JARVIS] (abstract only).

Model: `D_layer(x) = sum_i q_i g_s(x - x_i)`, with `g_s` a normalised 2D Gaussian. Optional local coupler saturation: `D = Dmax (1 - exp(-D_layer/Dmax))` (estimate).

## 5. Print Grain Index and prints

PGI is Kodak's perceptual scale for prints from colour negative film; it replaced RMS in still-film data sheets and Kodak says the two cannot be compared [E4050]. 25 is the visibility threshold, 4 units are a just noticeable difference for 90 % of observers, viewing distance is 14 inches [E4050].

Published relation in Kodak patents, `sv` = visual granularity of the print:

```
PGI = 80 log10(sv) - 29.64        [US6091861]   (-28.64 in [US5629769], -25 in [US5709972])
sv^2 = 0.2368 sR^2 + 0.6579 sG^2 + 0.1053 sB^2  [US6091861, weights applied to variances]
s_print = s_neg * gamma_paper * M * MTF_optics * MTF_paper   (same aperture)
```

The patents' units and print aperture for `sv` are not stated clearly enough to convert PGI to RMS. Only ratios are safe: `s2/s1 = 10^(dPGI/80)` at the same magnification (2 units = 6 %, 4 units = 12 %). PGI is also an ANSI standard, IT2.37 [IT237] (text not read).

| 35 mm negative, print 4x6 / 8x10 / 16x20 (4.4X / 8.8X / 17.8X) | PGI |
|---|---|
| Ektar 100 [E4046] | <25 / 38 / 66 |
| Portra 160 [E4051] | 28 / 50 / 79 |
| Portra 400 [E4050] | 37 / 59 / 89 |
| Portra 800 [E4040] | 48 / 70 / 99 |

So, approximately, RMS(Portra 160 : 400 : 800) = 1 : 1.3 : 1.8. This is a good relative test for the simulator.

**Portra 400 RMS estimate.** No Kodak value exists. G (green) = 7, range 4 to 8. Basis: Vision3 250D 6.4 and 500T 7.1 (green, net 1.0, section 3); Fujifilm states 4 for its ISO 400 negative Superia X-TRA 400 [SUPERIA], measured its own way.

## 6. Implementation advice

1. Simulate crystals and clouds explicitly; density is additive per grain (transparent clouds or partly transparent silver).
2. Add a **virtual microdensitometer** test: flat field, average **transmittance** over 48 µm circles, take `-log10`, standard deviation over at least 400 circles, times 1000. Compare with the film's value and curve.
3. Grid cell at most a quarter of the smallest cloud diameter, or evaluate coverage analytically (estimate).
4. Treat published single numbers as targets with about ±1 unit tolerance (estimate).

## Recommended defaults

| Parameter | Value | Unit | Range | Source |
|---|---|---|---|---|
| Aperture diameter | 48 | µm | fixed | [F4017] |
| Reference density, negative | 1.0 net | D | fixed per publisher | [F4016] |
| RMS Tri-X 400 (HC-110 B) | 17 | 0.001 D | - | [F4017] |
| RMS T-Max 100 (D-76) | 8 | 0.001 D | - | [F4016] |
| RMS T-Max 400 (D-76) | 10 | 0.001 D | - | [F4043] |
| RMS Ektachrome E100 | 8 | 0.001 D | - | [E4000] |
| RMS Provia 100F | 8 | 0.001 D | - | [PROVIA] |
| RMS Portra 400, R / G / B (**estimate**) | 6 / 7 / 17 | 0.001 D | G 4 to 8 | from [V250] [V500] |
| PGI Portra 400, 35 mm to 4x6 | 37 | PGI | - | [E4050] |
| q_eff Tri-X at D = 1 (derived) | 0.52 | µm² | - | formula + [F4017] |
| q_eff T-Max 100 at D = 1 (derived) | 0.116 | µm² | - | formula + [F4016] |
| q_eff Portra 400 green (**estimate**) | 0.089 | µm² | 0.03 to 0.12 | formula + G range |
| Size-spread factor `1 + c^2` (**estimate**) | 1.5 | - | 1.2 to 2.5 | own choice; [BROAD] points to the upper end (2.5) |
| Density exponent, B&W negative | 0.5 | - | 0.4 to 0.5 | [BBC54] |
| Density exponent, reversal | 0.8 | - | 0.6 to 1.1 | read from [E5285]; [BBC54] |
| Colour negative sigma(D) | table in section 3 | | ±10 % reading | [V250] [V500] |
| Dye cloud profile | Gaussian | | - | [GS85] |
| Dye cloud std `s` (**estimate, no source**) | 0.7 | µm | 0.3 to 2 | calibrate against MTF and spectrum |
| Image dye `eps` at peak (**estimate, no source**) | 40000 | L mol⁻¹ cm⁻¹ | 20000 to 80000 | replace with a dye-specific value |
| PGI slope | 80 | per decade | - | [US6091861] |
| Visual variance weights R / G / B | 0.237 / 0.658 / 0.105 | - | sum 1 | [US6091861] |

## Sources

- [F4017] Kodak F-4017, Tri-X: https://kodakprofessional.com/sites/default/files/wysiwyg/film/f4017_trix_320400.pdf
- [F4016] Kodak F-4016, T-Max (mirror): https://125px.com/docs/unsorted/kodak/f4016.pdf
- [F4043] Kodak F-4043, T-Max 400 (2016): https://imaging.kodakalaris.com/sites/default/files/files/resources/f4043_TMax_400.pdf
- [E4000] Kodak E-4000, Ektachrome E100 (mirror): https://cdn.shopify.com/s/files/1/0339/5113/files/e4000_ektachrome_100.pdf
- [E4040] Portra 800: https://kodakprofessional.com/sites/default/files/wysiwyg/pro/resources/e4040_portra_800.pdf
- [E4046] Ektar 100: https://kodakprofessional.com/sites/default/files/wysiwyg/pro/resources/e4046_ektar_100.pdf
- [E4050] Portra 400: https://kodakprofessional.com/sites/default/files/wysiwyg/pro/resources/e4050_portra_400.pdf
- [E4051] Portra 160: https://kodakprofessional.com/sites/default/files/wysiwyg/pro/resources/e4051_Portra_160.pdf
- [V250] Kodak H-1-5207, Vision3 250D: https://www.kodak.com/content/products-brochures/Film/VISION3-250D-Technical-Data-EN.pdf
- [V500] Kodak H-1-5219, Vision3 500T: https://www.kodak.com/content/products-brochures/Film/VISION3-500T-Color-Negative-Film-7219-TECHNICAL-DATA.pdf
- [E5285] Kodak H-1-5285, Ektachrome 100D (mirror): https://www.tate.org.uk/documents/601/page_8_3_motion_data_sheet_ektachrome_100d_0.pdf
- [PROVIA] Fujifilm Provia 100F (Japanese): https://asset.fujifilm.com/www/jp/files/2025-09/4fc51a5c0951d8692af25e0792e464de/datasheet_provia100f_01.pdf
- [SUPERIA] Fujifilm Superia X-TRA 400: https://asset.fujifilm.com/master/emea/files/2020-10/9a958fdcc6bd1442a06f71e134b811f6/films_superia-xtra400_datasheet_01.pdf
- [ISO10505] ISO 10505:2009: https://www.iso.org/standard/50747.html
- [IT237] ANSI/I3A IT2.37-2001 (preview): https://webstore.ansi.org/preview-pages/I3A/preview_ANSI+I3A+IT2.37-2001.pdf
- [BBC54] K. Hacking, BBC Engineering Monograph 54 (1964): https://worldradiohistory.com/UK/BBC/BBC-Technical/BBC-Monograph/bbc-monograph-54-OCR.pdf
- [CGF] Newson, Delon, Galerne, Computer Graphics Forum 36(8), 2017: https://doi.org/10.1111/cgf.13159
- [IPOL] Newson et al., Realistic Film Grain Rendering, IPOL 2017: https://www.ipol.im/pub/art/2017/192/article.pdf
- [ZHANG] Zhang, Wang, Tian, Pappas, ACM Transactions on Graphics, 2023: https://doi.org/10.1145/3592127
- [P810] US 12,705,810 B2: https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/12705810
- [US5629769] https://patentimages.storage.googleapis.com/df/b8/69/5e0d2e6acfea4e/US5629769.pdf
- [US5709972] https://patents.google.com/patent/US5709972
- [US6091861] https://patents.google.com/patent/US6091861
- [GS85] Graves, Saunders, noise-power spectrum of colour negative film, 1985: https://doi.org/10.1080/00223638.1985.12035787
- [BROAD] Broadhead, density per developed grain and size spread, 1997: https://doi.org/10.1080/13682199.1997.11736364
- [JARVIS] Jarvis, dye cloud diffusion, 1995: https://doi.org/10.1080/00223638.1995.11738635

Textbooks that cover this topic but were not read for this note: T. H. James, The Theory of the Photographic Process, 4th ed.; J. C. Dainty and R. Shaw, Image Science (1974).
