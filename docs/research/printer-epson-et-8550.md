# Printer profile: Epson EcoTank ET-8550 (A3+)

Machine-readable data: [`data/printers/epson-et-8550.json`](../../data/printers/epson-et-8550.json). Research date: 2026-12-24, sources re-checked the same day. Nothing here has been tested on a physical printer.

## Key points for the simulator

- Six inks: pigment black; dye photo black, gray, cyan, magenta, yellow [S1][S2]. Europe sells them as series 114 [S2], the US and Australia as 552 [S13][S14].
- The driver takes RGB, not ink channels. Treat printer + driver + media setting as one RGB device and describe it with an ICC profile.
- Epson's Linux driver offers no option to switch colour processing off [S9]. The Windows and macOS drivers do [S7].
- Thick media (0.61 to 1.3 mm) goes one sheet at a time through a rear path; the back straight slot has no borderless mode and a 20 mm unprintable trailing edge [S4][S5][S12].
- The flatbed does not take A3 or A3+. Epson US specifies Legal (about 216 x 356 mm) [S6], Epson Australia says A4 [S13]; design charts for A4.

## Resolution and head

- Addressable resolution up to 5760 x 1440 dpi, variable droplets down to 1.5 pl [S13].
- Nozzles: "360 black, 180 per colour" (Epson UK [S2]); Epson Australia writes "360 x 2 black, 720 x 1 each colour" [S13]. The sources disagree; the simulator does not need the number.
- Driver input raster: the Linux PPD declares 360 x 360 dpi for every media type [S9]. A third-party project that captured Windows jobs reports 720 dpi in the Windows driver [S10] (one source, not confirmed).
- Default: render at 360 ppi. Offer 720 ppi as an option for Windows high-quality modes (A3+ at 720 ppi is about 128 megapixels).

`px = round(mm / 25.4 * ppi)`

## Paper sizes

| Size | mm | Borderless | Pixels at 360 ppi |
|---|---|---|---|
| 10 x 15 cm / 4 x 6 in | 101.6 x 152.4 | yes | 1440 x 2160 |
| 100 x 148 mm postcard | 100 x 148 | yes (Linux PPD) | 1417 x 2098 |
| 13 x 18 cm / 5 x 7 in | 127 x 178 | yes | 1800 x 2523 |
| 20 x 25 cm / 8 x 10 in | 203.2 x 254 | yes | 2880 x 3600 |
| A6 | 105 x 148 | no | |
| A5 | 148 x 210 | no | |
| A4 | 210 x 297 | yes | 2976 x 4209 |
| Letter, Legal | 215.9 x 279.4 / 355.6 | yes | |
| 11 x 14 in | 279.4 x 355.6 | yes | 3960 x 5040 |
| 11 x 17 in | 279.4 x 431.8 | yes | |
| A3 | 297 x 420 | yes | 4209 x 5953 |
| A3+ / 13 x 19 in | 329 x 483 | yes | 4663 x 6846 |

