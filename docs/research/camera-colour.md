# Camera colour: from RAW to scene light

Scope: how the simulator turns a DNG or Canon CR3 into scene-referred colour and luminance, the input to the film model. "Measured" below means read from sample files (CC0, raw.pixls.us [S9]) with a small parser.

## 0. Processing order

1. Decode, apply `LinearizationTable`, subtract black, scale to white.
2. `OpcodeList2` (gain maps), per CFA channel.
3. Demosaic. Then `OpcodeList3` (lens warp).
4. Camera RGB to CIE XYZ **under the capture illuminant** (no white balance for the film).
5. Exposure scale (mid grey), optionally absolute luminance.

## 1. Linear values [S1 ch. 5]

```
x = (LinearizationTable[raw] - black(row, col)) / (WhiteLevel - max black)
black = BlackLevel + BlackLevelDeltaH + BlackLevelDeltaV
```

Clip above 1. The spec recommends keeping negatives in early stages.

## 2. Gain maps (`OpcodeList2`, tag 51009) [S1 ch. 7, S2]

- Opcode lists are **always big-endian**: count, then per opcode ID, version, flags (bit 0 = optional), byte length, parameters.
- `GainMap` is ID 9: `Top, Left, Bottom, Right, Plane, Planes, RowPitch, ColPitch, MapPointsV, MapPointsH` (uint32), `MapSpacingV/H, MapOriginV/H` (double, relative to image size), `MapPlanes` (uint32), float32 gains.
- `v' = v * G`, bilinear in G, edges replicated. The DNG SDK samples at pixel centres: `rel = (index + 0.5 - boundsStart) / boundsSize` [S2].
- Pixel files carry 4 maps (pitch 2x2, one per CFA position), 30 x 40 points. Measured maximum gains: 4.68 (6 Pro), 4.22 (8 Pro), 1.57 (7 Pro telephoto). The per-channel differences correct colour shading, so do not average them.
- The Samsung samples carry 4 optional maps of 1 x 1 points with gain 1.0 (presumably shading is already applied).
- The spec clips to [0, 1] after each opcode. Recommendation: keep float and do **not** clip, so corner highlights survive (deliberate deviation).
- Noise grows with the gain (section 8).

## 3. DNG colour model [S1 ch. 6]

Tags: `ColorMatrix1/2/3` (CM: XYZ to reference camera), `CameraCalibration1/2/3` (CC: reference to this unit), `AnalogBalance` (AB, diagonal), `ForwardMatrix1/2/3` (FM: white-balanced reference camera to XYZ D50), `AsShotNeutral` or `AsShotWhiteXY`, `CalibrationIlluminant1/2/3` (17 = A 2856 K, 21 = D65 6504 K, 255 = custom, see `IlluminantData`).

Rules that matter:

- CC applies only if `CameraCalibrationSignature == ProfileCalibrationSignature` (both absent counts as equal [S2]). Otherwise use identity.
- The DNG SDK uses 2850 K for illuminant A and 6500 K for D65 in this interpolation [S2].
- **Interpolate in 1/CCT** between the two calibrations, clamp outside:
  `g = (1/T - 1/T2) / (1/T1 - 1/T2)`, `M = g*M1 + (1-g)*M2`, `g` in [0, 1].
- Do not assume illuminant 1 is the warm one: the Samsung samples store D65 first and A second (measured). Sort by temperature.
- `XYZtoCamera = AB * CC * CM`.
- `T` depends on the white point, so iterate from `AsShotNeutral` n: guess xy, build `XYZtoCamera(T)`, `XYZ = inv(XYZtoCamera) * n`, new xy, repeat until stable.
- With `AsShotWhiteXY` (Pixel 8 Pro sample): `n = XYZtoCamera * XYZ(xy, Y=1)`.
- Normalise n so that `max(n) = 1` [S2].

Camera to XYZ:

```
without FM:  XYZ_scene = inv(XYZtoCamera) * cam / Y(inv(XYZtoCamera) * n)
with FM:     D = diag(1 / (inv(AB*CC) * n))
             XYZ_D50 = FM * D * inv(AB*CC) * cam
             XYZ_scene = Bradford(D50 -> white_xy) * XYZ_D50
white-balanced picture (digital reference only):
             XYZ_D50 = Bradford(white_xy -> D50) * XYZ_scene
linear Bradford M = [[0.8951, 0.2664,-0.1614],[-0.7502, 1.7135, 0.0367],[0.0389,-0.0685, 1.0296]]   [S3]
```

