# The physical model

This is the specification the engine implements. Nothing in here is a "look": grain, halation, contrast, colour and
reciprocity failure all follow from the film's construction and from what happened to it.

```
scene light ─► lens ─► emulsion (scatter, halation) ─► latent image ─► development ─► dye clouds / silver
                                                                                         │
                                       display ◄─ paper ◄─ enlarger ◄────────────────────┤
                                       display ◄─ inversion ◄─ scanner ◄─────────────────┘
```

## 0. Units and conventions

| Quantity | Symbol | Unit |
|---|---|---|
| position on the film | x, y | µm |
| pixel pitch on the film | p | µm per pixel = frame width in µm / image width in pixels |
| exposure | H | lux·seconds (always for the film's balance illuminant), logs are base 10 |
| density | D | log10(1/T) |
| dye amount of a lane | q | density at the dye's absorption peak (peak of the dye curve is normalised to 1) |
| wavelength grid (CPU) | λ | 380 … 730 nm in 5 nm steps, 71 samples (`GRID`) |
| wavelength grid (GPU) | λ | 380 … 730 nm in 10 nm steps, 36 samples, weights binned so that integrals are conserved |

A film has up to four **lanes**. A lane is one light-sensitive emulsion with the image-forming substance it makes. Colour film:
lane 0 = red-sensitive (cyan dye), 1 = green-sensitive (magenta), 2 = blue-sensitive (yellow), 3 = optional fourth emulsion.
Black-and-white film uses lane 0 only. Custom films may combine any sensitivity with any dye. On the GPU a pixel is always a
`vec4f` with one component per lane; unused lanes are 0.

Each lane contains up to three **crystal populations** (fast, medium, slow).

Mid grey (18 % reflectance), metered normally, exposes the film with `H_mid = 8.125 / ISO` lux·s
(ISO 2720 reflected-light meter, K = 12.5, q = 0.65).

## 1. Scene to layer exposure

Input is scene-linear XYZ (scaled so that mid grey has Y = 0.18, see `SourceImage`). For chromaticity (x, y) we need a spectrum: a camera
gives three numbers, a film layer sees every wavelength. Of all spectra with that chromaticity we take the flattest one relative to the
film's balance illuminant `L_ref`:

    L(λ) = L_ref(λ) · exp(z(λ)),   Σ (z(λ+5 nm) − z(λ) − r(λ))² → minimum

z is solved by Newton's method so that L has the requested XYZ; the matrix is tridiagonal, which makes a solution cost a few microseconds.
Where the eye sees nothing a step costs without helping, so z runs level into both ends of the spectrum, as most surfaces do. That is where
three numbers say least and film differs most from the eye, so what is known about the things in photographs goes in there, as the steps r we
expect:

* **Warm things** (skin, wood, earth, dry grass, incandescent light) keep getting brighter towards the red end: r = 0.02 per 5 nm from 600 nm on.
  Counts from 0 at the white of `L_ref` to full at 0.03 more in x.
* **Leaves** are darkest where chlorophyll absorbs, at 675 nm, and bright from 700 nm on: r = −0.035 from 600 to 675 nm, 0.2 beyond. Counts in full
  between 106 and 130° of CIELAB hue, not at all below 88° and above 155°, and from 0 at white to full at a chroma of 36 (at Y = 1). It
  replaces the warm rise.

The neutral of the balance illuminant gives exactly `L_ref`, a warmer light something very close to a Planckian radiator (2700 K on daylight
film: red record 0.03 stops low), saturated colours narrow bands. Chromaticities outside the spectral locus (sensor noise) are first pulled
towards white until they are 1 % inside.

How well that works can be measured. The USGS Spectral Library holds 36 spectra of fresh green leaves, needles and grasses, 65 of dry
grass and yellow leaves, 96 of soils. What a film really sees of them is known, and what it sees of the spectrum we make from their colour
alone, too. Mean and root mean square error of the red record against the green one, in stops:

| | Portra 400 | Gold 200 | Ektar 100 | Velvia 50 | Provia 100F | Kodachrome 64 |
|---|---|---|---|---|---|---|
| green plants, taken for any warm thing | 0.21 (0.22) | 0.28 (0.29) | 0.24 (0.25) | 0.33 (0.34) | 0.22 (0.23) | 0.29 (0.30) |
| green plants, as above | 0.01 (0.06) | 0.01 (0.07) | 0.01 (0.06) | 0.01 (0.08) | −0.01 (0.06) | 0.02 (0.07) |
| dry grass, yellow leaves | 0.04 (0.07) | 0.06 (0.09) | 0.04 (0.07) | 0.07 (0.11) | 0.04 (0.07) | 0.06 (0.09) |
| soils | 0.04 (0.08) | 0.05 (0.10) | 0.04 (0.08) | 0.07 (0.12) | 0.04 (0.09) | 0.05 (0.10) |

The mean error of the blue record is at most 0.05 stops for green plants and soils, and at most 0.1 for dry grass. So Velvia's lush greens are not a
matter of taste: its red layer looks at 650 nm, where leaves are dark. The 18 colours of the ColorChecker and 7 samples of human skin come out with an
error of 0.18 stops (red against green) and 0.07 (blue against green). The bell-shaped spectra used at first (exp of a parabola) missed by 0.41 and
0.21: they fell to zero in the far red.

What is made by people can deviate more. Green paint is no leaf: the painted foliage of a ColorChecker is taken for one, and its red record comes out
0.3 stops low. Blue dyes and plastics often reflect in the far red, 0.5 stops more than we think; the blue that fills most photographs, the sky, does
not. `test/spectral.test.ts` holds these numbers for the chart, the skin and twelve plants (`tools/scenes/leaves.ts`).

`L_ref` is a blackbody up to 3500 K and CIE daylight from 4500 K. In between the two spectra are mixed with a smoothstep, so a
film balance moved across the range has no step (the two loci are about 0.007 apart in xy).

Response of lane c relative to neutral, for unit luminance:

    E_c(x, y) = ∫ L(λ) F(λ) S_c(λ) dλ / ∫ L_ref(λ) S_c(λ) dλ

with S_c the energy sensitivity (10^logS) and F the transmittance of a filter on the lens (1 without filter). Exposure is
linear in luminance:

    H_c = H_mid · 2^EV · (Y / 0.18) · E_c(u', v')

E_c is tabulated on 96 × 96 points over CIE 1976 (u', v') and interpolated with a Catmull-Rom cubic; a result below 0 is 0.
There are no spectra outside the locus, but the cubic needs values there. The table continues E_c·v', the response per
(X + 15Y + 3Z), linearly along the normal of the 1 % limit for three cells, which is exact for a lane that is a combination of
the colour matching functions. Such support values may be negative; further out they are held.

Against the exact spectra (five measured films, 5500 K) the 99th percentile of the relative error is 0.3 % inside sRGB (at most 3 %, where leaves
begin among saturated yellows) and 1 % over the whole locus (at most about 20 %, in weakly responding lanes next to the locus, where the response
bends within one cell). Low balance temperatures are harder outside sRGB: over the whole locus the 99th percentile is 3 % at 3200 K, and at 1500 K the
table is good for ordinary colours only.

Lens filters are those of kind `filter` in `data/spectra/filters.json`. Infrared filters (Wratten 87 and similar) are not
supported: they pass nothing below 730 nm, where the wavelength grid ends.

**White.** In `film` mode the colour of the scene light is kept: tungsten light on daylight film turns orange, as it does in
reality. In `corrected` mode the scene white is adapted (CAT16) to the balance illuminant first, like a perfect conversion filter.

**Finished pictures.** A JPEG is not a measurement of light. The camera has pressed everything bright into the last bit below white, so a
lamp that was 10 or 15 stops above mid grey is only 2.5 stops above it, and film has nothing to make halation from. In a night photo from a
phone the brightest light was 5 stops above the median; in the same kind of scene measured with full range it is 18. We put that light back
(`source/lamps.ts`). From linear RGB with white = 1:

    x = 0.8·Y + 0.2·max(R, G, B),   s = clamp((x − 0.6) / 0.4)⁶,   light' = light · (1 + s·(2^stops − 1))

This is an estimate, not a reconstruction: it knows that something is white, not why. Luminance counts most, because lamps burn out to white
in all channels while a floodlit wall keeps its colour. The high power leaves light walls, skin and clouds alone. `stops` is estimated from
the picture: up to 6 if its median is 3 stops or more below 16 % and little of it is white, 0 in daylight. The person can set it (0 to 10).
Everything below white stays as it is: we do not try to undo the tone curve of the camera, which nobody but its maker knows. Camera files have
measured their lights and are left alone. Metering, too, is only for camera files: how bright a finished picture should look has been decided.

**HDR photos.** Phones since Android 14 save their JPEGs as Ultra HDR: a second, small picture inside the file, the gain map, says how much
brighter than the JPEG the light was. The map is not a measurement by itself: it is the ratio between an HDR and an SDR rendering of the same shot, both made by
the phone (or by an editor that wrote the file). Above the white of the JPEG it is the only record of the light there is, and we
read it (`raw/src/gainmap.ts`: Ultra HDR, ISO 21496-1, Apple's older JPEG maps):

    hdr = (sdr + k_sdr) · 2^(min + (max − min)·map^(1/γ)) − k_hdr,      h = (1 + k_sdr)·2^max − k_hdr

with the full map, in linear light, in the colour space of the photo (ISO files may ask for the other one; that is not done). White stays
the white of the photo; light lies above it, up to h. In six of Google's Ultra HDR sample photos h is 1.3 to 3.3 stops, and in the four
with lamps the median map value under their plain white is 253 to 255 of 255: the lamps reach the ceiling of the file, so they were at least
that bright. The reading of Apple's maps has been tested on built files only, not on a photo from an iPhone.
The estimate above therefore stays, and adds only what lies above h: the same rule with `x / h` in the place of `x`, and the factor
`2^(stops − log2 h)`. `stops` is judged on the photo without its map, as for any JPEG, and is never less than log2 h. HEIC files keep their
maps out of the browser's reach; they and JPEGs without a map, or with a damaged one, are read as before.

The map also raises what was below white in the JPEG. In Google's sample from a Pixel 7 Pro (h = 1.30 stops) the median gain of light
areas (0.3 to 0.8 of white) is 2.0: on film the sky would lie one stop higher than in the photo everybody knows, and come out paler in
scan and print. Another sample (grand canyon, no camera data in the file) would put blue sky 4.7 stops above mid grey, more than a real
sky has over a sunlit scene. So the map is used only where the estimate above finds light sources in a dark picture. A photo by day is
developed as the phone shows it.

## 2. Optics of the film

**Scatter.** Light spreads sideways in the turbid emulsion. Point spread per lane: `(1 − w)·G(σ_core) + w·G(σ_wide)`,
two normalised Gaussians with σ in µm. Layers further down (red-sensitive) are blurrier.

**Halation.** Light that passes the emulsion enters the clear base (thickness d, index n) diffusely, is reflected at the back
surface and exposes the emulsion again at distance r = 2·d·tan θ:

    PSF(r) ∝ R(θ) · T_ah^(2 / cos θ) · cos⁴ θ,      tan θ = r / (2 d)

R(θ) is the unpolarised Fresnel reflectance; beyond the critical angle θc = asin(1/n) it is 1. That produces the well-known ring
at r_c = 2·d·tan θc (about 230 µm for 35 mm film). T_ah is the one-pass transmittance of the antihalation layer. A second bounce adds
the self-convolution, weighted by the mean reflectance. The normalised PSF is convolved with the exposure and added:

    H'_c = (H_c + h_c · (PSF ⊗ H_c)) / (1 + h_c)

h_c is the returned exposure of lane c relative to the direct exposure on a large even area. The division keeps even areas unchanged,
because the measured characteristic curve already contains that light.

**How much returns** (`defaultHalation` in `optics/halation.ts`, for every film). Light leaving a layer downwards is scattered and
absorbed, crosses the layers below twice, and is absorbed more strongly on the way back because it arrives obliquely and from all sides:

    r   = ∫₀¹ R(θ) · T_ah^(2 / cos θ) d(sin²θ)                      share of the light entering the base that comes back
    h_c = r (1 + 0.3 r) · 1.5 · ⟨ τ(λ)^(1 + 2m) · Y(λ) ⟩_c           m layers below, mean over the sensitivity of lane c
    τ(λ) = 0.35 · 10^(−0.3 b(λ)),   Y(λ) = 10^(−2 b(λ)) above the yellow filter and 1 elsewhere,   b = 1 / (1 + e^((λ − 500 nm)/10 nm))

0.35 is what one emulsion layer lets through, 1.5 the stronger absorption of returning light, 0.3 and 1 the blue densities of silver
halide and of the yellow filter under the blue-sensitive top layers of colour films. All four are estimates. The stated layer thickness
is not used, because fitted films thicken layers only to make room for their crystals.

| Antihalation | T_ah (density) | r, acetate / PET | h of the red lane (black and white) | plausible range of h | glow at the ring, stops below a 0.2 mm lamp |
|---|---|---|---|---|---|
| none | 1 (0) | 0.59 / 0.64 | 0.36 (0.28) | 0.2 to 0.7 | 6 |
| dyed base | 0.6 (0.22) | 0.085 / 0.097 | 0.045 (0.03) | 0.02 to 0.12 | 8 |
| undercoat | 0.2 (0.7) | 0.0029 / 0.0036 | 0.0015 to 0.0019 (0.0012) | 0.00001 to 0.003 | 13 |
| remjet | 0.15 (0.8) | 0.0013 / 0.0016 | 0.0006 (0.0005) | 0.0003 to 0.007 | 14 |

No halo of a real film has been measured; the numbers are chosen to agree with what is seen. A lamp ten stops above mid grey rings
CineStill 800T (none) strongly, black-and-white film on grey base visibly, and Portra 400 (undercoat) only faintly against black. The
undercoat is the most uncertain: published densities (0.6 to 1.5) span two orders of magnitude, and its value is taken at the weak end.
Remjet is modelled like an undercoat; a transmittance of 0.15 gives about the near part of the light an index-matched backing returns.
The numbers in a film file are those of this estimate at the time of fitting; a test compares every shipped film with it.

Compared by eye with published scans of CineStill 800T (JPEGs of unknown exposure and scan settings, not a measurement): street lamps
carry a filled red disc with a radius of about 4 to 5 % of the frame width, tubes and lanterns one of 1 to 2 %, red outside, orange to
nearly white at the source. The model gives the same colours and, computed for a 0.2 mm lamp on 35 mm film 9, 12 and 14 stops above
mid grey, radii of 1.0, 1.8 and 2.6 mm (3, 5 and 7 %) down to 3 stops below mid grey. **Open:** dark roofs and branches against a
bright sky show at most a faint warm tint in those scans, while h = 0.36 puts red light of about a quarter of the sky's exposure into
a thin dark branch (about an eighth right beside a long straight edge). h without antihalation may well be too high; it needs an exposure of an edge or a pinhole on real film to decide.

In colour film the green lane gets a tenth of the red one (red-orange halos) and the blue lane less than a thousandth: blue light does
not reach the base through silver halide and yellow filter. A blue lamp still rings faintly through the green in its spectrum, fifty times
weaker than a red lamp of the same luminance. Black-and-white film has one lane, so its halo is as strong for blue light as for red.

The whole frame is convolved by FFT with a dark margin as wide as the kernel. The grid is 1024² (38 µm on a 36 mm frame) while its pitch
stays below 2·d/5, four pixels inside the ring, else up to 2²¹ pixels. The result is resampled with a cubic spline to the coarse grid
and added to full-resolution tiles bilinearly. Not modelled: pressure plate, front (gelatin/air) ring, doubled ring of oriented PET.

## 3. Latent image: photons on crystals

A crystal has an equivalent circular diameter δ (log-normal: median δ_m, ln-sigma σ_g) and area a = π δ²/4. The film's balance illuminant
delivers Φ_c effective photons per µm² per lux·s to lane c:

    Φ_c = ∫ N(λ) ε_c(λ) dλ,   N(λ) = photon flux per lux·s,   ε_c(λ) = (S_c(λ)/λ) / max(S_c(λ)/λ)

Mean number of photons that contribute to a latent image, with quantum efficiency η (0…1):

    µ = H_c · Φ_c · η · a

Crystals of the same size do not collect light equally well: η is log-normal too (`efficiencySpread`, ln-sigma about 0.8 to 1 in negative
film). This spread, not the spread in size, gives real films their long straight-line curve without making them grainier.

Photons arrive at random, as a Poisson process. The crystal becomes developable as soon as it holds n silver atoms, one per useful
photon (threshold n, typically 3 to 5). Without reciprocity failure that is "the n-th photon arrives within the exposure". Each uniform
random number is one inter-arrival time, so the simulation is literal and cheap:

    developable  ⇔  u₁ · u₂ · … · u_n  ≥  e^(−µ)

The probability of that is the regularised incomplete gamma function P(n, µ). A fractional threshold n = k + f means: with probability f
one more photon is needed.

**Reciprocity failure.** A single silver atom is unstable and decays with lifetime τ; two atoms are stable. When it decays the crystal is
empty again and the next photon starts over (nucleation and growth, Gurney–Mott and Hamilton–Bayer). With exposure time t the gap
after a photon is −ln(u)·t/µ and is survived with probability u^(t/(µτ)), so the stable pair forms at the first survived gap. That time has
an exact and very simple distribution: the sum of two exponential times with rates µ/s and µ·s (per exposure), where

    q = t / (2 µ τ),        s = 1 + q + √(q (q + 2))

The literal per-crystal test therefore only changes the weight of the first two random numbers (compute it as a sum of logarithms):

    developable  ⇔  u₁^s · u₂^(1/s) · u₃ · … · u_n  ≥  e^(−µ)          (n ≥ 2; a threshold of one photon has no reciprocity failure)

s = 1 is the fast exposure. In very weak light s ≈ t/(µτ): nucleation then goes with intensity²·τ. Long exposures lose speed and gain
contrast by themselves, per lane, and enough exposure still develops every crystal. The Schwarzschild exponent is not put in: for one crystal
with n = 4, a lifetime of 0.28 s reproduces Ilford's reciprocity table of HP5 Plus (1 to 100 s) to 0.11 stops rms, which is an exponent of
about 0.7 between 10 and 100 s. Lifetimes of real films therefore lie around 0.02 to 2 s; with tens of seconds there is little failure.

**The characteristic curve is a result.** With coverage N_s crystals per µm² and w_s density·µm² per developed crystal of median size
(w ∝ area, so w(δ) = w_s·(δ/δ_m)²), population s gives

    X_s(H) = N_s · E_δ[ w(δ) · P_dev(n, µ(δ, H), t/τ) ]     if every developable crystal develops completely
    V_s(H) = N_s · E_δ[ w(δ)² · P_dev(n, µ(δ, H), t/τ) ]    its variance times area (compound Poisson)

P_dev is P(n, µ) with the two slow first atoms. The crystals on a patch are Poisson distributed and each one meets its own photons, so
the developable (and the other) ones are Poisson distributed too: that is why the variance has w² and no factor (1 − P).
S_max,s = N_s·w_s·e^(2σ²) and V_max,s = N_s·w_s²·e^(8σ²) are the same with every crystal. Summed over the populations of a lane, X_c
is the silver that develops: it releases inhibitor and uses up developer. What it forms in dye is section 5.

## 4. Development

Two coupled scales. A fraction g_c(x) says how far the developable crystals of lane c have come when the film leaves the developer.

**Bath (coarse grid, whole frame).** The developer in the gelatin is used up where a lot develops and is replenished from the bath:

    ∂A/∂t = D_A ∇²A − κ·Σ_c X_c ∂g_c/∂t + (1 − A)/T_agit,       A = 1: fresh developer

T_agit is short with continuous agitation and very long for stand development. Output is the effective development time per lane
`tau_c(x) = ∫ A dt / t_std` (1 = nominal). It is normalised by an even area developed the same way, so even areas are exact.

**Emulsion (full resolution).** While lane j develops it releases inhibitor (DIR couplers, bromide), which diffuses sideways and
into the other lanes:

    ∂g_c/∂t = k_c · tau_c · a_c(H) · (1 − g_c) / (1 + Σ_j B_cj · I_j)
    ∂I_j/∂t = D_I ∇²I_j + X_j ∂g_j/∂t − I_j / T_I

This gives edge effects (sharper contours) and interimage effects (more saturated colour) without any sharpening or saturation control.

**Strong exposures develop faster.** A large latent image is found by the developer sooner:

    a_c(H) = 1 + ρ · max(0, log10(H / H50_c)),        H50_c: exposure at which half of the lane's X is developable

With ρ > 0 slide film can have strong interimage effects and still clear in the highlights. The bath leaves a_c out.

**Time.** Nothing develops during the induction period t0. With push (time factor P), temperature W = Q10^((T − T_std)/10) and
i = t0 / t_std the development has come

    progress = max(0.05, (P·W − i) / (1 − i))        (i = 0: P·W)

as far as in the standard process: the integration runs over the time after the induction period, and k_c·time = completion_c ·
progress. Standard processing is the same with and without t0; push and pull count for more with it.

**Fog.** Unexposed crystals develop with probability f = f_std · progress^1.5. D-min contains the fog of the standard process; with less
fog than that the film comes out clearer (D-min is lowered), with more, the difference is added to the picture.
**Push processing** also lowers the threshold: n = n_std − ν·log2(progress).

**Numerics.** 24 steps whose length grows with the cube of time, short while the inhibitor builds up. Each step is a predictor and a
corrector (the mean of the inhibitor at both ends of the step), then the inhibitor diffuses from the middle of this step to the middle
of the next one. Second order; lane amounts are within 0.003 of the converged solution.

## 5. Crystals to density

**Partial and granular development.** In colour film all exposed crystals develop side by side and only part of the way (partial, the
default for dye images): every developable crystal contributes g·w. In black-and-white film one crystal after the other develops,
completely (granular, the default for silver): a developable crystal contributes w with probability g. Fogged crystals contribute w.
The oxidised developer of a population, S_s, measured as the density it would give with coupler to spare, then has mean and variance
(× area)

    negative:  S = (1−f)·g·X + f·S_max                Var = (1−f)·g ·V + f·V_max            granular
                                                       Var = (1−f)·g²·V + f·V_max            partial
    reversal:  S = (1−f)·(S_max − g·X)                 Var = (1−f)·(V_max − g·V)             granular
                                                       Var = (1−f)·(V_max − V + (1−g)²·V)    partial

(reversal film forms its dye from what the first developer left over).

**Coupler-limited dye.** Fast layers of real films are coated with less coupler than their crystals could use; that is why colour film is
fine-grained. With r = oxidised developer of a population at full development / coupler next to it, the capacity is Q_s = S_max,s / r and

    d(S) = Q·(1 − e^(−S/Q)),     d'(S) = e^(−S/Q)            (r = 0 and silver: d = S, d' = 1)

The coupler is shared within the reach of the dye clouds, about a dozen µm² and hundreds of crystals, so what runs into the limit is the
local mean, not the crystals that happen to lie in one pixel. d is therefore taken linear around the expected S̄_s(x) of the pixel:

    q_c = Σ_s [ d(S̄_s) + d'(S̄_s)·(S_s − S̄_s) ]        mean Σ d(S̄_s),   variance Σ d'(S̄_s)²·Var(S_s)

This is unbiased for any pixel size and film format. Grain grows with density in thin areas and falls again where the coupler runs out,
as measured granularity curves of colour film do.

**Explicit** (full resolution and microscope). The film is divided into cells the size of one negative pixel. In every cell and population
the number of crystals is Poisson distributed; each one gets a position, size, orientation and photons from a hash of
(frame seed, cell, population, index). It is developable if the photons suffice (section 3); granular development also asks for u < g.
S_s is the sum of what the crystals of the cell contributed. Zooming in regenerates exactly the same crystals.

**Statistical** (previews, where a pixel holds tens of thousands of crystals). Same first two moments, no individual crystals: for every
lane with mean m and variance v over the pixel area A, q is a Poisson number of equal grains,

    grains = m²·A / v,        q = Poisson(grains) · m / grains

which has exactly that mean and variance and is never negative. From 10⁷ grains on a pixel, where their noise is below 0.04 %, q = m.

**A picture made smaller.** A small picture is the large one with its pixels put together, and the dye clouds and the scanner's spot
have mixed neighbours before that. A preview rendered small blurs on its own coarse grid, too narrowly to do the same, so the statistical
pixel collects its grain over a larger area (`grainArea`). Portra 400, 6 µm spot, 10.6 µm negative pixels, sigma of L* on even grey at a
quarter of the size: 1.27 without, 1.08 with, 1.06 in the full picture averaged 4 × 4. Explicit crystals are not corrected (they are drawn
only below about 2000 crystals per pixel, where a picture is hardly made smaller).

**Dye clouds.** The dye spreads around the crystal: Gaussian with σ_cloud. In the microscope every cloud is weighted with d'(S̄_s) of its
population and lies on an even veil of dye, d(S̄_s) − d'(S̄_s)·S̄_s: clouds in dense areas are fainter. Silver grains stay where they are.

RMS granularity of a real film (48 µm aperture, D = 1) fixes w and therefore the number of crystals: more, smaller-weighted crystals carry
the same curve with finer grain. Where the sheet measures it (a number, or curves against exposure) the fit may take up to 16 times the
number of crystals in `docs/research/crystals.md`, otherwise 6 times (5 for silver). Tri-X 17, T-Max 100 8, T-Max 400 10, Portra 400 6
(estimated from its print grain index). Read back from the rendered negative with a virtual microdensitometer: Tri-X 16.1 (crystal by crystal)
and 16.6 (statistical), T-Max 100 7.8, Portra 400 6.0 and 6.2; σ·d stays within 11 % from 12 to 96 µm apertures (Selwyn).

Colour sheets with curves give one number for the green record, not for visual density: Vision3 50D is 4.4 in the simulation as on the
sheet, 250D 6.9 (sheet 6.3), 500T 8.5 (sheet 7.1) in green at net density 1.0. Not reached: the sheets' peak in the toe, 1.6 to 2 times the
value at net 1.0; the simulation has 1.05 to 1.15. The fit matches the level over the whole curve, so deep shadows come out finer than the
sheet (500T at net 0.2, red / green: 6.1 / 9.7 against 10 / 14) and the rest slightly coarser.

**The price: silver.** More crystals of the researched size are more silver. Where the fit needs many, the coating weight and the layer
thickness it writes are not those of a real film: Fujifilm Natura 1600 46 g/m², Eterna 500 Vivid 43, Superia X-TRA 400 28, T-Max 400 16,
against about 4 to 8 g/m² in `docs/research/crystals.md` (several reversal films are at 13 to 20 too). Their crystal numbers and silver are
effective values that reproduce the measured grain, not facts about the film; some mechanism that gives fine grain with less silver is
missing.

In silver film the fit gives w ∝ δ² across the populations of a layer as well: the characteristic curve fixes N_s·w_s of every
population, this law shares it out between number and silver per crystal, and the granularity fixes the one constant left. So a
small crystal never carries more silver than a large one, and grain rises steadily with density. The law is an assumption (a
tablet of even thickness), the granularity a datasheet value or, where the maker publishes none, an estimate
(`tools/fit/catalogue.ts`). Crystal numbers follow from the two and are not measurements.

## 6. The negative

    D(λ) = D_min(λ) + Σ_c q_c · d_c(λ),     T(λ) = 10^(−D(λ))

D_min contains base, fog and the orange mask.

## 7. Scanner

    s_k = ∫ source(λ) · T(λ) · sensor_k(λ) dλ / ∫ source(λ) · sensor_k(λ) dλ,    scan density d_k = −log10 s_k

`profiled` inversion: the scanner knows the neutral scale of this film. For every channel the density is mapped back to log exposure
with the inverse of the film's own neutral curve, so greys are neutral at every density.
`basic` inversion: subtract the density of the clear film, multiply each channel by one constant so that mid grey is neutral. Crossover and
the character of the film stay visible.
Then a tone curve in log exposure (contrast, black point, white point) gives display-linear light.

**Slides** are not corrected. `profiled` shows them as they look on a light table of 5000 K, their clear parts being white; that is what a scanner
with a profile made from an IT8 target shows. Their greys are therefore as neutral as the film itself, and most slide films are a little cool:

| Status A at mid grey (R, G, B) | from the published curves | where the dyes look neutral | on the light table |
|---|---|---|---|
| Velvia 50 | 1.21, 1.14, 1.14 | 1.14, 1.17, 1.22 | b\* −5.0 |
| Provia 100F | 1.15, 1.15, 1.15 | 1.13, 1.15, 1.23 | b\* −4.4 |
| Ektachrome E100G | 1.15, 1.14, 1.05 | 1.09, 1.15, 1.22 | b\* −9.5 |
| Kodachrome 64 | 1.45, 1.26, 1.15 | 1.38, 1.28, 1.27 | b\* −6.6 |

The colours of the light table are not the cause: the "visual neutral" that Kodak and Agfa print next to the dyes comes out within a\* −3.0 to 1.9 and
b\* −1.1 to 1.1 for every sheet that has one (`packages/engine/test/slides.test.ts`).

**Lab machine** (the minilab scanner, colour negatives only). A lab scanner does not undo each film's curve: it balances the three channels for the
film type and reads every negative with the same slope γ (`gamma` in `data/scanners`). With the neutral scale still matching the channels (greys stay
grey), the picture's tones come from the green density d above the unexposed film:

    H_rel = √( (10^(2d/γ) − 1) / (10^(2·d_mid/γ) − 1) )          (`basic`: (10^(c_k·d_k) − 1) with the same 1/γ)

So a harder film comes out harder, the film's toe and shoulder remain, and black is the unexposed film. Black and white film and the other scanners
keep the inversion of each film's own curve.

* γ = 0.56 density per log10 exposure is our estimate of the negative the machine is set up for: the mean of ten popular films (Portra 160, 400 and
  800, Ektar 100, Gold 200, UltraMax 400, Superia X-tra 400, Pro 400H, C200, Vista 100) as this scanner's LEDs read them between −1 and +3 stops of
  mid grey (green channel 0.51 Portra 160, 0.56 Ektar 100, 0.65 Vista 100). Their datasheets' green curves (status M) average 0.575 and put them in
  nearly the same order, so which film comes out harder is the datasheets' statement.
* Phoenix 200 reads 1.0, so at these settings it comes out about twice as hard as the others, with black shadows and burnt highlights. Harman's own
  advice for the SP-3000 is not to scan it at the default settings but to lower the gradation; here the contrast control does that.
* How soft the black point is (the squares) is an estimate: at mid grey it adds 1 % of slope, two stops below it the shadows are 0.03 log10 deeper.
* Not modelled, for lack of published numbers: the automatic gradation, dodging, sharpening and grain reduction of Frontier and Noritsu machines,
  their tuning of skin and other memory colours, and the casts they leave in shadows. Labs and photographers describe the Frontier SP-3000 as
  harder, with deeper blacks and cooler shadows, the Noritsu HS-1800 as flatter and warmer; no measurement we found says by how much, so there is
  one minilab profile and not two.

## 8. Darkroom print

    log E_i = log10 ∫ lamp(λ) · filters(λ) · T(λ) · S_i(λ) dλ + log10(time)
    q_i = curve_i(log E_i),   R(λ) = 10^(−D_paper(λ) − Σ q_i d_i(λ)) + flare,   XYZ = ∫ view(λ) · R(λ) · cmf(λ) dλ

Dichroic filters are set in CC units. `balancePrint` finds the filter pack and time that render mid grey neutral, at visual
density 0.75 on paper and 1.0 on print film (the laboratory aim of Kodak's and Fuji's print stocks).

**Viewing.** Paper is seen under D50, print film projected with xenon light (`view`). The eye adapts to the white in front of
it, so the unexposed material (paper base, clear film) is adapted to the D50 white and has Y = 1; a paper's base tint is not
seen. `flare` is stray light the measured densities do not contain. It is 0 for glossy paper, whose curves a reflection
densitometer read at 45°/0° with the surface in place (adding 0.3 % again made Portra Endura's black L\* 10 instead of 7), and
0.001 for print film, the veiling light of a cinema (an estimate).

**What a negative is printed on** (`print/pairing.ts`): the material of the film's own maker. Kodak motion picture negative
goes on Vision 2383, Fuji's on Eterna-CP 3513DI, Kodak stills negative on Portra Endura, Fuji's on Crystal Archive DPII.
DPII is made for laser exposure; it is used because its curves are the datasheet's vector paths. The other Fuji sheet with
curves, Super Type C, is a scan of a third party's copy whose graph ends at status A 2.86 / 2.77 / 2.54 (the bulletin's
printer aims are 2.45 / 2.35 / 2.30), and through the model its shadows turn blue: b\* two stops under mid grey −6.8 (C200),
−9.6 (Pro 400H), against −1.2 and −3.9 on DPII. No printed step wedge is at hand to say which is right.

Even greys through the model (measured films and curves; CIELAB of the print):

| Negative → print | black L\* (no exposure) | 18 % grey L\* | white card (90 %) L\* | a\*, b\* at −2 / +2 stops | gamma ±1 stop |
|---|---|---|---|---|---|
| Vision3 250D → 2383 | 1.8 | 40 | 82 | −0.7, 0.5 / −1.2, 3.0 | 1.79 |
| Vision3 500T → 2383 | 1.9 | 40 | 83 | 0.1, 1.3 / −3.5, 3.2 | 1.65 |
| Vision3 250D → 3513DI | 2.2 | 42 | 83 | −3.2, −0.2 / −1.9, 4.7 | 1.63 |
| Portra 400 → Portra Endura | 6.8 | 54 | 92 | −0.4, 0.7 / −0.6, −2.7 | 1.44 |
| Portra 400 → Endura Premier | 4.1 | 55 | 97 | −3.0, −1.1 / −1.3, −2.5 | 1.92 |

With the daylight stock 2383 comes out as it is described: black near the limit of projection, warm highlights, shadows a
shade towards cyan. The highlights of 500T lean green instead (a\* −3.5), not yet explained. Mean
chroma of the 18 coloured ColorChecker patches, print over original: 0.89 on 2383, 0.93 on Portra Endura, 0.63 on 3513DI.
No measurement of a real print of this chart is at hand to check these. Printing with separate red, green and blue light, as
motion picture printers do, changes them by 0.03 or less.
Variable-contrast black-and-white paper is three emulsions that are equally sensitive to blue and differently sensitive to green: blue light
makes them respond together (hard), green light one after the other (soft).
Reversal film can be projected or scanned directly. The app opens slides as a scan with mid grey at 18 %, like the scans of a lab: mid grey on a slide has
a density of 1.1 above its clear parts, which is right for a projector in a dark room and too dark for a screen in a lit one. An instant print is shown
as it is.

## 9. Output

Everything ends as XYZ relative to the media white under D50, then goes to the output space (sRGB, Display P3, Adobe RGB, ProPhoto,
Rec. 2020) or through the printer profile to paper.

A colour inside the RGB cube of the output space is not touched. A channel below zero moves on the straight line towards the grey of
its own luminance until it reaches zero (luminance and dominant wavelength stay; a search along lines of constant Oklab hue is not
continuous, because those lines leave the cube and come back). A colour with its largest channel m above 1 keeps that channel at 1 and
its Oklab hue, and the saturation C/L of the colour on the face of the cube (all channels divided by m) fades with exposure:

    C/L = (C/L)_face · (1 − x² (3 − 2x)),      x = min(1, log2 m / S),      S = max(2.5 · (1 − min/max), −3 log2 L_face)

S is in stops: 2.5 for a fully saturated colour, less for a pale one, and never less than the exposure that would bring the colour's
own lightness to white (3.4 stops for the blue of sRGB). Neutrals reach white at m = 1.

**Camera files.** DNG says to apply `CameraCalibration` when the two calibration signatures match, which includes both being absent.
Google writes no signatures and stores the sensor's whole white response in the calibration. That is correct for a colour matrix that
maps its illuminant to R = G = B (Pixel 7 Pro) and counts the white twice for one that does not (Pixel 6 Pro: daylight at
Duv −0.032, magenta). A calibration with a channel further than a factor 1.25 from green that is, within a factor 1.35, the response
of its own colour matrix to the calibration light is therefore ignored.
