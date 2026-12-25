# Optics of the film sandwich

Scope: refractive indices, base geometry, halation, antihalation, light piping, back-plate reflection and emulsion turbidity. Symbols: `d` = distance from the emulsion underside to the reflecting surface (about the base thickness), `n` = base index, `ν` = spatial frequency (cycles/mm), `r` = radius on the film. Numbers in brackets refer to the source list. "est." = our estimate, "derived" = computed here from the stated inputs.

## 1. Refractive indices

| Material | 450 nm | 550 nm | 650 nm | Note |
|---|---|---|---|---|
| Gelatin, dry | 1.544 | 1.536 | 1.532 | Cauchy fit (derived, endpoints assumed at 400 and 700 nm) to the visible range 1.55-1.53 of James, Fig. 20.2, as quoted in [1]; 1.535 at 633 nm [2] |
| AgCl | 2.12* | 2.08* | 2.054 | [3]; * extrapolated, fit valid from 578 nm |
| AgBr | 2.37* | 2.28 | 2.24 | [4]; * extrapolated, fit valid 495-670 nm; 2.25 quoted in [2] |
| AgI (beta, mineral) | - | 2.21-2.22 | - | [5], no dispersion |
| Cellulose triacetate | 1.504 | 1.496 | 1.491 | Cauchy fit (derived) to 1.515 (380 nm) / 1.487 (780 nm) of an optical TAC film [6], not a photographic base |
| PET, isotropic sheet | 1.592 | 1.573 | 1.564 | [7] |
| PET, biaxially oriented | - | in-plane 1.64-1.68, normal 1.49 | - | [8], e.g. 1.678 / 1.642 / 1.488 on PET skin layers of a multilayer film, not on ESTAR |

An emulsion layer with silver halide volume fraction `φ` follows Lorentz-Lorenz: `L(n_eff) = (1-φ)·L(n_gel) + φ·L(n_AgX)`, `L(n) = (n²-1)/(n²+2)`. For AgBr: `n_eff` = 1.56 / 1.62 / 1.72 at `φ` = 0.05 / 0.15 / 0.30 (derived). This is a mean-field value; scattering is handled separately (section 7).

## 2. Base thickness

| Format | Base | Thickness | Source |
|---|---|---|---|
| 135 still | acetate | 125-130 µm | Ilford 0.125 mm [9]; Kodak 0.13 mm, 2016 Portra 400 sheet [10] |
| 135 still | PET (ESTAR) | 100 µm | Portra 400 and Ektar 100 sheets, 2025 [11] |
| 120 | acetate | 100-125 µm | Ilford 0.10 mm (FP4 Plus) to 0.125 mm (Ortho Plus) [9]; Kodak 0.11 mm [10] |
| 120 | PET (ESTAR) | 100 µm | [11] |
| Sheet | PET | 180-190 µm | Ilford 0.180 mm [9]; Kodak 0.19 mm [10], [11] |
| 35 mm / 16 mm motion picture camera negative (VISION3) | acetate | about 127 µm (0.005 in) | base type [12]; thickness [13], secondary source. Print and most duplicating films use PET [14] |

The coatings on top add less than 38 µm [13]; 15-25 µm is a typical working figure (est.). Grey dye in the base reaches density about 0.2, higher values being used for halation protection in black-and-white films on acetate [14].

## 3. Halation geometry

Light that the emulsion does not absorb or backscatter enters the base, scattered over many angles. At the rear base/air surface the unpolarised Fresnel reflectance is

`R(θ) = ½(r_s² + r_p²)` for `θ < θ_c`, `R = 1` for `θ ≥ θ_c = asin(1/n)`,
`r_s = (n cosθ - cosθ_t)/(n cosθ + cosθ_t)`, `r_p = (cosθ - n cosθ_t)/(cosθ + n cosθ_t)`, `sinθ_t = n sinθ`.

`R(0)` is 3.9 % (acetate, n = 1.49) and 5.0 % (PET, n = 1.573). The reflected ray lands at `r = 2d tanθ`, so total internal reflection starts sharply at

**`r_c = 2d·tanθ_c = 2d / √(n²-1)`**

