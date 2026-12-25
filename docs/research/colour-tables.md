# Colour reference tables

All spectral data share one grid: **380 to 730 nm, step 5 nm (71 samples)**.

| File | Content |
|---|---|
| `data/spectra/observer.json` | `nm`, `x`, `y`, `z` (CIE 1931 2 degree), `v` (photopic V(lambda), identical to `y`) |
| `data/spectra/illuminants.json` | `nm`, `A`, `D50`, `D55`, `D65`, `E`, `F2`, `F11`, `LED-B3`, daylight basis `S0`, `S1`, `S2` |
| `data/spectra/densitometry.json` | `nm`, `status_m.{r,g,b}`, `status_a.{r,g,b}`, `visual` |

Check: `python3 tools/spectra/check_tables.py [--cie-dir DIR]` (numpy only; exit code 1 on failure).
With `--cie-dir` it also compares the JSON with the original CIE CSV files.

**Licence:** observer and illuminant values are CIE datasets under CC BY-SA 4.0 [1]-[8]. Keep the attribution
and the share-alike terms for these files, whatever licence the code gets.

## Formulas

Tristimulus values of a transmittance or reflectance R under illuminant S (step 5 nm cancels out):

    X = k sum S R xbar    Y = k sum S R ybar    Z = k sum S R zbar    k = 100 / sum S ybar

Illuminance from spectral irradiance E_e (W m^-2 nm^-1): `E_v = 683 lm/W * sum E_e V * 5 nm` [13].

ISO 5 density, per channel c:

    D_c = -log10( sum w_c(lambda) T(lambda) ),    sum w_c = 1

- T is relative to air (film) or to the perfect diffuser (paper).
- `w` already contains the densitometer's light source. **Do not multiply by an illuminant.**
- Net density is `D - Dmin`, with Dmin computed from base plus fog through the same weights.

Daylight at nominal temperature T_n (D series) [8], [9]:

    T  = T_n * 1.4388 / 1.4380
    xD = -4.6070e9/T^3 + 2.9678e6/T^2 + 0.09911e3/T + 0.244063     (4000..7000 K)
    xD = -2.0064e9/T^3 + 1.9018e6/T^2 + 0.24748e3/T + 0.237040     (7000..25000 K)
    yD = -3 xD^2 + 2.870 xD - 0.275
    M  = 0.0241 + 0.2562 xD - 0.7341 yD
    M1 = (-1.3515 - 1.7703 xD + 5.9114 yD) / M
    M2 = ( 0.0300 - 31.4424 xD + 30.0717 yD) / M
    S  = S0 + M1 S1 + M2 S2                      (M1, M2 rounded to 3 decimals)

## How the tables were built

- **Observer, A, D50, D65:** every 5th row of the 1 nm CIE files. **D55, F2 (FL2), F11 (FL11), LED-B3, S0-S2:**
  CIE 5 nm files. Values are not rescaled: A and D are 100 at 560 nm, F and LED have their own scale.
- **Status M and A:** log10 spectral products at 10 nm from ANSI/ISO 5-3:1995, Tables 3 and 4 [10], including
  the slopes that continue the tails. ISO 5-3:2009 states that these relative values did not change [11].
  5 nm points: 4-point Lagrange interpolation in log10. This is our choice; ISO 5-3:2009 defines its own
  1 nm interpolation (Annex D), which is not in the free preview.
- **Tails:** status weight outside the grid is added to the 380 or 730 nm sample (assumes T stays constant
  there). Plain truncation would lose 2.2e-4 of the status M red weight, which matters at high density.
  The visual weights are simply truncated (1.2e-4 of the weight lies outside the grid). This is harmless
  for near-neutral silver images, but not for a sample that is dense inside the grid and clear beyond 730 nm.
- **Visual:** V(lambda) times illuminant A, which is the ISO definition [10]. It agrees with ISO Table 2
  within 0.0016 in log10.

## Results of the checks

White points on the 380..730 nm / 5 nm grid, Y = 100. The last column is the largest difference in x or y from
the published full-range CIE chromaticity [9].

| Illuminant | X | Y | Z | x | y | max diff |
|---|---|---|---|---|---|---|
| A | 109.8289 | 100 | 35.5867 | 0.4475 | 0.4075 | 0.0001 |
| D50 | 96.4114 | 100 | 82.5161 | 0.3457 | 0.3585 | <0.0001 |
| D55 | 95.6714 | 100 | 92.1406 | 0.3324 | 0.3474 | <0.0001 |
| D65 | 95.0362 | 100 | 108.8841 | 0.3127 | 0.3290 | <0.0001 |
| E | 99.9914 | 100 | 100.0064 | 0.3333 | 0.3333 | <0.0001 |
| F2 | 99.1854 | 100 | 67.3939 | 0.3721 | 0.3751 | 0.0002 |
| F11 | 100.9608 | 100 | 64.3506 | 0.3805 | 0.3769 | 0.0002 |
| LED-B3 | 100.8929 | 100 | 67.7155 | 0.3756 | 0.3723 | <0.0001 |

Sums on the grid: xbar 21.368325, ybar 21.370172, zbar 21.371540 (ybar times 5 nm = 106.851 nm; full CIE
range 106.857 nm). D50, D55, D65 rebuilt from S0-S2 match the tables within 0.001; A matches Planck's law
(c2 = 1.435e7 nm K, 2848 K) within 0.0005.

| Density | Peak on grid (nm) | Weighted mean (nm) | Half maximum (nm) |
|---|---|---|---|
| Status M r / g / b | 645 / 545 / 450 | 648.5 / 542.4 / 452.3 | 635-655 / 525-560 / 435-470 |
| Status A r / g / b | 620 / 530 / 440 | 628.1 / 535.2 / 444.1 | 615-635 / 520-545 / 430-455 |
| Visual | 570 | | |

