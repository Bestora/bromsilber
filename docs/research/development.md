# Development kinetics and chemistry

Scope: what the simulator needs to turn a latent image into developed silver and dye. Numbers in [brackets] refer to
the source list. **[E]** = estimate, **[D]** = derived here from the cited data (not published as such).

## 1. Rate law

Macroscopic first-order development with an induction period [1]:

    D(t) = D_inf * (1 - exp(-(t - t0) / tau))        for t > t0, else 0
    k = 1 / tau

Per crystal (what the simulator does): a grain with a latent image starts developing with probability
`1 - exp(-k_i dt)` per step after `t0`. Film speed grows with development time: the speed point of Tri-X in D-76
moves 0.37 log H between 6 and 12 min, Delta 3200 in DD-X 0.20 between 7 and 16 min, 5222 in D-96 0.30 between 4 and
12 min [D from datasheet curve families in `data/datasheets/`]. A constant `k` already moves a fixed-density speed
point a little; letting `k_i` rise with latent-image size adds more. How much is needed is a calibration question
**[E]**.

Rate modifiers, applied locally (per voxel or pixel). They scale the **whole time axis**, induction included
(`k = k_ref * M`, `t0 = t0_ref / M`); the exponents below were derived that way. With a fixed `t0` = 0.75 min they
would have to be about a third larger.

    M =   exp(-(Ea/R) * (1/T - 1/T_ref))          temperature
        * (c_dev / c0)^n                          developing agent
        * ((K + Br0) / (K + Br))^beta             bromide restraint
        * 10^(0.3 * (pH - pH0))                   alkali
        * 1 / (1 + I / I_half)                    DIR inhibitor, colour films [E]

`n = 0.5`, `beta = 0.3` and the pH slope are **[D]** from the ECN-2 variation plots [2] (read by eye, older films
5213/5254/5242; medians over films and layers): CD-3 3.25 to 4.75 g/L, NaBr 0.8 to 1.6 g/L, pH 10.05 to 10.45, converted to equivalent
development-time changes. `K = 1 mmol/L` **[E]** only prevents a singularity in bromide-free fresh developers.

## 2. Process conditions

| Process | Developer step | Agent | Source |
|---|---|---|---|
| C-41 | 3:15 at 37.8 ± 0.15 °C | CD-4 | [3] |
| ECN-2 | 3:00 at 41.1 ± 0.1 °C | CD-3 | [4] |
| E-6 first developer (B&W) | 6:00 at 38.0 ± 0.2 °C, ± 5 s | hydroquinone monosulfonate + pyrazolidone | [5] [8] |

Compositions (per litre of tank solution):

* **ECN-2** [4]: CD-3 4.0 g, Na2SO3 2.0 g, NaBr 1.20 g, Na2CO3 25.6 g, NaHCO3 2.7 g, AF-2000 5.0 mL,
  anti-calcium No. 4 2.0 mL, pH 10.25.
* **C-41 type** [6]: CD-4 sulfate 4.5 g, Na2SO3 4.0 g, K2CO3 30 g, KBr 1.4 g, KI 1.5 mg, hydroxylamine sulfate 2.4 g,
  chelators 3 g, pH 10.05. A second patent quotes standard C-41 as bromide 0.013 mol/L, CD-4 0.015 mol/L, pH 10.0 [7].
* **E-6 type first developer** [8]: potassium hydroquinone monosulfonate 25 g, pyrazolidone (HMMP) 2.0 g,
  K2SO3 30 g, K2CO3 35 g, KSCN 1.2 g, KBr or KCl 0.5 g, KI 5 mg, pH 9.7. A patent recipe, not Kodak's own.

Silver solvents (KSCN in E-6, sulfite in D-76 and Perceptol) dissolve grain edges and allow solution-physical
development. Model them as a separate grain-shrinking term; it matters for grain and acutance.

## 3. Time constants

`D_inf`, `tau` and `t0` are strongly correlated when fitted to short time series. Fix `D_inf` (or `gamma_inf`) and `t0`
first, then fit `tau`. Treat every `tau` below as a starting value for calibration, not as a constant of nature.

**Black and white.** From any datasheet time `t_N` that gives contrast `G_N`:

    tau = (t_N - t0) / -ln(1 - G_N / gamma_inf)