| d | n | θc | r_c (derived) |
|---|---|---|---|
| 125 µm (135 acetate) | 1.49 | 42.2° | 226 µm |
| 110 µm (120 acetate) | 1.49 | 42.2° | 199 µm |
| 127 µm (motion picture) | 1.49 | 42.2° | 230 µm |
| 100 µm (135 / 120 PET) | 1.573 | 39.5° | 165 µm |
| 180 µm (sheet PET) | 1.573 | 39.5° | 297 µm |

The result is a ring: dim inside `r_c`, bright just outside, then a long tail.

**Oriented PET (derived, not verified experimentally).** With in-plane index `n_o` = 1.65 and normal index `n_e` = 1.49 the two polarisations have different critical ray slopes: s: `1/√(n_o²-1)` giving `r_c = 1.52d`; p: `n_o/(n_e√(n_e²-1))` giving `r_c = 2.00d`. PET-based film should therefore show a doubled ring (152 and 200 µm at `d` = 100 µm). Acetate is close to isotropic and gives one ring.

## 4. Analytic halation point-spread function

**Assumptions.** Point source of flux `Φ` at the top of the base, angular intensity `I(θ) = Φ (m+1) cos^m θ / 2π`; flat parallel rear surface; isotropic base. `m = 1` is Lambertian. A Lambertian radiance inside the higher-index emulsion stays Lambertian over the whole hemisphere after refraction into the base, which justifies `m = 1` for a strongly scattering emulsion. Weakly scattering emulsions are forward peaked (`m > 1`).

**Derivation.** Unfold the mirror: the reflected light comes from an image source at distance `2d`. A receiving point at radius `r` is at distance `ρ = 2d/cosθ` and sees the ray at incidence `θ`. Irradiance:

`E(r) = I(θ) · R(θ) · cosθ / ρ² = Φ (m+1) R(θ) cos^(m+3)θ / (8π d²)`, `θ = atan(r/2d)`.

For `m = 1`, with `a = 2d` and a base of normal optical density `D_b` (two passes, path `1/cosθ` each):

**`h(r) = R(θ) · 10^(-2 D_b / cosθ) · a² / (π (r² + a²)²)`**

Properties (derived):

- Returned fraction: `∫h dA = ∫₀¹ R·10^(-2D_b/cosθ) d(sin²θ)`.
- TIR part, `D_b = 0`: `cos²θ_c = 1 - 1/n²` = 0.55 (acetate), 0.60 (PET). Partial-reflection part: 0.04. Without any antihalation about 60 % of the light entering the base comes back.
- Ring contrast: `h(r_c+)/h(0) = cos⁴θ_c / R(0)` = 7.8 (acetate), 7.2 (PET).
- Far field `h ∝ r⁻⁴`. For acetate 125 µm half of the returned energy lies within 0.39 mm and 90 % within 1.0 mm.
- For `R = 1`: line spread `a²/(2 (x²+a²)^(3/2))`, transfer function `aq·K₁(aq)` with `q = 2πν` (`K₁` = modified Bessel function; checked numerically). With the Fresnel step there is no closed form; tabulate the Hankel transform of `h` once per base and wavelength.
- Repeated bounces between a diffusely reflecting emulsion underside (reflectance `ρ_e`, est. 0.3) and the back surface: `H_total = H / (1 - ρ_e H)` in the frequency domain.

**Use.** `E_i = E_direct,i + w_i · (h ⊗ E_leaving)`, where `E_leaving` is the light that passes the emulsion downwards and `w_i` the fraction of returning light absorbed by layer `i`. Blur `h` by roughly 10-20 µm (est.) for the finite emulsion height and interface roughness. At 4000 ppi scan resolution (6.35 µm) `r_c` is about 36 pixels, so use an FFT or a multi-resolution convolution. A photon-level Monte Carlo needs no kernel: sample `R(θ)` at the back surface directly.

A second, much smaller ring arises at the front: light back-scattered from the emulsion is totally reflected at the gelatin/air surface, `r ≈ 2h·tanθ_c ≈ 34 µm` for an emulsion height `h` = 20 µm and `n` = 1.536 (derived).

## 5. Antihalation