The ISO 10 nm tables peak at 640/540/450 (M) and 620/530/440 (A). The interpolated M red and green curves
peak between two table points.

## Accuracy (estimates)

One-off simulation with 2000 random three-dye Gaussian spectra, densities up to about 3.9. It is not part of
the check script, and real dye spectra may behave differently.

| Effect | Error (estimate) |
|---|---|
| 5 nm sum compared with 1 nm (cubic spline), status densities | at most 0.012 D (M red), otherwise below 0.008 D |
| Choice of interpolation between the 10 nm ISO values: PCHIP vs spline | up to 0.014 D |
| Linear interpolation instead of spline (not recommended) | up to 0.043 D |
| Grid 380..730 vs full range, CIELAB under D50 | mean 0.04, max 0.2 Delta E 76 |

## Recommended defaults

| Value | Default | Unit | Range / alternative | Source |
|---|---|---|---|---|
| Spectral grid | 380..730, step 5 | nm | 360..830 step 1 for CIE reference work | project choice; [1] |
| Observer | CIE 1931 2 degree | - | 10 degree for large uniform fields (not included) | [1], [9] |
| Scene light, daylight film | D55 | - | 5000..6500 K (range: estimate). ISO sensitometric daylight also includes a camera lens transmittance, not included here | [12] |
| Print viewing light | D50 | - | F11, F2, LED-B3, A to simulate real rooms | [14] |
| Screen white (sRGB) | D65 | - | - | [15] |
| ICC PCS white | 0.9642 / 1.0000 / 0.8249 | XYZ | fixed by ICC; the grid D50 is 0.9641 / 1 / 0.8252 | [16] |
| Density, colour negative (C-41, ECN-2) | Status M | D | - | [10], [17], [19] |
| Density, reversal film and colour paper | Status A | D | - | [10], [18], [20] |
| Density, black and white | ISO visual | D | - | [10] |
| Luminous efficacy | 683 | lm/W | exact SI constant, defined at 540 THz (about 555 nm) | [13] |

**Rule for neutrals:** compute the adaptation white with the same grid and sum as the image data (table above),
then adapt to D65 or the ICC white. Using a published full-range white with truncated data leaves a small cast.

## Open points

- ISO 5-3:2009 recommends its tabulated weighting factors (Annex A) over raw spectral products for coarsely
  sampled data [11]. They are paywalled and were not compared. Densities here may differ from a conforming
  2009 implementation by about 0.01 D (estimate).
- Status M and A numbers come from a US reprint of the 1995 standard, which carries an ANSI "all rights
  reserved" notice. Whether these tables (in `densitometry.json` and the check script) may be redistributed
  in an open-source repository has not been legally checked.
- Published chromaticities were checked against a secondary source [9]; CIE 015:2018 itself is paywalled.

## Sources

1. CIE 1931 2 degree colour matching functions: https://doi.org/10.25039/CIE.DS.xvudnb9b
2. CIE V(lambda): https://doi.org/10.25039/CIE.DS.dktna2s3
3. CIE illuminant A, 1 nm: https://doi.org/10.25039/CIE.DS.8jsxjrsn
4. CIE D50: https://doi.org/10.25039/CIE.DS.etgmuqt5 ; D65: https://doi.org/10.25039/CIE.DS.hjfjmt59
5. CIE D55: https://doi.org/10.25039/CIE.DS.qewfb3kp
6. CIE fluorescent illuminants, 5 nm: https://doi.org/10.25039/CIE.DS.ukaymjdn
7. CIE LED illuminants, 5 nm: https://doi.org/10.25039/CIE.DS.vgssnyfg
8. CIE daylight components S0, S1, S2: https://doi.org/10.25039/CIE.DS.w7zunnny
9. Standard illuminant, chromaticities and daylight formulas (secondary): https://en.wikipedia.org/wiki/Standard_illuminant
10. ANSI/ISO 5-3:1995 (ANSI/NAPM IT2.18-1996): https://law.resource.org/pub/us/cfr/ibr/001/aimm.it2.18.1996.pdf
11. ISO 5-3:2009, preview: https://cdn.standards.iteh.ai/samples/52915/fed16a10b2884f89840a0daa8c480143/ISO-5-3-2009.pdf
12. ISO 7589:1984, sensitometric daylight (D55, 5500 K, through the ISO standard lens), preview: https://cdn.standards.iteh.ai/samples/14377/92d4193ebb264e2c8dd773bad38ef097/ISO-7589-1984.pdf . Superseded by ISO 7589:2002 (text not read)
13. BIPM SI Brochure: https://www.bipm.org/en/publications/si-brochure
14. ISO 3664:2009 viewing conditions, preview: https://cdn.standards.iteh.ai/samples/43234/d3de25012f6b433e886679d3a450499f/ISO-3664-2009.pdf
15. sRGB (IEC 61966-2-1) summary: https://www.color.org/chardata/rgb/srgb.xalter
16. ICC.1:2022: https://www.color.org/specification/ICC.1-2022-05.pdf
17. Kodak Portra 400 data sheet E-4050 (Status M): https://www.kodakprofessional.com/sites/default/files/2025-07/e4050.pdf
18. Fujichrome Velvia 50 data sheet (Status A): https://www.macodirect.de/media/pdf/25/a7/d2/FV504P_Datenblatt_e.pdf
19. Kodak Vision3 500T technical data (ECN-2, Status M): https://www.kodak.com/content/products-brochures/Film/VISION3-500T-Color-Negative-Film-7219-TECHNICAL-DATA.pdf
20. Kodak Endura Premier paper E-4070 (RA-4, Status A): https://business.kodakmoments.com/sites/default/files/files/products/E4070_0.pdf
