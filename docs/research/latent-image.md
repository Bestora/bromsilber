# Latent-image formation

How many photons a silver halide grain needs, how that becomes a per-grain probability, and why long exposures
lose speed. Numbers marked **(estimate)** are not published measurements. Several primary papers are paywalled;
where only an abstract or a secondary account was read, the source list says so.

## 1. Model in one paragraph

A grain absorbs photons. Each absorbed photon yields, with probability `eta`, a silver atom at the site that wins.
The grain becomes developable when that cluster reaches `m` atoms. A single atom is unstable (lifetime `tau`); from
two atoms on the cluster survives. At short exposure times `tau` does not matter and the result is an incomplete
gamma function. At long times photoelectrons arrive too slowly and speed is lost (low-intensity reciprocity
failure, LIRF).

## 2. Incident photons

For a spectrum `E(lambda)` scaled to `H_v` lux·s:

```
H_v = 683 · ∫ H_e(λ) V(λ) dλ          (H_e in J m^-2 nm^-1)
q(λ) = H_e(λ) · λ / (h c)             (photons m^-2 nm^-1)
```

Computed for this document from the CIE tables [1][2], in photons per µm² per lux·s:

| Illuminant | 400-500 nm | 500-600 nm | 600-700 nm | 400-700 nm |
|---|---|---|---|---|
| D55 (daylight) | 2775 | 3826 | 4111 | 10712 |
| D65 | 3297 | 3860 | 3688 | 10845 |
| A (tungsten, 2856 K) | 1078 | 3534 | 7326 | 11937 |

Check: the black-and-white ISO speed point is `H_m = 0.8 / S` lux·s [3]. For ISO 400 that is 0.002 lux·s, about
21 photons (400-700 nm, D55) per µm² of film.

## 3. Absorption by one grain

Photons absorbed by grain `i` with projected area `A_i` under layer transmission `T(λ)`:

```
Q_i = A_i · ∫ q(λ) · T(λ) · a_i(λ) dλ
a_i(λ) = 1 - (1 - a_dye(λ)) · (1 - a_AgX(λ))
a_AgX(λ) = 1 - exp(-α(λ) · d_i)        (d_i = grain thickness)
```

* **Dye (minus-blue sensitivity).** A J-aggregate monolayer on one microcrystal peaks at about **0.15-0.20**
  absorptance [4]. It depends on area, not on thickness; intrinsic absorption depends on volume [5]. Going beyond a
  monolayer needs special antenna dyes [4][6].
* **Intrinsic AgBr/AgBrI (blue and UV only).** No trustworthy open value of `α(λ)` was found. The primary source is
  Moser and Urbach [7] (paywalled, not read). Default **α(440 nm) = 1 µm^-1 (estimate, 0.1-3)**, falling to zero near
  490 nm **(estimate)**. A 0.1 µm tabular grain then absorbs about 10 %.
* **Spectral shape.** Take it from the film's datasheet `spectralSensitivity` and scale the peak to `a_dye`.
  A datasheet gives the response of the whole coating, so this ignores filter layers and the dye shape of each
  emulsion **(estimate)**.
* **Band averages** for quick tests **(estimate)**: absorbed photons per µm² of grain per lux·s of D55, without
  filter layers: blue about 470 (band average `a = 0.17`), green about 380 and red about 410 (both `a = 0.10`).

Plausibility: an ISO 400 speed-point exposure on a 2 µm diameter grain (3.1 µm²) gives 67 incident photons and, for a
panchromatic grain absorbing 10 % over 400-700 nm **(estimate)**, about 7 absorbed ones. Only the most sensitive
grains can develop from that, as expected at a speed point.

## 4. Developability

### 4.1 Threshold size `m`

* The most sensitive grains become developable after about **4** absorbed photons, which suggests a minimum speck of
  four atoms (Farnell and Chanter 1961) [8][9].
* Silver clusters deposited on AgBr crystals: Ag4+ and larger caused development, smaller ones did not [12].
* Sulfur-plus-gold sensitised emulsions can reach three-atom detection with optimised development [13].
* Critical size about 3-5 atoms, falling from 5 to 2 as the developer's redox potential becomes more negative [11].