| Type | Where | Optics | Model |
|---|---|---|---|
| Remjet (carbon in soluble binder) | rear of base, removed in processing [14] | assumed index-matched, so no TIR; absorbs | `R_eff = R₁ + (1-R₁)² R₂ 10^(-2D/cosθ')` |
| Antihalation undercoat (AHU), silver or dye in gelatin | between emulsion and base [14], [15] | attenuates before and after the base | multiply `h` by `10^(-2D_a/cosθ_e)` |
| Grey dyed base | in the base [14] | attenuates, favours suppression of oblique rays | `10^(-2D_b/cosθ)` |
| Dyed rear backing (120, sheet) | rear, clears in development [9] | like remjet | as remjet |

`R₁` = base/backing Fresnel reflectance, `R₂` = backing/air, `θ'` and `θ_e` = angles in backing and emulsion.

Returned fraction for acetate (derived, `m = 1`): no protection 0.59; grey base `D_b` = 0.1: 0.23; `D_b` = 0.2: 0.10; remjet (binder n = 1.50, est.) with `D` = 0.5: 0.014, `D` = 1.0: 0.0026 (the floor, about 0.002, is the interface reflection at grazing angles).

Densities: a carbon antihalation layer is preferably adjusted to optical density 0.5-1.5 [16]; default remjet `D` = 1.0 (est.). A black colloidal silver antihalation layer example has density 0.96 at 650 nm and 2.8 % surface reflectance [17]; the density of current AHU layers is not published, default `D_a` = 1.0 (est.). Kodak states that in side-by-side comparisons its AHU controls halation even better than remjet [15].

## 6. CineStill and other remjet-free stocks

CineStill 800T is based on VISION3 500T without the rem-jet backing, and shows red halation around bright sources [18]. Optically the base/air surface then reflects with full TIR. The predictions below assume no antihalation layer at all. Current Kodak 500T has an AHU instead of rem-jet [12], [15]; a film that keeps the AHU would not halate like this.

- **Size (derived):** ring at `r_c ≈ 0.23 mm` on the negative (d = 127 µm), half energy within about 0.4 mm, faint tail to millimetres. 0.23 mm is 0.64 % of the 36 mm frame width, or about 1 mm on a 10 × 15 cm print (enlargement about 4.2).
- **Colour:** returning light reaches the red-sensitive layer first, because it is the lowest; the green layer gets much less, and the yellow filter layer and dyes above keep blue out. Default weights `w_R : w_G : w_B` = 1 : 0.15 : 0.02 (est.; should follow from the layer absorption model). The print shows a red to orange halo; strong overexposure should lift the green share and turn it yellow-orange (est.).
- **Visibility:** the halo is faint relative to the source, so it appears only around sources many stops above the surroundings. It must be computed in linear scene exposure with unclipped highlights.

## 7. Turbidity, line spread functions and MTF

Scattering inside the emulsion (irradiation) is a short-range blur, separate from halation. Frieser-type model per scattering slab (exponential line spread function, width constant `k`; textbook form, not re-checked against the original papers):

`L(x) = ρ δ(x) + (1-ρ) (ln10/k) 10^(-2|x|/k)`
`MTF(ν) = ρ + (1-ρ) / (1 + (π k ν / ln10)²)` (derived from `L`)

`ρ` = unscattered fraction. The rotationally symmetric PSF of the scattered part is `K₀(r/λ)/(2πλ²)`, `λ = k/(2 ln10)` (derived). More physical models use radiative transfer with a Gaussian forward lobe; one gives useful MTF predictions for AgBr in gelatin from 0 to 40 cycles/mm [19] (abstract only).

Apply the blur cumulatively: each sublayer receives the image already scattered by everything above it, so lower layers are softer optically.

Measured film MTF, read by eye and pixel from the graphs in Kodak's 2026 sheets for the AHU versions (uncertainty about ±10 %):

| Film | 50 % frequency R / G / B (cycles/mm) | Equivalent `k` R / G / B, ρ = 0 (derived) |
|---|---|---|
| VISION3 500T 5219 [12] | 61 / 53 / 35 | 12 / 14 / 21 µm |
| VISION3 50D 5203 [20] | 36 / 44 / 34 | 20 / 17 / 22 µm |

These are **not** optical PSFs: they include development adjacency effects (the curves exceed 100 % at low frequency) and grain and layer effects, and their channel order does not follow layer depth. Use them as a validation target for the whole simulation (scatter + DIR/adjacency chemistry), not as the exposure kernel. Starting values for the cumulative optical blur (est.): blue layer `k` = 8 µm, green 14 µm, red 20 µm, `ρ` = 0.2; fit against the datasheet MTF after chemistry.