With `G_N = 0.6`, `gamma_inf = 1.4`, `t0 = 0.5 min` this is `tau = 1.8 * (t_N - 0.5)` **[E]**.

| Developer (20 °C) | Dilution | t_N, HP5 Plus EI 400 | tau [E] | Source |
|---|---|---|---|---|
| D-76 / ID-11 | stock (1+1) | 7.5 min (11 / 13) | 12.5 min | [9] |
| XTOL | stock (1+1) | 8 (12) | 13.4 | [9] |
| HC-110 | B (A) | 5 (2.5) | 8 | [9] [10] |
| Rodinal | 1+25 (1+50) | 6 (11) | 9.8 (18.8) | [9] |
| Perceptol | stock (1+1) | 13 at EI 250 (18 at EI 320) | 22 | [9] |
| Pyrocat-HD | 1+1+100 | 13 at EI 200, 21 °C | 22 | [11] |

Fits to manufacturer curve families **[D]** (`t0 = 0.5 min`, `gamma_inf` fixed): Tri-X in D-76 `tau` 14.5-15.5 min
(1.4), 5222 in D-96 9 min (1.3), Delta 3200 in DD-X 10 min (1.1). The T-MAX 400 and P3200 families are still nearly
linear in time and do not constrain `gamma_inf` or `tau` (the fit runs to its bounds).

**Dilution:** `t ∝ (total volume / concentrate)^m`. `m` = 0.8-1.0 for HC-110 and LC29, 0.3-0.8 for D-76, ID-11 and
XTOL, and 0.7-1.6 (median 1.15) for Rodinal 1+25 to 1+50, strongly film dependent [D from 9, 12, 13, 21].

**Colour.** C-41 and ECN-2 stop far from completion, so density is still nearly linear in time at the standard time.

| Step | t_N | t0 | tau | Basis |
|---|---|---|---|---|
| C-41 | 3.25 min | 1.0 min | 4 min (2.5-14) | [E] chosen from a degenerate fit to Portra 800 normal / push 1 / push 2: `t0` 0.5 / 1.0 / 1.5 with `tau` 14 / 5 / 2.5 fit equally well; `gamma_inf` about 1.3 at the default |
| ECN-2 | 3.0 | 0.75 | 4 | [E] consistent with the near-linear time response in [2] |
| E-6 first developer | 6.0 | 0.75 | 4 | [E] calibrate to the push table below |
| E-6 colour developer | to completion | | | develops all remaining halide [E] |

## 4. Temperature

Arrhenius, or for small ranges `t(T) = t(T_ref) * exp(-a (T - T_ref))`.

| Data set | a [1/K] | Source |
|---|---|---|
| Ilford compensation chart, 18-27 °C | about 0.092 (short times lower) | [14] |
| XTOL, D-76, HC-110 tables, 18-24 °C | 0.08-0.10 (single HC-110 pairs down to 0.065) | [10] [12] [13] |
| ECN-2 around 41 °C (mid density against the time plot) | 0.097 (0.086-0.11) | [2] |
| E-6 push by temperature instead of time | 0.065-0.12 | [15] |

All fits [D]. **Default: Ea = 65 kJ/mol (Q10 ≈ 2.4) for B&W near 20 °C, 80 kJ/mol (Q10 ≈ 2.6) for colour near
38-41 °C.** No C-41 temperature series was found; it inherits the ECN-2 / E-6 value **[E]**.
Developing agents differ: older measurements give a factor per 10 K of 1.25 (metol alone), 1.5 (p-aminophenol),
2.2-2.8 (hydroquinone), 2.8 (catechol) [1]. So allow a per-developer override (Rodinal probably lower, pyro higher) **[E]**.

## 5. Push and pull

| Stops | C-41, Portra 800 [3] | ECN-2 [16] | E-6 first developer [15] | B&W, HP5 Plus, Tri-X [9] [13] |
|---|---|---|---|---|
| -2 | | | 3:00 | |
| -1 | | 2:30 | 4:00 | about x0.75 [E] |
| 0 | 3:15 | 3:00 | 6:00 | 1.0 |
| +1 | 3:45 | 3:40 | 8:00 | x1.1-1.5 (typical 1.35) [D] |
| +2 | 4:15 | 4:40 | 11:00 | x1.4-2.2 (typical 1.7) [D] |
| +3 | | | 16:00 (E200: 14:00 [17]) | x2.2-2.5 [D] |