Default `m = 4`, range 3-6 (6 for a very weak or very short development is an estimate).

### 4.2 Quantum sensitivity (absorbed photons for 50 % developability)

| Statement | Value | Source |
|---|---|---|
| Best grains | about 4 | [8][9] |
| Simulated optimum, chemically sensitised cubes, m = 3 | 8-10 (about 5 with very efficient corner traps) | [13] |
| Atoms formed per absorbed photon, chemically sensitised AgBr | 0.10-0.30, so 10-30 photons for m = 3 | [11] |
| Required number versus grain size | roughly independent; large grains (above about 0.8 µm diameter) lose efficiency | [5] |

Grains of the same size differ in sensitivity over 1.0-2.0 log units, mostly because they need different numbers of
photons; photon shot noise contributes little [8].

### 4.3 Statistics (Silberstein, Webb)

With Poisson photons and a mean of `a` *effective* events per grain (`a = eta · Q`):

```
P(developable | a) = P(m, a) = 1 - e^(-a) · Σ_{k<m} a^k / k!      (regularised lower incomplete gamma)
```

This is the same threshold statistics used for quanta image sensors [14]. SciPy: `gammainc(m, a)`.

| m | a at 10 % | a at 50 % | a at 90 % | width 10-90 % in log10 H |
|---|---|---|---|---|
| 2 | 0.53 | 1.68 | 3.89 | 0.86 |
| 3 | 1.10 | 2.67 | 5.32 | 0.68 |
| 4 | 1.74 | 3.67 | 6.68 | 0.58 |
| 6 | 3.15 | 5.67 | 9.28 | 0.47 |
| 10 | 6.22 | 9.67 | 14.2 | 0.36 |

One `m` is too steep compared with the 1-2 log unit spread of real grains. Give every grain its own efficiency:

```
a50_i = 3.67 / eta_i      (for m = 4)
log10 a50_i ~ Normal(log10 10, 0.4),  clipped to a50_i ≥ 3.67 (eta ≤ 1)
```

Median 10 and sigma 0.4 are **estimates** chosen to lie inside [8][11][13]; the clip puts about 14 % of grains at
exactly 3.67. Calibrate both against each film's characteristic curve; grain area adds further spread on top.

**Do not count the shot noise twice.** Either draw `u_i` once and test `u_i < P(m, eta_i·Q_i)` with `Q_i` the *mean*
absorbed count, or sample Poisson photons explicitly and compare with the threshold. Not both.

## 5. Relative quantum efficiency

* Spectral sensitisation: photons absorbed by the dye are nearly as effective as photons absorbed by the halide
  (relative quantum yield near 1; Tani, quoted in [5]). Default `phi_r = 0.9` **(estimate, 0.5-1)**:
  `Q_eff = Q_AgX + phi_r · Q_dye`. Too much dye desensitises [5].
* Detective quantum efficiency of a whole film is only about 0.01 for the best films [10]. It should come out of the
  simulation; it is not an input.

## 6. Low-intensity reciprocity failure

### 6.1 The single-atom state

A silver atom at room temperature lives about **1 s**; the thermal activation energy is **0.69 eV** (Webb) [16].
Two atoms are far more stable (1.74 eV) [16]. Temperature dependence, with an attempt period of about 1e-12 s [16]:

```
tau(T) = 1e-12 s · exp(0.69 eV / kT)          (about 0.7 s at 293 K)
```

Cooling reduces reciprocity failure [22], consistent with a longer `tau`.

### 6.2 Two-atom nucleation model

This follows the nucleation-and-growth picture of Gurney-Mott, Hamilton and Bayer [13]; the reduced form below is
ours. Constant intensity, exposure time `t`, rate of effective electrons `r = a/t`:

```
0  --r-->  1  --r-->  2  --r--> ... --r-->  m   (absorbing = developable)
1  --1/tau-->  0
```