Borderless list: [S3]; postcard, 16:9 (101.6 x 180.6 mm) and 89 x 127 mm come from the Linux PPD [S9]. A5 and A6 are not borderless [S9][S12]. The Linux PPD has no 11 x 14, 11 x 17 or custom sizes [S9]. User-defined sizes elsewhere: 182 x 254 mm to 329 x 2000 mm, no borderless (Northlight quoting Epson's manual [S12]).

## Margins and borderless overscan

With borders: at least 3 mm on all sides; reduced quality possible in the top 41 mm and bottom 37 mm. Borderless: reduced quality possible in the top 44 mm and bottom 40 mm. Back straight slot (Epson: "rear paper feed slot"): nothing prints in the bottom 20 mm [S4].

Borderless printing enlarges the image beyond the sheet. Epson publishes no millimetre values for this model. The media table of Epson's ESC/P-R library [S9] (360 dpi units, generic, not specific to the ET-8550) implies:

| Format class | left = right | top | bottom |
|---|---|---|---|
| up to 8 x 10 in and A4 | 36 px = 2.5 mm | 42 px = 3.0 mm | 70 px = 4.9 mm |
| 11 x 14, B4, A3, A3+ | 48 px = 3.4 mm | 3.0 mm | 4.9 mm |

These are **estimates** for the default expansion. The drivers have an Expansion setting that changes the amount; the printer's own panel printing names the levels Standard, Medium and Minimum [S7]. For paper width `W` and side overscan `s`, image column `u` (0 to 1) lands at `x = -s + u (W + 2s)` mm, so the visible range is `s/(W+2s) <= u <= 1 - s/(W+2s)`. On A4 that crops about 1.2 % per side, 1.0 % at the top and 1.6 % at the bottom (on 10 x 15 cm: 2.4 %, 1.9 %, 3.1 %).

Recommendation: keep important content 4 mm inside the edges (6 mm at the trailing edge), and never use borderless for measurement charts. Calibrate overscan once by printing a ruler frame.

## Media thickness and paths

| Path | Limit | Source |
|---|---|---|
| Cassettes | photo and plain paper, 20 photo sheets | [S5] |
| Top rear feeder | plain and photo paper; Velvet Fine Art 1 sheet | [S5] |
| Back straight slot | 1 sheet, 0.61 to 1.3 mm card stock, A4 to A3+ among others | [S5] |

Driver settings for thick stock: Card Stock 1 (0.61 to 0.79 mm), Card Stock 2 (0.8 to 1.3 mm) [S8]. The US product page gives 102 to 300 g/m² for photo paper (labelled "PPPG") and 1.3 mm maximum thickness [S14].

## ICC profiles

**Epson, download** (all five downloaded and opened): Exhibition Fiber, Hot Press Bright, Hot Press Natural, Metallic Glossy, Metallic Luster [S15]. URL pattern `https://ftp.epson.com/drivers/Signature_Worthy_<Paper>_for_ET-8550.zip`. The files are ICC v2 RGB printer profiles named `EPSON_ET-8550_L8180_Series_<Paper>.icc`. Settings and results from the data sheets inside the zips:

| Paper | Driver media type | Black L* | White L* | Black density (computed) |
|---|---|---|---|---|
| Exhibition Fiber | Ultra Premium Photo Paper Luster | 5 | 97 | 2.26 |
| Metallic Glossy / Luster | Ultra Premium Photo Paper Luster | 3 | 95 | 2.48 |
| Hot Press Bright / Natural | Velvet Fine Art Paper | 13 | 97 | 1.81 |

`D = -log10(Y)`, `Y = ((L*+16)/116)^3` (for L* <= 8: `Y = L*/903.3`). Inputs are rounded L*, so D is good to about ±0.1. All sheets use "Off (No Color Management)", MicroWeave on, High Speed on.

**Regional catch:** "Ultra Premium Photo Paper Luster" is the US name. The Linux PPD has no luster media type [S9], and a UK reviewer finds none in his driver and uses *Premium Semigloss* instead [S12]. For a European setup, check the media list; with a substitute type the Epson profile is only approximate.

**Embedded measurements** (found by parsing the five files): each profile carries a `CxF ` tag (zlib-compressed CxF/XML) with 1457 device-RGB patches and their reflectance spectra, 380 to 730 nm in 10 nm steps, 45/0 geometry, in conditions M0, M1 and M2. This is measured data for the whole printer + paper + driver system. Epson's files: parse them from the user's own download, do not commit them or data extracted from them.

**Epson, installed with the driver:** profiles for common Epson papers [S12]. Exact file names not verified. A user report says none is supplied for Ultra Premium Luster [S16].

**Third party:**

- Canson Infinity: official list for "EcoTank ET 8500 8550" [S17]. Baryta Photographique II, Baryta Prestige II, Platine Fibre Rag, PhotoLustre and PhotoSatin use *Premium Semigloss*; PhotoGloss RC uses *Ultra Premium Glossy*; matte rags use *Velvet Fine Art*, some Somerset papers *Enhanced Matte*.
- Red River Paper: free set v2.6 [S18].
- Hahnemühle: a set of 20+ free ET-8500/8550 profiles was announced in early 2025 (video title listed in [S12]). Current availability not confirmed: the download centre [S19] is an interactive finder that could not be queried. A retailer links there [S20].
- Ilford: no official ET-8550 profile found. Northlight Images offers its own for several Ilford papers [S12].

Do not commit vendor profiles to the repository; link to them.

## Switching off driver colour management

| System | Setting |
|---|---|
| Windows | More Options > Color Correction: Custom > Advanced > **No Color Adjustment** [S7] |
| macOS | Epson driver (not AirPrint): Color Matching > EPSON Color Controls; Color Options > **Off (No Color Adjustment)** [S7] |
| Linux, `escpr2` | **No such option.** The PPD offers `PageSize`, `MediaType` (e.g. `PMPHOTO_HIGH`, `PLATINA_HIGH`, `PSGLOS_HIGH`, `PMMATT_HIGH`, `VELVET_FINE_HIGH`), `Ink=COLOR/MONO`, `InputSlot`, `Duplex`, brightness, contrast, saturation; no `ColorCorrection`, no `cupsICCProfile` [S9] |
| Linux, Gutenprint | No ET-8550/L8180 entry up to the 5.3.6 pre-release source of 2026-02-01; request #743 open [S11] |
| Linux, other | `et8550-native` (MIT, early stage) sends a "No Color Adjustment" job over a raw queue [S10]; TurboPrint (commercial) supports the ET-8550 with its own profiles [S22] |
| Android | No documented ICC or colour-off setting in Epson Print Enabler or Mopria [S7] |
| iOS | Epson Print Layout supports the ET-8550 and ICC paper profiles [S21] |

Linux example (**untested**; tag the PNG as 360 dpi):

```sh
lp -d ET8550 -o PageSize=T4X6FULL -o MediaType=PMPHOTO_HIGH -o Ink=COLOR \
   -o print-scaling=none print_1440x2160.png
```

The Linux filter sets one automatic-correction flag to "standard", but the library header describes it as JPEG-only [S9]; the filter is fed CUPS raster. It is still worth testing that a patch prints identically inside two different images. If it does, a chart-based profile of the whole `escpr2` path is valid.

## Black and white

- Windows: choose a photo or fine-art media type, then Color = *Black and White Photo*; this opens an Advanced B&W dialog with neutral, cool, warm and sepia presets [S23]. Epson's US guide only documents "Black/Grayscale" [S7]. macOS equivalent not verified.
- Quality is disputed: Northlight found the driver B&W mode generally better than ICC printing in 2020, and later got very good results with dedicated profiles [S12]; Red River reports colour casts [S23].
- Plain paper in grayscale appears to use pigment black only: warm and grainy [S12].
- Gray is a dye ink. From measurements, Northlight infers that the Velvet Fine Art setting uses all inks, pigment black only in the deepest areas; gloss and luster media use dye inks only [S12].
- Which inks are used follows the media type, not the ICC profile [S12].
- Simulator default: send neutral or toned RGB through the paper profile. Offer "driver B&W mode" as a user choice; it cannot be soft-proofed with the RGB profile.

## Built-in scanner as measuring device

Specification: flatbed CIS with LED light, 1200 x 4800 dpi, 48 bit internal / **24 bit output**, maximum Legal [S6] (A4 per [S13]).

Assessment (**estimates**, not measured):

- A CIS with LED light is not a colorimeter. Its RGB responses differ from the CIE observer, so the error depends on the inks and paper. Expect mean ΔE00 of about 2 to 5 after a fitted correction, larger in saturated and very dark patches. Good for tone linearisation and drift checks, weak for absolute profiling.
- A photographic IT8.7/2 target has other dyes than these inks; a correction fitted on it carries a metamerism error.
- Proposed reference without a spectrophotometer: print a subset of the device-RGB patches embedded in an Epson profile, colour management off, same paper and settings. Compute `Lab_i` from the embedded spectra (use M2, UV excluded, because a white LED scanner barely excites optical brighteners; this is a judgement, not tested). Then fit the scanner:
  `M = argmin Σ_i ΔE00(M·φ(rgb_i), Lab_i)²`, with `φ` a 2nd or 3rd order polynomial of linearised scanner RGB.
  If you use the profile's A2B1 table instead, convert to absolute colorimetry (`XYZ_abs = XYZ_rel * wtpt / D50`, per component), because A2B1 is relative to paper white.
  Reuse `M` for the same ink set on similar paper only. Accuracy is limited by how well this printer, ink and paper batch match Epson's profiling unit (not quantified).

Scanning procedure:

1. Print charts on A4 with borders; let dye ink dry 24 h (estimate).
2. Epson Scan 2, photo mode, TIFF or PNG, 300 dpi.
3. Switch off all corrections: dust removal, colour restoration, backlight correction, unsharp mask, descreening, automatic exposure; keep gamma fixed. The name of a "no colour correction" switch was not verified.
4. Average the inner area of each patch. A 6 mm patch at 300 dpi has about 5000 pixels, which also averages out 8-bit quantisation.
5. Include a gray ramp and a paper-white patch in every chart; avoid the reduced-quality zones when the sheet is large enough.

A web app cannot drive this scanner directly in a portable way; the user scans and uploads the file.

## Recommended defaults

| Parameter | Value | Unit | Range | Source |
|---|---|---|---|---|
| Render resolution | 360 | ppi | 360 to 720 | [S9][S10] |
| Exchange colour space without profile | sRGB | | | [S7] |
| Overscan sides, up to A4 | 2.5 | mm | 1 to 5 | estimate from [S9] |
| Overscan sides, B4 and larger | 3.4 | mm | 1 to 5 | estimate from [S9] |
| Overscan top / bottom | 3.0 / 4.9 | mm | 1 to 6 | estimate from [S9] |
| Margin, bordered | 3 | mm | >= 3 | [S4] |
| Trailing margin, back slot | 20 | mm | | [S4] |
| Maximum thickness, back slot | 1.3 | mm | | [S5] |
| Black point, Exhibition Fiber | 5 | L* | 3 (metallic) to 5 | [S15] |
| Black point, Hot Press matte | 13 | L* | 13 | [S15] |
| Paper white | 97 | L* | 95 to 97 | [S15] |
| Scan resolution for charts | 300 | dpi | 200 to 600 | estimate |
| Drying before measurement | 24 | h | 1 to 24 | estimate |
| Scanner colour error after fit | 3 | ΔE00 mean | 2 to 5 | estimate |

## Open points (test on the printer)

Overscan per expansion level; media list of the European driver; whether the Linux path is content independent and which colour mode it selects; current macOS driver behaviour; A/B choice between Advanced B&W and ICC; scanner repeatability and its on/off correction switches.

## Sources

- [S1] Epson ink specifications: https://files.support.epson.com/docid/cpd5/cpd59879/source/specifications/references/et8500_8550_l8160_l8180/spex_ink_et8500_8550_us_can.html
- [S2] Epson UK product page: https://www.epson.co.uk/en_GB/products/printers/inkjet/consumer/ecotank-et-8550-a3%2B-wi-fi-ink-tank-photo-printer/p/29217
- [S3] Borderless compatibility: https://files.support.epson.com/docid/cpd5/cpd59879/source/printers/source/paper_loading/reference/et8500_8550_l8160_l8180/paper_borderless_types_us_can_et8500.html
- [S4] Printable area: https://files.support.epson.com/docid/cpd5/cpd59879/source/specifications/references/et8500_8550_l8160_l8180/spex_printable_area_et8500_8550.html
- [S5] Loading capacity: https://files.support.epson.com/docid/cpd5/cpd59879/source/printers/source/paper_loading/reference/et8500_8550_l8160_l8180/paper_loading_capacity_us_can_et8500.html
- [S6] Scanning specifications: https://files.support.epson.com/docid/cpd5/cpd59879/source/specifications/references/et8500_8550_l8160_l8180/spex_scanning_spc_et8500_8550.html
- [S7] User's guide (PDF): https://files.support.epson.com/docid/cpd5/cpd59879.pdf
- [S8] Paper type settings: https://files.support.epson.com/docid/cpd5/cpd59879/source/printers/source/paper_loading/reference/et8500_8550_l8160_l8180/paper_type_settings_driver_us_can_et8500.html
- [S9] Epson ESC/P-R driver 2 source mirror (PPD; `epson-escpr-media.h` from the library, LGPL-2.1 per README; `filter.c`, GPL-2.0-or-later; binary parts under Epson's EULA). Only facts and rounded numbers taken, no code: https://github.com/mark-nicholson/epson-inkjet-printer-escpr2
- [S10] et8550-native: https://github.com/spacewizard777/et8550-native
- [S11] Gutenprint request 743: https://sourceforge.net/p/gimp-print/feature-requests/743/
- [S12] Northlight Images review: https://www.northlight-images.co.uk/epson-et-8550-printer-review/
- [S13] Epson Australia: https://epson.com.au/products/ecotank/ET-8550.asp
- [S14] Epson US product page: https://epson.com/For-Work/Printers/Inkjet/EcoTank-Photo-ET-8550-All-in-One-Wide-format-Supertank-Printer/p/C11CJ21201
- [S15] Epson ICC zips and their data sheets (URL pattern above). Model support page (the zip links were not visible in the fetched HTML): https://epson.com/Support/Printers/All-In-Ones/ET-Series/Epson-ET-8550/s/SPT_C11CJ21201
- [S16] Adobe community, missing Luster profile: https://community.adobe.com/t5/lightroom-classic-discussions/can-t-find-an-icc-for-epson-ultra-premium-photo-paper-luster-for-the-et-8550-in-lightroom-classic/m-p/15278431
- [S17] Canson ICC finder: https://www.canson-infinity.com/en/icc-profiles
- [S18] Red River Paper profiles: https://www.redrivercatalog.com/profiles/epson-ecotank-photo-et-8500-8550-color-icc-printer-profiles.html
- [S19] Hahnemühle download centre: https://www.hahnemuehle.com/en/digital-papers/icc-profile/download-center.html
- [S20] Photolux overview: https://www.photolux-shop.de/icc-profile-download/icc-profile-epson-drucker/epson-ecotank-et-8550/
- [S21] Epson Print Layout (App Store): https://apps.apple.com/us/app/epson-print-layout/id1498023575
- [S22] TurboPrint ET-8550 page: https://www.turboprint.info/printer_Epson_EcoTank_ET8550.html
- [S23] Red River ET-8550/8500 guide (B&W mode): https://www.redrivercatalog.com/infocenter/epson-et-8550-et-8500-insiders-guide.html