Push is mainly a contrast increase, not real speed: Kodak states under 1/3 stop for ECN-2 push 1 and about 1/2 stop
for push 2, with clearly more grain [16]. The simulator should reproduce this from the kinetics, with no special
push mode. Portra 800 average gradient rises by about 24 % (push 1) and 38 % (push 2) in green [D]. In ECN-2 the
contrast rise is strongest in the lower (red, green) layers and weakest in blue, which Kodak attributes to diffusion
limitation [16].

## 6. Fog

Unexposed grains develop too, with their own, smaller rate: `P_fog(t) = 1 - exp(-k_f (t - t0))`.

* B&W datasheet families: base+fog rises 0.005-0.013 density per minute at 20 °C [D].
* ECN-2: D-min changes by up to about 0.06 per minute around 3:00, layer and film dependent [2, D].
* Fog rises faster with temperature than image density [1]. Use `Ea_fog = 90 kJ/mol` **[E]**.
* Bromide and antifoggants lower fog; raising pH raises it [1] [2].

## 7. Exhaustion

Mass balance per developed silver mass `m_Ag` in bath volume `V`, for a two-electron developing agent (B&W):

    delta[Br-]  = + m_Ag / (107.87 * V)          mol/L
    delta[agent] = - m_Ag / (2 * 107.87 * V)     mol/L   (two-electron oxidation)
    delta[H+]   = + m_Ag / (107.87 * V)          before buffering

In colour development the agent use per silver depends on the coupler: one molecule per dye, which costs 4 Ag with
a 4-equivalent coupler (half the agent use above) and 2 Ag with a 2-equivalent one. Oxidised developer that reacts
with sulfite instead of coupler is extra consumption.

Example: one 135-36 roll (0.052 m²) with 2.5 g/m² developed silver **[E]** in 300 mL releases 4 mmol/L bromide and
consumes 2 mmol/L of agent. Superadditive pairs (metol or pyrazolidone with hydroquinone or ascorbate) regenerate the
primary agent, so track the reservoir agent. Aerial oxidation: a slow first-order loss, mainly relevant for pyro and
stand development **[E]**.

Check value: unreplenished D-76 stock needs +15 % time after each 4 rolls per US gallon (about 1 roll per litre) [12].

## 8. Diffusion and swelling

* Swell ratio (swollen / dry thickness) in developer: patent preference 2.3 or more, 2.4-4, best 2.4-3; colour
  negative dry layers preferably 15-20 µm; half-swell time 30 s or less, preferably 20 s or less (measured at 30 °C) [6]. Default 2.7 and T½ = 15 s **[E]**.
* Free-water diffusivities: Br⁻ 2.01e-5 cm²/s at 25 °C [18]; organic molecules from Hayduk-Laudie [19],
  `D = 13.26e-5 * eta^-1.14 * V^-0.589` (cm²/s, `eta` in cP, LeBas molar volume `V` in cm³/mol; `V` about 110 for
  hydroquinone, 250 for CD-4, 150 for a mercaptotetrazole-type inhibitor **[E]**).
* In gelatin: obstruction model `D_gel/D_water = ((1-phi)/(1+phi))^2` [20], `phi` about 1/swell ratio, giving 0.16-0.36
  for swell ratios 2.3-4 (0.21 at 2.7). Default factor 0.25 **[E]**. Temperature by Stokes-Einstein. No direct measurement in emulsion layers was found.

| Species, in swollen gelatin [E] | 20 °C | 38 °C | Unit |
|---|---|---|---|
| Bromide | 4.4e-6 | 6.9e-6 | cm²/s |
| Small developing agent (hydroquinone size) | 2.0e-6 | 3.1e-6 | cm²/s |
| CD-4 / CD-3 | 1.3e-6 | 2.1e-6 | cm²/s |
| DIR inhibitor fragment, free (before adsorption) | 1.6e-6 | 2.5e-6 | cm²/s |

1e-6 cm²/s = 100 µm²/s. Free diffusion over a whole development step spreads `sqrt(2 D t)` = 300-600 µm. Crossing a
50 µm swollen layer takes only seconds, so the bath, the boundary layer and trapping set the real length scales.
Oxidised colour developer couples almost at once; its range is the dye-cloud size (about 1 µm to a few µm) **[E]**.

## 9. Agitation, stand development, adjacency effects