`P` depends only on `a` and `x = t / tau`, so it fits in one 2D lookup texture. It is element `[0, m]` of `exp(Q)`,
where `Q` has `a` on the forward steps and `x` on the step 1 to 0. For nucleation alone (`m = 2`):

```
λ1,2 = (2a + x ∓ sqrt(x² + 4 a x)) / 2
P    = 1 - (λ2·e^(-λ1) - λ1·e^(-λ2)) / (λ2 - λ1)
```

`x → 0` gives `P(m, a)`. For very long `t` the required exposure grows as `sqrt(t/tau)`.

### 6.3 Schwarzschild form

Ilford writes `Tc = Tm^P` (metered time `Tm`, corrected time `Tc`, seconds) [17]. The classical Schwarzschild
exponent in `E = I·t^p` is `p = 1/P`. A two-atom nucleus bounds the local slope between `P = 1` (`p = 1`) and
`P = 2` (`p = 0.5`). With `m = 4` and one `tau = 1 s` the local `P` is 1.05 at an exposure time of 1 s, 1.27 at 10 s,
1.65 at 100 s and 1.88 at 1000 s.

Ilford/Kentmere factors; Ilford states that 1 s or less needs no correction [17]:

| Film | P | p = 1/P |
|---|---|---|
| FP4+, Delta 100, Kentmere 100 | 1.26 | 0.79 |
| Ortho+ | 1.25 | 0.80 |
| Kentmere 400 | 1.30 | 0.77 |
| HP5+, XP2 | 1.31 | 0.76 |
| Pan F+, Delta 3200 | 1.33 | 0.75 |
| Delta 400 | 1.41 | 0.71 |
| SFX | 1.43 | 0.70 |

Other manufacturer tables (added exposure in stops at the metered time; "NR" = not recommended):

| Film | Correction | Source |
|---|---|---|
| Tri-X 320/400 (also Plus-X and Verichrome Pan) | 1 s: +1 stop or 2 s; 10 s: +2 stops or 50 s; 100 s: +3 stops or 1200 s; development -10/-20/-30 % | [15][18] |
| T-Max 100 | 1 s +1/3, 10 s +1/2, 100 s +1 | [15][18] |
| T-Max 400 (current) | 1 s none, 10 s +1/3, 100 s +1.5 | [15] |
| Fomapan 100 | 1 s 2× (+1), 10 s 8× (+3), 100 s 16× (+4) | [19] |
| Acros 100 | none below 120 s, +1/2 from 120 to 1000 s | [20] |
| Provia 100F | none to 128 s, 4 min +1/3 (2.5G), 8 min NR | [21] |
| Velvia 50 | none to 1 s, 4 s +1/3 (5M), 16 s +2/3 (10M), 64 s NR | [21] |
| Pro 400H | none to 1 s, 4 s +1/2, 16 s +1, longer NR | [21] |
| Superia X-tra 400 | none to 2 s, 4 s +1/3, 16 s +2/3, 64 s +1 | [21] |

Sources disagree strongly for similar films (Kodak Tri-X and Ilford HP5+ differ by more than a stop at 100 s).
Datasheet tables are coarse and conservative, so fit each film to its own table and do not share one curve.

### 6.4 Fit of the model (our calculation, estimate)

One `tau` for all grains gives too sharp an onset (RMS error about 0.4 stops against the Ilford factors). A
log-normal spread of `tau` over grains (different trap depths) fixes this. Fit settings: `m = 4`,
`log10 eta` sigma 0.4, criterion "20 % of grains developable", reference time 0.01 s, 21×21-point Gauss-Hermite
average.

| Target | median tau (s) | sigma of log10 tau | RMS error (stops) |
|---|---|---|---|
| HP5+ (P = 1.31) | 0.43 | 1.4 | 0.11 |
| FP4+ (P = 1.26) | 0.7 | 1.5 | 0.10 |
| Delta 400 (P = 1.41) | 0.19 | 1.4 | 0.15 |
| T-Max 100 | 2.3 | 2.5 | 0.04 |
| T-Max 400 (current) | 2.4 | 0.4 | 0.03 |
| Tri-X 400 | 0.01 | 2.3 | 0.31 |
| Pro 400H | 0.7 | 0.4 | 0.10 |
| Superia X-tra 400 | 2.4 | 1.2 | 0.09 |
| Velvia 50 | 1.4 | 0.6 | 0.06 |
| Provia 100F | 65 | 0 | 0.08 |
| Acros 100 | 43 | 0 | 0.09 |