## 8. Light piping

A slab traps light from an internal isotropic source with fraction `cosθ_c = √(1-1/n²)`: 0.74 (acetate), 0.77 (PET) (derived). Light entering through a cut edge is trapped completely whenever `n > √2`, which holds for both bases. The fog therefore travels from the leader or sheet edge and couples out into the higher-index emulsion. A base dye of density `D_b` per thickness `d` attenuates a ray at angle `θ` to the face normal by about `D_b/(d sinθ)` decades per unit length along the film: for `D_b` = 0.2 and `d` = 125 µm at least 1.6 decades per mm (derived), undyed PET carries it much further. Kodak names polyester in particular as a base that pipes light, and a neutral-density base dye as the remedy [14].

## 9. Pressure plate (and any surface behind the film)

Only light inside the escape cone (`θ < θ_c`) leaves the base. With plate reflectance `ρ_p` and a negligible gap:

`R_eff(θ) = R + (1-R)² ρ_p / (1 - R ρ_p)`

Black anodised aluminium measures roughly 3-7 % total reflectance below 650 nm and much more above 700 nm [21]. Polished chromium is about 55 % (derived from [22]); some rail-type chrome back plates cause extra flare even with AHU film [15]. For acetate without antihalation the plate adds about 0.02 to the returned fraction if black, about 0.22 if chrome (derived estimate). With remjet the plate is irrelevant. A visible imprint of plate dimples or perforations is possible on unbacked films.

## Recommended defaults

| Quantity | Default | Unit | Range | Source |
|---|---|---|---|---|
| n gelatin, 550 nm | 1.536 | - | 1.53-1.55 | [1], [2] |
| n AgBr, 550 nm | 2.28 | - | 2.24-2.37 (650-450 nm) | [4] |
| n AgCl, 550 nm | 2.08 | - | 2.05-2.12 | [3] |
| n AgI | 2.22 | - | 2.21-2.22 | [5] |
| n acetate base | 1.49 | - | 1.48-1.50 (est.) | [6] |
| n PET base, isotropic model | 1.573 | - | 1.564-1.59 | [7] |
| n PET base, oriented model (in-plane / normal) | 1.65 / 1.49 | - | 1.64-1.68 / 1.49-1.50 | [8] |
| Base 135 acetate | 125 | µm | 125-130 | [9], [10] |
| Base 120 acetate | 110 | µm | 100-125 | [9], [10] |
| Base sheet PET | 180 | µm | 180-190 | [9], [10], [11] |
| Base motion picture acetate | 127 | µm | 120-130 (est.) | [13] |
| Base PET 135/120 | 100 | µm | - | [11] |
| Grey base density `D_b`, 135 black-and-white | 0.2 (est.) | - | 0-0.3 | [14] |
| Colour negative with clear acetate base `D_b` | 0.0 (est.) | - | 0-0.05 | - |
| Remjet density | 1.0 (est.) | - | 0.5-1.5 | [16] |
| AHU density (red) | 1.0 (est.) | - | 0.6-1.5 (est.) | [17] |
| Emission exponent `m` | 1 | - | 1-4 (est.) | section 4 |
| Emulsion underside reflectance `ρ_e` | 0.3 (est.) | - | 0.1-0.5 | - |
| Halation colour weights R:G:B | 1 : 0.15 : 0.02 (est.) | - | fit | - |
| Frieser `k`, cumulative B / G / R | 8 / 14 / 20 (est.) | µm | 5-30 | section 7 |
| Unscattered fraction `ρ` | 0.2 (est.) | - | 0-0.5 | - |
| Pressure plate reflectance | 0.05 | - | 0.03-0.07 black; 0.55 chrome | [21], [22] |

## Open points

- No measured halation radius or profile for any stock was found. Sizes above are geometric predictions; verify with a pinhole exposure on CineStill and on a backed stock.
- Kodak Alaris changed the listed 135/120 base: the 2016 Portra 400 sheet says acetate 0.13/0.11 mm [10], the 2025 sheets of Portra 400 and Ektar 100 say ESTAR 0.10 mm [11] (not checked on a physical film). Set the base per film profile; a current Portra or Ektar profile uses PET 100 µm (`r_c` 165 µm in the isotropic model).
- Exact motion picture base thickness, AHU density, remjet density and per-sublayer turbidity are unpublished or were not found.