Both routes give Y = 1 for a neutral at the clipping level.

**Film needs `XYZ_scene`, not the white-balanced values.** Daylight film under tungsten light must turn orange. Keep `white_xy`: it is also the best prior for spectral upsampling.

Highlights: where a channel clipped, colour is unreliable. Simplest safe rule: clip `cam_i / n_i` to 1.

### 3.1 Matrices that are only sRGB (Pixel 6 Pro, 7 Pro)

The specification cannot help where the matrices are not measurements. In the Pixel 6 Pro and 7 Pro samples (HDR+ 1.0.47x), `ColorMatrix1/2` are XYZ to linear sRGB (Bradford-adapted to A and D65) times the sensor's white response, equal to 0.0002 per element (measured). Only that response is real: in the matrix on the 6 Pro, in `CameraCalibration` on the 7 Pro. A colour filter array cannot have the sRGB primaries, so following the tags leaves sensor colours unconverted.

- Detection: a mosaic (CFA) file with matrices for A and D65 whose white-balanced form, at its own illuminant, is within 0.01 of sRGB. Measured matrices (Pixel 8 Pro, S22, S23) are 0.36 to 0.55 off (largest element).
- Replacement (estimate): `ColorMatrix1/2` and `ForwardMatrix1/2` of the Pixel 8 Pro sample [S9], with the file's white response as a per-unit calibration, `CC = diag(response_file / response_8Pro)` at A and at D65 (identity if the file's response is flat, R = G = B within 10 %: no Bayer sensor is, so there is nothing to keep). The person is told that the colours are approximate.
- What the response changes: with a `ForwardMatrix` the colours follow from `AsShotNeutral` alone. The response only moves the estimate of the light's colour, which shows where the film keeps it: the 6 Pro landscape reads 4674 K with the file's response and 6384 K with the 8 Pro's. The file's is kept because it is the only measurement of that sensor (the 7 Pro sample, a telephoto module, would read an implausible 3683 K with the 8 Pro's).
- How sure: on the 24-patch chart (18 coloured patches), a Pixel 8 Pro sensor read with the S22 or S23 matrices differs by 1.3 to 2.0 dE00 (mean, D65 and A). Read with sRGB matrices it keeps 49 to 54 % of the chroma, 8 to 10 dE00 off.
- Against the embedded JPEG (which carries the phone's own saturation and local tone mapping), median chroma ratio and median hue error, before and after on the same patches:

| File | Chroma, ours / JPEG | Hue error |
|---|---|---|
| Pixel 6 Pro | 0.25 to 0.55 | 5.4° to 2.6° |
| Pixel 7 Pro | 0.35 to 0.70 | 7.5° to 1.3° |
| Unchanged: Pixel 8 Pro, R5, S23, S22 (S901U) | 0.78, 0.70, 0.84, 0.96 | 1.2° to 4.8° |

No Pixel 6 or 7 file from other software versions was available, and no chart was photographed with these phones.

Not scene data, do not apply: `ProfileToneCurve`, `ProfileLookTable`, `ProfileHueSatMap` (a colour look, optional), `ProfileGainTableMap` (Pixel 8 Pro local tone mapping). This is a design recommendation.

Triple illuminant (DNG 1.6, Pixel 8 Pro): first version may use calibrations 1 and 2 only, as pre-1.6 readers do [S1].

## 4. What the phone samples contain (measured [S9])

| File | Raw type | Black / White | BaselineExposure | Gain map | FM | Note |
|---|---|---|---|---|---|---|
| Pixel 6 Pro | Bayer, lossless JPEG | ~1023 / 16368 | 0.72 | real | no | large non-identity CC |
| Pixel 7 Pro | Bayer | ~1024 / 16368 | 0.58 | real | no | large non-identity CC; telephoto module (117 mm eq.) |
| Pixel 8 Pro | Bayer 50 MP | ~1024 / 16368 | 0.55 | real | yes | 3 illuminants, AsShotWhiteXY, ProfileGainTableMap |
| Galaxy S23 | LinearRaw (demosaiced) 12 bit | 0 / 4095 | 0.0 | 1.0 | yes | |
| SM-S901U (listed as "S22 Ultra" in [S9]) | LinearRaw 12 bit | 0 / 4095 | 0.0 | 1.0 | yes | |
| SM-S901E | LinearRaw 16 bit, **JPEG XL** (compression 52546) | 0 / 65535 | 0.0 | 1.0 | yes | needs a DNG 1.7 decoder |

CC sanity check on the as-shot white: Pixel 7 Pro is plausible with CC (Duv +0.003) and clearly green without it (+0.030). Pixel 6 Pro is the opposite (Duv -0.032 with CC, -0.003 without). One sample each; follow the spec and test with more files. The matrices of both turned out to be placeholders (section 3.1), which is why the two store the white response in different places; with the stand-in of 3.1 the white is 4674 K, Duv -0.003 (6 Pro) and 6031 K, Duv +0.002 (7 Pro).

## 5. Canon CR3 levels (R5, R5 Mark II)

- ISO, shutter, aperture, `SensitivityType`, REI are in box `CMT2`.
- Levels are in MakerNote tag `0x4001` (ColorData). In CR3 it sits in the timed metadata track (CTMD) inside `mdat`, not in `CMT3`. Indices are int16 positions from ExifTool's tag documentation [S4].
- Highlight Tone Priority (HTP): `CMT3` tag `0x4018` (LightingOpt), int32 index 3: 0 off, 1 on, 2 "Enhanced" [S4].

| Camera | ColorData version | Black (index) | NormalWhite | SpecularWhite | LinearityUpperMargin | Measured at |
|---|---|---|---|---|---|---|
| R5 | 33 | 510 (343) | 12735 (810) | 14008 (811) | 12735 (812) | ISO 100, 3 files |
| R5 Mark II | 64 | 512 (383) | 13535 (660) | 14888 (661) | 12735 (662) | ISO 125 and 640, 2 files |

14-bit data. R5 full-frame active area from `SensorInfo`: x 144 to 8335, y 112 to 5575 (8192 x 5464); crop modes differ. Levels can change with ISO and drive mode: **read them per file**, use the table only as a fallback. Recommendation: white = NormalWhiteLevel (conservative); values above it up to SpecularWhite may be kept for highlight roll-off.

## 6. ColorMatrix for Canon R5 and R5 Mark II

XYZ to camera, row order, illuminant A (CM1) and D65 (CM2).

| Camera | Matrix | Values | Provenance |
|---|---|---|---|
| R5 | CM1 | 1.1600 -0.6048 0.0405 / -0.3331 1.0643 0.3113 / -0.0007 0.0513 0.6109 | Adobe Standard DCP metadata [S5] |
| R5 | CM2 | 0.9766 -0.2953 -0.1254 / -0.4276 1.2116 0.2433 / -0.0437 0.1336 0.5131 | [S5] |
| R5 II | CM1 | 1.1261 -0.5701 0.0384 / -0.3524 1.0833 0.3110 / -0.0024 0.0612 0.7273 | **one source**: dnglab [S7], LGPL-2.1; verify on an own converted DNG |
| R5 II | CM2 | 0.9396 -0.2598 -0.1207 / -0.4408 1.2296 0.2369 / -0.0505 0.1575 0.6077 | LibRaw table [S6]; same as [S7] |

Checks:

- [S7] agrees exactly with [S5] for both R5 matrices. LibRaw [S6] lists the same D65 matrix (CM2) for R5 and R5 II; it has no illuminant A matrix.
- Independent test: camera neutral predicted by CM (interpolated, D-illuminant 5200 K) versus the in-camera "Daylight 5200 K" white balance in the CR3. R5: R -0.04 EV, B +0.02 EV. R5 II: R +0.00 EV, B +0.02 EV (Canon minus prediction, CC = identity).
- Same test for the warm end, against the "Tungsten 3200 K" preset (Planckian 3200 K, CM1 weight about 0.8): R5 R -0.03, B -0.10 EV; R5 II R -0.01, B -0.07 EV. The single-source R5 II CM1 behaves like the R5 matrix (plausibility check, not proof).
- Daylight neutrals from the CR3 (useful default): R5 `(0.515, 1, 0.546)`, R5 II `(0.534, 1, 0.644)`.
- Per-body `CameraCalibration` diagonals written by Adobe DNG Converter 18.7 for the sample bodies: R5 (0.9905, 1, 1.0197), R5 II (1.0016, 1, 0.9924) [S8]. Default for other bodies: identity.
- `ForwardMatrix` values for these cameras were not collected. Read them from the user's DNG.
- The matrices originate from Adobe. Check the redistribution terms before shipping a table; DNG input needs none.

## 7. Where mid grey sits

ISO 12232 [S10, S11]; `H` = focal plane exposure in lx·s, metering assumption `H_mean = 10 / S`:

- Saturation-based speed: `S_sat = 78 / H_sat`. Mid grey is at `10/78 = 12.8 %` of saturation (-2.96 EV); clipping is then about half a stop above a 100 % reflector.
- Standard output sensitivity: `S_SOS = 10 / H_SOS`, `H_SOS` gives level 118/255 in the sRGB picture. It says nothing fixed about raw headroom.
- Recommended exposure index (REI): the maker's choice. **No fixed relation to saturation.**
- A meter with `K = 12.5` and lens factor `q = 0.65` gives `H = 8.1 / S`, so 10.4 % (-3.26 EV) if S = S_sat (derived).

Canon R5 and R5 II write `SensitivityType = 2` (REI) (measured). DxOMark reports "ISO 55 measured" for the R5 at its ISO 50 and 100 settings [S12], which would put mean exposure at 7.1 % (-3.8 EV).

`BaselineExposure` (BE) is the EV shift a raw converter applies to the zero point; positive brightens [S1]. Adobe DNG Converter writes [S8]: R5 0.52 (ISO 100); R5 II 0.52 (ISO 125) and 1.52 (ISO 640; HTP is on in the ISO 640 file checked here [S9]). R6 0.37, R6 II 0.27. BE can depend on ISO (R50: 0.29 at ISO 100, 0.39 at ISO 32000 [S8]).

**Convention for this project (estimate, the spec does not define an anchor):**

```
x_mid    = (10/78) * 2^-BE        raw fraction that maps to mid grey
XYZ_exposed = XYZ_scene * 0.18 / x_mid = XYZ_scene * 2^(BE + 0.49)    (mid grey = 0.18)
```

R5: `x_mid` = 8.9 % (-3.5 EV), between the ISO standard and the DxOMark figure. HTP is handled by its extra 1 EV. For CR3 use BE = 0.52, plus 1.0 if HTP is on (R5 HTP case is an estimate: only the R5 II was observed; the offset for "Enhanced" was not measured). Always offer an exposure slider and an auto mode: phone HDR+ files are exposed to protect highlights and metering scatters by scene.

## 8. Noise profile [S1]

`NoiseProfile` (51041): pairs (S, O) for one or each colour plane, `sigma(x) = sqrt(S*x + O)`, x in [0, 1].

- After a gain map (`y = g*x`): `var(y) = g*S*y + g^2*O`.
- Missing tag: the spec gives S = 2e-5, O = 4.5e-7 for `BaselineNoise` 1.0 at ISO 100. Scaling to other ISO (estimate): `S = S100 * ISO/100`, `O = O100 * (ISO/100)^2`; dual-gain sensors deviate.
- Measured S, O (first plane): Pixel 6 Pro ISO 44: 1.3e-5, 1.3e-7; Pixel 7 Pro ISO 142: 1.7e-4, 4.8e-7; Pixel 8 Pro ISO 21: 2.3e-5, 9.7e-8. They describe the merged HDR+ file.
- Samsung: S901U has 5.2e-5, 6.4e-7 (ISO 25), but SM-S901E (1e-4, 1e-8) and S23 (1.1e-4, 0) look like placeholders (judgement).
- CR3 has no such tag.
- Use it to denoise or to decide how much film grain masks sensor noise; do not add it to the film's grain.

## 9. Absolute scene luminance

`H = q * L * t / N^2`, `H = x * 78 / S_sat`, and with the convention above `S_sat = ISO * 2^-BE`:

```
L(x) [cd/m^2] = 78 * x * N^2 * 2^BE / (q * t * ISO)  ≈ 120 * x * N^2 * 2^BE / (t * ISO)
```

`x` = Y of `XYZ_scene` (1 = clip), N = f-number, t = seconds. This is physical, so exposure compensation needs no correction. Accuracy about ±0.5 EV (estimate: REI, lens transmission, f-number rounding). Apply the gain map first.

Cross-check with a meter reading `L_avg = K * N^2 * 2^EC / (t * ISO)`, `K = 12.5` (ISO 2720 allows 10.6 to 13.4 [S13]; EC = exposure compensation). It only estimates the scene average in auto modes.

Grey-card illuminance: `E = pi * L / 0.18`. Pixel 6 Pro sample (f/1.9, 1/3430 s, ISO 44): mid grey 4300 cd/m², about 75 klx, plausible sunlight. R5 sample (f/5.6, 0.3 s, ISO 100): 16 cd/m², indoor.

Virtual film camera: `H_film = q * L * t_film / N_film^2`. Without EXIF, assume mid grey and let the user choose the light level (matters for reciprocity).

## Recommended defaults

| Item | Value | Unit | Range / alternatives | Source |
|---|---|---|---|---|
| Matrix interpolation | linear in 1/CCT, clamped | | | [S1] |
| Chromatic adaptation | linear Bradford | | | [S1, S3] |
| White point fed to film | capture illuminant (not adapted) | | user override | design |
| Mid-grey raw fraction | (10/78)·2^-BE | of clip | 7.1 to 12.8 % (R5) | estimate, [S10, S12] |
| BE, R5 and R5 II from CR3 | 0.52 (+1.0 with HTP) | EV | seen at ISO 100 (R5), 125 and 640 (R5 II) | [S8]; other ISO: estimate |
| BE from DNG | tag value, 0 if absent | EV | 0 to 0.72 in samples | [S1, S9] |
| Black, R5 / R5 II | 510 / 512 (fallback) | DN, 14 bit | read per file | [S9] |
| White, R5 / R5 II | 12735 / 13535 (fallback) | DN | up to 14008 / 14888 | [S9] |
| Meter constant K | 12.5 | cd·s/m²/ISO | 10.6 to 13.4 | [S13] |
| Lens factor q | 0.65 | | | [S11] |
| Luminance constant 78/q | 120 | | ±0.5 EV | derived, estimate |
| Noise fallback, ISO 100 | S 2e-5, O 4.5e-7 | normalised | | [S1] |
| Gain map clipping | none (float) | | spec: clip to [0, 1] | [S1], design |
| Samsung NoiseProfile | do not rely on it | | | judgement |

## Open points

- No Adobe-converted R5 or R5 II DNG was available: CM1 of the R5 II, ForwardMatrix and Adobe's WhiteLevel are unverified.
- BE 0.52 refers to Adobe's WhiteLevel. If that differs from NormalWhiteLevel, `x_mid` for CR3 shifts by the log ratio (0.14 EV if Adobe used the R5 SpecularWhiteLevel).
- The mid-grey anchor should be validated: photograph a grey card with the R5 and compare the raw level with section 7.
- Pixel 6 Pro and 7 Pro: no measured matrices of their sensors (section 3.1); a chart shot would replace the estimate.
- R5 levels at other ISO values and with HTP.

## Sources

- [S1] Adobe, DNG Specification 1.7.1.0: https://helpx.adobe.com/content/dam/help/en/camera-raw/digital-negative/jcr_content/root/content/flex/items/position/position-par/download_section_733958301/download-1/DNG_Spec_1_7_1_0.pdf
- [S2] Adobe DNG SDK (mirror), `dng_gain_map.cpp`, `dng_color_spec.cpp`: https://android.googlesource.com/platform/external/dng_sdk/+/refs/heads/master/source/
- [S3] B. Lindbloom, Chromatic adaptation: http://www.brucelindbloom.com/Eqn_ChromAdapt.html
- [S4] ExifTool, Canon tag names: https://exiftool.org/TagNames/Canon.html
- [S5] R5 matrices extracted from "Canon EOS R5 Adobe Standard.dcp" (PhotonCamera repository, Apache-2.0; only the numbers are quoted): https://github.com/bjzhou/PhotonCamera/blob/HEAD/app/src/main/assets/canon/eos_r5/calibration.json
- [S6] LibRaw camera matrix table (LGPL-2.1 or CDDL; D65 only, used as a cross-check): https://github.com/LibRaw/LibRaw/blob/master/src/tables/colordata.cpp
- [S7] dnglab camera definitions, cross-check (LGPL-2.1): https://github.com/dnglab/dnglab/tree/main/rawler/data/cameras/canon
- [S8] rawmakase, calibration facts read from Adobe DNG Converter 18.7 output (MIT): https://github.com/pch/rawmakase/blob/HEAD/data/camera-calibration-facts.json
- [S9] raw.pixls.us sample files (CC0): https://raw.pixls.us/ (R5 ids 4694, 4696, 4698; R5 II 7881, 7884; Pixel 5961, 6168, 7751; Samsung 6625, 6734, 7783)
- [S10] ISO 12232:2006 preview (definitions, EI = 10/H): https://cdn.standards.iteh.ai/samples/37777/43791bc80c704ace929e907dc69ca267/ISO-12232-2006.pdf
- [S11] Wikipedia, Film speed (ISO 12232 formulas, q): https://en.wikipedia.org/wiki/Film_speed
- [S12] DxOMark, Canon EOS R5 sensor review: https://www.dxomark.com/canon-eos-r5-sensor-review-a-high-water-mark/
- [S13] Wikipedia, Light meter (ISO 2720 K range): https://en.wikipedia.org/wiki/Light_meter