These are phenomenological parameters fitted to three to five points each, not physical lifetimes. They move if
`m`, the efficiency spread or the density criterion change. Films with very low LIRF (doped emulsions) are
described here by a long `tau`.

**Known mismatch.** With the HP5+ or generic parameters the model already loses about 0.3-0.4 stops at a metered 1 s
(relative to 0.01 s), although Ilford asks for no correction there [17].

The model raises contrast at long times without extra code: HP5+ parameters at an exposure time of 100 s give 1.2
stops of loss where 5 % of grains are developable and 2.9 stops where 80 % are. That matches the advice to reduce
development [17][18].

### 6.5 Not covered

High-intensity reciprocity failure (flash, below about 1 ms; [18] lists the corrections), intermittent and multiple
exposures, latensification, hypersensitisation, latent-image fading, internal versus surface images.

## 7. Recommended defaults

| Parameter | Value | Unit | Range | Source |
|---|---|---|---|---|
| Threshold atoms `m` | 4 | atoms | 3-6 (6 is an estimate) | [8][9][11][12][13] |
| Median absorbed photons for 50 % (`a50`) | 10 | photons/grain | 4-30 | estimate within [8][11][13] |
| Sigma of `log10 a50` between equal grains | 0.4 | log10 | 0.25-0.5 | estimate from 1-2 log spread [8] |
| Relative quantum yield of dye sensitisation `phi_r` | 0.9 | - | 0.5-1 | estimate; "near unity" [5] |
| Dye peak absorptance per grain | 0.17 | - | 0.15-0.20 | [4] |
| Intrinsic absorption coefficient at 440 nm | 1 | µm^-1 | 0.1-3 | estimate |
| Daylight photon exposure, 400-700 nm (D55) | 10712 | photons µm^-2 (lux·s)^-1 | - | computed from [1][2] |
| Single-atom lifetime, physical, 293 K | 1 | s | about 0.7-1 | [16] |
| Activation energy of atom decay | 0.69 | eV | - | [16] |
| LIRF fit: median `tau` (generic B&W) | 0.5 | s | 0.2-2 | estimate, fit to [17] |
| LIRF fit: sigma of `log10 tau` | 1.3 | log10 | 0.4-2.5 | estimate, fit to [15][17][18][21] |
| Schwarzschild `P` (`Tc = Tm^P`), generic B&W | 1.31 | - | 1.25-1.43 | [17] |

Where sources disagree: `P = 1.31` is HP5+, a mainstream film near the middle of the Ilford range; the Tri-X and
Foma tables demand much more (T-Max less) and belong to those films only. `tau = 0.5 s` sits between the HP5+ fit and the physical
lifetime. `a50 = 10` sits between the simulated optimum and the upper yield-based estimate.

## 8. Open points

* `α(λ)` of AgBr and AgBrI between 350 and 500 nm: get Moser and Urbach [7] or James, *Theory of the Photographic
  Process*, and replace the estimate.
* No open measurement of the distribution of quantum sensitivity for a modern commercial film.
* Tani's and Hailstone's measured quantum sensitivities and thresholds (J. Imaging Sci. Technol.) are paywalled and
  were not used.

## Sources