## Sources

1. T. H. James, The Theory of the Photographic Process, 4th ed., 1977, p. 579, Fig. 20.2, as quoted in US patent 5420003: https://patents.google.com/patent/US5420003A/en
2. US patent 3992206 (gelatin 1.535, AgBr about 2.25 at 632.8 nm): https://patents.google.com/patent/US3992206A/en
3. Tilton, Plyler, Stephens, JOSA 40, 540 (1950), data via refractiveindex.info (CC0): https://refractiveindex.info/?shelf=main&book=AgCl&page=Tilton
4. Schröter, Z. Phys. 67, 24 (1931), data via refractiveindex.info (CC0): https://refractiveindex.info/?shelf=main&book=AgBr&page=Schroter
5. Iodargyrite mineral data: https://webmineral.com/data/Iodargyrite.shtml
6. US patent 8202610, Example 3 (TAC film indices): https://patentimages.storage.googleapis.com/4e/89/7f/6ba6720d72abee/US8202610.pdf
7. Zhang et al., Appl. Opt. 59, 2337 (2020), data via refractiveindex.info (CC0): https://refractiveindex.info/?shelf=organic&book=polyethylene_terephthalate&page=Zhang
8. US 2009/0323180 A1, Example E1-2 (prism coupler indices of oriented PET; E1-1 is PEN): https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/20090323180
9. Ilford technical data sheets: FP4 Plus https://www.ilfordphoto.com/amfile/file/download/file/1919/product/687 ; Ortho Plus https://www.ilfordphoto.com/amfile/file/download/file/1948/product/698
10. Kodak Alaris E-4050 Portra 400, February 2016 (acetate 0.13 / 0.11 mm, ESTAR Thick sheets 0.19 mm): https://imaging.kodakalaris.com/sites/default/files/files/resources/e4050_portra_400.pdf
11. Kodak Alaris, January 2025 (ESTAR 0.10 mm for 135 and 120): E-4050 Portra 400 https://www.kodakprofessional.com/sites/default/files/2025-07/e4050.pdf ; E-4046 Ektar 100 https://www.kodakprofessional.com/sites/default/files/2025-07/e4046.pdf
12. Kodak VISION3 500T 5219/7219 data: rem-jet version https://www.kodak.com/content/products-brochures/Film/VISION3_5219_7219_Technical-data.pdf ; AHU version (March 2026) with the MTF graph used here https://www.kodak.com/content/products-brochures/motion-picture/KODAK-VISION3-5219-7219-technical-information.pdf
13. Color motion picture film (base 0.005 in, coatings under 0.0015 in): https://en.wikipedia.org/wiki/Color_motion_picture_film
14. Kodak, The Essential Reference Guide for Filmmakers: https://www.kodak.com/content/products-brochures/Film/kodak-essential-reference-guide-for-filmmakers.pdf
15. Kodak, VISION3 AHU talking points: https://www.freestylephoto.com/static/pdf/product_pdf/kodak/Kodak_AHU_FilmMaker_Talking_points.pdf ; announcement: https://www.kodak.com/en/motion/page/ahu-announcement/
16. EP 0360926 B1 (carbon antihalation layer, density 0.5-1.5): https://patents.google.com/patent/EP0360926B1/en
17. US patent 3459563 (black colloidal silver): https://patents.google.com/patent/US3459563A/en
18. CineStill (remjet removal): https://en.wikipedia.org/wiki/Cinestill
19. Benke and McKellar, Appl. Opt. 29, 151 (1990): https://doi.org/10.1364/AO.29.000151
20. Kodak VISION3 50D 5203/7203 technical data (MTF graph): https://www.kodak.com/content/products-brochures/motion-picture/KODAK-VISION3-50D-5203-7203-technical-information.pdf
21. Marshall et al., "Characterization of the reflectivity of various black materials": https://arxiv.org/pdf/1407.8265
22. Johnson and Christy (1974) chromium n,k via refractiveindex.info: https://refractiveindex.info/?shelf=main&book=Cr&page=Johnson