Two lateral scales, modelled as two fields:

1. **Developer depletion and bromide release** (B&W and colour). Reaction-diffusion with exchange to the bath:

       dc/dt = D * laplacian(c) - consumption + (c_bath - c) / tau_ex
       tau_ex ≈ h * delta / D_water          h = swollen thickness, delta = stagnant boundary layer

   `delta` relaxes towards its stand value between agitations and is reset by each agitation **[E]**.
2. **DIR inhibitor** (colour): released in proportion to dye formed, Gaussian spread, partly crossing into
   neighbouring layers (interimage).

Observed on plates of the 1930s: on large areas the edge effect is confined to within 1-2 mm of a border, reaches up
to about 0.10 density (up to 7 %) in highly sensitive emulsions, grows with grain size and fades as development
approaches completion [1]. Treat these as upper bounds for modern film **[E]**. Mackie line = light fringe
outside a dense area (inhibitor flowing out); border effect = darker rim inside it (fresh developer flowing in);
Eberhard effect = small areas come out denser than large ones [1].

**DIR length [D, E].** Fitting `M(f) = (1 + a (1 - exp(-2 π² σ² f²))) / (1 + (f/f0)^n)` to the datasheet MTF curves in
`data/datasheets/` (24 colour-negative C-41 / ECN-2 curves with a peak of at least 103 % and a fitted σ below 80 µm,
mostly Kodak) gives a median σ = 25 µm (interquartile 19-32) and `a` = 0.34 (0.26-0.44). Typical MTF peak: 109 % (maximum 141 %), near 10 cycles/mm for
Kodak. Optical blur and adjacency are not fully separable this way. Fuji curves peak at their lowest points (about 3 cycles/mm), which
suggests a second, broader component of 80 µm or more. With D = 2.5e-6 cm²/s, σ = 25 µm means trapping after about
1 s. [`dir-couplers.md`](dir-couplers.md) fits the same data with an exponential kernel (`L` = 15 µm, Gaussian
substitute 21 µm); the two agree within their spread, and the code should take one kernel from one place.

**Agitation**

| Scheme | Time factor vs. small tank, intermittent | Depletion σ [E] | delta [E] |
|---|---|---|---|
| Continuous, rotary, tray | 0.70-0.90 [9] [21] | 50 µm | 20-50 µm |
| Small tank, every 30-60 s | 1.0 (large tank at 60 s about 1.1 x small tank at 30 s [12]) | 150 µm | 100-300 µm |
| Every 3 min | 1.5 [11] | 300 µm | 500 µm |
| Semi-stand / stand | Pyrocat 1+1+200-400: 40-60 min instead of about 13 [11]; Rodinal 1+100: about 60 min [E] | 500 µm or more | up to 1 mm or more |

Rodinal 1+100 with normal agitation: 15 to 20 min raises contrast only by about 0.05 (FP4 Plus 0.45 to 0.50) [21].
Stand development compresses highlights through local exhaustion and strengthens edge effects. Bromide drag (vertical
streaks) needs gravity-driven flow in the bath; model it, if at all, as an advected bromide field **[E]**.

## Recommended defaults

| Parameter | Value | Unit | Range | Source |
|---|---|---|---|---|
| C-41 time / temperature | 195 / 37.8 | s / °C | ±0.15 °C | [3] |
| ECN-2 time / temperature | 180 / 41.1 | s / °C | ±0.1 °C | [4] |
| E-6 first developer | 360 / 38.0 | s / °C | ±5 s, ±0.2 °C | [5] |
| Ea, B&W | 65 | kJ/mol | 55-75 | [D] from [10] [12] [13] [14] |
| Ea, colour | 80 | kJ/mol | 65-90 | [D] from [2] [15]; [E] for C-41 |
| Ea, fog | 90 | kJ/mol | 70-110 | [E], trend from [1] |
| tau, B&W | 1.8 (t_N - 0.5) | min | per developer and film | [E] |
| t0, B&W | 0.5 | min | 0.25-1 | [E] |
| tau / t0, C-41 | 4 / 1.0 | min | 2.5-14 / 0.5-1.5 | [E], weakly constrained by [3] |
| tau / t0, ECN-2 and E-6 FD | 4 / 0.75 | min | 2-8 / 0.5-1 | [E] |
| Developer concentration exponent n | 0.5 | - | 0.3-1.0 | [D] from [2] |
| Bromide exponent beta | 0.3 | - | 0.2-0.4 | [D] from [2] |
| pH sensitivity | +7 % rate per 0.1 pH | - | 6-12 % | [D] from [2] |
| Fog rate, B&W at 20 °C | 0.008 | D/min | 0.005-0.013 | [D] |
| Swell ratio | 2.7 | - | 2.3-4 | [E] within [6]; `dir-couplers.md` uses 3.5 |
| Half-swell time | 15 | s | 10-30 | [E] within [6] |
| D_gel / D_water | 0.25 | - | 0.15-0.4 | [E] with [20] |
| DIR inhibitor σ | 25 | µm | 19-32 | [D]; `dir-couplers.md`: 21 |
| DIR adjacency amplitude a | 0.35 | - | 0.2-0.5 | [D] |
| Depletion σ, intermittent agitation | 150 | µm | 50-500+ | [E], upper bound [1] |
| Continuous agitation time factor | 0.85 | - | 0.70-0.90 | [9] [21] |