1. CIE, spectral distribution of illuminant D55 (D65 and A from the same data-table collection): https://cie.co.at/datatable/relative-spectral-power-distributions-cie-illuminant-d55
2. CIE, photopic luminous efficiency: https://cie.co.at/datatable/cie-spectral-luminous-efficiency-photopic-vision
3. Film speed, ISO 6 definition (secondary): https://en.wikipedia.org/wiki/Film_speed
4. Parton et al. (Kodak), "Antenna Dye Sensitization", 2004: https://www.imaging.org/common/uploaded%20files/pdfs/Papers/2004/AGX-0-606/30759.pdf
5. US patent 4,433,048 (Solberg et al., Kodak), background section citing Farnell 1969 and Tani 1980: https://patents.google.com/patent/US4433048A/en
6. US patent 6,143,486 (Kodak), dye layering: https://patents.google.com/patent/US6143486A/en
7. Moser, Urbach, "Optical absorption of pure silver halides", Phys. Rev. 102, 1519 (1956), not read: https://link.aps.org/doi/10.1103/PhysRev.102.1519
8. Farnell, Chanter, "The quantum sensitivity of photographic emulsion grains", J. Photogr. Sci. 9, 73 (1961), abstract only (text as indexed by OpenAlex): https://api.openalex.org/works/doi:10.1080/00223638.1961.11736742
9. Dersch, "The mechanism of chemical sensitization", Chimia 22, 353 (1968): https://www.chimia.ch/chimia/article/download/1968_353/7773/26145
10. Bird, Jones, Ames, "The efficiency of radiation detection by photographic films", Appl. Opt. 8, 2389 (1969), abstract only: https://pubmed.ncbi.nlm.nih.gov/20076051/
11. Belloni, "Photography: enhancing sensitivity by silver-halide crystal doping", C. R. Physique 3, 381 (2002): https://comptes-rendus.academie-sciences.fr/physique/item/10.1016/S1631-0705(02)01321-X.pdf
12. Fayet et al., "Latent-image generation by deposition of monodisperse silver clusters", Phys. Rev. Lett. 55, 3002 (1985), abstract only: https://doi.org/10.1103/PhysRevLett.55.3002
13. Hailstone, "From physics to photography via computer simulation", J. Soc. Photogr. Sci. Technol. Japan 59, 242 (1996): https://www.jstage.jst.go.jp/article/photogrst1964/59/1/59_1_242/_pdf
14. Elgendy, Chan, "Optimal threshold design for quanta image sensor": https://arxiv.org/pdf/1704.03886
15. Kodak Alaris datasheets F-4016 (T-Max 100, 2018): https://business.kodakmoments.com/sites/default/files/files/products/f4016_tmax_100.pdf ; F-4017 (Tri-X, 2021): https://kodakprofessional.com/sites/default/files/wysiwyg/film/f4017_trix_320400.pdf ; F-4043 (T-Max 400, 2016): https://imaging.kodakalaris.com/sites/default/files/files/resources/f4043_TMax_400.pdf
16. Mitchell, "Silver molecules and photographic sensitivity", IS&T 1997: https://www.imaging.org/common/uploaded%20files/pdfs/Papers/1997/IST-0-4/578.pdf
17. Harman/Ilford, "Film reciprocity failure compensation", Dec 2023: https://ilfordphoto.com/amfile/file/download/file/1964/product/695
18. Kodak E-31, "Reciprocity and special filter data for Kodak films", 2002 (retailer copy): https://cyberphoto.se/storage/C0254BB2DFD47BB7DDA9286256ACEF3E997E98C198A401C96283EB306112A972/b21c65bff8d846ad9d061cd1bcbf6adb/pdf/media/c160c5da59fe4ecea361a56f50c24052/Kodak_Reciprocity.pdf
19. Foma, Fomapan 100 Classic datasheet (dealer copy): https://cdn.shopify.com/s/files/1/1273/8933/files/Foma-100.pdf
20. Fujifilm, Neopan 100 Acros datasheet AF3-083E (mirror): https://juneleung.github.io/filmdoc/fuji/Acros-120_AF3-083E.pdf
21. Fujifilm Professional Data Guide, section 1-6: https://asset.fujifilm.com/www/ca/files/2020-04/9cdee030ab7fc76bbcfddbcd38650038/ProfessionalFilmDataGuide.pdf
22. Wikipedia, "Photographic hypersensitization" (secondary, mechanism and cooling): https://en.wikipedia.org/wiki/Photographic_hypersensitization