## Open points

* Measure or find diffusivities in swollen emulsion layers (T. H. James, 4th ed., was not accessible).
* Colour `tau` needs a time series longer than push 2; extended-development C-41 strips would fix it.
* No C-41 temperature series and no time series for the E-6 first developer in density units were found.
* PMK and 510-Pyro formulas and times were not researched; tanning and stain need their own model.

## Sources

1. C. E. K. Mees, *The Theory of the Photographic Process*, Macmillan 1942: https://archive.org/details/TheTheoryOfThePhotographicProcess
2. Kodak H-24 Module 8, effects of mechanical and chemical variations in ECN-2: https://www.kodak.com/content/products-brochures/Film/Processing-KODAK-Motion-Picture-Films-Module-8.pdf
3. Kodak Z-131, Using KODAK FLEXICOLOR Chemicals: https://business.kodakmoments.com/sites/default/files/wysiwyg/pro/chemistry/z131.pdf
4. Kodak H-24 Module 7, ECN-2 specifications: https://www.kodak.com/content/products-brochures/Film/Processing-KODAK-Motion-Picture-Films-Module-7.pdf
5. Kodak Z-119 ch. 3, Process E-6 control: https://125px.com/docs/unsorted/kodak/z119-3.pdf
6. US 5,882,847 (swelling; colour developer example): https://patents.google.com/patent/US5882847
7. US 6,649,331 (standard C-41 reference conditions): https://patents.google.com/patent/US6649331
8. US 5,286,615 (reversal first developer example): https://patents.google.com/patent/US5286615
9. Ilford HP5 Plus technical information: https://www.ilfordphoto.com/amfile/file/download/file/1903/product/691 (Perceptol sheet: https://ilfordphoto.com/amfile/file/download/file/1829/product/550)
10. Kodak J-24, HC-110: https://business.kodakmoments.com/sites/default/files/files/resources/j24.pdf
11. Pyrocat-HD (S. King), Unblinking Eye: https://unblinkingeye.com/Articles/Pyrocat/pyrocat.html
12. Kodak J-78, D-76: https://business.kodakmoments.com/sites/default/files/files/resources/j78.pdf
13. Kodak J-109, XTOL: https://business.kodakmoments.com/sites/default/files/files/resources/j109.pdf
14. Ilford temperature compensation chart: https://www.physics.wisc.edu/instructional/phys109/yoshi/Photography_Lab/ILFORD_Info/ILFORD_Temperature_Chart.pdf
15. Kodak J-83, E-6 chemicals (push/pull table): https://125px.com/docs/techpubs/kodak/j83-2005_11.pdf
16. Kodak, push/pull processing (ECN-2): https://www.kodak.com/en/motion/page/push-pull-processing
17. Kodak E-28 (February 1999), Ektachrome E200: https://125px.com/docs/unsorted/kodak/e28.pdf
18. aqion, table of ion diffusion coefficients: https://www.aqion.de/site/194
19. Hayduk and Laudie, AIChE J. 20 (1974) 611: https://doi.org/10.1002/aic.690200329
20. Mackie and Meares, Proc. R. Soc. A 232 (1955) 498: https://doi.org/10.1098/rspa.1955.0234
21. Agfa, Rodinal process times: https://125px.com/docs/techpubs/agfa/Rodinal-times.pdf
